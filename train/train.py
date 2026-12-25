"""Trains one language for a fixed number of minutes.

    python train.py vi --minutes 40

Writes runs/<lang>/last.pt every few minutes, so a stopped run goes on where it
was when the same command is started again.
"""
import argparse, json, math, sys, time
from pathlib import Path

import numpy as np
import torch

from letters import IGNORE, NEWLINE, SPACE, UPPER, Alphabet
from model import Net, SHAPE, loss_fn, predict
from score import word_hits

ROOT = Path(__file__).resolve().parent.parent


DEV = 1_200_000          # characters used to watch the training


def dev_articles(ab):
    text = (ROOT / "data" / ab.lang / "dev.txt").read_text(encoding="utf-8")[:DEV]
    x, y = ab.encode(text)
    same = np.fromiter((a == b for a, b in zip(text, ab.strip(text))), bool, len(text))
    return x, y, same


def sentences(x, y, gap=80, most=4000):
    """The same text as separate sentences with nothing around them, like short messages."""
    code = x & 0x7F
    ends = np.flatnonzero((code[:-1] == NEWLINE) | ((code[:-1] >= 6) & (code[:-1] <= 9) & (code[:-1] != 7) & (code[1:] == SPACE))) + 1
    xs, ys = [], []
    for a, b in zip(ends[:most], ends[1:most]):
        if 12 <= b - a <= 160:
            xs += [x[a:b], np.zeros(gap, np.uint8)]
            ys += [y[a:b], np.full(gap, IGNORE, np.uint8)]
    return np.concatenate(xs), np.concatenate(ys)


def cut(x, y, share):
    """Turns a share of the samples into short texts: from the start of a sentence to the end
    of some word, nothing before and nothing after. That is what the network sees while
    somebody types."""
    n, L = x.shape
    code, at = x & 0x7F, torch.arange(L, device=x.device)
    space = (code == SPACE) | (code == NEWLINE)
    stop = (code == 6) | (code == 8) | (code == 9) | (code == NEWLINE)
    begins = torch.zeros_like(space)
    begins[:, 2:] = space[:, 1:-1] & (stop[:, :-2] | stop[:, 1:-1])
    pick = torch.rand(n, 1, device=x.device) < share
    first = begins & (at >= torch.rand(n, 1, device=x.device) * L * 0.6)
    a = torch.where(first.any(1), first.float().argmax(1), 0)[:, None]
    length = 8 + torch.rand(n, 1, device=x.device) ** 2 * 200
    last = space & (at >= a + length)
    b = torch.where(last.any(1), last.float().argmax(1), L)[:, None]
    gone = pick & ((at < a) | (at >= b))
    return x.masked_fill(gone, 0), y.masked_fill(gone, IGNORE)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("lang")
    p.add_argument("--minutes", type=float, default=40)
    p.add_argument("--d", type=int, default=224)
    p.add_argument("--h", type=int, default=416)
    p.add_argument("--batch", type=int, default=256)
    p.add_argument("--length", type=int, default=256)
    p.add_argument("--lr", type=float, default=4e-3)
    p.add_argument("--drop", type=float, default=0.0)
    p.add_argument("--run", default="")
    p.add_argument("--mix", default="articles 5 talk 3 books 2", help="how much of every batch comes from which text")
    p.add_argument("--short", type=float, default=0.2, help="share of the samples cut to one short text")
    p.add_argument("--shape", default="", help='for example "3,3 6,4 12,6"')
    p.add_argument("--gpu-gb", type=float, default=4.0, help="never use more graphics memory than this")
    a = p.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        total = torch.cuda.get_device_properties(0).total_memory / 2**30
        torch.cuda.set_per_process_memory_fraction(min(1.0, a.gpu_gb / total))
        torch.backends.cudnn.benchmark = True
    torch.manual_seed(1)

    ab = Alphabet(a.lang)
    shape = [tuple(map(int, s.split(","))) for s in a.shape.split()] or SHAPE
    folder = ROOT / "runs" / (a.run or a.lang)
    folder.mkdir(parents=True, exist_ok=True)
    # in memory, because random reads from a hard disk are a hundred times slower than the training
    data = ROOT / "data" / a.lang
    mix = a.mix.split()
    mix = {n: float(share) for n, share in zip(mix[::2], mix[1::2]) if (data / f"{n}.x.bin").exists()}
    parts = [(np.fromfile(data / f"{n}.x.bin", np.uint8), np.fromfile(data / f"{n}.y.bin", np.uint8), share / sum(mix.values()))
             for n, share in mix.items()]
    watch = {"articles": dev_articles(ab)}
    if "talk" in mix:            # the first talk pages are kept for watching, too
        nr = list(mix).index("talk")
        tx, ty, share = parts[nr]
        watch["talk"] = (tx[:DEV], ty[:DEV], np.ones(DEV, bool))
        sx, sy = sentences(tx[:DEV], ty[:DEV])
        watch["short"] = (sx, sy, np.ones(len(sx), bool))
        parts[nr] = (tx[DEV:], ty[DEV:], share)

    net = Net(ab.valid, a.d, a.h, shape).to(device)
    params = sum(q.numel() for q in net.parameters())
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}
    decay = [q for q in net.parameters() if q.dim() > 1]
    rest = [q for q in net.parameters() if q.dim() <= 1]
    opt = torch.optim.AdamW([{"params": decay, "weight_decay": 0.02}, {"params": rest, "weight_decay": 0}],
                            lr=a.lr, betas=(0.9, 0.98), fused=device.type == "cuda")
    choices = net.allowed.sum(1)
    step, used, seen = 0, 0.0, 0
    last = folder / "last.pt"
    if last.exists():
        c = torch.load(last, map_location=device, weights_only=True)
        net.load_state_dict(c["net"]); opt.load_state_dict(c["opt"]); ema = c["ema"]
        step, used, seen = c["step"], c["used"], c["seen"]
        print("going on at step", step)
    print(json.dumps(dict(lang=a.lang, params=params, reach=net.reach, chars=[len(q[0]) for q in parts], device=str(device))), flush=True)

    def dev():
        keep = {k: v.clone() for k, v in net.state_dict().items()}
        net.load_state_dict(ema)
        right = {k: float(word_hits(x, y, predict(net, x, device), same).mean()) for k, (x, y, same) in watch.items()}
        net.load_state_dict(keep)
        net.train()
        return right, ", ".join(f"{k} {100 * v:.2f}%" for k, v in right.items())

    def save():
        tmp = folder / "tmp.pt"
        torch.save(dict(net=net.state_dict(), opt=opt.state_dict(), ema=ema, step=step, used=used, seen=seen,
                        lang=a.lang, config=net.config, minutes=a.minutes), tmp)
        tmp.replace(last)

    rng = np.random.default_rng(1000 + step)
    L = a.length
    net.train()
    t0, next_log, next_save, total_loss, n_loss = time.time(), 60.0, 240.0, 0.0, 0
    warm = step + 5          # the first steps wait for libraries to load: do not count them
    start_used = used
    limit = a.minutes * 60
    while used < limit:
        f = used / limit
        lr = a.lr * min(1, (step + 1) / 500) * (0.5 + 0.5 * math.cos(math.pi * f)) + 1e-6
        for g in opt.param_groups:
            g["lr"] = lr
        xs, ys = [], []
        for X, Y, share in parts:
            for i in rng.integers(0, len(X) - L, round(a.batch * share)):
                xs.append(X[i:i + L]); ys.append(Y[i:i + L])
        x, y = (torch.from_numpy(np.stack(q)).to(device) for q in (xs, ys))
        # many people type without capitals, a few with nothing else
        u = torch.rand(len(x), 1, device=device)
        x = torch.where(u < 0.35, x & 0x7F, x)
        x = torch.where((u > 0.98) & ((x & 0x7F) >= 18), x | UPPER, x)
        x, y = cut(x, y, a.short)
        with torch.autocast(device.type, torch.bfloat16):
            loss = loss_fn(net(x, a.drop), y, choices[(x & 0x7F).long()])
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
        step += 1
        seen += x.numel()
        if step == warm:
            t0 = time.time()
        with torch.no_grad():
            m = min(0.9995, step / (step + 200))
            sd = net.state_dict()
            fl = [k for k in ema if ema[k].is_floating_point()]
            torch._foreach_lerp_([ema[k] for k in fl], [sd[k] for k in fl], 1 - m)
        if step % 20 == 0:
            total_loss += loss.item(); n_loss += 1
            used = start_used + time.time() - t0
            if used - start_used > next_log:
                _, acc = dev()
                print(f"{used / 60:6.1f} min  step {step:6d}  {seen / 1e6:6.0f}M chars  loss {total_loss / n_loss:.4f}  "
                      f"words right: {acc}  {seen / used / 1e3:.0f}k chars/s", flush=True)
                total_loss, n_loss = 0.0, 0
                next_log = used - start_used + max(60, limit / 25)
            if used - start_used > next_save:
                save()
                next_save = used - start_used + 240
    save()
    right, acc = dev()
    torch.save(dict(ema=ema, lang=a.lang, config=net.config, minutes=used / 60, seen=seen, dev=right), folder / "final.pt")
    print(f"finished after {used / 60:.1f} min, {seen / 1e6:.0f}M characters, words right: {acc}", flush=True)


if __name__ == "__main__":
    main()
