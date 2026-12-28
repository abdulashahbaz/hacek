// Watches a text field and puts the accents back while somebody types.
//
// The rules that keep it calm:
//  - the word being typed is left alone until it is finished (or a short pause),
//  - a finished word can still change while the next few words arrive, then never again,
//  - a letter somebody typed with an accent, or corrected back, belongs to them,
//  - somebody who types the accents themselves is left in peace altogether,
//  - after undo and redo nothing is written until the next key: writing would throw away what can be redone,
//  - when in doubt, the text stays as it is.
import { isAccented, isLetter, isLoose, load, protectedSpans } from "./hacek.js";

const BY_HACEK = 1, BY_PERSON = 2, CHOSEN = 3;
const SLICE = 240;       // a long paste is worked through in pieces of this size, so the page never stands still
const SOON = 2000;       // Enter finishes this much of it at once
const MEMORY = 400000;   // characters remembered for undo and redo

// The field in which an input method is putting a word together. Watched from the start, because a model may arrive
// in the middle of a word, and writing into the field then would double its letters.
let composing = null;
for (const name of ["compositionstart", "compositionend"]) {
  globalThis.document?.addEventListener(name, (e) => { composing = name === "compositionstart" ? e.composedPath()[0] : null; }, true);
}

/**
 * @param {HTMLTextAreaElement|HTMLInputElement|string} field the field, or a selector
 * @param {import("./hacek.js").Hacek|string} hacek a loaded language, or its code: then this returns a promise
 * @param {{ look?: number, pause?: number, onchange?: Function }} [options]
 *   look: how many earlier words may still change. pause: milliseconds until the last word is finished too.
 *   onchange({ text, who, open, left }): who wrote each letter (1 is háček), which part may still change,
 *   and how many characters of a long paste are still to do.
 */
export function attach(field, hacek, options = {}) {
  const wanted = field;
  if (typeof field === "string") field = document.querySelector(field);
  if (!field) throw new Error(`hacek: attach() found no field for ${JSON.stringify(wanted)}`);
  if (!("setRangeText" in field) || !/^(textarea|text|search)$/.test(field.type ?? "text")) {
    throw new TypeError(`hacek: attach() needs a <textarea> or an <input> of type text or search, not <${field.localName}${field.type ? ` type="${field.type}"` : ""}>`);
  }
  if (typeof hacek === "string") return load(hacek).then((h) => attach(field, h, options));
  const { look = 3, pause = 700, onchange } = options, page = field.ownerDocument;
  let text = "", who = new Uint8Array(0), busy = false, quiet = false, timer = 0, removed = null, open = [0, 0];
  let waiting = null, soon = 0;       // the part of a long paste that is still to do
  let late = composing === field;     // we came in the middle of a word: the whole text is still to do after it
  let chosen = 0, cut = -1;           // letters selected before this key; where the last single letter was taken away
  const past = new Map();             // text -> { who, caret }, for undo and redo
  let kept = 0;

  const plain = (ch) => hacek.plain.get(ch) ?? ch;
  const inWord = (ch) => isLetter(ch) || isLoose(ch);
  const wordStart = (t, i) => { while (i > 0 && inWord(t[i - 1])) i--; return i; };
  const wordEnd = (t, i) => { while (i < t.length && inWord(t[i])) i++; return i; };
  function wordsBack(t, i, n) {
    i = wordStart(t, i);
    for (; n > 0 && i > 0; n--) { while (i > 0 && !inWord(t[i - 1])) i--; i = wordStart(t, i); }
    return i;
  }
  function wordsOn(t, i, n) {
    i = wordEnd(t, i);
    for (; n > 0 && i < t.length; n--) { while (i < t.length && !inWord(t[i])) i++; i = wordEnd(t, i); }
    return i;
  }

  function remember() {
    if (past.delete(text)) kept -= text.length;
    past.set(text, { who: who.slice(), caret: field.selectionEnd });
    kept += text.length;
    for (const [old] of past) {
      if (kept <= MEMORY || old === text) break;
      past.delete(old);
      kept -= old.length;
    }
  }

  /** We lost count: take the text as it is, and as the person's own. */
  function giveUp() {
    text = field.value;
    who = new Uint8Array(text.length).fill(BY_PERSON);
    waiting = null;
  }

  /** Compares the field with what we knew and notes who wrote which letter. */
  function notice() {
    if (who.length !== text.length) giveUp();
    const now = field.value, max = Math.min(text.length, now.length);
    let a = 0, z = 0;
    while (a < max && text[a] === now[a]) a++;
    while (z < max - a && text[text.length - 1 - z] === now[now.length - 1 - z]) z++;
    const gone = text.slice(a, text.length - z), goneWho = who.slice(a, text.length - z), end = now.length - z;
    // Only one letter at a time is a correction. Whoever takes away more, or a whole word letter by letter, starts anew.
    const single = gone.length === 1 && chosen < 2, less = single && end === a, inside = inWord(now[a - 1] ?? "") || inWord(now[a] ?? "");
    const anew = less && !inside && (cut === a || cut === a + 1);
    const next = new Uint8Array(now.length);
    next.set(who.subarray(0, a));
    next.set(who.subarray(text.length - z), end);
    for (let i = a; i < end; i++) {
      const mine = isAccented(now[i]) || isLoose(now[i]);
      // the same letter came back without our accent: that was on purpose
      const before = i === a && single && goneWho[0] === BY_HACEK ? gone : removed?.at === i ? removed.ch : "";
      const undone = before && plain(before) === now[i];
      if (mine || undone) next[i] = BY_PERSON;
    }
    // a word with an accent from the keyboard is being written properly: hands off all of it
    for (let i = a; i < end; i++) {
      if (next[i] !== BY_PERSON || !(isAccented(now[i]) || isLoose(now[i]))) continue;
      next.fill(BY_PERSON, wordStart(now, i), wordEnd(now, i));
    }
    const moved = (p) => (p <= a ? p : Math.max(a, p + now.length - text.length));
    if (waiting) waiting = waiting.map(moved);
    if (less && !anew && goneWho[0] === BY_HACEK) removed = { at: a, ch: gone };
    else if (end > a || anew || gone.length > 1) removed = null;
    if (gone || end > a) cut = less && inWord(gone) ? a : -1;
    chosen = 0;
    text = now; who = next;
    return [a, end];
  }

  /** Does this person (or the text they pasted) have accents already? Then plain words are plain on purpose. */
  function writesAccents(from, to, better) {
    let own = 0, ours = 0;
    for (let i = wordsBack(text, from, 9); i < to; i++) {
      if (!inWord(text[i])) continue;
      let theirs = false, wanted = false;
      for (; i < text.length && inWord(text[i]); i++) {
        if (who[i] === BY_PERSON && (plain(text[i]) !== text[i] || isLoose(text[i]))) theirs = true;
        else if (who[i] === BY_HACEK || (i >= from && i < to && better[i] !== text[i])) wanted = true;
      }
      own += theirs; ours += wanted && !theirs;
    }
    return own > 1 && own > ours;
  }

  /** Fills in the accents of the words around [a, b), the rest of a long text a moment later. */
  function work(a, b, finish) {
    if (b - a > SLICE) {
      const stop = waiting ? a : wordStart(text, a + SLICE) > a ? wordStart(text, a + SLICE) : a + SLICE;
      waiting = waiting ? [Math.min(stop, waiting[0]), Math.max(b, waiting[1])] : [stop, b];
      clearTimeout(soon);
      soon = setTimeout(later, 0);
      if (stop === a) return;
      b = stop;
      finish = true;
    }
    fill(a, b, finish);
  }
  const later = safely(() => {
    if (!waiting) return;
    if (composing === field) { soon = setTimeout(later, 100); return; }
    const [a, b] = waiting;
    waiting = null;
    work(a, Math.min(b, text.length), true);
    tell();
  });

  function fill(a, b, finish) {
    const caret = field.selectionEnd;
    let from = wordsBack(text, a, look), to = wordsOn(text, b, look);
    // an address shows itself only at its dot or its @: take back what we put into it before that
    for (const [s, e] of protectedSpans(text, a, b)) {
      if (e < a || s > b || text.slice(s, e).includes("\n")) continue;
      const first = who.indexOf(BY_HACEK, s), last = who.lastIndexOf(BY_HACEK, e - 1);
      if (first >= 0 && first < e) { from = Math.min(from, first); to = Math.max(to, last + 1); }
    }
    let skip = -1;
    if (!finish && b - a <= 1 && caret === b && isLetter(text[b - 1])) skip = wordStart(text, b);
    if (skip >= 0 && wordEnd(text, b) === to) to = skip;
    if (to <= from) { open = [from, wordEnd(text, b)]; return; }
    let typed = "";
    for (let i = from; i < to; i++) typed += who[i] === BY_HACEK ? plain(text[i]) : text[i];
    typed = text.slice(0, from) + typed + text.slice(to);
    const locked = who.map((w) => (w >= BY_PERSON ? 1 : 0));
    if (skip >= 0) locked.fill(1, skip, wordEnd(text, b));
    let better = hacek.restoreRange(typed, from, to, locked);
    if (writesAccents(from, to, better)) better = text;
    let c0 = from, c1 = to;
    while (c0 < c1 && better[c0] === text[c0]) c0++;
    while (c1 > c0 && better[c1 - 1] === text[c1 - 1]) c1--;
    for (let i = from; i < to; i++) if (who[i] < BY_PERSON) who[i] = plain(better[i]) !== better[i] ? BY_HACEK : 0;
    open = [from, to];
    if (c1 > c0) write(better.slice(c0, c1), c0, c1);
    remember();
  }

  function write(part, a, b) {
    const { selectionStart, selectionEnd, selectionDirection } = field, want = text.slice(0, a) + part + text.slice(b);
    busy = true;
    // insertText keeps the browser's own undo working; letters keep their places, so the caret can go straight back
    let done = false;
    if (page.activeElement === field) {
      field.setSelectionRange(a, b);
      done = page.execCommand?.("insertText", false, part);
    }
    if (!done) {
      field.setRangeText(part, a, b, "preserve");
      field.dispatchEvent?.(new Event("input", { bubbles: true }));      // so that React and friends hear of it
    }
    field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    busy = false;
    text = want;
    if (field.value !== want) giveUp();                                  // the page made something else of it
  }

  const tell = () => onchange?.({ text, who, open, left: waiting ? waiting[1] - waiting[0] : 0 });

  /** Whatever goes wrong in here, the person can go on typing. */
  function safely(f) {
    return (e) => {
      try { f(e); } catch (error) { busy = false; giveUp(); console.error("hacek:", error); }
    };
  }

  /** Just before a key does its work: has the page changed the text itself, as a chat does that empties its field? */
  const onbeforeinput = safely(() => {
    if (busy) return;
    chosen = field.selectionEnd - field.selectionStart;
    if (field.value === text || late) return;
    const n = chosen;
    notice();
    removed = null; cut = -1; chosen = n;
  });

  const oninput = safely((e) => {
    if (busy) return;
    clearTimeout(timer);
    const was = text, whose = who, [a, b] = notice();
    quiet = /^history/.test(e?.inputType);
    if (quiet) {
      clearTimeout(soon);
      waiting = null;
      // this text was here before, so whose accents they are is known. An accent that was undone stays away
      const then = past.get(text), undone = (i) => was.length === text.length && whose[i] === BY_HACEK && was[i] !== text[i] && plain(was[i]) === text[i];
      if (then) {
        who = then.who.map((w, i) => (undone(i) ? BY_PERSON : w));
        field.setSelectionRange(then.caret, then.caret);        // the browser selects the letters we had changed: the next key would replace them
      }
      remember();
      open = [text.length, text.length];
      return tell();
    }
    remember();
    if (!e?.isComposing) {
      if (late) work(0, text.length, false); else work(a, b, false);
      late = false;
      timer = setTimeout(safely(() => { if (field.value === text && composing !== field) { work(b, b, true); tell(); } }), pause);
    }
    tell();
  });

  /** Finishes the last words, and at most `most` characters of a long paste. */
  function settle(most) {
    if (busy) return;
    clearTimeout(timer);
    const [a, b] = notice();
    if (quiet && a === b) return;
    if (a !== b) work(a, b, true); else fill(field.selectionEnd, field.selectionEnd, true);
    if (waiting && waiting[1] - waiting[0] <= most) {
      const [c, d] = waiting;
      waiting = null;
      clearTimeout(soon);
      fill(c, d, true);
    }
    if (!waiting) open = [text.length, text.length];
    tell();
  }
  const flush = safely(() => settle(Infinity)), onblur = safely(() => settle(0));
  // before the page hears of it: what is sent has its accents
  const onsubmit = (e) => { if (field.form && e.target === field.form) flush(); };
  const onkeydown = safely((e) => {
    if (e.target !== field || e.isComposing) return;
    if (e.key === "Enter") settle(SOON); else if (e.key === "Tab") settle(0);
  });
  // The last word is finished before the field is left: only a field with the focus can be written to in a way that undo understands
  const onpointerdown = safely((e) => { if (page.activeElement === field && e.target !== field && composing !== field) settle(0); });

  field.addEventListener("beforeinput", onbeforeinput);
  field.addEventListener("input", oninput);
  field.addEventListener("compositionend", oninput);
  field.addEventListener("blur", onblur);
  page.addEventListener?.("submit", onsubmit, true);
  page.addEventListener?.("keydown", onkeydown, true);
  page.addEventListener?.("pointerdown", onpointerdown, true);
  if (field.value && !late) safely(() => { notice(); work(0, text.length, true); tell(); })();

  return {
    flush,
    /** Lets a person choose a form for one word. */
    choose(from, word) {
      const at = field.selectionEnd;
      who.fill(CHOSEN, from, from + word.length);
      write(word, from, from + word.length);
      field.setSelectionRange(at, at);
      remember();
      tell();
    },
    detach() {
      clearTimeout(timer);
      clearTimeout(soon);
      field.removeEventListener("beforeinput", onbeforeinput);
      field.removeEventListener("input", oninput);
      field.removeEventListener("compositionend", oninput);
      field.removeEventListener("blur", onblur);
      page.removeEventListener?.("submit", onsubmit, true);
      page.removeEventListener?.("keydown", onkeydown, true);
      page.removeEventListener?.("pointerdown", onpointerdown, true);
    },
  };
}
