import { attach, isAccented, isLetter, isLoose, load } from "../src/hacek.js";
import { guess, knows } from "../src/guess.js";
import { RESULTS } from "./results.js";

const $ = (s) => document.querySelector(s);
const field = $("#field"), sheet = $(".sheet"), letters = $(".mirror .letters"), marks = $(".mirror .marks");
const state = $("#state"), forms = $(".forms"), hint = $(".hint");

const EXAMPLES = {
  vi: ["toi khong biet tieng Viet", "hom nay troi dep qua, minh di uong ca phe nhe", "ban an com chua? toi doi bung qua"],
  cs: ["prilis zlutoucky kun upel dabelske ody", "dekuji, uvidime se zitra vecer", "muzes mi prosim rict, kde je nadrazi?"],
  pl: ["dziekuje, zadzwonie pozniej", "zolty zolw zjadl sledzia", "czy mozesz mi pomoc? jestem na dworcu"],
  ro: ["multumesc, ne vedem maine dimineata", "stiu ca iti place cafeaua fara zahar", "in fata casei este o gradina frumoasa"],
  hu: ["koszonom szepen, holnap talalkozunk", "nem tudom, hol van a kulcsom", "arvizturo tukorfurogep"],
  tr: ["bugun hava cok guzel, disari cikalim mi", "tesekkur ederim, yarin gorusuruz", "Istanbulda yasiyorum ama Izmirliyim"],
  fr: ["la ou il a mange, le garcon etait tres content", "j'ai deja recu ta lettre, a bientot", "ou est passe le the que j'ai prepare?"],
  es: ["manana sera otro dia, el nino esta aqui", "si, ya se que tu no estas en tu casa", "¿cuantos anos tienes? yo cumpli treinta"],
  pt: ["amanha nao vou trabalhar, voce vem?", "a minha irma esta na praca com as criancas", "obrigado, ate logo, foi otimo"],
};
const langs = Object.keys(RESULTS);
const models = {};
const LONG = 3000;          // above this the accents are not drawn one by one any more
let most = 0, lang = "", handle = null, shown = 0, demo = 0, playing = -1, before = { text: "", who: [], h: null };

// ---- languages ----
for (const l of langs) {
  const b = document.createElement("button");
  b.type = "button"; b.lang = l; b.dataset.lang = l; b.textContent = RESULTS[l].name;
  b.onclick = () => { ownText(); choose(l).then((ok) => { if (ok && !field.value) play(); }); };
  $(".langs").append(b);
}

function choose(l) {
  lang = l;
  document.documentElement.dataset.lang = l;
  for (const b of document.querySelectorAll(".langs button")) b.setAttribute("aria-pressed", b.dataset.lang === l);
  const row = $(".langs"), chosen = row.querySelector("[aria-pressed=true]");      // on a phone the row is wider than the screen
  row.scrollLeft = chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2;
  try { history.replaceState(null, "", `#${l}`); } catch { /* some embeds forbid it */ }
  $("#snippet").textContent = `<script type="module">
  import { attach } from "https://cdn.jsdelivr.net/gh/abdulashahbaz/hacek@0.1.0/src/hacek.js";
  attach("textarea", "${l}");
</script>`;
  $("#report").href = report(`Mistakes in ${RESULTS[l].name}`, "What I typed:\n\nWhat came out:\n\nWhat it should be:\n");
  return ready(l);
}

/** Fetches a model and says how much of it has arrived. */
async function bytes(l) {
  const say = (got) => { if (lang === l) state.textContent = `Loading ${RESULTS[l].name}: ${(got / 1e6).toFixed(1)} of ${RESULTS[l].mb} MB. Start typing.`; };
  state.setAttribute("aria-busy", "true");      // a screen reader hears the end, not every step
  say(0);
  const url = new URL(`../models/${l}.bin`, import.meta.url), r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  const parts = [], reader = r.body.getReader();
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) { const all = new Blob(parts); keep(url, all); return all.arrayBuffer(); }
    parts.push(value);
    say(got += value.length);
  }
}

/** On the first visit no worker looks after the page yet, so it keeps the model itself, for a time without a connection. */
function keep(url, blob) {
  if (!("serviceWorker" in navigator) || navigator.serviceWorker.controller || !globalThis.caches) return;
  caches.open("hacek-1").then((copy) => copy.put(url, new Response(blob))).catch(() => { /* no room, or a private window */ });
}

/** True once the language is there and still the chosen one. */
async function ready(l) {
  if (!models[l]) {
    models[l] = load(l, bytes);
    models[l].catch(() => delete models[l]);
  }
  let h;
  try { h = await models[l]; } catch {
    if (lang === l) { state.removeAttribute("aria-busy"); state.textContent = `${RESULTS[l].name} could not be loaded. Check the connection and choose it again.`; }
    return false;
  }
  if (lang !== l) return false;
  // another language reads the letters again from the start: only the accents that háček has put there go
  const mine = handle && before.text === field.value ? before : null;
  const plain = field.value.split("").map((c, i) => (mine?.who[i] === 1 ? mine.h.plain.get(c) ?? c : c)).join("");
  handle?.detach();
  if (field.value !== plain) {
    const { selectionStart, selectionEnd } = field;
    field.value = plain;                          // this sends the caret to the end
    field.setSelectionRange(selectionStart, selectionEnd);
  }
  field.lang = l;
  before = { text: "", who: [], h };
  handle = attach(field, h, { onchange: draw });
  if (!field.value) draw({ text: "", who: [], open: [0, 0] });
  state.removeAttribute("aria-busy");
  idle();
  return true;
}
const idle = () => { if (lang && !(most > 0)) state.textContent = `${RESULTS[lang].mb} MB, on your device. Nothing is sent.`; };

/** A long paste takes a while: say how far it is. */
function progress(left) {
  if (left > most) most = left;
  if (left > 1500 || (left && most > 1500)) {
    state.setAttribute("aria-busy", "true");
    state.textContent = `Putting the accents back: ${Math.floor(100 * (1 - left / most))}%. You can go on typing.`;
  } else if (most) { most = 0; state.removeAttribute("aria-busy"); idle(); }
}

// ---- another language than the chosen one? ----
function suggest(text) {
  const g = demo === playing || !knows(lang) ? null : guess(text.slice(-600), langs), other = g && g.lang !== lang && g.lead >= 14;
  hint.hidden = !other;
  if (!other) return;
  if (g.lang === "en") return hint.replaceChildren("That looks like English, which has no accents to put back.");
  const b = document.createElement("button");
  b.type = "button"; b.textContent = `Switch to ${RESULTS[g.lang].name}`;
  b.onclick = () => { hint.hidden = true; choose(g.lang); field.focus(); };
  hint.replaceChildren(`That looks like ${RESULTS[g.lang].name}. `, b);
}

// ---- drawing: letters below, accents on top ----
function draw({ text, who, open, left = 0 }) {
  progress(left);
  const long = text.length > LONG;
  sheet.classList.toggle("plain", long);
  if (long) {                 // the field shows its own letters, the copy below only keeps the height
    if (text.length !== before.text.length || !letters.textContent) { letters.textContent = text + "\u200b"; marks.textContent = ""; sheet.classList.add("long"); }
    if (before.text !== text) forms.hidden = true;
    before.text = text; before.who = who;
    if (!left) suggest(text);
    return;
  }
  const end = text.endsWith("\n") || !text ? "\u200b" : "";
  letters.textContent = text + end;
  sheet.classList.toggle("long", text.length > 150);
  const out = document.createDocumentFragment();
  let run = "", n = 0;
  // where does the old text line up with the new one? accents that were there already do not fall again
  let a = 0, z = 0;
  const old = before.text, max = Math.min(old.length, text.length);
  while (a < max && old[a] === text[a]) a++;
  while (z < max - a && old[old.length - 1 - z] === text[text.length - 1 - z]) z++;
  const was = (i) => (i < old.length && old.length === text.length ? old[i] : i < a ? old[i] : i >= text.length - z ? old[i - text.length + old.length] : "");
  for (let i = 0; i < text.length; i++) {
    let c = text[i];
    while (!isLoose(text[i]) && isLoose(text[i + c.length])) c += text[i + c.length];       // a letter and its loose accents
    if (c.length > 1 || isAccented(c)) {
      out.append(run); run = "";
      const el = document.createElement("i");
      el.textContent = c;
      if (who[i] !== 1) el.className = "own";
      else {
        if (i >= open[0] && i < open[1]) el.className = "wet";
        if (was(i) !== c) { el.classList.add("new"); el.style.setProperty("--n", Math.min(n++, 24)); }
      }
      out.append(el);
      i += c.length - 1;
    } else run += c;
  }
  out.append(run + end);
  marks.replaceChildren(out);
  if (before.text !== text) forms.hidden = true;
  before.text = text; before.who = who;
  suggest(text);
}

// before the first language has arrived the letters are drawn as they are
field.addEventListener("input", () => { if (!handle) letters.textContent = field.value + "\u200b"; });

// ---- the page shows what it does until somebody touches it ----
const example = (on) => document.documentElement.classList.toggle("example", on);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const empty = () => { field.value = ""; field.dispatchEvent(new Event("input")); };
/** The example ends and makes room for what a person wants to write. */
function ownText() {
  const shown = document.documentElement.classList.contains("example");
  stopDemo();
  if (shown && field.value) empty();
}
async function play(text = EXAMPLES[lang]?.[shown++ % EXAMPLES[lang].length]) {
  if (!text) return;                 // a new language without examples
  const me = playing = ++demo;
  example(true);
  empty();
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const c of text) {
    if (me !== demo) return;
    field.setRangeText(c, field.value.length, field.value.length, "end");
    field.dispatchEvent(new Event("input"));
    if (!calm) await wait(c === " " ? 130 : 55 + Math.random() * 50);
  }
  if (me === demo) handle?.flush();
}
function stopDemo() { demo++; example(false); }

field.addEventListener("pointerdown", ownText);
// whoever just begins to type means the field, wherever they are on the page
const writes = (e) => (e.key.length === 1 ? !(e.ctrlKey || e.metaKey || e.altKey) || e.getModifierState("AltGraph") : /^(Backspace|Delete|Process|Unidentified|Dead)$/.test(e.key));
const LANGUAGE = ".langs button";      // a click on a language leaves the focus there
document.addEventListener("keydown", (e) => {
  const at = document.activeElement, free = e.key !== " " && (at === document.body ? document.documentElement.classList.contains("example") : at.matches(LANGUAGE));
  if (!writes(e) || (at !== field && !free)) return;
  ownText();
  if (free) field.focus({ preventScroll: true });
}, true);
document.addEventListener("paste", (e) => {
  const at = document.activeElement;
  if (at !== field && at !== document.body && !at.matches(LANGUAGE)) return;
  ownText();
  if (at !== field) { field.focus(); document.execCommand("insertText", false, e.clipboardData.getData("text")); e.preventDefault(); }
}, true);
$("#example").onclick = () => { stopDemo(); handle && play(); };
$("#own").onclick = () => { ownText(); field.focus(); };
$("#clear").onclick = () => { stopDemo(); field.focus(); field.select(); if (!document.execCommand("delete")) empty(); };      // so that undo brings it back
$("#copy").onclick = async () => {
  handle?.flush();
  try { await navigator.clipboard.writeText(field.value); }
  catch { field.select(); document.execCommand("copy"); }
  $("#copy").textContent = "Copied";
  setTimeout(() => ($("#copy").textContent = "Copy the text"), 1400);
};

// ---- tap a word, or press Alt and the down arrow in it, to see its other forms ----
const report = (title, body) => `https://github.com/abdulashahbaz/hacek/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
const closeForms = () => { const inside = forms.contains(document.activeElement); forms.hidden = true; if (inside) field.focus(); };
field.addEventListener("click", () => otherForms());
field.addEventListener("keydown", (e) => {
  if (!e.altKey || e.key !== "ArrowDown") return;
  e.preventDefault();
  handle?.flush();
  otherForms();
  if (!forms.hidden) forms.querySelector("button").focus();
});
forms.addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], list = [...forms.children];
  if (!step) return;
  e.preventDefault();
  list[(list.indexOf(document.activeElement) + step + list.length) % list.length].focus();
});
function otherForms() {
  forms.hidden = true;
  const t = field.value;
  let a = field.selectionStart, b = a;
  if (field.selectionEnd !== a || !handle) return;
  while (a > 0 && isLetter(t[a - 1])) a--;
  while (b < t.length && isLetter(t[b])) b++;
  if (b - a < 1 || isLoose(t[b]) || isLoose(t[a - 1]) || b === t.length && field.selectionStart === b) return;
  const word = t.slice(a, b), h = before.h;
  const list = h.alternatives(t, a, b, 5).filter((x) => x.p > 0.002).map((x) => x.word);      // rarer ones are not words at all
  const plain = h.strip(word);
  const all = [...new Set([...list, plain])].filter((w) => w !== word).slice(0, 5);
  if (!all.length) return;
  forms.replaceChildren(...all.map((w) => {
    const el = document.createElement("button");
    el.type = "button"; el.textContent = w; el.lang = lang;
    el.onclick = () => { field.focus(); handle.choose(a, w); forms.hidden = true; };
    return el;
  }));
  const link = document.createElement("a");
  link.textContent = "Report a mistake"; link.target = "_blank"; link.rel = "noopener";
  link.href = report(`${RESULTS[lang].name}: ${word}`, `The page wrote "${word}". It should be:\n\nThe sentence (only if you want to share it):\n`);
  forms.append(link);
  // place it under the word, using the drawn letters to find the spot
  const range = document.createRange(), node = letters.firstChild;
  range.setStart(node, a); range.setEnd(node, b);
  const r = range.getBoundingClientRect(), home = $(".write").getBoundingClientRect();
  forms.hidden = false;
  forms.style.top = `${r.bottom - home.top + 4}px`;
  forms.style.left = `${Math.max(0, Math.min(r.left - home.left, home.width - forms.offsetWidth))}px`;
}
forms.addEventListener("mousedown", (e) => e.preventDefault());      // the field keeps the focus, and phones their keyboard
addEventListener("keydown", (e) => { if (e.key === "Escape") closeForms(); });
addEventListener("pointerdown", (e) => { if (!forms.contains(e.target) && e.target !== field) forms.hidden = true; });

// ---- numbers: how many of 100 words come out wrong ----
const KINDS = { everyday: "Everyday sentences", wiki: "Wikipedia articles" };
function numbers(kind) {
  const cell = (wrong, cls) => `<td class="${cls}"><span style="--w:${wrong}"></span>${wrong.toFixed(1)}</td>`;
  const rows = langs.filter((l) => RESULTS[l][kind]).map((l) => {
    const r = RESULTS[l][kind];
    return `<tr><th scope="row" lang="${l}">${RESULTS[l].name}</th>${cell(100 - r.nothing, "a")}${cell(100 - r.lexicon, "b")}${cell(100 - r.hacek, "c")}</tr>`;
  }).join("");
  $(".results").innerHTML = `<p>Vietnamese is the hardest: almost every word needs an accent. Wrong words out of 100, in text the network has never seen:</p>
    <div class="kinds" role="group" aria-label="Kind of text">${Object.entries(KINDS).map(([k, t]) => `<button type="button" data-kind="${k}" aria-pressed="${k === kind}">${t}</button>`).join("")}</div>
    <table><thead><tr><td></td><th scope="col">typed without accents</th><th scope="col">each word in its most frequent form</th><th scope="col">háček</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="small">Measure it yourself: <code>node bench/bench.mjs</code>. Published networks of about 30 MB are still a little better in most of these languages,
      <a href="https://github.com/abdulashahbaz/hacek#how-often-is-it-right">here is the comparison</a>.</p>`;
  for (const b of document.querySelectorAll(".kinds button")) b.onclick = () => numbers(b.dataset.kind);
}
numbers("everyday");
const minutes = langs.map((l) => RESULTS[l].minutes).filter(Boolean);
if (minutes.length) $("#trained").textContent = `That took ${Math.round(Math.min(...minutes))} to ${Math.round(Math.max(...minutes))} minutes for a language.`;

const wanted = location.hash.slice(1);
choose(langs.includes(wanted) ? wanted : "vi").then((ok) => { if (ok && !field.value) play(); });

// ---- the next visit works without a connection ----
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("sw.js").then(async () => {
    await navigator.serviceWorker.ready;
    // the first visit was loaded before the worker was there: hand it the same files again
    const copy = await caches.open("hacek-1");
    const files = [location.pathname, ...performance.getEntriesByType("resource").map((r) => r.name).filter((u) => u.startsWith(location.origin))];
    for (const f of files) if (!(await copy.match(f))) await copy.add(f).catch(() => {});
    document.documentElement.dataset.kept = "yes";
  }).catch(() => { /* private windows forbid it: the page works all the same */ });
}
