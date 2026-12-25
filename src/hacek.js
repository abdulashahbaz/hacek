// hacek: type without accents, they come back.
//
//   import { load, attach } from "hacek";
//   const vi = await load("vi");
//   vi.restore("toi khong biet");               // "tôi không biết"
//   attach(document.querySelector("textarea"), vi);
//
// The network only picks a mark for each letter. It cannot add, drop or swap
// letters, and an accent that somebody typed is never touched.
import { Net, encode } from "./net.js";

const LETTER = /\p{L}/u;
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
    const hands = new Uint8Array(text.length), out = text.split("");
    for (const [s, e] of protectedSpans(text, from, to)) hands.fill(1, s, e);
    for (let a = from; a < to; a += STEP) {
      const b = Math.min(to, a + STEP), scores = this.net.score(a, b), rows = this.net.rows;
      for (let i = a; i < b; i++) {
        const list = this.choices.get(text[i]);
        if (!list || hands[i] || locked?.[i]) continue;
        const o = (i - a) * rows;
        let best = list[0];
        for (const c of list) if (scores[o + c[0]] > scores[o + best[0]]) best = c;
        out[i] = best[1];
      }
    }
    return out.join("");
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

// Web and mail addresses, @names, #tags, paths, file names, code: hands off.
const SIGNS = /[@#\\_=<>{}[\]|~^$]|:\/\/|^www\./;
const FILE = /\p{L}\.(?:com|net|org|edu|gov|info|io|dev|app|vn|fr|br|pl|cz|hu|uk|js|ts|py|html?|css|json|md|txt|pdf|docx?|xlsx?|csv|jpe?g|png|gif|zip|mp[34])(?!\p{L})/u;
const MIXED = /\p{L}\p{Nd}|\p{Nd}\p{L}/u;               // mp3, x2, 10km
const CAMEL = /\p{Ll}\p{Lu}/u;                          // camelCase, iPhone
const WORDY = /[\p{L}\p{Nd}]/u;

/** Parts of text.slice(from, to) that must stay exactly as typed: [[from, to], ...]. */
export function protectedSpans(text, from = 0, to = text.length) {
  from = text.lastIndexOf("\n", from - 1) + 1;            // `code` can begin anywhere in the line
  const stop = text.indexOf("\n", to), part = text.slice(from, stop < 0 ? text.length : stop), spans = [];
  for (const m of part.matchAll(/`[^`\n]*`/g)) spans.push([from + m.index, from + m.index + m[0].length]);
  for (const m of part.matchAll(/\S+/g)) {
    let end = m[0].length;                                // "qua^^" and "di~" are words with a smile
    while (end > 0 && !WORDY.test(m[0][end - 1])) end--;
    const word = m[0].slice(0, end);
    if (SIGNS.test(word) || MIXED.test(word) || CAMEL.test(word) || FILE.test(word)) spans.push([from + m.index, from + m.index + end]);
  }
  return spans;
}

export const isLetter = (ch) => ch !== undefined && LETTER.test(ch);
export { attach } from "./attach.js";
