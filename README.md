# háček

Type without accents. They come back.

![Somebody types "toi khong biet tieng Viet" and the accents fall onto the letters](docs/demo.gif)

A small neural network for each language, trained by us from scratch, runs in your browser. `toi khong biet` becomes
`tôi không biết` while you type. Nothing is sent anywhere, and after the first visit it works without a connection.

**On your own text field** (one line, no dependencies):

```html
<script type="module">
  import { attach } from "https://cdn.jsdelivr.net/gh/abdulashahbaz/hacek/src/hacek.js";
  attach("textarea", "vi");
</script>
```

**In Node or a script:**

```js
import { load } from "hacek";
const vi = await load("vi");
vi.restore("hom nay troi dep qua");   // "hôm nay trời đẹp quá"
```

Until it is on npm: `npm install github:abdulashahbaz/hacek`. The page itself: `python -m http.server` in this folder, then open http://localhost:8000.

## How often is it right?

NUMBERS

## What it never does

The network does not write text. For every letter it chooses among the forms that letter has in the language: `a` can become `ạ`,
never `o`. So it cannot add, drop or change a word, and the text keeps its length. `npm test` checks that with random input, for
every language. These stay as they are, too: accents you typed yourself, letters you corrected back, web and mail addresses,
`@names`, `#tags`, file names, `code`, and words that mix letters and digits. Somebody who types with accents anyway is left in peace: after two such words
háček stops touching their plain ones.

## How it works

- **One network per language**, 1.7 million weights, 1.8 MB as 8-bit numbers. It reads the plain letters, 62 to the left and 33 to
  the right, and answers with one mark per letter. It never sees your accents, and it can only choose marks that the letter can carry.
- **Only the last letters are calculated again.** Every layer looks a fixed distance to both sides, so a key press changes a few
  dozen positions, and the rest is remembered. A test makes 400 random edits and compares every tenth with a fresh start, bit for bit.
- **1131 bytes of WebAssembly** do the multiplying ([src/kernel.ts](src/kernel.ts)). No runtime, no framework: the code is 9 KB when packed.
- **Calm while typing.** The word you are typing is left alone until you finish it. The three words before it may still change, after
  that they are settled. One more word of context is worth a lot, a fourth is worth nothing: `node bench/look.mjs vi`.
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
node ../bench/bench.mjs cs
```

Vietnamese was trained for 60 minutes, every other language for 25. The training needs less than 4 GB of graphics memory.

## What it cannot do

- **No native speaker has checked it yet.** The numbers compare with text that people wrote, which also has mistakes in it. If something
  looks wrong to you, [tell us](https://github.com/abdulashahbaz/hacek/issues/new). On the page, a tap on a word shows its other forms and a link to report it.
- Words that are the same without accents can both fit the sentence, and then it guesses. Rare names and slang are guesses, too.
- One language at a time. A French word in a Czech text gets no French accents.
- It writes `oe`, not `œ`, because it never changes the number of letters. The same is true for `ß` and `æ`.
- It needs a browser with WebAssembly SIMD ([Chrome 91, Firefox 89, Safari 16.4](https://caniuse.com/wasm-simd) or newer). There is no fallback.
- The slow phone in the table is Chrome slowed down four times on a desktop computer. We had no real phone to test with, only
  Chrome imitating the way an Android keyboard sends words.
- Text areas and text inputs only, not rich text editors.

## Others

This is not a new idea, and not the first one in a browser. What is new here is the size, that it works while you type, and that you can
retrain it in an evening.

- [Csanády and Lukács, 2022](https://arxiv.org/abs/2201.06757) ([code](https://github.com/aielte-research/Diacritics_restoration)):
  the closest relative, also a convolutional network that runs in the browser. Their model file is 10 MB, trained for about a day on four
  graphics cards.
- [Náplava, Straka, Straňák and Hajič, 2018](https://aclanthology.org/L18-1247.pdf): the paper with the test set we use, twelve
  languages, recurrent networks of about 30 MB (a size given in the paper above).
- [accentuate.us](https://cadhan.com/accentuate/index-en.html): a web service since 2010, once for 116 languages, today for Irish, Scottish
  Gaelic and Manx, which háček does not have.
- [aivivn-tone](https://github.com/iotayo/aivivn-tone): a Vietnamese contest entry in PyTorch.
- A keyboard layout or Telex: always right, if you have learned it.

## Licence

The code is [MIT](LICENSE). The models are [CC BY-SA 4.0](models/LICENSE.md), because they were trained on
[Wikipedia text under CC BY-SA 4.0 and GFDL](https://dumps.wikimedia.org/legal.html), and Creative Commons asks
[to pass that on](https://creativecommons.org/using-cc-licensed-works-for-ai-training-2/). What you write with them is yours.
Article text comes from [FineWiki](https://huggingface.co/datasets/HuggingFaceFW/finewiki). Everyday test sentences:
[Tatoeba](https://tatoeba.org/en/downloads), CC BY 2.0 FR, downloaded by the bench. The page is set in Bricolage Grotesque by Mathieu
Triay, [SIL Open Font License](page/fonts/OFL.txt), split into letters and accents by `tools/build-fonts.py`.
