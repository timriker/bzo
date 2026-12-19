/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The server bots' routes, on a thread of their own, started by the bot
// thread (`server/bot-worker.cjs`): a graph's first route builds every move on
// the map, seconds on a big one, and a bot thread doing that stops every bot
// for as long. The work is `public/js/route-worker.mjs`, as the page's
// autopilot runs it.

'use strict';

const { parentPort } = require('worker_threads');

let answer = null;
const waiting = [];

function handle(message) {
  const reply = answer(message);
  if (reply) parentPort.postMessage(reply);
}

parentPort.on('message', (message) => {
  if (answer) handle(message);
  else waiting.push(message);
});

import('../public/js/route-worker.mjs').then((module) => {
  answer = module.answer;
  for (const message of waiting.splice(0)) handle(message);
}).catch((error) => {
  parentPort.postMessage({ type: 'error', message: `routes did not load: ${error.message}` });
});
