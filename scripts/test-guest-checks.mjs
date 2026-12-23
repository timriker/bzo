#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// When the world tracker asks a bzfs what an unregistered player may do
// (`server/bzfs-worlds.cjs`): watching, chat and spawning on a visit made only
// with nobody on the server, a busy server asked again twenty minutes on, a
// month's trust in an answer, a week before an unanswered one is tried again,
// and a silence never over an answer. The world variables ride on the same
// join, and an import of a busy server's new world joins for nothing.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createBzfsWorldTracker, GUEST_RECHECK_MS, GUEST_RETRY_MS } = require('../server/bzfs-worlds.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-guest-'));
const server = { host: 'example.org', port: 5154, title: 't', info: {} };
let status = { worldHash: 'p'.padEnd(33, '0'), players: 0, observers: 0, full: false };
let answer = { watch: 'yes', chat: 'yes', spawn: 'no', spawnDetail: 'spawning is off for guests' };
const probes = [];
const realNow = Date.now;
let clock = 1e12;
Date.now = () => clock;

const tracker = createBzfsWorldTracker({
  statePath: path.join(dir, 'state.json'),
  queryServerStatus: async () => status,
  importWorld: async () => { throw new Error('no import expected'); },
  probeGuestAccess: async (host, port, questions) => {
    probes.push(questions);
    return {
      watch: answer.watch,
      chat: answer.chat,
      ...(questions.spawn ? { spawn: answer.spawn ?? 'unknown', spawnDetail: answer.spawnDetail } : {}),
      ...(answer.watch === 'yes' ? { variables: [['_gravity', '-20']] } : {}),
    };
  },
  hasPicture: () => true,
  log: () => {},
  logError: () => {},
});
tracker.observe([server]);
// A world already held, so a visit is only for the guest questions.
tracker.noteImport(server.host, server.port, status.worldHash, null, []);
const check = async (advance) => { clock += advance; await tracker.tick() };

// Empty: both questions, in one visit.
await check(25 * 60 * 60 * 1000);
assert.deepEqual(probes.at(-1), { chat: true, spawn: true });
let guest = tracker.recordFor(server.host, server.port).guest;
assert.equal(guest.watch, 'yes', 'the join itself answers watching');
assert.equal(guest.chat, 'yes');
assert.equal(guest.spawn, 'no');
assert.deepEqual(tracker.storedVariables(server.host, server.port), [['_gravity', '-20']],
  'the variables come back on the same join');

// The next day: nothing is due, so no visit.
await check(25 * 60 * 60 * 1000);
assert.equal(probes.length, 1, 'answers are trusted');

// A month on, with players on: no join at all. The server owes one and is
// dialled again in twenty minutes, and joined once it has emptied.
status = { ...status, players: 3 };
const before = probes.length;
await check(GUEST_RECHECK_MS + 3600000);
assert.equal(probes.length, before, 'no join while anybody is on');
assert.equal(tracker.recordFor(server.host, server.port).joinOwed, true);
await check(21 * 60 * 1000);
assert.equal(probes.length, before, 'still busy, still no join');
status = { ...status, players: 0, observers: 1 };
await check(21 * 60 * 1000);
assert.equal(probes.length, before, 'an observer counts as somebody');
status = { ...status, observers: 0 };
await check(21 * 60 * 1000);
assert.deepEqual(probes.at(-1), { chat: true, spawn: true });
assert.equal(tracker.recordFor(server.host, server.port).joinOwed, false);

// A silence keeps the answer it had, and waits its week.
answer = { watch: 'unknown', chat: 'unknown' };
await check(GUEST_RECHECK_MS + 3600000);
guest = tracker.recordFor(server.host, server.port).guest;
assert.equal(guest.chat, 'yes', 'a silence does not overwrite an answer');
assert.equal(guest.watch, 'yes');
const visits = probes.length;
await check(25 * 60 * 60 * 1000);
assert.equal(probes.length, visits, 'and is not retried the next day');

// An admin's real visit is an answer too.
tracker.noteGuest(server.host, server.port, { spawn: 'yes', spawnDetail: '' });
assert.equal(tracker.recordFor(server.host, server.port).guest.spawn, 'yes');
assert.ok(GUEST_RETRY_MS < GUEST_RECHECK_MS);

// A ban is the latest join's answer: kept through a visit that learned
// nothing about it, cleared by a join that was let in.
tracker.noteGuest(server.host, server.port, { watch: 'unknown', watchDetail: 'rejected, code 9', banned: true });
assert.equal(tracker.recordFor(server.host, server.port).guest.banned, true);
tracker.noteGuest(server.host, server.port, { chat: 'yes' });
assert.equal(tracker.recordFor(server.host, server.port).guest.banned, true, 'kept by a visit that did not join');
tracker.noteGuest(server.host, server.port, { watch: 'yes', banned: false });
assert.equal(tracker.recordFor(server.host, server.port).guest.banned, false);

// A server its operator asked bzo to leave alone (`excludeServers`) is never
// dialled, for its world or its guest questions, however overdue.
{
  const excluded = { host: 'leave.example.org', port: 5155, title: 'x', info: {} };
  const dials = [];
  const quiet = createBzfsWorldTracker({
    statePath: path.join(dir, 'excluded.json'),
    queryServerStatus: async (host) => { dials.push(host); return status; },
    importWorld: async (host) => { dials.push(host); },
    probeGuestAccess: async (host) => { dials.push(host); return {}; },
    hasPicture: () => false,
    isExcluded: (host) => host === excluded.host,
    log: () => {},
    logError: () => {},
  });
  quiet.observe([excluded]);
  clock += 40 * 24 * 60 * 60 * 1000;
  await quiet.tick();
  assert.deepEqual(dials, [], 'an excluded server is never dialled');
}

// A server that excludes bzo is not dialled at all for a month -- no hash check,
// no world -- then asked only whether the ban still stands, with one join.
{
  const banning = { host: 'ban.example.org', port: 5156, title: 'b', info: {} };
  const calls = [];
  let stillBanned = true;
  const wary = createBzfsWorldTracker({
    statePath: path.join(dir, 'banned.json'),
    queryServerStatus: async () => { calls.push('dial'); return status; },
    importWorld: async () => { calls.push('import'); },
    probeGuestAccess: async (host, port, questions) => {
      calls.push(`join${questions.spawn ? '+spawn' : ''}`);
      return { watch: stillBanned ? 'unknown' : 'yes', banned: stillBanned };
    },
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  wary.observe([banning]);
  wary.noteImport(banning.host, banning.port, status.worldHash, null, []);
  wary.noteGuest(banning.host, banning.port, { watch: 'unknown', banned: true });
  clock += 2 * 24 * 60 * 60 * 1000;
  await wary.tick();
  assert.deepEqual(calls, [], 'a fresh ban is not dialled, hash check included');
  clock += GUEST_RECHECK_MS;
  await wary.tick();
  assert.deepEqual(calls, ['join'], 'a month on, one join asks whether the ban stands');
  clock += 2 * 24 * 60 * 60 * 1000;
  await wary.tick();
  assert.deepEqual(calls, ['join'], 'and a ban that stands waits another month');
  stillBanned = false;
  clock += GUEST_RECHECK_MS;
  await wary.tick();
  assert.equal(wary.recordFor(banning.host, banning.port).guest.banned, false, 'a lifted ban is noticed');
  assert.equal(wary.recordFor(banning.host, banning.port).dueNow, true, 'and the server is due again at once');
}

// A busy server's new world comes down without a join, keeping the variables
// already held; the join waits until the server is empty.
{
  const busy = { host: 'busy.example.org', port: 5157, title: 'n', info: {} };
  const imports = [];
  let pictured = false;
  let hash = 'p'.padEnd(33, '1');
  status = { worldHash: hash, players: 2, observers: 0, full: false };
  const joins = [];
  const busyTracker = createBzfsWorldTracker({
    statePath: path.join(dir, 'busy.json'),
    queryServerStatus: async () => ({ ...status, worldHash: hash }),
    importWorld: async (host, port, guest, enter) => {
      imports.push({ guest, enter });
      pictured = true;
      return { safeMapName: 'import-busy.bzw' };
    },
    probeGuestAccess: async () => { joins.push('join'); return { watch: 'yes', chat: 'yes', spawn: 'no', variables: [] }; },
    hasPicture: () => pictured,
    log: () => {},
    logError: () => {},
  });
  busyTracker.observe([busy]);
  await busyTracker.tick();
  assert.deepEqual(imports, [{ guest: null, enter: false }], 'a busy server\'s world, no join');
  assert.equal(busyTracker.recordFor(busy.host, busy.port).joinOwed, true);
  status = { ...status, players: 0 };
  clock += 21 * 60 * 1000;
  await busyTracker.tick();
  assert.deepEqual(joins, ['join'], 'joined once empty');
  assert.deepEqual(busyTracker.storedVariables(busy.host, busy.port), []);
  // A generated world rolled by a restart is no reason to read them again.
  hash = 't'.padEnd(33, '2');
  pictured = false;
  status = { ...status, players: 0 };
  clock += 2 * 60 * 60 * 1000;
  await busyTracker.tick();
  assert.equal(imports.at(-1).enter, false, 'a new generated world joins for nothing');
}

// Robots see nothing: a server with only robots on it is joined.
{
  const bots = { host: 'bots.example.org', port: 5158, title: 'r', info: {} };
  const joins = [];
  const botTracker = createBzfsWorldTracker({
    statePath: path.join(dir, 'bots.json'),
    queryServerStatus: async () => ({ worldHash: 'p'.padEnd(33, '3'), players: 4, observers: 0, humans: 0, full: false }),
    importWorld: async () => { throw new Error('no import expected'); },
    probeGuestAccess: async () => { joins.push('join'); return { watch: 'yes', chat: 'yes', spawn: 'no', variables: [] }; },
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  botTracker.observe([bots]);
  botTracker.noteImport(bots.host, bots.port, 'p'.padEnd(33, '3'), null, null);
  clock += 25 * 60 * 60 * 1000;
  await botTracker.tick();
  assert.deepEqual(joins, ['join'], 'a server with only robots on it is joined');
}

// A world confirmed every fifteen minutes by something else -- a proxy's
// pass -- dates the check but does not put off a join that is due.
{
  const proxied = { host: 'proxied.example.org', port: 5159, title: 'p', info: {} };
  const hash = 'p'.padEnd(33, '4');
  const joins = [];
  const proxiedTracker = createBzfsWorldTracker({
    statePath: path.join(dir, 'proxied.json'),
    queryServerStatus: async () => ({ worldHash: hash, players: 0, observers: 0, humans: 0, full: false }),
    importWorld: async () => { throw new Error('no import expected'); },
    probeGuestAccess: async () => {
      joins.push('join');
      return { watch: 'yes', chat: 'yes', spawn: 'no', serverVersion: '2.4.33', variables: [] };
    },
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  proxiedTracker.observe([proxied]);
  // Joined once, long ago: its build is now a month old.
  proxiedTracker.noteImport(proxied.host, proxied.port, hash, null, [], { watch: 'yes', chat: 'yes', spawn: 'no' }, '2.4.30');
  clock += 31 * 24 * 60 * 60 * 1000;
  for (let i = 0; i < 4; i++) {
    proxiedTracker.noteImport(proxied.host, proxied.port, hash);
    clock += 15 * 60 * 1000;
    await proxiedTracker.tick();
  }
  assert.ok(joins.length >= 1, 'a due join is made however often the world is confirmed');
  assert.equal(proxiedTracker.recordFor(proxied.host, proxied.port).serverVersion, '2.4.33');
}

// A server that misses a ping is not taken as excluding bzo -- a restart
// misses one -- only one that misses three refreshes over ten minutes is; a
// bzo server's own list check reaching it lifts that at once, for its bzo
// listings on that host and not a bzfs beside them.
{
  const gus = { host: 'gus.example.org', port: 5154, title: 'g', info: {} };
  const bzfs = { host: 'gus.example.org', port: 4154, title: 'r', info: {} };
  const said = [];
  const t = createBzfsWorldTracker({
    statePath: path.join(dir, 'silent.json'),
    queryServerStatus: async () => status,
    importWorld: async () => {},
    probeGuestAccess: async () => ({}),
    hasPicture: () => true,
    log: (line) => said.push(line),
    logError: () => {},
  });
  t.observe([gus, bzfs]);
  t.noteImport(gus.host, gus.port, status.worldHash, null, [], null, 'bzo-1.5.2');
  t.noteImport(bzfs.host, bzfs.port, status.worldHash, null, [], null, '2.4.32');
  const refresh = (answered) => t.observe([{ ...gus, pingAnswered: answered }, { ...bzfs, pingAnswered: answered }],
    { trustSilence: true });
  refresh(false);
  assert.equal((t.recordFor(gus.host, gus.port).silent === true), false, 'one missed ping is not an exclusion');
  refresh(true);
  clock += 5 * 60 * 1000;
  refresh(false);
  clock += 5 * 60 * 1000;
  refresh(false);
  assert.equal((t.recordFor(gus.host, gus.port).silent === true), false, 'an answer in between starts the count again');
  clock += 5 * 60 * 1000;
  refresh(false);
  assert.equal((t.recordFor(gus.host, gus.port).silent === true), true, 'three misses over ten minutes is');
  assert.ok(said.some((line) => /has not answered for 10 minutes, so excludes bzo/.test(line)));
  t.bzoAnswersAt('gus.example.org');
  assert.equal((t.recordFor(gus.host, gus.port).silent === true), false, 'a bzo list check reaching it lifts it');
  assert.equal((t.recordFor(bzfs.host, bzfs.port).silent === true), true, 'but not for a bzfs on the same host');
}

// A server that answers `/settings/` is not joined, busy or not: its answer
// is what the join was for. One without the page is joined as before, and is
// not asked for the page again for a month.
{
  const host = { host: 'settings.example.org', port: 5154, title: 's', info: {} };
  const plain = { host: 'plain.example.org', port: 5154, title: 'p', info: {} };
  const joins = [];
  const asked = [];
  const busy = { worldHash: 'p'.padEnd(33, '1'), players: 2, observers: 0, full: false };
  const t = createBzfsWorldTracker({
    statePath: path.join(dir, 'settings.json'),
    queryServerStatus: async (h) => (h === host.host ? busy : { ...busy, players: 0 }),
    importWorld: async () => { throw new Error('no import expected'); },
    probeGuestAccess: async (h) => { joins.push(h); return { watch: 'yes', chat: 'yes' }; },
    fetchSettings: async (h) => {
      asked.push(h);
      // A bzfs with no web plugin at all: the fetch fails outright.
      if (h !== host.host) throw new TypeError('fetch failed');
      return {
        serverVersion: 'bzo-test',
        variables: [['_tankSpeed', '30']],
        guest: {
          watch: 'yes', chat: 'yes', spawn: 'no', spawnDetail: 'spawning is off for guests',
          everyone: { allow: ['talk'], deny: [] }, verified: null, plugins: ['settings'],
        },
      };
    },
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  t.observe([host, plain]);
  t.noteImport(host.host, host.port, busy.worldHash, null, []);
  t.noteImport(plain.host, plain.port, busy.worldHash, null, []);
  clock += 25 * 60 * 60 * 1000;
  await t.tick();
  clock += 31 * 1000;
  await t.tick();
  const record = t.recordFor(host.host, host.port);
  assert.equal(joins.includes(host.host), false, 'a server with /settings/ is not joined');
  assert.equal(record.serverVersion, 'bzo-test');
  assert.deepEqual(t.storedVariables(host.host, host.port), [['_tankSpeed', '30']]);
  assert.equal(record.guest.spawn, 'no');
  assert.deepEqual(record.guest.everyone.allow, ['talk']);
  assert.deepEqual(record.guest.plugins, ['settings']);
  assert.equal(record.joinOwed, false, 'and owes no join, though it is busy');
  assert.ok(joins.includes(plain.host), 'one without the page is joined');
  const plainAsks = asked.filter((h) => h === plain.host).length;
  clock += 8 * 24 * 60 * 60 * 1000;
  await t.tick();
  clock += 31 * 1000;
  await t.tick();
  assert.equal(asked.filter((h) => h === plain.host).length, plainAsks, 'a miss is not asked again within the month');
  // A join is on disk at once, so a restart cannot forget it and join again.
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.ok(saved[`${plain.host}:${plain.port}`]?.checkedAt, 'a join is written without the debounce');
}

// A changed list entry does not join a server whose `/settings/` has just
// answered, and one that answered before and is down for a restart is not
// joined, nor written off as having no page.
{
  const host = { host: 'own.example.org', port: 5179, title: 'before', info: {} };
  const joins = [];
  let settingsUp = true;
  const empty = { worldHash: 'p'.padEnd(33, '2'), players: 0, observers: 0, full: false };
  const t = createBzfsWorldTracker({
    statePath: path.join(dir, 'own.json'),
    queryServerStatus: async () => empty,
    importWorld: async () => { throw new Error('no import expected'); },
    probeGuestAccess: async (h) => { joins.push(h); return { watch: 'yes', chat: 'yes' }; },
    fetchSettings: async () => {
      if (!settingsUp) throw new TypeError('fetch failed');
      return { serverVersion: 'bzo-test', variables: [], guest: { watch: 'yes', chat: 'yes', spawn: 'yes' } };
    },
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  t.observe([host]);
  t.noteImport(host.host, host.port, empty.worldHash, null, []);
  clock += 25 * 60 * 60 * 1000;
  await t.tick();
  assert.ok(t.recordFor(host.host, host.port).settingsAt, 'it answered');
  t.observe([{ ...host, title: 'after' }]);
  clock += 2 * 60 * 60 * 1000;
  await t.tick();
  assert.deepEqual(joins, [], 'a changed list entry does not join a server /settings/ answered for');
  settingsUp = false;
  t.observe([{ ...host, title: 'again' }]);
  clock += 2 * 60 * 60 * 1000;
  await t.tick();
  assert.deepEqual(joins, [], 'nor does its page being down');
  assert.equal(t.recordFor(host.host, host.port).settingsMissAt, undefined, 'and it is asked again next time');
}

// A server that excludes bzo is asked for `/settings/` daily, with no join;
// answering lifts the exclusion.
{
  const host = { host: 'excluder.example.org', port: 5154, title: 'x', info: {} };
  const joins = [];
  let page = false;
  const t = createBzfsWorldTracker({
    statePath: path.join(dir, 'excluder.json'),
    queryServerStatus: async () => ({ worldHash: 'p'.padEnd(33, '3'), players: 0, observers: 0, full: false }),
    importWorld: async () => { throw new Error('no import expected'); },
    probeGuestAccess: async (h) => { joins.push(h); return { banned: true }; },
    fetchSettings: async () => (page
      ? { serverVersion: 'v', variables: [], guest: { watch: 'yes', chat: 'yes', spawn: 'yes', banned: false } }
      : null),
    hasPicture: () => true,
    log: () => {},
    logError: () => {},
  });
  t.observe([host]);
  t.noteImport(host.host, host.port, 'p'.padEnd(33, '3'), null, []);
  t.noteGuest(host.host, host.port, { watch: 'unknown', banned: true });
  clock += 25 * 60 * 60 * 1000;
  await t.tick();
  assert.deepEqual(joins, [], 'no page, and the month is not up: no join');
  assert.equal(t.recordFor(host.host, host.port).guest.banned, true);
  page = true;
  clock += 25 * 60 * 60 * 1000;
  await t.tick();
  assert.deepEqual(joins, [], 'still no join');
  assert.equal(t.recordFor(host.host, host.port).guest.banned, false, 'the page lifted it');
}

Date.now = realNow;
fs.rmSync(dir, { recursive: true, force: true });
console.log('guest check tests passed');
