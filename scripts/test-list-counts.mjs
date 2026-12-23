#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Who the server lists count (server/list-counts.cjs): people at the controls
// as players, bots and autopilot beside them, and the rabbit and hunters as
// rogues.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { listCounts, bzflagTeamCounts, listRoster, sanitizeRoster } = require('../server/list-counts.cjs');
const { BZFLAG_MP_TEAM_ORDER } = require('../server/teams.cjs');

const tank = (team, extra = {}) => ({ joined: true, team, ...extra });
const players = [
  tank('red'),
  tank('red', { autopilot: true }),
  tank('blue', { bot: true }),
  tank('rabbit'),
  tank('hunter'),
  tank('hunter', { autopilot: true }),
  tank('observer'),
  { joined: false, team: 'green' },
];
const slot = (team) => BZFLAG_MP_TEAM_ORDER.indexOf(team);

// bzo's own list.
{
  const counts = listCounts(players, BZFLAG_MP_TEAM_ORDER);
  assert.equal(counts.players, 3, 'people at the controls: the red, the rabbit and a hunter');
  assert.equal(counts.autopilot, 2, 'the red and the hunter on autopilot');
  assert.equal(counts.bots, 1);
  assert.equal(counts.teamCounts[slot('rogue')], 3, 'the rabbit and both hunters are rogues');
  assert.equal(counts.teamCounts[slot('red')], 2, 'every red tank, autopilot included');
  assert.equal(counts.teamCounts[slot('blue')], 1, 'bots in the team counts');
  assert.equal(counts.teamCounts[slot('observer')], 1);
  assert.equal(counts.teamCounts[slot('green')], 0, 'nobody who has not joined');
}

// The BZFlag list: humans at the controls only, or every tank for the ping.
{
  const counts = bzflagTeamCounts(players, BZFLAG_MP_TEAM_ORDER);
  assert.equal(counts[slot('red')], 1, 'autopilot is not a player on the BZFlag list');
  assert.equal(counts[slot('blue')], 0, 'nor is a bot');
  assert.equal(counts[slot('rogue')], 2, 'the rabbit and the hunter at the controls');
  const ping = bzflagTeamCounts(players, BZFLAG_MP_TEAM_ORDER, { withBots: true });
  assert.equal(ping[slot('red')], 2);
  assert.equal(ping[slot('blue')], 1);
  assert.equal(ping[slot('rogue')], 3);
}

// The roster: every joined player, with what the server alone knows.
{
  const joinedAt = new Date(1700000000000);
  const roster = listRoster([
    { joined: true, name: 'Tim', team: 'red', motto: 'hi', wins: 3, losses: 1, tks: 0,
      verified: true, bzid: '42', connectDate: joinedAt },
    { joined: true, name: 'Ace1', team: 'blue', bot: true },
    { joined: true, name: 'Pilot', team: 'green', autopilot: true, bzid: '7', paused: true, registered: true },
    { joined: false, name: 'Leaving' },
  ], (player) => ({
    client: player.bot ? 's' : 'd', platform: player.bot ? '' : 'd', version: 'bzo-1', admin: player.name === 'Tim',
  }));
  assert.deepEqual(roster.map((each) => each.callsign), ['Tim', 'Ace1', 'Pilot']);
  assert.deepEqual(roster.map((each) => each.kind), ['human', 'robot', 'autopilot']);
  assert.equal(roster[0].bzid, '42');
  assert.equal(roster[0].joinedAt, joinedAt.getTime());
  assert.equal(roster[0].admin, true);
  assert.equal(roster[2].bzid, '', 'a BZID only for a verified player');
  assert.equal(roster[0].verified, true);
  assert.equal(roster[0].registered, true, 'a verified player is registered');
  assert.equal(roster[2].paused, true);
  assert.equal(roster[2].registered, true, 'registered and not logged in');
  assert.equal(roster[2].verified, false);
  assert.equal(roster[1].joinedAt, null);
  assert.equal(roster[0].platform, 'd');
  assert.equal(roster[1].platform, '', 'a server bot runs on nothing');
}

// A reported roster is bounded, and anything else is dropped.
{
  assert.equal(sanitizeRoster(undefined), null, 'an older instance says nothing');
  const [entry] = sanitizeRoster([{
    callsign: 'x'.repeat(100), kind: 'boss', client: 'z', platform: 's', bzid: '<b>', wins: -4, losses: 1.5,
    motto: 'm'.repeat(500), joinedAt: 'soon', admin: 'yes',
  }, { callsign: '' }, null]);
  assert.equal(entry.callsign.length, 32);
  assert.equal(entry.motto.length, 128);
  assert.equal(entry.kind, 'human');
  assert.equal(entry.client, '');
  assert.equal(entry.platform, '');
  assert.equal(entry.bzid, '');
  assert.equal(entry.wins, 0);
  assert.equal(entry.losses, 0);
  assert.equal(entry.joinedAt, null);
  assert.equal(entry.admin, false);
  assert.equal(sanitizeRoster(new Array(300).fill({ callsign: 'a' })).length, 256);
}

// The motto a roster shows while a pilot flies: its name, then the player's.
{
  const { autopilotMotto } = require('../server/bzfs-proxy.cjs');
  assert.equal(autopilotMotto('Ace', 'gone fishing'), 'Ace - gone fishing');
  assert.equal(autopilotMotto('Ace', ''), 'Ace');
  assert.equal(autopilotMotto('Ace', 'x'.repeat(60)).length, 40, 'held to a motto\'s length');
}

console.log('list count tests passed');
