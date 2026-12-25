// Typing, pasting, correcting: checked with a stand-in for the browser's text field.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { attach, load } from "../src/hacek.js";

const vi = await load("vi");

class Field {
  value = ""; selectionStart = 0; selectionEnd = 0; selectionDirection = "none"; heard = {};
  ownerDocument = { activeElement: null };
  addEventListener(n, f) { (this.heard[n] ??= []).push(f); }
  removeEventListener(n, f) { this.heard[n] = this.heard[n].filter((g) => g !== f); }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
  setRangeText(s, a, b) { this.value = this.value.slice(0, a) + s + this.value.slice(b); }
  // what a browser does when somebody types or deletes
  put(s, inputType = "insertText") {
    const { selectionStart: a, selectionEnd: b } = this;
    this.value = this.value.slice(0, a) + s + this.value.slice(b);
    this.setSelectionRange(a + s.length, a + s.length);
    this.heard.input?.forEach((f) => f({ inputType, isComposing: false }));
  }
  type(s) { for (const c of s) this.put(c); }
  back(n = 1) { for (; n > 0; n--) { if (this.selectionStart === this.selectionEnd) this.selectionStart--; this.put("", "deleteContentBackward"); } }
}
const open = [];
const make = (options) => { const f = new Field(), h = attach(f, vi, { pause: 1e8, ...options }); open.push(h); return [f, h]; };
after(() => open.forEach((h) => h.detach()));

test("a finished word gets its accents, the word being typed does not", () => {
  const [f] = make();
  f.type("toi khong");
  assert.equal(f.value, "tôi khong");
  f.type(" ");
  assert.equal(f.value, "tôi không ");
  assert.equal(f.selectionEnd, f.value.length);
});

test("after a pause the last word is finished too", async () => {
  const [f] = make({ pause: 5 });
  f.type("toi khong");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(f.value, "tôi không");
});

test("typed letter by letter or pasted at once: the same letters arrive", () => {
  const [a, ha] = make(), [b] = make(), text = "toi khong biet tieng Viet, con ban thi sao? hom nay toi o nha.";
  a.type(text); ha.flush();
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
  f.type("toi ");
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
  f.type("hom nay troi dep qua nen chung toi di choi o ngoai cong vien voi cac ban cua em gai toi va con cho nho ");
  assert.ok(settled.length > 60);
});

test("a letter somebody corrects back stays corrected", () => {
  const [f] = make();
  f.type("toi ");
  assert.notEqual(f.value, "toi ");
  f.back(3);                 // removes the space, the i and the o with its accent
  f.type("oi khong biet ");
  assert.ok(f.value.startsWith("toi "), f.value);
});

test("an accent typed by a person is never touched, nor the rest of that word", () => {
  const [f] = make();
  f.type("tối khong biet ");
  assert.ok(f.value.startsWith("tối "));
  assert.equal(vi.strip(f.value), "toi khong biet ");
});

test("text that has its accents already is left alone, typed or pasted", () => {
  const text = "Tôi đọc báo hay xem phim ở nhà, còn em gái tôi thì đi chơi với bạn. Hay là mai mình cùng đi ăn trưa nhé, lâu quá không gặp anh. ";
  const [a] = make(), [b] = make();
  a.type(text);
  b.put(text);
  assert.equal(a.value, text);
  assert.equal(b.value, text);
  b.put("nhung toi khong biet noi gi voi em ca, toi se goi lai cho anh vao ngay mai ");     // and now without
  assert.notEqual(b.value.slice(-40), "toi se goi lai cho anh vao ngay mai ".slice(-40));
});

test("choosing another form of a word keeps it", () => {
  const [f, h] = make();
  f.type("toi khong biet ");
  h.choose(0, "tối");
  f.type("noi gi ");
  assert.ok(f.value.startsWith("tối "));
});

test("detach stops everything", () => {
  const [f, h] = make();
  h.detach();
  f.type("toi khong biet ");
  assert.equal(f.value, "toi khong biet ");
});
