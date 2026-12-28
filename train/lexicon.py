"""The yardstick: always write a word the way it is written most often.

    python lexicon.py vi

Counts every word of the same training text the network learned from, and keeps
the most frequent form of each. Writes the part that the bench needs to
bench/lexicon/<lang>.json, and a fixed sample of the held-out articles to
bench/text/<lang>.wiki.txt.
"""
import json, re, sys
from collections import Counter

import numpy as np

from data import DATA
from leaks import seen, split_sentences
from letters import FOREIGN, IGNORE, LETTER_A, UPPER, Alphabet, clean

ROOT = DATA.parent
SAMPLE = 150_000        # characters of held-out text in the repository


def decode_tables(ab):
    """(input number, mark) -> character, lower case; everything that is not a letter becomes a space."""
    plain = np.full(256, ord(" "), np.uint32)
    full = np.full((len(ab.marks), 256), ord(" "), np.uint32)
    for c in (FOREIGN, FOREIGN | UPPER):
        plain[c] = ord("#"); full[:, c] = ord("#")
    for i in range(26):
        for up in (0, UPPER):
            code = (LETTER_A + i) | up
            plain[code] = 97 + i
            for m in range(len(ab.marks)):
                full[m, code] = ord(ab.out[m][i][0] or chr(97 + i))
    return plain, full


def count_words(ab, names=("articles", "talk", "books"), chunk=20_000_000):
    plain, full = decode_tables(ab)
    counts = Counter()
    for name in names:
        path = DATA / ab.lang / f"{name}.x.bin"
        if not path.exists():
            continue
        x = np.fromfile(path, np.uint8)
        y = np.fromfile(path.with_name(f"{name}.y.bin"), np.uint8, len(x))
        for a in range(0, len(x), chunk):
            cx, cy = x[a:a + chunk], y[a:a + chunk]
            words = full[np.where(cy == IGNORE, 0, cy), cx].astype("<u4").tobytes().decode("utf-32-le").split()
            counts.update(words)
    return counts


def most_frequent(ab, counts):
    best = {}
    for word, n in counts.items():
        key = ab.strip(word)
        if key not in best or n > best[key][1]:
            best[key] = (word, n)
    return {k: w for k, (w, _) in best.items()}


def wiki_sample(ab):
    """Every k-th held-out paragraph, so that many articles are in it."""
    lines = [l for l in (DATA / ab.lang / "test.txt").read_text(encoding="utf-8").split("\n") if 60 <= len(l) <= 1200]
    step = max(1, int(sum(map(len, lines)) / SAMPLE))
    lines = lines[::step]
    # stock sentences stand in many articles: a paragraph with one from the training text is no test
    where, sentences = zip(*((i, s) for i, l in enumerate(lines) for s in split_sentences(l)))
    known = {i for i, v in zip(where, seen(ab, sentences)) if v}
    return [l for i, l in enumerate(lines) if i not in known]


def small_lexicon(ab, lex, *texts):
    """Only the words of these texts that have an accent in their most frequent form."""
    need = set()
    for text in texts:
        need.update(re.findall(r"[a-z]+", ab.strip(clean(text, ab.lang)).lower()))
    return {k: lex[k] for k in sorted(need) if k in lex and lex[k] != k}


def main(lang):
    ab = Alphabet(lang)
    lex = most_frequent(ab, count_words(ab))
    lines = wiki_sample(ab)
    (ROOT / "bench" / "text" / f"{lang}.wiki.txt").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    # not the words of the published test set: its licence is CC BY-NC-SA. published.py counts for itself
    small = small_lexicon(ab, lex, "\n".join(lines), (DATA / lang / "tatoeba.txt").read_text(encoding="utf-8"))
    (ROOT / "bench" / "lexicon" / f"{lang}.json").write_text(json.dumps(small, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(lang, f"{len(lex):,} words in the training text, {len(small):,} accented ones needed by the bench, {len(lines)} paragraphs")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for l in sys.argv[1:]:
        main(l)
