The code of hacek is MIT. The files in this folder are not.

They were trained on Wikipedia articles and talk pages and on Wikiquote,
Wikivoyage, Wikibooks and (Vietnamese only) Wikisource, written by their
contributors and licensed CC BY-SA 4.0 and GFDL
(https://dumps.wikimedia.org/legal.html). Whether trained weights are an
adaptation of the text is not settled law. Creative Commons writes that models
based on ShareAlike works should carry the same licence when they are shared
(https://creativecommons.org/using-cc-licensed-works-for-ai-training-2/).
We follow that:

**The files in models/ are licensed CC BY-SA 4.0**
(https://creativecommons.org/licenses/by-sa/4.0/).

You may use them for anything, also commercially. Say that they come from hacek
and were trained on Wikipedia, and share changed models under the same licence.
The text that you write with them is yours: they only add accents to it.

The same licence covers bench/text (paragraphs of Wikipedia articles; the title
and the address of each article are in bench/text/<language>.sources.tsv, its
authors are in the history of that page) and bench/lexicon (word forms counted in
the training text). The paragraphs were tidied by train/data.py, not rewritten.
