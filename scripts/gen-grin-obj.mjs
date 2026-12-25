#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Original character tank: a friendly face, tied bandana and rounded armour.
// Optional argument: draft output directory. The game loads the exported OBJ.
import * as THREE from 'three';
import { createTankModel, loft, ring } from './tank-model-builder.mjs';

const { add, box, cylinder, belt, wheelCylinder, write } = createTankModel({
  ivory: [0.98, 0.96, 0.86],
  ink: [0.055, 0.065, 0.075],
  iris: [0.12, 0.66, 0.78],
  bandana: [0.80, 0.16, 0.10],
});
const alongGun = [Math.PI / 2, 0, 0];

function oval(role, paint, at, size, segments = 16, rings = 8) {
  const geo = new THREE.SphereGeometry(1, segments, rings);
  geo.scale(...size);
  add(role, paint, geo, at);
}
function badge(paint, shape, z, depth = 0.025) {
  add('turret', paint, new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: false, curveSegments: 10,
  }), [0, 0, z]);
}

// Soft shoulders over an exposed, genuinely circular running gear. The broad
// bow stays below the eye; face, scarf and brows all belong to the turret.
add('body', 'dark', loft([
  ring(1.62, -2.37, 2.35, 0.28, 0.23),
  ring(1.91, -2.68, 2.63, 0.59, 0.30),
]));
add('body', 'skin', loft([
  ring(1.88, -2.73, 2.67, 0.51, 0.30),
  ring(2.19, -2.85, 2.79, 0.77, 0.36),
  ring(2.12, -2.70, 2.68, 0.98, 0.34),
  ring(1.80, -2.28, 2.30, 1.12, 0.27),
]));
for (const side of [-1, 1]) {
  box('body', 'skin', [side * 1.16, 1.18, 0], [0.46, 0.12, 5.42], 0.055);
  for (const z of [-2.34, 2.32]) {
    box('body', 'steel', [side * 1.17, 1.25, z], [0.34, 0.025, 0.16], 0.01);
  }
  cylinder('body', 'dark', [side * 0.84, 1.06, -2.44], 0.135, 0.18, 16, alongGun);
  cylinder('body', 'lamp', [side * 0.84, 1.06, -2.536], 0.105, 0.018, 16, alongGun);
  box('body', 'rear_lamp', [side * 0.81, 0.94, 2.70], [0.18, 0.10, 0.045], 0.018);
  // Short rear exhausts and tow eyes add a mechanical counterpoint to the face.
  cylinder('body', 'steel', [side * 0.79, 0.65, 2.73], 0.10, 0.32, 12, alongGun);
  cylinder('body', 'ink', [side * 0.79, 0.65, 2.896], 0.075, 0.012, 12, alongGun);
  add('body', 'steel', new THREE.TorusGeometry(0.075, 0.023, 4, 12), [side * 0.62, 0.61, -2.78]);
}
box('body', 'dark', [0, 1.132, 1.79], [1.22, 0.03, 0.74], 0.03);
for (let i = 0; i < 8; i += 1) box('body', 'steel', [0, 1.156, 1.51 + i * 0.08], [1.10, 0.025, 0.035]);
box('body', 'skin', [0, 1.146, -1.98], [0.76, 0.045, 0.33], 0.04);
box('body', 'steel', [0, 1.179, -1.98], [0.24, 0.025, 0.04]);

// A wide, flat cheek keeps both eyes legible at game scale. Chamfered corners
// and a rounded roof carry the skin without baking highlights into a texture.
cylinder('turret', 'dark', [0, 1.145, -0.10], 0.78, 0.07, 24);
add('turret', 'skin', loft([
  ring(1.73, -1.28, 0.96, 1.16, 0.25),
  ring(2.14, -1.42, 1.12, 1.32, 0.32),
  ring(2.18, -1.42, 1.13, 1.88, 0.32),
  ring(1.91, -1.30, 1.02, 2.00, 0.28),
  ring(1.65, -1.17, 0.91, 2.05, 0.26),
]));

// Smaller eyes sit behind actual openings in the bandana, with the pupils
// and catchlights recessed too. The cloth frames them instead of a black rim.
for (const side of [-1, 1]) {
  oval('turret', 'ivory', [side * 0.50, 1.77, -1.438], [0.26, 0.143, 0.040]);
  oval('turret', 'iris', [side * 0.475, 1.77, -1.477], [0.080, 0.090, 0.006], 12, 8);
  oval('turret', 'ink', [side * 0.475, 1.77, -1.483], [0.039, 0.057, 0.003], 12, 8);
  oval('turret', 'ivory', [side * 0.475 - 0.017, 1.798, -1.486], [0.018, 0.022, 0.002], 8, 6);
}

// A single broad smile with a dark outline, ivory teeth and shallow separators.
// The muzzle is the character's nose; the low centre of the smile clears it.
const smile = new THREE.Shape();
smile.moveTo(-0.80, 1.49);
smile.quadraticCurveTo(0, 1.23, 0.80, 1.49);
smile.quadraticCurveTo(0.62, 1.13, 0, 1.17);
smile.quadraticCurveTo(-0.62, 1.13, -0.80, 1.49);
badge('ink', smile, -1.487, 0.10);
const teeth = new THREE.Shape();
teeth.moveTo(-0.716, 1.445);
teeth.quadraticCurveTo(0, 1.233, 0.716, 1.445);
teeth.quadraticCurveTo(0.50, 1.182, 0, 1.208);
teeth.quadraticCurveTo(-0.50, 1.182, -0.716, 1.445);
badge('ivory', teeth, -1.501, 0.018);
for (const x of [-0.49, -0.25, 0, 0.25, 0.49]) {
  const y = 1.339 + 0.206 * x * x;
  box('turret', 'ink', [x, y - 0.031, -1.508], [0.012, 0.062, 0.012]);
}
// Dimples give the smile raised corners even when the tooth divisions vanish
// at distance. The face remains uncoloured by every team and skin selection.
for (const side of [-1, 1]) {
  oval('turret', 'ink', [side * 0.79, 1.475, -1.456], [0.028, 0.057, 0.025], 8, 6);
}

// A mask with two cut-through eyeholes, wrapping around the turret to the knot.
// Its lower edge lifts over the gun's root, leaving the grin uncovered.
const mask = new THREE.Shape();
mask.moveTo(-0.82, 1.60);
mask.lineTo(-0.30, 1.61);
mask.quadraticCurveTo(-0.18, 1.65, -0.15, 1.73);
mask.quadraticCurveTo(0, 1.80, 0.15, 1.73);
mask.quadraticCurveTo(0.18, 1.65, 0.30, 1.61);
mask.lineTo(0.82, 1.60);
mask.lineTo(0.82, 1.925);
mask.quadraticCurveTo(0.50, 1.97, 0, 1.925);
mask.quadraticCurveTo(-0.50, 1.97, -0.82, 1.925);
mask.closePath();
for (const side of [-1, 1]) {
  const eyehole = new THREE.Path();
  eyehole.absellipse(side * 0.50, 1.77, 0.235, 0.118, 0, Math.PI * 2, true);
  mask.holes.push(eyehole);
}
badge('bandana', mask, -1.49);

// Only the side and rear segments: a closed ring across the front would fill
// the eyeholes. Each strip has its own thin edge rather than a solid headband.
const maskRings = [
  ring(2.23, -1.49, 1.16, 1.60, 0.295),
  ring(2.23, -1.49, 1.17, 1.88, 0.295),
  ring(2.14, -1.49, 1.13, 1.925, 0.25),
];
const inset = ([x, y, z]) => [x * 0.984, y, z * 0.984];
for (let i = 0; i < maskRings[0].length - 1; i += 1) {
  add('turret', 'bandana', loft(maskRings.map((points) => [
    points[i], points[i + 1], inset(points[i + 1]), inset(points[i]),
  ])));
}
oval('turret', 'bandana', [-0.82, 1.80, 1.16], [0.17, 0.10, 0.17], 12, 8);
add('turret', 'bandana', loft([
  [[-1.06, 1.32, 1.51], [-1.16, 1.32, 1.68], [-0.87, 1.32, 1.69], [-0.82, 1.32, 1.53]],
  [[-0.91, 1.77, 1.16], [-0.94, 1.77, 1.28], [-0.75, 1.77, 1.31], [-0.73, 1.77, 1.18]],
]));
add('turret', 'bandana', loft([
  [[-0.60, 1.40, 1.68], [-0.64, 1.40, 1.82], [-0.38, 1.40, 1.75], [-0.40, 1.40, 1.63]],
  [[-0.86, 1.78, 1.19], [-0.84, 1.78, 1.32], [-0.68, 1.78, 1.30], [-0.68, 1.78, 1.17]],
]));
for (const side of [-1, 1]) for (const z of [-0.6, 0.05, 0.70]) {
  box('turret', 'ivory', [side * 1.120, 1.77, z], [0.015, 0.031, 0.031], 0, [Math.PI / 4, 0, 0]);
}

// A softly tapered gun and open muzzle at the stock shot origin. The friendly
// styling never changes the hit box, muzzle, movement or sight line.
oval('barrel', 'skin', [0, 1.57, -1.46], [0.20, 0.18, 0.21]);
cylinder('barrel', 'steel', [0, 1.57, -1.69], 0.125, 0.22, 16, alongGun);
cylinder('barrel', 'skin', [0, 1.57, -3.11], 0.10, 2.64, 16, alongGun, 0.125);
cylinder('barrel', 'steel', [0, 1.57, -4.42], 0.13, 0.13, 16, alongGun);
const muzzle = new THREE.Shape(); muzzle.absarc(0, 0, 0.145, 0, Math.PI * 2, false);
const hole = new THREE.Path(); hole.absarc(0, 0, 0.092, 0, Math.PI * 2, true); muzzle.holes.push(hole);
add('barrel', 'skin', new THREE.ExtrudeGeometry(muzzle, {
  depth: 0.49, bevelEnabled: false, curveSegments: 8,
}), [0, 1.57, -4.94]);
cylinder('barrel', 'ink', [0, 1.57, -4.60], 0.091, 0.01, 16, alongGun);

const WHEEL_RADIUS = 0.475;
for (const side of [-1, 1]) {
  belt(side, { radius: 0.575, halfBase: 2.34 });
  for (let i = 0; i < 5; i += 1) {
    const role = `${side < 0 ? 'left' : 'right'}Wheel${i + 1}`;
    const z = -2.08 + i * 1.04;
    wheelCylinder(role, side, [side * 1.12, 0.575, z], WHEEL_RADIUS, 0.42, 24);
    wheelCylinder(role, side, [side * 1.344, 0.575, z], 0.39, 0.028, 16, WHEEL_RADIUS);
    wheelCylinder(role, side, [side * 1.367, 0.575, z], 0.13, 0.018, 12, WHEEL_RADIUS);
  }
}

write('grin', 'Grin', 'scripts/gen-grin-obj.mjs');
