// The heart of the matter: the browser code gives the same answers as PyTorch,
// remembering earlier work never changes an answer, and no letter is ever lost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { load, protectedSpans } from "../src/hacek.js";

const models = readdirSync(new URL("../models/", import.meta.url)).filter((f) => f.endsWith(".bin")).map((f) => f.slice(0, -4));
const loaded = Object.fromEntries(await Promise.all(models.map(async (l) => [l, await load(l)])));

// small random numbers that are the same on every run
function dice(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

for (const lang of models) {
  const h = loaded[lang];
  const file = new URL(`fixture-${lang}.json`, import.meta.url);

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
    for (let i = 0; i < 300; i++) {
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

test("addresses, names and code stay as typed", () => {
  const h = loaded.vi ?? loaded[models[0]];
  const list = ["https://vi.wikipedia.org/wiki/Trang_Chinh", "www.bao-moi.vn", "nguyen.an@gmail.com", "@nguyenvana", "#hanoi",
    "`ten = khong`", "C:\\tai-lieu\\ghi_chu", "bao-cao.docx", "x2", "camelCase", "ten_bien", "<b>"];
  for (const s of list) {
    const t = `toi gui ${s} cho ban`, r = h.restore(t);
    assert.equal(r.slice(8, 8 + s.length), s);
    assert.notEqual(r, t);
  }
  assert.notEqual(h.restore("dep qua^^").slice(4), "qua^^");       // a smile does not make it code
});

test("one endless word does not freeze anything", () => {
  const h = loaded.vi ?? loaded[models[0]];
  for (const unit of ["a", "-", "a.", "`"]) {
    const t = "xin chao " + unit.repeat(6000), t0 = performance.now();
    h.restoreRange(t, t.length - 40, t.length);
    assert.ok(performance.now() - t0 < 500, `${unit}: ${performance.now() - t0} ms`);
  }
});
