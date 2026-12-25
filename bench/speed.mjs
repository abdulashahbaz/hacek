// Time per key press and per page of text, in Node.   node bench/speed.mjs vi
import { load } from "../src/hacek.js";
const h = await load(process.argv[2] ?? "vi");
const text = "hom nay troi dep qua, minh di uong ca phe nhe, roi ve nha an com voi gia dinh. ".repeat(12);
h.restore(text);
const times = [];
for (let i = 400; i < 800; i++) {
  const t = text.slice(0, i), t0 = performance.now();
  let from = i;                                    // the last three words are looked at again
  for (let n = 0; n < 4; n++) from = t.lastIndexOf(" ", from - 1);
  h.restoreRange(t, from + 1, i);
  times.push(performance.now() - t0);
}
times.sort((a, b) => a - b);
console.log(`per key press: ${times[200].toFixed(1)} ms in the middle, ${times[380].toFixed(1)} ms for the slowest 5%`);
const t0 = performance.now();
h.restore(text.slice(0, 900) + "x" + text.slice(0, 900));
console.log(`pasted text: ${(1801 / (performance.now() - t0)).toFixed(1)} thousand characters per second`);
