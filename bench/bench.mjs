// How many words come out right? Runs the real browser code in Node.
//
//   node bench/bench.mjs            all languages, a few minutes
//   node bench/bench.mjs vi --all   one language, every test sentence
//   node bench/bench.mjs --save     also writes the numbers into the page
//   node bench/bench.mjs --chat     the everyday sentences without capitals and . , ! ? ¿ ¡
//
// Two kinds of text, none of it used for training:
//   everyday  sentences from Tatoeba (downloaded once from downloads.tatoeba.org)
//   wiki      paragraphs of Wikipedia articles that were kept out (bench/text)
// A word is what stands between two spaces, if it has a letter. It counts as right
// only if every letter in it is right.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { load } from "../src/hacek.js";

const here = (p) => new URL(p, import.meta.url);
const ISO = { vi: "vie", cs: "ces", pl: "pol", ro: "ron", hu: "hun", tr: "tur", fr: "fra", es: "spa", pt: "por", sk: "slk", hr: "hrv" };
const args = process.argv.slice(2), all = args.includes("--all"), save = args.includes("--save"), chat = args.includes("--chat");
const langs = args.filter((a) => !a.startsWith("--"));
if (!langs.length) langs.push(...readdirSync(here("../models/")).filter((f) => f.endsWith(".bin")).map((f) => f.slice(0, -4)));
const LIMIT = 6000;      // sentences per language, unless --all

export async function everyday(lang, every = all) {
  const file = here(`../data/${lang}/tatoeba.txt`);
  if (!existsSync(file)) {
    const url = `https://downloads.tatoeba.org/exports/per_language/${ISO[lang]}/${ISO[lang]}_sentences.tsv.bz2`;
    console.log(`downloading ${url}`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Tatoeba answered ${r.status}`);
    mkdirSync(here(`../data/${lang}/`), { recursive: true });
    // Node cannot unpack bzip2 itself: use the tool or Python, whichever is there
    const packed = Buffer.from(await r.arrayBuffer());
    let raw;
    for (const [cmd, a] of [["bzip2", ["-dc"]], ["python3", ["-c", "import sys,bz2;sys.stdout.buffer.write(bz2.decompress(sys.stdin.buffer.read()))"]],
      ["python", ["-c", "import sys,bz2;sys.stdout.buffer.write(bz2.decompress(sys.stdin.buffer.read()))"]]]) {
      try { raw = execFileSync(cmd, a, { input: packed, maxBuffer: 2 ** 30, stdio: ["pipe", "pipe", "ignore"] }); break; } catch { /* next */ }
    }
    if (!raw) throw new Error("bzip2 or Python is needed to unpack the test sentences");
    const seen = new Set();
    for (const line of raw.toString("utf8").split("\n")) {
      let s = line.split("\t").pop().trim().normalize("NFC").replace(/\u00a0/g, " ").replace(/[\u200b\ufeff]/g, "");
      if (lang === "ro") s = s.replace(/[şţŞŢ]/g, (c) => "șțȘȚ"["şţŞŢ".indexOf(c)]);
      if (s) seen.add(s);
    }
    writeFileSync(file, [...seen].join("\n"));
  }
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const step = every ? 1 : Math.max(1, Math.floor(lines.length / LIMIT));
  return lines.filter((_, i) => i % step === 0);
}

const words = (s) => s.split(/\s+/).filter((w) => /\p{L}/u.test(w));

function byLexicon(h, lex, text) {
  return text.replace(/[A-Za-z]+/g, (w) => {
    const form = lex[w.toLowerCase()];
    if (!form) return w;
    let out = "";
    for (let i = 0; i < w.length; i++) out += w[i] === w[i].toLowerCase() ? form[i] : h.choices.get(w[i])?.find(([, c]) => lower(h, c) === form[i])?.[1] ?? w[i];
    return out;
  });
}
const lower = (h, c) => (h.lang === "tr" ? c.toLocaleLowerCase("tr") : c.toLowerCase());

function measure(h, lex, lines) {
  const n = { words: 0, nothing: 0, lexicon: 0, hacek: 0, sentences: 0, sentencesRight: 0, ms: 0, chars: 0 };
  for (const right of lines) {
    const typed = h.strip(right), t0 = performance.now(), out = h.restore(typed);
    n.ms += performance.now() - t0;
    n.chars += typed.length;
    const want = words(right), a = words(typed), b = words(byLexicon(h, lex, typed)), c = words(out);
    want.forEach((w, i) => { n.words++; n.nothing += a[i] === w; n.lexicon += b[i] === w; n.hacek += c[i] === w; });
    n.sentences++; n.sentencesRight += out === right;
  }
  return n;
}

async function main() {
  const pct = (a, b) => ((100 * a) / b).toFixed(2).padStart(6) + "%";
  const results = {};
  console.log("language text        words   as typed   most frequent form   hacek    mistakes left   whole sentences right");
  for (const lang of langs) {
    const h = await load(lang), lex = JSON.parse(readFileSync(here(`lexicon/${lang}.json`), "utf8"));
    results[lang] = { name: h.name, mb: (statSync(here(`../models/${lang}.bin`)).size / 1e6).toFixed(1), minutes: h.net.info.minutes };
    const texts = chat ? [["chat", (await everyday(lang)).map((s) => s.toLocaleLowerCase(lang).replace(/[.,!?¿¡…]/g, ""))]]
      : [["everyday", await everyday(lang)], ["wiki", readFileSync(here(`text/${lang}.wiki.txt`), "utf8").split("\n").filter(Boolean)]];
    for (const [kind, lines] of texts) {
      const n = measure(h, lex, lines);
      results[lang][kind] = { words: n.words, nothing: +(100 * n.nothing / n.words).toFixed(2), lexicon: +(100 * n.lexicon / n.words).toFixed(2), hacek: +(100 * n.hacek / n.words).toFixed(2), sentences: +(100 * n.sentencesRight / n.sentences).toFixed(1) };
      console.log(`${lang}       ${kind.padEnd(9)} ${String(n.words).padStart(7)}   ${pct(n.nothing, n.words)}         ${pct(n.lexicon, n.words)}         ${pct(n.hacek, n.words)}   ${pct(n.words - n.hacek, n.words - n.lexicon)} of the lexicon's   ${pct(n.sentencesRight, n.sentences)}   (${(n.chars / n.ms).toFixed(0)}k chars/s)`);
    }
  }
  if (save && !chat) {
    const { RESULTS } = await import("../page/results.js");
    const order = Object.keys(ISO), merged = Object.fromEntries(Object.entries({ ...RESULTS, ...results })
      .filter(([l]) => existsSync(here(`../models/${l}.bin`))).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)));
    writeFileSync(here("../page/results.js"), "// Written by: node bench/bench.mjs --save\nexport const RESULTS = " + JSON.stringify(merged, null, 1) + ";\n");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
