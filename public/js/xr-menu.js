/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

import * as THREE from 'three';
import { fitText, roundedRect } from './hud.js';

const CANVAS_WIDTH = 1024;
const CANVAS_HEIGHT = 1200;
const PANEL_WIDTH_METERS = 0.95;
const PANEL_HEIGHT_METERS = 1.1;
const PANEL_DISTANCE_METERS = 1.25;
const MAX_VISIBLE_ROWS = 9;

// Home's palette (`--ui-*` in styles.css) and font, with the cream a shade
// darker than the screen's: a headset shows a big light panel bright against
// a night map.
const XR_UI = Object.freeze({
  card: 'rgba(243, 234, 216, 0.96)',
  edge: '#d9c7a6',
  row: '#ffffff',
  rowEdge: '#e8d9bf',
  ink: '#24324a',
  muted: '#6b7a90',
  selected: '#2fa83a',
  selectedEdge: '#1c6b26',
  exit: '#c9521a',
  on: '#1c6b26',
  off: '#b3261e',
  font: '"Nunito", "Hiragino Maru Gothic ProN", system-ui, sans-serif',
});

export class XRMenuRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_WIDTH;
    this.canvas.height = CANVAS_HEIGHT;
    this.context = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_WIDTH_METERS, PANEL_HEIGHT_METERS),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.position.set(0, 0, -PANEL_DISTANCE_METERS);
    this.mesh.renderOrder = Number.MAX_SAFE_INTEGER;
    this.mesh.visible = false;
    // The panel is drawn each frame it shows, so it takes the font up as soon
    // as this has it.
    document.fonts?.load(`800 38px ${XR_UI.font}`).catch(() => {});
  }

  update(camera, { visible, title = 'Settings', items = [], selectedIndex = 0 } = {}) {
    if (!camera) return;
    if (this.mesh.parent !== camera) {
      this.mesh.parent?.remove(this.mesh);
      camera.add(this.mesh);
    }

    this.mesh.visible = Boolean(visible);
    if (!visible || !this.context) return;

    this.draw(title, items, selectedIndex);
    this.texture.needsUpdate = true;
  }

  draw(title, items, selectedIndex) {
    const context = this.context;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const margin = 48;
    const headerHeight = 132;
    const rowGap = 10;
    const rowHeight = 88;
    const visibleCount = Math.min(MAX_VISIBLE_ROWS, items.length);
    const maxStartIndex = Math.max(0, items.length - visibleCount);
    const startIndex = Math.min(
      maxStartIndex,
      Math.max(0, selectedIndex - Math.floor(visibleCount / 2)),
    );
    const visibleItems = items.slice(startIndex, startIndex + visibleCount);

    context.clearRect(0, 0, width, height);
    roundedRect(context, 8, 8, width - 16, height - 16, 44);
    context.fillStyle = XR_UI.card;
    context.fill();
    context.lineWidth = 4;
    context.strokeStyle = XR_UI.edge;
    context.stroke();

    context.fillStyle = XR_UI.ink;
    context.font = `900 60px ${XR_UI.font}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(title, width / 2, margin + 34);

    visibleItems.forEach((item, visibleIndex) => {
      const itemIndex = startIndex + visibleIndex;
      const y = headerHeight + margin + visibleIndex * (rowHeight + rowGap);
      const selected = itemIndex === selectedIndex;
      // A pill, with the chunky lower edge the screen's rows have.
      roundedRect(context, margin, y + 5, width - margin * 2, rowHeight, rowHeight / 2);
      context.fillStyle = selected ? XR_UI.selectedEdge : XR_UI.rowEdge;
      context.fill();
      roundedRect(context, margin, y, width - margin * 2, rowHeight, rowHeight / 2);
      context.fillStyle = selected ? XR_UI.selected : XR_UI.row;
      context.fill();

      context.globalAlpha = item.disabled ? 0.45 : 1;
      context.textBaseline = 'middle';
      context.font = `800 38px ${XR_UI.font}`;
      context.textAlign = 'left';
      context.fillStyle = selected ? '#ffffff' : (item.id === 'exitXR' ? XR_UI.exit : XR_UI.ink);
      context.fillText(fitText(context, item.label, width * 0.46), margin + 36, y + rowHeight / 2);

      if (item.value) {
        context.font = `800 34px ${XR_UI.font}`;
        context.textAlign = 'right';
        // On and Off in the screen menu's colours.
        const stateColour = item.state === 'On' ? XR_UI.on : item.state === 'Off' ? XR_UI.off : XR_UI.muted;
        context.fillStyle = selected ? '#ffffff' : stateColour;
        const value = item.adjustable ? `‹ ${item.value} ›` : item.value;
        context.fillText(fitText(context, value, width * 0.44), width - margin - 36, y + rowHeight / 2);
      }
      context.globalAlpha = 1;
    });

    context.fillStyle = XR_UI.muted;
    context.font = `800 28px ${XR_UI.font}`;
    context.textAlign = 'center';
    const footerY = height - 36;
    const scrollPosition = `${selectedIndex + 1} / ${items.length}`;
    const previousIndicator = startIndex > 0 ? '▲  ' : '';
    const nextIndicator = startIndex + visibleCount < items.length ? '  ▼' : '';
    context.fillText(`${previousIndicator}${scrollPosition}${nextIndicator}`, width / 2, footerY);
  }

  hide() {
    this.mesh.visible = false;
  }
}
