/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// hud.js - Handles HUD and debug display logic

import { normalizeShotSlotCount, getShotSlotProgress } from './shots.mjs';
import { HUNT_MARKER_COLOR } from './hunt.mjs';
import { N_, onLocaleChange, t } from './i18n.mjs';
import {
  PLAYER_TEAM,
  PLAYER_TEAM_COLORS,
  PLAYER_TEAM_LABELS,
  getPlayerRanking,
  getPlayerTeamRadarColor,
  isColorTeam,
  isObserverTeam,
  isRabbitTeam,
  normalizePlayerTeam,
} from './teams.mjs';

const degreeBarRenderState = {
  canvas: null,
  controlBox: null,
  width: 0,
  height: 0,
  dpr: 0,
  topPx: null,
  centerDegKey: null,
  colorKey: ''
};

const altimeterRenderState = {
  canvas: null,
  controlBox: null,
  width: 0,
  height: 0,
  dpr: 0,
  tankYKey: null,
  colorKey: ''
};

const shotStatusRenderState = {
  canvas: null,
  controlBox: null,
  width: 0,
  height: 0,
  dpr: 0,
  topPx: null,
  leftPx: null,
  stateKey: '',
  colorKey: ''
};

function getHudCanvasContext(cache, canvasId, controlBoxId = 'controlBox') {
  if (!cache.canvas) {
    cache.canvas = document.getElementById(canvasId);
  }
  if (!cache.controlBox) {
    cache.controlBox = document.getElementById(controlBoxId);
  }
  if (!cache.canvas) {
    return null;
  }
  return {
    canvas: cache.canvas,
    controlBox: cache.controlBox,
    ctx: cache.canvas.getContext('2d')
  };
}

function resizeHudCanvasIfNeeded(cache, canvas, width, height, dpr) {
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  const resized = cache.width !== width || cache.height !== height || cache.dpr !== dpr ||
    canvas.width !== pixelWidth || canvas.height !== pixelHeight;
  if (resized) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    cache.width = width;
    cache.height = height;
    cache.dpr = dpr;
  }
  return resized;
}

// Converts a color int or string to a CSS color string
// Trim a string to what fits `maxWidth` in the context's current font, with an
// ellipsis when anything was taken off. Both canvas HUDs -- the XR settings menu
// and the XR chat panel -- lay text out in pixels rather than in characters, so
// neither has to guess how wide a character is.
// One character off the end, where a character is a code point rather than a
// code unit. Callsigns and chat carry astral characters -- emoji, and much of
// what is outside the Latin alphabet -- and half a surrogate pair draws as a
// replacement box.
function dropLastCodePoint(text) {
  const end = text.length;
  if (end >= 2) {
    const low = text.charCodeAt(end - 1);
    const high = text.charCodeAt(end - 2);
    if (low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff) {
      return text.slice(0, end - 2);
    }
  }
  return text.slice(0, end - 1);
}

export function fitText(context, text, maxWidth) {
  const source = String(text || '');
  if (context.measureText(source).width <= maxWidth) return source;
  let result = source;
  while (result.length > 1 && context.measureText(`${result}...`).width > maxWidth) {
    result = dropLastCodePoint(result);
  }
  return `${result}...`;
}

// Where a line may break: between words, which for Thai, Chinese and Japanese
// is not at a space, since those scripts write none. The browser's segmenter
// knows each script's rule; whitespace alone is the fallback.
const WORD_SEGMENTER = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'word' })
  : null;

function wordPieces(text) {
  if (WORD_SEGMENTER) return Array.from(WORD_SEGMENTER.segment(text), (piece) => piece.segment);
  return text.split(/( )/);
}

// Break `text` into lines no wider than `maxWidth` in the context's current
// font, between words, which is how makeHelpString wraps the flag help
// (HUDRenderer.cxx:581). Runs of whitespace collapse to one space -- upstream's
// wrap does the same with the double spaces its help strings put between
// sentences. A word wider than the line keeps its own long line rather than
// being cut: a reader is better served by a line that overhangs than by half a
// word, and nothing in the flag table has one.
export function wrapText(context, text, maxWidth) {
  const source = String(text || '').replace(/\s+/g, ' ').trim();
  if (!source) return [];
  const lines = [];
  let line = '';
  for (const piece of wordPieces(source)) {
    const candidate = line + piece;
    if (!line.trim() || context.measureText(candidate.trimEnd()).width <= maxWidth) {
      line = candidate.trimStart();
      continue;
    }
    lines.push(line.trimEnd());
    line = piece.trimStart();
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

const GRAPHEME_SEGMENTER = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

function graphemes(text) {
  return GRAPHEME_SEGMENTER
    ? Array.from(GRAPHEME_SEGMENTER.segment(text), (piece) => piece.segment)
    : Array.from(text);
}

// `wrapText` for a line of coloured runs, `[{ text, color }]`: lines of runs,
// no wider than `maxWidth`, broken between words where it can. Unlike the
// flag help, a chat line can hold one word wider than the panel, so that word
// is broken between characters rather than left to overhang. Whitespace is
// kept as it was typed, but a line never starts with it.
export function wrapRuns(context, runs, maxWidth) {
  const lines = [];
  let line = [];
  let width = 0;
  const push = (text, color) => {
    const last = line[line.length - 1];
    if (last && last.color === color) last.text += text;
    else line.push({ text, color });
  };
  const breakLine = () => {
    if (line.length > 0) {
      const last = line[line.length - 1];
      last.text = last.text.trimEnd();
      lines.push(line);
    }
    line = [];
    width = 0;
  };
  for (const run of runs) {
    for (const piece of wordPieces(String(run.text || ''))) {
      let text = width === 0 ? piece.trimStart() : piece;
      if (!text) continue;
      const wordWidth = context.measureText(text.trim()).width;
      if (wordWidth <= maxWidth) {
        if (width > 0 && width + context.measureText(text.trimEnd()).width > maxWidth) {
          breakLine();
          text = text.trimStart();
          if (!text) continue;
        }
        push(text, run.color);
        width += context.measureText(text).width;
        continue;
      }
      // Wider than any row: it carries on from where the row is, and breaks
      // wherever a row fills.
      for (const char of graphemes(text)) {
        const charWidth = context.measureText(char).width;
        if (width > 0 && width + charWidth > maxWidth) breakLine();
        if (width === 0 && !char.trim()) continue;
        push(char, run.color);
        width += charWidth;
      }
    }
  }
  breakLine();
  return lines;
}

export function colorToCSS(color) {
  if (typeof color === 'string') return color;
  if (typeof color === 'number') return `#${color.toString(16).padStart(6, '0')}`;
  if (color && typeof color.getHexString === 'function') return `#${color.getHexString()}`;
  return '#888';
}

// Trace a rounded rectangle as the current path. Every 2D panel bzo paints --
// HUD, XR overlay, XR menu -- draws its background this way.
export function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

// Toggle debug labels over objects
export function toggleDebugLabels({ debugLabelsEnabled, setDebugLabelsEnabled, updateHudButtons, showMessage }) {
  setDebugLabelsEnabled(!debugLabelsEnabled);
  localStorage.setItem('debugLabelsEnabled', (!debugLabelsEnabled).toString());
  updateHudButtons();
  showMessage(!debugLabelsEnabled ? t('Debug Labels: ON') : t('Debug Labels: OFF'));
}
// Set button active/inactive and update title
export function setActive(btn, active, activeTitle, inactiveTitle) {
  if (!btn) return;
  if (active) {
    btn.classList.add('active');
    if (activeTitle) btn.title = activeTitle;
  } else {
    btn.classList.remove('active');
    if (inactiveTitle) btn.title = inactiveTitle;
  }
}

// Read a persisted on/off HUD preference.
export function readStoredFlag(key, fallback = false) {
  const saved = localStorage.getItem(key);
  return saved === null ? fallback : saved === 'true';
}

// Wire a HUD toggle button to a value it does not own: read it, flip it on
// click, persist it when the caller names a storage key, and keep the class and
// title in step. `available` is re-read on every refresh, so a gate that changes
// during play -- entering VR -- lands without a second listener; the returned
// refresh is what such a listener calls. A button whose gate is closed goes
// dead rather than promising what the context cannot do. The titles are
// msgids, marked with N_() by the caller and translated here on every refresh,
// so a language change lands with the next one.
export function bindToggleButton(btn, {
  get,
  set,
  onTitle,
  offTitle,
  storageKey = null,
  available = () => true,
  unavailableTitle = '',
  forceOffWhenUnavailable = false,
  onChange = null,
}) {
  if (!btn) return () => {};

  const refresh = () => {
    const usable = available();
    if (!usable && forceOffWhenUnavailable && get()) set(false);
    btn.disabled = !usable;
    setActive(btn, get());
    const title = usable ? (get() ? onTitle : offTitle) : unavailableTitle;
    btn.title = title ? t(title) : '';
  };

  btn.addEventListener('click', () => {
    if (!available()) return;
    const next = !get();
    set(next);
    if (storageKey) localStorage.setItem(storageKey, next.toString());
    if (onChange) onChange(next);
    refresh();
  });

  refresh();
  onLocaleChange(refresh);
  return refresh;
}

// Upstream gives the score sheet and the message console a key each -- `S` for
// `toggle displayScore` and `W` for `toggleConsole` (ActionBinding.cxx:105,
// :113). Both letters drive a tank here, so bzo puts the pair behind one
// chevron in the scoreboard's own button row instead: on a small screen the
// roster and the chat folder between them cover most of the battlefield, and
// what a player wants back is the view, not one panel of the two.
//
// The state is still upstream's two flags rather than one, because the panels
// do come apart: typing opens the folder without bringing the roster back, and
// the hunt cursor opens the roster without the folder.
const HUD_COLLAPSE_STORAGE_KEY = 'hudCollapsed';

// A first visit with nothing stored starts collapsed on a phone and open
// anywhere else. 600px is the scoreboard's own NARROW cutoff (SCOREBOARD_TIER):
// the width at which the panel is already giving up columns to fit.
const HUD_COLLAPSE_AUTO_WIDTH = 600;

let scoreboardCollapsed = false;
let consoleCollapsed = false;

// A panel opened by the thing that needs it -- chat entry, the hunt cursor --
// is borrowed rather than reopened, and goes back to the corner when that
// thing is done. Only a deliberate open keeps it: the chevron, or a tap on a
// chat tab. Upstream force-opens its score sheet for the hunt cursor and
// leaves it open (ScoreboardRenderer.cxx:310), but upstream is answering "is
// the sheet on", not "is the HUD out of the way", which is what someone on a
// phone asked for.
let scoreboardBorrowed = false;
let consoleBorrowed = false;

// The chevron points the way the panels will move: up into the corner while
// they are showing, back down over the screen while they are away.
function applyHudCollapse() {
  document.body.classList.toggle('scoreboard-collapsed', scoreboardCollapsed);
  document.body.classList.toggle('chat-collapsed', consoleCollapsed);
  const btn = document.getElementById('hudCollapseBtn');
  if (!btn) return;
  const collapsed = isHudCollapsed();
  const glyph = btn.querySelector('.settingsIcon');
  if (glyph) glyph.textContent = collapsed ? '▼' : '▲';
  btn.title = collapsed ? t('Show the scoreboard and chat') : t('Hide the scoreboard and chat');
  btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
}

// Collapsed means both are away: with either one showing the chevron's job is
// to put it back, so a folder opened for typing does not leave the control
// pointing at nothing to do.
export function isHudCollapsed() {
  return scoreboardCollapsed && consoleCollapsed;
}

export function setHudCollapsed(collapsed) {
  scoreboardCollapsed = Boolean(collapsed);
  consoleCollapsed = Boolean(collapsed);
  scoreboardBorrowed = false;
  consoleBorrowed = false;
  localStorage.setItem(HUD_COLLAPSE_STORAGE_KEY, scoreboardCollapsed.toString());
  applyHudCollapse();
}

export function isScoreboardCollapsed() {
  return scoreboardCollapsed;
}

export function isChatCollapsed() {
  return consoleCollapsed;
}

export function toggleHudCollapsed() {
  setHudCollapsed(!isHudCollapsed());
}

// Opening one panel on its own is a step in something else -- reading a tab,
// typing a message, picking a hunt target -- rather than an answer to "should
// the HUD be showing", so none of these writes the stored preference. A reload
// comes back to whatever the chevron last said.
export function setChatCollapsed(collapsed) {
  consoleCollapsed = Boolean(collapsed);
  consoleBorrowed = false;
  applyHudCollapse();
}

export function setScoreboardCollapsed(collapsed) {
  scoreboardCollapsed = Boolean(collapsed);
  scoreboardBorrowed = false;
  applyHudCollapse();
}

// Borrow a collapsed panel for the length of an action. A panel already
// showing is left alone, and is not handed back afterwards: nothing was
// borrowed.
export function borrowChat() {
  if (!consoleCollapsed) return;
  consoleBorrowed = true;
  consoleCollapsed = false;
  applyHudCollapse();
}

export function returnChat() {
  if (!consoleBorrowed) return;
  consoleBorrowed = false;
  consoleCollapsed = true;
  applyHudCollapse();
}

export function borrowScoreboard() {
  if (!scoreboardCollapsed) return;
  scoreboardBorrowed = true;
  scoreboardCollapsed = false;
  applyHudCollapse();
}

export function returnScoreboard() {
  if (!scoreboardBorrowed) return;
  scoreboardBorrowed = false;
  scoreboardCollapsed = true;
  applyHudCollapse();
}

export function initHudCollapse() {
  const stored = localStorage.getItem(HUD_COLLAPSE_STORAGE_KEY);
  const collapsed = stored === null
    ? window.innerWidth <= HUD_COLLAPSE_AUTO_WIDTH
    : stored === 'true';
  scoreboardCollapsed = collapsed;
  consoleCollapsed = collapsed;
  scoreboardBorrowed = false;
  consoleBorrowed = false;
  applyHudCollapse();
}

// HUDRenderer::setAlert and renderAlerts (HUDRenderer.cxx:398, :767). Three
// slots, each with its own clock, drawn large and centred near the top of the
// screen with slot 0 highest. A warning takes the warning colour. Upstream lets
// these sit over whatever is behind them, and so does bzo: an alert is short
// lived, and being readable matters more than what it briefly covers.
export const MAX_HUD_ALERTS = 3;
export const HUD_ALERT_WARNING_COLOR = '#ff5a4a';
const HUD_ALERT_COLOR = '#ffffff';
const hudAlerts = new Array(MAX_HUD_ALERTS).fill(null);

// A null or empty string clears the slot, which is what setAlert(i, NULL) does.
//
// `segments` is optional and works exactly as a chat line's does: `[{ text,
// color }]`, where a segment with no colour of its own takes the alert's. `text`
// is still the whole line as one string, so a renderer that ignores segments
// draws something correct. It is how an alert naming a player wears the same
// colours the scoreboard gives that player -- see formatPlayerLabel.
export function setHudAlert(index, text, durationSeconds, warning = false, segments = null) {
  const slot = Math.max(0, Math.min(MAX_HUD_ALERTS - 1, index | 0));
  if (!text) {
    hudAlerts[slot] = null;
    return;
  }
  hudAlerts[slot] = {
    text: String(text),
    warning: Boolean(warning),
    segments: Array.isArray(segments) && segments.length > 0 ? segments : null,
    expiresAt: performance.now() + durationSeconds * 1000,
  };
}

// Shared by the DOM HUD and the XR panel so the two never disagree about what is
// showing or for how long.
export function getActiveHudAlerts(now = performance.now()) {
  const active = [];
  for (let i = 0; i < MAX_HUD_ALERTS; i++) {
    const alert = hudAlerts[i];
    if (!alert) continue;
    if (alert.expiresAt <= now) {
      hudAlerts[i] = null;
      continue;
    }
    active.push({ text: alert.text, warning: alert.warning, segments: alert.segments });
  }
  return active;
}

export function getHudAlertColor(warning) {
  return warning ? HUD_ALERT_WARNING_COLOR : HUD_ALERT_COLOR;
}

// HUDRenderer::renderStatus (HUDRenderer.cxx:1016). Upstream prints this
// top-centre, on one line with the match clock and between the score in the
// top-left corner and the held flag's name in the top-right. bzo has already
// taken that line apart -- the clock moved into the scoreboard panel and the
// roaming label into `#roamStatus` -- and this is the piece of it that was
// still missing.
//
// It goes in the notices column with the alerts, which is the same top-centre
// place upstream draws it and the same place a flag pickup already appears.
// What it is not is one of the three alert slots: those carry events and each
// runs a timer, and this is a state. It has to last exactly as long as the
// tank is inside the wall, however long that is, and go the frame it leaves.
// A timed slot would either expire while the tank was still sealed or need
// re-arming every frame to fake it.
let firingStatusElement;
let lastFiringStatusText = '';

// Called every frame, so it compares before it writes: the HUD is affordable
// on a small machine because it does not touch the DOM for a value that has
// not changed.
export function updateFiringStatusHud(text) {
  if (firingStatusElement === undefined) {
    firingStatusElement = document.getElementById('firingStatus');
  }
  if (!firingStatusElement) return;
  const next = text || '';
  if (next === lastFiringStatusText) return;
  lastFiringStatusText = next;
  firingStatusElement.textContent = next;
  firingStatusElement.style.display = next ? 'block' : 'none';
}

let alertHudElement;
let lastAlertHudKey = '';

export function updateAlertHud(now = performance.now()) {
  if (alertHudElement === undefined) alertHudElement = document.getElementById('alertHud');
  if (!alertHudElement) return;
  const active = getActiveHudAlerts(now);
  // Rebuilding three lines every frame would thrash the DOM for text that
  // changes a few times a minute. The colours are part of the key as well as the
  // words: two alerts can read the same and be about differently coloured
  // players.
  const key = active.map((alert) => (
    `${alert.warning ? 'w' : 'n'}:${alert.segments
      ? alert.segments.map((segment) => `${segment.color || ''}\u0000${segment.text}`).join('\u0001')
      : alert.text}`
  )).join('\n');
  if (key === lastAlertHudKey) return;
  lastAlertHudKey = key;

  alertHudElement.replaceChildren();
  active.forEach((alert) => {
    const line = document.createElement('div');
    line.className = 'alertHudLine';
    line.style.color = getHudAlertColor(alert.warning);
    if (alert.segments) {
      // A segment with no colour inherits the line's, which is the alert's own,
      // exactly as a chat line's segments inherit the kind's.
      alert.segments.forEach((segment) => {
        const span = document.createElement('span');
        span.textContent = segment.text;
        if (segment.color) span.style.color = colorToCSS(segment.color);
        line.appendChild(span);
      });
    } else {
      line.textContent = alert.text;
    }
    alertHudElement.appendChild(line);
  });
}

// HUDRenderer::setFlagHelp and the flag help block of HUDRenderer::render
// (HUDRenderer.cxx:478, :1782): what the flag you are carrying does, said under
// the targeting box for a minute after it changed hands. Upstream sets this
// from updateFlag (playing.cxx:1459), which runs on every change of the local
// tank's flag -- putting one down included, and there it is Flags::Null's empty
// help string that clears the text rather than any separate call.
//
// Kept beside the alerts because it is the same kind of thing: one piece of
// text with a clock, read by the DOM HUD and by the XR panel, so the two can
// never disagree about what is showing or for how long.
export const FLAG_HELP_SECONDS = 60;
let flagHelp = null;

export function setFlagHelp(text, durationSeconds = FLAG_HELP_SECONDS) {
  if (!text) {
    flagHelp = null;
    return;
  }
  flagHelp = {
    text: String(text),
    expiresAt: performance.now() + durationSeconds * 1000,
  };
}

export function getActiveFlagHelp(now = performance.now()) {
  if (!flagHelp) return '';
  if (flagHelp.expiresAt <= now) {
    flagHelp = null;
    return '';
  }
  return flagHelp.text;
}

let flagHelpElement;
let lastFlagHelpText = '';

// The browser wraps this one: the element is 75% of the viewport wide, which is
// the width makeHelpString measures against, so the lines break where upstream
// breaks them without measuring anything here. Writing it only when the text
// changes keeps a minute of the same sentence from touching the DOM every
// frame.
export function updateFlagHelpHud(now = performance.now()) {
  if (flagHelpElement === undefined) flagHelpElement = document.getElementById('flagHelp');
  if (!flagHelpElement) return;
  const text = getActiveFlagHelp(now);
  if (text === lastFlagHelpText) return;
  lastFlagHelpText = text;
  flagHelpElement.textContent = text;
}

// Update HUD button states
export function updateHudButtons({
  mouseBtn,
  mouseControlEnabled,
  mouseAvailable = true,
  mouseUnavailableTitle = '',
  debugBtn,
  debugEnabled,
  fullscreenBtn,
  fullscreenAvailable = true,
  cameraBtn,
  cameraMode,
}) {
  // A row that cannot steer goes dead rather than inert: it stays on the menu,
  // reads Unavailable, and the focus walks past it. Same as the rows gated on
  // what the renderer can draw.
  if (mouseBtn) mouseBtn.disabled = !mouseAvailable;
  setActive(mouseBtn, mouseControlEnabled, t('Disable Mouse Steering (Shift+M)'), t('Enable Mouse Steering (Shift+M)'));
  if (mouseBtn && !mouseAvailable && mouseUnavailableTitle) mouseBtn.title = mouseUnavailableTitle;
  // The motion box wears the mode, set from here because this is what every
  // change to the mode already goes through.
  document.getElementById('controlBox')?.classList.toggle('keyboard-mode', !mouseControlEnabled);
  setActive(debugBtn, debugEnabled, t('Hide Debug HUD (`)'), t('Show Debug HUD (`)'));
  if (fullscreenBtn) fullscreenBtn.disabled = !fullscreenAvailable;
  setActive(fullscreenBtn, document.fullscreenElement, t('Exit Fullscreen (Shift+F)'), t('Toggle Fullscreen (Shift+F)'));
  if (cameraBtn) {
    // While roaming this arrives already spelled as a view name, because an
    // observer's camera modes are the roaming views rather than these three.
    const CAMERA_MODE_LABELS = {
      'first-person': N_('First Person'),
      'third-person': N_('Third Person'),
      overview: N_('Overview'),
    };
    let camTitle = t('Toggle Camera View (C)');
    if (typeof cameraMode !== 'undefined') {
      const mode = CAMERA_MODE_LABELS[cameraMode] ? t(CAMERA_MODE_LABELS[cameraMode]) : cameraMode;
      camTitle = t('Camera: {mode} (C)', { mode });
    }
    cameraBtn.title = camTitle;
  }
}

// Toggle debug HUD
export function toggleDebugHud({ debugEnabled, setDebugEnabled, updateHudButtons, showMessage, updateDebugDisplay, getDebugState }) {
  // The panel is shown or hidden first: anything reacting to the new state --
  // the chat layout that keeps clear of it, for one -- reads the panel itself,
  // and would otherwise see the state it had before this toggle.
  const debugHud = document.getElementById('debugHud');
  if (debugHud) debugHud.style.display = !debugEnabled ? 'block' : 'none';
  setDebugEnabled(!debugEnabled);
  localStorage.setItem('debugEnabled', (!debugEnabled).toString());
  if (!debugEnabled && !window.debugUpdateInterval) {
    window.debugUpdateInterval = setInterval(() => updateDebugDisplay(getDebugState()), 500);
  } else if (debugEnabled && window.debugUpdateInterval) {
    clearInterval(window.debugUpdateInterval);
    window.debugUpdateInterval = null;
  }
  updateHudButtons();
  showMessage(!debugEnabled ? t('Debug Mode: ON') : t('Debug Mode: OFF'));
}

// Formats world time (0-23999 ticks) as HH:MM. Minecraft: 0 = 6:00, 6000 = noon.
function formatWorldTime(worldTime) {
  if (typeof worldTime !== 'number') return '';
  const ticks = worldTime % 24000;
  const totalMinutes = Math.floor((ticks / 1000) * 60); // 1000 ticks = 1 hour
  let hours = Math.floor(totalMinutes / 60) + 6; // 0 ticks = 6:00
  if (hours >= 24) hours -= 24;
  const minutes = totalMinutes % 60;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

// Triangle counts run to the millions, and a row that wraps is a row nobody
// reads on a phone.
function formatCount(value) {
  if (!Number.isFinite(value)) return '';
  if (value < 10000) return String(value);
  if (value < 10000000) return `${(value / 1000).toFixed(1)}k`;
  return `${(value / 1000000).toFixed(1)}M`;
}

// For text another player or the server chose, which the debug HUD builds
// into innerHTML.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

// Updates the debug HUD with current stats
export function updateDebugDisplay({
  fps,
  latency,
  packetsSent,
  packetsReceived,
  sentBps,
  receivedBps,
  playerX,
  playerY,
  playerZ,
  azimuth,
  myTank,
  cameraMode,
  OBSTACLES,
  clouds,
  latestOrientation,
  worldTime,
  gamepadConnected,
  gamepadInfo,
  renderStats,
  framePhases,
  voice,
  heldKeys
}) {
  const debugContent = document.getElementById('debugContent');
  if (!debugContent) return;

  let html = '<div style="margin-bottom: 10px; font-weight: bold;">PLAYER STATUS:</div>';
  if (typeof latency !== 'undefined') {
    html += `<div><span class="label">FPS/Ping:</span><span class="value">${fps?.toFixed(1) ?? ''}/${Math.round(latency)} ms</span></div>`;
  }
  html += `<div><span class="label">Bytes Sent/Recv/s:</span><span class="value">${sentBps ?? ''}/${receivedBps ?? ''}</span></div>`;
  if (myTank && myTank.userData) {
    html += `<div><span class="label">Linear/Angular:</span><span class="value">${myTank.userData.forwardSpeed?.toFixed(2) ?? '0'}u/${myTank.userData.rotationSpeed?.toFixed(2) ?? '0'}rad</span></div>`;
    if (myTank.userData.verticalSpeed !== undefined) {
      html += `<div><span class="label">Vertical:</span><span class="value">${myTank.userData.verticalSpeed.toFixed(2)} u/s</span></div>`;
    }
    html += `<div><span class="label">Position:</span><span class="value">(${playerX?.toFixed(1) ?? ''}, ${playerY?.toFixed(1) ?? ''}, ${playerZ?.toFixed(1) ?? ''})</span></div>`;
    html += `<div><span class="label">Azimuth:</span><span class="value">${azimuth?.toFixed(2) ?? ''} rad</span></div>`;
  }
  html += `<div><span class="label">Camera:</span><span class="value">${cameraMode ?? ''}</span></div>`;
  html += `<div><span class="label">Obs/Clouds:</span><span class="value">${OBSTACLES?.length ?? ''}/${clouds?.length ?? ''}</span></div>`;

  // #146. Two rows: what the browser is delivering right now, and the most it
  // has ever delivered at once. The peak is the one that answers the question,
  // because the combination that fails is exactly the one a player cannot hold
  // and read at the same time. `` ` `` clears it for the next attempt.
  if (heldKeys) {
    const codes = (list) => (list.length
      ? list.map((code) => code.replace(/[^A-Za-z0-9]/g, '')).join(' ')
      : 'none');
    html += `<div><span class="label">Keys Held:</span><span class="value">${heldKeys.held.length} ${codes(heldKeys.held)}</span></div>`;
    html += `<div><span class="label">Keys Peak:</span><span class="value">${heldKeys.peak} ${codes(heldKeys.peakCodes)}</span></div>`;
  }
  if (renderStats) {
    html += `<div><span class="label">Draws/Tris:</span><span class="value">${formatCount(renderStats.calls)}/${formatCount(renderStats.triangles)}</span></div>`;
    // The window in brackets is what the program count did over the last
    // second. A moving count is a recompile, not a bigger scene.
    const programs = renderStats.programsWindow
      ? `${formatCount(renderStats.programs)} [${renderStats.programsWindow}]`
      : formatCount(renderStats.programs);
    html += `<div><span class="label">Prog/Tex/Geo:</span><span class="value">${programs}/${formatCount(renderStats.textures)}/${formatCount(renderStats.geometries)}</span></div>`;
  }
  if (framePhases) {
    // Dearest phase first: the row is read to find what to attack.
    const ranked = Object.entries(framePhases)
      .filter(([, ms]) => ms > 0)
      .sort((left, right) => right[1] - left[1]);
    const total = ranked.reduce((sum, [, ms]) => sum + ms, 0);
    html += `<div><span class="label">Frame ms:</span><span class="value">${total.toFixed(1)}</span></div>`;
    ranked.forEach(([name, ms]) => {
      html += `<div><span class="label">&nbsp;&nbsp;${name}:</span><span class="value">${ms.toFixed(2)} ms</span></div>`;
    });
  }
  if (typeof worldTime !== 'undefined') {
    html += `<div><span class="label">World Time:</span><span class="value">${worldTime.toFixed(1)} (${formatWorldTime(worldTime)})</span></div>`;
  }

  // Voice is peer to peer, so a link can fail for one player and nobody else.
  // The per-peer row is the only place that shows up.
  if (voice) {
    const peers = voice.peers || [];
    const connected = peers.filter((peer) => peer.connected).length;
    const ducked = voice.ducked ? ', game ducked' : '';
    html += `<div><span class="label">Voice:</span><span class="value">${voice.channel}, mic ${voice.transmitting ? 'on' : 'off'}${ducked}</span></div>`;
    html += `<div><span class="label">Voice Peers:</span><span class="value">${connected}/${peers.length} connected</span></div>`;
    peers.forEach((peer) => {
      const sending = peer.sending ? 'sending' : 'not sending';
      const audio = peer.audio ? 'audio' : 'no audio';
      const mic = peer.mic ? ', mic' : '';
      html += `<div><span class="label">&nbsp;&nbsp;${escapeHtml(peer.label)}:</span><span class="value">${peer.state}, ${sending}, ${audio}, ${peer.playback}${mic}</span></div>`;
    });
  }

  if (latestOrientation && latestOrientation.status) {
    html += `<div><span class="label">Orientation Status:</span><span class="value">${latestOrientation.status}</span></div>`;
    if (latestOrientation.alpha !== null && latestOrientation.beta !== null && latestOrientation.gamma !== null) {
      html += `<div><span class="label">Orientation α:</span><span class="value">${latestOrientation.alpha.toFixed(1)}</span></div>`;
      html += `<div><span class="label">Orientation β:</span><span class="value">${latestOrientation.beta.toFixed(1)}</span></div>`;
      html += `<div><span class="label">Orientation γ:</span><span class="value">${latestOrientation.gamma.toFixed(1)}</span></div>`;
    }
  }

  // Gamepad info
  if (gamepadConnected && gamepadInfo) {
    html += `<div><span class="label">Gamepad:</span><span class="value">Connected</span></div>`;
    html += `<div><span class="label">Gamepad ID:</span><span class="value">${gamepadInfo.id.substring(0, 30)}...</span></div>`;
    html += `<div><span class="label">Mapping:</span><span class="value">${gamepadInfo.mapping || 'unknown'}</span></div>`;
    html += `<div><span class="label">Buttons/Axes:</span><span class="value">${gamepadInfo.buttons}/${gamepadInfo.axes}</span></div>`;
  } else {
    html += `<div><span class="label">Gamepad:</span><span class="value">Not connected</span></div>`;
  }

  // Packets sent/received
  if (packetsSent) {
    html += '<div style="margin: 10px 0; border-top: 1px solid #444; padding-top: 10px; font-weight: bold;">PACKETS SENT:</div>';
    const sentTypes = Array.from(packetsSent.entries()).sort((a, b) => b[1] - a[1]);
    sentTypes.forEach(([type, count]) => {
      html += `<div><span class="label">${type}:</span><span class="value">${count}</span></div>`;
    });
  }
  if (packetsReceived) {
    html += '<div style="margin: 10px 0; border-top: 1px solid #444; padding-top: 10px; font-weight: bold;">PACKETS RECEIVED:</div>';
    const receivedTypes = Array.from(packetsReceived.entries()).sort((a, b) => b[1] - a[1]);
    receivedTypes.forEach(([type, count]) => {
      html += `<div><span class="label">${escapeHtml(type)}:</span><span class="value">${count}</span></div>`;
    });
  }
  debugContent.innerHTML = html;
}

// What a row on the team board calls its team: the colour and nothing else.
// `PLAYER_TEAM_LABELS` says "Red Team", which is right in the entry dialog and
// in a chat target where a bare colour would not say what it was -- but every
// row here is a team and the heading above them says so, so the word is the
// same on every row and tells a reader nothing. Upstream names them not at all
// and relies on the row's colour; a colour word is what survives a player who
// cannot see the difference.
const TEAM_SCORE_LABELS = Object.freeze({
  [PLAYER_TEAM.RED]: N_('Red'),
  [PLAYER_TEAM.GREEN]: N_('Green'),
  [PLAYER_TEAM.BLUE]: N_('Blue'),
  [PLAYER_TEAM.PURPLE]: N_('Purple'),
});

// Updates the scoreboard with current player stats
// ScoreboardRenderer::renderTeamScores. A team's score is its wins minus its
// losses, rows sort by it, and a team with nobody on it is left out.
export function getTeamScoreRows(teamScores) {
  return (teamScores || [])
    .filter((entry) => entry && entry.size > 0 && isColorTeam(entry.team))
    .map((entry) => ({
      ...entry,
      label: t(TEAM_SCORE_LABELS[entry.team] || PLAYER_TEAM_LABELS[entry.team] || entry.team),
      score: entry.wins - entry.losses,
    }))
    .sort((a, b) => b.score - a.score);
}

// The same contents bzfs shows: score, the wins and losses behind it, and the
// number of players on the team.
export function formatTeamScore(row) {
  return `${row.score} (${row.wins}-${row.losses}) ${row.size}`;
}

// HUDRenderer.cxx:975: H:MM:SS once past an hour, otherwise M:SS, with no
// leading zero on the leftmost unit. `-1` (upstream's paused value) and `null`
// (no clock configured) both blank rather than print a number -- upstream
// reserves several negative timer values the same way to mean "show nothing".
export function formatMatchClock(seconds) {
  if (seconds === null || seconds === undefined || seconds < 0) return null;
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function updateMatchClock(timeLeft, gameOver) {
  const el = document.getElementById('matchClock');
  if (!el) return;
  // No clock configured and no game to be over is the one case with nothing
  // to show -- a score limit can end a clockless match too (`scoreOver` sets
  // `gameOver` without ever setting a `timeLeft`), and that still belongs on
  // the board.
  if ((timeLeft === null || timeLeft === undefined) && !gameOver) {
    el.classList.add('matchClockHidden');
    return;
  }
  el.classList.remove('matchClockHidden');
  // The board keeps saying so after the transient alert times out, until the
  // next /countdown's timeUpdate clears it.
  el.textContent = gameOver ? t('GAME OVER') : (formatMatchClock(timeLeft) || '');
}

function updateTeamScoreboard(rows) {
  const container = document.getElementById('teamScoreboard');
  if (!container) return;
  container.innerHTML = '';
  container.classList.toggle('teamScoreboardEmpty', rows.length === 0);
  if (!rows.length) return;

  const header = document.createElement('div');
  header.className = 'teamScoreHeader';
  const headerName = document.createElement('span');
  headerName.className = 'scoreboardName';
  headerName.textContent = t('Teams');
  const headerStats = document.createElement('span');
  headerStats.className = 'scoreboardStats';
  headerStats.textContent = t('Score (W-L) Size');
  header.appendChild(headerName);
  header.appendChild(headerStats);
  container.appendChild(header);

  rows.forEach((row) => {
    const entry = document.createElement('div');
    entry.className = 'scoreboardEntry teamScoreEntry';
    // The radar's colour table, not the tank one -- for the radar's own
    // reason. `Team::radarColor` lifts red, green and purple so a team reads
    // against a dark panel (Team.cxx:30), and this panel is as dark as that
    // one: purple in its tank colour is very nearly unreadable here. A base's
    // square on the radar is drawn from this table too, so a team's row and
    // its base now say the same colour.
    entry.style.color = colorToCSS(getPlayerTeamRadarColor(row.team));

    const nameSpan = document.createElement('span');
    nameSpan.className = 'scoreboardName';
    nameSpan.textContent = row.label;

    const statsSpan = document.createElement('span');
    statsSpan.className = 'scoreboardStats';
    statsSpan.textContent = formatTeamScore(row);

    entry.appendChild(nameSpan);
    entry.appendChild(statsSpan);
    container.appendChild(entry);
  });
}

// Observers last, as `ScoreboardRenderer::newSortedList` puts them under
// `obsLast`: they score for nobody, so ranking them among the players says
// something untrue. Then by (wins - losses) descending, then wins descending,
// then losses ascending, then connectDate ascending (oldest first).
//
// Exported because roaming follows the leader when it has no explicit target,
// and upstream reads that off the scoreboard's own order
// (`ScoreboardRenderer::getLeader`) -- two orderings would let the tracked
// player and the top row disagree.
// Players, then observers, then a replay's live viewers: the recording's own
// observers belong to the game being played back, and the viewers do not.
function scoreboardGroup(row) {
  if (!row.isObserver) return 0;
  return row.watching ? 2 : 1;
}

export function compareScoreboardPlayers(a, b) {
  const group = scoreboardGroup(a) - scoreboardGroup(b);
  if (group !== 0) return group;
  // newSortedList's default case (ScoreboardRenderer.cxx:1003) sorts by
  // `getRabbitScore()` rather than `getScore()` on a Rabbit Chase world, so the
  // board is ordered by who is next in line for the rabbit rather than by wins
  // minus losses. The two agree often enough to hide the difference and then
  // disagree: a player with no record at all ranks 0.5, above anyone whose rate
  // is worse than even however far ahead they are on kills.
  //
  // `rank` is only set on a Rabbit Chase world, so this test is also the
  // `allowRabbit()` that upstream asks -- and it is asked here rather than
  // passed in so that every surface that orders players, the roaming leader
  // included, cannot order them differently.
  if (typeof a.rank === 'number' && typeof b.rank === 'number' && a.rank !== b.rank) {
    return b.rank - a.rank;
  }
  const aScore = (a.wins || 0) - (a.losses || 0);
  const bScore = (b.wins || 0) - (b.losses || 0);
  if (bScore !== aScore) return bScore - aScore;
  if ((b.wins || 0) !== (a.wins || 0)) return b.wins - a.wins;
  if ((a.losses || 0) !== (b.losses || 0)) return (a.losses || 0) - (b.losses || 0);
  return a.connectDate - b.connectDate;
}

// The authentication indicator, `ScoreboardRenderer.cxx:712`. Upstream builds it
// as a field of its own beside the callsign rather than as part of the name, in
// cyan, and picks exactly one character: `@` for an admin, else `+` for a player
// who authenticated this session, else `-` for a registered callsign that did
// not, else nothing at all.
//
// bzo reaches two of the three. It learns nothing about a callsign unless a
// token verifies, and a verified token means registered as well, so `-` has no
// state to describe here -- which is also why a name may not begin with one.
export const SCOREBOARD_STATUS_COLOR = 0x00ffff;

// getRabbitScore() is `rabbitRank(...) * 100` truncated to a short, and upstream
// prints it `%2d%%`.
export function formatRabbitRank(rank) {
  return `${Math.trunc(rank * 100)}%`;
}

// The score columns as a row draws them, or an empty string for an observer --
// upstream wraps both columns in `if (player->getTeam() != ObserverTeam)`
// (ScoreboardRenderer.cxx:829) and draws the callsign alone. Shared so the flat
// board and the headset's cannot show a different set of columns.
// What the stats column is called. Upstream keeps the rank inside a column it
// labels only "Score" (`scoreLabel`, ScoreboardRenderer.cxx:36) and never names
// the rank at all, which leaves a reader to guess what the percentage in front of
// their kills is. bzo names it, because an unlabelled column is a question rather
// than an answer.
// `abbreviated` is the headset's, where the panel is a few hundred pixels wide
// and the long labels would crowd the names they sit over.
export function getScoreboardStatsHeader(rabbitChase = false, abbreviated = false) {
  const score = abbreviated ? t('K-D') : t('Kills-Deaths');
  return rabbitChase ? t('Rank {score}', { score }) : score;
}

// Which columns a surface draws, and what each one is called. One list, read by
// the flat board, the headset panel and the header row alike, so a column
// cannot appear in one place under a name another place never uses.
//
// Upstream draws three columns -- `Score`, ` Kills` and `Player`
// (ScoreboardRenderer.cxx:36-41) -- and packs the rank, the score, the record
// and the team-kill bracket into the first as one printf. bzo splits them so
// each can carry its own label, because an unlabelled number is a question
// rather than an answer.
//
// `width` is what the flat board reserves for the cell, in `ch`, so a column
// tracks the HUD's font rather than a pixel count that would stop fitting the
// moment the font changed. It is sized to the *label* on a wide board and to
// the value on a narrow one, which is why there are two.
export const SCOREBOARD_COLUMNS = Object.freeze([
  // Upstream shows the slot number only to an admin or a player holding
  // `playerList` (ScoreboardRenderer.cxx:734). bzo shows it to everyone: a
  // player id is already in every roster message a browser's dev tools can
  // read, so hiding it on screen buys nothing and costs the one column that
  // makes "kick 3" and "watch 3" say the same thing to everybody.
  Object.freeze({ id: 'number', label: '#', short: '#', width: 3, narrowWidth: 3, align: 'right' }),
  // What the player is playing on, one letter the server decides
  // (server/client-type.cjs, issue #185), then its UDP (`link`, #189): a
  // BZFlag client's `u` or `+`, as `/playerlist`'s ` udp` and ` udp+`; a
  // browser's `h` (WebTransport), `r` (WebRTC) or `t` (WebRTC through
  // TURN), `+` once both ways. bzo's
  // own; upstream has no such column. Beside the number, where it is read at
  // a glance, on every tier.
  Object.freeze({ id: 'type', label: 'T', short: 'T', width: 3, narrowWidth: 3, align: 'left' }),
  // bzo's own, with no upstream counterpart. A callsign can change between
  // sessions and a BZID cannot, so it is what an admin needs to ban or trust
  // an account rather than a name -- and it is the same number the list-server
  // account page already shows them. Admin-only, enforced on the server: a
  // non-admin's roster never carries the field at all.
  Object.freeze({ id: 'bzid', label: 'BZID', short: 'BZID', width: 7, narrowWidth: 7, align: 'right' }),
  // Each tank's speed across the ground, conveyor push included, where upstream
  // draws it: in front of the callsign (`ScoreboardRenderer.cxx:742`). Drawn
  // for an observer, as upstream draws it while roaming with Extended Observer
  // Info on, and for everyone on a world that sets `_showVelocities`. Whole
  // numbers, and refreshed in place (`updateScoreboardSpeeds`), not by a
  // rebuild.
  Object.freeze({ id: 'speed', label: N_('Speed'), short: N_('Spd'), width: 5, narrowWidth: 4, align: 'right' }),
  Object.freeze({ id: 'player', label: N_('Player'), short: N_('Player'), width: 0, narrowWidth: 0, align: 'left' }),
  // `getScore()` is `wins - losses` (Player.h:486), the number upstream puts
  // in front of the record and sorts the board by. bzo sorted by it already
  // and never showed it.
  Object.freeze({ id: 'score', label: N_('Score'), short: N_('Score'), width: 5, narrowWidth: 5, align: 'right' }),
  Object.freeze({ id: 'record', label: N_('Kills-Deaths'), short: N_('K-D'), width: 12, narrowWidth: 7, align: 'right' }),
  // Upstream's second column, the head-to-head record against me. The first
  // thing a narrow board gives up, because it is the only one here bzo added
  // on top of upstream's own (issue #65).
  Object.freeze({ id: 'tally', label: N_('1v1'), short: N_('1v1'), width: 7, narrowWidth: 7, align: 'right' }),
]);

// What each `T` letter stands for, for the hover text. The letters are the
// server's (server/client-type.cjs).
export const SCOREBOARD_CLIENT_TYPE_NAMES = Object.freeze({
  d: N_('desktop'),
  m: N_('mobile'),
  v: N_('VR headset'),
  b: N_('BZFlag client'),
  r: N_('robot'),
  s: N_('server bot'),
});

// And what follows it.
const SCOREBOARD_LINK_NAMES = Object.freeze({
  u: N_('UDP in'),
  '+': N_('UDP both ways'),
  r: 'WebRTC',
  'r+': N_('WebRTC both ways'),
  t: N_('WebRTC through TURN'),
  't+': N_('WebRTC through TURN both ways'),
  h: 'WebTransport',
  'h+': N_('WebTransport both ways'),
});

// How much room the surface has, which is the only thing that decides what it
// draws. Three tiers rather than a width in pixels, so the flat board and the
// headset panel pick from the same short list instead of each inventing its
// own cutoff.
export const SCOREBOARD_TIER = Object.freeze({
  // Everything. `#mainhud` sizes to its content above 900px, so an extra
  // column widens the panel and costs the names nothing.
  WIDE: 'wide',
  // The panel is clamped to `35vw` and cannot grow, so the columns that are
  // widest per unit of information go: the BZID an admin can read on a bigger
  // screen, and the head-to-head tally. The headset panel is this tier too --
  // a few hundred pixels, fixed.
  MEDIUM: 'medium',
  // A phone. The record goes as well, because `Score` is what the board is
  // sorted by and says the same thing in a third of the width; upstream draws
  // both because it has a whole screen to draw them on.
  NARROW: 'narrow',
});

export function getScoreboardColumns({ tier = SCOREBOARD_TIER.WIDE, isAdmin = false, showSpeeds = false } = {}) {
  const wide = tier === SCOREBOARD_TIER.WIDE;
  const narrow = tier === SCOREBOARD_TIER.NARROW;
  return SCOREBOARD_COLUMNS.filter((column) => {
    if (column.id === 'bzid') return isAdmin && wide;
    if (column.id === 'speed') return showSpeeds;
    if (column.id === 'tally') return wide;
    if (column.id === 'record') return !narrow;
    return true;
  });
}

// The width and label a column takes at a given tier. Sized to the label where
// the label is the wider of the two, which is the whole reason a wide board can
// say `Kills-Deaths` and a narrow one says `K-D`.
export function getScoreboardColumnLabel(column, tier) {
  return t(tier === SCOREBOARD_TIER.WIDE ? column.label : column.short);
}

export function getScoreboardColumnWidth(column, tier) {
  return tier === SCOREBOARD_TIER.WIDE ? column.width : column.narrowWidth;
}

// The "Kills" column ScoreboardRenderer draws beside "Score"
// (drawPlayerScore, ScoreboardRenderer.cxx:692): `wins~losses` against this
// one opponent for every other row, or a self-destruct count for my own --
// upstream's tilde in place of the score column's hyphen is kept here so the
// two read as different things at a glance. Blank for an observer, same as
// the score column, and blank for an opponent I have no record against yet
// rather than a "0~0" that reads as information about a fight that never
// happened.
export function formatPersonalTally(player) {
  if (player.isObserver) return '';
  if (player.isCurrent) return player.selfKills > 0 ? t('{n} self', { n: player.selfKills }) : '';
  if (!player.localWins && !player.localLosses) return '';
  return `${player.localWins}~${player.localLosses}`;
}

// What one column says about one player. Every surface formats through this,
// so the flat board and the headset cannot round or punctuate a cell
// differently. An observer's are blank from `player` rightward -- upstream
// wraps both its columns in `if (player->getTeam() != ObserverTeam)`
// (ScoreboardRenderer.cxx:829) and draws the callsign alone, because a tank
// that cannot kill or die has no score rather than a score of zero.
export function formatScoreboardCell(player, columnId) {
  if (columnId === 'number') return String(player.id ?? '');
  if (columnId === 'type') return `${player.clientType || ''}${player.link || ''}`;
  if (columnId === 'bzid') return player.bzid ? String(player.bzid) : '';
  if (player.isObserver) return '';
  if (columnId === 'score') {
    const score = `${(player.wins || 0) - (player.losses || 0)}`;
    // Upstream puts the rank in front of the score, because the rank is what
    // the board is sorted by on a Rabbit Chase world and a column nobody can
    // see makes the order look arbitrary (ScoreboardRenderer.cxx:675).
    return typeof player.rank === 'number' ? `${formatRabbitRank(player.rank)} ${score}` : score;
  }
  if (columnId === 'record') {
    const record = `${player.wins || 0}-${player.losses || 0}`;
    // Upstream draws this bracket whenever the world has teams, at 0 or not
    // (ScoreboardRenderer.cxx:675-686). bzo draws it only once there is
    // something to say -- a zero is the expected state for almost every row,
    // not information.
    return player.tks > 0 ? `${record} [${player.tks}]` : record;
  }
  if (columnId === 'tally') return formatPersonalTally(player);
  return '';
}

// The columns right of the name as one string, for a surface that draws them
// as one: the headset panel measures a single right-aligned run rather than
// reserving a cell per column. Composed from the same list the flat board lays
// out, so the two cannot disagree about what is shown or how it reads.
export function formatScoreboardStats(player, options = {}) {
  if (player.isObserver) return '';
  return getScoreboardColumns(options)
    .filter((column) => column.id === 'score' || column.id === 'record' || column.id === 'tally')
    .map((column) => formatScoreboardCell(player, column.id))
    .filter((cell) => cell !== '')
    .join('  ');
}

// Rabbit Chase marks the rabbit's row so the scoreboard says who everyone is
// hunting. In the rabbit's own tank colour, which ties the row to the one tank
// in the world wearing a reserved colour. Upstream has no such mark; what it
// marks is the *hunted* row, which bzo now draws as well -- and in Rabbit Chase
// the two land on the same row, because the rabbit is hunted automatically.
// The heading over a replay's live viewers, on both boards.
export const SCOREBOARD_WATCHING_LABEL = N_('Watching');

// The label is read where it is drawn, so it is always the current language.
export const SCOREBOARD_RABBIT_MARK = Object.freeze({
  get label() { return t('(rabbit)'); },
  color: PLAYER_TEAM_COLORS[PLAYER_TEAM.RABBIT],
});

// One ring, in two states: a bullseye on a marked row, and a pulsating open ring
// on the row the cursor is over. Committing fills the ring in, which is the
// whole reason they are the same shape -- the cursor shows you the mark you are
// about to make rather than merely pointing at where it would go.
//
// Upstream writes `Hunt->` and `->` (`ScoreboardRenderer::drawPlayerScore`,
// ScoreboardRenderer.cxx:845-858), both in white, because its bitmap font has
// nothing else to draw with -- the same concession that makes a paused tank
// `[p]` there and an hourglass here. Glyphs say "target" and "not yet" without
// the word, and hand the six characters `Hunt->` was taking back to the
// callsign beside it.
//
// `○` U+25CB and `◎` U+25CE, which are a designed pair: same outer ring, same
// baseline, and the mark is the cursor with its centre filled. U+25CC, the
// dotted ring, is the trap -- it is the one of the three that Liberation Sans
// carries, so a browser that substitutes Liberation Sans for Arial draws the
// cursor from it and the bullseye from a fallback face, and the two come out
// visibly different sizes. Both of these fall through to the same fallback,
// which is what keeps them matched.
//
// `.scoreboardHunt` names a font stack for the same reason rather than
// inheriting the board's: which face answers for a glyph the body font lacks
// is the browser's choice, and the pair only reads as one ring in two states
// while both come from one face.
//
// Hunt cyan rather than upstream's white, and the same cyan the radar ring
// wears: every bzo row is already coloured for its player, so the mark is only
// legible in a colour that is not one of theirs -- and one colour across the two
// surfaces says the ring and the bullseye are the same fact.
//
// Upstream hides the cursor while add mode is on (`huntCursor && !huntAddMode`),
// which leaves `7` selecting a row nothing points at. bzo draws it in both
// modes: it is the only thing that says what fire is about to mark, and in add
// mode it is also what says which row fire would *un*mark.
export const SCOREBOARD_HUNT_LABEL = '\u25CE';
export const SCOREBOARD_HUNT_CURSOR_LABEL = '\u25CB';
export const SCOREBOARD_HUNT_COLOR = HUNT_MARKER_COLOR;

// ` *SEL*`, in pulsating yellow at the head of the board while the cursor is
// open (ScoreboardRenderer.cxx:482-487) -- the one thing that says the arrow
// keys are picking a row rather than driving.
export const SCOREBOARD_HUNT_SELECT_LABEL = ' *SEL*';
export const SCOREBOARD_HUNT_SELECT_COLOR = 0xffff00;

// What a row's hunt column says: the mark, the cursor, or nothing. One answer
// for every surface that draws it -- the flat board, the headset panel, and the
// Settings row that steps through players one at a time, where the shown player
// is always the cursor -- so none of them can disagree about which player is
// about to be marked.
//
// A marked row under the cursor reads as the mark, not the cursor: it is
// already what the cursor would make it. Which row the cursor is on is still
// said, by the pulse the cursor's own styling adds either way.
export function getScoreboardHuntLabel(player) {
  if (player.hunted) return SCOREBOARD_HUNT_LABEL;
  if (player.huntCursor) return SCOREBOARD_HUNT_CURSOR_LABEL;
  return '';
}

// A silenced player's row, and the silence cursor `K` opens on the same board
// (docs/controls-plan.md). Upstream's scoreboard marks neither; the speaker is
// the same emoji the mic and paused marks are, from the system's emoji font.
// The cursor shows it on an unsilenced row too, greyed, so the row Enter would
// silence is said before it is pressed.
export const SCOREBOARD_SILENCE_LABEL = '\u{1F507}';
export const SCOREBOARD_SILENCE_SELECT_LABEL = ' *SILENCE*';

export function getScoreboardSilenceLabel(player) {
  return player.silenced || player.silenceCursor ? SCOREBOARD_SILENCE_LABEL : '';
}

// The one place a player's name, the flag they carry and the Rabbit Chase mark
// are composed into a single string. The scoreboard draws the three as separate
// elements because it colours each one; anything writing a line of plain text --
// an Identify alert, a chat notice -- takes the same composition from here, so
// two surfaces cannot describe the same tank differently.
//
// Upstream's Identify writes `<callsign> (<Team>) with <Flag name>`
// (playing.cxx:4488). bzo names the team only where it says something: in Rabbit
// Chase, where `(rabbit)` is exactly upstream's `(Rabbit)`. Every bzo player has
// a colour of their own, so `(Rogue)` on every line of an OpenFFA server would
// be noise rather than information, and the flag keeps the scoreboard's
// abbreviation rather than upstream's full name for the same reason -- it is the
// form a player reads everywhere else in bzo.
export function formatPlayerLabel({
  name, nameColor = null, flag = null, mark = null, status = null,
}) {
  const segments = [];
  // Before the name and in cyan, which is where and how the scoreboard draws
  // it (`writePlayerLabel`) and where upstream draws it too.
  if (status) segments.push({ text: status, color: SCOREBOARD_STATUS_COLOR });
  segments.push({ text: String(name), color: nameColor });
  if (flag) segments.push({ text: `/${flag.label}`, color: flag.color });
  if (mark) segments.push({ text: ` ${mark.label}`, color: mark.color });
  return {
    text: segments.map((segment) => segment.text).join(''),
    segments,
  };
}

// The `(<Team>)` upstream puts after a callsign in a message (playing.cxx:4016
// and :4488), kept only where it says something a reader could not already see.
//
// A colour team names nothing: `describePlayer` already colours the name
// itself in that player's own shade, so `(Red)` beside an already-red name is
// the word "Player" before a quoted name, not information. The rabbit names
// itself, because it is the one thing in the world everybody is hunting, and
// no notice colours a name specifically to mean "the rabbit". Rogue, observer
// and hunter name nothing either, for the plainer reason that every bzo player
// has a colour of their own: `(Rogue)` on every line of an OpenFFA server
// would be noise, and in Rabbit Chase everyone who is not the rabbit is a
// hunter.
export function getPlayerTeamMark(team) {
  const normalized = normalizePlayerTeam(team);
  return isRabbitTeam(normalized) ? SCOREBOARD_RABBIT_MARK : null;
}

export function getPlayerStatusIndicator(state) {
  if (!state) return '';
  if (state.admin) return '@';
  if (state.verified) return '+';
  // Registered at bzflag.org, not logged in (ScoreboardRenderer.cxx:718).
  if (state.registered) return '-';
  return '';
}

// One shape for a player's name and the flag they carry, wherever it is written.
// Upstream builds a single string -- the callsign, then "/", then the flag's
// abbreviation, with the colour changing at the slash and no space anywhere
// (ScoreboardRenderer::drawPlayerScore) -- so the two sit tight here too and
// only the colour changes between them. Both the panel's title and every row go
// through this, which is what keeps them the same.
function writePlayerLabel(nameEl, flagEl, { name, nameColor, flag, status, statusEl } = {}) {
  if (statusEl) {
    statusEl.textContent = status || '';
    statusEl.style.color = colorToCSS(SCOREBOARD_STATUS_COLOR);
  }
  if (nameEl) {
    if (name !== undefined) nameEl.textContent = name;
    if (nameColor !== undefined) nameEl.style.color = nameColor ? colorToCSS(nameColor) : '';
  }
  if (flagEl) {
    flagEl.textContent = flag ? `/${flag.label}` : '';
    flagEl.style.color = flag ? colorToCSS(flag.color) : '';
  }
}

// One row per player, in scoreboard order, for however many surfaces draw the
// roster. The flat scoreboard and the headset's canvas panel both read these,
// so a player's colour, carried flag and place in the order cannot differ
// between them -- and gathering the inputs in one place is what stops a caller
// leaving one out and silently dropping a column.
//
// `getPlayerFlagLabel` is a lookup rather than something read here, because the
// flag list belongs to client.js. ScoreboardRenderer::drawPlayerScore puts the
// carried flag after the callsign, in the flag's own colour.
export function buildScoreboardRows({
  myPlayerId,
  myPlayerName,
  myTank,
  tanks,
  getPlayerFlagLabel = () => null,
  // Whether this world plays Rabbit Chase, which is upstream's `allowRabbit()`.
  // It changes what the board is sorted by and adds the rank column, and nothing
  // else on the row.
  rabbitChase = false,
  // The hunt, as `HuntState` in `hunt.mjs` holds it: the ids marked, and the id
  // the scoreboard cursor is over while it is open. Both arrive already decided
  // so the two boards mark the same rows.
  huntedIds = null,
  huntCursorId = null,
  // Silence, as client.js keeps it: whether a player is silenced, and the row
  // the silence cursor is on while it is open.
  isSilenced = () => false,
  silenceCursorId = null,
}) {
  const rows = [];
  const addRow = (id, name, state, isCurrent) => {
    if (!state) return;
    rows.push({
      id,
      name,
      wins: state.wins || 0,
      losses: state.losses || 0,
      tks: state.tks || 0,
      // Present only when the server decided this viewer may see it -- a
      // non-admin's roster never carries the field, so the column is empty
      // rather than withheld here.
      bzid: state.bzid ?? null,
      clientType: typeof state.clientType === 'string' ? state.clientType : '',
      link: typeof state.link === 'string' ? state.link : '',
      // The head-to-head record: my kills against this player and theirs
      // against me, tracked only for opponents (Player::localWins/
      // localLosses, playing.cxx:2556) -- and, on my own row, how many times
      // I've self-destructed (Player::selfKills), which is what upstream
      // shows there instead. See handlePlayerHit in client.js for where
      // these are kept.
      localWins: state.localWins || 0,
      localLosses: state.localLosses || 0,
      selfKills: state.selfKills || 0,
      // A player's own tagline, drawn beside the name the way upstream draws
      // it (`ScoreboardRenderer.cxx:766`). Only a proxied or watched server
      // sends one today -- bzo's own players have none -- so it is absent
      // rather than empty on this server's own board.
      motto: typeof state.motto === 'string' ? state.motto : '',
      paused: Boolean(state.paused),
      notResponding: Boolean(state.notResponding),
      micOn: Boolean(state.voiceMicEnabled),
      // Mic-on says the peer could be heard; this says voice.js's own read of
      // their track's audio energy says they are being heard right now.
      speaking: Boolean(state.voiceSpeaking),
      // No rank for an observer, on a Rabbit Chase world or any other. An
      // observer can never be anointed -- `canBeRabbit` refuses one outright --
      // so a rank would read as a place in a queue it cannot be picked from.
      // Upstream reaches the same answer by drawing no score column for an
      // observer at all (ScoreboardRenderer.cxx:829), the rank being part of
      // that column's string.
      rank: rabbitChase && !isObserverTeam(state.team)
        ? getPlayerRanking(state.wins || 0, state.losses || 0)
        : null,
      connectDate: state.connectDate ? new Date(state.connectDate) : new Date(0),
      color: state.color,
      flag: getPlayerFlagLabel(id),
      status: getPlayerStatusIndicator(state),
      rabbit: isRabbitTeam(state.team) ? SCOREBOARD_RABBIT_MARK : null,
      // Player::isHunted, and the cursor `renderScoreboard` draws over one row
      // while selecting.
      hunted: Boolean(huntedIds && huntedIds.has(id)),
      huntCursor: huntCursorId !== null && id === huntCursorId,
      silenced: !isCurrent && isSilenced(id),
      silenceCursor: silenceCursorId !== null && id === silenceCursorId,
      isObserver: isObserverTeam(state.team),
      // Watching a replay live, rather than in the recording (server.js's
      // `proxyPlayerRecord`). Always an observer too.
      watching: Boolean(state.watching) && isObserverTeam(state.team),
      isCurrent,
    });
  };

  if (myPlayerId && myTank) addRow(myPlayerId, myPlayerName, myTank.userData.playerState, true);
  tanks.forEach((tank, id) => {
    if (id === myPlayerId) return;
    addRow(id, tank.userData.playerState?.name || t('Player'), tank.userData.playerState, false);
  });

  rows.sort(compareScoreboardPlayers);
  // ScoreboardRenderer.cxx:562 drops a blank line in front of the first
  // observer. Sorting them last says where they are; the gap is what says they
  // are a separate group rather than the worst players on the board. Marked on
  // the row rather than measured by each renderer, so the flat board and the
  // headset's cannot disagree about where the break falls -- and not marked at
  // all when there is nobody above it to be separated from.
  const firstObserver = rows.findIndex((row) => row.isObserver);
  if (firstObserver > 0) rows[firstObserver].startsObservers = true;
  // A replay's live viewers are a group of their own, named because upstream
  // has nothing like it to borrow a blank line from. Named even at the top of
  // an empty board, since nobody above it is not the same as nobody recorded.
  const firstWatching = rows.findIndex((row) => row.watching);
  if (firstWatching !== -1) rows[firstWatching].startsWatching = true;
  return rows;
}

// One cell of the flat board, header or row alike, so a column's width and
// alignment are stated once and cannot drift between the two. The widths live
// on SCOREBOARD_COLUMNS in `ch`, which tracks the HUD's font size rather than
// a pixel count that would stop fitting the moment the font changed. The name
// column has no width: it takes what the others leave.
function makeScoreboardCell(column, tier) {
  const cell = document.createElement('span');
  cell.className = `scoreboardCell scoreboardCell-${column.id}`;
  const width = getScoreboardColumnWidth(column, tier);
  if (width) {
    // The width as well as the basis: Firefox sizes the panel from a row's
    // cells' widths and leaves the basis out, so with the basis alone the
    // panel came up short and the last column hung off its edge.
    cell.style.flex = `0 0 ${width}ch`;
    cell.style.width = `${width}ch`;
    cell.style.textAlign = column.align;
  }
  return cell;
}

// The header row, built from the same column list the rows are, so a column
// can never be drawn without its label or labelled without being drawn.
// Upstream labels three columns and leaves the rank, the score and the
// team-kill bracket unnamed inside them; bzo names every column it draws,
// short-form on a phone where the long labels would not fit.
function writeScoreboardHeader(columns, rabbitChase, tier, huntSelecting, silenceSelecting) {
  const header = document.getElementById('scoreboardHeader');
  if (!header) return;
  header.innerHTML = '';
  columns.forEach((column) => {
    const cell = makeScoreboardCell(column, tier);
    const label = getScoreboardColumnLabel(column, tier);
    // The rank rides inside the score column on a Rabbit Chase world, as
    // upstream draws it, so that is the one label the mode changes.
    cell.textContent = column.id === 'score' && rabbitChase ? t('Rank {score}', { score: label }) : label;
    if (column.id === 'type') {
      cell.title = Object.entries(SCOREBOARD_CLIENT_TYPE_NAMES)
        .map(([letter, name]) => `${letter} ${t(name)}`).join('\n');
    }
    // `*SEL*` rides the name column's heading, which is the only one with room
    // to lend it, and goes out the moment the cursor closes.
    if ((huntSelecting || silenceSelecting) && column.id === 'player') {
      const sel = document.createElement('span');
      sel.className = 'scoreboardHuntSel';
      sel.textContent = silenceSelecting ? SCOREBOARD_SILENCE_SELECT_LABEL : SCOREBOARD_HUNT_SELECT_LABEL;
      sel.style.color = colorToCSS(SCOREBOARD_HUNT_SELECT_COLOR);
      cell.appendChild(sel);
    }
    header.appendChild(cell);
  });
}

// A speed's colour against the tank's own top speed, as upstream colours it:
// grey stopped, white within it, yellow past it (`ScoreboardRenderer.cxx:
// 748-756`). Upstream meant red past one and a half times it, and paints yellow
// straight over the red; bzo shows the red. The top speed leaves out conveyors,
// as upstream's `getMaxSpeed` does, so a conveyor rider reads fast.
const SCOREBOARD_SPEED_STOPPED = 0.0001;
const SCOREBOARD_SPEED_BAD_FACTOR = 1.5;
const SCOREBOARD_SPEED_COLORS = Object.freeze({
  stopped: 0xbfbfbf,
  within: 0xffffff,
  over: 0xffff00,
  far: 0xff0000,
});

function getScoreboardSpeedColor(speed, maxSpeed) {
  if (speed < SCOREBOARD_SPEED_STOPPED) return SCOREBOARD_SPEED_COLORS.stopped;
  if (speed > maxSpeed * SCOREBOARD_SPEED_BAD_FACTOR) return SCOREBOARD_SPEED_COLORS.far;
  if (speed > maxSpeed) return SCOREBOARD_SPEED_COLORS.over;
  return SCOREBOARD_SPEED_COLORS.within;
}

// Rewrites every speed cell on the board from `getSpeed(id)`, which answers
// `{ speed, maxSpeed }` or null for a tank with none to show. In place, because
// a speed changes every frame and the board is otherwise rebuilt only when the
// roster does.
export function updateScoreboardSpeeds(getSpeed) {
  const list = document.getElementById('scoreboardList');
  if (!list) return;
  list.querySelectorAll('.scoreboardCell-speed[data-player-id]').forEach((cell) => {
    const reading = getSpeed(cell.dataset.playerId);
    const text = reading ? String(Math.round(reading.speed)) : '';
    if (cell.textContent !== text) cell.textContent = text;
    const color = reading ? colorToCSS(getScoreboardSpeedColor(reading.speed, reading.maxSpeed)) : '';
    if (cell.style.color !== color) cell.style.color = color;
  });
}

// The roster as the flat HUD draws it. Everything it needs arrives already
// assembled, so this decides only how the rows look -- see the model builder in
// `client.js`, which is the one entry point every repaint goes through.
// `mottoDispLen`'s own default upstream, which clamps 0..128 and ships at 32.
const SCOREBOARD_MOTTO_MAX = 32;

export function updateScoreboard({
  rows,
  teamRows,
  // Whether this world plays Rabbit Chase, which decides only what the stats
  // column is called -- the rows already carry their own rank or not.
  rabbitChase = false,
  // Whether the hunt cursor is open, which the header says with `*SEL*`. The
  // rows carry the cursor itself.
  huntSelecting = false,
  // Whether the silence cursor is open, said the same way with `*SILENCE*`.
  silenceSelecting = false,
  // Set while roaming: the id being watched, and the callback a row click
  // reports a new choice to. Absent for a playing tank, which leaves the rows
  // inert.
  roamTargetId = null,
  onSelectRoamTarget = null,
  // Whether this viewer is an admin, which decides only whether the BZID
  // column is offered. The server is what actually withholds the value, so a
  // client that lied here would draw an empty column.
  isAdmin = false,
  // Whether the speed column is drawn: an observer's board, or a world that
  // sets `_showVelocities`. Its cells are filled by `updateScoreboardSpeeds`.
  showSpeeds = false,
  // Seconds left on the match clock, extrapolated by the caller the same way
  // HUDRenderer does upstream; null with no clock configured, -1 while paused.
  timeLeft = null,
  gameOver = false,
}) {
  // A narrow viewport gives up columns rather than squeezing them: a small
  // screen's font is a far larger share of it, so the same six columns that
  // read cleanly on a desktop would leave no room for the names they describe.
  //
  // The cutoffs are the panel's own, not the rest of the layout's. Above 900px
  // `#mainhud` sizes to its content (styles.css), so a column widens the panel
  // and costs the names nothing; below it the panel is clamped to `35vw` and
  // cannot grow, so a column has to go instead. 600px is where `35vw` stops
  // leaving a name room at all.
  const tier = window.innerWidth > 900 ? SCOREBOARD_TIER.WIDE
    : window.innerWidth > 600 ? SCOREBOARD_TIER.MEDIUM
      : SCOREBOARD_TIER.NARROW;
  updateMatchClock(timeLeft, gameOver);
  updateTeamScoreboard(teamRows);
  const columns = getScoreboardColumns({ tier, isAdmin, showSpeeds });
  writeScoreboardHeader(columns, rabbitChase, tier, huntSelecting, silenceSelecting);
  const scoreboardList = document.getElementById('scoreboardList');
  if (!scoreboardList) return;
  // The roster scrolls now (styles.css), and every repaint rebuilds it from
  // nothing -- which empties it, and an empty element's `scrollTop` is 0. A
  // player reading the bottom of a full server's roster would be thrown back to
  // the top by the next score anybody anywhere scored. So the offset is carried
  // across the rebuild.
  const previousScrollTop = scoreboardList.scrollTop;
  scoreboardList.innerHTML = '';
  let huntCursorEntry = null;
  const playerData = rows;

  // The panel's title is the player's own name, and it now carries the colour
  // their tank is drawn in and the flag they are holding, in the same shape a
  // row uses. Both were otherwise readable only by finding your own row, and the
  // colour in particular is worth having to hand now that team mates are shaded
  // apart -- "which red am I" is a question the roster cannot answer at a
  // glance. The flag lives in its own element because the title's text is
  // written from several places and a child span would not survive them.
  const current = playerData.find((player) => player.isCurrent);
  writePlayerLabel(
    document.getElementById('playerName'),
    document.getElementById('playerFlag'),
    // The name is written from elsewhere; the colour, the flag and the `@` or
    // `+` of a signed-in player belong to this. The title carries the login
    // character for the same reason a row does: it is part of how a callsign
    // is written once there is one to write.
    {
      nameColor: current?.color ?? null,
      flag: current?.flag,
      status: current?.status ?? '',
      statusEl: document.getElementById('playerStatus'),
    },
  );

  // Create scoreboard entries
  playerData.forEach(player => {
    if (player.startsWatching) {
      const label = document.createElement('div');
      label.className = 'scoreboardGroupLabel';
      label.textContent = t(SCOREBOARD_WATCHING_LABEL);
      scoreboardList.appendChild(label);
    }
    const entry = document.createElement('div');
    // ScoreboardRenderer::drawRoamTarget marks the row the observer is watching.
    const isRoamTarget = player.id === roamTargetId;
    entry.className = 'scoreboardEntry'
      + (player.isCurrent ? ' current' : '')
      + (isRoamTarget ? ' roamTarget' : '')
      + (player.startsObservers ? ' startsObservers' : '');
    if (onSelectRoamTarget && !player.isCurrent) {
      // The one target gesture that works on a phone as well as a desktop.
      // Tapping the row already being watched releases back to the leader.
      entry.classList.add('selectable');
      entry.addEventListener('click', () => onSelectRoamTarget(isRoamTarget ? null : player.id));
    }
    if (player.color) {
      entry.style.color = colorToCSS(player.color);
    }
    if (player.huntCursor || player.silenceCursor) huntCursorEntry = entry;
    // Name and flag are one item, so the row's spacing pushes the score away
    // from the pair rather than the flag away from the name.
    const labelSpan = document.createElement('span');
    labelSpan.className = 'playerLabel';
    // Before the name and in cyan, which is where and how upstream draws it.
    // Its own element, so it is never part of the name it sits beside.
    const statusSpan = document.createElement('span');
    statusSpan.className = 'scoreboardStatus';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'scoreboardName';
    const flagSpan = document.createElement('span');
    flagSpan.className = 'scoreboardFlag';
    // The row already carries the player's colour; only the flag differs.
    writePlayerLabel(nameSpan, flagSpan, {
      name: player.name,
      flag: player.flag,
      status: player.status,
      statusEl: statusSpan,
    });
    // Upstream's own suffix for a paused tank is the plain text `[p]`
    // (ScoreboardRenderer.cxx:800-801), a concession to its fixed bitmap font.
    // bzo draws to a real DOM, so an hourglass reads as "paused" without
    // needing the bracket -- and comes out a natural gold/amber on every
    // platform's default emoji rendering, with no colour of bzo's own to keep
    // in sync with anything.
    const pausedSpan = document.createElement('span');
    pausedSpan.className = 'scoreboardPaused';
    // Not responding keeps upstream's own `[nr]` (ScoreboardRenderer.cxx:802):
    // it has no glyph that says it as plainly.
    pausedSpan.textContent = player.paused ? '⏳' : (player.notResponding ? '[nr]' : '');
    // Same reasoning as the paused hourglass: a real glyph rather than a `[m]`
    // bracket, for whether this player's microphone is currently on.
    const micSpan = document.createElement('span');
    micSpan.className = 'scoreboardMic';
    // Speaking gets its own glyph rather than just recoloring the mic one --
    // a colour-only difference would be lost on a colourblind viewer the same
    // way team colour alone would be.
    micSpan.textContent = player.speaking ? '\u{1F50A}' : player.micOn ? '\u{1F3A4}' : '';
    const silenceSpan = document.createElement('span');
    silenceSpan.className = 'scoreboardSilence'
      + (player.silenceCursor ? ' silenceCursor' : '')
      + (player.silenceCursor && !player.silenced ? ' silenceCandidate' : '');
    silenceSpan.textContent = getScoreboardSilenceLabel(player);
    // After the flag, so the pair upstream draws tight together stays tight and
    // the mark reads as something said about the row rather than part of a name.
    const rabbitSpan = document.createElement('span');
    rabbitSpan.className = 'scoreboardRabbit';
    rabbitSpan.textContent = player.rabbit ? player.rabbit.label : '';
    rabbitSpan.style.color = player.rabbit ? colorToCSS(player.rabbit.color) : '';
    // Last on the row, where upstream draws it: hard against the stats column,
    // pointing back at the name it belongs to.
    const huntSpan = document.createElement('span');
    huntSpan.className = 'scoreboardHunt' + (player.huntCursor ? ' huntCursor' : '');
    huntSpan.textContent = getScoreboardHuntLabel(player);
    huntSpan.style.color = colorToCSS(SCOREBOARD_HUNT_COLOR);
    // The tagline, where upstream puts it: in parentheses right after the
    // callsign, truncated so a long one cannot push the rest of the row off
    // (`ScoreboardRenderer.cxx:766`, which clamps to `mottoDispLen`). Dimmed,
    // because it is something the player wrote rather than something the game
    // decided, and empty for anyone who set none.
    const mottoSpan = document.createElement('span');
    mottoSpan.className = 'scoreboardMotto';
    mottoSpan.textContent = player.motto
      ? ` (${player.motto.length > SCOREBOARD_MOTTO_MAX
        ? `${player.motto.slice(0, SCOREBOARD_MOTTO_MAX)}…`
        : player.motto})`
      : '';
    labelSpan.append(
      statusSpan, nameSpan, mottoSpan, flagSpan, pausedSpan, micSpan, silenceSpan, rabbitSpan, huntSpan,
    );

    // One cell per column, in the header's order. The name column holds the
    // label assembled above; every other column asks `formatScoreboardCell`,
    // which is also what the headset panel asks, so no surface can punctuate a
    // number its own way.
    columns.forEach((column) => {
      const cell = makeScoreboardCell(column, tier);
      if (column.id === 'player') {
        cell.appendChild(labelSpan);
      } else if (column.id === 'speed') {
        // An observer has no tank to time.
        if (!player.isObserver) cell.dataset.playerId = String(player.id);
      } else {
        cell.textContent = formatScoreboardCell(player, column.id);
        if (column.id === 'type') {
          cell.title = [SCOREBOARD_CLIENT_TYPE_NAMES[player.clientType], SCOREBOARD_LINK_NAMES[player.link]]
            .filter(Boolean).map((name) => t(name)).join(', ');
        }
      }
      entry.appendChild(cell);
    });
    scoreboardList.appendChild(entry);
  });

  scoreboardList.scrollTop = previousScrollTop;

  // `U` walks the hunt cursor down a roster that is now taller than the box it
  // sits in, so the row it lands on can be below the fold. Moving a cursor to
  // somewhere the player cannot see is the same as not moving it, so the list
  // follows the cursor -- by the smallest amount that puts the row back inside,
  // which leaves the view alone whenever the cursor is already visible.
  //
  // Measured against the box rather than `offsetTop`: `#mainhud` is
  // `position: fixed`, so it, and not the list, is a row's `offsetParent`.
  // `scrollIntoView` is the other way to ask, but it is free to scroll every
  // scrollable ancestor including the page, and the page here is the game.
  if (huntCursorEntry) {
    const listRect = scoreboardList.getBoundingClientRect();
    const rowRect = huntCursorEntry.getBoundingClientRect();
    if (rowRect.top < listRect.top) {
      scoreboardList.scrollTop -= listRect.top - rowRect.top;
    } else if (rowRect.bottom > listRect.bottom) {
      scoreboardList.scrollTop += rowRect.bottom - listRect.bottom;
    }
  }
}

// HUDRenderer::addMarker and the block that draws the markers
// (HUDRenderer.cxx:1531). A marker rides the heading tape: a diamond standing on
// the tape where its bearing falls inside the visible span, or an arrow pinned
// to whichever edge it is past. Upstream puts those edge arrows just outside the
// tape, inside a scissor that gives it the room; bzo's canvas is exactly as wide
// as the tape, so they point outward from inside the edge instead.
const HUD_MARKER_SIZE = 8;

function drawHeadingMarkers(ctx, markers, { barWidth, barBottom, pxPerDeg, halfSpanDeg }) {
  const half = HUD_MARKER_SIZE / 2;
  markers.forEach((marker) => {
    ctx.fillStyle = marker.color;
    ctx.beginPath();
    if (Math.abs(marker.relDeg) <= halfSpanDeg) {
      // The tape runs with greater headings to the left, so a marker does too.
      const px = (barWidth / 2) - (marker.relDeg * pxPerDeg);
      ctx.moveTo(px, barBottom);
      ctx.lineTo(px + half, barBottom - half);
      ctx.lineTo(px, barBottom - HUD_MARKER_SIZE);
      ctx.lineTo(px - half, barBottom - half);
    } else if (marker.relDeg > 0) {
      ctx.moveTo(half, barBottom);
      ctx.lineTo(half, barBottom - HUD_MARKER_SIZE);
      ctx.lineTo(0, barBottom - half);
    } else {
      ctx.moveTo(barWidth - half, barBottom);
      ctx.lineTo(barWidth - half, barBottom - HUD_MARKER_SIZE);
      ctx.lineTo(barWidth, barBottom - half);
    }
    ctx.closePath();
    ctx.fill();
  });
}

// Where each marker's bearing falls relative to the middle of the tape, wrapped
// to the nearer way round. Computed before the redraw check so a marker that has
// moved forces one.
function resolveHeadingMarkers(markers, centerDeg) {
  return markers.map((marker) => {
    let relDeg = (((marker.azimuth - (Math.PI / 2)) * 180 / Math.PI) % 360) - centerDeg;
    while (relDeg > 180) relDeg -= 360;
    while (relDeg <= -180) relDeg += 360;
    return { relDeg, color: marker.color };
  });
}

// Draws a degree bar above the control box
// `azimuth` and each marker's are upstream's, counter-clockwise from east; the
// tape reads as it always has, 0 north and 90 west.
export function updateDegreeBar({ myTank, azimuth, markers = [] }) {
  const playerRotation = (azimuth || 0) - (Math.PI / 2);
  const hud = getHudCanvasContext(degreeBarRenderState, 'degreeBar');
  if (!hud || !hud.controlBox || !myTank) return;
  const { canvas: degreeBar, controlBox, ctx } = hud;
  const barRect = degreeBar.getBoundingClientRect();
  const barWidth = Math.round(barRect.width);
  const barHeight = Math.round(barRect.height);
  if (!barWidth || !barHeight) return;
  const dpr = window.devicePixelRatio || 1;
  const resized = resizeHudCanvasIfNeeded(degreeBarRenderState, degreeBar, barWidth, barHeight, dpr);
  // Align bottom of degreeBar to top of controlBox
  const topPx = Math.round(controlBox.getBoundingClientRect().top - barHeight + 1);
  if (degreeBarRenderState.topPx !== topPx) {
    degreeBar.style.top = `${topPx}px`;
    degreeBarRenderState.topPx = topPx;
  }

  // Get controlBox border color for bar/labels
  let barColor = '#4CAF50';
  let labelColor = '#4CAF50';
  const style = window.getComputedStyle(controlBox);
  const borderColor = style.borderColor;
  barColor = borderColor;
  labelColor = borderColor;
  if (controlBox.classList.contains('keyboard-mode')) {
    barColor = 'rgba(255, 152, 0, 0.6)';
    labelColor = 'rgba(255, 152, 0, 0.9)';
  }

  // Bar spans 45 degrees, centered on playerRotation (in radians)
  const degSpan = 45;
  const centerDeg = ((playerRotation || 0) * 180 / Math.PI) % 360;
  const pxPerDeg = barWidth / degSpan;
  const centerDegKey = Math.round(centerDeg * pxPerDeg * 2) / 2;
  const colorKey = `${barColor}|${labelColor}|${controlBox.classList.contains('keyboard-mode')}`;
  // A marker moves as the player drives, not only as they turn, so the tape has
  // to redraw for that too -- at the same half-pixel resolution as the ticks.
  const resolvedMarkers = resolveHeadingMarkers(markers, centerDeg);
  const markerKey = resolvedMarkers
    .map((marker) => `${Math.round(marker.relDeg * pxPerDeg * 2) / 2}|${marker.color}`)
    .join(',');
  if (!resized
    && degreeBarRenderState.centerDegKey === centerDegKey
    && degreeBarRenderState.colorKey === colorKey
    && degreeBarRenderState.markerKey === markerKey) {
    return;
  }
  degreeBarRenderState.centerDegKey = centerDegKey;
  degreeBarRenderState.colorKey = colorKey;
  degreeBarRenderState.markerKey = markerKey;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // scale for HiDPI
  ctx.clearRect(0, 0, barWidth, barHeight);

  // Reverse direction: as player turns right, bar moves left
  const startDeg = centerDeg + degSpan / 2;
  const endDeg = centerDeg - degSpan / 2;

  ctx.save();
  ctx.strokeStyle = barColor;
  ctx.lineWidth = 2;
  ctx.font = '13px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Draw ticks and labels for every 5 degrees in the visible span
  // Ticks connect to controlBox top edge responsively
  const barBottom = barHeight - 4;
  for (let deg = Math.ceil(startDeg / 5) * 5; deg >= endDeg; deg -= 5) {
    let normDeg = ((deg % 360) + 360) % 360;
    const px = (startDeg - deg) * pxPerDeg;
    const isMajor = normDeg % 10 === 0;
    // Shorter ticks, like altimeter
    const y1 = barBottom;
    const y2 = isMajor ? barBottom - barHeight * 0.45 : barBottom - barHeight * 0.35;
    ctx.beginPath();
    ctx.moveTo(px, y1);
    ctx.lineTo(px, y2);
    ctx.stroke();
    if (isMajor) {
      ctx.fillStyle = labelColor;
      // Place number above the tick
      ctx.textBaseline = 'bottom';
      ctx.fillText(normDeg.toFixed(0), px, y2 - 2);
      ctx.textBaseline = 'top'; // restore for safety
    }
  }
  drawHeadingMarkers(ctx, resolvedMarkers, {
    barWidth,
    barBottom,
    pxPerDeg,
    halfSpanDeg: degSpan / 2,
  });
  ctx.restore();
}

// Draws on the right side of the control box
export function updateAltimeter({ myTank, tickSpacing = 5 }) {
  const hud = getHudCanvasContext(altimeterRenderState, 'altimeter');
  if (!hud || !myTank) return;
  const { canvas: altimeter, controlBox, ctx } = hud;
  const altRect = altimeter.getBoundingClientRect();
  const altWidth = Math.round(altRect.width);
  const altHeight = Math.round(altRect.height);
  if (!altWidth || !altHeight) return;
  const boxRect = controlBox ? controlBox.getBoundingClientRect() : null;
  const dpr = window.devicePixelRatio || 1;
  const resized = resizeHudCanvasIfNeeded(altimeterRenderState, altimeter, altWidth, altHeight, dpr);

  // Show 30 units from top to bottom
  const unitsVisible = 30;
  const pixelsPerUnit = altHeight / unitsVisible;
  const tankY = myTank.position.z;
  const centerY = altHeight / 2;

  // Get controlBox border color for altimeter lines/numbers
  let tickColor = '#4CAF50'; // fallback to green
  let numberColor = '#4CAF50';
  if (controlBox) {
    const style = window.getComputedStyle(controlBox);
    const borderColor = style.borderColor;
    tickColor = borderColor;
    numberColor = borderColor;
    if (controlBox.classList.contains('keyboard-mode')) {
      tickColor = 'rgba(255, 152, 0, 0.6)';
      numberColor = 'rgba(255, 152, 0, 0.9)';
    }
  }
  const tankYKey = Math.round(tankY * pixelsPerUnit * 2) / 2;
  const colorKey = `${tickColor}|${numberColor}|${controlBox?.classList.contains('keyboard-mode') ?? false}`;
  if (!resized && altimeterRenderState.tankYKey === tankYKey && altimeterRenderState.colorKey === colorKey) {
    return;
  }
  altimeterRenderState.tankYKey = tankYKey;
  altimeterRenderState.colorKey = colorKey;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // scale for HiDPI
  ctx.clearRect(0, 0, altWidth, altHeight);

  // Draw ticks and numbers relative to tankY at center, with smooth scrolling
  ctx.save();
  ctx.strokeStyle = tickColor;
  ctx.lineWidth = 2;
  ctx.font = '12px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // Ticks start at the left edge of the altimeter, which should abut the controlBox
  let tickStart = 0;
  let tickEnd = Math.max(8, altWidth * 0.28); // short, responsive
  let numberOffset = tickEnd + 4;
  // If controlBox is present, align tickStart to the edge closest to controlBox
  if (boxRect && altRect) {
    // If altimeter is to the right of controlBox, align left edge
    if (altRect.left > boxRect.right - 5) {
      tickStart = 0;
    } else if (altRect.right < boxRect.left + 5) {
      // If altimeter is to the left, align right edge
      tickStart = altWidth;
      tickEnd = altWidth - Math.max(8, altWidth * 0.28);
      numberOffset = tickEnd - 4;
    }
  }

  // Find the first tick below the current Y (may be fractional)
  const firstTick = Math.floor((tankY - unitsVisible / 2) / tickSpacing) * tickSpacing;
  const lastTick = Math.ceil((tankY + unitsVisible / 2) / tickSpacing) * tickSpacing;

  for (let alt = firstTick; alt <= lastTick; alt += tickSpacing) {
    if (alt < 0) continue;
    // Compute y position with smooth scrolling
    const y = centerY - (alt - tankY) * pixelsPerUnit;
    ctx.beginPath();
    ctx.moveTo(tickStart, y);
    ctx.lineTo(tickEnd, y);
    ctx.stroke();
    if ((alt / tickSpacing) % 2 === 0) {
      ctx.fillStyle = numberColor;
      ctx.fillText(alt.toString(), numberOffset, y);
    }
  }
  ctx.restore();

  // Draw current altitude indicator (shorter center line)
  ctx.save();
  ctx.strokeStyle = '#ff0';
  ctx.lineWidth = 3;
  // Make the yellow line even shorter than the tick lines
  const centerLineStart = 0;
  const centerLineEnd = altWidth * 0.22; // shorter than tickEnd
  ctx.beginPath();
  ctx.moveTo(centerLineStart, centerY);
  ctx.lineTo(centerLineEnd, centerY);
  ctx.stroke();
  ctx.restore();
}

// The shot-limit line's colour: green with no limit on what is being fired,
// yellow counting down, red on the last shot. Read from the count in the line,
// which is digits in every language, rather than from its words: "unlimited"
// is the only form that carries no number.
export function getShotLimitColor(label) {
  const left = /\d+/.exec(label);
  if (!left) return 'rgba(0, 255, 0, 0.8)';
  if (Number(left[0]) <= 1) return 'rgba(255, 64, 64, 0.9)';
  return 'rgba(255, 255, 0, 0.8)';
}

// `shotsLabel` is the shot-limit line (`-sl`) -- "N left" or "unlimited" --
// or null for none: drawn on top of the bars.
export function updateShotStatus({
  myPlayerId, slotFreeAt, slotReloadMs, gameConfig, shotsLabel = null, now = Date.now(),
}) {
  const hud = getHudCanvasContext(shotStatusRenderState, 'shotStatus');
  if (!hud || !myPlayerId || !gameConfig) return;
  const { canvas: shotStatus, controlBox, ctx } = hud;
  const maxSlots = normalizeShotSlotCount(gameConfig.SHOT_MAX_ACTIVE);
  // `-ms 0`: a world where tanks cannot shoot has no slots to report on, so
  // the bar goes away entirely rather than standing there empty. Hidden
  // through the same state the control box's own disappearance uses, so
  // whichever reason came first, the canvas ends up in one known state.
  if (maxSlots === 0) {
    if (shotStatusRenderState.hidden !== true) {
      shotStatusRenderState.hidden = true;
      shotStatus.style.visibility = 'hidden';
    }
    return;
  }
  const indicatorWidth = Math.max(18, Math.round(window.innerWidth / 50));
  const indicatorHeight = Math.max(8, Math.round(window.innerHeight / 80));
  const indicatorSpace = Math.max(2, Math.round(indicatorHeight / 10) + 2);
  const totalHeight = (indicatorHeight * maxSlots) + (indicatorSpace * Math.max(0, maxSlots - 1));
  const countFont = Math.max(10, Math.round(indicatorHeight * 1.2));
  const countHeight = shotsLabel === null ? 0 : indicatorSpace + countFont + 2;
  const canvasWidth = shotsLabel === null ? indicatorWidth : Math.max(indicatorWidth, countFont * 5);
  if (shotStatus.style.width !== `${canvasWidth}px`) {
    shotStatus.style.width = `${canvasWidth}px`;
  }
  if (shotStatus.style.height !== `${totalHeight + countHeight}px`) {
    shotStatus.style.height = `${totalHeight + countHeight}px`;
  }
  const statusRect = shotStatus.getBoundingClientRect();
  const statusWidth = Math.round(statusRect.width);
  const statusHeight = Math.round(statusRect.height);
  if (!statusWidth || !statusHeight) return;
  const dpr = window.devicePixelRatio || 1;
  const resized = resizeHudCanvasIfNeeded(shotStatusRenderState, shotStatus, statusWidth, statusHeight, dpr);
  const boxRect = controlBox?.getBoundingClientRect();
  // A `display: none` element still returns a rect -- all zeros, and truthy --
  // so testing the object was never enough. While dead the control box is hidden
  // (`client.js` sets it none for the death camera), the zeros put this canvas at
  // `right + width + 16, top - height/2`, and it went to the top left corner
  // wearing whatever it last painted. The bar belongs beside the control box, so
  // when there is no control box to be beside there is no bar: upstream only
  // draws these while playing. See issue #37.
  const boxVisible = Boolean(boxRect) && (boxRect.width > 0 || boxRect.height > 0);
  if (!boxVisible) {
    if (shotStatusRenderState.hidden !== true) {
      shotStatusRenderState.hidden = true;
      shotStatus.style.visibility = 'hidden';
    }
    return;
  }
  if (shotStatusRenderState.hidden !== false) {
    shotStatusRenderState.hidden = false;
    shotStatus.style.visibility = '';
  }
  {
    // Centred on the bars alone; the shot-limit line sits above them.
    const topPx = Math.round(boxRect.top + ((boxRect.height - totalHeight) / 2)) - countHeight;
    const leftPx = Math.round(boxRect.right + indicatorWidth + 16);
    if (shotStatusRenderState.topPx !== topPx) {
      shotStatus.style.top = `${topPx}px`;
      shotStatusRenderState.topPx = topPx;
    }
    if (shotStatusRenderState.leftPx !== leftPx) {
      shotStatus.style.left = `${leftPx}px`;
      shotStatusRenderState.leftPx = leftPx;
    }
  }

  // HUDRenderer.cxx:1988. A bar reads its own slot's reload and nothing else:
  // an empty slot is 1.0, full, with no global term anywhere in it. Upstream's
  // one global gate -- `jamTime`, set by `forceReload` -- reaches
  // `getReloadTime()`, and `getReloadTime` feeds the "Reloaded in %.1f" *text*
  // at HUDRenderer.cxx:1012. It never touches the bars.
  //
  // What a bar fills on is the slot's reload, not the shell's flight: a shot
  // that stops against a wall leaves its bar filling exactly as it was, because
  // upstream reaps a slot on `isReloaded()` and never on `isExpired()`.
  const slotProgress = new Array(maxSlots);
  for (let slot = 0; slot < maxSlots; slot++) {
    slotProgress[slot] = getShotSlotProgress(slotFreeAt, slot, slotReloadMs?.[slot], now);
  }

  //
  // Then sorted, as upstream sorts, ascending. The bars are a tally of how ready
  // the slots are and not a row of named slots, so sorting stops a bar jumping
  // between rows as slots are used out of order -- which is the other half of
  // "the first one moves more slowly and then skips ahead".
  slotProgress.sort((a, b) => a - b);

  const stateKey = `${maxSlots}:${shotsLabel}:${slotProgress.map((value) => value.toFixed(2)).join('|')}`;
  const colorKey = 'bzflag-shot-slots';
  if (!resized && shotStatusRenderState.stateKey === stateKey && shotStatusRenderState.colorKey === colorKey) {
    return;
  }
  shotStatusRenderState.stateKey = stateKey;
  shotStatusRenderState.colorKey = colorKey;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, statusWidth, statusHeight);

  const slotHeight = indicatorHeight;
  const slotWidth = indicatorWidth;
  const readyColor = 'rgba(255, 255, 255, 0.5)';
  const reloadBaseColor = 'rgba(255, 0, 0, 0.5)';
  const reloadFillColor = 'rgba(0, 255, 0, 0.5)';

  ctx.save();
  for (let i = 0; i < maxSlots; i++) {
    const x = 0;
    const y = countHeight + (i * (slotHeight + indicatorSpace));
    const progress = slotProgress[i];
    const available = progress >= 1;

    if (available) {
      ctx.fillStyle = readyColor;
      ctx.fillRect(x, y, slotWidth, slotHeight);
    } else {
      ctx.fillStyle = reloadBaseColor;
      ctx.fillRect(x, y, slotWidth, slotHeight);
      ctx.fillStyle = reloadFillColor;
      ctx.fillRect(x, y, slotWidth * progress, slotHeight);
    }
  }
  if (shotsLabel !== null) {
    ctx.fillStyle = getShotLimitColor(shotsLabel);
    ctx.font = `${countFont}px sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(shotsLabel, 0, 0);
  }
  ctx.restore();
}
