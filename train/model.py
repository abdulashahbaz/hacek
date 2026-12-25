"""The network: a stack of convolutions over characters, looking both ways.

Each block mixes neighbouring characters (one small filter per channel, longer
to the left than to the right) and then thinks about each character on its own
(a gated layer). Nothing looks further than `reach`, which is what lets the page
recompute only the last few letters after a key press.
"""
import torch
import torch.nn as nn
import torch.nn.functional as F

from letters import IGNORE, LETTER_A, UPPER, VOCAB

# (characters to the left, characters to the right) seen by each block
SHAPE = [(3, 3), (4, 4), (6, 4), (8, 4), (10, 5), (12, 6), (14, 7), (14, 7)]


class Norm(nn.Module):
    """Divides by the root mean square of the channels, then scales."""

    def __init__(self, d):
        super().__init__()
        self.g = nn.Parameter(torch.ones(d))

    def forward(self, x):                      # x: batch, channel, position
        s = x.float().pow(2).mean(1, keepdim=True).add(1e-6).rsqrt()
        return x * s.to(x.dtype) * self.g[None, :, None]


class Block(nn.Module):
    def __init__(self, d, h, left, right):
        super().__init__()
        self.pad = (left, right)
        self.mix = nn.Conv1d(d, d, left + right + 1, groups=d, bias=False)
        self.norm = Norm(d)
        self.up = nn.Conv1d(d, 2 * h, 1)
        self.down = nn.Conv1d(h, d, 1, bias=False)
        nn.init.zeros_(self.down.weight)

    def forward(self, x, drop=0.0):
        a, b = self.up(self.norm(self.mix(F.pad(x, self.pad)))).chunk(2, 1)
        return x + self.down(F.dropout(a * F.relu(b), drop, self.training))


class Net(nn.Module):
    def __init__(self, valid, d=192, h=256, shape=SHAPE):
        super().__init__()
        self.config = dict(d=d, h=h, shape=shape)
        self.letter = nn.Embedding(VOCAB, d)
        self.case = nn.Parameter(torch.zeros(d))
        self.blocks = nn.ModuleList(Block(d, h, l, r) for l, r in shape)
        self.norm = Norm(d)
        self.head = nn.Conv1d(d, valid.shape[0], 1)
        nn.init.normal_(self.letter.weight, std=0.5)
        # allowed marks per input number; rows that are not letters allow only "no mark"
        table = torch.zeros(VOCAB, valid.shape[0], dtype=torch.bool)
        table[:, 0] = True
        table[LETTER_A:] = torch.as_tensor(valid).T
        self.register_buffer("allowed", table)

    @property
    def reach(self):
        s = self.config["shape"]
        return sum(l for l, _ in s), sum(r for _, r in s)

    def forward(self, x, drop=0.0):            # x: batch, position (input numbers)
        idx = (x & 0x7F).long()
        v = self.letter(idx) + ((x & UPPER) > 0)[..., None] * self.case
        v = (v * (idx > 0)[..., None]).transpose(1, 2)
        for b in self.blocks:
            v = b(v, drop)
        logits = self.head(self.norm(v)).transpose(1, 2).float()
        return logits.masked_fill(~self.allowed[idx], -1e4)


def loss_fn(logits, y, allowed_count):
    """Cross entropy over the letters that have a choice at all."""
    y = torch.where(allowed_count > 1, y.long(), IGNORE)
    return F.cross_entropy(logits.reshape(-1, logits.shape[-1]), y.reshape(-1), ignore_index=IGNORE)


@torch.no_grad()
def predict(net, x, device, chunk=4096, batch=32):
    """Best mark for every character of a long array. Same answer as one long pass."""
    import numpy as np
    left, right = net.reach
    n = len(x)
    padded = np.concatenate([np.zeros(left, np.uint8), x, np.zeros(right + chunk, np.uint8)])
    starts = list(range(0, n, chunk))
    out = np.zeros(len(starts) * chunk, np.uint8)
    net.eval()
    for i in range(0, len(starts), batch):
        s = starts[i:i + batch]
        t = torch.as_tensor(np.stack([padded[a:a + left + chunk + right] for a in s])).to(device)
        with torch.autocast(device.type, torch.bfloat16, enabled=device.type == "cuda"):
            p = net(t).argmax(-1)[:, left:left + chunk].to(torch.uint8).cpu().numpy()
        for a, row in zip(s, p):
            out[a:a + chunk] = row
    return out[:n]
