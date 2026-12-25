#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Original T-34/85-inspired geometry, fitted to the stock game envelope.
// Shape reference: https://tankmuseum.org/tank-nuts/tank-collection/t-34-85
// Optional argument: draft output directory. No geometry is generated in-game.
import * as THREE from 'three';
import { createTankModel, loft, ring } from './tank-model-builder.mjs';

const { add, box, cylinder, belt, wheelCylinder, write } = createTankModel();
const alongGun = [Math.PI / 2, 0, 0];

// Narrow belly and strongly sloped front, rear and side armour. Thin fenders
// leave the five large road wheels exposed, unlike the Abrams' side skirts.
add('body', 'dark', loft([
  ring(1.65, -2.35, 2.40, 0.29, 0.12),
  ring(2.18, -2.78, 2.76, 0.64, 0.08),
]));
add('body', 'skin', loft([
  ring(2.32, -2.79, 2.77, 0.61, 0.07),
  ring(1.78, -1.98, 2.35, 1.16, 0.05),
]));
for (const side of [-1, 1]) {
  box('body', 'skin', [side * 1.18, 1.23, 0.02], [0.44, 0.065, 5.54], 0.018);
  for (const z of [-2.34, -0.95, 0.5, 2.19]) {
    box('body', 'steel', [side * 1.18, 1.271, z], [0.42, 0.025, 0.05]);
  }
  for (const z of [-2.57, 2.61]) {
    add('body', 'steel', new THREE.TorusGeometry(0.075, 0.025, 4, 10), [side * 0.70, 0.65, z]);
  }
}

// Driver's hatch lies on the glacis, with two protected vision blocks.
box('body', 'dark', [-0.42, 0.975, -2.25], [0.65, 0.055, 0.54], 0.02, [-0.59, 0, 0]);
box('body', 'skin', [-0.42, 1.004, -2.265], [0.59, 0.045, 0.48], 0.025, [-0.59, 0, 0]);
for (const x of [-0.58, -0.26]) {
  box('body', 'dark', [x, 1.151, -2.08], [0.20, 0.075, 0.12], 0.01);
  box('body', 'glass', [x, 1.159, -2.145], [0.14, 0.034, 0.015]);
}
// A small hull gun and a single protected headlamp.
add('body', 'steel', new THREE.SphereGeometry(0.145, 12, 8), [0.55, 0.94, -2.38]);
cylinder('body', 'dark', [0.55, 0.94, -2.61], 0.035, 0.28, 8, alongGun);
cylinder('body', 'dark', [-0.99, 1.25, -1.96], 0.105, 0.16, 12, alongGun);
cylinder('body', 'lamp', [-0.99, 1.25, -2.047], 0.079, 0.016, 12, alongGun);
box('body', 'steel', [-0.99, 1.37, -1.96], [0.25, 0.025, 0.22]);
for (const x of [-1.10, -0.88]) box('body', 'steel', [x, 1.275, -1.96], [0.025, 0.19, 0.22]);

// Engine access cover, radiator slats and two short rear exhausts.
box('body', 'dark', [0, 1.173, 1.62], [1.42, 0.035, 1.25], 0.035);
box('body', 'skin', [0, 1.20, 1.18], [1.18, 0.045, 0.39], 0.025);
for (let i = 0; i < 11; i += 1) box('body', 'steel', [0, 1.204, 1.50 + i * 0.063], [1.27, 0.035, 0.027]);
for (const side of [-1, 1]) {
  cylinder('body', 'dark', [side * 0.64, 0.94, 2.62], 0.13, 0.27, 12, [0.95, 0, 0]);
  cylinder('body', 'steel', [side * 0.64, 0.84, 2.73], 0.105, 0.22, 12, [0.95, 0, 0]);
  box('body', 'rear_lamp', [side * 0.84, 1.08, 2.47], [0.10, 0.07, 0.055]);
}
// Rear stowage log sits between the tracks, with two steel retaining straps.
cylinder('body', 'canvas', [0, 0.60, 2.82], 0.10, 1.52, 12, [0, 0, Math.PI / 2]);
for (const x of [-0.50, 0.50]) {
  add('body', 'dark', new THREE.TorusGeometry(0.106, 0.018, 4, 12), [x, 0.60, 2.82], [0, Math.PI / 2, 0]);
}

// Three external fuel drums along the rear shoulders. Their bands and end
// fittings remain steel while the shells take the selected skin.
for (const [side, z] of [[-1, 1.91], [1, 1.05], [1, 1.94]]) {
  cylinder('body', 'skin', [side * 1.08, 1.47, z], 0.18, 0.72, 16, alongGun);
  for (const dz of [-0.24, 0.24]) {
    add('body', 'dark', new THREE.TorusGeometry(0.183, 0.018, 4, 16), [side * 1.08, 1.47, z + dz]);
    box('body', 'steel', [side * 1.08, 1.31, z + dz], [0.40, 0.065, 0.07]);
  }
  cylinder('body', 'steel', [side * 1.08, 1.63, z + 0.15], 0.045, 0.05, 8);
}
box('body', 'canvas', [-1.07, 1.37, 0.72], [0.38, 0.19, 0.66], 0.04);
for (const z of [0.48, 0.95]) box('body', 'dark', [-1.07, 1.385, z], [0.40, 0.21, 0.045]);

// Broad cast turret: successive oval sections make a rounded shoulder without
// a dense sphere mesh. The bulging rear and narrow roof distinguish the 85.
function turretRing(y, width, front, rear) {
  return Array.from({ length: 24 }, (_, i) => {
    const angle = -Math.PI / 2 - i * 2 * Math.PI / 24;
    const z = Math.sin(angle);
    return [Math.cos(angle) * width, y, -0.12 + z * (z < 0 ? front : rear)];
  });
}
cylinder('turret', 'dark', [0, 1.185, -0.12], 0.77, 0.07, 24);
add('turret', 'skin', loft([
  turretRing(1.21, 0.76, 0.94, 1.02),
  turretRing(1.35, 0.96, 1.10, 1.28),
  turretRing(1.61, 1.01, 1.12, 1.31),
  turretRing(1.79, 0.88, 0.98, 1.19),
  turretRing(1.87, 0.71, 0.80, 1.00),
]));
// Cupola, loader's hatch and the pair of mushroom ventilators.
cylinder('turret', 'dark', [-0.39, 1.90, 0.27], 0.27, 0.075, 20);
cylinder('turret', 'skin', [-0.39, 1.967, 0.27], 0.25, 0.085, 20, [0, 0, 0], 0.23);
cylinder('turret', 'skin', [-0.39, 2.023, 0.27], 0.235, 0.045, 20);
for (let i = 0; i < 6; i += 1) {
  const a = i * Math.PI / 3;
  box('turret', 'glass', [-0.39 + Math.cos(a) * 0.249, 1.971, 0.27 + Math.sin(a) * 0.249],
    [0.07, 0.025, 0.015], 0, [0, Math.PI / 2 - a, 0]);
}
cylinder('turret', 'dark', [0.36, 1.888, 0.05], 0.24, 0.035, 20);
cylinder('turret', 'skin', [0.36, 1.917, 0.05], 0.225, 0.04, 20);
box('turret', 'steel', [0.36, 1.952, 0.05], [0.14, 0.025, 0.03]);
for (const x of [-0.25, 0.25]) {
  cylinder('turret', 'dark', [x, 1.897, 0.71], 0.13, 0.06, 12);
  cylinder('turret', 'skin', [x, 1.943, 0.71], 0.16, 0.05, 12, [0, 0, 0], 0.12);
}
box('turret', 'dark', [0.15, 1.905, -0.62], [0.20, 0.085, 0.13], 0.015);
box('turret', 'glass', [0.15, 1.915, -0.693], [0.14, 0.04, 0.015]);
// Grab rails along both cheeks and the rear bustle.
for (const side of [-1, 1]) {
  cylinder('turret', 'steel', [side * 0.96, 1.63, 0.05], 0.021, 1.02, 8, alongGun);
  for (const z of [-0.46, 0.56]) {
    cylinder('turret', 'steel', [side * 0.94, 1.60, z], 0.022, 0.13, 8, [0, 0, side * 0.7]);
  }
}
cylinder('turret', 'steel', [0, 1.64, 1.22], 0.021, 0.80, 8, [0, 0, Math.PI / 2]);
for (const x of [-0.40, 0.40]) cylinder('turret', 'steel', [x, 1.60, 1.19], 0.022, 0.12, 8, [-0.5, 0, 0]);

// Rounded mantlet and a plain tapered tube, with no modern bore evacuator.
const mantlet = new THREE.CylinderGeometry(0.28, 0.28, 0.29, 20);
mantlet.scale(1.25, 1, 1);
add('barrel', 'skin', mantlet, [0, 1.57, -1.25], alongGun);
cylinder('barrel', 'dark', [0, 1.57, -1.409], 0.15, 0.035, 16, alongGun);
cylinder('barrel', 'steel', [0, 1.57, -1.66], 0.135, 0.47, 16, alongGun, 0.12);
cylinder('barrel', 'skin', [0, 1.57, -2.31], 0.112, 0.84, 16, alongGun, 0.125);
cylinder('barrel', 'skin', [0, 1.57, -3.46], 0.085, 1.46, 16, alongGun, 0.112);
const muzzle = new THREE.Shape(); muzzle.absarc(0, 0, 0.085, 0, Math.PI * 2, false);
const hole = new THREE.Path(); hole.absarc(0, 0, 0.052, 0, Math.PI * 2, true); muzzle.holes.push(hole);
add('barrel', 'steel', new THREE.ExtrudeGeometry(muzzle, { depth: 0.75, bevelEnabled: false, curveSegments: 8 }), [0, 1.57, -4.94]);
cylinder('barrel', 'dark', [0, 1.57, -4.58], 0.051, 0.015, 16, alongGun);

const WHEEL_RADIUS = 0.50;
for (const side of [-1, 1]) {
  belt(side, { radius: 0.60, halfBase: 2.31 });
  for (let i = 0; i < 5; i += 1) {
    const role = `${side < 0 ? 'left' : 'right'}Wheel${i + 1}`;
    const z = -2.12 + i * 1.06;
    wheelCylinder(role, side, [side * 1.12, 0.60, z], WHEEL_RADIUS, 0.42, 24);
    wheelCylinder(role, side, [side * 1.342, 0.60, z], 0.41, 0.034, 24, WHEEL_RADIUS);
    wheelCylinder(role, side, [side * 1.368, 0.60, z], 0.135, 0.02, 12, WHEEL_RADIUS);
  }
}

write('t34', 'T-34/85-inspired', 'scripts/gen-t34-obj.mjs');
