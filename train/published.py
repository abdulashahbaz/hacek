"""Compares with published numbers, on the test set they were measured on.

    python published.py vi cs ...

The test set is part of the corpus by Jakub Náplava, Milan Straka, Jan Hajič and
Pavel Straňák (http://hdl.handle.net/11234/1-2607, CC BY-NC-SA 4.0). data.py
downloads it into data/, for measuring only: it is not used for training and it
is not in this repository. The published numbers are the "alpha-word accuracy"
in table 6 of https://aclanthology.org/L18-1247.pdf.
"""
import sys

import numpy as np
import torch

from data import DATA
from export import ROOT, load, quantize_
from letters import IGNORE
from model import predict
from score import word_hits

#            most frequent form, their network, with a language model on top
PUBLISHED = dict(vi=(71.64, 97.55, 97.73), ro=(85.33, 97.99, 98.37), cs=(95.90, 98.71, 99.06), pl=(97.08, 99.03, 99.55),
                 sk=(97.34, 98.84, 99.09), hu=(97.49, 99.02, 99.29), fr=(97.93, 99.54, 99.71), tr=(98.78, 99.18, 99.28),
                 es=(99.11, 99.58, 99.65), hr=(99.31, 99.51, 99.67))


def main(langs):
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print("language     words   háček   published: most frequent form   network   network and language model")
    for lang in langs:
        net, ab, _ = load(ROOT / "runs" / lang / "final.pt", device)
        quantize_(net)
        text = (DATA / lang / "lindat.txt").read_text(encoding="utf-8")
        gap = max(net.reach) + 1
        xs, ys, same = [], [], []
        for line in text.split("\n"):
            x, y = ab.encode(line)
            plain = ab.strip(line)
            xs += [x, np.zeros(gap, np.uint8)]
            ys += [y, np.full(gap, IGNORE, np.uint8)]
            same += [np.fromiter((a == b for a, b in zip(line, plain)), bool, len(line)), np.ones(gap, bool)]
        x, y, same = map(np.concatenate, (xs, ys, same))
        hits = word_hits(x, y, predict(net, x, device), same)
        a, b, c = PUBLISHED.get(lang, (0, 0, 0))
        print(f"{lang:8} {len(hits):9,}  {100 * hits.mean():.2f}%                   {a:.2f}%             {b:.2f}%    {c:.2f}%", flush=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
