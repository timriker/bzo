/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Which game a piece of work belongs to (docs/multi-map-plan.md). Each
// entry point -- a client's message, a game's tick, a timer of its own --
// runs inside `withGame`, and anything it calls asks `currentGame()`, across
// `await`s too, rather than being handed the game through every call. Work
// that belongs to no game, the HTTP app or the list server, gets the
// default game, which with one game is the only one.

'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

const storage = new AsyncLocalStorage();
let defaultGame = null;

function setDefaultGame(game) {
  defaultGame = game;
}

function currentGame() {
  return storage.getStore() ?? defaultGame;
}

// The game the work in hand was started for, or null outside every
// `withGame` -- for the log, which keeps a game's lines apart.
function activeGame() {
  return storage.getStore() ?? null;
}

// What has to change hands with the game, called with the game as its work
// starts, and with the game before it once that work returns: state a shared
// module keeps as one copy (`TANK`'s dimensions). Not called where work
// resumes after an `await`.
let enterHook = null;
function setGameEnterHook(hook) {
  enterHook = typeof hook === 'function' ? hook : null;
}

// Runs `fn` as work of `game`, and returns what it returns. `label` says what
// the work is, for a stall to name.
function withGame(game, fn, label = '') {
  const target = game ?? defaultGame;
  if (!enterHook) return timed(target, label, () => storage.run(target, fn));
  const before = storage.getStore() ?? defaultGame;
  enterHook(target);
  try {
    return timed(target, label, () => storage.run(target, fn));
  } finally {
    if (before !== target) enterHook(before);
  }
}

// The longest any game's work has held the main thread since it was last
// asked, so the loop watchdog can name the game behind a stall. Only the
// outermost call is timed; work one game does as another's is the first's.
let workDepth = 0;
let slowestWork = null;
function timed(target, label, fn) {
  if (workDepth > 0) return fn();
  workDepth++;
  const started = performance.now();
  try {
    return fn();
  } finally {
    workDepth--;
    const ms = performance.now() - started;
    if (!slowestWork || ms > slowestWork.ms) slowestWork = { game: target, ms, label };
  }
}

function takeSlowestWork() {
  const slowest = slowestWork;
  slowestWork = null;
  return slowest;
}

// Runs `fn` as work of no game -- the process's own, logged as such -- for
// what a game's setup starts on the process's behalf.
function outsideGames(fn) {
  return storage.exit(fn);
}

// `game` is whichever game the work in hand belongs to: code reads
// `game.players` and gets that game's. Anything that names a game itself --
// to run work as it, or to remember which a player is in -- takes the real
// object from `currentGame()`, never this.
const game = new Proxy({}, {
  get: (_, key) => Reflect.get(currentGame(), key),
  set: (_, key, value) => Reflect.set(currentGame(), key, value),
  has: (_, key) => Reflect.has(currentGame(), key),
  deleteProperty: (_, key) => Reflect.deleteProperty(currentGame(), key),
  ownKeys: () => Reflect.ownKeys(currentGame()),
  getOwnPropertyDescriptor: (_, key) => {
    const descriptor = Reflect.getOwnPropertyDescriptor(currentGame(), key);
    return descriptor && { ...descriptor, configurable: true };
  },
});

module.exports = {
  setDefaultGame, currentGame, activeGame, withGame, outsideGames, game, setGameEnterHook, takeSlowestWork,
};
