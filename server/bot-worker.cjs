/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Every server bot's pilot and tank, off the server's own thread: a pilot
// planning a route across a big map takes tens of milliseconds, and the game
// on that thread stops for as long. The server starts this when it has a bot
// and ends it when it has none (`server.js`, "Server bots").
//
// What a bot sees comes in as one snapshot of the game a tick, the part every
// bot shares and the part that is each bot's own; what it does goes back as the
// messages its client would send, in order, split where the server makes a
// client's per-frame checks (`act`) so they land where they always did. The
// world itself -- obstacles, colliders, routes -- is held in
// `public/js/bot-host.mjs`, which offline play runs its bots by too.
//
// In:  world   { obstacles, mapSize, noWalls, wallHeight, waterLevel }
//      config  GAME_CONFIG, whenever it changes
//      add     { id, pilotId }       remove  { id }
//      tick    { dt, shared, bots: [own], followId, report }
//      idle    { dt, shared, bots: [own] } physics only, no control: `/bot pause`
//      halt    { bots: [own] } stop every tank where it is, and say so: sent
//              once a second while nobody is connected, as each bot's
//              heartbeat
//      prepare build the route graph now, after the world and config, so no
//              bot stands still while its first route builds it
// Out: results { bots: [{ id, pre, self, post, mode, targetId, intent?, report? }] }
//      ready   { ms } the route graph is built
//      error   { id, message }
//
// Routes are searched on threads of this one's (`server/route-worker.cjs`),
// so no tick waits on one: the world's ordinary graph on one, every flag's on
// the other (`setRouteThread` in bot-host.mjs). Where either fails, routes
// are searched in the tick again.

const path = require('path');
const { parentPort, Worker } = require('worker_threads');

let host = null;
const waiting = [];
// Each lane's thread, or null once routing is back in the tick.
let routes = null;
// A `prepare` the ordinary thread has yet to answer.
let preparing = false;

function startRoutes() {
  const lanes = { ordinary: null, flag: null };
  routes = lanes;
  for (const lane of Object.keys(lanes)) {
    const worker = new Worker(path.join(__dirname, 'route-worker.cjs'));
    lanes[lane] = worker;
    worker.on('message', (message) => {
      if (routes !== lanes) return;
      if (message.type === 'ready') {
        preparing = false;
        parentPort.postMessage(message);
      } else if (message.type === 'error') {
        routesFailed(message.message);
      } else {
        host.receiveRoute(message);
      }
    });
    worker.on('error', (error) => routesFailed(error.message));
    worker.on('exit', (code) => routesFailed(`stopped (${code})`));
  }
  host.setRouteThread((message, lane) => {
    if (lane === 'all') Object.values(lanes).forEach((worker) => worker.postMessage(message));
    else lanes[lane].postMessage(message);
  });
}

function routesFailed(why) {
  if (!routes) return;
  const lanes = routes;
  routes = null;
  Object.values(lanes).forEach((worker) => worker.terminate());
  host.setRouteThread(null);
  parentPort.postMessage({ type: 'error', id: null, message: `route thread ${why}; routing in the tick` });
  if (preparing) {
    preparing = false;
    parentPort.postMessage({ type: 'ready', ms: host.prepareRoutes() });
  }
}

function handle(message) {
  switch (message.type) {
    case 'world': host.setWorld(message.world); break;
    case 'config': host.setConfig(message.config); break;
    case 'add': {
      const error = host.addBot(message);
      if (error) parentPort.postMessage({ type: 'error', id: message.id, message: error });
      break;
    }
    case 'remove': host.removeBot(message.id); break;
    case 'tick': parentPort.postMessage({ type: 'results', bots: host.tick(message) }); break;
    case 'idle': parentPort.postMessage({ type: 'results', bots: host.idle(message) }); break;
    case 'halt': parentPort.postMessage({ type: 'results', bots: host.halt(message) }); break;
    case 'prepare': {
      const ms = host.prepareRoutes();
      if (ms === null) preparing = true;
      else parentPort.postMessage({ type: 'ready', ms });
      break;
    }
    default: break;
  }
}

parentPort.on('message', (message) => {
  if (host) handle(message);
  else waiting.push(message);
});

import('../public/js/bot-host.mjs').then((module) => {
  host = module;
  host.onError((id, message) => parentPort.postMessage({ type: 'error', id, message }));
  try {
    startRoutes();
  } catch (error) {
    parentPort.postMessage({ type: 'error', id: null, message: `route thread did not start: ${error.message}; routing in the tick` });
  }
  for (const message of waiting.splice(0)) handle(message);
}).catch((error) => {
  parentPort.postMessage({ type: 'error', id: null, message: `pilots did not load: ${error.message}` });
});
