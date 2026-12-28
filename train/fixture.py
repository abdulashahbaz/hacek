"""Writes test/fixture-<lang>.json: what PyTorch answers, so the test can check
that the browser code gives the same answers.

    python fixture.py vi
"""
import json, re, sys

import numpy as np
import torch

from export import ROOT, load, quantize_
from letters import IGNORE

lang = sys.argv[1]
net, ab, _ = load(sys.argv[2] if len(sys.argv) > 2 else ROOT / "runs" / lang / "final.pt")
quantize_(net)
lines = [l for l in (ROOT / "data" / lang / "dev.txt").read_text(encoding="utf-8").split("\n") if 40 < len(l) < 160]
step = max(1, min(100, len(lines) // 21))
lines = lines[step:21 * step:step]
texts = lines[:12] + [" ".join(lines[12:])] + ["\n".join(lines)]
words = re.findall(r"[^\W\d_]{4,}", " ".join(lines))[:60:12]
texts += [w[:n] for w in words for n in (1, 2, 3, 4)]        # the first letters somebody types
cases = []
for t in texts:
    x, _ = ab.encode(t)
    with torch.no_grad():
        logits = net(torch.as_tensor(x)[None])[0].numpy()
    best = logits.argmax(-1)
    out = "".join(ab.out[best[i]][(c & 0x7F) - 18][int(c >= 128)] or p if (c & 0x7F) >= 18 else p
                  for i, (c, p) in enumerate(zip(x, ab.strip(t))))
    cases.append(dict(typed=ab.strip(t), torch=out, scores=[round(float(v), 3) for v in np.sort(logits, -1)[:, -1][:40]]))
(ROOT / "test" / f"fixture-{lang}.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
print(len(cases), "cases")
