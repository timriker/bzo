#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Original, stylised Abrams silhouette fitted to the stock game envelope.
// No borrowed model geometry. Geometry is authored here, exported once to OBJ;
// the client only loads that file. Optional argument: output directory.
import * as THREE from 'three';
import { createTankModel, loft, ring } from './tank-model-builder.mjs';

const { add, box, cylinder, belt, wheelCylinder, write } = createTankModel();

// Lower hull, sloping glacis, broad fenders and engine deck.
add('body', 'dark', loft([ring(1.75, -2.60, 2.74, 0.27, 0.26), ring(2.14, -2.87, 2.91, 0.68, 0.18)]));
add('body', 'skin', loft([
  ring(2.18, -2.87, 2.94, 0.64, 0.15),
  ring(2.46, -2.88, 2.96, 0.88, 0.14),
  ring(2.35, -2.42, 2.84, 1.17, 0.13),
]));
box('body', 'skin', [0, 1.18, -1.76], [0.85, 0.09, 0.83], 0.035);
box('body', 'dark', [0, 1.169, 2.06], [1.48, 0.06, 1.28], 0.02);
for (let i = 0; i < 12; i += 1) box('body', 'steel', [0, 1.21, 1.52 + i * 0.095], [1.37, 0.045, 0.035]);
for (const side of [-1, 1]) {
  const x = side * 1.27;
  box('body', 'skin', [x, 1.05, 0.02], [0.26, 0.19, 5.74], 0.035);
  for (let i = 0; i < 7; i += 1) {
    const z = -2.43 + i * 0.78;
    box('body', 'skin', [side * 1.355, 0.84, z], [0.09, 0.43, 0.735], 0.015);
    box('body', 'steel', [side * 1.365, 1.073, z], [0.065, 0.055, 0.23], 0.008);
  }
  box('body', 'dark', [side * 1.01, 0.95, -2.69], [0.28, 0.22, 0.25], 0.025);
  box('body', 'lamp', [side * 1.01, 0.97, -2.825], [0.19, 0.12, 0.018], 0.003);
  box('body', 'rear_lamp', [side * 1.05, 0.91, 2.946], [0.18, 0.09, 0.025], 0.004);
  for (const z of [-2.65, 2.73]) {
    add('body', 'steel', new THREE.TorusGeometry(0.075, 0.022, 4, 8), [side * 0.62, 0.69, z]);
  }
}

// Abrams' low angular turret, sloped cheeks and rear bustle.
const turretRing = (y, w, front, rear) => [
  [-0.42, y, front], [-w, y, front + 0.63], [-w, y, rear - 0.18], [-w + 0.18, y, rear],
  [w - 0.18, y, rear], [w, y, rear - 0.18], [w, y, front + 0.63], [0.42, y, front],
];
cylinder('turret', 'dark', [0, 1.205, 0.2], 0.8, 0.09, 24);
add('turret', 'skin', loft([turretRing(1.24, 1.10, -1.55, 1.64),
  turretRing(1.58, 1.11, -1.56, 1.64), turretRing(1.86, 0.87, -1.17, 1.43)]));
box('turret', 'skin', [0, 1.63, 1.60], [1.72, 0.40, 0.48], 0.05);
// Bustle stowage: a sparse open rail reads at distance without hundreds of bolts.
for (const side of [-1, 1]) {
  box('turret', 'canvas', [side * 0.62, 1.77, 1.75], [0.43, 0.23, 0.43], 0.045);
  box('turret', 'dark', [side * 0.62, 1.78, 1.75], [0.055, 0.25, 0.45]);
  for (const y of [1.45, 1.82]) box('turret', 'steel', [side * 0.94, y, 1.69], [0.035, 0.035, 0.69]);
  for (const z of [1.38, 1.99]) box('turret', 'steel', [side * 0.94, 1.635, z], [0.035, 0.39, 0.035]);
  // Smoke-launcher cups, with a dark visible end.
  for (let i = 0; i < 3; i += 1) {
    const at = [side * (0.88 + i * 0.04), 1.47 + i * 0.065, -0.68 + i * 0.19];
    cylinder('turret', 'steel', at, 0.066, 0.22, 8, [0.5, 0, side * -0.8]);
  }
}
for (const y of [1.45, 1.82]) box('turret', 'steel', [0, y, 1.99], [1.90, 0.035, 0.035]);
for (const x of [-0.5, 0, 0.5]) box('turret', 'steel', [x, 1.635, 1.99], [0.035, 0.39, 0.035]);

// Two low hatches and optics stay inside the 2.05 stock height.
for (const [x, z, radius] of [[-0.44, 0.35, 0.28], [0.43, 0.02, 0.23]]) {
  cylinder('turret', 'dark', [x, 1.875, z], radius, 0.045, 16);
  cylinder('turret', 'skin', [x, 1.925, z], radius * 0.91, 0.065, 16, [0, 0, 0], radius * 0.85);
  box('turret', 'steel', [x, 1.973, z + 0.03], [0.16, 0.035, 0.035]);
  for (const dx of [-0.07, 0.07]) box('turret', 'steel', [x + dx, 1.951, z + 0.03], [0.025, 0.05, 0.035]);
}
box('turret', 'dark', [0.36, 1.95, -0.69], [0.34, 0.20, 0.30], 0.025);
box('turret', 'glass', [0.36, 1.975, -0.843], [0.23, 0.08, 0.018], 0.003);
box('body', 'dark', [0, 1.241, -2.02], [0.36, 0.07, 0.12], 0.015);
box('body', 'glass', [0, 1.255, -2.085], [0.26, 0.033, 0.016]);

// Mantlet and sleeved gun: a recessed dark bore, aligned with the stock shot.
box('barrel', 'skin', [0, 1.57, -1.52], [0.49, 0.40, 0.43], 0.05);
const gun = [Math.PI / 2, 0, 0];
cylinder('barrel', 'rubber', [0, 1.57, -1.82], 0.165, 0.22, 16, gun);
cylinder('barrel', 'skin', [0, 1.57, -2.47], 0.112, 1.12, 16, gun);
cylinder('barrel', 'steel', [0, 1.57, -3.12], 0.153, 0.38, 16, gun, 0.128);
cylinder('barrel', 'skin', [0, 1.57, -3.77], 0.103, 1.02, 16, gun);
// The last section is a hollow tube rather than a painted-on black disk.
const bore = new THREE.Shape(); bore.absarc(0, 0, 0.106, 0, Math.PI * 2, false);
const hole = new THREE.Path(); hole.absarc(0, 0, 0.068, 0, Math.PI * 2, true); bore.holes.push(hole);
add('barrel', 'steel', new THREE.ExtrudeGeometry(bore, { depth: 0.66, bevelEnabled: false, curveSegments: 8 }), [0, 1.57, -4.94]);
cylinder('barrel', 'rubber', [0, 1.57, -4.55], 0.067, 0.012, 16, gun);

const WHEEL_RADIUS = 0.37;
for (const side of [-1, 1]) {
  belt(side);
  const prefix = side < 0 ? 'leftWheel' : 'rightWheel';
  for (let i = 0; i < 7; i += 1) {
    const role = `${prefix}${i + 1}`, z = -2.30 + i * 0.76;
    wheelCylinder(role, side, [side * 1.12, 0.49, z], WHEEL_RADIUS, 0.43);
    wheelCylinder(role, side, [side * 1.345, 0.49, z], 0.29, 0.035, 16, WHEEL_RADIUS);
    wheelCylinder(role, side, [side * 1.37, 0.49, z], 0.12, 0.02, 12, WHEEL_RADIUS);
  }
}

write('abrams', 'Abrams-inspired', 'scripts/gen-abrams-obj.mjs');
