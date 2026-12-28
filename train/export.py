"""Packs a trained network into one small file for the browser.

    python export.py vi            writes models/vi.bin

Weights become 8-bit integers with one scale per row, everything else stays
32-bit. The layout is read by src/net.js.
"""
import json, struct, sys
from pathlib import Path

import numpy as np
import torch

from letters import VOCAB, Alphabet
from model import Net

ROOT = Path(__file__).resolve().parent.parent


def load(path, device="cpu"):
    c = torch.load(path, map_location=device, weights_only=True)
    ab = Alphabet(c["lang"])
    net = Net(ab.valid, c["config"]["d"], c["config"]["h"], [tuple(s) for s in c["config"]["shape"]]).to(device)
    net.load_state_dict(c["ema"])
    return net.eval(), ab, c


def quantize_(net):
    """Rounds the weights in place, exactly as the browser will see them, and
    returns the integers and scales."""
    packed = {}
    for name, p in net.named_parameters():
        if p.dim() == 1:
            continue
        w = p.detach().reshape(p.shape[0], -1)
        scale = (w.abs().amax(1) / 127).clamp_min(1e-12)
        q = (w / scale[:, None]).round().clamp(-127, 127)
        p.data.copy_((q * scale[:, None]).reshape(p.shape))
        packed[name] = (scale.cpu().numpy().astype("<f4"), q.cpu().numpy().astype("i1"))
    return packed


def unpack(lang, device="cpu"):
    """The way back: the network out of models/<lang>.bin, so that we measure what people get."""
    raw = (ROOT / "models" / f"{lang}.bin").read_bytes()
    at = 8 + struct.unpack("<I", raw[4:8])[0]
    info, ab = json.loads(raw[8:at]), Alphabet(lang)
    net = Net(ab.valid, info["d"], info["h"], [tuple(s) for s in info["shape"]])
    state = net.state_dict()

    def take(kind, n):
        nonlocal at
        a = np.frombuffer(raw, kind, n, at)
        at += a.nbytes
        return a

    def matrix(name):
        p = state[name]
        scale = take("<f4", len(p))
        p.copy_(torch.from_numpy(take("i1", p.numel()).reshape(len(p), -1) * scale[:, None]).reshape(p.shape))

    def floats(name):
        state[name].copy_(torch.from_numpy(take("<f4", state[name].numel()).copy()).reshape(state[name].shape))

    matrix("letter.weight"), floats("case")
    for i in range(len(net.blocks)):
        b = f"blocks.{i}."
        matrix(b + "mix.weight"), floats(b + "norm.g"), matrix(b + "up.weight"), floats(b + "up.bias"), matrix(b + "down.weight")
    floats("norm.g"), matrix("head.weight"), floats("head.bias")
    assert at == len(raw), "the file is longer or shorter than the network"
    return net.to(device).eval(), ab


def export(lang, source=None):
    net, ab, c = load(source or ROOT / "runs" / lang / "final.pt")
    packed = quantize_(net)
    state = net.state_dict()
    data = b""

    def matrix(name):
        s, q = packed[name]
        return s.tobytes() + q.tobytes()

    def floats(name):
        return state[name].numpy().astype("<f4").tobytes()

    data += matrix("letter.weight") + floats("case")
    for i in range(len(net.blocks)):
        b = f"blocks.{i}."
        data += matrix(b + "mix.weight") + floats(b + "norm.g") + matrix(b + "up.weight") + floats(b + "up.bias") + matrix(b + "down.weight")
    data += floats("norm.g") + matrix("head.weight") + floats("head.bias")

    forms = []
    for m in range(len(ab.marks)):
        s = ""
        for b in range(26):
            low, up = ab.out[m][b]
            if low:
                s += chr(97 + b) + low + chr(65 + b) + up
        forms.append(s)
    head = json.dumps(dict(lang=lang, name=ab.name, marks=ab.marks, forms=forms, vocab=VOCAB, d=net.config["d"], h=net.config["h"],
                           shape=[list(s) for s in net.config["shape"]], minutes=round(c.get("minutes", 0), 1),
                           data="Wikipedia and its talk pages, CC BY-SA 4.0"), ensure_ascii=False).encode()
    head += b" " * (-(8 + len(head)) % 4)
    out = ROOT / "models" / f"{lang}.bin"
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(b"HCK1" + struct.pack("<I", len(head)) + head + data)
    print(f"{out.name}: {out.stat().st_size / 1e6:.2f} MB, {sum(p.numel() for p in net.parameters()):,} parameters")
    return net, ab


if __name__ == "__main__":
    export(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
