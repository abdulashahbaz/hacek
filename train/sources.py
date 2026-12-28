"""Which Wikipedia article is each paragraph in bench/text from? The licence asks for the names.

    python sources.py vi cs ...

Reads the same articles as data.py again and writes bench/text/<lang>.sources.tsv:
line n is the title and the address of the article that paragraph n of <lang>.wiki.txt is from.
"""
import hashlib, sys, threading, time
from concurrent.futures import ThreadPoolExecutor

import fsspec
import numpy as np
import pyarrow.parquet as pq
import requests

from data import AGENT, DATA, FINEWIKI, FINEWIKI_LIST, Filter, say
from letters import Alphabet, clean

TEXT = DATA.parent / "bench" / "text"


class Tidy(Filter):
    """Filter without its memory: every paragraph, tidied the same way."""

    def __call__(self, line):
        self.seen.clear(); self.skeletons.clear()
        return super().__call__(line)


def held_out_articles(lang, stop):
    """(title, address, text) of the articles that data.py keeps out of the training, eight row groups at a time."""
    n = len(requests.get(FINEWIKI_LIST.format(l=lang), headers=AGENT, timeout=60).json())
    mine = threading.local()

    def files():
        if not hasattr(mine, "p"):
            mine.p = [pq.ParquetFile(fsspec.open(FINEWIKI.format(l=lang, n=i), block_size=2**20, cache_type="none").open(), pre_buffer=True) for i in range(n)]
        return mine.p

    def read(which):
        for attempt in range(6):
            if stop():
                return []
            try:
                t = files()[which[0]].read_row_group(which[1], columns=["page_id", "title", "url", "text"])
                return [(t["title"][i].as_py(), t["url"][i].as_py(), t["text"][i].as_py()) for i, pid in enumerate(t["page_id"].to_pylist())
                        if int(hashlib.md5(str(pid).encode()).hexdigest(), 16) % 200 == 1]
            except Exception as e:
                say("retry", type(e).__name__)
                time.sleep(5 * (attempt + 1))
        raise RuntimeError(f"could not read row group {which}")

    groups = [(i, g) for i, p in enumerate(files()) for g in range(p.metadata.num_row_groups)]
    order = np.random.default_rng(1).permutation(len(groups))          # the same order as in data.py
    with ThreadPoolExecutor(8) as pool:
        for rows in pool.map(read, [groups[i] for i in order]):
            yield from rows


def main(lang):
    ab = Alphabet(lang)
    wanted = {}
    lines = (TEXT / f"{lang}.wiki.txt").read_text(encoding="utf-8").splitlines()
    for i, line in enumerate(lines):
        wanted.setdefault(line, []).append(i)
    found, tidy = {}, Tidy(ab)
    for title, url, text in held_out_articles(lang, lambda: len(found) == len(lines)):
        for line in text.split("\n"):
            for k in wanted.get(tidy(clean(line, lang)), ()):
                found.setdefault(k, (title, url))
    say(lang, f"{len(found)} of {len(lines)} paragraphs found, {len(set(found.values()))} articles")
    (TEXT / f"{lang}.sources.tsv").write_text("".join("\t".join(found.get(i, ("?", "?"))) + "\n" for i in range(len(lines))), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for l in sys.argv[1:]:
        main(l)
