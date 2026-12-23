/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// list-counts.cjs - Who a server list counts, for bzo's own list and for the
// BZFlag list. Per team in `-mp` order (`teamOrder`, rogue to observer), with
// the rabbit and the hunters as rogues, as `getTeamCounts` has them
// (bzfs.cxx:830).
'use strict';

const { PLAYER_TEAM } = require('./teams.cjs');

function teamSlot(team, teamOrder) {
  const counted = team === PLAYER_TEAM.RABBIT || team === PLAYER_TEAM.HUNTER ? PLAYER_TEAM.ROGUE : team;
  return teamOrder.indexOf(counted);
}

// bzo's own list: `players` is people at the controls, observers aside;
// `bots` and `autopilot` are counted beside it; `teamCounts` is every tank,
// as upstream's ping has them.
function listCounts(players, teamOrder) {
  const teamCounts = teamOrder.map(() => 0);
  let people = 0;
  let bots = 0;
  let autopilot = 0;
  for (const player of players) {
    if (!player.joined) continue;
    const slot = teamSlot(player.team, teamOrder);
    if (slot >= 0) teamCounts[slot] += 1;
    if (player.team === PLAYER_TEAM.OBSERVER) continue;
    if (player.bot) bots += 1;
    else if (player.autopilot) autopilot += 1;
    else people += 1;
  }
  return { players: people, bots, autopilot, teamCounts };
}

// The BZFlag list's per-team counts: humans at the controls only -- unlike
// bzfs, which counts a person on autopilot -- or, `withBots`, every tank, as
// the UDP ping and MsgQueryGame count.
function bzflagTeamCounts(players, teamOrder, { withBots = false } = {}) {
  const counts = teamOrder.map(() => 0);
  for (const player of players) {
    if (!player.joined || ((player.bot || player.autopilot) && !withBots)) continue;
    const slot = teamSlot(player.team, teamOrder);
    if (slot >= 0) counts[slot] += 1;
  }
  return counts;
}

// Who is on a game, for its list row (docs/list-server-plan.md, "Rosters on
// `/list`"): one entry per joined player, robots and observers included.
// `describe(player)` gives what this module cannot know: `client` (the
// scoreboard's `T` letter), `platform` (`d`, `m`, `v` or `b`, blank for a
// server's own bot), `version`, `admin`.
function listRoster(players, describe) {
  const roster = [];
  for (const player of players) {
    if (!player.joined) continue;
    const told = describe(player) || {};
    roster.push({
      callsign: String(player.name || ''),
      team: String(player.team || ''),
      kind: player.bot ? 'robot' : (player.autopilot ? 'autopilot' : 'human'),
      client: told.client || '',
      platform: told.platform || '',
      version: told.version || '',
      motto: String(player.motto || ''),
      wins: player.wins || 0,
      losses: player.losses || 0,
      teamKills: player.tks || 0,
      bzid: player.verified === true && player.bzid ? String(player.bzid) : '',
      // Logged in, and so registered; or registered, as the list server
      // says of the callsign, and not logged in (upstream's `-`).
      verified: player.verified === true,
      registered: player.verified === true || player.registered === true,
      admin: told.admin === true,
      paused: player.paused === true,
      joinedAt: player.connectDate instanceof Date ? player.connectDate.getTime() : null,
    });
  }
  return roster;
}

// A roster as a report states it, bounded: it comes from another instance.
// Null where the report has none, which is an instance too old to send one.
const ROSTER_MAX = 256;
const ROSTER_KINDS = new Set(['human', 'robot', 'autopilot']);
const ROSTER_CLIENTS = new Set(['s', 'r', 'b', 'v', 'm', 'd']);
const ROSTER_PLATFORMS = new Set(['b', 'v', 'm', 'd']);
function sanitizeRoster(roster) {
  if (!Array.isArray(roster)) return null;
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const count = (value) => (Number.isInteger(value) && value >= 0 ? Math.min(value, 65535) : 0);
  return roster.slice(0, ROSTER_MAX).filter((entry) => entry && typeof entry.callsign === 'string' && entry.callsign)
    .map((entry) => ({
      callsign: text(entry.callsign, 32),
      team: text(entry.team, 16),
      kind: ROSTER_KINDS.has(entry.kind) ? entry.kind : 'human',
      client: ROSTER_CLIENTS.has(entry.client) ? entry.client : '',
      platform: ROSTER_PLATFORMS.has(entry.platform) ? entry.platform : '',
      version: text(entry.version, 60),
      motto: text(entry.motto, 128),
      wins: count(entry.wins),
      losses: count(entry.losses),
      teamKills: count(entry.teamKills),
      bzid: /^\d{1,10}$/.test(entry.bzid) ? entry.bzid : '',
      verified: entry.verified === true,
      registered: entry.registered === true || entry.verified === true,
      admin: entry.admin === true,
      paused: entry.paused === true,
      joinedAt: Number.isFinite(entry.joinedAt) && entry.joinedAt > 0 ? Math.floor(entry.joinedAt) : null,
    }));
}

module.exports = { listCounts, bzflagTeamCounts, listRoster, sanitizeRoster };
