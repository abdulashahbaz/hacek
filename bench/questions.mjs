// Spanish question words, with the opening mark and without it.      node bench/questions.mjs
import { load } from "../src/hacek.js";
import { everyday } from "./bench.mjs";

const ASK = /^¿?(qué|cómo|dónde|adónde|cuándo|quién|quiénes|cuál|cuáles|cuánto|cuánta|cuántos|cuántas)$/i;
const h = await load("es"), lines = (await everyday("es", true)).filter((s) => s.startsWith("¿")).filter((_, i) => i % 12 === 0);
for (const [name, f] of [["with ¿   ", (s) => s], ["without ¿", (s) => s.replace(/[¿¡]/g, "")]]) {
  let n = 0, right = 0;
  for (const line of lines.map(f)) {
    const out = h.restore(h.strip(line)).split(/\s+/);
    line.split(/\s+/).forEach((w, i) => { if (ASK.test(w)) { n++; right += out[i] === w; } });
  }
  console.log(`${name} ${lines.length} questions, ${right} of ${n} question words right (${(100 * right / n).toFixed(0)}%)`);
}
