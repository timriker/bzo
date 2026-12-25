/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Shared offline authoring tools. The game loads the resulting OBJ files.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { OBJBuilder } from './obj-builder.mjs';
import { tankFlagPoints } from './tank-flag-mount.mjs';
import { tileTankUVsByPosition } from '../public/js/tank-uv.mjs';
import { UPSTREAM_TANK, navLightPositions, navLightSpot } from '../public/js/tank-dimensions.mjs';


const palette = {
  skin: [0.34, 0.43, 0.29],
  rubber: [0.10, 0.12, 0.12],
  steel: [0.29, 0.33, 0.34],
  dark: [0.16, 0.20, 0.19],
  glass: [0.13, 0.40, 0.46],
  lamp: [0.94, 0.85, 0.64],
  rear_lamp: [0.54, 0.12, 0.08],
  canvas: [0.37, 0.32, 0.23],
  tread_belt: [0.10, 0.12, 0.12],
  tread_side: [0.16, 0.20, 0.19],
  wheel_side: [0.10, 0.12, 0.12],
  wheel_face: [0.29, 0.33, 0.34],
};
// Flat-faced, chamfered solids: edges catch the light without a subdivision
// surface. Rings run counterclockwise as seen from above; every piece closes.
export function loft(rings) {
  const positions = [];
  const triangle = (a, b, c) => positions.push(...a, ...b, ...c);
  for (let j = 0; j < rings.length - 1; j += 1) {
    const a = rings[j]; const b = rings[j + 1];
    for (let i = 0; i < a.length; i += 1) {
      const k = (i + 1) % a.length;
      triangle(a[i], b[k], b[i]); triangle(a[i], a[k], b[k]);
    }
  }
  const lower = rings[0]; const upper = rings.at(-1);
  for (let i = 1; i < lower.length - 1; i += 1) {
    triangle(lower[0], lower[i + 1], lower[i]);
    triangle(upper[0], upper[i], upper[i + 1]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}
export function ring(width, front, rear, y, bevel = 0.1) {
  const w = width / 2;
  return [[-w + bevel, y, front], [-w, y, front + bevel], [-w, y, rear - bevel],
    [-w + bevel, y, rear], [w - bevel, y, rear], [w, y, rear - bevel],
    [w, y, front + bevel], [w - bevel, y, front]];
}
export function createTankModel(extraPalette = {}) {
  const parts = new Map();
  const builder = new OBJBuilder();

  function add(role, paint, geometry, at = [0, 0, 0], rotate = [0, 0, 0], authoredUV = false) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.clearGroups();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotate)), new THREE.Vector3(1, 1, 1)));
    if (!authoredUV) g.setAttribute('uv', new THREE.BufferAttribute(
      tileTankUVsByPosition(g.attributes.position.array, g.attributes.normal.array), 2,
    ));
    if (!parts.has(role)) parts.set(role, new Map());
    const paints = parts.get(role);
    if (!paints.has(paint)) paints.set(paint, []);
    paints.get(paint).push(g);
  }

  function box(role, paint, at, size, bevel = 0, rotate = [0, 0, 0]) {
    const [w, h, d] = size;
    const b = Math.min(bevel, w * 0.2, h * 0.2, d * 0.2);
    const geo = b ? loft([
      ring(w - b * 2, -d / 2 + b, d / 2 - b, -h / 2, b),
      ring(w, -d / 2, d / 2, -h / 2 + b, b),
      ring(w, -d / 2, d / 2, h / 2 - b, b),
      ring(w - b * 2, -d / 2 + b, d / 2 - b, h / 2, b),
    ]) : new THREE.BoxGeometry(w, h, d);
    add(role, paint, geo, at, rotate);
  }
  function cylinder(role, paint, at, radius, length, segments = 12, rotate = [0, 0, 0], top = radius) {
    add(role, paint, new THREE.CylinderGeometry(top, radius, length, segments), at, rotate);
  }

  // A continuous belt with separate side faces. Wheel objects retain the generic
  // renderer's per-side animation and are independent explosion pieces.
  function belt(side, { radius = 0.53, halfBase = 2.40, halfWidth = 0.24, x = 1.13, thickness = 0.10 } = {}) {
    const points = []; const inner = []; const count = 12;
    for (const end of [-1, 1]) for (let i = 0; i < count; i += 1) {
      const angle = i * Math.PI / (count - 1);
      points.push([radius - end * Math.cos(angle) * radius, end * (halfBase + Math.sin(angle) * radius)]);
      inner.push([radius - end * Math.cos(angle) * (radius - thickness), end * (halfBase + Math.sin(angle) * (radius - thickness))]);
    }
    // Front top -> front bottom -> rear bottom -> rear top. The bottom run
    // travels aft for forward driving. The renderer turns the texture 90 degrees,
    // so v runs along the belt and u across it. Half a tile per world unit
    // matches updateTreads' scroll rate, including on the long straight runs.
    const surfaces = new Map(['tread_belt', 'tread_side'].map((name) => [name, { positions: [], uvs: [] }]));
    const tris = (paint, a, b, c, ua, ub, uc) => {
      const { positions, uvs } = surfaces.get(paint);
      positions.push(...a, ...b, ...c);
      uvs.push(...ua, ...ub, ...uc);
    };
    const x0 = side * x - halfWidth; const x1 = side * x + halfWidth;
    const distances = [0, 0];
    for (let i = 0; i < points.length; i += 1) {
      const j = (i + 1) % points.length;
      for (const [loop, reverse] of [[points, false], [inner, true]]) {
        const a = [x0, ...loop[i]], b = [x1, ...loop[i]], c = [x1, ...loop[j]], d = [x0, ...loop[j]];
        const index = Number(reverse);
        const start = distances[index] * 0.5;
        distances[index] += Math.hypot(loop[j][0] - loop[i][0], loop[j][1] - loop[i][1]);
        const end = distances[index] * 0.5;
        if (reverse) {
          tris('tread_belt', a, c, b, [0, start], [1, end], [1, start]);
          tris('tread_belt', a, d, c, [0, start], [0, end], [1, end]);
        } else {
          tris('tread_belt', a, b, c, [0, start], [1, start], [1, end]);
          tris('tread_belt', a, c, d, [0, start], [1, end], [0, end]);
        }
      }
      for (const x of [x0, x1]) {
        const a = [x, ...points[i]], b = [x, ...inner[i]], c = [x, ...inner[j]], d = [x, ...points[j]];
        const uv = ([, y, z]) => [z / 2, y / 2];
        if (x === x0) {
          tris('tread_side', a, c, b, uv(a), uv(c), uv(b));
          tris('tread_side', a, d, c, uv(a), uv(d), uv(c));
        } else {
          tris('tread_side', a, b, c, uv(a), uv(b), uv(c));
          tris('tread_side', a, c, d, uv(a), uv(c), uv(d));
        }
      }
    }
    // The renderer binds material 0 to the moving belt and 1 to the side plates.
    for (const [paint, { positions, uvs }] of surfaces) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.computeVertexNormals();
      add(side < 0 ? 'ltread' : 'rtread', paint, geo, [0, 0, 0], [0, 0, 0], true);
    }
  }

  function wheelCylinder(role, side, at, radius, length, segments = 16, textureRadius = radius, topRadius = radius) {
    // Unequal end radii form the beveled shoulder of a tire. Cylinders keep
    // equal radii; either way, the rim's u follows the same rolling angle.
    const geo = new THREE.CylinderGeometry(topRadius, radius, length, segments).toNonIndexed();
    geo.rotateZ(Math.PI / 2);
    geo.translate(...at);
    for (const group of geo.groups) {
      const part = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geo.attributes)) {
        part.setAttribute(name, new THREE.BufferAttribute(attribute.array.slice(
          group.start * attribute.itemSize, (group.start + group.count) * attribute.itemSize,
        ), attribute.itemSize));
      }
      const face = group.materialIndex !== 0;
      if (face) {
        // All caps, including the raised hub, share one axle and one UV scale.
        // Left/right caps mirror because the renderer turns them opposite ways.
        const { position, uv } = part.attributes;
        for (let i = 0; i < position.count; i += 1) {
          uv.setXY(i, 0.5 - side * (position.getZ(i) - at[2]) / (2 * textureRadius),
            0.5 + (position.getY(i) - at[1]) / (2 * textureRadius));
        }
      }
      // Keep the cylinder's circumferential UVs on rims; never project camo UVs
      // over a wheel. Slot 0 scrolls the rim; slot 1 rotates both caps.
      add(role, face ? 'wheel_face' : 'wheel_side', part, [0, 0, 0], [0, 0, 0], true);
    }
  }
  function write(id, title, source, output = process.argv[2] || fileURLToPath(new URL('../public/obj', import.meta.url))) {
    let triangleCount = 0;
    for (const [role, paints] of parts) {
      const byPaint = [...paints.values()].map((geometries) => mergeGeometries(geometries));
      const geo = mergeGeometries(byPaint, true);
      triangleCount += geo.attributes.position.count / 3;
      builder.addObject(role, geo, [...paints.keys()]);
    }
    for (const [name, spot] of Object.entries(navLightPositions(builder.bounds))) {
      const [x, z] = navLightSpot(builder.surface, spot, builder.bounds.get('turret'));
      builder.addPointOnSurface(name, x, z);
    }
    if (triangleCount > 8000) throw new Error(`${title} exceeds its 8000 triangle budget: ${triangleCount}`);
    for (const [name, point] of Object.entries(tankFlagPoints(id, builder.surface))) builder.addPoint(name, ...point);
    const header = `# ${title} tank\n# Author: Tim Riker (bzo project)\n# License: GNU Affero General Public License v3.0 (AGPLv3)\n`
      + `# Original geometry: ${source}\n# +Y up, -Z forward; stock gameplay dimensions.\nmtllib ${id}.mtl\n`;
    mkdirSync(output, { recursive: true });
    writeFileSync(path.join(output, `${id}.obj`), header + builder.build());
    writeFileSync(path.join(output, `${id}.mtl`), '# Author: Tim Riker (bzo project)\n# License: AGPLv3\n'
      + Object.entries({ ...palette, ...extraPalette }).map(([name, rgb]) => `\nnewmtl ${name}\nKd ${rgb.join(' ')}\n`).join(''));
    console.log(`${title}: ${triangleCount} triangles, ${parts.size} mesh parts; stock width ${UPSTREAM_TANK.width}, height ${UPSTREAM_TANK.height}. Written to ${output}`);
  }
  return { add, box, cylinder, belt, wheelCylinder, write };
}
