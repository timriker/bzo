#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The chat filter's matcher (docs/chat-filter-plan.md), from the forum
// report that started it: a list holding `hell`, `fu` and `pikk` filtered
// "hello" and "fun" on a bzfs. Real words pass; listed words, their
// leetspeak, spacing and affixes do not.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createChatFilter } = require('../server/chat-filter.cjs');
const { loadChatFilter } = require('../server/chat-filter-lists.cjs');

const masked = (filter, text) => filter.filterText(text).text;
const passes = (filter, text) => assert.equal(masked(filter, text), text, `"${text}" should pass`);
const caught = (filter, text) => assert.notEqual(masked(filter, text), text, `"${text}" should be filtered`);

// The forum's list, with a real-word list holding what they meant.
{
  const filter = createChatFilter({
    badWords: ['hell', 'fu', 'pikk', 'ass', 'fuck', 'dumb ass', '傻逼'],
    realWords: ['hello', 'shell', 'fun', 'classic', 'passport'],
  });
  passes(filter, "I'm hosting this map because I think it's fun");
  passes(filter, 'hello all');
  passes(filter, 'hellooo all');
  passes(filter, 'shell classic passport');
  passes(filter, 'as is');
  // Listed exactly: filtered, real word somewhere or not.
  assert.equal(masked(filter, 'I got you pikk'), 'I got you !@#$');
  caught(filter, 'go to hell');
  // Spellings.
  for (const text of ['FUUUCK', 'fück', 'f.u.c.k', 'f u c k you', 'a$$', 'xXfuckXx', 'fucked', 'dumbass']) {
    caught(filter, text);
  }
  // A short entry needs an affix: inside another word it is not the entry.
  passes(filter, 'Bassoon');
  // Scripts without spaces match anywhere, and a Latin word in one is
  // still a word.
  assert.equal(masked(filter, '你是傻逼吧'), '你是!@吧');
  assert.equal(masked(filter, '日本fuck'), '日本!@#$');
  // Spaces and punctuation around a word stay.
  assert.equal(masked(filter, 'oh hell, no'), 'oh !@#$, no');
}

// A callsign let in despite a match is never filtered as a word.
{
  const filter = createChatFilter({ badWords: ['pikk'] });
  caught(filter, 'gg pikk');
  filter.allow('Pikk');
  passes(filter, 'gg pikk');
  assert.equal(filter.isBad('xXpikkXx'), true);
}

// The shipped lists, built as the server builds them.
{
  const filter = loadChatFilter();
  passes(filter, 'hello all, this map is fun');
  // Common words in another language than the one that lists them.
  passes(filter, 'con el mapa del norte');
  passes(filter, 'peter got the flag');
  passes(filter, 'Scunthorpe');
  passes(filter, 'ashita mata ne');
  // An entry inside a longer word counts only where the word visibly breaks.
  for (const text of ['Bassman', 'my computer', 'therapist', 'cocktail', 'Pakistan', 'Chicago']) passes(filter, text);
  for (const text of ['xXfuckXx', 'BigFuckGun', 'fuck_you', 'ShitStorm']) caught(filter, text);
  for (const text of ['what the fuck', 'sh1t', 'motherfucker', 'bullshit', 'abgefuckt', 'kurva']) {
    caught(filter, text);
  }
  // Fast enough to run on every line.
  const line = 'hey nice shot, I think this map is really fun to play with everyone here tonight';
  const start = process.hrtime.bigint();
  for (let i = 0; i < 200; i++) filter.filterText(line);
  const microseconds = Number(process.hrtime.bigint() - start) / 200 / 1000;
  assert.ok(microseconds < 2000, `a clean line took ${microseconds.toFixed(0)} us`);
}

console.log('chat filter tests passed');
