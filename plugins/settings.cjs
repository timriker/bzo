// settings.cjs - a server's settings as JSON at `/settings/`, for a list or a
// tool that would otherwise join the game to learn them: the build, the
// protocol, every BZDB variable, what the EVERYONE and VERIFIED groups may
// do, and the plugins where those groups may list them. Nothing in it is
// more than a joining player is told. The bzfs plugin of the same name
// answers the same, so one reader serves both (docs/server-info-plan.md).
//
// Licensed under BSD so plug-ins can re-license as needed, as upstream's is.
/*
Copyright (c) 1993-2026 Tim Riker
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/

'use strict';

// The groups any player may ask about with `/groupperms`. Other groups are
// for their members to know, not for a server to advertise.
const PUBLIC_GROUPS = ['EVERYONE', 'VERIFIED'];

// A team by name, as a list shows it.
function teamName(bz, team) {
  const names = {
    [bz.eRogueTeam]: 'rogue', [bz.eRedTeam]: 'red', [bz.eGreenTeam]: 'green', [bz.eBlueTeam]: 'blue',
    [bz.ePurpleTeam]: 'purple', [bz.eRabbitTeam]: 'rabbit', [bz.eHunterTeam]: 'hunter', [bz.eObservers]: 'observer',
  };
  return names[team] || '';
}

// Who is on, so a list needs no `qp` and no join: what any player sees of
// another, plus the client's version and whether they logged in. Never an
// address. `joined` is seconds since 1970, from this plugin's own join event,
// and absent for a player already on when it loaded.
function players(bz, joinedAt) {
  return bz.bz_getPlayerIndexList().map((id) => {
    const record = bz.bz_getPlayerByIndex(id);
    if (!record) return null;
    const player = {
      callsign: record.callsign,
      team: teamName(bz, record.team),
      motto: bz.bz_getPlayerMotto(id) || '',
      wins: record.wins,
      losses: record.losses,
      teamKills: record.teamKills,
      version: record.clientVersion || '',
      verified: record.verified === true,
      admin: record.admin === true && !bz.bz_hasPerm(id, 'hideAdmin'),
      spawned: record.spawned === true,
      paused: bz.bz_isPlayerPaused(id) === true,
    };
    if (player.verified && record.bzID) player.bzid = String(record.bzID);
    if (joinedAt.has(id)) player.joined = Math.floor(joinedAt.get(id) / 1000);
    // bzo's own: robot, autopilot or person, and what they play on.
    if (typeof record.bot === 'boolean') {
      player.kind = record.bot ? 'robot' : (record.autopilot ? 'autopilot' : 'human');
      player.platform = record.clientType === 's' ? '' : (record.client || '');
    }
    return player;
  }).filter(Boolean);
}

function settings(bz, joinedAt = new Map()) {
  const bzdb = {};
  for (const name of bz.bz_getBZDBVarList()) bzdb[name] = bz.bz_getBZDBString(name);
  const known = new Set(bz.bz_getGroupList().map((group) => group.toUpperCase()));
  const groups = {};
  for (const group of PUBLIC_GROUPS) {
    if (known.has(group)) groups[group] = bz.bz_getGroupPerms(group);
  }
  const body = {
    version: bz.bz_getServerVersion(),
    // As the BZFlag list and a client name it: BZFS0221.
    protocol: `BZFS${bz.bz_getProtocolVersion()}`,
    bzdb,
    groups,
    players: players(bz, joinedAt),
  };
  // Only where a player could list them anyway (`/listplugins`).
  const listed = PUBLIC_GROUPS.some((group) => bz.bz_groupAllowPerm(group, 'listPlugins'));
  if (listed) body.plugins = bz.bz_getLoadedPlugins();
  return body;
}

module.exports = {
  meta: {
    name: 'Settings',
    version: '1.0',
    author: 'Tim Riker',
    description: "the server's settings as JSON at /settings/, so nobody joins to read them",
    license: 'BSD-2-Clause',
  },

  Init(bz) {
    this.bz = bz;
    this.joinedAt = new Map();
    bz.Register(bz.bz_ePlayerJoinEvent);
    bz.Register(bz.bz_ePlayerPartEvent);
    bz.bzhttp_RegisterVDir({
      VDirName: () => 'settings',
      VDirDescription: () => "This server's settings, as JSON",
      RequiredAuthentiction: bz.eNoAuth,
      GeneratePage: (request, response) => {
        if (request.Resource.replace(/^(?:\/plugins)?\/settings\/?/i, '') !== '') return bz.eNoPage;
        response.ReturnCode = bz.e200OK;
        response.DocumentType = bz.eJSON;
        response.ForceNoCache = true;
        response.AddBodyData(`${JSON.stringify(settings(bz, this.joinedAt))}\n`);
        return bz.ePageDone;
      },
    });
  },

  Event(data) {
    const { bz } = this;
    if (data.eventType === bz.bz_ePlayerJoinEvent) this.joinedAt.set(data.playerID, Date.now());
    else if (data.eventType === bz.bz_ePlayerPartEvent) this.joinedAt.delete(data.playerID);
  },

  l10n: {},
};
