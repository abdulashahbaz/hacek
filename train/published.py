"""Compares with published numbers, on the test set they were measured on.

    python published.py vi cs ...

The test set is part of the corpus by Jakub Náplava, Milan Straka, Pavel Straňák
and Jan Hajič (http://hdl.handle.net/11234/1-2607, CC BY-NC-SA 4.0). data.py
downloads it into data/, for measuring only: it is not used for training and it
is not in this repository. The published numbers are the "alpha-word accuracy"
in table 6 of https://aclanthology.org/L18-1247.pdf. Ours is measured on models/<lang>.bin.

Turkish is a special case. The table the authors strip accents with
(https://github.com/arahusky/diacritics_restoration, data/diacritization_stripping_data.py)
has no entry for the dotless ı, so their network could still see which i has a dot.
Ours has to guess, because nobody without a Turkish keyboard types an ı. The line
"tr" gives us the same help, the line "tr, i or ı unknown" is what háček really does.
"""
import json, re, sys

import numpy as np
import torch

from data import DATA, LINDAT_IDS, fetch_lindat
from export import ROOT, unpack
from letters import IGNORE, LETTER_A, clean
from model import predict
from score import word_hits

#            most frequent form, their network, with a language model on top
PUBLISHED = dict(vi=(71.64, 97.55, 97.73), ro=(85.33, 97.99, 98.37), cs=(95.90, 98.71, 99.06), pl=(97.08, 99.03, 99.55),
                 sk=(97.34, 98.84, 99.09), hu=(97.49, 99.02, 99.29), fr=(97.93, 99.54, 99.71), tr=(98.78, 99.18, 99.28),
                 es=(99.11, 99.58, 99.65), hr=(99.31, 99.51, 99.67))


def main(langs):
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print("                                 most frequent form            published: most        network and")
    print("language                words    in our training text   háček   frequent form  network  language model")
    for lang in langs:
        if lang not in LINDAT_IDS:
            print(f"{lang} is not in the published test set")
            continue
        net, ab = unpack(lang, device)
        if not (DATA / lang / "lindat.txt").exists():
            (DATA / lang).mkdir(parents=True, exist_ok=True)
            fetch_lindat(ab, DATA / lang / "lindat.txt")
        lex = json.loads((ROOT / "bench" / "lexicon" / f"{lang}.json").read_text(encoding="utf-8"))
        text = clean((DATA / lang / "lindat.txt").read_text(encoding="utf-8"), lang)
        gap = max(net.reach) + 1
        xs, ys, plains, counted = [], [], [], []
        for line in text.split("\n"):
            x, y = ab.encode(line)
            plain = ab.strip(line)
            often = re.sub("[a-z]+", lambda m: lex.get(m[0], m[0]), plain)      # this text has no capitals
            xs += [x, np.zeros(gap, np.uint8)]
            ys += [y, np.full(gap, IGNORE, np.uint8)]
            for out, guess in ((plains, plain), (counted, often)):
                out += [np.fromiter((a == b for a, b in zip(line, guess)), bool, len(line)), np.ones(gap, bool)]
        x, y, same, count_ok = map(np.concatenate, (xs, ys, plains, counted))
        pred = predict(net, x, device)
        nothing = np.full_like(y, IGNORE)

        def row(label, known, published=""):
            ours = word_hits(x, y, np.where(known, y, pred), same)
            simple = word_hits(x, nothing, pred, count_ok | known)
            print(f"{label:20} {len(ours):9,}      {100 * simple.mean():.2f}%             {100 * ours.mean():.2f}%   {published}", flush=True)

        numbers = "       ".join(f"{v:.2f}%" for v in PUBLISHED[lang]) if lang in PUBLISHED else "not published"
        an_i = (x == LETTER_A + 8) & (y != IGNORE) & (lang == "tr")
        row(lang, an_i, numbers)
        if lang == "tr":
            row("tr, i or ı unknown", np.zeros_like(an_i), "not measured")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
