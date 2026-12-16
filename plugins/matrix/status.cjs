/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The game at a glance, pinned in the bridged room: the map, the game type
// and who is in, as one notice the bridge edits as it changes rather than a
// line each time. An edit replaces the message where it stands, so the room
// carries no new line and nobody is notified. See docs/matrix.md, "Status".

'use strict';

const { gameList, inGame, people, plain } = require('../bridge/lines.cjs');

// Edits at most this often: a burst of joins is one edit.
const STATUS_EDIT_MS = 10000;
const PINNED = 'm.room.pinned_events';

// BZFlag's own short names for the game types, by bz_eGameType.
const GAME_TYPES = ['ffa', 'offa', 'ctf', 'rabbit'];

// One game's line, from the game in hand: the map, the game type, the counts
// -- players, observers, bots, each left out at none -- and the players by
// name, with the scoreboard's `@` for an admin and `+` for one signed in:
// `hix, ctf, 3p 1o 2b, @Alice, +Bob, Charlie`.
function gameStatus(bz) {
  const { players, observing, bots } = people(bz);
  const names = players.map((record) => `${record.admin ? '@' : (record.verified ? '+' : '')}${plain(record.callsign)}`);
  names.sort((a, b) => a.replace(/^[@+]/, '').localeCompare(b.replace(/^[@+]/, '')));
  const counts = [[names.length, 'p'], [observing, 'o'], [bots, 'b']].filter(([n]) => n > 0)
    .map(([n, key]) => `${n}${key}`).join(' ');
  const map = typeof bz.bz_getMapName === 'function' ? bz.bz_getMapName() : '';
  const type = GAME_TYPES[typeof bz.bz_getGameType === 'function' ? bz.bz_getGameType() : -1];
  return [map, type, counts || 'nobody in', ...names].filter(Boolean).join(', ');
}

// What the message says. One game is its line. Several are a line for each
// game with people in it, the one the room talks to (`target`, a game id)
// first and then the busiest, or the maps when nobody is in any.
function statusText(bz, target = null) {
  const games = gameList(bz);
  if (games.length <= 1) return gameStatus(bz);
  const shown = games.map((each) => ({ each, ...inGame(bz, each.id, () => people(bz)) }))
    .filter(({ playing, observing }) => playing + observing > 0)
    .sort((a, b) => (b.each.id === target) - (a.each.id === target) || b.playing - a.playing);
  if (shown.length === 0) return `nobody in: ${games.map((each) => each.map).join(', ')}`;
  return shown.map(({ each }) => inGame(bz, each.id, () => gameStatus(bz))).join('\n');
}

// `client` is the bridge (`api`, `must`, `roomId`); `store` keeps the pinned
// message's id, so a restart edits the one already there.
// `target()` is the game the room talks to.
function createMatrixStatus({
  bz, client, store, setTimer = setTimeout, now = Date.now, log = () => {}, target = () => null,
}) {
  const saved = store.load();
  let eventId = saved?.eventId ?? null;
  // The game the pinned message was posted for: when the room's game moves,
  // the status is posted afresh and pinned in the old one's place, since a
  // pin shows the message as first posted rather than as last edited.
  let postedFor = saved?.target ?? null;
  let shown = null;
  let lastEditAt = -Infinity;
  let timer = null;
  const enc = encodeURIComponent;
  const txn = () => `bzo-status-${now()}-${Math.random().toString(36).slice(2, 8)}`;
  const content = (text) => ({ msgtype: 'm.notice', body: text, 'm.mentions': {} });

  // Pinned among whatever else is, once, in place of `old` where it was.
  async function pin(id, old = null) {
    const path = `/rooms/${enc(client.roomId)}/state/${PINNED}`;
    const answered = await client.api('GET', path);
    const pinned = answered.ok && Array.isArray(answered.data.pinned) ? answered.data.pinned : [];
    if (pinned.includes(id)) return;
    const at = old ? pinned.indexOf(old) : -1;
    const next = at >= 0 ? pinned.map((each) => (each === old ? id : each)) : [...pinned, id];
    const put = await client.api('PUT', path, { body: { pinned: next } });
    if (!put.ok) log(`could not pin the status: ${put.status}; make me able to pin in the room`);
  }

  async function post(text, game) {
    const path = `/rooms/${enc(client.roomId)}/send/m.room.message/${txn()}`;
    const old = eventId;
    if (eventId && game !== postedFor) eventId = null;
    if (eventId) {
      const edited = await client.api('PUT', path, {
        body: {
          ...content(`* ${text}`),
          'm.new_content': content(text),
          'm.relates_to': { rel_type: 'm.replace', event_id: eventId },
        },
      });
      if (edited.ok) return;
      // Gone -- redacted, or the room is new: a fresh one.
      eventId = null;
    }
    eventId = (await client.must('PUT', path, { body: content(text) })).event_id;
    postedFor = game;
    store.save({ eventId, target: game });
    await pin(eventId, old);
  }

  async function update() {
    timer = null;
    if (!client.roomId) return;
    const game = target();
    const text = statusText(bz, game);
    if (text === shown) return;
    lastEditAt = now();
    shown = text;
    await post(text, game).catch((error) => {
      shown = null;
      log(`status not posted: ${error.message}`);
    });
  }

  return {
    // The game changed: an edit now, or once the last one is old enough.
    changed() {
      if (timer) return;
      const wait = Math.max(0, STATUS_EDIT_MS - (now() - lastEditAt));
      timer = setTimer(() => update(), wait);
    },
    update,
  };
}

module.exports = { createMatrixStatus, statusText, STATUS_EDIT_MS };
