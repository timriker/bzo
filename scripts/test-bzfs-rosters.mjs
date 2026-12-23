/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Who is on a bzfs server, for /list's Players (server/bzfs-rosters.cjs):
// `/settings/` where it has the page, `qp` where not, only for a server the
// list shows anyone on, and `-` from a BZID already held.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  ROSTER_RECHECK_MS, qpRoster, createKnownBzids, createBzfsRosterPoller,
} = require('../server/bzfs-rosters.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-rosters-'));
const busy = (host, port) => ({ host, port, info: { players: 1, teamCounts: [1, 0, 0, 0, 0, 0] } });
const empty = (host, port) => ({ host, port, info: { players: 0, teamCounts: [0, 0, 0, 0, 0, 0] } });
const qpPlayer = (callsign, extra = {}) => ({
  robot: false, team: 1, wins: 2, losses: 1, teamKills: 0, callsign, motto: '', ...extra,
});

// `qp` says only what any player sees, all on BZFlag clients.
{
  const [player, robot] = qpRoster([qpPlayer('Tim'), qpPlayer('Bot', { robot: true, team: 5 })]);
  assert.equal(player.team, 'red');
  assert.equal(player.platform, 'b');
  assert.equal(robot.kind, 'robot');
  assert.equal(robot.team, 'observer');
  assert.equal(robot.platform, '');
  assert.equal(qpRoster(null), null);
}

// A BZID is held without case and kept on disk.
{
  const statePath = path.join(dir, 'known.json');
  const known = createKnownBzids({ statePath });
  known.note('Tim Riker', '42');
  known.note('nobody', 'not a number');
  assert.equal(known.bzidFor('tim riker'), '42');
  assert.equal(known.bzidFor('nobody'), '');
}

let clock = 1000000;
const calls = [];
const settingsPlayers = [{
  callsign: 'Verified', team: 'red', kind: 'human', platform: 'b', verified: true, bzid: '7', registered: true,
}];
const known = createKnownBzids({ statePath: path.join(dir, 'known2.json') });
known.note('Held', '9');
let servers = [busy('settings.example.org', 5154), busy('plain.example.org', 5154),
  empty('empty.example.org', 5154), busy('ours.example.org', 5154)];
const poller = createBzfsRosterPoller({
  servers: () => servers,
  skip: (host) => host === 'ours.example.org',
  fetchSettings: async (host) => {
    calls.push(`settings ${host}`);
    return host === 'settings.example.org' ? { players: settingsPlayers } : null;
  },
  queryServerStatus: async (host) => {
    calls.push(`qp ${host}`);
    return { roster: [qpPlayer('Held'), qpPlayer('Stranger')] };
  },
  settingsKnown: (host) => host !== 'plain.example.org',
  knownBzids: known,
  now: () => clock,
});
for (let i = 0; i < 4; i += 1) await poller.tick();
assert.deepEqual(calls, ['settings settings.example.org', 'qp plain.example.org'],
  'settings where it answers, qp where it is known not to; none for an empty server or a skipped one');
assert.equal(poller.rosterFor('settings.example.org', 5154)[0].callsign, 'Verified');
assert.equal(known.bzidFor('verified'), '7', 'a verified player is held for next time');
const plain = poller.rosterFor('plain.example.org', 5154);
assert.equal(plain.find((each) => each.callsign === 'Held').registered, true, '- from a held BZID');
assert.equal(plain.find((each) => each.callsign === 'Stranger').registered, false, 'none held: blank');
assert.equal(poller.rosterFor('empty.example.org', 5154), null);

// Asked again only once the recheck is up, and forgotten once nobody is on.
calls.length = 0;
clock += ROSTER_RECHECK_MS - 1;
await poller.tick();
assert.deepEqual(calls, []);
clock += 2;
await poller.tick();
assert.equal(calls.length, 1);
servers = [empty('settings.example.org', 5154), busy('plain.example.org', 5154)];
await poller.tick();
assert.equal(poller.rosterFor('settings.example.org', 5154), null, 'nobody on: nobody shown');

fs.rmSync(dir, { recursive: true, force: true });
console.log('bzfs roster tests passed');
