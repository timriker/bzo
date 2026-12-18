import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const {
  findPublicServer, collectNonDefaultVariables, OBSTACLE_ORDER,
  parseWorldDatabase, buildBZWText, fetchWorldFromServer, sendFrame, createFrameReader,
  IMPORT_CALLSIGN, VIEW_CALLSIGN,
} = require('../server/remote-world-import.cjs');
const { BZDB_DEFAULTS } = require('../public/js/bzdb-defaults.mjs');

const publicServers = [
  { host: 'example.org', port: 5154, title: 'Example' },
  { host: 'alternate.example.org', port: 4200, title: 'Alternate' },
];

assert.equal(findPublicServer(publicServers, 'example.org', 5154), publicServers[0]);
assert.equal(findPublicServer(publicServers, 'EXAMPLE.ORG', 5154), publicServers[0],
  'DNS hostnames are case-insensitive and the public record is returned as the canonical target');
assert.equal(findPublicServer(publicServers, 'example.org', 4200), null,
  'a listed hostname on an unlisted port is refused');
assert.equal(findPublicServer(publicServers, 'private.example.org', 5154), null,
  'an unlisted hostname is refused');
assert.equal(findPublicServer(publicServers, 'example.org', '5154'), null,
  'the parsed numeric port is required');
assert.equal(findPublicServer(null, 'example.org', 5154), null);
assert.equal(findPublicServer([{ host: null, port: 5154 }], 'example.org', 5154), null,
  'malformed public-list entries are ignored');

// A server sends its whole BZDB; only what it actually changed belongs in the
// exported map.
assert.deepEqual(collectNonDefaultVariables(null), [],
  'a server that refused the join contributes no -set lines');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_tankSpeed', BZDB_DEFAULTS._tankSpeed]])), [],
  'a variable still at upstream\'s default is not a setting this server chose');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_tankSpeed', '32']])), [['_tankSpeed', '32']],
  'a changed world variable is recorded even though bzo does not read it yet');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_tankSpeed', '25'], ['_explodeTime', '5.000000'],
    ['_disableBots', 'false'], ['_noClimb', 'True']])), [],
  'the default written another way is the default: 25 is 25.0, false is 0, True is 1');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_disableBots', 'true'], ['_noClimb', 'off'], ['_wingsJumpCount', '2']])),
  [['_disableBots', 'true'], ['_noClimb', 'off'], ['_wingsJumpCount', '2']],
  'an on/off or a number that does differ still counts');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_bzoMade Up', 'x'], ['_ok', 'y']])), [['_ok', 'y']],
  'a name upstream does not define is still recorded; one that cannot survive a .bzw line is not');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['poll', '523361792'], ['_worldSize', '800']])), [],
  'bzfs\'s VotingArbiter pointer and the size the world block already states are not settings');
assert.deepEqual(
  collectNonDefaultVariables(new Map([['_b', '2'], ['_a', '1']])), [['_a', '1'], ['_b', '2']],
  'recorded in name order, so re-importing an unchanged server produces an unchanged file');

// A world holding one `group` instance, so the instance's own fields survive a
// real parse rather than a hand-made tree. `nameField` is what
// `GroupInstance::pack` writes: the name, plus -- when the instance remaps
// materials -- a NUL and the remap table behind it.
function worldBlobWithGroupInstance(nameField) {
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  const str = (b) => Buffer.concat([u32(b.length), b]);
  const body = Buffer.concat([
    u32(0), u32(0), u32(0), u32(0), u32(0), // the five managers, all empty
    str(Buffer.alloc(0)),                   // the world group definition's name
    ...OBSTACLE_ORDER.map(() => u32(0)),    // no obstacles of any kind
    u32(1),                                 // one group instance:
    str(Buffer.from('stg')),                //   the definition it places
    str(nameField),                         //   its name (+ any remap table)
    str(Buffer.alloc(0)), u32(0),           //   an unnamed transform, no ops
    Buffer.from([0]),                       //   no modify bits set
    u32(0),                                 // no other group definitions
    u32(0),                                 // no links
    Buffer.from([0xff, 0x80, 0x00, 0x00]),  // water level -Infinity: no water
    u32(0), u32(0),                         // no weapons, no entry zones
  ]);
  const deflated = zlib.deflateSync(body);
  return Buffer.concat([
    Buffer.from([0, 0, 0x68, 0x65, 0, 1]), // length, "he" header, map version
    u32(body.length), u32(deflated.length), deflated,
  ]);
}

function groupBlockOf(nameField) {
  const tree = parseWorldDatabase(worldBlobWithGroupInstance(nameField));
  const text = buildBZWText({ host: 'example.org', port: 5154 },
    { ...tree, worldSize: 800, variables: new Map() }, new Date(0));
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === 'group stg');
  return lines.slice(start, lines.indexOf('end', start) + 1);
}

// #130: every teleporter a group places is named after the instance, so an
// instance whose name is dropped takes every link naming it down with it.
assert.deepEqual(groupBlockOf(Buffer.from('stg-0')), ['group stg', '  name stg-0', 'end'],
  'the instance name is read and written back, so `link stg-0:out:* ...` still resolves');
assert.deepEqual(groupBlockOf(Buffer.alloc(0)), ['group stg', 'end'],
  'an unnamed instance writes no name line, and is named by its position on the way back in');

// `GroupInstance::pack`'s own trick: the remap table rides in the tail of the
// name string, behind a NUL.
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
assert.deepEqual(
  groupBlockOf(Buffer.concat([Buffer.from('stg-0'), Buffer.from([0]), i32(2),
    i32(3), i32(4), i32(5), i32(6)])),
  ['group stg', '  name stg-0', '  matswap 3 4', '  matswap 5 6', 'end'],
  'the name stops at the NUL and the remap table behind it becomes matswap lines');

// The download asks for many chunks ahead. A stand-in bzfs answers each
// MsgGetWorld as `sendWorld` (bzfs.cxx) does: from the offset it carries, with
// what was left before the chunk, or 0 once it is the last.
// `cache` offers a cache URL, as `-cacheurl` or the `fastmap` plugin does:
// the bytes it serves, and the host it names.
async function downloadFromFakeBzfs(world, cache = null, options = { enterForVariables: false }) {
  const chunkSize = 1024 - (2 * 2) - 4;
  let gets = 0;
  let entered = null;
  const web = cache && http.createServer((req, res) => res.end(cache.serves));
  if (web) await new Promise((resolve) => web.listen(0, '127.0.0.1', resolve));
  const md5 = crypto.createHash('md5').update(world).digest('hex');
  const server = net.createServer((socket) => {
    const { readExact, readFrame } = createFrameReader(socket);
    socket.on('error', () => {});
    (async () => {
      await readExact(10);
      socket.write(Buffer.concat([Buffer.from('BZFS0221'), Buffer.from([0])]));
      for (;;) {
        const { code, payload } = await readFrame();
        if (code === 'qg') sendFrame(socket, 'qg', Buffer.alloc(40));
        else if (code === 'nf') sendFrame(socket, 'nf');
        else if (code === 'ws') sendFrame(socket, 'gs', Buffer.alloc(40));
        else if (code === 'wh') {
          if (web) {
            const url = `http://${cache.host || '127.0.0.1'}:${web.address().port}/fastmap/`;
            sendFrame(socket, 'cu', Buffer.from(`${url}\0`));
          }
          sendFrame(socket, 'wh', Buffer.from(`p${md5}\0`));
        } else if (code === 'gw') {
          gets += 1;
          const ptr = Math.min(payload.readUInt32BE(0), world.length);
          const end = Math.min(world.length, ptr + chunkSize);
          const left = Buffer.alloc(4);
          left.writeUInt32BE(end >= world.length ? 0 : world.length - ptr);
          sendFrame(socket, 'gw', Buffer.concat([left, world.subarray(ptr, end)]));
        } else if (code === 'en') {
          // The callsign field, and the version at the end; then the join is
          // refused (RejectServerFull), which costs the download nothing.
          entered = {
            callsign: payload.toString('latin1', 4, 36).replace(/\0.*$/s, ''),
            version: payload.toString('latin1').match(/-(bzo-[a-z]+)\0/)?.[1],
          };
          sendFrame(socket, 'rj', Buffer.from([0, 5]));
        }
      }
    })().catch(() => {});
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const result = await fetchWorldFromServer('127.0.0.1', server.address().port, 5000, options);
    return { ...result, gets, entered };
  } finally {
    server.close();
    if (web) web.close();
  }
}

for (const size of [500, 1016, 1016 * 3, 200000]) {
  const world = Buffer.alloc(size);
  for (let i = 0; i < size; i++) world[i] = (i * 7 + (i >> 8)) & 0xff;
  const result = await downloadFromFakeBzfs(world);
  assert.ok(result.worldDatabase.equals(world), `a ${size}-byte world arrives whole and in order`);
}

// A cache URL is taken where it serves the world the hash names, on the host
// dialled, and the game protocol fetches it otherwise.
{
  const world = Buffer.from('a world served over http '.repeat(200));
  const fast = await downloadFromFakeBzfs(world, { serves: world });
  assert.ok(fast.worldDatabase.equals(world) && fast.fromCacheUrl && fast.gets === 0,
    'a cache URL serving the right world is downloaded from, with no MsgGetWorld');
  const wrong = await downloadFromFakeBzfs(world, { serves: Buffer.from('not the world') });
  assert.ok(wrong.worldDatabase.equals(world) && !wrong.fromCacheUrl && wrong.gets > 0,
    'a cache URL whose MD5 is not the world hash falls back to the game protocol');
  const elsewhere = await downloadFromFakeBzfs(world, { serves: world, host: 'localhost' });
  assert.ok(elsewhere.worldDatabase.equals(world) && !elsewhere.fromCacheUrl && elsewhere.gets > 0,
    'a cache URL on another host than the one dialled is not asked');
}

// The join after the download says who asked: the list server's own check is
// `bzo-list`, a world a player wanted is `bzo-view`, and the version says the
// same.
{
  const world = Buffer.from('a world somebody asked to see '.repeat(50));
  const asked = await downloadFromFakeBzfs(world, null, { callsign: VIEW_CALLSIGN });
  assert.deepEqual(asked.entered, { callsign: 'bzo-view', version: 'bzo-view' },
    'a world fetched for a player joins as bzo-view');
  assert.ok(asked.worldDatabase.equals(world), 'and a refused join still leaves the world');
  const checked = await downloadFromFakeBzfs(world, null, {});
  assert.deepEqual(checked.entered, { callsign: IMPORT_CALLSIGN, version: 'bzo-list' },
    'with no callsign named it is the list check, bzo-list');
}

console.log('remote world import tests passed');