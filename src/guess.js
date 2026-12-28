// Guesses the language of text that may have lost its accents. Not needed by hacek.js itself.
import { LANGS, WORDS } from "./words.js";

const langs = LANGS.split(" ");
const table = new Map(WORDS.split(" ").map((s) => s.split(":")));
// English has nothing to put back. Only words that are rare in the other languages.
const ENGLISH = new Set(("the and you what this that with have are not hello how why is of it my we for was they your will would can " +
  "there which when who from has been were his her but she he be as at by all one out about into than then some them these").split(" "));

/** Is this language in the table? */
export const knows = (lang) => langs.includes(lang);

/** Returns { lang, lead }: the likeliest language ("en" for English) and how far it is ahead (above 12 is safe), or null. */
export function guess(text, allowed = langs) {
  const score = Object.fromEntries([...allowed.filter(knows), "en"].map((l) => [l, 0]));
  let known = 0;
  const plain = text.toLowerCase().replace(/đ/g, "d").replace(/ł/g, "l").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");
  for (const w of plain.match(/[a-z]+/g) ?? []) {
    const row = table.get(w), english = ENGLISH.has(w);
    if (!row && !english) continue;
    known++;
    langs.forEach((l, i) => { if (l in score) score[l] += row ? Math.min(12, row.charCodeAt(i) - 97) : 12; });
    if (!english) score.en += 12;
  }
  const order = Object.entries(score).sort((a, b) => a[1] - b[1]);
  return known ? { lang: order[0][0], lead: order[1][1] - order[0][1] } : null;
}
