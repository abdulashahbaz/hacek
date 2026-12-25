// How far does a word have to look ahead? The page shows a word as soon as it is finished and
// may still correct it while the next words arrive. This measures how right a word is when only
// so many words after it are known.      node bench/look.mjs vi
import { load } from "../src/hacek.js";
import { everyday } from "./bench.mjs";

const lang = process.argv[2] ?? "vi", h = await load(lang);
const lines = (await everyday(lang)).filter((l) => l.split(" ").length >= 8).slice(0, 700);
console.log(`${lang}: ${lines.length} everyday sentences of eight words and more`);
for (const look of [0, 1, 2, 3, 4, 99]) {
  let n = 0, right = 0;
  for (const line of lines) {
    const typed = h.strip(line), words = [...line.matchAll(/\S*\p{L}\S*/gu)];
    words.forEach((w, i) => {
      const a = w.index, b = a + w[0].length, end = words[i + look] ? words[i + look].index + words[i + look][0].length : line.length;
      const now = look === 99 ? typed : typed.slice(0, end) + " ";
      n++;
      right += h.restoreRange(now, a, b).slice(a, b) === w[0];
    });
  }
  console.log(`${look === 99 ? "the whole sentence  " : `${look} words after it     `}  ${(100 * right / n).toFixed(2)}% of ${n} words right`);
}
