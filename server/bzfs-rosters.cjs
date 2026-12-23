/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// bzfs-rosters.cjs - who is on each bzfs server the public list shows anyone
// on, for `/list`'s Players (docs/list-server.md, "Players"). The designated
// list server only. A server is asked every `ROSTER_RECHECK_MS`, by its
// `/settings/` where it has the page, else by `qp` on a connection that never
// enters: no join either way. A bzfs says nothing of `-`, so a callsign it
// does not mark verified is `-` where a BZID is held for it, a BZID being
// global; with none held it stays blank, and nothing is looked up.

'use strict';

const fs = require('fs');
const path = require('path');
const { getTeamFromColorIndex } = require('./teams.cjs');

const ROSTER_RECHECK_MS = 15 * 60 * 1000;
// One server at a time, this far apart: fifty busy servers in fifteen minutes.
const ROSTER_GAP_MS = 15 * 1000;

// A `qp` answer (`queryPlayers`, server/remote-world-import.cjs) as a list
// roster: what bzfs says of each player, all on BZFlag clients.
function qpRoster(players) {
  if (!Array.isArray(players)) return null;
  return players.map((player) => ({
    callsign: player.callsign,
    team: getTeamFromColorIndex(player.team) || '',
    kind: player.robot ? 'robot' : 'human',
    client: '',
    platform: player.robot ? '' : 'b',
    version: '',
    motto: player.motto,
    wins: player.wins,
    losses: player.losses,
    teamKills: player.teamKills,
    bzid: '',
    verified: false,
    registered: false,
    admin: false,
    paused: false,
    joinedAt: null,
  }));
}

// Callsign to BZID, from every verified player bzo has seen and every other
// place a pair is known, kept on disk. A callsign is matched without case, as
// the list server matches it.
function createKnownBzids({ statePath, log = () => {} }) {
  const known = new Map();
  let loaded = false;
  let writeTimer = null;
  function load() {
    if (loaded) return;
    loaded = true;
    try {
      const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      for (const [key, value] of Object.entries(saved || {})) {
        if (value && /^\d{1,10}$/.test(value.bzid)) known.set(key, value);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') log(`Could not read ${statePath}: ${error.message}`);
    }
  }
  function save() {
    if (writeTimer) return;
    writeTimer = setTimeout(() => {
      writeTimer = null;
      try {
        fs.mkdirSync(path.dirname(statePath), { recursive: true });
        fs.writeFileSync(statePath, `${JSON.stringify(Object.fromEntries(known))}\n`);
      } catch (error) {
        log(`Could not write ${statePath}: ${error.message}`);
      }
    }, 5000);
    writeTimer.unref?.();
  }
  return {
    note(callsign, bzid) {
      load();
      const name = String(callsign || '').trim();
      if (!name || !/^\d{1,10}$/.test(String(bzid || ''))) return;
      const key = name.toLowerCase();
      const held = known.get(key);
      if (held && held.bzid === String(bzid) && held.callsign === name) return;
      known.set(key, { callsign: name, bzid: String(bzid), at: Date.now() });
      save();
    },
    bzidFor(callsign) {
      load();
      return known.get(String(callsign || '').trim().toLowerCase())?.bzid || '';
    },
    get size() {
      load();
      return known.size;
    },
  };
}

// `servers()` is the public list now; `skip(host, port)` a server whose
// players come some other way (a bzo game, a proxied target) or which is not
// to be contacted. `settingsKnown(host, port)` is false for one known not to
// have `/settings/`.
function createBzfsRosterPoller({
  servers, skip, fetchSettings, queryServerStatus, settingsKnown = () => true,
  knownBzids, now = Date.now, log = () => {},
}) {
  const rosters = new Map();
  let timer = null;
  let running = false;
  const keyOf = (host, port) => `${host}:${port}`;
  const occupied = (server) => (server.info?.teamCounts || []).some((count) => count > 0)
    || (server.info?.players || 0) > 0;

  // `-` where a BZID is held for a callsign the server did not verify; and
  // every verified player's pair noted for the next time.
  function withRegistration(roster) {
    return roster.map((player) => {
      if (player.verified && player.bzid) knownBzids.note(player.callsign, player.bzid);
      if (player.verified || player.registered || player.kind === 'robot') return player;
      return knownBzids.bzidFor(player.callsign) ? { ...player, registered: true } : player;
    });
  }

  async function poll(server) {
    const key = keyOf(server.host, server.port);
    let roster = null;
    let source = '';
    if (settingsKnown(server.host, server.port) !== false) {
      const answer = await fetchSettings(server.host, server.port).catch(() => null);
      if (Array.isArray(answer?.players)) {
        roster = answer.players;
        source = 'settings';
      }
    }
    if (!roster) {
      const status = await queryServerStatus(server.host, server.port).catch((error) => {
        log(`[ROSTER] ${key}: ${error.message}`);
        return null;
      });
      roster = qpRoster(status?.roster);
      source = 'qp';
    }
    rosters.set(key, { roster: roster ? withRegistration(roster) : null, at: now(), source });
  }

  // The busy server asked longest ago, or none yet due.
  function pickDue(at) {
    let best = null;
    let bestAt = Infinity;
    const live = new Set();
    for (const server of servers()) {
      const key = keyOf(server.host, server.port);
      if (!occupied(server) || skip(server.host, server.port)) continue;
      live.add(key);
      const last = rosters.get(key)?.at ?? -Infinity;
      if (at - last < ROSTER_RECHECK_MS) continue;
      if (last < bestAt) {
        bestAt = last;
        best = server;
      }
    }
    // A server nobody is on now has nobody to show.
    for (const key of rosters.keys()) if (!live.has(key)) rosters.delete(key);
    return best;
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      const server = pickDue(now());
      if (server) await poll(server);
    } catch (error) {
      log(`[ROSTER] ${error.message}`);
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(tick, ROSTER_GAP_MS);
      timer.unref?.();
    },
    rosterFor(host, port) {
      return rosters.get(keyOf(host, port))?.roster ?? null;
    },
  };
}

module.exports = {
  ROSTER_RECHECK_MS, qpRoster, createKnownBzids, createBzfsRosterPoller,
};
