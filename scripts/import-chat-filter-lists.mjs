#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Refreshes the chat filter's source lists in server/word-lists/
// (docs/chat-filter-plan.md) from local copies of their upstreams:
//
//   node scripts/import-chat-filter-lists.mjs \
//     --bzflag <bzflag>/misc/multilingualSwearList.txt \
//     --ldnoobw <List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words checkout> \
//     --freq <dir of FrequencyWords content/2018/<lang>/<lang>_50k.txt files>
//
// The server reads them when it loads (server/chat-filter-lists.cjs).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { BAD_DIR, REAL_DIR, COMMON_RANK } = require('../server/chat-filter-lists.cjs');

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => {
  if (arg.startsWith('--')) pairs.push([arg.slice(2), all[i + 1]]);
  return pairs;
}, []));

if (args.bzflag) fs.copyFileSync(args.bzflag, path.join(BAD_DIR, 'bzflag.txt'));
if (args.ldnoobw) {
  for (const file of fs.readdirSync(args.ldnoobw)) {
    const from = path.join(args.ldnoobw, file);
    if (file.includes('.') || /^[A-Z]/.test(file) || !fs.statSync(from).isFile()) continue;
    fs.copyFileSync(from, path.join(BAD_DIR, `${file}.txt`));
  }
}
if (args.freq) {
  // Words only, in rank order, and only as many as the filter reads.
  for (const file of fs.readdirSync(args.freq)) {
    const match = file.match(/^([a-z_]+?)(?:_50k)?\.txt$/);
    if (!match) continue;
    const words = fs.readFileSync(path.join(args.freq, file), 'utf8').split('\n')
      .map((line) => line.split(' ')[0]).filter(Boolean).slice(0, COMMON_RANK);
    fs.writeFileSync(path.join(REAL_DIR, `${match[1]}.txt.gz`), zlib.gzipSync(`${words.join('\n')}\n`, { level: 9 }));
  }
}
console.log('chat filter lists imported; the server reads them when it next loads');
