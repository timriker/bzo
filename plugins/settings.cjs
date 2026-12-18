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

function settings(bz) {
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
    bz.bzhttp_RegisterVDir({
      VDirName: () => 'settings',
      VDirDescription: () => "This server's settings, as JSON",
      RequiredAuthentiction: bz.eNoAuth,
      GeneratePage: (request, response) => {
        if (request.Resource.replace(/^(?:\/plugins)?\/settings\/?/i, '') !== '') return bz.eNoPage;
        response.ReturnCode = bz.e200OK;
        response.DocumentType = bz.eJSON;
        response.ForceNoCache = true;
        response.AddBodyData(`${JSON.stringify(settings(bz))}\n`);
        return bz.ePageDone;
      },
    });
  },

  Event() {},

  l10n: {},
};
