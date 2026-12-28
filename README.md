# háček

Type without accents. They come back.

![Somebody types "toi khong biet tieng Viet" and the accents fall onto the letters](docs/demo.gif)

A small neural network for each language, trained by us from scratch, runs in your browser: Vietnamese, Czech, Polish, Romanian, Hungarian, Turkish, French, Spanish and Portuguese. `toi khong biet` becomes
`tôi không biết` while you type. Nothing is sent anywhere, and after the first visit it works without a connection.

**[Try it in the browser](https://abdulashahbaz.github.io/hacek/)**

**On your own text field** (one line, no dependencies):

```html
<script type="module">
  import { attach } from "https://cdn.jsdelivr.net/gh/abdulashahbaz/hacek@0.1.0/src/hacek.js";
  attach("textarea", "vi");
</script>
```

**In Node or a script:**

```js
import { load } from "hacek";
const vi = await load("vi");
vi.restore("minh di uong ca phe nhe");   // "mình đi uống cà phê nhé"
```

Until it is on npm: `npm install github:abdulashahbaz/hacek`. The page itself: `python -m http.server` in this folder, then open http://localhost:8000.

## How often is it right?

The weak places first:

- **Vietnamese is the hardest.** Almost every word needs an accent. Of 100 everyday words 6 come out wrong, and every third sentence has a mistake in it. The most
  common mistake is the name Tom, which is all over the test sentences and becomes `tôm`, a shrimp.
- **Spanish questions without the opening `¿`.** `donde esta el bano?` becomes `donde está el baño?`, the accent on `dónde` is missing. In 4,409 questions 45 of 100
  question words are right without the `¿`, with it 96: `node bench/questions.mjs`.
- **Larger networks are better.** A network from 2018, about 17 times the size, beats ours in six of the eight languages that we can compare. For Turkish and Spanish
  even counting words together with their neighbours does (second table).

Words right out of 100, in text the networks have not seen. Words that need no accent count, too.

| | typed without accents | most frequent form | **háček** | háček, whole sentences | háček, chat style | Wikipedia: most frequent form | Wikipedia: **háček** |
|---|--:|--:|--:|--:|--:|--:|--:|
| Vietnamese | 14.45 | 71.55 | **94.15** | 64 | 92.34 | 74.87 | **97.05** |
| Czech | 54.67 | 96.26 | **98.11** | 91 | 97.60 | 95.80 | **98.07** |
| Polish | 62.38 | 97.33 | **99.06** | 96 | 98.79 | 97.91 | **99.38** |
| Romanian | 69.71 | 96.19 | **98.74** | 92 | 98.24 | 97.04 | **99.06** |
| Hungarian | 60.89 | 96.16 | **98.05** | 90 | 97.77 | 96.34 | **98.27** |
| Turkish | 59.10 | 96.94 | **99.27** | 97 | 98.83 | 96.56 | **98.95** |
| French | 86.13 | 95.90 | **99.42** | 96 | 99.42 | 97.59 | **99.28** |
| Spanish | 86.62 | 95.75 | **98.70** | 91 | 97.68 | 99.01 | **99.48** |
| Portuguese | 83.28 | 96.37 | **99.02** | 93 | 98.65 | 98.12 | **99.28** |

`node bench/bench.mjs` prints this table in about 8 minutes (Tatoeba grows, so a fresh download moves the everyday numbers a little). "Most frequent form" always writes a word the way it is written most often in
the same training text: the simplest thing that works. Everyday sentences come from Tatoeba, the others are paragraphs of Wikipedia articles that were
kept out of the training. A word counts only if every letter in it is right. "Chat style" is the same sentences without capitals and without `. , ! ? ¿ ¡`
(`node bench/bench.mjs --chat`).

**On a published test set** ([Náplava and others, 2018](https://aclanthology.org/L18-1247.pdf), table 6, 30,000 sentences of Wikipedia for each language), next to what others measured there:

| | most frequent form, our count | their count | counting with neighbours | **háček**, 1.8 MB | network of 2022, 10 MB | network of 2018, about 30 MB | the same and a language model |
|---|--:|--:|--:|--:|--:|--:|--:|
| Vietnamese | 72.86 | 71.64 | 86.39 | **95.53** |  | 97.55 | 97.73 |
| Czech | 95.84 | 95.90 | 98.14 | **98.24** | 97.83 | 98.71 | 99.06 |
| Polish | 96.97 | 97.08 | 98.41 | **99.03** | 99.03 | 99.03 | 99.55 |
| Romanian | 95.83 | 85.33 | 90.46 | **98.00** |  | 97.99 | 98.37 |
| Hungarian | 96.43 | 97.49 | 98.32 | **98.57** | 98.24 | 99.02 | 99.29 |
| Turkish | 98.38 | 98.78 | 99.05 | **98.96** |  | 99.18 | 99.28 |
| French | 97.88 | 97.93 | 99.31 | **99.44** |  | 99.54 | 99.71 |
| Spanish | 99.02 | 99.11 | 99.53 | **99.42** |  | 99.58 | 99.65 |

`python train/published.py vi cs pl ro hu tr fr es` prints our two columns and theirs. It needs the packages under "Train your own", fetches the test set, and counts the most
frequent form in the training text, which `python train/data.py` must have fetched before (without it, that column stays empty). The last column is the best
number in their table for every language.
"Counting with neighbours" is their stronger method without a network: it also looks at the words next to a word. The network of 2022 is
[the closest relative](https://arxiv.org/abs/2201.06757) (table 7), 10 MB and in the browser, too. Both papers opened on 28 December 2026.

- **Turkish is harder for us than the table shows.** Their input still tells `ı` from `i`
  ([their table of letters](https://github.com/arahusky/diacritics_restoration/blob/master/data/diacritization_stripping_data.py) has no entry for `ı`),
  so in this table we get the same help. Without it, which is how people type, háček has 98.15% of these words right and the most frequent form 96.67%.
- **Why their Romanian count is ten points lower than ours:** probably old letters. The test set writes `ș` and `ț` with a comma, but in the beginning of their web text,
  1.8 million characters, the older `ş` and `ţ` with a cedilla are almost twice as frequent, and a method that learned those gets every such word wrong. If we count all
  words with `ș` or `ț` as wrong, our 95.83% becomes 84.64%. háček writes the comma and leaves a cedilla that you typed as it is.
- **Are test sentences in the training text?** `python train/leaks.py vi cs ...` looks for every sentence of eight words or more, word for word: 2 of 826,815 from Tatoeba,
  none of the Wikipedia paragraphs, 3 of 216,972 of the published test set.

**How fast?** A key press takes 3.6 ms in Chrome on a desktop computer (i5-14400F) and 21 ms when Chrome is slowed down four times, 5 of 100 take
longer than 4.6 and 35 ms: `node bench/browser.mjs vi`. The first visit loads 2.1 MB and is ready after 2.2 seconds at 10 Mbit/s. In Node about 10,000 characters
a second: `node bench/speed.mjs vi`.

## What it can change

Only accents. The network does not write text: for every letter it chooses among the forms that letter has in the language. `a` can become `ạ`,
never `o`. Take the accents away and the text is the same as before, letter for letter, and as long as before. `npm test` checks that with random input,
for every language. **A wrong accent can still make another word**: the name Tom becomes `tôm`, a shrimp.

These stay as you typed them: accents of any language, letters you corrected back one at a time (take away the `ô`, type `o`), web and mail addresses and everything else of the form `x.y`, `@names`,
`#tags`, paths, `code` and code between lines of three backticks, words that mix letters and digits, and letters whose accent is a character of its own
(macOS sometimes writes them that way). While you type `adevarul.ro` háček cannot know yet that it is an address: it writes `adevărul`, and takes the accent back
when the dot and the next letter come. The same happens with an `@`. Somebody who types with accents anyway is left in peace: after two such words
háček stops touching their plain ones.

## On your page

- **Forms.** The last word gets its accents before a form is sent and before an Enter key reaches your code. If you send with a button of your own, call
  `flush()` on what `attach()` returns. After every change the field fires an `input` event, so frameworks notice.
- **Undo** works, also after Tab or a click somewhere else. After undo and redo nothing is written until the next key. If your code takes the
  focus away while a word is unfinished, or a phone closes its keyboard, háček can only write that last word past the browser's undo.
- **A security policy** (CSP) must allow WebAssembly: `script-src https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src https://cdn.jsdelivr.net`, or `'self'`
  in place of the address if you host the files yourself.
- **Long texts** are done in pieces, about 6,000 characters a second, and the page stays usable meanwhile. `onchange` tells how many are `left`.
- `attach()` takes a `<textarea>` or an `<input>` of type `text` or `search` and says so if it gets something else.

## How it works

- **One network per language**, 1.7 million weights, 1.8 MB as 8-bit numbers. It reads the plain letters, 62 to the left and 33 to
  the right, and answers with one mark per letter. It never sees your accents, and it can only choose marks that the letter can carry.
- **Only the last letters are calculated again.** Every layer looks a fixed distance to both sides, so a key press changes a few
  dozen positions, and the rest is remembered. A test makes 400 random edits and compares every tenth with a fresh start, bit for bit.
- **1131 bytes of WebAssembly** do the multiplying ([src/kernel.ts](src/kernel.ts)). No runtime, no framework: the code is 11 KB when packed.
- **Calm while typing.** The word you are typing is left alone until you finish it. The three words before it may still change, after
  that they are settled. The next word is worth a lot (Vietnamese goes from 84.8% to 93.4%), a fourth one next to nothing (94.3% to 94.4%):
  `node bench/look.mjs vi`.
- **Learned from** Wikipedia articles, from its talk pages, because people there talk to each other, and from Wikiquote, Wikivoyage and
  Wikibooks (for Vietnamese also Wikisource, for its novels).

## Train your own

One line per language in [train/letters.py](train/letters.py) says which letters it has. Then:

```
pip install -r train/requirements.txt        # and PyTorch for your graphics card: https://pytorch.org
cd train
python data.py cs                 # about 11 minutes, 0.6 GB on the disk
python train.py cs --minutes 25   # an RTX 3060 Ti; a stopped run goes on where it was
python export.py cs               # writes models/cs.bin, 1.8 MB
python lexicon.py cs              # what the bench needs
python sources.py cs              # which Wikipedia articles its test paragraphs are from
python fixture.py cs              # what `npm test` compares the browser code with
node ../bench/bench.mjs cs --save # prints the numbers and puts the language on the page
```

Example sentences for the page go into `EXAMPLES` in [page/page.js](page/page.js). Vietnamese was trained for 60 minutes, every other language for 25. The training needs less than 4 GB of graphics memory.

## What it cannot do

- **No native speaker has checked it yet.** The numbers compare with text that people wrote, which also has mistakes in it. If something
  looks wrong to you, [tell us](https://github.com/abdulashahbaz/hacek/issues/new). On the page, a tap on a word (or Alt and the down arrow) shows its other forms and a link to report it.
- Words that are the same without accents can both fit the sentence, and then it guesses. Rare names and slang are guesses, too.
- The examples on the page are ones that come out right. `je suis tres decu`, for example, becomes `je suis très décu` instead of `déçu`.
- A dot between two letters looks like an address. So abbreviations such as Romanian `î.Hr.` and `ș.a.` do not get their accents, and neither do the two words around a
  full stop without a space after it (`qua.hom nay`). In our test paragraphs that costs Romanian 0.05 points and the others 0.02 or less.
- One language at a time. A French word in a Czech text gets no French accents.
- It writes `oe`, not `œ`, because it never changes the number of letters. The same is true for `ß` and `æ`.
- It needs a browser with WebAssembly SIMD ([Chrome 91, Firefox 89, Safari 16.4](https://caniuse.com/wasm-simd) or newer). There is no fallback.
- The slow phone above is Chrome slowed down four times on a desktop computer. We had no real phone to test with, only
  Chrome imitating the way an Android keyboard sends words.
- Text areas and text inputs only, not rich text editors.

## Others

This is not a new idea, not the first one in a browser and not the first one that works while you type. What háček adds: nine languages with one small network each,
that you can put on your own text field, and that you can retrain in an evening.

- [Csanády and Lukács, 2022](https://arxiv.org/abs/2201.06757) ([code](https://github.com/aielte-research/Diacritics_restoration)):
  the closest relative, also a convolutional network that runs in the browser. Their model file is 10 MB and took about a day on four
  graphics cards. For Czech, Polish, Hungarian and Slovak.
- [Náplava, Straka, Straňák and Hajič, 2018](https://aclanthology.org/L18-1247.pdf): the paper with the test set we use, twelve
  languages, recurrent networks of about 30 MB (a size given in the paper above), more accurate than ours in most languages.
- [deasciifier.com](https://deasciifier.com/): Turkish, in the browser, converts while you type and shows a menu for corrections. The rules come from Deniz Yüret's
  turkish-mode for Emacs. We have not compared the results.
- [CzAccent](https://nlp.fi.muni.cz/cz_accent/) of Masaryk University: Czech, a text box whose text is sent to their server, also
  [an interface for programs](https://nlp.fi.muni.cz/languageservices/). We have not compared the results.
- [accentuate.us](https://cadhan.com/accentuate/index-en.html): a web service since 2010, once for 116 languages, since 2018 for three Gaelic
  languages, which háček does not have.
- [aivivn-tone](https://github.com/iotayo/aivivn-tone): a Vietnamese contest entry in PyTorch.
- A keyboard layout or Telex: always right, if you have learned it.

The pages behind these links were opened on 28 December 2026.

## Licence

The code is [MIT](LICENSE). The models are [CC BY-SA 4.0](models/LICENSE.md), because they were trained on
[Wikipedia text under CC BY-SA 4.0 and GFDL](https://dumps.wikimedia.org/legal.html), and Creative Commons asks
[to pass that on](https://creativecommons.org/using-cc-licensed-works-for-ai-training-2/). What you write with them is yours.
The paragraphs in `bench/text` are quotations from Wikipedia articles; `bench/text/*.sources.tsv` names the article and its address for each of them. Article text comes from [FineWiki](https://huggingface.co/datasets/HuggingFaceFW/finewiki). Everyday test sentences:
[Tatoeba](https://tatoeba.org/en/downloads), CC BY 2.0 FR, downloaded by the bench. The page is set in Bricolage Grotesque by Mathieu
Triay, [SIL Open Font License](page/fonts/OFL.txt), split into letters and accents by `tools/build-fonts.py`.
