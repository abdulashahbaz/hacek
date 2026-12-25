"""Word accuracy: a word counts only if every letter in it is right."""
import numpy as np

from letters import FOREIGN, IGNORE, LETTER_A, NEWLINE, SPACE


def word_ids(x):
    """Numbers the words of an encoded text, 0 for the gaps. A word is what stands
    between two spaces, if it has at least one letter: the counting of Naplava et al."""
    code = x & 0x7F
    inside = (code != SPACE) & (code != NEWLINE)
    ids = np.where(inside, np.cumsum(inside & ~np.concatenate([[False], inside[:-1]])), 0)
    letter = (code >= LETTER_A) | (code == FOREIGN)
    has = np.bincount(ids[letter], minlength=ids.max() + 1) > 0
    has[0] = False
    return np.where(has[ids], (np.cumsum(has) * has)[ids], 0)


def word_hits(x, y, pred, plain_ok):
    """One boolean per word. `plain_ok` marks characters that reach the reader
    unchanged when we do nothing, so accents from other languages, which the
    network cannot write, count as mistakes."""
    ids = word_ids(x)
    good = np.where(y == IGNORE, plain_ok, pred == y)
    return np.bincount(ids[~good], minlength=ids.max() + 1)[1:] == 0
