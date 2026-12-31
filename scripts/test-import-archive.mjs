#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The map archive (server/import-archive.cjs): a copy per changed world, one
// per day, the newest three per server.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { archiveImport, archiveKey, isArchiveName, listArchived, newestArchived } =
  require('../server/import-archive.cjs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-archive-'));
const dir = path.join(tmp, 'archive');
const importPath = path.join(tmp, 'import-a.example_5154.bzw');
const isCurrent = (header) => /^# import format 2$/m.test(header);
const write = (hash, format = 2) => fs.writeFileSync(importPath,
  `# downloaded\n# world hash p${hash.repeat(32)}\n# import format ${format}\n\nworld\nend\n`);
const day = (n) => Date.UTC(2026, 11, n, 12);
const key = archiveKey(path.basename(importPath));

try {
  assert.equal(key, 'a.example_5154');
  assert.equal(archiveKey('import-replay-p00.bzw'), null);
  assert.equal(archiveKey('hix.bzw'), null);
  assert.ok(isArchiveName('20261231-a.example_5154.bzw'));
  assert.ok(!isArchiveName('../20261231-a.example_5154.bzw'));

  write('1');
  assert.equal(archiveImport(dir, importPath, key, { isCurrent, now: day(1) }), '20261201-a.example_5154.bzw');
  // The same world again, another day: nothing new.
  assert.equal(archiveImport(dir, importPath, key, { isCurrent, now: day(2) }), null);
  // A new world the same day as the last copy replaces it.
  write('2');
  assert.equal(archiveImport(dir, importPath, key, { isCurrent, now: day(1) }), '20261201-a.example_5154.bzw');
  assert.equal(listArchived(dir, key).length, 1);
  // A copy an older conversion wrote is replaced by the same world now.
  write('2', 1);
  fs.copyFileSync(importPath, path.join(dir, '20261201-a.example_5154.bzw'));
  write('2');
  assert.equal(archiveImport(dir, importPath, key, { isCurrent, now: day(3) }), '20261203-a.example_5154.bzw');
  // Three kept per server, newest first.
  for (const [hash, n] of [['3', 4], ['4', 5], ['5', 6]]) {
    write(hash);
    archiveImport(dir, importPath, key, { isCurrent, now: day(n) });
  }
  assert.deepEqual(listArchived(dir, key).map((copy) => copy.day), ['20261206', '20261205', '20261204']);
  assert.equal(newestArchived(dir, key, isCurrent).worldHash, `p${'5'.repeat(32)}`);
  // Another server's copies are its own.
  assert.deepEqual(listArchived(dir, 'b.example_5154'), []);
  console.log('import archive: copies, same-day replacement and pruning hold');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
