'use strict';

// The map archive (docs/map-archive.md): the last few worlds each BZFlag
// server ran, kept in `<maps>/archive/` after the import they came from is
// swept. One copy per world hash and day, the newest `ARCHIVE_KEEP` per
// server, kept for servers that have left the list as well.

const fs = require('node:fs');
const path = require('node:path');

const ARCHIVE_KEEP = 3;

// `20261231-bz.rikers.org_4154.bzw`: the fetch day, UTC, then the import's
// own name less `import-`.
const ARCHIVE_NAME = /^(\d{8})-([A-Za-z0-9._-]+_\d{1,5})\.bzw$/;

function isArchiveName(name) {
  return typeof name === 'string' && ARCHIVE_NAME.test(name);
}

// The server part of an import's name, `bz.rikers.org_4154`, or null for
// anything else (a recording's world among them).
function archiveKey(importFileName) {
  const match = /^import-(.+_\d{1,5})\.bzw$/.exec(importFileName || '');
  if (!match || match[1].startsWith('replay-')) return null;
  return match[1];
}

function archiveDay(now) {
  return new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
}

function readHeader(filePath) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(4096);
    return head.toString('utf8', 0, fs.readSync(fd, head, 0, head.length, 0));
  } catch {
    return '';
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function headerWorldHash(header) {
  return /^# world hash ([pt][0-9a-f]{32})$/m.exec(header)?.[1] || '';
}

// One server's archived copies, newest first.
function listArchived(dir, key) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .map((name) => ARCHIVE_NAME.exec(name))
    .filter((match) => match && match[2] === key)
    .map((match) => ({ name: match[0], day: match[1], filePath: path.join(dir, match[0]) }))
    .sort((left, right) => right.day.localeCompare(left.day));
}

// The newest copy of a server's world, with its hash and whether this
// conversion wrote it (`isCurrent`, the import header check). Null when none.
function newestArchived(dir, key, isCurrent) {
  const newest = listArchived(dir, key)[0];
  if (!newest) return null;
  const header = readHeader(newest.filePath);
  return { ...newest, worldHash: headerWorldHash(header), current: isCurrent(header) };
}

// Copies a freshly written import into the archive when its world is not the
// newest copy's, or that copy is from an older conversion. A second world the
// same day replaces the first. Returns the archive name written, or null.
function archiveImport(dir, importPath, key, { isCurrent, now = Date.now(), keep = ARCHIVE_KEEP } = {}) {
  const worldHash = headerWorldHash(readHeader(importPath));
  if (!worldHash) return null;
  const newest = newestArchived(dir, key, isCurrent);
  if (newest && newest.worldHash === worldHash && newest.current) return null;
  fs.mkdirSync(dir, { recursive: true });
  const name = `${archiveDay(now)}-${key}.bzw`;
  const target = path.join(dir, name);
  fs.copyFileSync(importPath, `${target}.tmp`);
  fs.renameSync(`${target}.tmp`, target);
  for (const old of listArchived(dir, key).slice(keep)) fs.rmSync(old.filePath, { force: true });
  return name;
}

module.exports = {
  ARCHIVE_KEEP,
  archiveImport,
  archiveKey,
  isArchiveName,
  listArchived,
  newestArchived,
};
