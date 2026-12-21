/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */
// Writes maps/night-race.bzw: a two-level race circuit laid out as a chain of
// straights and turns that must close on itself (it throws if not), with its
// lanes, turntables, jump, drop, ice, tunnel and the night-city scenery placed
// clear of every road, the upper deck and the jump's flight. It prints which
// road pieces sit over or across which, the only stacking that should be
// there being the ones the layout means.
//
//   node scripts/gen-night-race.mjs > maps/night-race.bzw
//
// LANES_JSON=<file> also writes each lane's centre line, for a steering test
// in bzo's own physics.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const f = (n) => Number(n.toFixed(3)).toString();
const R = 80, W = 20, H = 10, DECK = 0.2, c = Math.SQRT1_2;
const LANES = { fast: { o: W, v: 70, mat: 'L3' }, med: { o: 0, v: 52.5, mat: 'L2' }, slow: { o: -W, v: 35, mat: 'L1' } };
const VZ = 19, GAP = 90, PAD = 12;
const rad = (d) => d * Math.PI / 180;
const dirOf = (h) => [Math.cos(rad(h)), Math.sin(rad(h))];
// Layout numbers (see the plan in the conversation): the upper X at the
// origin, its lobe north of it; the lower road under it along y = -20.
const T = 221;                       // S_b from the X to its last turn
const XD = c * T + R + R * c;        // the drop's road, x
const XP = XD - GAP / 2;             // the pads' far end, x
const XW = -400;                     // the lower west road, x
const XS = -200;                     // the upper south road, x
const YS = XS + R * (1 + 2 * c) + R * c - R * c; // where it turns onto the X approach
const YN = 270;                      // the upper west road, y
const YT = 380;                      // the lower top road, y
const EDGE = -60;                    // the drop's edge, y
const pieces = [];
let pos = [XD, EDGE], head = 90, level = 0;
function straight(name, len, extra = {}) { pieces.push({ type: 'straight', name, start: [...pos], head, level, len, ...extra }); const d = dirOf(head); pos = [pos[0] + d[0] * len, pos[1] + d[1] * len]; }
function arc(name, sweep) {
  const left = sweep > 0; const d = dirOf(head + (left ? 90 : -90));
  const center = [pos[0] + d[0] * R, pos[1] + d[1] * R];
  pieces.push({ type: 'arc', name, center, startHead: head, sweep, level });
  head += sweep; const e = dirOf(head + (left ? -90 : 90)); pos = [center[0] + e[0] * R, center[1] + e[1] * R];
}
const FIN = 180;
// lower
straight('R1', (YT - R) - EDGE, { closedStart: true });   // north, past the jump, the start
arc('T1', 90);
straight('TOP', (XD - R) - (XW + R));                       // west along the top
arc('T2', 90);
straight('WEST', (YT - R) - (-20 + R));                    // south down the west side
arc('T3', 90);
const lt = XP - (XW + R);
straight('LT', lt, { tunnel: [40, 240], pad: true, glass: [[300, 460]] }); // east: tunnel, under the glass X, the pads
{ const d = dirOf(head); pos = [pos[0] + d[0] * GAP, pos[1] + d[1] * GAP]; level = 1; }
// upper
straight('LAND', 270, { openStart: true });
arc('U1', 90);
straight('UNORTH', (YN - R) - (-20 + R));
arc('U2', 90);
straight('UWEST', pos[0] - (XS + R));
arc('U3', 90);
straight('USOUTH', pos[1] - YS);
arc('U4', 135);
const toX = Math.hypot(pos[0], pos[1]);
straight('SA', toX + R, { cuts: [[toX - 30, toX + 30]], glass: [[toX - 100, toX + 100]] });
arc('LOBE', 270);
straight('SB', R + T, { cuts: [[R - 30, R + 30]], glass: [[R - 100, R + 100]] });
arc('U5', 135);
straight('UDROP', EDGE - pos[1], { openEnd: true });
level = 0;
const closes = Math.hypot(pos[0] - XD, pos[1] - EDGE);
if (closes > 0.01 || ((head - 90) % 360 + 360) % 360 > 0.01) throw new Error(`course does not close: off by ${closes.toFixed(3)}, heading ${head}`);
// ---- overlap report: which roads sit over or across which ----
const samples = (pc) => { const out = []; if (pc.type === 'straight') { const d = dirOf(pc.head); for (let u = 0; u <= pc.len; u += 4) out.push([pc.start[0] + d[0] * u, pc.start[1] + d[1] * u]); } else { const n = Math.ceil(Math.abs(pc.sweep) / 3); for (let i = 0; i <= n; i++) { const a = rad(pc.startHead + (pc.sweep > 0 ? -90 : 90) + pc.sweep * i / n); out.push([pc.center[0] + R * Math.cos(a), pc.center[1] + R * Math.sin(a)]); } } return out; };
const S = pieces.map(samples);
const report = [];
for (let i = 0; i < pieces.length; i++) for (let j = i + 2; j < pieces.length; j++) {
  if (i === 0 && j === pieces.length - 1) continue;
  let near = Infinity; for (const a of S[i]) for (const b of S[j]) near = Math.min(near, Math.hypot(a[0] - b[0], a[1] - b[1]));
  if (near < 64) report.push(`${pieces[i].name}(${pieces[i].level ? 'U' : 'L'}) x ${pieces[j].name}(${pieces[j].level ? 'U' : 'L'}) ${near.toFixed(0)}`);
}
// ---- centre on the map ----
let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
for (const s of S) for (const [x, y] of s) { minX = Math.min(minX, x - 40); maxX = Math.max(maxX, x + 40); minY = Math.min(minY, y - 40); maxY = Math.max(maxY, y + 40); }
const OX = -(minX + maxX) / 2, OY = -(minY + maxY) / 2;
const SIZE = Math.ceil(Math.max(maxX - minX, maxY - minY) / 2 / 10) * 10 + 20;
const X = (x) => x + OX, Y = (y) => y + OY;
// lower roads, for keeping pillars off them
const lowerS = pieces.map((pc, i) => (pc.level ? [] : S[i])).flat();
const onLower = (x, y) => lowerS.some(([a, b]) => Math.hypot(a - x, b - y) < 36);
// ---- output ----
const out = []; const p = (...l) => out.push(...l);
p('# Night Race: a lap that builds. From the start, normal turns and a tunnel, then',
  '# under a see-through crossing of the upper deck; the road seems to run into',
  '# the road crossing ahead of it, and the pads throw you up over it onto the',
  '# upper deck. Up there: a landing straight and its turn, round the lobe and',
  '# back across the glass ice crossing, and a drop back down past the jump.',
  '# Lanes are conveyors, slow on the right, fast on the left. Laps are timed by',
  '# the laptimer plugin across the finish line through every checkpoint in order.',
  'metadata', '  title Night Race', '  author Tim Riker', '  created 2026-12-20', 'endmetadata', '',
  'options', '  -set _tankSpeed 35',
  '  # Night: the sky held at midnight (_syncTime 0 at longitude 0), moon and stars.',
  '  -set _syncTime 0', '  -set _longitude 0',
  '  # A light drizzle, stopped at the first roof so the tunnel and the road',
  '  # under the upper deck stay dry. Delete these four lines for a dry night.',
  '  -set _rainType rain', '  -set _rainDensity 500', '  -set _rainSpread 650', '  -set _rainRoofs 1',
  '  # Every racer\'s speed on the scoreboard. bzo only; a BZFlag server skips it.',
  '  -set _showVelocities 1',
  '  # Shots fast enough to catch a racer on the fast lane (35 + 70).',
  '  -set _shotSpeed 200', '  -set _wingsJumpCount 12', '  -j', '  -ms 1', '  -tk',
  '  # Only a flag carrier fires (bzo\'s own; -setforced, as bzfs refuses to -set a name it does not know).',
  '  -setforced _shotsNeedFlag 1', '  -set _maxFlagGrabs 1', '  -f good', '  -f bad',
  '  # Flags and tanks start on the track, which stands above the ground.',
  '  -fb', '  -sb',
  ...['US', 'GM', 'L', 'SW', 'F', 'SB', 'R', 'SH', 'ST', 'ID'].map((t) => `  -sl ${t} 3`),
  'end', '', 'world', `  size ${SIZE}`, 'end', '');
const IMG = 'https://images.bzflag.org/';
const ROAD = `${IMG}bz_legacy/trepan/tiles/metropolis/road.png`;
const CONCRETE = `${IMG}mkazor/CGTextures_ConcreteBare55.png`;
const CEMENT = `${IMG}bz_legacy/trepan/tiles/cement_012a.png`;
const DIRTY = `${IMG}mkazor/dirty_concrete_bb.png`;
const LOT = `${IMG}bz_legacy/trepan/tiles/metropolis/cement.png`;
const GLASS = [1, 2, 3, 4].map((n) => `${IMG}bz_legacy/trepan/tiles/metropolis/glass0${n}.png`);
const WINDOWS = `${IMG}bbentz/wallwindow.png`;
const BRICKS = `${IMG}mkazor/CGTexturesBricks244.png`;
const METAL = `${IMG}bz_legacy/trepan/tiles/brushed_metal3.png`;
const lanes3 = [['L1', 0.5], ['L2', 0.62], ['L3', 0.75]];
p('# Night city: asphalt lanes in three shades, concrete barriers with a glowing',
  '# strip, cement pillars, a concrete lot. Textures from images.bzflag.org, so a',
  '# BZFlag client draws them too.',
  'material', '  name GroundMaterial', `  texture ${LOT}`, '  color 0.35 0.35 0.38', 'end');
for (const [name, g] of lanes3) {
  p('material', `  name ${name}`, `  texture ${ROAD}`, `  color ${g} ${g} ${g}`, 'end',
    'material', `  name ${name}g`, `  texture ${ROAD}`, `  color ${g} ${g} ${g} 0.45`, 'end');
}
p('# Ice: pale and cold, so a racer sees where steering stops -- and see-through.',
  'material', '  name Ice', '  texture roof', '  color 0.75 0.88 1 0.5', '  emission 0.05 0.1 0.15', 'end',
  '# Launch pads: yellow and lit, so a racer sees the jump coming.',
  'material', '  name Pad', '  texture roof', '  color 1 0.85 0.2', '  emission 0.5 0.4 0.05', 'end',
  'material', '  name Rail', `  texture ${CONCRETE}`, '  color 0.8 0.8 0.8', 'end',
  '# The strip along every barrier\'s top: amber, lit, the line a racer steers by.',
  'material', '  name RailGlow', '  notextures', '  diffuse 1 0.6 0.1', '  emission 1 0.55 0.05', 'end',
  'material', '  name Pillar', `  texture ${CEMENT}`, 'end',
  'material', '  name TunnelWall', `  texture ${DIRTY}`, 'end',
  '# The tunnel\'s inside, dimmed, and its air seen from outside, as timetrial\'s.',
  'material', '  name TunnelLining', `  texture ${DIRTY}`, '  color 0.25 0.25 0.28', 'end',
  'material', '  name TunnelGloom', '  notextures', '  diffuse 0 0 0 0.4', '  noradar', '  noshadow', 'end',
  'material', '  name blk', '  notextures', '  diffuse 0 0 0 0.6', 'end',
  'material', '  name wht', '  notextures', '  diffuse 1 1 1 0.6', '  emission 0.3 0.3 0.3', 'end',
  '# Grandstands: concrete tiers, seat rows in team colours, a metal roof.',
  'material', '  name Tier', `  texture ${CONCRETE}`, '  color 0.7 0.7 0.72', 'end',
  'material', '  name SeatRed', '  notextures', '  diffuse 0.7 0.12 0.1', 'end',
  'material', '  name SeatBlue', '  notextures', '  diffuse 0.12 0.2 0.7', 'end',
  'material', '  name Roof', `  texture ${METAL}`, '  color 0.6 0.6 0.65', 'end',
  '# City towers: glass and windows, lit from inside at night.',
  ...GLASS.flatMap((t, i) => ['material', `  name Glass${i + 1}`, `  texture ${t}`, '  emission 0.35 0.35 0.3', 'end']),
  'material', '  name Windows', `  texture ${WINDOWS}`, '  emission 0.3 0.28 0.2', 'end',
  'material', '  name Bricks', `  texture ${BRICKS}`, '  color 0.6 0.55 0.5', 'end',
  'material', '  name TowerTop', `  texture ${CEMENT}`, '  color 0.4 0.4 0.42', 'end',
  '# Flags: the banner the game draws waving, on a metal pole.',
  'material', '  name Pole', `  texture ${METAL}`, 'end',
  ...[['BannerRed', '0.9 0.1 0.1'], ['BannerYellow', '1 0.85 0.1'], ['BannerBlue', '0.15 0.3 1'], ['BannerWhite', '1 1 1']]
    .flatMap(([n, col]) => ['material', `  name ${n}`, '  texture flag', `  color ${col}`, 'end']),
  '# Street lamps: a lit head and a soft cone of light to the road.',
  'material', '  name LampHead', '  notextures', '  diffuse 1 0.95 0.8', '  emission 1 0.9 0.7', 'end',
  'material', '  name LampCone', '  texture blend_flash', '  color 1 0.9 0.7 0.18', '  noradar', '  noshadow', '  nolighting', 'end',
  '# Arches over the track: each client\'s own title logo (`title`), lit, as',
  '# timetrial\'s signs.',
  'material', '  name Logo', '  texture title', '  emission 0.6 0.6 0.6', 'end',
  '# Searchlights: coloured beams of light, unlit and see-through, fading out',
  '# along their length (`blend_flash`, as bzo.bzw\'s lamps).',
  ...[['SpotRed', '1 0.15 0.1'], ['SpotGreen', '0.2 1 0.3'], ['SpotBlue', '0.2 0.4 1'], ['SpotMagenta', '1 0.2 0.9'], ['SpotCyan', '0.2 1 1'], ['SpotYellow', '1 0.9 0.2']]
    .flatMap(([n, col]) => ['material', `  name ${n}`, '  texture blend_flash', `  diffuse ${col} 0.4`, '  alphathresh 0.001', '  nolighting', '  noshadow', '  noradar', '  noculling', 'end']),
  'material', '  name SpotHousing', `  texture ${METAL}`, '  emission 0.2 0.2 0.2', 'end',
  '# Spectators: the stock tank in each team\'s colours.',
  ...[['obs_red', 'red_tank'], ['obs_green', 'green_tank'], ['obs_blue', 'blue_tank'], ['obs_purple', 'purple_tank'], ['obs_rogue', 'rogue_tank'], ['obs_hunter', 'hunter_tank']]
    .flatMap(([n, t]) => ['material', `  name ${n}`, `  texture ${t}`, '  diffuse 1 1 1 1', 'end']),
  '# Lines of light between the lanes, so the lanes read in the dark.',
  'material', '  name LaneGlow', '  notextures', '  diffuse 0.6 0.85 1', '  emission 0.5 0.75 1', '  nolighting', 'end',
  '# The jump warning: arrowheads flashing amber twice a second, and the lit lip',
  '# of the landing deck.',
  'dynamicColor', '  name chevron', '  red limits 0.25 1', '  red sequence 0.25 0 2 0', '  green limits 0.15 0.65', '  green sequence 0.25 0 2 0',
  '  blue limits 0 0.05', '  blue sequence 0.25 0 2 0', 'end',
  'material', '  name Chevron', '  notextures', '  dyncol chevron', '  nolighting', 'end',
  'material', '  name LipGlow', '  notextures', '  diffuse 1 0.55 0.05', '  emission 1 0.5 0', '  nolighting', 'end',
  '# The finish beacon: two white beams sweeping round over the line.',
  'material', '  name Beacon', '  texture blend_flash', '  diffuse 1 1 1 0.55', '  alphathresh 0.001', '  nolighting', '  noshadow', '  noradar', '  noculling', 'end',
  '# The pit garage: concrete, open lit bays.',
  'material', '  name GarageWall', `  texture ${CONCRETE}`, '  color 0.55 0.55 0.58', 'end',
  'material', '  name GarageFloor', `  texture ${LOT}`, '  color 0.9 0.9 0.9', '  emission 0.6 0.6 0.55', 'end',
  'material', '  name PitRed', '  notextures', '  diffuse 0.9 0.1 0.08', '  emission 0.9 0.1 0.05', '  nolighting', 'end',
  'material', '  name PitWhite', '  notextures', '  diffuse 1 1 1', '  emission 0.9 0.9 0.9', '  nolighting', 'end',
  'material', '  name PitPool', '  notextures', '  diffuse 1 0.95 0.8 0.25', '  nolighting', '  noshadow', '  noradar', 'end',
  'material', '  name GarageLamp', '  notextures', '  diffuse 1 1 0.95', '  emission 1 1 0.9', '  nolighting', 'end',
  '# The start lights: the three reds light one at a time, then all go out as',
  '# the three greens light -- a second a step, round again every five.',
  ...[0, 1, 2].flatMap((i) => {
    const st = [0, 1, 2, 3, 4].map((step) => (step >= i + 1 && step <= 3 ? 2 : 0)).join(' ');
    return ['dynamicColor', `  name startred${i}`, '  red limits 0.15 1', `  red sequence 1 0 ${st}`, '  green limits 0.02 0.1', `  green sequence 1 0 ${st}`, '  blue limits 0.02 0.05', `  blue sequence 1 0 ${st}`, 'end',
      'material', `  name StartRed${i}`, '  notextures', `  dyncol startred${i}`, '  nolighting', 'end'];
  }),
  'dynamicColor', '  name startgreen', '  red limits 0.02 0.1', '  red sequence 1 0 0 0 0 0 2', '  green limits 0.1 1', '  green sequence 1 0 0 0 0 0 2',
  '  blue limits 0.02 0.2', '  blue sequence 1 0 0 0 0 0 2', 'end',
  'material', '  name StartGreen', '  notextures', '  dyncol startgreen', '  nolighting', 'end',
  '# The start gantry: a steel beam and lamps over the line.',
  'material', '  name GantryLampRed', '  notextures', '  diffuse 1 0.1 0.05', '  emission 1 0.1 0.05', 'end',
  'material', '  name GantryLampGreen', '  notextures', '  diffuse 0.1 1 0.2', '  emission 0.1 1 0.2', 'end', '');
p('# Belts on the straights, each lane at its own speed the way the course runs;',
  '# on the curves, each lane a turntable round the curve\'s centre turning at',
  '# the rate that carries that lane\'s radius at its belt speed (turns a second).');
const zOf = (lvl) => (lvl ? H - DECK : 0);
const laneR = (sweep, o) => R + (sweep > 0 ? -o : o);
for (const pc of pieces) for (const [lane, L] of Object.entries(LANES)) {
  if (pc.type === 'straight') { const d = dirOf(pc.head); p('physics', `  name ${pc.name}-${lane}`, `  linear ${f(d[0] * L.v)} ${f(d[1] * L.v)} 0`, 'end'); }
  else { const r = laneR(pc.sweep, L.o); p('physics', `  name ${pc.name}-${lane}`, `  angular ${f(Math.sign(pc.sweep) * L.v / (2 * Math.PI * r))} ${f(X(pc.center[0]))} ${f(Y(pc.center[1]))}`, 'end'); }
}
p('# The launch: each lane forward at its own belt speed, so nobody slows for it,',
  `# and up at ${VZ}, over the road crossing ahead. Idle on the slow lane lands`,
  '# about 106 past the pads, full throttle on the fast lane about 337.');
{ const d = dirOf(0); for (const [lane, L] of Object.entries(LANES)) p('physics', `  name pad-${lane}`, `  linear ${f(d[0] * L.v)} ${f(d[1] * L.v)} ${VZ}`, 'end'); }
p('# The crossing: ice, where a tank keeps the way it came in and steers only',
  '# slowly, so each road coasts straight through the other.', 'physics', '  name ice', '  slide 4', 'end', '');
const at = (pc, u, o) => { const d = dirOf(pc.head), n = dirOf(pc.head + 90); return [pc.start[0] + d[0] * u + n[0] * o, pc.start[1] + d[1] * u + n[1] * o]; };
function boxAlong(kind, name, pc, u0, u1, o, half, z, h, lines) {
  const [x, y] = at(pc, (u0 + u1) / 2, o);
  p(kind, `  name ${name}`, `  position ${f(X(x))} ${f(Y(y))} ${f(z)}`, `  rotation ${f(pc.head)}`, `  size ${f((u1 - u0) / 2)} ${f(half)} ${f(h)}`, ...lines.map((l) => `  ${l}`), 'end');
}
// split [0,len] by cut intervals (removed) and glass intervals (kept, marked)
function runs(len, cuts, glass, padLen) {
  const marks = new Set([0, len - padLen]);
  for (const [a, b] of [...cuts, ...glass]) { marks.add(Math.max(0, Math.min(len - padLen, a))); marks.add(Math.max(0, Math.min(len - padLen, b))); }
  const pts = [...marks].sort((a, b) => a - b); const out2 = [];
  for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]]; if (b - a < 0.01) continue; const m = (a + b) / 2;
    if (cuts.some(([x0, x1]) => m > x0 && m < x1)) continue; out2.push([a, b, glass.some(([x0, x1]) => m > x0 && m < x1)]); }
  return out2;
}
for (const pc of pieces) {
  const z = zOf(pc.level);
  p(`# ${pc.name}${pc.level ? ' (upper)' : ''}`);
  if (pc.type === 'straight') {
    const cuts = pc.cuts || [], glass = pc.level ? (pc.glass || []) : [];
    for (const [u0, u1, g] of runs(pc.len, cuts, glass, pc.pad ? PAD : 0)) for (const [lane, L] of Object.entries(LANES)) {
      boxAlong('meshbox', `${pc.name}-${lane}-${f(u0)}`, pc, u0, u1, L.o, W / 2, z, DECK, [`matref ${L.mat}${g ? 'g' : ''}`, `phydrv ${pc.name}-${lane}`]);
    }
    for (const [u0, u1] of runs(pc.len, cuts, [], pc.pad ? PAD : 0)) for (const o of [W / 2, -W / 2]) {
      boxAlong('box', `${pc.name}-laneglow-${o > 0 ? 'l' : 'r'}-${f(u0)}`, pc, u0, u1, o, 0.15, z + DECK + 0.005, 0.02, ['matref LaneGlow', 'passable']);
    }
    if (pc.pad) for (const [lane, L] of Object.entries(LANES)) boxAlong('meshbox', `pad-${lane}`, pc, pc.len - PAD, pc.len, L.o, W / 2, z, DECK, ['matref Pad', `phydrv pad-${lane}`]);
    const railCuts = cuts.map(([a, b]) => [a - 0.5, b + 0.5]);
    const tunnel = pc.tunnel || null;
    for (const side of [1, -1]) {
      let rs = runs(pc.len, railCuts, [], 0).map(([a, b]) => [a, b]);
      if (tunnel) rs = rs.flatMap(([a, b]) => (b <= tunnel[0] || a >= tunnel[1]) ? [[a, b]] : [[a, tunnel[0]], [tunnel[1], b]].filter(([x0, x1]) => x1 > x0));
      for (const [u0, u1] of rs) {
        boxAlong('box', `${pc.name}-rail-${side > 0 ? 'left' : 'right'}-${f(u0)}`, pc, u0, u1, side * (1.5 * W + 0.5), 0.5, z, 1.7, ['matref Rail']);
        boxAlong('box', `${pc.name}-glow-${side > 0 ? 'left' : 'right'}-${f(u0)}`, pc, u0, u1, side * (1.5 * W + 0.5), 0.2, z + 1.7, 0.1, ['matref RailGlow', 'passable']);
      }
    }
    if (pc.closedStart) boxAlong('box', `${pc.name}-rail-back`, pc, -1, 0, 0, 1.5 * W + 1, z, 1.7, ['matref Rail']);
    if (pc.level) for (let u = 20; u < pc.len - 10; u += 80) for (const side of [1, -1]) {
      const [x, y] = at(pc, u, side * (1.5 * W - 2)); if (onLower(x, y)) continue;
      p('box', `  name ${pc.name}-pillar-${u}-${side > 0 ? 'l' : 'r'}`, `  position ${f(X(x))} ${f(Y(y))} 0`, `  rotation ${f(pc.head)}`, '  size 1.5 1.5 9.8', '  matref Pillar', 'end');
    }
    if (tunnel) {
      const [u0, u1] = tunnel;
      p('# The tunnel: walls and a roof below the upper deck it runs under, dark',
        '# inside -- a lining a hair inside each wall and under the roof, passable,',
        '# and black fog for anyone inside, as timetrial\'s. bzo only for the fog: a',
        '# BZFlag server skips each `set`.');
      const [cx, cy] = at(pc, (u0 + u1) / 2, 0);
      p('zone', `  position ${f(X(cx))} ${f(Y(cy))} 0`, `  rotation ${pc.head}`, `  size ${f((u1 - u0) / 2)} ${1.5 * W} 9`,
        '  set _fogMode linear', '  set _fogStart 10', '  set _fogEnd 150', '  set _fogColor black', 'end');
      for (const side of [1, -1]) {
        boxAlong('box', `tunnel-wall-${side > 0 ? 'left' : 'right'}`, pc, u0, u1, side * (1.5 * W + 0.5), 0.5, 0, 9.2, ['matref TunnelWall']);
        boxAlong('box', `tunnel-lining-${side > 0 ? 'left' : 'right'}`, pc, u0, u1, side * (1.5 * W - 0.1), 0.1, 0, 9, ['matref TunnelLining', 'passable']);
      }
      boxAlong('box', 'tunnel-roof', pc, u0, u1, 0, 1.5 * W + 1, 9.2, 0.4, ['matref TunnelWall']);
      boxAlong('box', 'tunnel-ceiling', pc, u0, u1, 0, 1.5 * W, 9.1, 0.1, ['matref TunnelLining', 'passable']);
      boxAlong('meshbox', 'tunnel-gloom', pc, u0, u1, 0, 1.5 * W - 0.2, DECK, 8.8, ['matref TunnelGloom', 'passable']);
      p('# Chase lights: a lamp over each lane in each bay, lit one bay at a time in',
        '# the way racers drive at that lane\'s own speed, with the pool it lights on',
        '# the road -- the slow lane\'s a little red, the middle yellow, the fast a',
        '# little green, as timetrial\'s.');
      const BAY = 20, bays = Math.floor((u1 - u0) / BAY);
      const tint = { slow: [1, 0.45, 0.3], med: [1, 0.85, 0.35], fast: [0.5, 1, 0.45] };
      for (const [lane, L] of Object.entries(LANES)) for (let i = 0; i < bays; i++) {
        const st = Array.from({ length: bays }, (_, k) => (k === i ? 2 : 0)).join(' ');
        const [r, g, b] = tint[lane]; const step = f(BAY / L.v);
        p('dynamicColor', `  name chase-${lane}-${i}`, `  red limits ${f(r * 0.2)} ${r}`, `  red sequence ${step} 0 ${st}`,
          `  green limits ${f(g * 0.2)} ${g}`, `  green sequence ${step} 0 ${st}`, `  blue limits ${f(b * 0.2)} ${b}`, `  blue sequence ${step} 0 ${st}`, 'end',
          'material', `  name chase-${lane}-${i}`, '  notextures', `  dyncol chase-${lane}-${i}`, '  nolighting', 'end',
          'dynamicColor', `  name chasepool-${lane}-${i}`, `  red limits ${r} ${r}`, `  green limits ${g} ${g}`, `  blue limits ${b} ${b}`, '  alpha limits 0 0.35', `  alpha sequence ${step} 0 ${st}`, 'end',
          'material', `  name chasepool-${lane}-${i}`, '  notextures', `  dyncol chasepool-${lane}-${i}`, '  nolighting', '  noshadow', '  noradar', 'end',
          // The lamp's light in the air: a faint cone, fading out toward the road.
          'dynamicColor', `  name chasecone-${lane}-${i}`, `  red limits ${r} ${r}`, `  green limits ${g} ${g}`, `  blue limits ${b} ${b}`, '  alpha limits 0 0.3', `  alpha sequence ${step} 0 ${st}`, 'end',
          'material', `  name chasecone-${lane}-${i}`, '  texture blend_flash', `  dyncol chasecone-${lane}-${i}`, '  alphathresh 0.001', '  nolighting', '  noshadow', '  noradar', '  noculling', 'end');
        const u = u0 + BAY * i + BAY / 2;
        boxAlong('box', `chase-${lane}-${i}`, pc, u - 0.6, u + 0.6, L.o, 0.6, 8.7, 0.25, [`matref chase-${lane}-${i}`, 'passable']);
        boxAlong('box', `chasepool-${lane}-${i}`, pc, u - 5, u + 5, L.o, 6, DECK + 0.03, 0.02, [`matref chasepool-${lane}-${i}`, 'passable']);
        const [cx, cy] = at(pc, u, L.o);
        p('cone', `  name chasecone-${lane}-${i}`, `  position ${f(X(cx))} ${f(Y(cy))} ${f(DECK + 0.05)}`, '  size 5 5 8.6', '  divisions 16', '  flipz',
          `  matref chasecone-${lane}-${i}`, '  passable', 'end');
      }
    }
  } else {
    const left = pc.sweep > 0;
    const startAngle = pc.startHead + (left ? -90 : 90) + (left ? 0 : pc.sweep);
    for (const [lane, L] of Object.entries(LANES)) {
      const outer = laneR(pc.sweep, L.o) + W / 2;
      p('arc', `  name ${pc.name}-${lane}`, `  size ${f(outer)} ${f(outer)} ${DECK}`, `  ratio ${f(W / outer)}`, `  divisions ${Math.max(4, Math.round(Math.abs(pc.sweep) / 5))}`,
        `  rotation ${f(startAngle)}`, `  angle ${Math.abs(pc.sweep)}`, `  shift ${f(X(pc.center[0]))} ${f(Y(pc.center[1]))} ${f(z)}`, `  matref ${L.mat}`, `  phydrv ${pc.name}-${lane}`, 'end');
    }
    for (const rb of [R - W / 2, R + W / 2]) {
      p('arc', `  name ${pc.name}-laneglow-${f(rb)}`, `  size ${f(rb + 0.15)} ${f(rb + 0.15)} 0.02`, `  ratio ${f(0.3 / (rb + 0.15))}`,
        `  divisions ${Math.max(4, Math.round(Math.abs(pc.sweep) / 5))}`, `  rotation ${f(startAngle)}`, `  angle ${Math.abs(pc.sweep)}`,
        `  shift ${f(X(pc.center[0]))} ${f(Y(pc.center[1]))} ${f(z + DECK + 0.005)}`, '  matref LaneGlow', '  passable', 'end');
    }
    for (const [inner, outer] of [[R - 1.5 * W - 1, R - 1.5 * W], [R + 1.5 * W, R + 1.5 * W + 1]]) {
      p('arc', `  name ${pc.name}-rail-${inner < R ? 'inside' : 'outside'}`, `  size ${outer} ${outer} 1.7`, `  ratio ${f((outer - inner) / outer)}`,
        `  divisions ${Math.max(4, Math.round(Math.abs(pc.sweep) / 5))}`, `  rotation ${f(startAngle)}`, `  angle ${Math.abs(pc.sweep)}`,
        `  shift ${f(X(pc.center[0]))} ${f(Y(pc.center[1]))} ${f(z)}`, '  matref Rail', 'end');
    }
    if (pc.level) for (let a = 15; a < Math.abs(pc.sweep); a += 45) for (const r of [R - 1.5 * W + 2, R + 1.5 * W - 2]) {
      const ang = rad(startAngle + a); const x = pc.center[0] + r * Math.cos(ang), y = pc.center[1] + r * Math.sin(ang); if (onLower(x, y)) continue;
      p('box', `  name ${pc.name}-pillar-${a}-${r}`, `  position ${f(X(x))} ${f(Y(y))} 0`, '  size 1.5 1.5 9.8', '  matref Pillar', 'end');
    }
  }
  p('');
}
const byName = Object.fromEntries(pieces.map((pc) => [pc.name, pc]));
{ const [x, y] = at(byName.SA, toX, 0);
  p('# The upper crossing: see-through ice, right over the lower road.', 'meshbox', '  name ice', `  position ${f(X(x))} ${f(Y(y))} ${f(zOf(1))}`, '  rotation 45', `  size ${1.5 * W} ${1.5 * W} ${DECK}`, '  matref Ice', '  phydrv ice', 'end', ''); }
p('# Start/finish line: 5-unit squares, black and white, drive-through.',
  'define checker', 'mesh', '  drivethrough', '  vertex 2.5 2.5 0', '  vertex 2.5 -2.5 0', '  vertex -2.5 -2.5 0', '  vertex -2.5 2.5 0',
  '  face', '    vertices 3 2 1 0', '  endface', 'end', 'enddef');
for (let row = 0; row < 2; row++) for (let col = 0; col < 12; col++) {
  const [x, y] = at(byName.R1, FIN + (row - 0.5) * 5, (col - 5.5) * 5);
  p('group checker', `  matref ${(row + col) % 2 ? 'wht' : 'blk'}`, '  drivethrough', `  spin ${byName.R1.head} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} ${DECK + 0.02}`, 'end');
}
p('');

// ---- scenery: kept off every road, the jump's flight and the upper deck ----
const allS = pieces.map((pc, i) => S[i].map(([x, y]) => [x, y, pc.level])).flat();
// the jump corridor, pads to landing deck, where tanks fly
const LTp = pieces.find((pc) => pc.name === 'LT');
const jumpStart = at(LTp, LTp.len - PAD, 0), jumpEnd = at(LTp, LTp.len + GAP + 40, 0);
const clearOf = (x, y, r, tall) => allS.every(([a, b, lvl]) => Math.hypot(a - x, b - y) > r + 36 || (lvl === 1 && !tall))
  && !(x > jumpStart[0] - r && x < jumpEnd[0] + r && Math.abs(y - jumpStart[1]) < 40 + r);
const halfMap = SIZE - 10;
const inMap = (x, y, r) => Math.abs(X(x)) < halfMap - r && Math.abs(Y(y)) < halfMap - r;
// Grandstands along the north side of the top straight, facing the track.
{
  const top = byName.TOP; // heading west along the top
  p('# Grandstands: tank-sized tiers behind the top straight\'s north barrier,',
    '# stepping up away from the track under a metal roof. A tank jumps up to watch.');
  const tiers = 6, depth = 8, rise = 2.2, back = 1.5 * W + 6;
  for (const [u0, u1] of [[40, 230], [290, 480]]) {
    for (let i = 0; i < tiers; i++) {
      const o = -(back + depth * i + depth / 2); // north of a west-heading road is its right
      boxAlong('box', `stand-${u0}-tier-${i}`, top, u0, u1, o, depth / 2, 0, rise * (i + 1), [`matref ${i % 2 ? 'SeatBlue' : 'SeatRed'}`]);
    }
    const backO = -(back + depth * tiers + 1);
    boxAlong('box', `stand-${u0}-back`, top, u0, u1, backO, 1, 0, rise * tiers + 8, ['matref Tier']);
    for (const u of [u0, u1]) for (let i = 0; i <= tiers; i++) {
      const [x, y] = at(top, u, -(back + depth * i));
      p('box', `  name stand-${u0}-post-${u}-${i}`, `  position ${f(X(x))} ${f(Y(y))} 0`, '  size 0.6 0.6 ' + f(rise * tiers + 8), '  matref Pillar', 'end');
    }
    boxAlong('box', `stand-${u0}-roof`, top, u0 - 2, u1 + 2, -(back + depth * tiers / 2 - 2), depth * tiers / 2 + 3, rise * tiers + 8, 0.6, ['matref Roof']);
  }
}
// The start gantry: posts outside the barriers, a beam over the line, lamps.
{
  const r1 = byName.R1;
  p('# The start gantry over the line: steel posts, a beam, red and green lamps.');
  for (const side of [1, -1]) {
    const [x, y] = at(r1, FIN, side * (1.5 * W + 3));
    p('box', `  name gantry-post-${side}`, `  position ${f(X(x))} ${f(Y(y))} 0`, '  size 0.8 0.8 9', '  matref Pole', 'end');
  }
  boxAlong('box', 'gantry-beam', r1, FIN - 1, FIN + 1, 0, 1.5 * W + 4, 9, 1.2, ['matref Pole']);
  for (let i = 0; i < 6; i++) {
    const o = (i - 2.5) * 9;
    boxAlong('box', `gantry-lamp-${i}`, r1, FIN - 1.3, FIN - 1.1, o, 1.2, 9.1, 1, [`matref ${i < 3 ? `StartRed${i}` : 'StartGreen'}`, 'passable']);
  }
}
// Flags along the straights, outside the barriers: a pole and a banner the
// game draws waving (docs/bzw.md, "Banners wave").
const bannerMats = ['BannerRed', 'BannerYellow', 'BannerBlue', 'BannerWhite'];
for (const m of bannerMats) {
  p(`define flag-${m}`, 'mesh',
    '  vertex -0.15 -0.15 0', '  vertex 0.15 -0.15 0', '  vertex 0.15 0.15 0', '  vertex -0.15 0.15 0',
    '  vertex -0.15 -0.15 8', '  vertex 0.15 -0.15 8', '  vertex 0.15 0.15 8', '  vertex -0.15 0.15 8',
    '  vertex 0.15 -0.03 5.5', '  vertex 3.15 -0.03 5.5', '  vertex 3.15 0.03 5.5', '  vertex 0.15 0.03 5.5',
    '  vertex 0.15 -0.03 7.5', '  vertex 3.15 -0.03 7.5', '  vertex 3.15 0.03 7.5', '  vertex 0.15 0.03 7.5',
    ...[[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]].flatMap((v) => ['  face', `    vertices ${v.join(' ')}`, '    matref Pole', '  endface']),
    ...[[8, 9, 13, 12, m], [10, 11, 15, 14, m], [9, 10, 14, 13, 'Pole'], [12, 13, 14, 15, 'Pole'], [8, 11, 10, 9, 'Pole']]
      .flatMap(([a, b, cc, d, mm]) => ['  face', `    vertices ${a} ${b} ${cc} ${d}`, `    matref ${mm}`, '  endface']),
    '  drivethrough', 'end', 'enddef');
}
let flagN = 0;
for (const name of ['R1', 'TOP', 'WEST', 'LT', 'LAND', 'UWEST']) {
  const pc = byName[name];
  for (let u = 30; u < pc.len - 20; u += 50) for (const side of [1, -1]) {
    if (pc.tunnel && u > pc.tunnel[0] - 10 && u < pc.tunnel[1] + 10) continue;
    const o = side * (1.5 * W + 2.5); const [x, y] = at(pc, u, o);
    // off any road and, on the lower level, out from under the upper deck
    const z = zOf(pc.level);
    // off every road on its own level; a lower flag clear of the upper deck's edge
    if (!allS.every(([a, b, lvl]) => (lvl === pc.level ? Math.hypot(a - x, b - y) > 32 : (pc.level === 1 || Math.hypot(a - x, b - y) > 34)))) continue;
    if (pc.level === 0 && x > jumpStart[0] - 10 && x < jumpEnd[0] + 10 && Math.abs(y - jumpStart[1]) < 50) continue;
    if (name === 'TOP' && side < 0) continue; // the stands' side
    p(`group flag-${bannerMats[flagN++ % bannerMats.length]}`, `  spin ${f(pc.head + (side > 0 ? 0 : 180))} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} ${f(z + (pc.level ? DECK : 0))}`, 'end');
  }
}
p('');
// Street lamps on the lower straights: a post outside the barrier, a lit head
// over the road's edge, and a cone of light down to the lanes.
for (const name of ['R1', 'WEST', 'LT']) {
  const pc = byName[name];
  for (let u = 55; u < pc.len - 20; u += 100) for (const side of [1, -1]) {
    if (pc.tunnel && u > pc.tunnel[0] - 15 && u < pc.tunnel[1] + 15) continue;
    const [x, y] = at(pc, u, side * (1.5 * W + 3));
    const [hx, hy] = at(pc, u, side * (1.5 * W - 4));
    // the post off every road; post and head out from under the upper deck and the jump
    if (!allS.every(([a, b, lvl]) => Math.hypot(a - x, b - y) > (lvl === 0 ? 32 : 40) && (lvl === 0 || Math.hypot(a - hx, b - hy) > 40))) continue;
    if (x > jumpStart[0] - 20 && x < jumpEnd[0] + 20 && Math.abs(y - jumpStart[1]) < 60) continue;
    p('box', `  name lamp-${name}-${u}-${side}`, `  position ${f(X(x))} ${f(Y(y))} 0`, '  size 0.3 0.3 8', '  matref Pole', 'end');
    boxAlong('box', `lamp-arm-${name}-${u}-${side}`, pc, u - 0.2, u + 0.2, side * (1.5 * W - 0.5), 3.5, 7.8, 0.2, ['matref Pole', 'passable']);
    p('box', `  name lamphead-${name}-${u}-${side}`, `  position ${f(X(hx))} ${f(Y(hy))} 7.5`, '  size 0.6 0.6 0.3', '  matref LampHead', '  passable', 'end');
    p('cone', `  name lampcone-${name}-${u}-${side}`, `  position ${f(X(hx))} ${f(Y(hy))} ${DECK + 0.05}`, '  size 10 10 7.4', '  divisions 16', '  flipz', '  matref LampCone', '  passable', 'end');
  }
}
p('');


// Searchlight beams: a long cone tilted 45 degrees from upright, drawn only
// (a drawInfo and no faces, so nothing meets it), turning about its base at
// its own `angvel`, degrees a second -- in a BZFlag client too.
const SPOTS = ['SpotRed', 'SpotGreen', 'SpotBlue', 'SpotMagenta', 'SpotCyan', 'SpotYellow'];
function spotDefine(mat, angvel, { tilt = 45, L = 300, r0 = 0.6, r1 = 12, name = `${mat}-${angvel}` } = {}) {
  const N = 12, st = Math.sin(rad(tilt)), ct = Math.cos(rad(tilt));
  const d = [st, 0, ct], e1 = [0, 1, 0], e2 = [-ct, 0, st];
  const v = [], nrm = [], tc = [];
  for (const [t, r] of [[0, r0], [L, r1]]) for (let i = 0; i < N; i++) {
    const a = (2 * Math.PI * i) / N, ca = Math.cos(a), sa = Math.sin(a);
    v.push([0, 1, 2].map((k) => f(d[k] * t + r * (ca * e1[k] + sa * e2[k]))).join(' '));
  }
  for (let i = 0; i < N; i++) { const a = (2 * Math.PI * i) / N; nrm.push([0, 1, 2].map((k) => f(Math.cos(a) * e1[k] + Math.sin(a) * e2[k])).join(' ')); }
  for (let i = 0; i <= N; i++) tc.push(`${f(i / N)} 0.5`, `${f(i / N)} 1`);
  const corners = []; const tris = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const base = corners.length;
    corners.push(`${i} ${i} ${2 * i}`, `${j} ${j} ${2 * (i + 1)}`, `${N + j} ${j} ${2 * (i + 1) + 1}`, `${N + i} ${i} ${2 * i + 1}`);
    tris.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return [`define ${name}`, '  mesh', ...v.map((x) => `    vertex ${x}`), ...nrm.map((x) => `    normal ${x}`), ...tc.map((x) => `    texcoord ${x}`),
    '    drawInfo', `      angvel ${angvel}`, ...corners.map((x) => `      corner ${x}`), '      lod', `        matref ${mat}`, `          tris ${tris.join(' ')}`, '        end', '      end', '    end', '  end', 'enddef'];
}
// Logo arches over the track, as timetrial's: posts outside the barriers and a
// panel wearing the client's own title logo, readable from both ways.
function logoArch(name, pc, u) {
  const base = zOf(pc.level) + (pc.level ? DECK : 0);
  const half = 1.5 * W + 4, bottom = base + 6, top = base + 18;
  const [lx, ly] = at(pc, u, half), [rx, ry] = at(pc, u, -half);
  // posts stand on the ground; none on a lower road, and a lower arch clear of the upper deck
  for (const [x, y] of [[lx, ly], [rx, ry]]) if (!allS.every(([a, b, lvl]) => (lvl === 0 ? Math.hypot(a - x, b - y) > 33 : (pc.level === 1 || Math.hypot(a - x, b - y) > 40)))) return false;
  if (pc.level === 0) for (let o = -half; o <= half; o += 6) { const [x, y] = at(pc, u, o); if (!allS.every(([a, b, lvl]) => lvl === 0 || Math.hypot(a - x, b - y) > 40)) return false; }
  const [mx, my] = at(pc, u, 0);
  if (mx > jumpStart[0] - 40 && mx < jumpEnd[0] + 20 && Math.abs(my - jumpStart[1]) < 60) return false;
  for (const [tag, x, y] of [['l', lx, ly], ['r', rx, ry]]) {
    p('box', `  name arch-${name}-post-${tag}`, `  position ${f(X(x))} ${f(Y(y))} 0`, `  rotation ${f(pc.head)}`, `  size 0.8 0.8 ${f(top + 1)}`, '  matref Pole', 'end');
  }
  boxAlong('box', `arch-${name}-beam`, pc, u - 0.8, u + 0.8, 0, half + 0.8, top, 1, ['matref Pole']);
  // the panel: a thin slab, its two broad faces mapped 0..1 so the logo reads
  const d = dirOf(pc.head), n = dirOf(pc.head + 90), t = 0.3, w = half - 1;
  const corner = (along, side, z) => `  vertex ${f(X(mx + d[0] * along + n[0] * side))} ${f(Y(my + d[1] * along + n[1] * side))} ${f(z)}`;
  p('mesh', `  name arch-${name}-panel`,
    corner(-t, -w, bottom), corner(-t, w, bottom), corner(-t, w, top), corner(-t, -w, top),
    corner(t, -w, bottom), corner(t, w, bottom), corner(t, w, top), corner(t, -w, top),
    '  texcoord 0 0', '  texcoord 1 0', '  texcoord 1 1', '  texcoord 0 1',
    // facing oncoming racers (-d), and the back facing those behind (+d)
    '  face', '    vertices 0 3 2 1', '    texcoords 1 2 3 0', '    matref Logo', '  endface',
    '  face', '    vertices 4 5 6 7', '    texcoords 1 0 3 2', '    matref Logo', '  endface',
    ...[[0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]].flatMap((v) => ['  face', `    vertices ${v.join(' ')}`, '    matref Pole', '  endface']),
    'end');
  return true;
}
p('# Logo arches.');
for (const [name, u] of [['R1', 250], ['TOP', 270], ['WEST', 120], ['LAND', 262], ['UWEST', 480], ['UWEST', 150]]) {
  if (!logoArch(`${name}-${u}`, byName[name], u)) process.stderr.write(`arch ${name}@${u} skipped: not clear\n`);
}
p('');
// The finish beacon: a housing on the gantry's beam and two short white beams
// level with the ground, sweeping round fast, a lighthouse over the line.
{
  const r1 = byName.R1; const [x, y] = at(r1, FIN, 0);
  p('# The finish beacon over the start line.', ...spotDefine('Beacon', 120, { tilt: 90, L: 70, r0: 0.4, r1: 5, name: 'FinishBeacon' }));
  p('box', '  name beacon-housing', `  position ${f(X(x))} ${f(Y(y))} 10.2`, '  size 1.2 1.2 1.2', '  matref SpotHousing', 'end');
  for (const spin of [0, 180]) p('group FinishBeacon', `  spin ${spin} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} 10.8`, 'end');
  p('');
}
// The jump warning: flashing arrowheads on every lane before the pads, and an
// amber line along the landing deck's front edge.
{
  const lt = byName.LT; p('# The jump warning: arrowheads before the pads, the landing deck\'s lit lip.');
  const d = dirOf(lt.head), n = dirOf(lt.head + 90);
  let k = 0;
  for (let u = lt.len - PAD - 70; u <= lt.len - PAD - 10; u += 15) for (const L of Object.values(LANES)) {
    const pt = (du, o) => { const [x, y] = at(lt, u + du, L.o + o); return `  vertex ${f(X(x))} ${f(Y(y))} ${f(DECK + 0.025)}`; };
    p('mesh', `  name chevron-${k++}`, '  drivethrough', pt(4, 0), pt(-2, 7), pt(0, 7), pt(5.5, 0), pt(0, -7), pt(-2, -7),
      '  face', '    vertices 0 3 2 1', '    matref Chevron', '  endface', '  face', '    vertices 0 5 4 3', '    matref Chevron', '  endface', 'end');
  }
  void d; void n;
  const land = byName.LAND;
  boxAlong('box', 'landing-lip', land, 0, 1.2, 0, 1.5 * W, zOf(1) + DECK + 0.005, 0.03, ['matref LipGlow', 'passable']);
  p('');
}
// The pit garage: six open bays south of the top straight, facing the west stand.
const reserved = [];
const parked = []; // tanks in the garage, written once their defines are
{
  const r1 = byName.TOP, s = 1; const u0 = 345, u1 = 425, front = s * (1.5 * W + 8), deep = 14, high = 9;
  const corners = [[u0, front], [u1, front], [u0, front + s * deep], [u1, front + s * deep]].map(([u, o]) => at(r1, u, o));
  if (corners.every(([x, y]) => clearOf(x, y, 2, true))) {
    p('# The pit garage: six open bays facing the west stand, lit inside.');
    boxAlong('box', 'garage-floor', r1, u0, u1, front + s * deep / 2, deep / 2, 0, 0.1, ['matref GarageFloor', 'passable']);
    boxAlong('box', 'garage-back', r1, u0, u1, front + s * (deep + 0.5), 0.5, 0, high, ['matref GarageWall']);
    boxAlong('box', 'garage-roof', r1, u0 - 1, u1 + 1, front + s * (deep / 2 - 1), deep / 2 + 1.5, high, 0.6, ['matref GarageWall']);
    const bay = (u1 - u0) / 6;
    for (let i = 0; i <= 6; i++) boxAlong('box', `garage-wall-${i}`, r1, u0 + bay * i - 0.3, u0 + bay * i + 0.3, front + s * deep / 2, deep / 2, 0, high, ['matref GarageWall']);
    for (let i = 0; i < 6; i++) boxAlong('box', `garage-lamp-${i}`, r1, u0 + bay * (i + 0.5) - 3, u0 + bay * (i + 0.5) + 3, front + s * deep / 2, 1, high - 0.3, 0.2, ['matref GarageLamp', 'passable']);
    // a striped fascia, lit, over the open fronts, and light spilling out of them
    for (let i = 0; i < 16; i++) {
      const a = u0 - 1 + ((u1 - u0 + 2) / 16) * i, b = a + (u1 - u0 + 2) / 16;
      boxAlong('box', `garage-fascia-${i}`, r1, a, b, front - s * 0.6, 0.4, high - 1.6, 1.6, [`matref ${i % 2 ? 'PitWhite' : 'PitRed'}`]);
    }
    boxAlong('box', 'garage-pool', r1, u0, u1, front - s * 4, 4, 0.02, 0.02, ['matref PitPool', 'passable']);
    // a tank parked in every other bay, nose out
    for (let i = 0; i < 6; i += 2) {
      const [tx, ty] = at(r1, u0 + bay * (i + 0.5), front + s * deep / 2);
      parked.push([['obs_red', 'obs_blue', 'obs_green'][i / 2], r1.head - s * 90, tx, ty]);
    }
    const [cx, cy] = at(r1, (u0 + u1) / 2, front + s * deep / 2); reserved.push([cx, cy, (u1 - u0) / 2 + 10]);
    p('');
  } else process.stderr.write('garage skipped: not clear\n');
}
// City towers on free ground, away from the course, lit windows.
const towers = [];
{
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const placed = [];
  p('# City towers on free ground round the course.');
  for (let tries = 0, n = 0; tries < 4000 && n < 34; tries++) {
    const x = (rnd() * 2 - 1) * halfMap - OX, y = (rnd() * 2 - 1) * halfMap - OY;
    const w = 14 + rnd() * 22, d = 14 + rnd() * 22, h = 25 + rnd() * 70;
    const r = Math.hypot(w, d);
    if (!inMap(x, y, r + 5) || !clearOf(x, y, r + 12, true)) continue;
    if ([...placed, ...reserved].some(([px, py, pr]) => Math.hypot(px - x, py - y) < pr + r + 10)) continue;
    // the stands' ground, north of the top straight
    const top = byName.TOP; const yTop = top.start[1];
    if (y > yTop && y < yTop + 120 && x < top.start[0] + 20 && x > top.start[0] - top.len - 20) continue;
    placed.push([x, y, r]); n++;
    const mat = rnd() < 0.55 ? `Glass${1 + Math.floor(rnd() * 4)}` : (rnd() < 0.5 ? 'Windows' : 'Bricks');
    p('box', `  name tower-${n}`, `  position ${f(X(x))} ${f(Y(y))} 0`, `  rotation ${f(Math.floor(rnd() * 4) * 22.5)}`, `  size ${f(w)} ${f(d)} ${f(h)}`, `  matref ${mat}`, 'end');
    towers.push([x, y, h]);
  }
  p('');
}
// Searchlights on the tallest towers' roofs and the stands' roofs, each its
// own colour, speed and way round.
{
  const spots = [...towers].sort((a, b) => b[2] - a[2]).slice(0, 6).map(([x, y, h]) => [x, y, h]);
  const top = byName.TOP;
  for (const u of [135, 385]) { const [x, y] = at(top, u, -(36 + 8 * 6 / 2 - 2)); spots.push([x, y, 2.2 * 6 + 8 + 0.6]); }
  p('# Searchlights sweeping the night sky.');
  const defs = new Set();
  spots.forEach(([x, y, h], i) => {
    const mat = SPOTS[i % SPOTS.length], angvel = (i % 2 ? -1 : 1) * (14 + 5 * (i % 4));
    if (!defs.has(`${mat}-${angvel}`)) { p(...spotDefine(mat, angvel)); defs.add(`${mat}-${angvel}`); }
    p('box', `  name spot-${i}-housing`, `  position ${f(X(x))} ${f(Y(y))} ${f(h)}`, '  size 1.5 1.5 1.5', '  matref SpotHousing', 'end');
    p(`group ${mat}-${angvel}`, `  spin ${(i * 47) % 360} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} ${f(h + 1.5)}`, 'end');
  });
  p('');
}
// Spectators in the stands: the stock tank, sparsely, facing the track.
{
  const { execFileSync } = require('child_process');
  const colours = ['obs_red', 'obs_green', 'obs_blue', 'obs_purple', 'obs_rogue', 'obs_hunter'];
  p('# Spectators: BZFlag\'s stock tank in team colours, written by',
    '# scripts/gen-tank-bzw.mjs, standing still on the stands\' tiers.');
  for (const m of colours) p(execFileSync('node', [new URL('./gen-tank-bzw.mjs', import.meta.url).pathname, '--name', `Spectator-${m}`, '--material', m, '--angvel', '0'], { encoding: 'utf8' }).trimEnd());
  let seed2 = 11; const r2 = () => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647);
  const top = byName.TOP; let k = 0;
  for (const [u0, u1] of [[40, 230], [290, 480]]) for (let n = 0; n < 8; n++) {
    const tier = Math.floor(r2() * 6), u = u0 + 8 + r2() * (u1 - u0 - 16);
    const [x, y] = at(top, u, -(1.5 * W + 6 + 8 * tier + 4));
    p(`group Spectator-${colours[k++ % colours.length]}`, `  spin ${f(top.head + 90 + (r2() - 0.5) * 30)} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} ${f(2.2 * (tier + 1))}`, 'end');
  }
  for (const [m, spin, x, y] of parked) p(`group Spectator-${m}`, `  spin ${f(spin)} 0 0 1`, `  shift ${f(X(x))} ${f(Y(y))} 0.1`, 'end');
  p('');
}
const zone = (pc, u, lines, z = 1) => { const [x, y] = at(pc, u, 0); p('zone', `  position ${f(X(x))} ${f(Y(y))} ${f(zOf(pc.level) + z)}`, ...lines.map((l) => `  ${l}`), 'end', ''); };
p('# Spawn on the start straight before the finish line.');
zone(byName.R1, FIN - 40, ['size 25 28 1', `rotation ${byName.R1.head}`, 'team 0 1 2 3 4']);
zone(byName.R1, FIN, ['size 1 30 10', `rotation ${byName.R1.head}`, 'finishline']);
p('# Flags on the upper west road; three shots each.');
zone(byName.UWEST, 200, ['size 8 25 1', `rotation ${byName.UWEST.head}`, ...['US', 'GM', 'L', 'SW', 'F', 'SB', 'R', 'SH', 'ST', 'ID'].map((t) => `zoneflag ${t} 1`)]);
p('# A lap counts only through every checkpoint, in order.');
zone(byName.TOP, byName.TOP.len / 2, ['size 1 30 10', `rotation ${byName.TOP.head}`, 'checkpoint 1']);
zone(byName.LT, 260, ['size 1 30 10', `rotation ${byName.LT.head}`, 'checkpoint 2']);
zone(byName.UWEST, 100, ['size 1 30 10', `rotation ${byName.UWEST.head}`, 'checkpoint 3']);
zone(byName.SB, R + 140, ['size 1 30 10', `rotation ${byName.SB.head}`, 'checkpoint 4']);
process.stdout.write(out.join('\n'));
if (process.env.LANES_JSON) {
  const lanes = {};
  for (const [lane, L] of Object.entries(LANES)) {
    const pts = [];
    for (const pc of pieces) {
      if (pc.type === 'straight') { for (let u = 0; u <= pc.len; u += 4) { const [x, y] = at(pc, u, L.o); pts.push([X(x), Y(y), pc.level]); } }
      else { const r = laneR(pc.sweep, L.o); const n = Math.ceil(Math.abs(pc.sweep) / 3); for (let i = 0; i <= n; i++) { const a = rad(pc.startHead + (pc.sweep > 0 ? -90 : 90) + pc.sweep * i / n); pts.push([X(pc.center[0] + r * Math.cos(a)), Y(pc.center[1] + r * Math.sin(a)), pc.level]); } }
    }
    lanes[lane] = pts;
  }
  require('fs').writeFileSync(process.env.LANES_JSON, JSON.stringify({ lanes, start: [X(XD), Y(EDGE)], fin: FIN }));
}
process.stderr.write(`size ${SIZE} (map ${2 * SIZE}), lap ${f(pieces.reduce((s, pc) => s + (pc.type === 'straight' ? pc.len : rad(Math.abs(pc.sweep)) * R), 0))} long\noverlaps:\n  ${report.join('\n  ')}\n`);
