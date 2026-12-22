/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The bad-word matcher behind `filterChat` and `filterCallsigns`
// (docs/chat-filter-plan.md). Upstream's aggressive match -- leetspeak,
// repeated letters, punctuation inside a word, a listed word with a prefix
// or suffix -- in any script, except that a real word passes: "hello" holds
// `hell` and "fun" holds `fu`, and neither is filtered. A word that is a
// listed entry exactly is always filtered.

const path = require('node:path');

const LIST_DIR = path.join(__dirname, 'word-lists');

// What a filtered character becomes, upstream's set (WordFilter.cxx).
const MASK = '!@#$%^&*';

// Upstream's prefixes and suffixes (WordFilter::WordFilter), less its
// single-letter suffixes other than `s` and `y`: those make "hello" `hell`
// plus `o` and "fun" `fu` plus `n`. A listed word with one of these around
// it is that word ("fucked", "whores", "abgefuckt"); a short entry inside a
// longer word counts only this way.
const PREFIXES = ['bz', 'beze', 'u', 'you', 'ura', 'k', 'ab', 'abge', 'ge', 'ver'];
const SUFFIXES = ['dom', 'ity', 'ment', 'sion', 'tion', 'ness', 'ance', 'ence', 'er', 'or', 'ist',
  'ive', 'ic', 'al', 'able', 'y', 'ous', 'ful', 'less', 'en', 'ize', 'ate', 'ify', 'fy', 'ed', 'ly',
  'ah', 'io', 'rs', 'rz', 'in', 'ster', 'meister', 's', 'es', 'ing', 'let', 'ers', 'ings', 'head', 'heads',
  // Germanic and Scandinavian endings ("abgefuckt", "bitchig", "niggere").
  't', 'te', 'ten', 'ig', 'ige', 'ar', 'as', 'ere', 'ern', 'ert'];
// An entry this long matches inside any word, affix or not ("xXfuckXx").
const ANYWHERE_LENGTH = 4;

// Characters that stand in for a letter. `1` and `|` are an i or an l, and
// a word holding them is tried both ways.
const LEET = {
  4: 'a', '@': 'a', 8: 'b', 3: 'e', 9: 'g', '!': 'i', 0: 'o', 5: 's', $: 's', 7: 't', '+': 't', 2: 'z',
};
const EITHER = new Set(['1', '|']);
// How many i-or-l characters a word is tried both ways for; past this they
// count as i.
const MAX_EITHER = 3;

// Scripts written without spaces between words: in a whitespace chunk in
// one of these an entry matches anywhere, since there are no words or
// affixes to check.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

// Case, accents and compatibility forms folded: "Ｆｕｃｋ" and "fück" are
// "fuck".
function fold(text) {
  return String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

// A word as a dictionary spells it: folded, letters only.
function plainWord(text) {
  return fold(text).replace(/[^\p{L}]/gu, '');
}

// A word as the real-word list is looked up: repeated letters collapsed, so
// "hellooo" finds "hello".
function lookupForm(text) {
  return plainWord(text).replace(/(\p{L})\1+/gu, '$1');
}

// Where a word visibly breaks between two letters: a case change
// ("xXfuckXx", "BigFuckGun"), or punctuation, a space or an underscore that
// is not a stand-in ("fuck_you"). An entry inside a longer word counts only
// at a break, so "Bassman" and "computer" pass and "xXfuckXx" does not.
const isUpper = (char) => /\p{Lu}/u.test(char);
const isLower = (char) => /\p{Ll}/u.test(char);

// The letters a word is read as, each way its i-or-l characters can go:
// folded, stand-ins turned into their letters, and everything else that is
// not a letter dropped. Each letter is `{ c, b }`, `b` true where the word
// breaks just before it.
function letterForms(text) {
  const chars = [...String(text)];
  const base = [];
  const either = [];
  let separated = false;
  chars.forEach((char, i) => {
    const prev = chars[i - 1];
    const next = chars[i + 1];
    // camelCase: lower then upper, or the last capital of a run of them
    // before a lower ("XFuck" is X, Fuck).
    const camel = prev !== undefined && ((isLower(prev) && isUpper(char))
      || (isUpper(prev) && isUpper(char) && next !== undefined && isLower(next)));
    for (const folded of fold(char)) {
      let letter = null;
      if (LEET[folded]) letter = LEET[folded];
      else if (EITHER.has(folded)) {
        if (either.length < MAX_EITHER) either.push(base.length);
        letter = 'i';
      } else if (/\p{L}/u.test(folded)) letter = folded;
      if (letter === null) {
        separated = true;
        continue;
      }
      base.push({ c: letter, b: base.length > 0 && (separated || camel) });
      separated = false;
    }
  });
  const forms = [];
  for (let mask = 0; mask < (1 << either.length); mask++) {
    const form = base.map((letter) => ({ ...letter }));
    either.forEach((at, bit) => { if (mask & (1 << bit)) form[at].c = 'l'; });
    forms.push(form);
  }
  return forms;
}

// Letters as runs: "hello" is h, e, l x2, o. A run keeps whether the word
// breaks before it. Letters may be plain characters (an entry's).
function toRuns(letters) {
  const runs = [];
  for (const item of letters) {
    const letter = typeof item === 'string' ? { c: item, b: false } : item;
    const last = runs[runs.length - 1];
    if (last && last.c === letter.c && !letter.b) last.n++;
    else runs.push({ c: letter.c, n: 1, b: letter.b });
  }
  return runs;
}

// A hit with only a known prefix or suffix around it: the entry itself.
// An entry of five letters or more with one more letter after it is that
// entry too ("niggere"); a four-letter one is not, or "hello" is `hell`.
const isAffixed = (hit) => (!hit.before || PREFIXES.includes(hit.before))
  && (!hit.after || SUFFIXES.includes(hit.after) || (hit.length >= 5 && hit.after.length === 1));

const expand = (runs) => runs.map((run) => run.c.repeat(run.n)).join('');

// The words of a line, with where each sits, so a match can be masked in
// place. Single characters in a row ("f u c k") are also offered joined.
function lineWords(text) {
  const words = [];
  for (const match of text.matchAll(/\S+/g)) {
    const chunk = match[0];
    if (UNSPACED.test(chunk)) {
      words.push({ text: chunk, start: match.index, unspaced: true });
      continue;
    }
    words.push({ text: chunk, start: match.index });
  }
  const joined = [];
  for (let i = 0; i < words.length;) {
    let j = i;
    while (j < words.length && [...words[j].text].length === 1) j++;
    if (j - i >= 3) {
      const last = words[j - 1];
      joined.push({
        text: words.slice(i, j).map((word) => word.text).join(''),
        start: words[i].start,
        end: last.start + last.text.length,
      });
      i = j;
    } else {
      i = j + 1;
    }
  }
  return { words, joined };
}

// `realWords` are words that pass even where an entry sits at a break in
// them (server/chat-filter-lists.cjs).
function createChatFilter({ badWords = [], realWords = [] } = {}) {
  // Entries by their run letters: `ass` is under "as" with counts [1, 2], so
  // a word is checked by looking up each stretch of its own runs, and "as"
  // (an s short) does not match while "aaasss" does.
  let index = new Map();
  let exact = new Set();
  let unspacedEntries = [];
  let longest = 0;
  let real = new Set();
  const allowed = new Set();

  function setEntries(list) {
    index = new Map();
    exact = new Set();
    unspacedEntries = [];
    longest = 0;
    for (const entry of list) {
      const plain = plainWord(entry);
      if (!plain || exact.has(plain)) continue;
      exact.add(plain);
      if (UNSPACED.test(plain)) {
        unspacedEntries.push(plain);
        continue;
      }
      const runs = toRuns([...plain]);
      const key = runs.map((run) => run.c).join('');
      if (!index.has(key)) index.set(key, []);
      const length = [...plain].length;
      index.get(key).push({ counts: runs.map((run) => run.n), anywhere: length >= ANYWHERE_LENGTH, length });
      longest = Math.max(longest, runs.length);
    }
  }
  function setRealWords(list) {
    real = new Set((list || []).map(lookupForm));
  }
  setEntries(badWords);
  setRealWords(realWords);

  // Every place an entry sits in a word's runs: whether it is the whole
  // word, and the letters before and after it.
  function hits(runs) {
    const found = [];
    for (let i = 0; i < runs.length; i++) {
      let key = '';
      for (let len = 1; len <= longest && i + len <= runs.length; len++) {
        key += runs[i + len - 1].c;
        const candidates = index.get(key);
        if (!candidates) continue;
        for (const entry of candidates) {
          if (!entry.counts.every((n, k) => runs[i + k].n >= n)) continue;
          found.push({
            whole: i === 0 && len === runs.length,
            anywhere: entry.anywhere,
            length: entry.length,
            before: expand(runs.slice(0, i)),
            after: expand(runs.slice(i + len)),
            // The word breaks where the entry starts or ends.
            atBreak: (i > 0 && runs[i].b) || (i + len < runs.length && runs[i + len].b),
          });
        }
      }
    }
    return found;
  }

  // Whether one word, as written, is filtered.
  function wordIsBad(word) {
    const plain = plainWord(word);
    if (allowed.has(plain)) return false;
    const found = letterForms(word).flatMap((letters) => hits(toRuns(letters)));
    if (found.length === 0) return false;
    if (found.some((hit) => hit.whole || isAffixed(hit))) return true;
    if (real.has(lookupForm(word))) return false;
    return found.some((hit) => hit.anywhere && hit.atBreak);
  }

  // Spans of an unspaced chunk that hold an entry.
  function unspacedSpans(chunk) {
    const spans = [];
    const folded = fold(chunk);
    // Folding keeps these scripts one-to-one, so a span in `folded` is the
    // same span in `chunk`.
    if (folded.length !== chunk.length) return spans;
    for (const entry of unspacedEntries) {
      for (let at = folded.indexOf(entry); at >= 0; at = folded.indexOf(entry, at + 1)) {
        spans.push([at, at + entry.length]);
      }
    }
    return spans;
  }

  // The spans of `text` to mask, as [start, end) pairs.
  function badSpans(text) {
    const { words, joined } = lineWords(String(text));
    const spans = [];
    for (const word of words) {
      if (word.unspaced) {
        for (const [start, end] of unspacedSpans(word.text)) spans.push([word.start + start, word.start + end]);
        // Latin words inside a CJK chunk ("日本fuck") are checked as words too.
        for (const part of word.text.matchAll(/[\p{Script=Latin}\p{N}@$!|+]+/gu)) {
          if (wordIsBad(part[0])) spans.push([word.start + part.index, word.start + part.index + part[0].length]);
        }
        continue;
      }
      if (wordIsBad(word.text)) spans.push([word.start, word.start + word.text.length]);
    }
    for (const run of joined) {
      if (wordIsBad(run.text)) spans.push([run.start, run.end]);
    }
    return spans;
  }

  // `text` with every filtered word masked: its letters, digits and
  // stand-ins. Spaces and punctuation stay, so the line keeps its shape.
  function filterText(text) {
    const source = String(text);
    const spans = badSpans(source);
    if (spans.length === 0) return { text: source, changed: false };
    const chars = [...source];
    // Spans are in UTF-16 units; map them onto code points.
    const unitToPoint = [];
    let unit = 0;
    chars.forEach((char, point) => {
      for (let k = 0; k < char.length; k++) unitToPoint[unit + k] = point;
      unit += char.length;
    });
    let maskIndex = 0;
    const masked = new Set();
    for (const [start, end] of spans) {
      for (let u = start; u < end; u++) masked.add(unitToPoint[u]);
    }
    const out = chars.map((char, point) => {
      if (!masked.has(point) || !/[\p{L}\p{N}@$!|+]/u.test(char)) return char;
      return MASK[maskIndex++ % MASK.length];
    });
    return { text: out.join(''), changed: true };
  }

  return {
    filterText,
    // Whether a callsign or motto holds a filtered word, whole or in part.
    isBad: (text) => badSpans(String(text)).length > 0 || wordIsBad(String(text).replace(/\s+/g, '')),
    wordIsBad,
    // Both lists at once, as server/chat-filter-lists.cjs builds them.
    setLists: (lists) => {
      setEntries(lists.badWords);
      setRealWords(lists.realWords);
    },
    // Where entries sit in a word, for server/chat-filter-lists.cjs.
    wordHits: (word) => letterForms(word).flatMap((letters) => hits(toRuns(letters)))
      .map((hit) => ({ ...hit, affixed: isAffixed(hit) })),
    // A callsign let in despite a match: never filtered as a word in chat.
    allow: (word) => allowed.add(plainWord(word)),
    disallow: (word) => allowed.delete(plainWord(word)),
    allowed: () => [...allowed],
    entryCount: () => exact.size,
  };
}

module.exports = {
  createChatFilter,
  plainWord,
  LIST_DIR,
};
