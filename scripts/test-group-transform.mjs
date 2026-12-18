#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// A `group`'s transforms in the order written, as upstream's
// `MeshTransform::Tool::processTransforms` applies them, and its `team` on
// every base it places. reri.sandybees.com:6015 shifts each team's base
// triangle north and then spins it round the map's centre, inside a group
// scaled twice over.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { configureBzwParse, parseBZWMap } = require('../server/bzw-parse.cjs');

const MAP = `
world
  size 1700
end
define corner
  base
    position 0 -85 1
    size 30 30 9
    color 1
  end
  box
    position 0 -110 1
    size 60 2.5 9
  end
enddef
define allmap
  group corner
    shift 0 620 10
    spin -45 0 0 1
    team 1
  end
  group corner
    shift 0 620 10
    spin 75 0 0 1
    team 2
  end
  group corner
    spin 90 0 0 1
    shift 0 620 10
    team 3
  end
enddef
group allmap
  scale 2 2 1
end
`;

configureBzwParse({ log: () => {}, gameConfigDefaults: {} });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-group-transform-'));
const file = path.join(dir, 'groups.bzw');
fs.writeFileSync(file, MAP);
const world = parseBZWMap(file, { quiet: true });

// Where upstream puts a point of `corner`: through each op in turn, then
// `allmap`'s scale.
const place = (x, y, ops) => {
  let p = [x, y];
  for (const [type, a, b] of ops) {
    if (type === 'shift') p = [p[0] + a, p[1] + b];
    else {
      const r = (a * Math.PI) / 180;
      p = [(p[0] * Math.cos(r)) - (p[1] * Math.sin(r)), (p[0] * Math.sin(r)) + (p[1] * Math.cos(r))];
    }
  }
  return [p[0] * 2, p[1] * 2];
};
const near = (got, want, what) => assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.01,
  `${what}: ${got.map((v) => v.toFixed(2))} not ${want.map((v) => v.toFixed(2))}`);

const bases = world.obstacles.filter((o) => o.kind === 'base').sort((a, b) => a.team - b.team);
assert.deepEqual(bases.map((b) => b.team), [1, 2, 3], "each group's team on the base it places");
near(bases[0].pos, place(0, -85, [['shift', 0, 620], ['spin', -45]]), 'shift then spin carries the shift round');
near(bases[1].pos, place(0, -85, [['shift', 0, 620], ['spin', 75]]), 'for every instance');
near(bases[2].pos, place(0, -85, [['spin', 90], ['shift', 0, 620]]), 'spin then shift turns it in place');
// The wall beside each base lands as it does, so the base stays inside.
const walls = world.obstacles.filter((o) => o.type === 'box' && o.kind !== 'base');
near(walls.map((w) => w.pos).find((p) => Math.hypot(p[0] - bases[0].pos[0], p[1] - bases[0].pos[1]) < 60),
  place(0, -110, [['shift', 0, 620], ['spin', -45]]), 'and the walls with it');
assert.ok(Math.abs(bases[0].angle - (-45 * Math.PI) / 180) < 1e-9, 'facing turned by the spin');

// A group tipped off vertical (MeshTransform::Tool::modifyOldStyle): a plain
// box stays upright -- its position takes the whole transform, its height the
// length its z axis comes out at -- while one upstream builds as a mesh (here a
// `matref`) tips with the group. Turned over, a plain pyramid flips.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-tip-'));
  const file = path.join(dir, 'tip.bzw');
  fs.writeFileSync(file, `material
  name crate
  diffuse 1 0 0 1
end
define d
  box
    name plain
    position 10 0 0
    size 2 3 4
  end
  box
    name meshed
    position -10 0 0
    size 2 3 4
    matref crate
  end
  pyramid
    name pyr
    position 0 10 0
    size 2 2 5
  end
enddef
group d
  name g
  spin 90 1 0 0
  shift 0 0 50
end
`);
  const world = parseBZWMap(file, { quiet: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const plain = world.obstacles.find((o) => o.name === 'g:plain');
  assert.equal(plain.type, 'box', 'a plain box stays a box');
  // (10, 0, 0) turned a quarter about x stays at (10, 0, 0), then up 50; its
  // z axis now points along -y, so its height is still 4 and it stays upright.
  assert.ok([10, 0, 50].every((v, i) => Math.abs(plain.pos[i] - v) < 1e-6), `moved by the whole transform: ${plain.pos}`);
  assert.ok([2, 3, 4].every((v, i) => Math.abs(plain.size[i] - v) < 1e-6), `sized by its own axes: ${plain.size}`);
  const meshed = world.obstacles.find((o) => o.name === 'g:meshed');
  assert.equal(meshed.type, 'mesh', 'a material box tips as a mesh');
  assert.ok(Math.abs(meshed.bounds.maxY - meshed.bounds.minY - 4) < 1e-6,
    `its height lies along y now: ${meshed.bounds.minY}..${meshed.bounds.maxY}`);
  const pyr = world.obstacles.find((o) => o.name === 'g:pyr');
  assert.equal(pyr.type, 'pyramid');
  assert.ok(!pyr.inverted, 'a quarter turn leaves z pointing sideways, not down: not flipped');
}

// A box's own tilted `spin` (CustomBox.cxx:314-320): upstream builds it as a
// mesh at its position, size and rotation, then turns it. A quarter turn about
// x lays a 4-tall box on its side: its height now runs along -y.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-selftip-'));
  const file = path.join(dir, 'selftip.bzw');
  fs.writeFileSync(file, 'box\n  name crate\n  position 0 0 0\n  size 2 3 4\n  spin 90 1 0 0\nend\n');
  const world = parseBZWMap(file, { quiet: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const crate = world.obstacles.find((o) => o.name === 'crate');
  assert.equal(crate.type, 'mesh', 'a box its own spin tips is a mesh');
  const b = crate.bounds;
  const want = { minX: -2, maxX: 2, minY: -4, maxY: 0, minZ: -3, maxZ: 3 };
  assert.ok(Object.entries(want).every(([k, v]) => Math.abs(b[k] - v) < 1e-6), `laid on its side: ${JSON.stringify(b)}`);
  assert.ok(!world.messages.some((m) => /spin/.test(m.text || m)), 'and nothing ignored');
}

// `texsize`/`texoffset` on a box (CustomBox.cxx:187-218): bare on every face,
// or on the faces a selector names; a tipped box's mesh tiles by them
// upstream's way, `(corner - offset) * scale`.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-texsize-'));
  const file = path.join(dir, 'texsize.bzw');
  fs.writeFileSync(file, `box
  name plain
  position 0 0 0
  size 4 4 4
  top texsize -1 -1
  sides texoffset 0.5 0
end
box
  name tipped
  position 0 0 0
  size 4 4 4
  texsize 2 3
  spin 90 1 0 0
end
`);
  const world = parseBZWMap(file, { quiet: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const plain = world.obstacles.find((o) => o.name === 'plain');
  assert.deepEqual(plain.texsize, { 'z+': [-1, -1] }, 'top names the roof alone');
  assert.deepEqual(Object.keys(plain.texoffset).sort(), ['x+', 'x-', 'y+', 'y-'], 'sides names the four walls');
  const tipped = world.obstacles.find((o) => o.name === 'tipped');
  const { meshArrays } = await import('../public/js/mesh-arrays.mjs');
  const arrays = meshArrays(tipped);
  const us = []; const vs = [];
  for (let c = 0; c < arrays.cornerTexcoord.length; c += 1) {
    const t = arrays.cornerTexcoord[c];
    us.push(arrays.texcoords[t * 2]); vs.push(arrays.texcoords[(t * 2) + 1]);
  }
  assert.equal(Math.max(...us), 2, `a positive texsize is the tile count across: ${Math.max(...us)}`);
  assert.equal(Math.max(...vs), 3, `and up: ${Math.max(...vs)}`);
}

// `transform` blocks and `xform` (CustomMeshTransform.cxx,
// WorldFileLocation.cxx:99): the named lines, spliced in where the `xform`
// stands -- on a group, a box, or inside another transform -- by name or by
// number; a name not yet defined is named on load.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-xform-'));
  const file = path.join(dir, 'xform.bzw');
  fs.writeFileSync(file, `transform
  name up
  shift 0 0 10
end
transform
  name over
  xform up
  shift 5 0 0
end
define d
  box
    name b
    position 0 0 0
    size 1 1 1
  end
enddef
group d
  name g
  xform over
end
box
  name byNumber
  position 0 0 0
  size 1 1 1
  xform 0
end
box
  name missing
  position 0 0 0
  size 1 1 1
  xform nowhere
end
`);
  const world = parseBZWMap(file, { quiet: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const placed = world.obstacles.find((o) => o.name === 'g:b');
  assert.deepEqual(placed.pos, [5, 0, 10], `a group moved by a transform that names another: ${placed.pos}`);
  const byNumber = world.obstacles.find((o) => o.name === 'byNumber');
  assert.equal(byNumber.type, 'mesh', 'a box with a transform is built as a mesh');
  assert.ok(Math.abs(byNumber.bounds.minZ - 10) < 1e-9, `the first transform, by number: ${byNumber.bounds.minZ}`);
  assert.ok(world.messages.some((m) => /xform.*nowhere/.test(m.text || m)), 'an undefined name is named on load');
}

// `spheremap` on a box or pyramid, inline or through a `matref`, per walls and
// caps -- and a texture added after it starts without one, as a material's does.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bzo-spheremap-'));
  const file = path.join(dir, 'spheremap.bzw');
  fs.writeFileSync(file, `material
  name shiny
  addtexture mesh
  spheremap
end
box
  name inline
  spheremap
end
box
  name roof
  top matref shiny
end
pyramid
  name sides
  sides spheremap
end
box
  name replaced
  spheremap
  addtexture roof
end
`);
  const world = parseBZWMap(file, { quiet: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const flags = (name) => {
    const o = world.obstacles.find((x) => x.name === name);
    return [!!o.wallSphereMap, !!o.capSphereMap];
  };
  assert.deepEqual(flags('inline'), [true, true]);
  assert.deepEqual(flags('roof'), [false, true]);
  assert.deepEqual(flags('sides'), [true, false]);
  assert.deepEqual(flags('replaced'), [false, false]);
}

console.log('group transform tests passed');
