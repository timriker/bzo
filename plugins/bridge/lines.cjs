/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The rules every chat bridge shares, whatever network it reaches: what a
// game line looks like outside, and what a line from outside may be inside.
// See docs/chat-bridge-plan.md, "One bridge, several transports".

'use strict';

// How many lines of one message from outside reach the game, and how long
// each may be: a chat line is short, and a long post is better read where it
// was written.
const GAME_LINES = 3;
const GAME_LINE_LIMIT = 200;

// Lines held while a network is not answering, beyond which the oldest go.
const QUEUE_LIMIT = 200;

// Text as another network shows it: no BZFlag colour codes (`ESC[...m`,
// whole) and no other control characters.
function plain(text) {
  // eslint-disable-next-line no-control-regex
  return String(text).replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

// A message from outside as the game lines it becomes: three at most, each
// cut to its limit, the last saying when there was more. Empty when there is
// nothing to say.
function gameLines(text, where) {
  const lines = String(text).split('\n').map(plain).filter(Boolean);
  const shown = lines.slice(0, GAME_LINES).map((line) => (line.length > GAME_LINE_LIMIT
    ? `${line.slice(0, GAME_LINE_LIMIT - 1)}…` : line));
  if (lines.length > GAME_LINES) shown[GAME_LINES - 1] += ` (more in ${where})`;
  return shown;
}

// A line from outside that is a command, which is not chat and never reaches
// the game as chat: `/` anywhere, and `!` where the network's own clients take
// `/` for themselves.
function isCommand(text, prefixes = ['/']) {
  const start = String(text).trim();
  return prefixes.some((prefix) => start.startsWith(prefix));
}

// The games a bridge hears, as `bz_getGameList` gives them, the main one
// first; one game with no id where the server hosts one or predates it.
function gameList(bz) {
  return typeof bz.bz_getGameList === 'function' ? bz.bz_getGameList() : [{ id: null, map: '', main: true }];
}

// `fn` run as the work of the game `id` names, so every call in it reads that
// game; as the game in hand where there is no id.
function inGame(bz, id, fn) {
  return id === null || id === undefined || typeof bz.bz_withGame !== 'function' ? fn() : bz.bz_withGame(id, fn);
}

// Who is in the game in hand: players, observers and bots counted, and the
// players by name.
function people(bz) {
  const players = [];
  let observing = 0;
  let bots = 0;
  for (const id of bz.bz_getPlayerIndexList()) {
    const record = bz.bz_getPlayerByIndex(id);
    if (!record) continue;
    if (record.team === bz.eObservers) observing++;
    else if (record.bot) bots++;
    else players.push(record);
  }
  return { players, playing: players.length, observing, bots };
}

// What a player plays on, as a bridge says it: the scoreboard's `T` letter
// (server/client-type.cjs) as a word. Bots are never said.
const CLIENT_WORDS = Object.freeze({ b: 'BZFlag', v: 'VR', m: 'mobile', d: 'desktop' });

// A person joining or leaving, as a bridge says it, with who is in now:
// `Foo joined, p 2 o 1 b 1` -- players, observers and bots, each left out at
// none -- `Foo joined hix, p 2` with the game's map as `where`, and
// `Foo (mobile) joined` with their scoreboard letter as `type`. Bots and
// observers are counted from what the game reports; the one leaving is
// already gone from it.
function rosterLine(bz, callsign, joined, where = '', type = '') {
  const { playing, observing, bots } = people(bz);
  const counts = [['p', playing], ['o', observing], ['b', bots]].filter(([, n]) => n > 0)
    .map(([key, n]) => `${key} ${n}`).join(' ');
  const on = CLIENT_WORDS[type] ? ` (${CLIENT_WORDS[type]})` : '';
  return `${plain(callsign)}${on} ${joined ? 'joined' : 'left'}${where ? ` ${where}` : ''}, ${counts || 'p 0'}`;
}

// The game a bridge's room talks to: the one with the most people playing,
// kept until another has more, so a tie or one person coming and going does
// not move it. `update()` answers the game it moved to, or null.
function createChatTarget(bz) {
  let target;
  return {
    update() {
      const counts = gameList(bz).map((each) => ({ ...each, playing: inGame(bz, each.id, () => people(bz).playing) }));
      const current = counts.find((each) => each.id === target) ?? counts.find((each) => each.main) ?? counts[0];
      const best = counts.reduce((most, each) => (each.playing > most.playing ? each : most), current);
      const moved = target !== undefined && best.id !== target;
      target = best.id;
      return moved ? best : null;
    },
    get id() { return target ?? null; },
  };
}

// How long after a bridge starts a person counts as rejoining: a restart
// drops everyone without their leaving being heard, and they come back
// within it.
const REJOIN_SECONDS = 120;

// Joins and leaves as a bridge says them, once: who the room was last told
// is in is kept in `store`, so a restart says nothing of the people coming
// back, and after `REJOIN_SECONDS` says who did not. `say(line)` posts.
// `everyGame` is a bridge that hears every game, whose people are in any.
function createRoster({ bz, store, say, setTimer = setTimeout, now = Date.now, everyGame = false }) {
  const startedAt = now();
  const told = new Set(store.load()?.in || []);
  const save = () => store.save({ in: [...told] });
  const inHand = () => bz.bz_getPlayerIndexList()
    .map((id) => bz.bz_getPlayerByIndex(id))
    .filter((record) => record && !record.bot)
    .map((record) => plain(record.callsign));
  const present = () => new Set(everyGame
    ? gameList(bz).flatMap((each) => inGame(bz, each.id, inHand)) : inHand());
  setTimer(() => {
    const here = present();
    for (const callsign of [...told]) {
      if (here.has(callsign)) continue;
      told.delete(callsign);
      say(rosterLine(bz, callsign, false));
    }
    save();
  }, REJOIN_SECONDS * 1000);
  return {
    // A person's join or leave event, said with the game's map as `where`
    // and `extra` after it. Whether it was said.
    heard(record, joined, { where = '', extra = '' } = {}) {
      if (!record || record.bot) return false;
      const callsign = plain(record.callsign);
      const rejoined = joined && told.has(callsign) && now() - startedAt < REJOIN_SECONDS * 1000;
      if (joined) told.add(callsign);
      else if (!told.delete(callsign)) return false;
      save();
      if (rejoined) return false;
      say(rosterLine(bz, record.callsign, joined, where, record.clientType) + extra);
      return true;
    },
  };
}

module.exports = {
  GAME_LINES, GAME_LINE_LIMIT, QUEUE_LIMIT, REJOIN_SECONDS, plain, gameLines, isCommand, rosterLine, createRoster,
  gameList, inGame, people, createChatTarget,
};
