"""Fetches the text and turns it into training arrays.

    python data.py vi              everything for one language
    python data.py vi --mb 300     less text, faster

Writes to data/<lang>/:
    articles.x.bin  talk.x.bin  books.x.bin   what the network reads, one byte per character
    articles.y.bin  talk.y.bin  books.y.bin   the right answers
    dev.txt  test.txt          whole Wikipedia articles kept out of training
    tatoeba.txt                everyday sentences, never used for training
    lindat.txt                 the published test set of Naplava et al. 2018

Any article or talk page that shares eight words in a row with one of the test
files is dropped as a whole, so the test sentences cannot leak into training.
"""
import argparse, bz2, hashlib, html, lzma, re, sys, time, zipfile
from pathlib import Path

import fsspec
import numpy as np
import pyarrow.parquet as pq
import requests

from letters import IGNORE, LANGUAGES, LETTER_A, NEWLINE, Alphabet, clean

DATA = Path(__file__).resolve().parent.parent / "data"
FINEWIKI = "https://huggingface.co/datasets/HuggingFaceFW/finewiki/resolve/main/data/{l}wiki/000_{n:05d}.parquet"
FINEWIKI_LIST = "https://huggingface.co/api/datasets/HuggingFaceFW/finewiki/tree/main/data/{l}wiki"
DUMPS = "https://dumps.wikimedia.org/other/mediawiki_content_current/{p}/"
SISTERS = ("wikiquote", "wikivoyage", "wikibooks", "wikisource")
TATOEBA = "https://downloads.tatoeba.org/exports/per_language/{i}/{i}_sentences.tsv.bz2"
LINDAT = "https://lindat.mff.cuni.cz/repository/server/api/core/bitstreams/{u}/content"
LINDAT_IDS = {
    "cs": "1db2836b-12b2-4e0a-a56e-220b5c298587", "es": "863ba407-6508-4414-a38c-b5dc3bae1c7e",
    "fr": "7a318496-c7ab-444d-b3fa-4d8bda83cd77", "hr": "23d55fec-025c-4682-a3fc-0d20f197ab2e",
    "hu": "e401084c-c096-490e-bbc1-02562f7a920a", "pl": "301c7f79-1b88-4532-8ce3-167d4fcb122b",
    "ro": "0222d52c-bbea-4a31-8e16-3306cc8f32b9", "sk": "913361b9-dce4-4024-a2e0-7940ef9e34b0",
    "tr": "e99a5f67-ad80-4f0b-a26a-6eae465b8404", "vi": "3ef62465-2b5b-4052-9d47-8a49cb6c9fce",
}
WORD = re.compile(r"[^\W\d_]+")
AGENT = {"User-Agent": "hacek-training-data/1.0 (open source research script)"}


def say(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ---------- test sets ----------------------------------------------------------

def fetch_tatoeba(ab, out):
    raw = bz2.decompress(requests.get(TATOEBA.format(i=ab.iso3), headers=AGENT, timeout=120).content)
    seen, keep = set(), []
    for line in raw.decode("utf-8").splitlines():
        s = clean(line.split("\t")[-1].strip(), ab.lang)
        if s and s not in seen:
            seen.add(s)
            keep.append(s)
    out.write_text("\n".join(keep), encoding="utf-8")


def fetch_lindat(ab, out):
    """Reads only the 1 MB test file out of the 1 GB archive."""
    if ab.lang not in LINDAT_IDS:
        return
    with fsspec.open(LINDAT.format(u=LINDAT_IDS[ab.lang]), block_size=2**20) as f:
        z = zipfile.ZipFile(f)
        name = next(n for n in z.namelist() if n.endswith("target_test.txt.xz"))
        out.write_text(lzma.decompress(z.read(name)).decode("utf-8"), encoding="utf-8")


def grams(ab, text, n=8):
    words = WORD.findall(ab.strip(text).lower())
    return (hash(" ".join(words[i:i + n])) for i in range(len(words) - n + 1))


# ---------- Wikipedia ----------------------------------------------------------

SKELETON = re.compile(r"\b[^\W\d_]*[A-ZÀ-ÖØ-ÞĀ-Ž][\w'’-]*|\d+", re.U)


class Filter:
    """Keeps running text in the right language and thins out robot-written stubs."""

    def __init__(self, ab, shortest=25):
        self.shortest = shortest
        self.ab, self.skeletons, self.seen = ab, {}, set()

    def __call__(self, line):
        line = re.sub(r"^\s*(?:[-*#>:;]+|\d+\.)\s+", "", line).strip()
        n = len(line)
        if n < self.shortest or line[0] == "|" or "|" in line[:200] and line.count("|") > 2:
            return None
        letters = sum(c.isalpha() for c in line)
        if letters < 0.65 * n:
            return None
        words = WORD.findall(line)
        plain = WORD.findall(self.ab.strip(line))
        marked = sum(a != b for a, b in zip(words, plain))
        if self.ab.lang == "vi":
            if marked < 0.4 * len(words):
                return None
        elif marked == 0 and n > (250 if self.ab.lang in ("es", "pt", "hr") else 120):
            return None
        h = hash(line)
        if h in self.seen:
            return None
        self.seen.add(h)
        # "X is a village in Y" written ten thousand times teaches nothing new
        k = hash(SKELETON.sub("0", line)[:60])
        c = self.skeletons[k] = self.skeletons.get(k, 0) + 1
        return line if c <= 20 else None


def wiki_articles(ab, max_bytes):
    files = requests.get(FINEWIKI_LIST.format(l=ab.lang), headers=AGENT, timeout=60).json()
    groups = []
    for n in range(len(files)):
        f = fsspec.open(FINEWIKI.format(l=ab.lang, n=n), block_size=2**23, cache_type="readahead").open()
        p = pq.ParquetFile(f)
        groups += [(p, g) for g in range(p.metadata.num_row_groups)]
    # read evenly across the whole encyclopedia, not only the oldest articles
    order = np.random.default_rng(1).permutation(len(groups))
    got = 0
    for i in order:
        p, g = groups[i]
        for attempt in range(5):
            try:
                t = p.read_row_group(g, columns=["page_id", "text"])
                break
            except Exception as e:
                say("retry", type(e).__name__)
                time.sleep(5 * (attempt + 1))
        for pid, text in zip(t["page_id"].to_pylist(), t["text"].to_pylist()):
            got += len(text)
            yield pid, text
        if got > max_bytes:
            return


# ---------- talk pages: the same licence, but people talking to each other ------

def strip_wikitext(s):
    s = re.sub(r"<!--.*?-->|<ref[^>]*>.*?</ref>|<(nowiki|pre|code|math|gallery)[^>]*>.*?</\1>", " ", s, flags=re.S | re.I)
    for _ in range(4):
        s = re.sub(r"\{\{[^{}]*\}\}|\{\|.*?\|\}", " ", s, flags=re.S)
    s = re.sub(r"<[^>]*>", " ", s)
    lines = []
    for line in s.split("\n"):
        # a signature starts with a link to a user page: cut from there on
        line = re.split(r"(?:--\s*|\u2014\s*|–\s*)?(?:'''?)?\[\[\s*:?\s*(?:User|Thành viên|Utilisateur|Utilisatrice|Usuario|Usuaria|"
                        r"Usuário|Usuária|Wikipedysta|Wikipedystka|Wikipedista|Wikipedistka|Uživatel|Uživatelka|Utilizator|"
                        r"Kullanıcı|Szerkesztő|Redaktor|Redaktorka|Suradnik|Suradnica|Special|Đặc biệt)[^\]]*", line, flags=re.I)[0]
        line = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]", r"\1", line)
        line = re.sub(r"\[https?://\S+\s*([^\]]*)\]", r"\1", line)
        if "http" in line or "{{" in line or "}}" in line or "[[" in line:
            continue
        line = re.sub(r"'{2,}|&[a-z]+;|__[A-Z]+__", " ", line)
        line = re.sub(r"^[\s:*#;=]+|=+\s*$", "", line)
        lines.append(re.sub(r"\s+", " ", line).strip())
    return lines


def pages(project, wanted, max_bytes, most_files=3):
    """(page id, text) of one Wikimedia project, for the namespaces that `wanted` accepts."""
    root = DUMPS.format(p=project)
    dates = re.findall(r'href="(\d{4}-\d\d-\d\d)/"', requests.get(root, headers=AGENT, timeout=60).text)
    parts = []
    for date in sorted(dates, reverse=True):
        root = DUMPS.format(p=project) + date + "/xml/bzip2/"
        parts = re.findall(r'href="([^"]*-p\d+p\d+\.xml\.bz2)"', requests.get(root, headers=AGENT, timeout=60).text)
        parts.sort(key=lambda n: int(re.search(r"-p(\d+)p", n)[1]))
        if parts:
            break
    got = 0
    for part in parts[:most_files]:
        r = requests.get(root + part, headers=AGENT, stream=True, timeout=120)
        r.raise_for_status()
        dec, buf = bz2.BZ2Decompressor(), b""
        for chunk in r.iter_content(2**20):
            while chunk:
                buf += dec.decompress(chunk)
                chunk = dec.unused_data if dec.eof else b""
                if dec.eof:
                    dec = bz2.BZ2Decompressor()
            done = buf.split(b"</page>")
            buf = done.pop()
            for page in done:
                m = re.search(rb"<ns>(\d+)</ns>\s*<id>(\d+)</id>", page)
                if not m or not wanted(int(m[1])):
                    continue
                t = re.search(rb"<text[^>]*>(.*?)</text>", page, re.S)
                if t:
                    text = "\n".join(strip_wikitext(html.unescape(t[1].decode("utf-8", "ignore"))))
                    got += len(text)
                    yield int(m[2]), text
            if got > max_bytes:
                return


def talk_pages(ab, max_bytes):
    # odd numbers are talk pages, 4 is the project's own meeting place
    return pages(ab.lang + "wiki", lambda ns: ns % 2 == 1 or ns == 4, max_bytes)


def books(ab, max_bytes):
    """Novels, plays, quotes, manuals, travel guides: the smaller sisters of Wikipedia, same licence."""
    for sister in SISTERS:
        if sister == "wikisource" and ab.lang != "vi":      # elsewhere the old books follow old spelling
            continue
        # 0 are the works themselves, 104 the scanned pages of Wikisource they are made of
        yield from pages(ab.lang + sister, lambda ns: ns in (0, 104), max_bytes)


# ---------- putting it together --------------------------------------------------

class Writer:
    """Writes <name>.x.bin (what the network reads) and <name>.y.bin (the answers)."""

    def __init__(self, ab, folder, name):
        self.ab = ab
        self.x, self.y = open(folder / f"{name}.x.bin", "wb"), open(folder / f"{name}.y.bin", "wb")
        self.n = 0

    def add(self, text):
        if self.ab.lang == "fr" and self.n % 2:      # œ is rare on phones, teach both
            text = text.replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae")
        if self.ab.lang == "es" and self.n % 2:      # who skips accents skips these, too
            text = text.replace("¿", "").replace("¡", "")
        x, y = self.ab.encode(text + "\n")
        self.x.write(x.tobytes())
        self.y.write(y.tobytes())
        self.n += len(x)

    def close(self):
        self.x.close()
        self.y.close()


def words_of(x, y):
    """For every word: where it starts, a number for its plain spelling, and whether it has an accent."""
    at = np.flatnonzero((x & 0x7F) >= LETTER_A)
    first = np.concatenate([[True], np.diff(at) > 1])
    starts = np.flatnonzero(first)
    place = np.arange(len(at)) - starts[np.cumsum(first) - 1]
    odd = np.random.default_rng(3).integers(1, 2**63, 64, dtype=np.uint64) | np.uint64(1)
    code = (x[at] & 0x7F).astype(np.uint64)
    key = np.add.reduceat(odd[np.minimum(place, 63)] * code, starts)
    mark = np.logical_or.reduceat((y[at] > 0) & (y[at] != IGNORE), starts)
    return at[starts], key, mark


def tidy(folder, name):
    """Some people write talk pages without accents. Those lines would teach the opposite of what
    we want: drop every line where words that always carry an accent in the articles have none."""
    n = 120_000_000
    _, key, mark = words_of(*(np.fromfile(folder / f"articles.{c}.bin", np.uint8, n) for c in "xy"))
    known, where = np.unique(key, return_inverse=True)
    total = np.bincount(where)
    always = known[(total >= 5) & (np.bincount(where, mark) > 0.95 * total)]
    x, y = (np.fromfile(folder / f"{name}.{c}.bin", np.uint8) for c in "xy")
    start, key, mark = words_of(x, y)
    ends = np.flatnonzero(x == NEWLINE)
    line = np.searchsorted(ends, start)
    due = np.isin(key, always)
    wanted = np.bincount(line[due], minlength=len(ends) + 1)
    missing = np.bincount(line[due & ~mark], minlength=len(ends) + 1)
    good = missing <= 0.2 * wanted
    keep = good[np.searchsorted(ends, np.arange(len(x)))]
    x[keep].tofile(folder / f"{name}.x.bin")
    y[keep].tofile(folder / f"{name}.y.bin")
    say(folder.name, name, f"{100 * (1 - keep.mean()):.1f}% dropped because the accents were missing")


def held_out(ab, folder):
    """Fetches the two outside test sets and returns their eight-word sequences."""
    guard = set()
    for name, fetch in (("tatoeba.txt", fetch_tatoeba), ("lindat.txt", fetch_lindat)):
        if not (folder / name).exists():
            say(ab.lang, "fetching", name)
            fetch(ab, folder / name)
        if (folder / name).exists():
            for line in (folder / name).read_text(encoding="utf-8").split("\n"):
                guard.update(grams(ab, line))
    return guard


def build(lang, mb, talk_mb, books_mb):
    ab = Alphabet(lang)
    folder = DATA / lang
    folder.mkdir(parents=True, exist_ok=True)
    guard = held_out(ab, folder)
    say(lang, "guarding", len(guard), "word sequences from the test sets")
    keep = Filter(ab)

    def usable(text):
        return [s for s in (keep(clean(l, lang)) for l in text.split("\n")) if s]

    def leaks(lines):
        return any(g in guard for l in lines for g in grams(ab, l))

    if mb:
        w, count = Writer(ab, folder, "articles"), dict(articles=0, dropped=0, dev=0, test=0)
        with open(folder / "dev.txt", "w", encoding="utf-8") as dev, open(folder / "test.txt", "w", encoding="utf-8") as test:
            for pid, text in wiki_articles(ab, mb * 4 * 10**6):
                lines = usable(text)
                if not lines:
                    continue
                count["articles"] += 1
                # one article in 100 stays out: half to watch the training, half for the final test
                bucket = int(hashlib.md5(str(pid).encode()).hexdigest(), 16) % 200
                if bucket < 2:
                    count["test" if bucket else "dev"] += 1
                    (test if bucket else dev).write("\n".join(lines) + "\n")
                elif leaks(lines):
                    count["dropped"] += 1
                else:
                    w.add("\n".join(lines))
                if count["articles"] % 50000 == 0:
                    say(lang, count, f"{w.n / 1e6:.0f}M characters")
                if w.n > mb * 10**6:
                    break
        w.close()
        say(lang, "articles done", count, f"{w.n / 1e6:.0f}M characters")
    for name, source, most in (("talk", talk_pages, talk_mb), ("books", books, books_mb)):
        if not most:
            continue
        keep.shortest = 25 if name == "talk" else 12        # dialogue has short lines
        w, count = Writer(ab, folder, name), 0
        for pid, text in source(ab, most * 4 * 10**6):
            lines = usable(text)
            if lines and not leaks(lines):
                count += 1
                w.add("\n".join(lines))
            if w.n > most * 10**6:
                break
        w.close()
        if lang != "vi":           # there Filter has thrown out everything without accents already
            tidy(folder, name)
        say(lang, name, "done", count, "pages", f"{w.n / 1e6:.0f}M characters")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser()
    p.add_argument("langs", nargs="+", choices=list(LANGUAGES))
    p.add_argument("--mb", type=int, default=250, help="million characters of articles")
    p.add_argument("--talk-mb", type=int, default=45, help="million characters of talk pages")
    p.add_argument("--books-mb", type=int, default=70, help="million characters from Wikisource, Wikiquote, Wikibooks and Wikivoyage")
    a = p.parse_args()
    for l in a.langs:
        build(l, a.mb, a.talk_mb, a.books_mb)
