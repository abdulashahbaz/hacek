"""Makes the three web fonts of the page out of Bricolage Grotesque (SIL OFL 1.1).

    python tools/build-fonts.py BricolageGrotesque[opsz,wdth,wght].ttf

  text.woff2     the font itself, cut down to the letters the page needs
  letters.woff2  the same letters, but every accented letter is drawn without its accent
  marks.woff2    only the accents, everything else is empty

All three have the same widths, so the last two lie exactly on top of each other
and the accents can have their own colour and their own movement.
"""
import sys
from pathlib import Path

import pathops
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "train"))
from letters import LANGUAGES, split  # noqa: E402

ACCENTED = sorted({c for _, _, s in LANGUAGES.values() for c in s + s.upper()} | {"İ", "ı"})
KEEP = "".join(map(chr, range(32, 127))) + "".join(ACCENTED) + "œŒæÆäöüßñ«»„“”‘’…·–—→←↑↓×¿¡©°%\u00a0ḱ"
WEIGHT = 700


def shrink(font, path):
    o = subset.Options()
    o.flavor, o.layout_features, o.name_IDs = "woff2", ["kern", "mark", "ccmp", "locl", "liga"], ["*"]
    s = subset.Subsetter(o)
    s.populate(text=KEEP)
    s.subset(font)
    font.flavor = "woff2"
    font.save(path)
    print(path.name, path.stat().st_size // 1000, "KB")


def outline(glyphs, name):
    p = pathops.Path()
    glyphs[name].draw(p.getPen(glyphSet=glyphs))
    p.simplify(fix_winding=True, keep_starting_points=False)
    return p


def main(source):
    out = ROOT / "page" / "fonts"
    var = instantiateVariableFont(TTFont(source), {"opsz": 40, "wdth": 100})
    shrink(var, out / "text.woff2")

    for which in ("letters", "marks"):
        font = instantiateVariableFont(TTFont(source), {"opsz": 40, "wdth": 100, "wght": WEIGHT})
        glyphs, cmap, glyf = font.getGlyphSet(), font.getBestCmap(), font["glyf"]
        new = {}
        for name in set(cmap.values()):
            if which == "marks":
                new[name] = pathops.Path()
        for ch in ACCENTED:
            if ord(ch) not in cmap:
                raise SystemExit(f"the font has no {ch}")
            base, mark = split(ch)
            full = outline(glyphs, cmap[ord(ch)])
            if ch == "ı":                       # its accent is a missing dot: colour the whole letter
                new[cmap[ord(ch)]] = full if which == "marks" else pathops.Path()
                continue
            plain = base.upper() if ch != ch.lower() else base
            if plain == "i" and mark != "dot-below":
                plain = "ı"                     # í has no dot under its accent
            body = outline(glyphs, cmap[ord(plain)])
            if which == "letters":
                new[cmap[ord(ch)]] = body
                continue
            rest = pathops.op(full, body, pathops.PathOp.DIFFERENCE)
            clean = pathops.Path()
            for c in rest.contours:             # forget slivers left by rounding
                if abs(c.area) > 60:
                    c.draw(clean.getPen())
            new[cmap[ord(ch)]] = clean
        widths = dict(font["hmtx"].metrics)
        for name, path in new.items():
            pen = TTGlyphPen(None)
            path.convertConicsToQuads()
            path.draw(Cu2QuPen(pen, 1.0, reverse_direction=False))
            g = pen.glyph()
            glyf[name] = g
            g.recalcBounds(glyf)
            font["hmtx"][name] = (widths[name][0], getattr(g, "xMin", 0) or 0)
        for r in font["name"].names:            # a changed font gets its own name
            if r.nameID in (1, 3, 4, 6, 16):
                r.string = f"Hacek{which.title()}"
        shrink(font, out / f"{which}.woff2")


main(sys.argv[1])
