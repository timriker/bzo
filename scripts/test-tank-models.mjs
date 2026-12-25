#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// The part contract, checked against the models that ship. There is no generic
// tank to fall back on, so a model in public/obj that misses a part is a model
// the picker drops and a player cannot choose -- which is worth catching here
// rather than in play.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Matrix3, Matrix4, Vector2, Vector3 } from 'three';
import { TANK_FLAG_POINTS, readTankFlagMount } from '../public/js/tank-mounts.mjs';
import { flagPoseMatrix } from '../public/js/flag-pose.mjs';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { readTankPalette } from '../public/js/tank-materials.mjs';
import {
  TANK_LIGHT_ALIASES,
  missingTankParts,
  readObjObjectNames,
  tankRunningGear,
} from '../public/js/tank-parts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const objDir = path.join(__dirname, '..', 'public', 'obj');

// missile.obj is the guided missile. The server hides it from the picker, so
// it is not held to the contract.
const HIDDEN = new Set(['missile.obj']);

const offered = readdirSync(objDir)
  .filter((name) => name.toLowerCase().endsWith('.obj'))
  .filter((name) => !HIDDEN.has(name.toLowerCase()));

assert.ok(offered.length > 0, 'public/obj should carry at least one tank model');

for (const fileName of offered) {
  const names = readObjObjectNames(readFileSync(path.join(objDir, fileName), 'utf8'));
  assert.deepEqual(
    missingTankParts(names),
    [],
    `${fileName} is offered in the picker but the renderer cannot build it`,
  );
}

// The navigation lights each model places for itself. The renderer falls back
// to upstream's fixed coordinates for a model that names none, and upstream's
// height is inside the turret of half the models here -- so a model that ships
// without its own is a model whose lights are invisible, which is a thing only
// a check like this notices.
//
// `o` blocks, their vertices and faces, and which blocks carry a `p`: enough
// to say where a light sits, that nothing but a light does, and what the model
// draws underneath it.
function readObj(text) {
  const vertices = [];
  const triangles = [];
  const points = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('o ')) current = line.slice(2).trim();
    else if (line.startsWith('v ')) {
      const [x, y, z] = line.slice(2).trim().split(/\s+/).map(Number);
      vertices.push({ object: current, x, y, z });
    } else if (line.startsWith('p ')) {
      const index = Number(line.slice(2));
      points.set(current, vertices[index > 0 ? index - 1 : vertices.length + index]);
    } else if (line.startsWith('f ')) {
      const corners = line.slice(2).trim().split(/\s+/)
        .map((part) => Number(part.split('/')[0]))
        .map((i) => (i > 0 ? i - 1 : vertices.length + i));
      // A fan, so a quad or an n-gon is read the same way the loader reads it.
      for (let i = 1; i < corners.length - 1; i += 1) {
        triangles.push([corners[0], corners[i], corners[i + 1]]);
      }
    }
  }
  return { vertices, triangles, points };
}

// The highest the model reaches in the column straight under (x, z), or null
// where it reaches nothing at all.
function surfaceUnder(vertices, triangles, x, z) {
  let top = null;
  for (const [ai, bi, ci] of triangles) {
    const a = vertices[ai]; const b = vertices[bi]; const c = vertices[ci];
    if (!a || !b || !c) continue;
    const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(det) < 1e-12) continue;
    const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
    const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const y = (u * a.y) + (v * b.y) + (w * c.y);
    if (top === null || y > top) top = y;
  }
  return top;
}

const lightNames = Object.values(TANK_LIGHT_ALIASES).map(([name]) => name);

// How far above the surface a light may sit. Upstream draws all three of the
// stock tank's at one flat height, so its rear light already clears the deck
// under it by 0.05; that is the slack every model gets, rounded up past the
// noise in an OBJ's six decimal places. Under it a light is inside the hull
// and depth-tested away, over it the light visibly floats.
const LIGHT_CLEARANCE_MIN = 0.01;
const LIGHT_CLEARANCE_MAX = 0.06;

for (const fileName of offered) {
  const text = readFileSync(path.join(objDir, fileName), 'utf8');
  const { vertices, triangles, points } = readObj(text);
  const lightSet = new Set(lightNames);

  for (const name of lightNames) {
    assert.ok(
      points.has(name),
      `${fileName} should place its own ${name}, or its lights fall back to coordinates`
      + ' fitted to bzflag-notracks.obj and can end up inside its turret',
    );
  }
  for (const object of points.keys()) {
    assert.ok(lightSet.has(object) || TANK_FLAG_POINTS.includes(object), `${fileName} carries a stray point object ${object}`);
  }

  // Resting on the model, not floating over it and not sunk into it. Measured
  // against the surface in the light's own column rather than the top of the
  // whole tank: a light beside a tall turret belongs on the deck it is over.
  const hull = triangles.filter(([i]) => !lightSet.has(vertices[i]?.object));
  const mount = readTankFlagMount(text);
  const mountSurface = surfaceUnder(vertices, hull, mount.position[0], mount.position[2]);
  assert.ok(mountSurface !== null && Math.abs(mount.position[1] - mountSurface) < 0.07,
    `${fileName}: flag mount must touch the tank`);
  assert.ok(Math.abs(Math.hypot(...mount.direction) - 1) < 1e-9);
  for (const name of lightNames) {
    const light = points.get(name);
    const surface = surfaceUnder(vertices, hull, light.x, light.z);
    assert.ok(
      surface !== null,
      `${fileName}'s ${name} is over empty space at x=${light.x}, z=${light.z}`,
    );
    const clearance = light.y - surface;
    assert.ok(
      clearance >= LIGHT_CLEARANCE_MIN && clearance <= LIGHT_CLEARANCE_MAX,
      `${fileName}'s ${name} sits ${clearance.toFixed(2)} above the surface under it`
      + ` (${surface.toFixed(2)}); it should rest between ${LIGHT_CLEARANCE_MIN}`
      + ` and ${LIGHT_CLEARANCE_MAX} over it`,
    );
  }

  // Port is the tank's left and starboard its right: bzo's tank faces -Z and
  // stands on +Y, which puts its left at -X. Reading them the wrong way round
  // tells every other player the tank is pointing the other way.
  assert.ok(points.get('lightPort').x < 0, `${fileName}'s lightPort should sit to -X`);
  assert.ok(points.get('lightStarboard').x > 0, `${fileName}'s lightStarboard should sit to +X`);
  assert.ok(
    points.get('lightRear').z > points.get('lightPort').z,
    `${fileName}'s lightRear should sit aft of the beam lights, at +Z`,
  );
}

// A `p` object is invisible to the part contract, which is what makes adding
// lights to a model safe: nothing that builds a tank out of meshes can pick
// one up, and no model can be made unbuildable by gaining them.
assert.deepEqual(
  readObjObjectNames([
    'o body', 'f 1 2 3',
    'o lightRear', 'v 0 2.1 1.53', 'p -1',
  ].join('\n')),
  ['body'],
);

// Upstream's five names are enough on their own -- ltread and rtread stand in
// for all three tread parts on their side.
assert.deepEqual(missingTankParts(['body', 'turret', 'barrel', 'ltread', 'rtread']), []);

// So is a wheeled layout with no treads at all, at whatever wheel count.
assert.deepEqual(missingTankParts(['body', 'turret', 'barrel', 'leftWheel1', 'rightWheel1']), []);
assert.deepEqual(missingTankParts([
  'body', 'turret', 'barrel',
  'wheel_left1', 'wheel_left2', 'wheel_left3',
  'wheel_right1', 'wheel_right2', 'wheel_right3',
]), []);

// A model naming nothing is missing everything, in the words the docs use.
assert.deepEqual(missingTankParts([]), ['body', 'turret', 'barrel', 'treads or wheels on both sides']);

// Blender's default object names carry no roles, which is what a model exported
// without renaming its objects looks like.
assert.deepEqual(
  missingTankParts(['Cube', 'Cube.001', 'Cylinder', 'Sphere', 'Plane']),
  ['body', 'turret', 'barrel', 'treads or wheels on both sides'],
);

// Running gear on one side only is not running gear.
assert.deepEqual(missingTankParts(['body', 'turret', 'barrel', 'ltread']), ['treads or wheels on both sides']);
assert.deepEqual(missingTankParts(['body', 'turret', 'barrel', 'leftWheel1']), ['treads or wheels on both sides']);

// A tread trio split into its own parts is tracked on that side, and one part
// short of the trio is not.
const split = tankRunningGear([
  'leftTreadMiddle', 'leftTreadFrontCap', 'leftTreadRearCap',
  'rightTreadMiddle', 'rightTreadFrontCap',
]);
assert.equal(split.leftTread, true);
assert.equal(split.rightTread, false);

// A loose `l` edge mixed into an otherwise normal object taints the whole
// block: OBJLoader.js builds it as a LineSegments node, not a Mesh, so the
// renderer's `child.isMesh` lookup can never find it. `readObjObjectNames`
// has to drop a part like that the same way it drops one with no faces --
// bzship.obj shipped exactly this defect (four stray `l` lines at the tail
// of its barrel block) and the server offered it anyway because it only
// checked for the name.
const taintedBarrel = [
  'o body',
  'f 1 2 3',
  'o turret',
  'f 1 2 3',
  'o barrel',
  'f 1 2 3',
  'l 1 2',
  'o ltread',
  'f 1 2 3',
  'o rtread',
  'f 1 2 3',
].join('\n');
assert.deepEqual(
  missingTankParts(readObjObjectNames(taintedBarrel)),
  ['barrel'],
  'a barrel block with a stray loose edge should not count as a usable barrel',
);

// `g` opens a block the same way `o` does -- OBJLoader.js matches both with one
// pattern -- so a per-material export leaves the `o` blocks empty and builds
// meshes named for the material instead. The names the renderer looks for are
// declared and build nothing, which is the shape PR #127's bzship arrived in.
const materialGroups = [
  'o body',
  'g body_body_skin',
  'f 1 2 3',
  'g body_barrel_dark',
  'f 1 2 3',
  'o turret',
  'g turret_body_skin',
  'f 1 2 3',
  'o barrel',
  'g barrel_barrel_dark',
  'f 1 2 3',
  'o ltread',
  'g ltread_treads',
  'f 1 2 3',
  'o rtread',
  'g rtread_treads',
  'f 1 2 3',
].join('\n');
assert.deepEqual(
  readObjObjectNames(materialGroups),
  [
    'body_body_skin', 'body_barrel_dark', 'turret_body_skin',
    'barrel_barrel_dark', 'ltread_treads', 'rtread_treads',
  ],
  'a group split by material names the meshes the loader actually builds',
);
assert.deepEqual(
  missingTankParts(readObjObjectNames(materialGroups)),
  ['body', 'turret', 'barrel', 'treads or wheels on both sides'],
  'and an `o` block whose faces all went to a `g` inside it builds no part',
);

// The pairing bzflag-notracks.obj uses -- `o name` immediately followed by `g name` --
// is the same name twice, and names the one mesh it builds once.
assert.deepEqual(
  readObjObjectNames(['o barrel', 'g barrel', 'f 1 2 3'].join('\n')),
  ['barrel'],
);

// public/js/client.js keeps a hardcoded TANK_MODELS array as the tank it renders
// before /api/tank-models answers (and if that call ever fails), falling back
// to server.js's live directory scan once it does. Nothing else keeps that
// array in sync with public/obj, so a renamed or removed file here would
// silently break the very first frame until the async fetch corrects it.
const clientSource = readFileSync(path.join(__dirname, '..', 'public', 'js', 'client.js'), 'utf8');
const arrayLiteral = clientSource.match(/let TANK_MODELS = (\[[\s\S]*?\]);/)?.[1];
assert.ok(arrayLiteral, 'public/js/client.js should declare a TANK_MODELS fallback array');
const fallbackModels = new Function(`return ${arrayLiteral}`)();

const offeredLower = new Set(offered.map((name) => name.toLowerCase()));
for (const model of fallbackModels) {
  const fileName = path.basename(model.path);
  assert.ok(
    offeredLower.has(fileName.toLowerCase()),
    `client.js fallback model ${model.id} points at ${model.path}, which public/obj no longer offers`,
  );
  assert.equal(
    model.id,
    fileName.slice(0, -path.extname(fileName).length).toLowerCase(),
    `client.js fallback model id ${model.id} does not match the id server.js derives from ${fileName}`,
  );
}

// An own-texture model must not accidentally opt into selected-skin painting.
assert.equal(readTankPalette(readFileSync(path.join(objDir, 'angry.mtl'), 'utf8')), null);
const palette = readTankPalette('newmtl skin\nKd 0.3 0.4 0.2\nnewmtl steel\nKd 0.2 0.3 0.4 # grey\n');
assert.deepEqual(palette.get('steel'), [0.2, 0.3, 0.4]);
assert.deepEqual(palette.get('skin'), [0.3, 0.4, 0.2]);

// Interpolate the authored UVs on a wheel face's plane, including beyond the
// triangle, to follow a painted point as the wheel turns about its axle.
function wheelFaceUV(p, uv, i, y, z) {
  const a = i, b = i + 1, c = i + 2;
  const det = (p.getZ(b) - p.getZ(c)) * (p.getY(a) - p.getY(c))
    + (p.getY(c) - p.getY(b)) * (p.getZ(a) - p.getZ(c));
  const u = ((p.getZ(b) - p.getZ(c)) * (y - p.getY(c))
    + (p.getY(c) - p.getY(b)) * (z - p.getZ(c))) / det;
  const v = ((p.getZ(c) - p.getZ(a)) * (y - p.getY(c))
    + (p.getY(a) - p.getY(c)) * (z - p.getZ(c))) / det;
  return new Vector2(u * uv.getX(a) + v * uv.getX(b) + (1 - u - v) * uv.getX(c),
    u * uv.getY(a) + v * uv.getY(b) + (1 - u - v) * uv.getY(c));
}
for (const [modelId, wheelCount] of [['abrams', 7], ['t34', 5], ['amx10rc', 3], ['grin', 5]]) {
  // Each authored tank's budget, envelope and materials must survive regeneration.
  // Test the loader's actual groups, which is where a material-only `g` export
  // can silently break an otherwise well-named OBJ.
  const modelPalette = readTankPalette(readFileSync(path.join(objDir, `${modelId}.mtl`), 'utf8'));
  const model = new OBJLoader().parse(readFileSync(path.join(objDir, `${modelId}.obj`), 'utf8'));
  let triangleCount = 0;
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const mesh of model.children.filter((child) => child.isMesh)) {
    const p = mesh.geometry.attributes.position;
    const uv = mesh.geometry.attributes.uv;
    assert.equal(uv.count, p.count, `${mesh.name} needs authored UVs`);
    triangleCount += p.count / 3;
    for (let i = 0; i < p.count; i += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        const value = p.array[i * 3 + axis];
        assert.ok(Number.isFinite(value), 'finite model coordinates');
        bounds.min[axis] = Math.min(bounds.min[axis], value);
        bounds.max[axis] = Math.max(bounds.max[axis], value);
      }
    }
    for (let i = 0; i < p.count; i += 3) {
      const a = [0, 1, 2].map((k) => p.array[(i + 1) * 3 + k] - p.array[i * 3 + k]);
      const b = [0, 1, 2].map((k) => p.array[(i + 2) * 3 + k] - p.array[i * 3 + k]);
      assert.ok(Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0]) > 1e-10, `${mesh.name} has a degenerate triangle`);
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) assert.ok(modelPalette.has(material.name), `${material.name} needs an MTL colour`);
    if (['body', 'turret', 'barrel'].includes(mesh.name)) {
      assert.ok(materials.some((m) => m.name === 'skin'), `${mesh.name} needs skin panels`);
      assert.ok(materials.some((m) => m.name !== 'skin'), `${mesh.name} needs fixed-colour details`);
    }
  }
  assert.equal(model.children.filter((part) => /^leftWheel\d+$/.test(part.name)).length, wheelCount);
  assert.equal(model.children.filter((part) => /^rightWheel\d+$/.test(part.name)).length, wheelCount);
  assert.ok(triangleCount <= 8000, 'keep the detailed tank near Angry rather than the full ship');
  assert.ok(Math.abs(bounds.min[1]) < 1e-6, 'the running gear rests on the ground');
  assert.ok(bounds.min[0] >= -1.400001 && bounds.max[0] <= 1.400001, 'stock width');
  assert.ok(bounds.max[1] <= 2.050001, 'stock height');
  assert.ok(Math.abs(bounds.min[2] + 4.94) < 1e-6, 'stock gun reach');

  // Running gear must retain its own UVs and material slots through OBJ export.
  // Otherwise the belt scrolls sideways, side walls disappear, or a wheel's
  // picture orbits somewhere off its axle when updateTreads rotates the texture.
  if (modelId === 'amx10rc') {
    assert.equal(model.getObjectByName('ltread'), undefined, 'the wheeled model has no hidden track geometry');
    assert.equal(model.getObjectByName('rtread'), undefined, 'the wheeled model has no hidden track geometry');
  }
  for (const name of modelId === 'amx10rc' ? [] : ['ltread', 'rtread']) {
    const mesh = model.getObjectByName(name);
    const { position: p, uv } = mesh.geometry.attributes;
    const groups = mesh.geometry.groups;
    assert.deepEqual(groups.map((g) => g.materialIndex), [0, 1], `${name}: belt then side faces`);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const centerX = (box.min.x + box.max.x) / 2;
    for (const group of groups) for (let i = group.start; i < group.start + group.count; i += 3) {
      if (group.materialIndex === 1) {
        const nx = (p.getY(i + 1) - p.getY(i)) * (p.getZ(i + 2) - p.getZ(i))
          - (p.getZ(i + 1) - p.getZ(i)) * (p.getY(i + 2) - p.getY(i));
        assert.ok(nx * (p.getX(i) - centerX) > 0, `${name}: side walls must face out`);
        continue;
      }
      for (let edge = 0; edge < 3; edge += 1) {
        const a = i + edge, b = i + (edge + 1) % 3;
        const along = Math.hypot(p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a));
        if (Math.abs(p.getX(b) - p.getX(a)) < 1e-6) {
          assert.ok(Math.abs(uv.getX(b) - uv.getX(a)) < 1e-6, `${name}: u runs across the belt`);
          assert.ok(Math.abs(Math.abs(uv.getY(b) - uv.getY(a)) - along * 0.5) < 2e-6,
            `${name}: a track link keeps its size around the belt`);
          if (p.getY(a) < 1e-6 && p.getY(b) < 1e-6) {
            assert.ok((uv.getY(b) - uv.getY(a)) * (p.getZ(b) - p.getZ(a)) > 0,
              `${name}: forward driving moves the bottom run aft`);
          }
        } else if (along < 1e-6) {
          assert.ok(Math.abs(uv.getY(b) - uv.getY(a)) < 1e-6, `${name}: v runs along the belt`);
        }
      }
    }
  }

  for (const mesh of model.children.filter((part) => /^(left|right)Wheel\d+$/.test(part.name))) {
    const { position: p, normal, uv } = mesh.geometry.attributes;
    assert.deepEqual(mesh.geometry.groups.map((g) => g.materialIndex), [0, 1], `${mesh.name}: rim then caps`);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    const y = (box.min.y + box.max.y) / 2, z = (box.min.z + box.max.z) / 2;
    for (const group of mesh.geometry.groups) for (let i = group.start; i < group.start + group.count; i += 3) {
      if (group.materialIndex === 0) {
        // A beveled tire shoulder has an axial component, but a flat cap must
        // still use the rotating face material, never the scrolling strip.
        assert.ok(Math.abs(normal.getX(i)) < 0.99, `${mesh.name}: only rims use the scrolling material`);
        for (let edge = 0; edge < 3; edge += 1) {
          const a = i + edge, b = i + (edge + 1) % 3;
          const angle = Math.atan2(p.getY(b) - y, p.getZ(b) - z) - Math.atan2(p.getY(a) - y, p.getZ(a) - z);
          const error = (uv.getX(b) - uv.getX(a)) * 2 * Math.PI - angle;
          assert.ok(Math.abs(Math.atan2(Math.sin(error), Math.cos(error))) < 1e-5,
            `${mesh.name}: rim UVs turn with the wheel face`);
        }
        continue;
      }
      assert.ok(Math.abs(normal.getX(i)) > 0.999, `${mesh.name}: only caps use the rotating material`);
      assert.ok(wheelFaceUV(p, uv, i, y, z).distanceTo(new Vector2(0.5, 0.5)) < 1e-5,
        `${mesh.name}: every cap and raised hub rotates around the axle`);
      for (const angle of [-0.2, 0.2]) {
        const dy = p.getY(i) - y, dz = p.getZ(i) - z;
        const moved = wheelFaceUV(p, uv, i,
          y + dy * Math.cos(angle) + dz * Math.sin(angle),
          z - dy * Math.sin(angle) + dz * Math.cos(angle));
        // Three's texture transform, with updateTreads' opposite per-side turns.
        moved.applyMatrix3(new Matrix3().setUvTransform(0, 0, 1, 1,
          mesh.name.startsWith('left') ? angle : -angle, 0.5, 0.5));
        assert.ok(moved.distanceTo(new Vector2(uv.getX(i), uv.getY(i))) < 1e-5,
          `${mesh.name}: the same painted point follows the wheel forward and backward`);
      }
    }
  }

}

// BZFourTank used to export its wheels inside the tread objects without UVs,
// so every wheel wore the scrolling belt texture. Its four existing belts
// and 28 existing rollers now have the same material contract as authored tanks.
const fourTank = new OBJLoader().parse(readFileSync(path.join(objDir, 'bzfourtank.obj'), 'utf8'));
const fourPalette = readTankPalette(readFileSync(path.join(objDir, 'bzfourtank.mtl'), 'utf8'));
let fourTriangles = 0;
for (const mesh of fourTank.children.filter((part) => part.isMesh)) {
  const { position, uv } = mesh.geometry.attributes;
  assert.equal(uv.count, position.count, `${mesh.name}: BZFourTank needs authored UVs`);
  fourTriangles += position.count / 3;
  for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
    assert.ok(fourPalette.has(mat.name), `${mesh.name}: ${mat.name} needs an MTL color`);
  }
}
assert.equal(fourTriangles, 13824, 'the texture repair preserves the existing geometry');
for (const part of ['body', 'turret']) {
  const names = fourTank.getObjectByName(part).material.map((mat) => mat.name);
  assert.ok(names.includes('skin') && names.includes('steel'), `${part}: skin armor and fixed details`);
}
for (const side of ['left', 'right']) {
  const wheels = fourTank.children.filter((part) => part.name.startsWith(`${side}Wheel`));
  assert.equal(wheels.length, 14, `${side}: all wheel caps, hubs and rollers stay with their wheels`);
  for (const wheel of wheels) {
    assert.deepEqual(wheel.material.map((mat) => mat.name), ['wheel_side', 'wheel_face']);
    wheel.geometry.computeBoundingBox();
    const { min, max } = wheel.geometry.boundingBox;
    const { position: p, uv } = wheel.geometry.attributes;
    const caps = wheel.geometry.groups[1];
    let checked = 0;
    for (let i = caps.start; i < caps.start + caps.count; i += 3) {
      // Some sprocket edges project to a line in the wheel's face plane.
      const det = (p.getY(i + 1) - p.getY(i)) * (p.getZ(i + 2) - p.getZ(i))
        - (p.getZ(i + 1) - p.getZ(i)) * (p.getY(i + 2) - p.getY(i));
      if (Math.abs(det) < 1e-7) continue;
      const axle = wheelFaceUV(p, uv, i, (min.y + max.y) / 2, (min.z + max.z) / 2);
      assert.ok(axle.distanceTo(new Vector2(0.5, 0.5)) < 1e-4, `${wheel.name}: cap UVs center on the axle`);
      checked += 1;
    }
    assert.ok(checked > 0, `${wheel.name}: visible rotating caps`);
  }
}
for (const name of ['ltread', 'rtread']) {
  const mesh = fourTank.getObjectByName(name);
  assert.deepEqual(mesh.material.map((mat) => mat.name), ['tread_belt', 'tread_side']);
  const { position: p, uv } = mesh.geometry.attributes;
  const belt = mesh.geometry.groups[0];
  for (let i = belt.start; i < belt.start + belt.count; i += 3) {
    for (let edge = 0; edge < 3; edge += 1) {
      const a = i + edge, b = i + (edge + 1) % 3;
      if (Math.abs(p.getX(a) - p.getX(b)) > 1e-5) continue;
      const length = Math.hypot(p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b));
      assert.ok(Math.abs(uv.getX(a) - uv.getX(b)) < 1e-5, `${name}: belt texture runs along the track`);
      assert.ok(Math.abs(Math.abs(uv.getY(a) - uv.getY(b)) - length * 0.5) < 1e-5,
        `${name}: links keep their spacing around both loops`);
    }
  }
}


// Mount metadata rejects missing, malformed and downward axes on both ends.
const flagPoints = 'o flagMount\nv 0 2 0\np -1\no flagDirection\nv 0 3 0\np -1\n';
assert.deepEqual(readTankFlagMount(flagPoints), { position: [0, 2, 0], direction: [0, 1, 0] });
for (const invalid of ['', flagPoints.replace('v 0 3 0', 'v 0 2 0'),
  flagPoints.replace('v 0 3 0', 'v 0 1 0'), flagPoints.replace('v 0 3 0', 'v NaN 3 0'),
  flagPoints.replace('p -1', 'p -99'), flagPoints + 'o flagMount\nv 0 2 0\np -1',
  flagPoints.replace('p -1', 'f 1 2 3')]) assert.throws(() => readTankFlagMount(invalid));

// The carried flag keeps its authored lean as the viewer moves, including
// directly above the pole. Its shared cloth never scales or shears.
const mountPosition = new Vector3(2, 3, 4);
for (const axis of [new Vector3(0, 0, 1), new Vector3(-0.45, -0.18, 1).normalize()]) {
  for (const viewer of [new Vector3(10, 0, 6), new Vector3(-5, 8, 0), mountPosition.clone().add(axis)]) {
    const matrix = flagPoseMatrix(new Matrix4(), mountPosition, axis, viewer);
    assert.ok(Math.abs(matrix.determinant() - 1) < 1e-9);
    assert.ok(new Vector3().setFromMatrixPosition(matrix).distanceTo(mountPosition) < 1e-9);
    assert.ok(new Vector3(0, 0, 1).transformDirection(matrix).distanceTo(axis) < 1e-9);
  }
}

// BZFourTank's armor shell belongs to the turret, and chassis parts must not
// bounce or vanish with the gun in first person.
const bzfour = new OBJLoader().parse(readFileSync(path.join(objDir, 'bzfourtank.obj'), 'utf8'));
for (const [name, minY, maxY] of [['body', 0, 1.4], ['turret', 1.08, 2.5], ['barrel', 1.47, 1.70]]) {
  const geometry = bzfour.getObjectByName(name).geometry;
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.min.y >= minY && geometry.boundingBox.max.y <= maxY,
    `bzfourtank ${name} contains another part's geometry`);
}

console.log(`tank model parts OK (${offered.join(', ')})`);
