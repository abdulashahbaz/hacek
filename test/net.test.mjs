// Rules that are the same for every language. The languages themselves: languages-1 to -4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "../src/hacek.js";

const h = await load("vi");

test("addresses, names and code stay as typed", () => {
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
  for (const unit of ["a", "-", "a.", "`"]) {
    const t = "xin chao " + unit.repeat(6000), t0 = performance.now();
    h.restoreRange(t, t.length - 40, t.length);
    assert.ok(performance.now() - t0 < 500, `${unit}: ${performance.now() - t0} ms`);
  }
});

test("the example in the README is true", () => {
  const [, typed, out] = readFileSync(new URL("../README.md", import.meta.url), "utf8").match(/vi\.restore\("(.+?)"\);\s*\/\/ "(.+?)"/);
  assert.equal(h.restore(typed), out);
});
