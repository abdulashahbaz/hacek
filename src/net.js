// Runs the network. Remembers what it calculated for the text so far, so a new
// letter costs only the few positions that can see it, not the whole text.
import kernel from "./kernel.js";

const PUNCT = { ".": 6, "…": 6, ",": 7, "!": 8, "?": 9, "'": 10, "’": 10, "‘": 10, '"': 11, "“": 11, "”": 11, "„": 11,
  "«": 11, "»": 11, "-": 12, "–": 12, "\u2014": 12, "(": 13, ")": 14, ":": 15, ";": 16, "/": 17 };
const OTHER = 1, SPACE = 2, NEWLINE = 3, DIGIT = 4, FOREIGN = 5, LETTER_A = 18, UPPER = 0x80;
const UNSPLIT = { "đ": "d", "ł": "l", "ı": "i" };
const ROOM = 1024;     // positions kept in memory
const EDGE = 16;       // empty positions before the text begins

const numbers = new Map();

/** The number the network sees for one character. Accents are not visible to it. */
export function encode(ch) {
  let v = numbers.get(ch);
  if (v !== undefined) return v;
  if (/\p{L}/u.test(ch)) {
    const low = ch === "İ" ? "i" : ch.toLowerCase();
    const base = UNSPLIT[low] || low.normalize("NFD")[0];
    v = base >= "a" && base <= "z" ? (LETTER_A + base.charCodeAt(0) - 97) | (ch !== ch.toLowerCase() ? UPPER : 0) : FOREIGN;
  } else if (/\p{Nd}/u.test(ch)) v = DIGIT;
  else if (ch === "\n") v = NEWLINE;
  else if (/\s/u.test(ch)) v = SPACE;
  else v = PUNCT[ch] || OTHER;
  numbers.set(ch, v);
  return v;
}

/** A letter that is one of a to z when its accents are taken off. */
export const isLatin = (ch) => (encode(ch) & 0x7f) >= LETTER_A;

export class Net {
  /** @param {ArrayBuffer} file a model written by train/export.py */
  constructor(file) {
    const view = new DataView(file);
    if (view.getUint32(0, true) !== 0x314b4348) throw new Error("hacek: this is not a hacek model file");
    const size = view.getUint32(4, true);
    this.info = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size)));
    this.at = 8 + size;
    this.file = file;
    const { d, h, shape, marks } = this.info;
    this.d = d; this.h = h; this.shape = shape;
    this.rows = Math.ceil(marks.length / 16) * 16;
    this.reach = [shape.reduce((s, b) => s + b[0], 0), shape.reduce((s, b) => s + b[1], 0)];

    const perPosition = d * (shape.length + 1) + this.rows;
    const weights = d * 64 + shape.reduce((s, [l, r]) => s + d * (l + r + 4) + 3 * h * d + 2 * h + 64, 0) + d * this.rows + 64;
    const total = 4 * (weights + (ROOM + 2 * EDGE) * perPosition + 8 * (d + h)) + 8192;
    this.memory = new WebAssembly.Memory({ initial: Math.ceil(total / 65536) });
    this.f32 = new Float32Array(this.memory.buffer);
    this.top = 4096;
    const bytes = Uint8Array.from(atob(kernel), (c) => c.charCodeAt(0));
    this.wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { memory: this.memory, abort() {} } }).exports;

    this.letter = this.matrix(this.info.vocab, d);
    this.case = this.floats(d);
    this.blocks = shape.map(([left, right]) => ({
      left, right, size: left + right + 1,
      mix: this.put(this.matrix(d, left + right + 1), d, left + right + 1),
      gain: this.putFloats(this.floats(d)),
      up: this.strips(this.matrix(2 * h, d), 2 * h, d),
      bias: this.putFloats(this.floats(2 * h)),
      down: this.strips(this.matrix(d, h), d, h),
    }));
    this.gain = this.putFloats(this.floats(d));
    this.last = this.strips(this.matrix(marks.length, d), marks.length, d);
    this.lastBias = this.putFloats(this.floats(marks.length), this.rows);
    this.file = null;

    // layer[0] is the input, layer[i] what block i made of it; done[i] = [from, to) already calculated
    this.layer = [];
    for (let i = 0; i <= shape.length; i++) this.layer.push(this.alloc((ROOM + 2 * EDGE) * d) + 4 * EDGE * d);
    this.scores = this.alloc(ROOM * this.rows);
    this.tmp = this.alloc(4 * (d + h) + 64);
    this.done = this.layer.map(() => [0, 0]);
    this.base = 0;            // text position stored at index 0
    this.codes = new Uint8Array(0);
  }

  alloc(n) { const p = this.top; this.top += Math.ceil(n / 4) * 16; return p; }

  // ---- reading the file: 8-bit numbers with one scale per row ----
  floats(n) {
    const out = new Float32Array(this.file.slice(this.at, this.at + 4 * n));
    this.at += 4 * n;
    return out;
  }
  matrix(rows, cols) {
    const scale = this.floats(rows), q = new Int8Array(this.file, this.at, rows * cols), out = new Float32Array(rows * cols);
    this.at += rows * cols;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out[r * cols + c] = q[r * cols + c] * scale[r];
    return out;
  }
  putFloats(a, room = a.length) { const p = this.alloc(room); this.f32.set(a, p >> 2); return p; }
  put(a, rows, cols) {          // turned on its side: all channels of one step next to each other
    const p = this.alloc(rows * cols), o = p >> 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.f32[o + c * rows + r] = a[r * cols + c];
    return p;
  }
  strips(a, rows, cols) {       // the layout multiply() in kernel.ts expects
    const p = this.alloc(Math.ceil(rows / 16) * 16 * cols), o = p >> 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.f32[o + (r - (r % 16)) * cols + c * 16 + (r % 16)] = a[r * cols + c];
    return p;
  }

  // ---- running ----

  /** Tells the net about the current text. Only what an edit can influence is forgotten. */
  read(codes) {
    const old = this.codes, n = Math.min(old.length, codes.length);
    let same = 0;
    while (same < n && old[same] === codes[same]) same++;
    this.codes = codes;
    if (same === old.length && same === codes.length) return;
    let right = 0;
    this.done.forEach((span, i) => {
      if (i) right += this.shape[i - 1][1];
      span[1] = Math.min(span[1], i ? Math.max(0, same - right) : same);
      if (span[1] < span[0]) span[0] = span[1];
    });
  }

  /** Makes sure layer i is calculated for positions [from, to). */
  ensure(i, from, to) {
    const span = this.done[i], { d } = this;
    if (from < span[0] || from > span[1]) span[0] = span[1] = from;
    if (to <= span[1]) return;
    const start = span[1], count = to - start;
    if (i === 0) {
      for (let p = start; p < to; p++) {
        const code = this.codes[p], row = (code & 0x7f) * d, o = (this.layer[0] >> 2) + (p - this.base) * d;
        for (let c = 0; c < d; c++) this.f32[o + c] = this.letter[row + c] + (code & UPPER ? this.case[c] : 0);
      }
    } else {
      const b = this.blocks[i - 1], n = this.codes.length, row = 4 * d;
      this.ensure(i - 1, Math.max(0, start - b.left), Math.min(n, to + b.right));
      const below = this.layer[i - 1];
      if (this.base === 0) this.f32.fill(0, (below - EDGE * row) >> 2, below >> 2);
      if (to + b.right > n) { const z = (below + (n - this.base) * row) >> 2; this.f32.fill(0, z, z + EDGE * d); }
      this.wasm.block(below + (start - this.base) * row, this.layer[i] + (start - this.base) * row, count, d, this.h,
        b.left, b.size, b.mix, b.gain, b.up, b.bias, b.down, this.tmp);
    }
    span[1] = to;
  }

  /** Scores of every mark for the characters [from, to): a view, valid until the next call. */
  score(from, to) {
    const [left, right] = this.reach, { d, rows } = this, last = this.shape.length;
    if (to - from + left + right > ROOM) throw new Error("hacek: ask for less text at once");
    const lowest = Math.max(0, from - left), highest = Math.min(this.codes.length, to + right);
    if (lowest < this.base || highest - this.base > ROOM) this.slide(lowest);
    this.ensure(last, from, to);
    this.wasm.head(this.layer[last] + (from - this.base) * 4 * d, this.scores, to - from, d, rows, this.gain, this.last, this.lastBias, this.tmp);
    return this.f32.subarray(this.scores >> 2, (this.scores >> 2) + (to - from) * rows);
  }

  /** Moves the memory along the text. */
  slide(base) {
    const { d } = this, by = base - this.base;
    this.layer.forEach((p, i) => {
      const span = this.done[i];
      if (by > 0 && by < ROOM && span[1] > base - EDGE) {
        const o = (p >> 2) - EDGE * d;
        this.f32.copyWithin(o, o + by * d, o + (ROOM + EDGE) * d);
        span[0] = Math.max(span[0], base);
        if (span[1] < span[0]) span[1] = span[0];
      } else span[0] = span[1] = base;
    });
    this.base = base;
  }
}
