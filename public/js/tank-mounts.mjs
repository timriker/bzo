/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 */

export const TANK_FLAG_POINTS = ['flagMount', 'flagDirection'];

// OBJ coordinates: the second point defines an upward pole axis, not a pole
// length. Cloth and pole sizes remain the renderer's common flag dimensions.
export function tankFlagMount(mount, direction) {
  for (const [i, point] of [mount, direction].entries()) {
    if (!Array.isArray(point) || point.length !== 3 || !point.every(Number.isFinite)) {
      throw new Error(`${TANK_FLAG_POINTS[i]} must be one finite OBJ point`);
    }
  }
  const axis = direction.map((value, i) => value - mount[i]);
  const length = Math.hypot(...axis);
  if (!Number.isFinite(length) || length < 1e-6 || axis[1] <= 0) {
    throw new Error('flagDirection must point upward from flagMount');
  }
  return { position: mount, direction: axis.map((value) => value / length) };
}

// Shared validation for bundled and server-supplied models. Point primitives
// stay out of the mesh-part contract and cannot become explosion pieces.
export function readTankFlagMount(text) {
  const vertices = [];
  const points = new Map();
  let current = null;
  for (const raw of text.split('\n')) {
    const [op, ...values] = raw.split('#')[0].trim().split(/\s+/);
    if (op === 'v') vertices.push(values.slice(0, 3).map(Number));
    else if (op === 'o' || op === 'g') {
      current = values.join(' ');
      if (TANK_FLAG_POINTS.includes(current)) {
        if (points.has(current)) throw new Error(`duplicate ${current}`);
        points.set(current, null);
      }
    } else if (TANK_FLAG_POINTS.includes(current) && ['p', 'f', 'l'].includes(op)) {
      if (op !== 'p' || values.length !== 1 || points.get(current)) throw new Error(`${current} must contain one p primitive`);
      const index = Number(values[0]);
      if (!Number.isInteger(index) || index === 0) throw new Error(`invalid ${current} vertex index`);
      const point = vertices[index > 0 ? index - 1 : vertices.length + index];
      if (!point) throw new Error(`invalid ${current} vertex index`);
      points.set(current, point);
    }
  }
  return tankFlagMount(...TANK_FLAG_POINTS.map((name) => points.get(name)));
}
