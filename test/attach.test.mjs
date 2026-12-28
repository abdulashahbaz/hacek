// Typing, pasting, correcting: checked with a stand-in for the browser's text field.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { attach, load } from "../src/hacek.js";

const vi = await load("vi"), of = (l) => load(l);

class Field {
  value = ""; selectionStart = 0; selectionEnd = 0; selectionDirection = "none"; heard = {};
  ownerDocument = { activeElement: null };
  addEventListener(n, f) { (this.heard[n] ??= []).push(f); }
  removeEventListener(n, f) { this.heard[n] = this.heard[n]?.filter((g) => g !== f); }
  dispatchEvent(e) { this.told.push([e.type, e.bubbles, this.value]); this.heard[e.type]?.forEach((f) => f(e)); }
  told = [];
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  setRangeText(s, a, b) { this.value = this.value.slice(0, a) + s + this.value.slice(b); }
  // what a browser does when somebody types or deletes
  put(s, inputType = "insertText") {
    const { selectionStart: a, selectionEnd: b } = this;
    this.value = this.value.slice(0, a) + s + this.value.slice(b);
    this.setSelectionRange(a + s.length, a + s.length);
    this.heard.input?.forEach((f) => f({ inputType, isComposing: false }));
  }
  type = "textarea";
  keys(s) { for (const c of s) this.put(c); }
  set(value) { this.value = value; this.setSelectionRange(value.length, value.length); }
  // a field with the focus is written to by execCommand, and that moves the caret
  focus() {
    this.ownerDocument.activeElement = this;
    this.ownerDocument.execCommand = (name, _, s) => { assert.equal(name, "insertText"); this.put(s); return true; };
  }
  hear(name, e = {}) { this.heard[name].forEach((f) => f(e)); }
  back(n = 1) { for (; n > 0; n--) { if (this.selectionStart === this.selectionEnd) this.selectionStart--; this.put("", "deleteContentBackward"); } }
}
const open = [];
const make = (options, lang = vi) => { const f = new Field(), h = attach(f, lang, { pause: 1e8, ...options }); open.push(h); return [f, h]; };
after(() => open.forEach((h) => h.detach()));

test("a finished word gets its accents, the word being typed does not", () => {
  const [f] = make();
  f.keys("toi khong");
  assert.equal(f.value, "tôi khong");
  f.keys(" ");
  assert.equal(f.value, "tôi không ");
  assert.equal(f.selectionEnd, f.value.length);
});

test("after a pause the last word is finished too", async () => {
  const [f] = make({ pause: 5 });
  f.keys("toi khong");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(f.value, "tôi không");
});

test("typed letter by letter or pasted at once: the same letters arrive", () => {
  const [a, ha] = make(), [b] = make(), text = "toi khong biet tieng Viet, con ban thi sao? hom nay toi o nha.";
  a.keys(text); ha.flush();
  b.put(text);
  assert.equal(vi.strip(a.value), text);
  assert.equal(b.value, vi.restore(text));
});

test("a long paste is done in pieces and typing can go on meanwhile", async () => {
  const [f, h] = make(), text = "hom nay troi dep qua nen chung toi di choi o ngoai cong vien. ".repeat(40);
  f.put(text);
  assert.notEqual(f.value.slice(0, 60), text.slice(0, 60));
  assert.equal(f.value.slice(-600), text.slice(-600));
  f.setSelectionRange(0, 0);
  f.keys("toi ");
  for (let i = 0; i < 400 && f.value.slice(-60) === text.slice(-60); i++) await new Promise((r) => setTimeout(r, 5));
  h.flush();
  assert.equal(vi.strip(f.value), "toi " + text);
  assert.equal(f.value.slice(700), vi.restore("toi " + text).slice(700));
});

test("words further back than the last three are settled", () => {
  let settled = "";
  const [f] = make({ onchange: ({ text, open }) => {
    assert.ok(text.startsWith(settled.slice(0, Math.min(settled.length, open[0]))));
    settled = text.slice(0, open[0]);
  } });
  f.keys("hom nay troi dep qua nen chung toi di choi o ngoai cong vien voi cac ban cua em gai toi va con cho nho ");
  assert.ok(settled.length > 60);
});

test("a letter somebody corrects back stays corrected", () => {
  const [f] = make();
  f.keys("toi ");
  assert.notEqual(f.value, "toi ");
  f.back(3);                 // removes the space, the i and the o with its accent
  f.keys("oi khong biet ");
  assert.ok(f.value.startsWith("toi "), f.value);
});

test("a one-letter word can be corrected back too", async () => {
  const [f] = make({}, await of("pt"));
  f.keys("ela e bonita ");
  assert.equal(f.value, "ela é bonita ");
  f.setSelectionRange(5, 5); f.back(); f.keys("e");
  f.setSelectionRange(f.value.length, f.value.length); f.keys("mesmo ");
  assert.equal(f.value, "ela e bonita mesmo ");
});

test("a new text is no correction of the old one", () => {
  const again = {
    "the page empties the field": (f) => { f.set(""); f.heard.beforeinput?.forEach((g) => g({})); },
    "the page empties the field, and nobody says so": (f) => f.set(""),
    "everything is chosen and typed over": (f) => f.setSelectionRange(0, f.value.length),
    "everything is taken away with one key": (f) => { f.setSelectionRange(0, f.value.length); f.put("", "deleteWordBackward"); },
    "everything is taken away letter by letter": (f) => f.back(f.value.length),
  };
  for (const [how, empty] of Object.entries(again)) {
    for (const [first, then, wanted] of [["Toi di hoc ", "Toi an com ", "Tôi ăn cơm "], ["Duoc ma ", "Duoc ma ", "Được mà "]]) {
      const [f] = make();
      f.keys(first);
      empty(f);
      f.keys(then);
      assert.equal(f.value, wanted, how);
    }
  }
  const [f] = make();                                    // the shortest answer there is
  f.keys("Co ");
  const short = f.value;
  assert.notEqual(short, "Co ");
  f.set(""); f.hear("beforeinput"); f.keys("Co ");
  assert.equal(f.value, short);
});

test("an accent typed by a person is never touched, nor the rest of that word", () => {
  const [f] = make();
  f.keys("tối khong biet ");
  assert.ok(f.value.startsWith("tối "));
  assert.equal(vi.strip(f.value), "toi khong biet ");
});

test("text that has its accents already is left alone, typed or pasted", () => {
  const text = "Tôi đọc báo hay xem phim ở nhà, còn em gái tôi thì đi chơi với bạn. Hay là mai mình cùng đi ăn trưa nhé, lâu quá không gặp anh. ";
  const [a] = make(), [b] = make();
  a.keys(text);
  b.put(text);
  assert.equal(a.value, text);
  assert.equal(b.value, text);
  b.put("nhung toi khong biet noi gi voi em ca, toi se goi lai cho anh vao ngay mai ");     // and now without
  assert.notEqual(b.value.slice(-40), "toi se goi lai cho anh vao ngay mai ".slice(-40));
});

test("choosing another form of a word keeps it", () => {
  const [f, h] = make();
  f.keys("toi khong biet ");
  h.choose(0, "tối");
  f.keys("noi gi ");
  assert.ok(f.value.startsWith("tối "));
});

test("detach stops everything", () => {
  const [f, h] = make();
  h.detach();
  f.keys("toi khong biet ");
  assert.equal(f.value, "toi khong biet ");
});

test("leaving the field finishes the last word", () => {
  const [f] = make();
  f.keys("toi khong");
  assert.equal(f.value, "tôi khong");
  f.hear("blur");
  assert.equal(f.value, "tôi không");
});

test("with look: 0 only the word before the last one is written, once", () => {
  const [f] = make({ look: 0 }), [g] = make(), seen = new Set(), later = new Set();
  for (const [field, all] of [[f, seen], [g, later]]) for (const c of "hom nay troi dep qua nen chung toi di choi o ngoai cong vien ") {
    const settled = field.value.split(" ").slice(0, -2).join(" ");
    field.put(c);
    if (!field.value.startsWith(settled)) all.add(settled);
  }
  assert.equal(seen.size, 0);
  assert.notEqual(later.size, 0);
});

test("the caret and the selection stay where they were", () => {
  for (const focus of [true, false]) {
    const [f, h] = make();
    if (focus) f.focus();
    f.keys("toi khong");
    assert.equal(f.value, "tôi khong");
    assert.equal(f.selectionEnd, 9);
    f.setSelectionRange(2, 5);
    h.flush();
    assert.equal(f.value, "tôi không");
    assert.deepEqual([f.selectionStart, f.selectionEnd], [2, 5]);
    f.setSelectionRange(3, 3);
    f.keys(" cung ");                      // in the middle
    assert.equal(f.value, "tôi cũng  không");
    assert.equal(f.selectionEnd, 9);
  }
});

test("the page hears an input event for every change", () => {
  const [f] = make();
  f.keys("toi ");
  assert.deepEqual(f.told, [["input", true, "tôi "]]);
});

test("nothing is written while an input method puts a word together", () => {
  const [f] = make();
  f.set("toi khong"); f.hear("input", { isComposing: true });
  assert.equal(f.value, "toi khong");
  f.hear("compositionend");
  assert.equal(f.value, "tôi khong");
});

test("letters with loose accents are left alone, and so is their word", () => {
  for (const text of ["tiếng Việt rất khó".normalize("NFD"), "tiê\u0301ng Viê\u0323t râ\u0301t kho\u0301"]) {
    assert.equal(vi.restore(text), text);
    const [f, h] = make();
    f.put(text); h.flush();
    assert.equal(f.value, text);
    f.keys(" hom nay troi dep qua nen chung toi di choi "); h.flush();
    assert.ok(f.value.startsWith(text));
    assert.ok(f.value.endsWith("chúng tôi đi chơi "), f.value);
  }
});

test("emoji before a typed accent do not take it away", () => {
  for (const start of ["", "🙂🙂 ", "👨‍👩‍👧 ", "🇻🇳🇻🇳 "]) {
    const [f, h] = make();
    f.put(start); f.keys("nha ở nha minh "); h.flush();
    assert.ok(f.value.startsWith(`${start}nhà ở nhà`), f.value);
  }
});

test("accents that were in the field before belong to the person, foreign ones too", () => {
  const f = new Field(), whose = [];
  f.set("Muñoz ở nha minh ");
  open.push(attach(f, vi, { pause: 1e8, onchange: ({ text, who }) => whose.splice(0, 9, ...[...text].map((c, i) => c + who[i])) }));
  assert.equal(f.value, "Muñoz ở nhà mình ");
  assert.deepEqual(whose.slice(0, 7), ["M2", "u2", "ñ2", "o2", "z2", " 0", "ở2"]);
});

test("addresses and code: accents are taken back as soon as the dot or the @ shows what it is", async () => {
  for (const [lang, text] of [["ro", "citeste adevarul.ro"], ["es", "mira espana.es/politica"], ["pt", "leia publico.pt"], ["vi", "gui hoc.tieng.viet.voi.toi@gmail.com"],
    ["vi", "gui toi@"], ["vi", "gui hoc-tieng-viet-voi-toi-nhe@gmail.com"], ["vi", "viet `ten khong biet viet mot hai ba bon nam`"]]) {
    const h = await of(lang), [f, a] = make({}, h), start = text.indexOf(" ") + 1;
    f.keys(text);
    assert.equal(f.value.slice(start), text.slice(start));
    a.flush();
    assert.equal(f.value.slice(start), text.slice(start));
    assert.equal(h.restore(text).slice(start), text.slice(start));
  }
  const [f] = make();
  f.keys("viet nhu sau:\n```\nten = khong\nin tuoi, dia chi\n```\ntoi khong biet ");
  assert.equal(f.value.split("```")[1], "\nten = khong\nin tuoi, dia chi\n");
  assert.ok(f.value.endsWith("tôi không biết "));
});

test("undo and redo: nothing is written, and it is remembered whose accents they are", () => {
  let whose;
  const [f, h] = make({ onchange: ({ who }) => (whose = [...who]) });
  f.keys("toi khong ");
  assert.equal(f.value, "tôi không ");
  for (const text of ["tôi khong ", "tôi khong", "toi ", ""]) { f.set(text); f.hear("input", { inputType: "historyUndo" }); f.hear("blur"); h.flush(); assert.equal(f.value, text); }
  for (const text of ["toi ", "tôi khong", "tôi không "]) { f.set(text); f.hear("input", { inputType: "historyRedo" }); assert.equal(f.value, text); }
  assert.deepEqual(whose, [0, 1, 0, 0, 0, 0, 1, 0, 0, 0]);
});

test("an error inside never stops the typing", () => {
  const broken = Object.assign(Object.create(vi), { restoreRange() { throw new RangeError("offset is out of bounds"); } });
  const [f] = make({}, broken), log = console.error, said = [];
  console.error = (...a) => said.push(a.join(" "));
  try { f.keys("toi khong biet "); } finally { console.error = log; }
  assert.equal(f.value, "toi khong biet ");
  assert.match(said[0], /offset is out of bounds/);
});

test("a field that cannot be used is refused at once and by name", () => {
  const f = new Field(); f.type = "email"; f.localName = "input";
  assert.throws(() => attach(f, vi), /type text or search, not <input type="email">/);
  assert.throws(() => attach(f, "vi"), /email/);
  assert.throws(() => attach(null, vi), /found no field/);
});
