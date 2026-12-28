"""Is a sentence of a test in the training text? Then the test would be worth nothing.

    python leaks.py vi cs ...

data.py already drops every page that shares eight words in a row with Tatoeba or
the published test set. This looks again from the other side, in the finished
training arrays, and also at the Wikipedia paragraphs of the bench, which data.py
cannot guard: some sentences stand in many articles. lexicon.py leaves those out.
A sentence counts as seen if every run of eight words in it is somewhere in the
training text. Shorter sentences cannot be told from ordinary phrases.
"""
import re, sys

import numpy as np

from data import DATA, words_of
from letters import NEWLINE, Alphabet, clean

N = 8
PARTS = ("articles", "talk", "books")


def runs(x):
    """One number for every eight words in a row that stand in the same line, and which line that is."""
    start, key, _ = words_of(x, np.zeros_like(x))
    line = np.cumsum(x == NEWLINE)[start]
    h = np.zeros(max(0, len(key) - N + 1), np.uint64)
    for i in range(N):
        h = h * np.uint64(0x9E3779B97F4A7C15) + key[i:len(h) + i]
    same = line[N - 1:] == line[:len(h)]
    return h[same], line[:len(h)][same]


def seen(ab, sentences, chunk=25_000_000):
    """For every sentence: None if it is too short to tell, otherwise whether it is in the training text."""
    flat, line = runs(ab.encode("\n".join(sentences))[0])
    hit = np.zeros(len(flat), bool)
    for part in PARTS:
        path = DATA / ab.lang / f"{part}.x.bin"
        if not path.exists():
            continue
        x = np.memmap(path, np.uint8, "r")
        for a in range(0, len(x), chunk):
            known = np.unique(runs(np.asarray(x[a:a + chunk + 2000]))[0])
            if len(known):
                hit |= known[np.minimum(np.searchsorted(known, flat), len(known) - 1)] == flat
    total, found = (np.bincount(l, minlength=len(sentences)) for l in (line, line[hit]))
    return [None if t == 0 else bool(f == t) for t, f in zip(total, found)]


def split_sentences(line):
    return re.split(r"(?<=[.!?…])\s+", line)


def main(langs):
    for lang in langs:
        ab, names, sentences = Alphabet(lang), [], []
        for name, path in (("Tatoeba", DATA / lang / "tatoeba.txt"), ("published test set", DATA / lang / "lindat.txt"),
                           ("Wikipedia paragraphs", DATA.parent / "bench" / "text" / f"{lang}.wiki.txt")):
            if path.exists():
                new = [s for l in clean(path.read_text(encoding="utf-8"), lang).split("\n") for s in split_sentences(l)]
                names += [name] * len(new)
                sentences += new
        result = seen(ab, sentences)
        for name in dict.fromkeys(names):
            r = [v for n, v in zip(names, result) if n == name and v is not None]
            print(f"{lang} {name}: {sum(r)} of {len(r):,} sentences are in the training text", flush=True)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main(sys.argv[1:])
