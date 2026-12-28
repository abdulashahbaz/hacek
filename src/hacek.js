// hacek: type without accents, they come back.
//
//   import { load, attach } from "hacek";
//   const vi = await load("vi");
//   vi.restore("toi khong biet");               // "tôi không biết"
//   attach(document.querySelector("textarea"), vi);
//
// The network only picks a mark for each letter: without accents the text is the
// same as before, letter for letter. An accent that somebody typed is never touched.
import { Net, encode, isLatin } from "./net.js";

const LETTER = /\p{L}/u;
const LOOSE = /[\u0300-\u036f]/;       // an accent that is a character of its own, as macOS likes to write them
const STEP = 256;

/** Loads one language. `where` is the folder or a function that returns the bytes of a model. */
export async function load(lang, where = new URL("../models/", import.meta.url)) {
  let bytes;
  if (typeof where === "function") bytes = await where(lang);
  else {
    const url = new URL(`${lang}.bin`, where);
    if (url.protocol === "file:" && typeof process !== "undefined") {
      const { readFile } = await import("node:fs/promises");
      const b = await readFile(url).catch(() => { throw new Error(`hacek: there is no model for "${lang}" in ${where}`); });
      bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    } else {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`hacek: could not load ${url} (${r.status})`);
      bytes = await r.arrayBuffer();
    }
  }
  return new Hacek(bytes);
}

export class Hacek {
  constructor(bytes) {
    this.net = new Net(bytes);
    this.lang = this.net.info.lang;
    this.name = this.net.info.name;
    // plain letter -> [[mark, letter with that mark], ...]
    this.choices = new Map();
    this.plain = new Map();
    this.net.info.forms.forEach((s, mark) => {
      for (let i = 0; i < s.length; i += 2) {
        if (!this.choices.has(s[i])) this.choices.set(s[i], []);
        this.choices.get(s[i]).push([mark, s[i + 1]]);
        if (!(this.lang === "tr" && s[i + 1] === "I")) this.plain.set(s[i + 1], s[i]);
      }
    });
    // older Romanian text has a cedilla where the comma belongs
    if (this.lang === "ro") for (const [old, plain] of ["şs", "ţt", "ŞS", "ŢT"]) this.plain.set(old, plain);
  }

  /** The text as somebody in a hurry would type it. */
  strip(text) {
    let out = "";
    for (let i = 0; i < text.length; i++) out += this.plain.get(text[i]) ?? text[i];
    return out;
  }

  /** Puts the accents back. Same length as before, character for character. */
  restore(text) {
    return this.restoreRange(text, 0, text.length);
  }

  /** Like restore(), but only changes characters in [from, to). The rest is read as context. */
  restoreRange(text, from, to, locked) {
    this.read(text);
    const hands = new Uint8Array(to - from), out = text.slice(from, to).split("");
    for (const [s, e] of protectedSpans(text, from, to)) if (e > from && s < to) hands.fill(1, Math.max(0, s - from), e - from);
    for (let a = from; a < to; a += STEP) {
      const b = Math.min(to, a + STEP), scores = this.net.score(a, b), rows = this.net.rows;
      for (let i = a; i < b; i++) {
        const list = this.choices.get(text[i]);
        if (!list || hands[i - from] || locked?.[i]) continue;
        const o = (i - a) * rows;
        let best = list[0];
        for (const c of list) if (scores[o + c[0]] > scores[o + best[0]]) best = c;
        out[i - from] = best[1];
      }
    }
    return text.slice(0, from) + out.join("") + text.slice(to);
  }

  /** The likeliest ways to write one word, best first: [{ word, p }]. */
  alternatives(text, from, to, count = 5) {
    this.read(text);
    const scores = this.net.score(from, to), rows = this.net.rows;
    let beam = [["", 1]];
    for (let i = from; i < to; i++) {
      const list = this.choices.get(this.plain.get(text[i]) ?? text[i]);
      if (!list) { beam.forEach((b) => (b[0] += text[i])); continue; }
      const s = list.map(([m]) => scores[(i - from) * rows + m]), top = Math.max(...s);
      const e = s.map((v) => Math.exp(v - top)), sum = e.reduce((x, y) => x + y);
      beam = beam.flatMap(([w, p]) => list.map(([, ch], k) => [w + ch, (p * e[k]) / sum]))
        .sort((x, y) => y[1] - x[1]).slice(0, 40);
    }
    return beam.slice(0, count).map(([word, p]) => ({ word, p }));
  }

  read(text) {
    const codes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) codes[i] = encode(text[i]);
    this.net.read(codes);
  }
}

// Hands off: web and mail addresses, @names, #tags, paths, file names, code, and letters with loose accents.
const SIGNS = /[@#\\_=<>{}[\]|~^$]|:\/\/|^www\.|^\.{0,2}\//;
const DOTTED = /[\p{L}\p{Nd}]\.[\p{L}\p{Nd}]/u;          // adevarul.ro, readme.txt
const NAME = /[\p{L}\p{Nd}]@/u;                         // a mail address, as soon as the @ is there
const MIXED = /\p{L}\p{Nd}|\p{Nd}\p{L}/u;               // mp3, x2, 10km
const CAMEL = /\p{Ll}\p{Lu}/u;                          // camelCase, iPhone
const SPACE = /\s/;
const WORDY = /[\p{L}\p{Nd}]/u;

/** Parts of the text around [from, to) that must stay exactly as typed: [[from, to], ...]. */
export function protectedSpans(text, from = 0, to = text.length) {
  const spans = [];
  if (text.includes("```")) {                           // from a line that begins with ``` to the next one, or to the end
    let open = -1;
    for (const m of text.matchAll(/^[ \t]*```.*$/gm)) {
      if (open < 0) open = m.index;
      else { spans.push([open, m.index + m[0].length]); open = -1; }
    }
    if (open >= 0) spans.push([open, text.length]);
  }
  const line = text.lastIndexOf("\n", from - 1) + 1, stop = text.indexOf("\n", to);      // `code` can begin anywhere in the line
  for (const m of text.slice(line, stop < 0 ? text.length : stop).matchAll(/`[^`\n]*`/g)) spans.push([line + m.index, line + m.index + m[0].length]);
  while (from > 0 && !SPACE.test(text[from - 1])) from--;
  while (to < text.length && !SPACE.test(text[to])) to++;
  const part = text.slice(from, to);
  if (LOOSE.test(part)) for (const m of part.matchAll(/[\p{L}\u0300-\u036f]+/gu)) if (LOOSE.test(m[0])) spans.push([from + m.index, from + m.index + m[0].length]);
  for (const m of part.matchAll(/\S+/g)) {
    let end = m[0].length;                                // "qua^^" and "di~" are words with a smile
    while (end > 0 && !WORDY.test(m[0][end - 1])) end--;
    const word = m[0].slice(0, end);
    if (SIGNS.test(word) || MIXED.test(word) || CAMEL.test(word) || DOTTED.test(word) || NAME.test(m[0])) spans.push([from + m.index, from + m.index + end]);
  }
  return spans;
}

export const isLetter = (ch) => ch !== undefined && LETTER.test(ch);
export const isLoose = (ch) => ch !== undefined && LOOSE.test(ch);
/** Is this a Latin letter with an accent, of whatever language? */
export const isAccented = (ch) => ch > "\x7f" && isLatin(ch);
export { attach } from "./attach.js";
