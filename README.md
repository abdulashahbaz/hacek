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

Until it is on npm: `npm install github:abdulashahbaz/hacek`. The page itself: `npx serve` in this folder, or any other file server.

## How often is it right?

NUMBERS

## What it never does

The network does not write text. For every letter it chooses among the forms that letter has in the language: `a` can become `ạ`,
never `o`. So it cannot add, drop or change a word, and the text keeps its length. `npm test` checks that with random input, for
every language. These stay as they are, too: accents you typed yourself, letters you corrected back, web and mail addresses,
`@names`, `#tags`, file names, `code`, and words that mix letters and digits.

## How it works

HOW

## Train your own

TRAIN

## What it cannot do

LIMITS

## Others

OTHERS

## Licence

LICENCE
