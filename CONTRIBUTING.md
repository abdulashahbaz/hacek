# Contributing

**You speak one of the languages?** That is the most useful help. Open an issue with what you
typed, what came out and what it should have been. One sentence is enough.

**A new language** needs one line with its accented letters in `train/letters.py`, then the
commands under "Train your own" in the README. It goes in if it clearly beats the
"most frequent form" column of `node bench/bench.mjs xx` on everyday sentences.

**Code:** `npm test` has to pass. `test/browser.test.mjs` types into a real Chrome (or Edge: set `CHROME` to its path) and is skipped if there is none. After a change to the page or to `sw.js`, `node tools/offline.mjs`, too. No runtime dependencies, please. After a change in
`src/kernel.ts` run `npm install` and `npm run build`.
