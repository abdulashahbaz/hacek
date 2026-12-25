// Watches a text field and puts the accents back while somebody types.
//
// The rules that keep it calm:
//  - the word being typed is left alone until it is finished (or a short pause),
//  - a finished word can still change while the next few words arrive, then never again,
//  - a letter somebody typed with an accent, or corrected back, belongs to them,
//  - somebody who types the accents themselves is left in peace altogether.
import { Hacek, isLetter, load } from "./hacek.js";

const BY_HACEK = 1, BY_PERSON = 2, CHOSEN = 3;
const SLICE = 240;       // a long paste is worked through in pieces of this size, so the page never stands still

/**
 * @param {HTMLTextAreaElement|HTMLInputElement|string} field the field, or a selector
 * @param {Hacek|string} hacek a loaded language, or its code: then this returns a promise
 * @param {{ look?: number, pause?: number, onchange?: Function }} [options]
 *   look: how many earlier words may still change. pause: milliseconds until the last word is finished too.
 */
export function attach(field, hacek, options = {}) {
  if (typeof hacek === "string") return load(hacek).then((h) => attach(field, h, options));
  if (typeof field === "string") field = document.querySelector(field);
  if (!field || !("setRangeText" in field)) throw new Error("hacek: attach() needs a textarea or a text input");
  const { look = 3, pause = 700, onchange } = options;
  let text = field.value, who = new Uint8Array(text.length), busy = false, timer = 0, removed = null, open = [0, 0];
  let waiting = null, soon = 0;       // the part of a long paste that is still to do

  const plain = (ch) => hacek.plain.get(ch) ?? ch;
  const wordStart = (t, i) => { while (i > 0 && isLetter(t[i - 1])) i--; return i; };
  const wordEnd = (t, i) => { while (i < t.length && isLetter(t[i])) i++; return i; };
  function wordsBack(t, i, n) {
    i = wordStart(t, i);
    for (; n > 0 && i > 0; n--) { while (i > 0 && !isLetter(t[i - 1])) i--; i = wordStart(t, i); }
    return i;
  }
  function wordsOn(t, i, n) {
    i = wordEnd(t, i);
    for (; n > 0 && i < t.length; n--) { while (i < t.length && !isLetter(t[i])) i++; i = wordEnd(t, i); }
    return i;
  }

  /** Compares the field with what we knew and notes who wrote which letter. */
  function notice() {
    const now = field.value, max = Math.min(text.length, now.length);
    let a = 0, z = 0;
    while (a < max && text[a] === now[a]) a++;
    while (z < max - a && text[text.length - 1 - z] === now[now.length - 1 - z]) z++;
    const gone = text.slice(a, text.length - z), goneWho = who.slice(a, text.length - z), end = now.length - z;
    const next = new Uint8Array(now.length);
    next.set(who.subarray(0, a));
    next.set(who.subarray(text.length - z), end);
    for (let i = a; i < end; i++) {
      const mine = plain(now[i]) !== now[i];
      // the same letter came back without our accent: that was on purpose
      const before = i - a < gone.length && goneWho[i - a] === BY_HACEK ? gone[i - a] : removed?.at === i ? removed.ch : "";
      const undone = before && plain(before) === now[i];
      if (mine || undone) next[i] = BY_PERSON;
    }
    // a word with an accent from the keyboard is being written properly: hands off all of it
    for (let i = a; i < end; i++) {
      if (next[i] !== BY_PERSON || plain(now[i]) === now[i]) continue;
      next.fill(BY_PERSON, wordStart(now, i), wordEnd(now, i));
    }
    const moved = (p) => (p <= a ? p : Math.max(a, p + now.length - text.length));
    if (waiting) waiting = waiting.map(moved);
    removed = end === a && gone && goneWho[0] === BY_HACEK ? { at: a, ch: gone[0] } : end > a ? null : removed;
    text = now; who = next;
    return [a, end];
  }

  /** Does this person (or the text they pasted) have accents already? Then plain words are plain on purpose. */
  function writesAccents(from, to, better) {
    let own = 0, ours = 0;
    for (let i = wordsBack(text, from, 9); i < to; i++) {
      if (!isLetter(text[i])) continue;
      let theirs = false, wanted = false;
      for (; i < text.length && isLetter(text[i]); i++) {
        if (who[i] === BY_PERSON && plain(text[i]) !== text[i]) theirs = true;
        else if (who[i] === BY_HACEK || (i >= from && i < to && better[i] !== text[i])) wanted = true;
      }
      own += theirs; ours += wanted && !theirs;
    }
    return own > 1 && own > ours;
  }

  /** Fills in the accents of the words around [a, b), the rest of a long text a moment later. */
  function work(a, b, finish) {
    if (b - a > SLICE) {
      const stop = wordStart(text, a + SLICE) > a ? wordStart(text, a + SLICE) : a + SLICE;
      waiting = [stop, waiting ? Math.max(b, waiting[1]) : b];
      clearTimeout(soon);
      soon = setTimeout(later, 0);
      b = stop;
      finish = true;
    }
    fill(a, b, finish);
  }
  function later() {
    const [a, b] = waiting;
    waiting = null;
    work(a, Math.min(b, text.length), true);
    tell();
  }

  function fill(a, b, finish) {
    const caret = field.selectionEnd;
    let from = wordsBack(text, a, look), to = wordsOn(text, b, look);
    let skip = -1;
    if (!finish && b - a <= 1 && caret === b && isLetter(text[b - 1])) skip = wordStart(text, b);
    if (skip >= 0 && wordEnd(text, b) === to) to = skip;
    if (to <= from) { open = [from, wordEnd(text, b)]; return; }
    const typed = text.slice(0, from) + [...text.slice(from, to)].map((c, i) => (who[from + i] === BY_HACEK ? plain(c) : c)).join("") + text.slice(to);
    const locked = who.map((w) => (w >= BY_PERSON ? 1 : 0));
    if (skip >= 0) locked.fill(1, skip, wordEnd(text, b));
    let better = hacek.restoreRange(typed, from, to, locked);
    if (writesAccents(from, to, better)) better = text;
    let c0 = from, c1 = to;
    while (c0 < c1 && better[c0] === text[c0]) c0++;
    while (c1 > c0 && better[c1 - 1] === text[c1 - 1]) c1--;
    for (let i = from; i < to; i++) if (who[i] < BY_PERSON) who[i] = plain(better[i]) !== better[i] ? BY_HACEK : 0;
    if (c1 > c0) write(better.slice(c0, c1), c0, c1);
    text = field.value;
    open = [from, to];
  }

  function write(part, a, b) {
    const { selectionStart, selectionEnd, selectionDirection } = field;
    busy = true;
    // insertText keeps the browser's own undo working; letters keep their places, so the caret can go straight back
    let done = false;
    if (field.ownerDocument.activeElement === field) {
      field.setSelectionRange(a, b);
      done = field.ownerDocument.execCommand?.("insertText", false, part) && field.value.slice(a, b) === part;
    }
    if (!done) {
      field.setRangeText(part, a, b, "preserve");
      field.dispatchEvent?.(new Event("input", { bubbles: true }));      // so that React and friends hear of it
    }
    field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    busy = false;
  }

  const tell = () => onchange?.({ text, who, open });

  function oninput(e) {
    if (busy) return;
    const [a, b] = notice();
    clearTimeout(timer);
    if (!e?.isComposing) {
      work(a, b, false);
      timer = setTimeout(() => { if (field.value === text) { work(b, b, true); tell(); } }, pause);
    }
    tell();
  }
  function flush() {
    clearTimeout(timer);
    clearTimeout(soon);
    const [a, b] = notice();
    if (a !== b) fill(a, b, true); else fill(field.selectionEnd, field.selectionEnd, true);
    if (waiting) { const [c, d] = waiting; waiting = null; fill(c, d, true); }
    open = [text.length, text.length];
    tell();
  }

  field.addEventListener("input", oninput);
  field.addEventListener("compositionend", oninput);
  field.addEventListener("blur", flush);
  if (text) { work(0, text.length, true); tell(); }

  return {
    flush,
    /** Lets a person choose a form for one word. */
    choose(from, word) {
      const at = field.selectionEnd;
      who.fill(CHOSEN, from, from + word.length);
      write(word, from, from + word.length);
      field.setSelectionRange(at, at);
      text = field.value;
      tell();
    },
    detach() {
      clearTimeout(timer);
      clearTimeout(soon);
      field.removeEventListener("input", oninput);
      field.removeEventListener("compositionend", oninput);
      field.removeEventListener("blur", flush);
    },
  };
}
