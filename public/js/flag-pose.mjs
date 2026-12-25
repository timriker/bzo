/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 */
import { Vector3 } from 'three';

const up = new Vector3();
const along = new Vector3();
const across = new Vector3();
const toward = new Vector3();

// Face the cloth's -Y toward the viewer while keeping +Z on the pole's axis.
// Looking directly down a pole still produces a finite orthonormal basis.
export function flagPoseMatrix(matrix, position, direction, viewer) {
  up.copy(direction).normalize();
  toward.subVectors(viewer, position);
  along.crossVectors(up, toward);
  if (along.lengthSq() < 1e-12) {
    toward.set(0, Math.abs(up.z) > 0.9 ? 1 : 0, Math.abs(up.z) > 0.9 ? 0 : 1);
    along.crossVectors(up, toward);
  }
  along.normalize();
  across.crossVectors(up, along);
  return matrix.makeBasis(along, across, up).setPosition(position);
}
