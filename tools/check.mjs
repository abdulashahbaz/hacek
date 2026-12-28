// The heart of the matter, for every language: the browser code gives the same answers as
// PyTorch, remembering earlier work never changes an answer, and no letter is ever lost.
// test/languages-1 to -4 call this, because Node runs test files side by side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { load, protectedSpans } from "../src/hacek.js";

const here = (p) => new URL(`../${p}`, import.meta.url);
export const models = readdirSync(here("models/")).filter((f) => f.endsWith(".bin")).map((f) => f.slice(0, -4));

// small random numbers that are the same on every run
function dice(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** Tests every `of`th language, beginning with number `nth`. */
export async function check(nth, of) {
  for (const lang of models.filter((_, i) => i % of === nth)) one(lang, await load(lang));
}

function one(lang, h) {
  const file = here(`test/fixture-${lang}.json`);

  test(`${lang}: same answers as PyTorch`, { skip: !existsSync(file) }, () => {
    for (const c of JSON.parse(readFileSync(file, "utf8"))) {
      const want = c.torch.split("");                 // PyTorch does not know which words are off limits
      for (const [a, b] of protectedSpans(c.typed)) for (let i = a; i < b; i++) want[i] = c.typed[i];
      assert.equal(h.restore(c.typed), want.join(""));
      const s = h.net.score(0, Math.min(40, c.typed.length));
      c.scores.forEach((v, i) => {
        const row = [...s.subarray(i * h.net.rows, i * h.net.rows + h.net.info.marks.length)];
        if (h.choices.get(c.typed[i])?.length === h.net.info.marks.length) assert.ok(Math.abs(Math.max(...row) - v) < 0.01);
      });
    }
  });

  test(`${lang}: nothing, one, two, three and four letters`, () => {
    const short = JSON.parse(readFileSync(file, "utf8")).filter((c) => c.typed.length < 5);
    assert.deepEqual([...new Set(short.map((c) => c.typed.length))].sort(), [1, 2, 3, 4]);
    for (const c of short) {
      h.read(""); assert.equal(h.restore(c.typed), c.torch);                            // from an empty field
      h.restore(`${c.typed} and more`); assert.equal(h.restore(c.typed), c.torch);      // and after deleting
      for (let i = 0; i < c.typed.length; i++) assert.ok(Math.abs(Math.max(...h.choices.get(c.typed[i])?.map(([m]) => h.net.score(i, i + 1)[m]) ?? [c.scores[i]]) - c.scores[i]) < 0.01);
    }
    assert.equal(h.restore(""), "");
  });

  test(`${lang}: 400 random edits, each time the same as starting fresh`, async () => {
    const fresh = await load(lang), roll = dice(7), letters = "abcdeghiklmnoprstuvyz   .,ABT";
    let text = "";
    for (let i = 0; i < 400; i++) {
      const a = Math.floor(roll() ** 0.3 * (text.length + 1)), cut = roll() < 0.3 ? Math.floor(roll() * 9) : 0;
      let add = "";
      for (let n = roll() < 0.05 ? 90 : Math.ceil(roll() * 4); n > 0; n--) add += letters[Math.floor(roll() * letters.length)];
      text = text.slice(0, a) + add + text.slice(a + cut);
      const from = Math.max(0, a - 20), to = Math.min(text.length, a + 30);
      h.read(text);
      const one = h.net.score(from, to).slice();
      if (i % 10) continue;
      fresh.net.codes = new Uint8Array(0);
      fresh.net.done.forEach((s) => { s[0] = s[1] = 0; });
      fresh.net.base = 0;
      fresh.read(text);
      assert.deepEqual(one, fresh.net.score(from, to).slice(), `edit ${i}`);
    }
  });

  test(`${lang}: never adds, drops or swaps a letter`, () => {
    const roll = dice(11), any = "aàbcčdđeéêfghiıIİjklłmnñoôơpqrsştuưvwxyz AEIOUÝ \n\t.,;:!?@#/\\()[]{}<>'\"0123456789éßœ漢字🙂ا\u0301";
    for (let i = 0; i < 120; i++) {
      let t = "";
      for (let n = Math.floor(roll() * 400); n > 0; n--) t += any[Math.floor(roll() * any.length)];
      const r = h.restore(t);
      assert.equal(r.length, t.length);
      assert.equal(h.strip(r), h.strip(t));
      for (let k = 0; k < t.length; k++) {
        if (r[k] === t[k]) continue;
        // a changed letter must be a form of the plain letter that stood there
        assert.ok(h.choices.get(t[k]).some(([, ch]) => ch === r[k]), `${t[k]} became ${r[k]}`);
      }
    }
  });
}
