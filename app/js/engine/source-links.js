// Links that open a doc page scrolled to, and highlighting, an item's evidence quote. Pure
// functions; no DOM access.
//
// Uses text fragments (`#:~:text=`). A quote of up to WHOLE_QUOTE_WORDS words is matched
// whole; a longer one by its first and last EDGE_WORDS words, which keeps links short and
// still finds the sentence if its middle is reworded. A browser without text fragment
// support, or a page that no longer has the quote, simply opens at the top as before.

export const WHOLE_QUOTE_WORDS = 10;
export const EDGE_WORDS = 5;

// encodeURIComponent leaves "-" alone, but text fragments reserve it (with "," and "&").
const encode = (words) => encodeURIComponent(words.join(" ")).replaceAll("-", "%2D");

export function quoteLink(url, quote) {
  const words = (quote ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return url;
  const text = words.length <= WHOLE_QUOTE_WORDS
    ? encode(words)
    : `${encode(words.slice(0, EDGE_WORDS))},${encode(words.slice(-EDGE_WORDS))}`;
  return `${url}${url.includes("#") ? "" : "#"}:~:text=${text}`;
}
