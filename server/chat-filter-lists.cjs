/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The chat filter's lists, built when the server loads
// (docs/chat-filter.md). The entries are `word-lists/bad/*.txt`, or a
// server's own `badwords` file. An entry that is a common word in a language
// that does not list it is that language's word instead, from
// `word-lists/real/*.txt.gz`: `con` (Spanish and Italian "with"), `slut`
// (Swedish "end"), `sex` (Scandinavian "six") -- unless still-bad.txt keeps
// it, for the same insult borrowed into another language (`fuck`).

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createChatFilter, plainWord, LIST_DIR } = require('./chat-filter.cjs');

// How common a word must be in a language for an entry spelled the same to
// count as that language's word rather than the insult; the lists hold this
// many words each.
const COMMON_RANK = 5000;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

const BAD_DIR = path.join(LIST_DIR, 'bad');
const REAL_DIR = path.join(LIST_DIR, 'real');

const readLines = (file) => fs.readFileSync(file, 'utf8').split('\n').map((line) => line.trim());
const listed = (file) => (fs.existsSync(file) ? readLines(file) : [])
  .filter((line) => line && !line.startsWith('#'));

// The entries, each with the list it came from ("en", "bzflag", "custom").
function readBadSources(badwordsFile) {
  if (badwordsFile) return [{ language: 'custom', lines: readLines(badwordsFile) }];
  return fs.readdirSync(BAD_DIR).filter((file) => file.endsWith('.txt')).sort()
    .map((file) => ({ language: file.replace(/\.txt$/, ''), lines: readLines(path.join(BAD_DIR, file)) }));
}

// Comments dropped, and anything under three letters (two in a script
// without spaces) left out, since `s&m` would catch "sms".
function entriesOf(sources) {
  const entries = new Map();
  for (const { language, lines } of sources) {
    for (const raw of lines) {
      const text = raw.replace(/#.*$/, '').trim();
      const plain = plainWord(text);
      if (plain.length < (UNSPACED.test(plain) ? 2 : 3)) continue;
      if (!entries.has(plain)) entries.set(plain, { text, languages: new Set() });
      entries.get(plain).languages.add(language);
    }
  }
  return entries;
}

// Each language's commonest words, by folded form.
function commonWords() {
  const byLanguage = new Map();
  for (const file of fs.readdirSync(REAL_DIR).filter((name) => name.endsWith('.txt.gz')).sort()) {
    const language = file.replace(/\.txt\.gz$/, '').replace(/^zh_(cn|tw)$/, 'zh');
    if (!byLanguage.has(language)) byLanguage.set(language, new Set());
    const words = byLanguage.get(language);
    const lines = zlib.gunzipSync(fs.readFileSync(path.join(REAL_DIR, file))).toString('utf8').split('\n');
    for (const line of lines.slice(0, COMMON_RANK)) {
      const word = plainWord(line);
      if (word) words.add(word);
    }
  }
  return byLanguage;
}

// The entries in use, and the real words: entries that are another
// language's common word, and also-real.txt's.
function buildLists(badwordsFile) {
  const entries = entriesOf(readBadSources(badwordsFile));
  const common = commonWords();
  const stillBad = new Set(listed(path.join(LIST_DIR, 'still-bad.txt')).map(plainWord));
  const real = new Set(listed(path.join(LIST_DIR, 'also-real.txt')).map(plainWord));
  const collided = [];
  for (const [plain, entry] of entries) {
    if (stillBad.has(plain)) continue;
    for (const [language, words] of common) {
      if (entry.languages.has(language) || !words.has(plain)) continue;
      real.add(plain);
      collided.push(`${plain} (${language})`);
      break;
    }
  }
  return {
    badWords: [...entries].filter(([plain]) => !real.has(plain)).map(([, entry]) => entry.text),
    realWords: [...real],
    collided,
  };
}

// The filter for a server's list, or the shipped ones.
function loadChatFilter({ badwordsFile = null, log = () => {} } = {}) {
  const started = Date.now();
  const lists = buildLists(badwordsFile);
  log(`[FILTER] ${lists.badWords.length} entries, ${lists.collided.length} passing as another language's word,`
    + ` in ${Date.now() - started}ms`);
  return createChatFilter(lists);
}

module.exports = { buildLists, loadChatFilter, BAD_DIR, REAL_DIR, COMMON_RANK };
