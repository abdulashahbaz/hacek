// What only a real browser can show: undo, forms, an input method, a security policy, and the page itself.
// Needs an installed Chrome (or Edge: set CHROME to its path); without one these tests are skipped.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chrome, find, serve } from "../tools/chrome.mjs";

const skip = find() ? false : "no Chrome here";
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
let server, strict, browser, at;
before(async () => {
  if (skip) return;
  server = await serve(0);
  at = `http://127.0.0.1:${server.address().port}`;
  browser = await chrome();
});
after(async () => { await browser?.close(); for (const s of [server, strict]) { s?.closeAllConnections(); s?.close(); } });

async function fields(attached = "#a", options = {}) {
  const p = await browser.page({ width: 900, height: 700 });
  await p.go(`${at}/test/field.html`);
  await p.until("window.ready");
  await p.evaluate(`window.h = attach("${attached}", vi, ${JSON.stringify(options)}); document.querySelector("${attached}").focus()`);
  return tools(p, attached);
}
async function thePage(hash = "#vi", size = { width: 900, height: 900 }) {
  const p = await browser.page(size);
  await p.go(`${at}/${hash}`);
  await p.until(`/on your device/.test(document.querySelector("#state")?.textContent)`);
  return tools(p, "#field");
}
const tools = (p, field) => Object.assign(p, {
  value: (q = field) => p.evaluate(`document.querySelector("${q}").value`),
  type: async (s) => { for (const c of s) await p.key(c); },
  paste: (text) => p.cdp("Input.insertText", { text }),
  press: async (key, code, commands = []) => {
    await p.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code: key, windowsVirtualKeyCode: code, commands });
    if (key === "Enter") await p.cdp("Input.dispatchKeyEvent", { type: "char", key, text: "\r" });
    await p.cdp("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
  },
  async all(command) {          // until nothing changes any more
    for (let old = null, now = await p.value(); now !== old; now = await p.value()) {
      old = now;
      for (let i = 0; i < 3; i++) await p.press("F13", 124, [command]);
    }
  },
});

test("undo to the beginning and redo to the end: every word comes back", { skip }, async () => {
  for (const text of ["minh di uong ca phe nhe ", "hom nay troi dep qua nen chung toi di choi"]) {
    const p = await fields();
    await p.type(text);
    await nap(900);
    const full = await p.value();
    assert.equal(await p.evaluate(`vi.strip(document.querySelector("#a").value)`), text);
    assert.notEqual(full, text);
    await p.all("undo");
    assert.equal(await p.value(), "");
    await nap(900);                          // nothing may be written while somebody thinks
    await p.all("redo");
    assert.equal(await p.value(), full);
    await p.type(" toi khong biet ");         // and it goes on helping
    assert.match(await p.value(), /tôi không biết $/);
    // a field without háček does the same
    await p.evaluate(`document.querySelector("#plain").focus()`);
    await p.type(text);
    await p.all("undo"); assert.equal(await p.value("#plain"), "");
    await p.all("redo"); assert.equal(await p.value("#plain"), text);
  }
});

test("one undo takes the accents away again, and they stay away", { skip }, async () => {
  const p = await fields();
  await p.type("toi ");
  assert.equal(await p.value(), "tôi ");
  await p.press("F13", 124, ["undo"]);
  assert.equal(await p.value(), "toi ");
  await nap(900);                          // the caret is back behind the last word, nothing is selected
  await p.type("khong biet ");
  assert.equal(await p.value(), "toi không biết ");
});

test("letters with loose accents (macOS) stay as they are and typing goes on", { skip }, async () => {
  const p = await fields(), text = "tiếng Việt rất khó".normalize("NFD");
  await p.paste(text);
  await nap(900);
  assert.equal(await p.value(), text);
  await p.type(". hom nay troi dep qua nen chung toi di choi ");
  assert.equal((await p.value()).slice(0, text.length), text);
  assert.match(await p.value(), /chúng tôi đi chơi $/);
});

test("Enter and the button send the last word with its accents", { skip }, async () => {
  const p = await fields("#line");
  await p.type("toi khong biet");
  await p.press("Enter", 13);
  await p.evaluate(`document.querySelector("#line").value = ""`);
  await p.type("hom nay troi dep");
  await p.evaluate(`document.querySelector("#go").click()`);
  assert.deepEqual(await p.evaluate("sent"), ["tôi không biết", await p.evaluate(`vi.restore("hom nay troi dep")`)]);
});

test("a chat field that sends on Enter gets the accents, and stays empty afterwards", { skip }, async () => {
  const p = await fields();
  await p.evaluate(`document.querySelector("#a").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sent.push(e.target.value); e.target.value = ""; } })`);
  await p.type("toi khong biet");
  await p.press("Enter", 13);
  await nap(900);
  assert.deepEqual(await p.evaluate("sent"), ["tôi không biết"]);
  assert.equal(await p.value(), "");
  await p.type("hom nay ");
  assert.equal(await p.value(), "hôm nay ");
});

test("words from an input method are left alone until they are finished", { skip }, async () => {
  const p = await fields();
  for (const w of ["toi", "khong"]) {
    for (let i = 1; i <= w.length; i++) await p.cdp("Input.imeSetComposition", { text: w.slice(0, i), selectionStart: i, selectionEnd: i });
    await p.paste(w);
    await p.type(" ");
  }
  assert.equal(await p.value(), "tôi không ");
  for (const s of ["b", "bi", "bie"]) await p.cdp("Input.imeSetComposition", { text: s, selectionStart: s.length, selectionEnd: s.length });
  await nap(900);
  assert.equal(await p.value(), "tôi không bie");
});

test("a model that arrives while an input method is at work waits for the end of the word", { skip }, async () => {
  const p = await fields();
  const compose = (s) => p.cdp("Input.imeSetComposition", { text: s, selectionStart: s.length, selectionEnd: s.length });
  await p.evaluate(`h.detach(); document.querySelector("#a").value = ""`);
  await p.type("toi khong biet ");
  await compose("tie");
  await p.evaluate(`window.h = attach("#a", vi)`);
  await nap(900);
  assert.equal(await p.value(), "toi khong biet tie");
  await compose("tieng");
  await p.paste("tieng");
  await p.type(" ");
  assert.equal(await p.value(), "tôi không biết tiếng ");
});

test("undo still works after leaving the field in the middle of a word", { skip }, async () => {
  const click = async (p, q) => {
    const box = await p.evaluate(`(({ x, y }) => ({ x: x + 9, y: y + 9 }))(document.querySelector("${q}").getBoundingClientRect())`);
    for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 });
  };
  for (const leave of [(p) => p.press("Tab", 9), (p) => click(p, "#plain"), (p) => click(p, "#go")]) {
    const p = await fields();
    await p.type("hom nay troi dep");
    await leave(p);
    await nap(100);
    assert.notEqual(await p.evaluate("document.activeElement.id"), "a");
    const full = await p.value();
    assert.match(full, /^hôm nay .*[^a-z ][a-z]*$/);       // the last word too
    await p.evaluate(`document.querySelector("#a").focus()`);
    await p.all("undo"); assert.equal(await p.value(), "");
    await p.all("redo"); assert.equal(await p.value(), full);
  }
});

test("a paste of 60,000 characters does not stop the page", { skip }, async () => {
  const p = await fields(), n = 60000;
  const r = await p.evaluate(`(async () => {
    const f = document.querySelector("#a"), text = "hom nay troi dep qua nen chung toi di choi o ngoai cong vien. ".repeat(${Math.ceil(n / 62)});
    let worst = 0, last = performance.now(), run = true;
    (function tick() { const t = performance.now(); worst = Math.max(worst, t - last); last = t; if (run) setTimeout(tick, 0); })();
    document.execCommand("insertText", false, text);
    f.setSelectionRange(0, 0);
    document.execCommand("insertText", false, "toi ");
    f.blur();
    for (const end = performance.now() + 50000; performance.now() < end && !/viên\\. $/.test(f.value);) await new Promise((r) => setTimeout(r, 100));
    run = false;
    return { worst, plain: vi.strip(f.value) === "toi " + text, end: f.value.slice(-20) };
  })()`);
  assert.match(r.end, /công viên\. $/);
  assert.ok(r.plain);
  assert.ok(r.worst < 1000, `the page stood still for ${Math.round(r.worst)} ms`);
});

test("a page with a security policy needs 'wasm-unsafe-eval' and nothing more", { skip }, async () => {
  strict = await serve(0, { "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'" });
  const p = await browser.page({ width: 600, height: 400 });
  await p.go(`http://127.0.0.1:${strict.address().port}/test/field.html`);
  await p.until("window.ready", 15000);
  assert.equal(await p.evaluate(`vi.restore("toi khong biet")`), "tôi không biết");
});

test("the page: whoever just types gets their own text", { skip }, async () => {
  const p = await thePage();
  await p.until(`document.querySelector("#field").value.length > 8`);          // the example is running
  await p.type("hom nay ");
  assert.equal(await p.value(), "hôm nay ");
  assert.equal(await p.evaluate(`document.activeElement.id`), "field");
  await nap(600);
  assert.equal(await p.value(), "hôm nay ");
  // the same with a tap
  await p.evaluate(`document.querySelector("#example").click()`);
  await p.until(`document.querySelector("#field").value.length > 8`);
  const box = await p.evaluate(`(({ x, y }) => ({ x: x + 40, y: y + 30 }))(document.querySelector("#field").getBoundingClientRect())`);
  for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 });
  assert.equal(await p.value(), "");
  await p.type("toi ");
  assert.equal(await p.value(), "tôi ");
});

test("the page: typing straight after choosing a language goes into the field", { skip }, async () => {
  const p = await thePage();
  const pick = async (l) => {
    const box = await p.evaluate(`(({ x, y }) => ({ x: x + 8, y: y + 8 }))(document.querySelector('.langs [data-lang=${l}]').getBoundingClientRect())`);
    for (const type of ["mousePressed", "mouseReleased"]) await p.cdp("Input.dispatchMouseEvent", { type, ...box, button: "left", clickCount: 1 });
    await p.until(`document.querySelector("#field").lang === "${l}"`);
  };
  await pick("ro");
  await p.until(`document.querySelector("#field").value.length > 4`);          // its example is running
  await p.type("maine ");
  assert.equal(await p.value(), "mâine ");
  await pick("cs");                                                           // now with a text of one's own
  await p.type("prilis ");
  assert.match(await p.value(), /^\S+ příliš $/);
  assert.equal(await p.evaluate(`document.activeElement.id`), "field");
  // the space bar still presses the button
  await p.evaluate(`document.querySelector('.langs [data-lang=pl]').focus()`);
  await p.key(" ");
  assert.match(await p.value(), /^\S+ příliš $/);
});

test("the page: a new language leaves the caret where it is", { skip }, async () => {
  const p = await thePage();
  await p.evaluate(`document.querySelector("#field").focus()`);
  await p.type("xx toi khong yy");
  await nap(900);
  await p.evaluate(`document.querySelector("#field").setSelectionRange(3, 3)`);
  await p.evaluate(`document.querySelector('.langs [data-lang=cs]').click()`);
  await p.until(`document.querySelector("#field").lang === "cs"`);
  await p.evaluate(`document.querySelector("#field").focus()`);
  await p.type("abc ");
  assert.equal(await p.evaluate(`document.querySelector("#field").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")`), "xx abc toi khong yy");
});

test("the page: accents of other languages are drawn, and changing the language keeps what a person typed", { skip }, async () => {
  const p = await thePage("#fr");
  await p.press("Shift", 16);
  await p.evaluate(`document.querySelector("#field").focus()`);
  const drawn = () => p.evaluate(`[...document.querySelectorAll(".mirror .marks i")].map((i) => i.textContent).join("")`);
  await p.type("x"); await p.press("Backspace", 8);
  for (const [text, accents] of [["Muñoz, Škoda, Málaga", "ñŠá"], ["o\u0302 n", "o\u0302"]]) {
    await p.evaluate(`document.querySelector("#clear").click()`);
    await p.paste(text);
    await nap(900);
    assert.equal(await p.value(), text);
    assert.equal(await drawn(), accents);
  }
  const choose = async (l) => { await p.evaluate(`document.querySelector('.langs [data-lang=${l}]').click()`); await p.until(`document.querySelector("#field").lang === "${l}"`); await nap(300); };
  await choose("vi");
  await p.evaluate(`document.querySelector("#clear").click()`);
  await p.paste("tối nay ông tới ");
  await nap(900);
  await choose("fr"); assert.equal(await p.value(), "tối nay ông tới ");
  await choose("vi"); assert.equal(await p.value(), "tối nay ông tới ");
  await p.evaluate(`document.querySelector("#clear").click()`);
  await p.type("hom nay troi dep ");
  await choose("cs"); assert.equal(await p.evaluate(`document.querySelector("#field").value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")`), "hom nay troi dep ");
  await choose("vi"); assert.equal(await p.value(), "hôm nay trời đẹp ");
  await p.evaluate(`document.querySelector("#clear").click()`); assert.equal(await p.value(), "");
  await p.press("F13", 124, ["undo"]); assert.equal(await p.value(), "hôm nay trời đẹp ");
});

test("the page: other forms of a word by keyboard", { skip }, async () => {
  const p = await thePage();
  await p.type("toi khong ");
  await p.press("Home", 36, ["MoveToBeginningOfLine"]);
  await p.evaluate(`document.querySelector("#field").setSelectionRange(1, 1)`);
  await p.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 });
  assert.equal(await p.evaluate(`document.activeElement.closest(".forms") !== null`), true);
  const second = await p.evaluate(`document.querySelectorAll(".forms button")[1].textContent`);
  await p.press("ArrowDown", 40);
  await p.press("Enter", 13);
  assert.equal(await p.value(), `${second} không `);
  assert.equal(await p.evaluate(`document.activeElement.id + document.querySelector(".forms").hidden`), "fieldtrue");
});
