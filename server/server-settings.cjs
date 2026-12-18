/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// server-settings.cjs - reading another server's `/settings/`
// (docs/server-info-plan.md).

'use strict';

const { httpGet } = require('./http-get.cjs');
const { collectNonDefaultVariables } = require('./remote-world-import.cjs');

// A server's `/settings/` (plugins/settings.cjs, and bzfs's plugin of the
// same name), as the world tracker keeps a join's answers: its build, its
// variables that differ from the defaults, and what its EVERYONE group may
// do. Null for a server with no such page, or one not in that shape. Plain
// HTTP on the game port, as bzfs serves it; bzo answers that too.
const SETTINGS_TIMEOUT_MS = 5000;
const SETTINGS_MAX_BYTES = 1024 * 1024;
async function fetchServerSettings(host, port, { userAgent = 'bzo', timeout = SETTINGS_TIMEOUT_MS } = {}) {
  const reply = await httpGet(host, port, '/settings/', { userAgent, timeout, maxBytes: SETTINGS_MAX_BYTES });
  if (!reply || reply.status !== 200) return null;
  const text = reply.body.toString('utf8');
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const names = (list) => (Array.isArray(list) ? list.filter((name) => typeof name === 'string')
    .map((name) => name.slice(0, 40)).slice(0, 200) : null);
  const everyone = names(body?.groups?.EVERYONE);
  if (typeof body?.version !== 'string' || !body.bzdb || typeof body.bzdb !== 'object' || !everyone) return null;
  const allows = (perm) => everyone.some((name) => name.toLowerCase() === perm.toLowerCase());
  const verified = names(body.groups.VERIFIED);
  return {
    serverVersion: body.version.replace(/[^\x20-\x7e]/g, '').trim().slice(0, 80) || null,
    variables: collectNonDefaultVariables(Object.entries(body.bzdb).map(([name, value]) => [name, String(value)])),
    // Declared, not tried: a plugin may still refuse what EVERYONE allows.
    guest: {
      watch: 'yes',
      watchDetail: 'declared by /settings/',
      chat: allows('talk') ? 'yes' : 'no',
      chatDetail: !allows('talk') ? 'chat is off for guests'
        : allows('privateMessage') ? '' : 'private messages are off',
      spawn: allows('spawn') ? 'yes' : 'no',
      spawnDetail: allows('spawn') ? '' : 'spawning is off for guests',
      everyone: { allow: everyone, deny: [] },
      verified: verified ? { allow: verified, deny: [] } : null,
      plugins: names(body.plugins),
    },
  };
}

module.exports = { fetchServerSettings };
