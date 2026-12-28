"""Which letters exist in each language, and how text becomes numbers.

The network never sees or writes text. It gets one number per character (the
plain letter, accents removed) and answers with one mark per letter. The mark
is chosen only among those the language allows on that letter, so letters can
never be added, dropped or swapped.
"""
import unicodedata
import numpy as np

# To add a language: add a line here, then run data.py, train.py and export.py.
LANGUAGES = {
    "vi": ("Tiếng Việt", "vie", "àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ"),
    "cs": ("Čeština", "ces", "áčďéěíňóřšťúůýž"),
    "pl": ("Polski", "pol", "ąćęłńóśźż"),
    "ro": ("Română", "ron", "ăâîșț"),
    "hu": ("Magyar", "hun", "áéíóöőúüű"),
    "tr": ("Türkçe", "tur", "çğıöşüâîû"),
    "fr": ("Français", "fra", "àâçéèêëîïôùûüÿ"),
    "es": ("Español", "spa", "áéíóúüñ"),
    "pt": ("Português", "por", "áâãàçéêíóôõú"),
    "sk": ("Slovenčina", "slk", "áäčďéíĺľňóôŕšťúýž"),
    "hr": ("Hrvatski", "hrv", "čćđšž"),
}

# Accented letters that Unicode does not split into letter plus mark.
UNSPLIT = {"đ": ("d", "stroke"), "ł": ("l", "stroke"), "ı": ("i", "dotless")}

# Input numbers. 0 means "outside the text".
OTHER, SPACE, NEWLINE, DIGIT, FOREIGN = 1, 2, 3, 4, 5
PUNCT = {".": 6, ",": 7, "!": 8, "?": 9, "'": 10, "’": 10, "‘": 10, '"': 11, "“": 11, "”": 11, "„": 11,
         "«": 11, "»": 11, "-": 12, "–": 12, "\u2014": 12, "(": 13, ")": 14, ":": 15, ";": 16, "/": 17, "…": 6}
LETTER_A = 18              # a..z are 18..43
VOCAB = LETTER_A + 26
UPPER = 0x80               # added to the input number of a capital letter
IGNORE = 255


def split(ch):
    """'ế' -> ('e', 'circumflex+acute'). Plain letters get the mark ''."""
    low = ch.lower() if ch != "İ" else "i"
    if low in UNSPLIT:
        return UNSPLIT[low]
    d = unicodedata.normalize("NFD", low)
    if len(d) == 1 or not ("a" <= d[0] <= "z"):
        return low, ""
    names = [unicodedata.name(c).replace("COMBINING ", "").replace(" ", "-").lower() for c in d[1:]]
    return d[0], "+".join(names)


class Alphabet:
    """All tables for one language, as arrays indexed by code point."""

    def __init__(self, lang):
        self.lang = lang
        self.name, self.iso3, accented = LANGUAGES[lang]
        self.marks = [""] + sorted({split(c)[1] for c in accented})
        n = len(self.marks)
        # out[mark][letter][case] is the resulting character, "" if not allowed
        self.out = [[["", ""] for _ in range(26)] for _ in range(n)]
        variants = {}
        for c in accented:
            variants.setdefault(split(c)[0], []).append(c)
        for base, chars in variants.items():
            for c in [base, *chars]:
                m = self.marks.index(split(c)[1])
                up = c.upper()
                if lang == "tr" and c == "i":
                    up = "İ"          # Turkish: i/İ and ı/I are two different letters
                self.out[m][ord(base) - 97] = [c, up]
        self.valid = np.array([[bool(self.out[m][b][0]) for b in range(26)] for m in range(n)])
        self._tables()

    def _tables(self):
        size = 0x10000
        x = np.full(size, OTHER, np.uint8)
        y = np.full(size, IGNORE, np.uint8)
        plain = np.arange(size, dtype=np.uint32)
        for cp in range(size):
            if 0xD800 <= cp < 0xE000:
                continue
            ch = chr(cp)
            if ch.isalpha():
                x[cp] = FOREIGN
                base, _ = split(ch)
                if len(base) == 1 and "a" <= base <= "z":
                    up = ch != ch.lower()
                    x[cp] = (LETTER_A + ord(base) - 97) | (UPPER if up else 0)
                    plain[cp] = ord(base.upper() if up else base)
            elif ch.isdigit():
                x[cp] = DIGIT
            elif ch == "\n":
                x[cp] = NEWLINE
            elif ch.isspace():
                x[cp] = SPACE
            elif ch in PUNCT:
                x[cp] = PUNCT[ch]
        for m in range(len(self.marks)):
            for b in range(26):
                for ch in self.out[m][b]:
                    if ch:
                        y[ord(ch)] = m
        self.x, self.y, self.plain = x, y, plain

    def encode(self, text):
        """text -> (input numbers, right answers). IGNORE where there is no choice."""
        cp = codepoints(text)
        return self.x[cp], self.y[cp]

    def strip(self, text):
        """Text as people type it: every accent gone, everything else kept."""
        cp = codepoints(text)
        return self.plain[cp].astype("<u4").tobytes().decode("utf-32-le")


def codepoints(text):
    cp = np.frombuffer(text.encode("utf-32-le"), "<u4")
    return np.where(cp < 0x10000, cp, 0xFFFD)


def clean(text, lang=None):
    text = unicodedata.normalize("NFC", text)
    if lang == "ro":     # old Romanian keyboards wrote the Turkish letters
        text = text.translate(str.maketrans("şţŞŢ", "șțȘȚ"))
    if lang == "tr":     # "İ".lower() in most programming languages is an i and a loose dot
        text = text.replace("i\u0307", "i")
    return text.replace("\u00a0", " ").replace("\u200b", "").replace("\ufeff", "")


if __name__ == "__main__":
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    for lang in LANGUAGES:
        a = Alphabet(lang)
        print(lang, len(a.marks), a.marks if len(a.marks) < 10 else "...", a.strip(a.name))
