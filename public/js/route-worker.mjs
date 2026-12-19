// Routes off the thread that drives (`createAsyncRouter`): the world as it
// was last sent, and each route asked for, answered in turn. The page's
// autopilot starts it as a worker; a bot host starts it from its own thread
// (`server/route-worker.cjs` on the server, `offline-worker.mjs` offline),
// whose routes carry the asking bot's id and come back with it.
//
// In:  world   { world }
//      route   { id, bot?, from, to, options }
//      prepare { canJump } build the world's ordinary graph now
// Out: { id, bot?, nodes } for a route; { type: 'ready', ms } for a prepare

import { createRouter } from './autopilot-world.mjs';

let world = null;
const router = createRouter(() => world);

// The answer to one message, or null for one that has none.
export function answer(data) {
  if (data.type === 'world') {
    world = data.world;
    return null;
  }
  if (data.type === 'route') {
    const nodes = world ? router(data.from, data.to, data.options) : null;
    return data.bot === undefined ? { id: data.id, nodes } : { id: data.id, bot: data.bot, nodes };
  }
  if (data.type === 'prepare') {
    const started = Date.now();
    const at = { x: 0, y: 0, z: 0 };
    if (world) router(at, at, { canJump: data.canJump });
    return { type: 'ready', ms: Date.now() - started };
  }
  return null;
}

/* global WorkerGlobalScope */
// A browser worker answers on its own; a Node thread wires `answer` itself.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = ({ data }) => {
    const reply = answer(data);
    if (reply) self.postMessage(reply);
  };
}
