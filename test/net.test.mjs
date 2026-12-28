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
  const code = "```\nten = khong\nin(tuoi, dia chi)\n```";
  assert.equal(h.restore(`toi viet:\n${code}\ntoi khong biet`), `tôi viết:\n${code}\ntôi không biết`);
  assert.equal(h.restore("toi khong biet:\n```\nkhong biet"), "tôi không biết:\n```\nkhong biet");          // still open
});

test("web addresses that are words of the language stay as typed", async () => {
  for (const [lang, list] of Object.entries({ ro: ["adevarul.ro", "stiri.ro"], es: ["espana.es", "instagram.espana.oficial"], pt: ["publico.pt/noticias"],
    tr: ["turkiye.gov.tr", "guzel.tr"], cs: ["zlutoucky.kun@email.cz", "/home/uzivatel/muj/soubor"], pl: ["zolty.eu", "ksiazka.xyz"], fr: ["ecole.be"], hu: ["tarhely.eu"] })) {
    const l = await load(lang);
    for (const s of list) assert.equal(l.restore(`${s} ${s}`), `${s} ${s}`);
  }
});

test("Romanian with the old letters ş and ţ is left as it is", async () => {
  const ro = await load("ro"), text = "Ştiu că aţi venit şi în această dimineaţă.";
  assert.equal(ro.restore(text), text);
  assert.equal(ro.strip(text), "Stiu ca ati venit si in aceasta dimineata.");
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
