/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

import { surfaceUnderPoint } from '../public/js/tank-dimensions.mjs';

export class OBJBuilder {
  constructor() {
    // Every triangle written so far, so a nav light can be sat on the deck
    // it is over rather than at a remembered height.
    this.surface = [];
    // What each named part spans, so nav lights can be placed against it.
    this.bounds = new Map();
    this.vOffset = 0;
    this.vtOffset = 0;
    this.vnOffset = 0;
    this.out = '';
  }


  // A nav light is a single point, not a surface: it marks where render.js
  // hangs a light on the model and has no geometry of its own. `p -1` is the
  // OBJ spelling for "the vertex just written", which keeps a point
  // independent of how many vertices came before it.
  addComment(text) {
    this.out += `\n# ${text}\n`;
  }

  addPointOnSurface(name, x, z, clearance = 0.03) {
    // Walks in toward the middle if the chosen spot is over fresh air.
    for (let step = 0; step <= 20; step += 1) {
      const t = step / 20;
      const atX = x * (1 - t);
      const atZ = z * (1 - t);
      const surface = surfaceUnderPoint(this.surface, atX, atZ);
      if (surface !== null) {
        this.addPoint(name, atX, surface + clearance, atZ);
        return;
      }
    }
    throw new Error(`${name} at ${x},${z} is over empty space`);
  }

  addPoint(name, x, y, z) {
    this.out += `\no ${name}\n`;
    this.out += `v ${x.toFixed(6)} ${y.toFixed(6)} ${z.toFixed(6)}\n`;
    this.out += 'p -1\n';
    this.vOffset += 1;
  }

  addObject(name, geo, matNames) {
    const pos = geo.attributes.position;
    // Triangles, three vertices at a time -- so an indexed geometry has to
    // be walked through its index or the triples are not its triangles.
    const order = geo.index ? geo.index.array : null;
    const corners = order ? order.length : pos.count;
    for (let i = 0; i < corners; i += 1) {
      const vertex = order ? order[i] : i;
      this.surface.push([pos.getX(vertex), pos.getY(vertex), pos.getZ(vertex)]);
    }
    geo.computeBoundingBox();
    this.bounds.set(name, {
      min: [geo.boundingBox.min.x, geo.boundingBox.min.y, geo.boundingBox.min.z],
      max: [geo.boundingBox.max.x, geo.boundingBox.max.y, geo.boundingBox.max.z],
    });
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    const indexed = geo.index !== null;

    this.out += `\no ${name}\n`;

    for (let i = 0; i < pos.count; i += 1) {
      this.out += `v ${pos.getX(i).toFixed(6)} ${pos.getY(i).toFixed(6)} ${pos.getZ(i).toFixed(6)}\n`;
    }
    if (uv) {
      for (let i = 0; i < uv.count; i += 1) {
        this.out += `vt ${uv.getX(i).toFixed(6)} ${uv.getY(i).toFixed(6)}\n`;
      }
    }
    if (nor) {
      for (let i = 0; i < nor.count; i += 1) {
        this.out += `vn ${nor.getX(i).toFixed(6)} ${nor.getY(i).toFixed(6)} ${nor.getZ(i).toFixed(6)}\n`;
      }
    }

    const hasUV = !!uv;
    const hasNor = !!nor;
    const vOff = this.vOffset;
    const vtOff = this.vtOffset;
    const vnOff = this.vnOffset;

    const fRef = (i) => {
      const v = i + 1 + vOff;
      const vt = i + 1 + vtOff;
      const vn = i + 1 + vnOff;
      if (hasUV && hasNor) return `${v}/${vt}/${vn}`;
      if (hasUV) return `${v}/${vt}`;
      if (hasNor) return `${v}//${vn}`;
      return `${v}`;
    };

    const groups = (geo.groups && geo.groups.length > 0)
      ? geo.groups
      : [{ start: 0, count: indexed ? geo.index.count : pos.count, materialIndex: 0 }];

    const useGroups = matNames && matNames.length > 0;
    const indexArr = indexed ? geo.index.array : null;

    for (const group of groups) {
      if (useGroups) {
        const mName = matNames[group.materialIndex] ?? matNames[0];
        this.out += `usemtl ${mName}\n`;
      }
      for (let i = group.start; i < group.start + group.count; i += 3) {
        const a = indexArr ? indexArr[i] : i;
        const b = indexArr ? indexArr[i + 1] : i + 1;
        const c = indexArr ? indexArr[i + 2] : i + 2;
        this.out += `f ${fRef(a)} ${fRef(b)} ${fRef(c)}\n`;
      }
    }

    this.vOffset += pos.count;
    if (uv) this.vtOffset += uv.count;
    if (nor) this.vnOffset += nor.count;
  }

  build() {
    return this.out;
  }
}

