/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 */
import { surfaceUnderPoint, UPSTREAM_TANK } from '../public/js/tank-dimensions.mjs';

// Authored columns on the rear shoulder of each turret. The pole leans aft
// and slightly outboard, keeping the cloth clear of the turret and sights.
export function tankFlagPoints(id, surface) {
  if (id === 'bzflag') return {
    flagMount: [0, UPSTREAM_TANK.height, 0],
    flagDirection: [0, UPSTREAM_TANK.height + 1, 0],
  };
  const [x, z] = {
    abrams: [0.72, 0.9], t34: [0.60, 0.8], amx10rc: [0.60, 0.8],
    angry: [0.60, 0.8], bzfourtank: [0.50, 1.1], grin: [0.60, 0.65],
  }[id];
  const y = surfaceUnderPoint(surface, x, z);
  if (y === null) throw new Error(`${id}: flag mount misses the turret`);
  return { flagMount: [x, y + 0.015, z], flagDirection: [x + 0.18, y + 1.015, z + 0.45] };
}

export function flagPointsObj(points) {
  return Object.entries(points).map(([name, point]) =>
    `\no ${name}\nv ${point.map((v) => v.toFixed(6)).join(' ')}\np -1\n`).join('');
}
