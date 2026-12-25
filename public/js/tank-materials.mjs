/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// An MTL declaring `skin` opts into selected-skin armour and fixed-colour
// details. Other models keep their own-texture or object-role materials.
// Kd is sRGB, like a colour entered in a model editor.
export function readTankPalette(text) {
  const palette = new Map();
  let name = null;
  for (const line of text.split('\n')) {
    const [command, ...values] = line.split('#')[0].trim().split(/\s+/);
    if (command === 'newmtl') {
      name = values.join(' ');
      palette.set(name, [1, 1, 1]);
    } else if (command === 'Kd' && name && values.length === 3) {
      const rgb = values.map(Number);
      if (rgb.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) palette.set(name, rgb);
    }
  }
  return palette.has('skin') ? palette : null;
}
