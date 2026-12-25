"""Which language is this? A small table for text without accents.

    python guess.py vi cs pl ...

Takes the most frequent words of every language, accents removed, and keeps how
typical each is. Writes src/words.js and prints how often the guess is right on
Tatoeba sentences, which were not used to build the table.
"""
import json, re, sys
from collections import Counter

import numpy as np

from data import DATA
from letters import Alphabet
from lexicon import count_words

TOP = 350


def main(langs):
    freq = {}
    for l in langs:
        ab, c = Alphabet(l), Counter()
        for w, n in count_words(ab, ("talk",)).items():
            if "#" not in w:
                c[ab.strip(w)] += n
        total = sum(c.values())
        freq[l] = {w: n / total for w, n in c.items()}
    words = sorted({w for l in langs for w, _ in sorted(freq[l].items(), key=lambda t: -t[1])[:TOP]})
    floor = 2e-6
    table = {}
    for w in words:
        p = np.log([freq[l].get(w, 0) + floor for l in langs])
        p = p - p.max()
        if p.min() < -1.5:                       # words that say nothing about the language are left out
            table[w] = "".join(chr(97 + int(round(min(25, -2.5 * v)))) for v in p)
    out = DATA.parent / "src" / "words.js"
    body = " ".join(f"{w}:{v}" for w, v in table.items())
    out.write_text("// Made by train/guess.py. One letter per language: a = typical for it, z = very unlikely.\n"
                   f'export const LANGS = "{" ".join(langs)}";\nexport const WORDS = "{body}";\n', encoding="utf-8", newline="\n")
    print(len(table), "words,", out.stat().st_size // 1000, "KB")

    for shortest, longest in ((1, 3), (4, 6), (7, 99)):
        line = []
        for i, l in enumerate(langs):
            ab, right, sure, n = Alphabet(l), 0, 0, 0
            for s in (DATA / l / "tatoeba.txt").read_text(encoding="utf-8").split("\n")[::97]:
                ws = re.findall(r"[a-z]+", ab.strip(s).lower())
                if not shortest <= len(ws) <= longest:
                    continue
                score = np.zeros(len(langs))
                for w in ws:
                    if w in table:
                        score += [ord(c) - 97 for c in table[w]]
                n += 1
                order = np.argsort(score, kind="stable")
                right += order[0] == i
            line.append(f"{l} {100 * right / max(1, n):.0f}%")
        print(f"{shortest} to {longest} words:", " ".join(line))


if __name__ == "__main__":
    main(sys.argv[1:])
