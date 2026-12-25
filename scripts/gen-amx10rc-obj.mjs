#!/usr/bin/env node
/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Original AMX-10 RC-inspired mesh, fitted to the stock gameplay envelope.
// Shape reference: https://commons.wikimedia.org/wiki/File:French_AMX-10RC_in_the_desert.JPEG
// Optional argument: draft output directory. The game only loads the OBJ.
import * as THREE from 'three';
import { createTankModel, loft, ring } from './tank-model-builder.mjs';

const { add, box, cylinder, wheelCylinder, write } = createTankModel();
const alongGun = [Math.PI / 2, 0, 0];
const alongAxle = [0, 0, Math.PI / 2];
const wheelStations = [-1.92, -0.04, 1.84];
const WHEEL_RADIUS = 0.60;

// A high, narrow belly leaves daylight between the wheels. The upper hull
// broadens into the shoulders, with a long sloping bow and clipped stern.
add('body', 'dark', loft([
  ring(1.48, -2.24, 2.36, 0.36, 0.15),
  ring(1.78, -2.82, 2.78, 0.82, 0.15),
]));
add('body', 'skin', loft([
  ring(1.77, -2.91, 2.79, 0.77, 0.15),
  ring(2.42, -2.55, 2.75, 1.09, 0.20),
  ring(2.11, -1.72, 2.33, 1.28, 0.16),
]));
box('body', 'steel', [0, 0.72, -2.84], [1.55, 0.10, 0.12], 0.025);
box('body', 'dark', [0, 0.68, 2.78], [1.45, 0.12, 0.15], 0.025);

// Open wheel arches, not solid side skirts. Each is an extruded strip with
// a dark lining and a thin painted lip; the sides and underside are real faces.
function arch(side, z, inside, outside, width, paint) {
  const shape = new THREE.Shape();
  const steps = 8;
  for (let i = 0; i <= steps; i += 1) {
    const angle = (0.07 + 0.86 * i / steps) * Math.PI;
    const x = Math.cos(angle) * inside, y = Math.sin(angle) * inside;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i -= 1) {
    const angle = (0.07 + 0.86 * i / steps) * Math.PI;
    shape.lineTo(Math.cos(angle) * outside, Math.sin(angle) * outside);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  add('body', paint, geo, [side * 1.16 - width / 2, WHEEL_RADIUS, z], [0, Math.PI / 2, 0]);
}
for (const side of [-1, 1]) {
  for (const z of wheelStations) {
    arch(side, z, 0.635, 0.66, 0.37, 'dark');
    arch(side, z, 0.66, 0.70, 0.44, 'skin');
    // Visible suspension knuckle, angled arm and axle are behind the wheel.
    cylinder('body', 'steel', [side * 0.86, 0.61, z], 0.11, 0.25, 12, alongAxle);
    box('body', 'dark', [side * 0.76, 0.53, z + 0.16], [0.15, 0.13, 0.46], 0.015, [-0.35, 0, 0]);
  }
  // Boarding steps in the gaps, with raised end brackets.
  for (const z of [-0.98, 0.90]) {
    box('body', 'steel', [side * 1.10, 0.64, z], [0.39, 0.045, 0.26]);
    for (const dz of [-0.11, 0.11]) box('body', 'dark', [side * 0.96, 0.76, z + dz], [0.055, 0.27, 0.04]);
  }
  for (const z of [-2.78, 2.74]) add('body', 'steel', new THREE.TorusGeometry(0.073, 0.023, 4, 8), [side * 0.69, 0.77, z]);
}
for (const z of wheelStations) cylinder('body', 'dark', [0, 0.61, z], 0.075, 1.92, 8, alongAxle);

// Bow trim vane, driver's hatch and three small vision blocks.
box('body', 'skin', [0, 1.02, -2.54], [1.69, 0.055, 0.39], 0.02, [-0.22, 0, 0]);
for (const x of [-0.60, 0.60]) box('body', 'steel', [x, 1.067, -2.39], [0.18, 0.04, 0.09]);
box('body', 'dark', [0, 1.286, -1.58], [0.66, 0.055, 0.55], 0.045);
box('body', 'skin', [0, 1.317, -1.58], [0.59, 0.055, 0.48], 0.045);
for (const x of [-0.22, 0, 0.22]) {
  box('body', 'dark', [x, 1.355, -1.82], [0.18, 0.09, 0.12], 0.01);
  box('body', 'glass', [x, 1.365, -1.886], [0.13, 0.035, 0.012]);
}
box('body', 'steel', [0, 1.364, -1.53], [0.18, 0.025, 0.035]);

// Paired lamps in protective brackets, and rear marker lamps.
for (const side of [-1, 1]) {
  box('body', 'dark', [side * 0.91, 1.135, -2.23], [0.34, 0.19, 0.22], 0.02);
  for (const dx of [-0.08, 0.08]) {
    cylinder('body', 'steel', [side * 0.91 + dx, 1.14, -2.352], 0.065, 0.035, 10, alongGun);
    cylinder('body', 'lamp', [side * 0.91 + dx, 1.14, -2.374], 0.048, 0.015, 10, alongGun);
  }
  box('body', 'steel', [side * 0.91, 1.253, -2.23], [0.40, 0.025, 0.25]);
  box('body', 'dark', [side * 0.91, 0.98, 2.71], [0.29, 0.16, 0.08], 0.015);
  box('body', 'rear_lamp', [side * 0.91, 0.99, 2.759], [0.19, 0.085, 0.018]);
}

// Engine deck slats and rear grille. Stowage sits above the tires, clear of
// their shoulders; nothing hangs across the rear wheels like a mud flap.
box('body', 'dark', [0, 1.292, 1.92], [1.54, 0.035, 0.72], 0.025);
for (let i = 0; i < 10; i += 1) box('body', 'steel', [0, 1.321, 1.63 + i * 0.063], [1.40, 0.026, 0.024]);
box('body', 'dark', [0, 1.01, 2.72], [0.92, 0.28, 0.06]);
for (let i = 0; i < 9; i += 1) box('body', 'steel', [-0.39 + i * 0.098, 1.01, 2.762], [0.028, 0.22, 0.025]);
for (const side of [-1, 1]) {
  box('body', 'skin', [side * 0.88, 1.37, 1.88], [0.32, 0.18, 0.70], 0.025);
  for (const z of [1.63, 2.12]) box('body', 'dark', [side * 0.88, 1.472, z], [0.34, 0.025, 0.045]);
}

// Low welded turret, pointed cheeks and a broad rear bustle. Its fixed paint
// accents remain visible under every selected skin.
const turretRing = (y, width, front, rear) => [
  [-0.34, y, front], [-width, y, front + 0.55], [-width, y, rear - 0.21], [-width + 0.23, y, rear],
  [width - 0.23, y, rear], [width, y, rear - 0.21], [width, y, front + 0.55], [0.34, y, front],
];
cylinder('turret', 'dark', [0, 1.30, 0.03], 0.76, 0.07, 24);
add('turret', 'skin', loft([
  turretRing(1.31, 0.82, -1.17, 1.14),
  turretRing(1.53, 1.00, -1.18, 1.36),
  turretRing(1.79, 0.78, -0.89, 1.21),
  turretRing(1.84, 0.67, -0.79, 1.10),
]));
box('turret', 'dark', [0, 1.57, 1.375], [1.16, 0.22, 0.07], 0.015);
box('turret', 'canvas', [-0.35, 1.65, 1.47], [0.49, 0.28, 0.25], 0.045);
box('turret', 'canvas', [0.32, 1.63, 1.47], [0.43, 0.24, 0.25], 0.045);
for (const x of [-0.48, -0.22, 0.20, 0.44]) box('turret', 'dark', [x, 1.65, 1.48], [0.04, 0.30, 0.27]);
for (const x of [-0.65, 0.65]) box('turret', 'steel', [x, 1.56, 1.51], [0.025, 0.28, 0.025]);
box('turret', 'steel', [0, 1.71, 1.51], [1.32, 0.025, 0.025]);

// Commander cupola, loader hatch, panoramic sight and cheek optics.
cylinder('turret', 'dark', [0.36, 1.863, 0.13], 0.27, 0.05, 20);
cylinder('turret', 'skin', [0.36, 1.923, 0.13], 0.25, 0.08, 20, [0, 0, 0], 0.23);
cylinder('turret', 'skin', [0.36, 1.977, 0.13], 0.235, 0.035, 20);
for (let i = 0; i < 6; i += 1) {
  const a = i * Math.PI / 3;
  box('turret', 'glass', [0.36 + Math.cos(a) * 0.246, 1.926, 0.13 + Math.sin(a) * 0.246],
    [0.07, 0.028, 0.012], 0, [0, Math.PI / 2 - a, 0]);
}
box('turret', 'dark', [-0.33, 1.86, 0.16], [0.48, 0.045, 0.55], 0.055);
box('turret', 'skin', [-0.33, 1.898, 0.16], [0.43, 0.045, 0.50], 0.05);
box('turret', 'steel', [-0.33, 1.936, 0.17], [0.15, 0.025, 0.03]);
box('turret', 'dark', [0.35, 1.966, -0.35], [0.24, 0.16, 0.20], 0.025);
box('turret', 'glass', [0.35, 1.984, -0.459], [0.16, 0.06, 0.014]);
box('turret', 'dark', [-0.62, 1.73, -0.57], [0.28, 0.21, 0.31], 0.025);
box('turret', 'glass', [-0.62, 1.755, -0.735], [0.19, 0.09, 0.015]);
for (const side of [-1, 1]) {
  for (const z of [0.11, 0.44]) {
    cylinder('turret', 'steel', [side * 0.92, 1.59, z], 0.065, 0.23, 8, [0.45, 0, -side * 0.8]);
  }
  cylinder('turret', 'steel', [side * 0.75, 1.78, 0.53], 0.018, 0.52, 8, alongGun);
  cylinder('turret', 'dark', [side * 0.55, 1.86, 0.86], 0.052, 0.05, 8);
  cylinder('turret', 'steel', [side * 0.55, 1.966, 0.86], 0.009, 0.16, 6);
}

// Long gun with a visible open muzzle brake, all purely cosmetic. The end
// stays on the same stock muzzle line as every other selectable model.
box('barrel', 'rubber', [0, 1.57, -1.16], [0.48, 0.32, 0.36], 0.05);
box('barrel', 'skin', [0, 1.57, -1.37], [0.40, 0.28, 0.15], 0.035);
cylinder('barrel', 'steel', [0, 1.57, -1.62], 0.128, 0.37, 16, alongGun);
cylinder('barrel', 'skin', [0, 1.57, -2.48], 0.105, 1.35, 16, alongGun, 0.12);
cylinder('barrel', 'steel', [0, 1.57, -3.21], 0.119, 0.12, 16, alongGun);
cylinder('barrel', 'skin', [0, 1.57, -3.89], 0.081, 1.25, 16, alongGun, 0.105);
const brakePlate = new THREE.Shape();
brakePlate.moveTo(-0.16, -0.10); brakePlate.lineTo(0.16, -0.10);
brakePlate.lineTo(0.16, 0.10); brakePlate.lineTo(-0.16, 0.10); brakePlate.closePath();
const bore = new THREE.Path(); bore.absarc(0, 0, 0.055, 0, Math.PI * 2, true); brakePlate.holes.push(bore);
for (const z of [-4.94, -4.59]) {
  add('barrel', 'steel', new THREE.ExtrudeGeometry(brakePlate, { depth: 0.07, bevelEnabled: false, curveSegments: 8 }), [0, 1.57, z]);
}
for (const y of [1.4875, 1.6525]) box('barrel', 'steel', [0, y, -4.73], [0.32, 0.035, 0.28]);
cylinder('barrel', 'dark', [0, 1.57, -4.50], 0.054, 0.015, 12, alongGun);

// Three separate tires per side. Beveled shoulders soften the silhouette;
// a dark sidewall surrounds a recessed metal rim and a raised hub. Both tire
// sidewalls map to the dark centre of the shared wheel picture.
for (const side of [-1, 1]) for (let i = 0; i < wheelStations.length; i += 1) {
  const role = `${side < 0 ? 'left' : 'right'}Wheel${i + 1}`;
  const z = wheelStations[i];
  wheelCylinder(role, side, [side * 1.11, WHEEL_RADIUS, z], WHEEL_RADIUS, 0.28, 20, 3.6);
  for (const shoulder of [-1, 1]) {
    const x = side * 1.11 + shoulder * 0.18;
    wheelCylinder(role, side, [x, WHEEL_RADIUS, z], shoulder < 0 ? 0.60 : 0.54,
      0.08, 20, 3.6, shoulder < 0 ? 0.54 : 0.60);
  }
  wheelCylinder(role, side, [side * 1.345, WHEEL_RADIUS, z], 0.35, 0.025, 20, 0.38);
  wheelCylinder(role, side, [side * 1.367, WHEEL_RADIUS, z], 0.14, 0.02, 12, 0.38);
}

write('amx10rc', 'AMX-10 RC-inspired', 'scripts/gen-amx10rc-obj.mjs');
