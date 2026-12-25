// Guesses the language of text that may have lost its accents.
import { LANGS, WORDS } from "./words.js";

const langs = LANGS.split(" ");
const table = new Map(WORDS.split(" ").map((s) => s.split(":")));

/** Returns { lang, lead }: the likeliest language and how far it is ahead (above 12 is safe), or null. */
export function guess(text, allowed = langs) {
  const score = langs.map(() => 0);
  let known = 0;
  const plain = text.toLowerCase().replace(/đ/g, "d").replace(/ł/g, "l").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");
  for (const w of plain.match(/[a-z]+/g) ?? []) {
    const row = table.get(w);
    if (!row) continue;
    known++;
    for (let i = 0; i < langs.length; i++) score[i] += row.charCodeAt(i) - 97;
  }
  const order = langs.map((l, i) => [score[i], l]).filter(([, l]) => allowed.includes(l)).sort((a, b) => a[0] - b[0]);
  return known && order.length > 1 ? { lang: order[0][1], lead: order[1][0] - order[0][0] } : null;
}
