/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// Where a tank can get to, and how (docs/bots-plan.md, step 4): a route graph
// over the world for a pilot to follow. Upstream has nothing to copy here --
// Roger looks three ways and goes whichever is most open, and RobotPlayer's
// region graph is flat -- so this is bzo's own.
//
// The world is cut into square columns. A column holds a node for every
// surface a tank fits on there: the ground, and each flat top above it. The
// moves between nodes are the only ways a tank changes level in BZFlag, and
// none of them is a ramp -- a slope holds a tank up but is never driven up:
//
//   walk   to a neighbouring column on the same level, or up a step no taller
//          than `_maxBumpHeight`
//   drop   off an edge, to the highest surface below
//   bridge straight over a gap one column wide, which a tank longer than it
//          drives across without falling
//   jump   up onto a surface one jump reaches, from where a full-speed jump
//          comes down on its edge
//   teleport  through a teleporter's face, from in front of it to in front of
//          the face it sends to (`world.teleporterLinks`), on whatever level
//          that is -- on hix the corner teleporters are the lifts to the
//          bases. Only a face that sends to one place: one that sends to
//          several picks at random, and a route cannot count on it.
//
// In upstream's frame, as the pilot is: (x, y) on the ground and z up. The
// grid's rows run from the north edge south, so a map whose size is not a
// whole number of columns is cut from its north-west corner.
//
// Built once per world. The moves are worked out the first time a route is
// asked for, and each destination gets one backwards search, kept; a route
// from anywhere to it is then a walk downhill.

import { getWingsJumpVelocity } from './flags.mjs';
import { getShotTeleporterCrossing } from './teleport.mjs';
import {
  findShotSegmentImpact,
  findTankObstacle,
  getColliderLocalPoint,
  getObstacleBase,
  isPyramidFlatTop,
  getPyramidHeight,
  meshFlatTopsAt,
} from './collision.mjs';

export const NAV_CELL = 4;
const BUCKET = 32;
// A tank standing still, turned any way: a circle a little under its half
// length, which is what a corridor has to fit for a tank to turn in it.
const STAND_RADIUS = 1.6;
// How far from a column's centre a wall thinner than a column still fills it
// for a flight: half the column's diagonal, so one anywhere in the column is
// in it -- a one-unit wall run diagonally between two centres is no gap.
// Anything thicker keeps `STAND_RADIUS`, so a tank driving off a platform's
// edge is not taken to hit the platform it leaves.
const THIN_SOLID_MARGIN = NAV_CELL * Math.SQRT1_2;
// A tank driving, rather than standing, sweeps out to its half length as it
// turns. A node with something solid inside that is tight -- passable, as a
// standing tank fits, but a corner a tank turning round it catches and
// wedges on, as on the ribs of hix's support trusses -- and a route pays to
// pass through one, so it goes round with room where it has the choice.
const TIGHT_RADIUS = 3;
const TIGHT_COST = 0.25;
// Straightening a route: how far ahead it looks, and how often a line is
// sampled.
const SMOOTH_LOOKAHEAD = 40;
const STRAIGHT_SAMPLE = 1;
// The room a straightened leg keeps from anything solid either side of it:
// the tight radius, so it is no closer than the grid route allows itself.
const STRAIGHT_CLEARANCE = TIGHT_RADIUS;
// How far a grid route beside something may stray from a straight leg and
// still be taken for one: the step of a diagonal walked across and along.
const ZIGZAG_SLACK = NAV_CELL * 0.75;
// A step a tank drives up without a jump, where the world states none:
// upstream's `_maxBumpHeight` default.
const DEFAULT_STEP_UP = 0.33;
// Flights: the forward speeds tried, the step an arc is flown in, how far
// one can reach and how long it can last, the tank's height against what it
// flies over, and the seconds a jump or a drive-off costs to set up -- a jump
// most, since it is taken square and from a standstill, and in the air a tank
// cannot dodge.
const FLIGHT_SPEEDS = [1, 0.6, 0.3];
// How far a flight's landing may be missed by, to the side or long, and still
// come down on the same surface.
const LANDING_ROOM = NAV_CELL;
const FLIGHT_STRIDE = 2;
const FLIGHT_STEP = NAV_CELL / 2;
const FLIGHT_MAX_STEP_SECONDS = 0.1;
// How far above an edge a jumping tank's nose has to be as it gets there.
const JUMP_NOSE_CLEARANCE = 1;
const FLIGHT_REACH = 120;
const FLIGHT_MAX_SECONDS = 6;
const TANK_TALL = 2;
const JUMP_SETUP_SECONDS = 1;
const FLIGHT_SETUP_SECONDS = 0.25;
const BRIDGE_COST = 0.05;
// Fields kept at once, and the longest route walked.
const MAX_FIELDS = 32;
const MAX_ROUTE_NODES = 4000;
// A jump or a drive-off that lands in a foe's sight -- on his level, within
// his shot's reach, nothing in between -- costs this many seconds more, so a
// way round, or along the tops, is taken when one is near enough. How many
// nodes that search may open before it settles for the plain route; and the
// heights a foe's shot and a landed tank are seen at.
const EXPOSED_LANDING_SECONDS = 10;
const MAX_SAFE_EXPANSIONS = 20000;
const FOE_MUZZLE = 1.57;
const LANDED_BODY = 1;
// How much a unit of height counts against a unit across, choosing the node a
// point stands on.
const NODE_HEIGHT_WEIGHT = 10;
const NODE_SEARCH_RINGS = 3;
const DIRECTIONS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

// Jumping onto something `rise` up from `edge` away, at a forward speed of
// the tank's own choosing -- a jump keeps whatever speed it left with, so the
// speed is the one thing a jumper decides. Two things must both hold: the
// tank's front reaches the edge only once its underside is above the top, on
// the way up; and it is over the top, `JUMP_LAND_MARGIN` past the edge, before
// it falls back below it. `jump` is { velocity, gravity, tankSpeed }.
export const JUMP_FRONT = 3;
export const JUMP_LAND_MARGIN = 4;

function jumpTimes(jump, rise) {
  const v = jump.velocity;
  const g = -jump.gravity;
  const disc = (v * v) - (2 * g * rise);
  if (!(g > 0) || disc < 0) return null;
  const root = Math.sqrt(disc);
  return { up: Math.max(0, (v - root) / g), down: (v + root) / g };
}

// The distances from an edge a jump onto it can be made from, or null where
// none can.
export function jumpRange(jump, rise, longest = Infinity) {
  const times = jumpTimes(jump, rise);
  if (!times) return null;
  const { up, down } = times;
  const min = up > 0
    ? ((JUMP_LAND_MARGIN / down) + (JUMP_FRONT / up)) / ((1 / up) - (1 / down))
    : JUMP_FRONT;
  const max = Math.min((jump.tankSpeed * down) - JUMP_LAND_MARGIN, longest);
  return min <= max ? { min, max } : null;
}

// The forward speed, as a fraction of the tank's, to jump at from `edge` away:
// just enough to land past the margin, with a little to spare. `tooClose` or
// `tooFar` when no speed does it from here.
export function planJump(jump, rise, edge) {
  const times = jumpTimes(jump, rise);
  if (!times) return null;
  const lowest = (edge + JUMP_LAND_MARGIN) / times.down;
  const highest = Math.min(times.up > 0 ? (edge - JUMP_FRONT) / times.up : Infinity, jump.tankSpeed);
  if (lowest > highest) return lowest > jump.tankSpeed ? { tooFar: true } : { tooClose: true };
  const chosen = Math.min(highest, lowest * JUMP_SPEED_SPARE);
  return { speed: chosen / jump.tankSpeed };
}
const JUMP_SPEED_SPARE = 1.1;

// The heights the obstacles over (x, y) fill, a tank's radius out from it, as
// [bottom, top] pairs. A box, a base or a teleporter by its own footprint; a
// pyramid as its whole height; a mesh by its bounds -- generous for both,
// which only ever costs a flight that would have worked.
function solidsAt(obstacles, x, y) {
  const out = [];
  for (const obs of obstacles) {
    if (obs.driveThrough) continue;
    const b = obstacleFootprint(obs);
    const thin = obs.type !== 'mesh' && Math.min(halfWidth(obs), halfBreadth(obs)) < NAV_CELL / 2;
    const margin = thin ? THIN_SOLID_MARGIN : STAND_RADIUS;
    if (x < b.minX - margin || x > b.maxX + margin
      || y < b.minY - margin || y > b.maxY + margin) continue;
    const bottom = getObstacleBase(obs);
    let top;
    if (obs.type === 'mesh') {
      top = meshTop(obs);
    } else {
      const local = getColliderLocalPoint(x, y, obs);
      if (Math.abs(local.x) > halfWidth(obs) + margin
        || Math.abs(local.y) > halfBreadth(obs) + margin) continue;
      top = bottom + (obs.type === 'pyramid' ? getPyramidHeight(obs) : height(obs));
    }
    if (Number.isFinite(top) && top > bottom) out.push([bottom, top]);
  }
  return out;
}

function halfWidth(obs) {
  return obs.size ? obs.size[0] : NaN;
}

function halfBreadth(obs) {
  return obs.size ? obs.size[1] : NaN;
}

function height(obs) {
  return (obs.size && obs.size[2]) || 0;
}

function meshTop(obs) {
  return obs.bounds.maxZ;
}

// What an obstacle covers on the ground, as an axis-aligned box: a mesh's
// bounds, and anything else a circle round its centre that holds every
// corner whatever its angle.
function obstacleFootprint(obs) {
  if (obs.bounds) return obs.bounds;
  const reach = obs.size ? Math.hypot(obs.size[0], obs.size[1]) : 0;
  const pos = obs.pos || [NaN, NaN, 0];
  return { minX: pos[0] - reach, maxX: pos[0] + reach, minY: pos[1] - reach, maxY: pos[1] + reach };
}

// The flat tops an obstacle offers over (x, y), as heights.
function topsAt(obs, x, y) {
  if (obs.driveThrough || obs.kind === 'teleporter') return [];
  if (obs.type === 'mesh') return meshFlatTopsAt(obs, x, y);
  const local = getColliderLocalPoint(x, y, obs);
  if (Math.abs(local.x) > halfWidth(obs) || Math.abs(local.y) > halfBreadth(obs)) return [];
  if (obs.type === 'pyramid') {
    return isPyramidFlatTop(obs) ? [getObstacleBase(obs) + getPyramidHeight(obs)] : [];
  }
  return [getObstacleBase(obs) + height(obs)];
}

// `world`: { obstacles, mapSize, waterLevel?, maxBumpHeight?, jump: { velocity,
// gravity, tankSpeed, flaps? } | null }. `jump` null is a world nobody jumps in;
// `flaps`, for Wings, is how many more jumps it takes in the air.
export function buildNavGraph(world) {
  const { obstacles, mapSize } = world;
  // The world's `_maxBumpHeight` (`maxBumpHeight`): how high a step a tank
  // drives up, and so what counts as the same level. Archipelago's is 1.
  const stepUp = Number.isFinite(world.maxBumpHeight) && world.maxBumpHeight >= 0
    ? world.maxBumpHeight : DEFAULT_STEP_UP;
  const half = mapSize / 2;
  const columns = Math.floor(mapSize / NAV_CELL);
  // Column `cx` is centred at x = origin + cx * NAV_CELL, and row `cy` at
  // y = north - cy * NAV_CELL.
  const origin = -half + (NAV_CELL / 2);
  const north = -origin;
  const water = Number.isFinite(world.waterLevel) ? world.waterLevel : -Infinity;
  // Oscillation Overthruster (`phasing`): a tank on the ground drives through
  // buildings, so the ground is a level everywhere, inside them too. A node
  // inside one is marked `inside`, and no flight leaves from it: the flag
  // goes on take-off, so the landing holds, and gone inside a building it
  // leaves the tank stuck in it.
  const phasing = world.phasing === true;

  // A tank whose centre crosses a teleporter's face is sent through it, so a
  // walk or a straight drive across one is not a move on this level at all:
  // the only way through a face is a teleport move, below. Only the posts
  // round a face collide, so without this a teleporter reads as open ground,
  // and on hix every route into a corner went straight through the lift there.
  // The same doorway test a tank is teleported by (`createTankTeleporter`).
  // Each is asked only of a move that comes within its footprint, which on
  // its own is most of the time a graph takes to build.
  const teleporters = obstacles.filter((obs) => obs.kind === 'teleporter')
    .map((obs) => ({ obs, box: obstacleFootprint(obs), pad: (obs.border || 0) + 1 }));
  const crossesTeleporter = (ax, ay, bx, by, z) => teleporters.some(({ obs, box, pad }) => {
    if (Math.max(ax, bx) < box.minX - pad || Math.min(ax, bx) > box.maxX + pad
      || Math.max(ay, by) < box.minY - pad || Math.min(ay, by) > box.maxY + pad) return false;
    return getShotTeleporterCrossing({ x: ax, y: ay, z: z + 0.01 }, { x: bx, y: by, z: z + 0.01 }, obs) !== null;
  });

  // Obstacles by area, so a standing test asks only the ones near it.
  const bucketCount = Math.ceil(mapSize / BUCKET);
  const buckets = Array.from({ length: bucketCount * bucketCount }, () => []);
  const bucketOf = (value) => Math.max(0, Math.min(bucketCount - 1, Math.floor((value + half) / BUCKET)));
  for (const obs of obstacles) {
    const b = obstacleFootprint(obs);
    for (let bx = bucketOf(b.minX - THIN_SOLID_MARGIN); bx <= bucketOf(b.maxX + THIN_SOLID_MARGIN); bx++) {
      for (let by = bucketOf(b.minY - THIN_SOLID_MARGIN); by <= bucketOf(b.maxY + THIN_SOLID_MARGIN); by++) {
        buckets[(by * bucketCount) + bx].push(obs);
      }
    }
  }
  const near = (x, y) => buckets[(bucketOf(y) * bucketCount) + bucketOf(x)];

  // Every node, and each column's nodes from lowest to highest.
  const nodes = [];
  const columnNodes = new Array(columns * columns);
  // The heights each column's obstacles fill, as bottom, top pairs, so an
  // arc through the air asks a lookup rather than a collision test. One
  // packed table for the whole grid: column `c`'s pairs run from
  // `solidStart[c]` to `solidStart[c + 1]`.
  const solidStart = new Int32Array((columns * columns) + 1);
  const solidPairs = [];
  const edgeMargin = STAND_RADIUS + 0.3;
  for (let cy = 0; cy < columns; cy++) {
    for (let cx = 0; cx < columns; cx++) {
      const x = origin + (cx * NAV_CELL);
      const y = north - (cy * NAV_CELL);
      solidStart[(cy * columns) + cx] = solidPairs.length;
      if (Math.abs(x) > half - edgeMargin || Math.abs(y) > half - edgeMargin) continue;
      const local = near(x, y);
      const levels = new Set([0]);
      for (const obs of local) for (const top of topsAt(obs, x, y)) levels.add(Math.round(top * 100) / 100);
      for (const [bottom, top] of solidsAt(local, x, y)) solidPairs.push(bottom, top);
      const here = [];
      for (const z of [...levels].sort((a, b) => a - b)) {
        if (z <= water) continue;
        const inside = Boolean(findTankObstacle(local, x, y, z + 0.01, { radius: STAND_RADIUS }));
        if (inside && !(phasing && z === 0)) continue;
        const id = nodes.length;
        nodes.push(inside ? { id, cx, cy, x, y, z, inside } : { id, cx, cy, x, y, z });
        here.push(id);
      }
      if (here.length) columnNodes[(cy * columns) + cx] = here;
    }
  }
  solidStart[columns * columns] = solidPairs.length;
  const solidData = Float64Array.from(solidPairs);

  const jump = world.jump;
  const tankSpeed = world.tankSpeed ?? jump?.tankSpeed ?? 25;
  // The pull downward: BZDB's gravity, negative down, turned round.
  const gravity = -(jump?.gravity ?? world.gravity ?? -9.8);
  // Flaps a jump may take in the air: Wings' `_wingsJumpCount` less the
  // take-off.
  const jumpFlaps = Math.max(0, Math.floor(jump?.flaps ?? 0));
  const column = (cx, cy) => (cx < 0 || cy < 0 || cx >= columns || cy >= columns
    ? null
    : columnNodes[(cy * columns) + cx] || null);
  const columnOf = (x) => Math.round((x - origin) / NAV_CELL);
  const rowOf = (y) => Math.round((north - y) / NAV_CELL);

  // The moves out of a node, worked out the first time a search reaches it
  // and kept: the jump scan is the expensive part of a search, and the world
  // does not change under it. A big map has hundreds of thousands, so they
  // are packed rather than an object each: one row per move across the
  // `move*` arrays, a node's rows running from `moveStart` for `moveCount`,
  // and a flight's details in the `flight*` arrays at the row's `moveFlight`.
  const moveStart = new Int32Array(nodes.length).fill(-1);
  const moveCount = new Uint16Array(nodes.length);
  const moveTable = new PackedRows({ to: Int32Array, cost: Float64Array, kind: Uint8Array, flight: Int32Array });
  // A teleport move's face, by its row: few enough to keep as objects.
  const teleportRows = new Map();
  const flightTable = new PackedRows({
    speed: Float64Array, dx: Float64Array, dy: Float64Array, launch: Float64Array, air: Float64Array,
    flaps: Uint8Array,
  });
  const ensureMoves = (id) => {
    if (moveStart[id] >= 0) return;
    const out = computeMoves(nodes[id]);
    moveStart[id] = moveTable.length;
    moveCount[id] = out.length;
    for (const move of out) {
      let flight = -1;
      if (move.flight) {
        flight = flightTable.length;
        flightTable.push(move.flight.speed, move.flight.dx, move.flight.dy, move.flight.launch, move.flight.air,
          move.flight.flaps ?? 0);
      }
      if (move.teleport) teleportRows.set(moveTable.length, move.teleport);
      moveTable.push(move.to, move.cost,
        (move.jump ? MOVE_JUMP : 0) | (move.bridge ? MOVE_BRIDGE : 0), flight);
    }
  };
  // A move row as the route reports it.
  const moveStep = (row) => {
    const kind = moveTable.columns.kind[row];
    const f = moveTable.columns.flight[row];
    const flights = flightTable.columns;
    return {
      jump: (kind & MOVE_JUMP) !== 0,
      bridge: (kind & MOVE_BRIDGE) !== 0,
      teleport: teleportRows.get(row) ?? null,
      flight: f < 0 ? null : {
        jump: (kind & MOVE_JUMP) !== 0,
        speed: flights.speed[f],
        dx: flights.dx[f],
        dy: flights.dy[f],
        launch: flights.launch[f],
        air: flights.air[f],
        flaps: flights.flaps[f],
      },
    };
  };
  // Whether a node is tight, asked the first time a move onto it is costed:
  // unknown, no or yes.
  const tightKnown = new Int8Array(nodes.length).fill(-1);
  const tight = (id) => {
    if (tightKnown[id] < 0) {
      const n = nodes[id];
      // Phasing, nothing on the ground is in the way.
      tightKnown[id] = !(phasing && n.z === 0)
        && findTankObstacle(near(n.x, n.y), n.x, n.y, n.z + 0.01, { radius: TIGHT_RADIUS }) ? 1 : 0;
    }
    return tightKnown[id] === 1;
  };
  // Whether a tank driving from `a` to (`bx`, `by`) at height `z` meets
  // something on the way that the columns' own tests, a tank's radius round
  // each centre, fall short of: a wall thinner than a column standing
  // between two -- a fort's curved wall, built as a mesh, on mw-remix. Open
  // ground half way is the end of it. Anything there is driven through a
  // step at a time, each step tested going on from the last, so a lone
  // mesh face stops only a tank driving into its front, as upstream's does
  // (`meshFaceBlocksDirection`) -- tricolor's tower doors let a tank out and
  // not back in -- and a solid wall meets the tank at its near face.
  const blockedOnTheWay = (a, bx, by, z) => {
    const mx = (a.x + bx) / 2;
    const my = (a.y + by) / 2;
    if (!findTankObstacle(near(mx, my), mx, my, z, { radius: STAND_RADIUS })) return false;
    // Steps under a tank's breadth, so each overlaps the last.
    const steps = Math.ceil(Math.hypot(bx - a.x, by - a.y) / STAND_RADIUS);
    let px = a.x;
    let py = a.y;
    for (let i = 1; i <= steps; i++) {
      const x = a.x + (((bx - a.x) * i) / steps);
      const y = a.y + (((by - a.y) * i) / steps);
      if (findTankObstacle(near(x, y), x, y, z, { radius: STAND_RADIUS, fromX: px, fromY: py, fromZ: z })) return true;
      px = x;
      py = y;
    }
    return false;
  };
  const wallBetween = (a, b) => !(phasing && a.z === 0 && b.z === 0)
    && blockedOnTheWay(a, b.x, b.y, Math.max(a.z, b.z) + 0.01);
  const computeMoves = (node) => {
    const out = [];
    // A direction is a step in columns and rows; a row step is south.
    for (const [dx, dy] of DIRECTIONS) {
      const diagonal = dx !== 0 && dy !== 0;
      const ahead = column(node.cx + dx, node.cy + dy);
      if (ahead) {
        const step = NAV_CELL * (diagonal ? Math.SQRT2 : 1);
        // Same level or a step up: walk. A diagonal may not cut a corner.
        for (const id of ahead) {
          const rise = nodes[id].z - node.z;
          if (rise > stepUp || rise < -stepUp) continue;
          if (diagonal && !(levelNear(column(node.cx + dx, node.cy), node.z)
            && levelNear(column(node.cx, node.cy + dy), node.z))) continue;
          if (crossesTeleporter(node.x, node.y, nodes[id].x, nodes[id].y, node.z)) continue;
          if (wallBetween(node, nodes[id])) continue;
          out.push({ to: id, cost: (step / tankSpeed) + (tight(id) ? TIGHT_COST : 0), jump: false });
        }
      }
      // Across a gap: a tank is held up while any of its box is over a
      // surface, so one longer than the gap drives straight over it. One
      // empty column, open air at this level, to the same level beyond.
      if (!diagonal && !levelNear(ahead, node.z)) {
        const beyond = column(node.cx + (dx * 2), node.cy + (dy * 2));
        // Driven across, so a lone face crossed from behind -- a door out of
        // a tower -- lets it by (`blockedOnTheWay`); and at the higher of the
        // two levels, so a step a tank climbs is one: the column at its foot
        // has no node, a tank's radius there meeting the step's side, and a
        // base half a unit up on archipelago (`_maxBumpHeight 1`) is driven
        // onto across it.
        if (beyond) {
          for (const id of beyond) {
            if (Math.abs(nodes[id].z - node.z) > stepUp) continue;
            if (crossesTeleporter(node.x, node.y, nodes[id].x, nodes[id].y, node.z)) continue;
            if (blockedOnTheWay(node, nodes[id].x, nodes[id].y, Math.max(node.z, nodes[id].z) + 0.01)) continue;
            out.push({ to: id, cost: ((2 * NAV_CELL) / tankSpeed) + BRIDGE_COST, jump: false, bridge: true });
          }
        }
      }
      flights(node, dx, dy, out);
    }
    for (const move of teleportMoves().get(node.id) || []) out.push(move);
    return out;
  };

  // Every teleport move, by the node it leaves from, worked out once.
  let teleports = null;
  const teleportMoves = () => {
    if (teleports) return teleports;
    teleports = new Map();
    const byIndex = new Map();
    for (const obs of obstacles) {
      if (obs.kind === 'teleporter' && Number.isInteger(obs.teleporterIndex)) byIndex.set(obs.teleporterIndex, obs);
    }
    const destinations = new Map();
    for (const link of world.teleporterLinks || []) {
      if (!destinations.has(link.sourceFaceId)) destinations.set(link.sourceFaceId, new Set());
      destinations.get(link.sourceFaceId).add(link.destFaceId);
    }
    // Where a face is, and the way out of it: face 0 is the teleporter's
    // local +x side, face 1 its -x side.
    const faceOf = (faceId) => {
      const obs = byIndex.get(Math.floor(faceId / 2));
      if (!obs) return null;
      const sign = faceId % 2 === 0 ? 1 : -1;
      const angle = obs.angle || 0;
      const nx = Math.cos(angle) * sign;
      const ny = Math.sin(angle) * sign;
      const half = obs.size[0] + (obs.border || 0);
      // The frame a crossing turns by, as `transformShotThroughTeleporter`
      // has it: in through face 0 or out through face 1 at the teleporter's
      // own angle, the other way round half a turn off it.
      const inAngle = angle + (faceId % 2 === 0 ? 0 : Math.PI);
      const outAngle = angle + (faceId % 2 === 1 ? 0 : Math.PI);
      // Half the doorway between the frame's legs: the breadth, which
      // includes the border, less one border (`Teleporter::isCrossing`).
      const opening = obs.size[1] - (obs.border || 0);
      return { x: obs.pos[0], y: obs.pos[1], z: obs.pos[2] || 0, nx, ny, half, opening, inAngle, outAngle };
    };
    // A node on the face's own level and in front of it: the nearest node
    // to a spot against a wall can be round the other side.
    const frontNode = (face) => {
      const id = nodeAt(face.x + (face.nx * (face.half + TELEPORT_APPROACH)),
        face.y + (face.ny * (face.half + TELEPORT_APPROACH)), face.z + 0.01);
      if (id === null || Math.abs(nodes[id].z - face.z) > stepUp) return null;
      const ahead = ((nodes[id].x - face.x) * face.nx) + ((nodes[id].y - face.y) * face.ny);
      return ahead > face.half ? id : null;
    };
    for (const [obsIndex] of byIndex) {
      for (const faceId of [obsIndex * 2, (obsIndex * 2) + 1]) {
        const linked = destinations.get(faceId);
        if (linked && linked.size > 1) continue;
        // A face with no link sends to its teleporter's other face.
        const destId = linked ? [...linked][0] : faceId + (faceId % 2 === 0 ? 1 : -1);
        const source = faceOf(faceId);
        const dest = faceOf(destId);
        if (!source || !dest) continue;
        const from = frontNode(source);
        const to = frontNode(dest);
        if (from === null || to === null || from === to) continue;
        if (!teleports.has(from)) teleports.set(from, []);
        teleports.get(from).push({
          to,
          cost: ((2 * TELEPORT_APPROACH) / tankSpeed) + TELEPORT_COST,
          jump: false,
          // `turn`: how far the crossing turns the tank, so a pilot can come
          // in at the heading that leaves it facing the way on.
          teleport: {
            x: source.x, y: source.y, dx: -source.nx, dy: -source.ny, turn: dest.outAngle - source.inAngle,
            opening: source.opening,
          },
        });
      }
    }
    return teleports;
  };

  // The flights out of a node along one of the eight directions: jumps from
  // where it stands, and drives off the edge ahead, each at a few forward
  // speeds -- a flight keeps the speed it left with, so the speed is the one
  // thing a pilot decides. Each arc is flown against the columns' solids and
  // lands on the first surface it comes down onto; one that runs into
  // anything on the way is no flight. A direction with nothing but the same
  // floor ahead has no flight worth taking and is not flown at all.
  const flights = (node, dx, dy, out) => {
    if (node.inside) return;
    // Neighbouring columns fly nearly the same arcs, so flights leave from
    // every other column each way, and a route walks to one.
    if (node.cx % FLIGHT_STRIDE !== 0 || node.cy % FLIGHT_STRIDE !== 0) return;
    const length = Math.hypot(dx, dy);
    const ux = dx / length;
    const uy = -dy / length;
    const columnAt = (d) => {
      const cx = columnOf(node.x + (ux * d));
      const cy = rowOf(node.y + (uy * d));
      return { cx, cy, ids: column(cx, cy), solid: inGrid(cx, cy) ? (cy * columns) + cx : -1 };
    };
    // The same column's solids alone, for the arcs' inner loop: -1 off the
    // grid, as `isBlocked` takes it.
    const solidAt = (d) => {
      const cx = columnOf(node.x + (ux * d));
      const cy = rowOf(node.y + (uy * d));
      return inGrid(cx, cy) ? (cy * columns) + cx : -1;
    };
    // Where the surface underfoot ends along this line, and whether anything
    // different lies within a flight's reach at all.
    let edge = null;
    let different = false;
    // A wall standing on this floor short of the edge: no driving off past
    // it, however level the floor runs on beyond. A jump's own arc is tested
    // against it as it flies.
    let walled = false;
    for (let d = FLIGHT_STEP; d <= FLIGHT_REACH; d += FLIGHT_STEP) {
      const { ids, solid } = columnAt(d);
      const level = ids && ids.some((id) => Math.abs(nodes[id].z - node.z) <= stepUp);
      if (level && isBlocked(solid, node.z + stepUp)) walled = true;
      if (!level) {
        if (edge === null) edge = d;
        different = true;
        break;
      }
      if (ids.some((id) => Math.abs(nodes[id].z - node.z) > stepUp)) different = true;
    }
    if (!different) return;
    // A drive-off leaves along an edge with floor to either side of it, not
    // off a corner's point, where a pilot a little off the line goes over
    // the side early or turns back short of the drop.
    if (edge !== null && !walled) {
      const before = Math.max(0, edge - FLIGHT_STEP);
      const px = node.x + (ux * before);
      const py = node.y + (uy * before);
      const side = (sign) => levelNear(column(columnOf(px - (uy * LANDING_ROOM * sign)),
        rowOf(py + (ux * LANDING_ROOM * sign))), node.z);
      if (!side(1) || !side(-1)) walled = true;
    }
    const best = new Map();
    const launches = jump ? [false, true] : [false];
    for (const jumping of launches) {
      if (!jumping && (edge === null || walled)) continue;
      // Wings flaps on the way: none, and then each count up to what the
      // world allows, every one at the top of the arc before it.
      for (let flaps = 0; flaps <= (jumping ? jumpFlaps : 0); flaps++) for (const share of FLIGHT_SPEEDS) {
        const u = share * tankSpeed;
        // A drive-off leaves when the tank's back clears the edge; a jump,
        // from where it stands.
        const launch = jumping ? 0 : edge - (NAV_CELL / 2) + JUMP_FRONT;
        const vz = jumping ? jump.velocity : 0;
        // A step across, or a tenth of a second where that is shorter: a
        // slow jump climbs a couple of metres in one step across, which is
        // clean over a floor slab hanging above the takeoff.
        const dt = Math.min(FLIGHT_STEP / u, FLIGHT_MAX_STEP_SECONDS);
        let previous = node.z;
        let landed = null;
        let time = 0;
        // The arc since the last flap: from `z0` at `t0`, rising at `v0`.
        let t0 = 0;
        let z0 = node.z;
        let v0 = vz;
        let flapsLeft = flaps;
        // Time spent held under a ceiling, when the tank goes nowhere.
        let held = 0;
        const along = (t) => launch + (u * (t - held));
        const longest = FLIGHT_MAX_SECONDS + (flaps * 2 * (jump?.velocity ?? 0) / gravity);
        for (let t = dt; t <= longest; t += dt) {
          if (flapsLeft > 0 && v0 - (gravity * (t - t0)) <= 0) {
            z0 += (v0 * (t - t0)) - (0.5 * gravity * (t - t0) * (t - t0));
            v0 = getWingsJumpVelocity(jump.velocity, v0 - (gravity * (t - t0)));
            t0 = t;
            flapsLeft--;
          }
          const rising = v0 - (gravity * (t - t0));
          const z = z0 + (v0 * (t - t0)) - (0.5 * gravity * (t - t0) * (t - t0));
          const solid = solidAt(along(t));
          if (solid < 0) break;
          const ids = rising < 0 ? columnNodes[solid] : null;
          if (ids) {
            for (const id of ids) {
              const level = nodes[id].z;
              if (level <= previous + 0.01 && level >= z) landed = id;
            }
          }
          if (landed !== null) {
            time = t;
            break;
          }
          // The tank's front too, half a tank ahead of where its centre is,
          // and with room to spare: a jump onto a box whose centre clears
          // the edge can still meet the box's face with its nose, and one
          // that clears it by a hair from the planned spot does not from a
          // pace further on, which is as close as a pilot takes off.
          // And its back, rising: a jump from under a roof's edge has its
          // centre out from under it while its tail still meets it.
          // Rising into something overhead -- a roof over the last column
          // too, so not a wall met side on -- the tank is held where it met
          // it until gravity has taken its rise, then falls from there, as
          // upstream's collision keeps it (LocalPlayer.cxx: a downward
          // normal cancels no horizontal speed, and the move is refused
          // until the tank stops rising). A base under a fort's roof ring
          // is reached that way.
          if (rising > 0 && z >= previous && isBlocked(solid, z) && !isBlocked(solid, previous)
            && isBlocked(solidAt(along(t - dt)), z)) {
            const hold = (rising + (gravity * dt)) / gravity;
            held += hold;
            t0 = t - dt + hold;
            z0 = previous;
            v0 = 0;
            t = t0;
            continue;
          }
          if (z < -1 || isBlocked(solid, z)) break;
          if (rising > 0 && (isBlocked(solidAt(along(t) + JUMP_FRONT), z - JUMP_NOSE_CLEARANCE)
            || isBlocked(solidAt(along(t) - JUMP_FRONT), z))) break;
          previous = z;
        }
        if (landed === null || landed === node.id || flapsLeft > 0) continue;
        if (!jumping && nodes[landed].z >= node.z - stepUp) continue;
        if (!landingHasRoom(nodes[landed], ux, uy)) continue;
        const cost = (launch / u) + time + (jumping ? JUMP_SETUP_SECONDS : FLIGHT_SETUP_SECONDS);
        if ((best.get(landed)?.cost ?? Infinity) <= cost) continue;
        best.set(landed, {
          to: landed,
          cost,
          jump: jumping,
          flight: {
            jump: jumping, speed: share, dx: ux, dy: uy, launch, air: time, flaps,
          },
        });
      }
    }
    for (const move of best.values()) out.push(move);
  };

  // A pilot's landing is never exactly the one flown: the same surface a
  // cell to either side of it and a cell further on, or the flight is a
  // corner a small miss falls off. A slower flight that only clips the tip
  // of a turned base is dropped, and a faster one that lands well onto it
  // is the way up.
  const landingHasRoom = (landing, ux, uy) => {
    const offsets = [[-uy, ux], [uy, -ux], [ux, uy]];
    return offsets.every(([ox, oy]) => levelNear(
      column(columnOf(landing.x + (ox * LANDING_ROOM)), rowOf(landing.y + (oy * LANDING_ROOM))),
      landing.z,
    ));
  };

  const inGrid = (cx, cy) => cx >= 0 && cy >= 0 && cx < columns && cy < columns;
  const isBlocked = (cell, bottom) => {
    if (cell < 0) return false;
    for (let i = solidStart[cell]; i < solidStart[cell + 1]; i += 2) {
      if (bottom < solidData[i + 1] - 0.01 && bottom + TANK_TALL > solidData[i]) return true;
    }
    return false;
  };

  function levelNear(ids, z) {
    if (!ids) return false;
    return ids.some((id) => Math.abs(nodes[id].z - z) <= stepUp);
  }

  // The node a point is standing on: the surface nearest it, within a column
  // either side. Height counts for far more than distance across, because a
  // surface too narrow for a node of its own in this column -- a bridge, a
  // beam -- still has them in the next, and the ground under it is not where
  // the tank is.
  const nodeAt = (x, y, given) => {
    // A burrowed tank, under the ground, stands on it: nothing is lower.
    const z = Math.max(0, given);
    const cx = columnOf(x);
    const cy = rowOf(y);
    // Ring by ring: a tank against a wall stands where no column fits a
    // node, and the nearest that does may be a couple of columns off.
    let best = null;
    for (let ring = 1; ring <= NODE_SEARCH_RINGS && !best; ring++) {
      for (let ox = -ring; ox <= ring; ox++) {
        for (let oy = -ring; oy <= ring; oy++) {
          const ids = column(cx + ox, cy + oy);
          if (!ids) continue;
          for (const id of ids) {
            const node = nodes[id];
            if (node.z > z + stepUp) continue;
            const dist = Math.hypot(node.x - x, node.y - y) + (NODE_HEIGHT_WEIGHT * Math.abs(node.z - z));
            if (!best || dist < best.dist) best = { id, dist };
          }
        }
      }
    }
    return best ? best.id : null;
  };

  // Every move into each node, built the first time a field is asked for:
  // a field searches backwards from its destination. Packed the same way as
  // the moves: node `id`'s run from `start[id]` to `start[id + 1]`.
  let incoming = null;
  const buildIncoming = () => {
    for (let id = 0; id < nodes.length; id++) ensureMoves(id);
    const { to, cost } = moveTable.columns;
    const start = new Int32Array(nodes.length + 1);
    for (let row = 0; row < moveTable.length; row++) start[to[row] + 1]++;
    for (let id = 0; id < nodes.length; id++) start[id + 1] += start[id];
    const from = new Int32Array(moveTable.length);
    const into = new Float64Array(moveTable.length);
    const next = start.slice(0, nodes.length);
    for (let id = 0; id < nodes.length; id++) {
      for (let row = moveStart[id]; row < moveStart[id] + moveCount[id]; row++) {
        const slot = next[to[row]]++;
        from[slot] = id;
        into[slot] = cost[row];
      }
    }
    return { start, from, cost: into };
  };

  // How far every node is from one destination, by the cheapest way there:
  // one backwards search, kept, so following a route from anywhere is a walk
  // downhill rather than a search of its own. Destinations are few -- bases,
  // and flags while they lie still -- and every tank going to one shares it.
  const fields = new Map();
  const fieldTo = (goal) => {
    let field = fields.get(goal);
    if (field) return field;
    if (!incoming) incoming = buildIncoming();
    field = new Float64Array(nodes.length).fill(Infinity);
    const closed = new Uint8Array(nodes.length);
    const open = new MinHeap();
    field[goal] = 0;
    open.push(goal, 0);
    while (open.size) {
      const current = open.pop();
      if (closed[current]) continue;
      closed[current] = 1;
      const base = field[current];
      for (let i = incoming.start[current]; i < incoming.start[current + 1]; i++) {
        const from = incoming.from[i];
        const cost = base + incoming.cost[i];
        if (cost >= field[from]) continue;
        field[from] = cost;
        open.push(from, cost);
      }
    }
    if (fields.size >= MAX_FIELDS) fields.delete(fields.keys().next().value);
    fields.set(goal, field);
    return field;
  };

  // The nodes to drive through from where a tank is to a place, each with
  // whether it is reached by a jump, or null when nothing reaches. With
  // `foes` -- `{ x, y, z, reach, seeThrough }` each -- a landing in one's
  // sight is costed more (`EXPOSED_LANDING_SECONDS`) and the route searched
  // for again, the plain distances to the goal guiding it, and a landing
  // still in sight is marked `exposed`.
  const findRoute = (from, to, { foes = [] } = {}) => {
    const start = nodeAt(from.x, from.y, from.z);
    const goal = nodeAt(to.x, to.y, to.z);
    if (start === null || goal === null) return null;
    const field = fieldTo(goal);
    if (!Number.isFinite(field[start])) return null;
    const route = [];
    for (let id = start; id !== goal && route.length < MAX_ROUTE_NODES;) {
      ensureMoves(id);
      const { to, cost } = moveTable.columns;
      let best = -1;
      let bestTotal = Infinity;
      for (let row = moveStart[id]; row < moveStart[id] + moveCount[id]; row++) {
        const total = cost[row] + field[to[row]];
        if (best < 0 || total < bestTotal) {
          best = row;
          bestTotal = total;
        }
      }
      if (best < 0 || !Number.isFinite(bestTotal)) return null;
      id = to[best];
      route.push({ id, x: nodes[id].x, y: nodes[id].y, z: nodes[id].z, ...moveStep(best) });
    }
    // Searched again only when a landing on the plain route is in sight.
    if (foes.length > 0 && route.some((node) => node.flight && inSight(node.id, foes))) {
      return safeRoute(start, goal, field, foes) ?? route.map((node) => (
        node.flight && inSight(node.id, foes) ? { ...node, exposed: true } : node));
    }
    return route;
  };

  // Whether a tank landed on node `id` is in a foe's sight.
  const inSight = (id, foes) => {
    const node = nodes[id];
    return foes.some((foe) => Math.abs(foe.z - node.z) < TANK_TALL
      && Math.hypot(foe.x - node.x, foe.y - node.y) <= foe.reach
      && (foe.seeThrough || !findShotSegmentImpact(
        obstacles,
        { x: foe.x, y: foe.y, z: foe.z + FOE_MUZZLE },
        { x: node.x, y: node.y, z: node.z + LANDED_BODY },
        0,
      )));
  };

  // A* over the moves, every flight that lands in sight costed more, and the
  // plain distances to the goal as the estimate: never more than the real
  // cost, which only grows, so the first time a node comes off the heap is
  // the cheapest way to it. A landing's sight is tested only when the search
  // gets to it -- costed plainly until then, which is never more than it
  // is, and put back with the extra if it is seen -- since the test is most
  // of the work. Null when that takes more than `MAX_SAFE_EXPANSIONS`.
  const safeRoute = (start, goal, field, foes) => {
    const seen = new Map();
    const exposed = (id) => {
      let value = seen.get(id);
      if (value === undefined) {
        value = inSight(id, foes);
        seen.set(id, value);
      }
      return value;
    };
    const best = new Map();
    const via = new Map();
    const parent = new Map();
    // Each way onto a node the search has found: the node, its cost, the
    // move and where from, and whether its landing has been tested.
    const entries = { node: [], g: [], row: [], from: [], tested: [] };
    const open = new MinHeap();
    const offer = (node, g, row, from, tested) => {
      const at = entries.node.length;
      entries.node.push(node);
      entries.g.push(g);
      entries.row.push(row);
      entries.from.push(from);
      entries.tested.push(tested);
      open.push(at, g + field[node]);
    };
    offer(start, 0, -1, -1, true);
    let expansions = 0;
    while (open.size) {
      const at = open.pop();
      const id = entries.node[at];
      if (best.has(id)) continue;
      let g = entries.g[at];
      const row = entries.row[at];
      if (!entries.tested[at] && exposed(id)) {
        offer(id, g + EXPOSED_LANDING_SECONDS, row, entries.from[at], true);
        continue;
      }
      best.set(id, g);
      if (row >= 0) {
        via.set(id, row);
        parent.set(id, entries.from[at]);
      }
      if (id === goal) break;
      if (++expansions > MAX_SAFE_EXPANSIONS) return null;
      ensureMoves(id);
      const { to, cost, flight } = moveTable.columns;
      g = best.get(id);
      for (let r = moveStart[id]; r < moveStart[id] + moveCount[id]; r++) {
        const next = to[r];
        if (best.has(next) || !Number.isFinite(field[next])) continue;
        offer(next, g + cost[r], r, id, flight[r] < 0);
      }
    }
    if (!via.has(goal) && goal !== start) return null;
    const rows = [];
    for (let id = goal; id !== start;) {
      const row = via.get(id);
      rows.push(row);
      id = parent.get(id);
      if (rows.length > MAX_ROUTE_NODES) return null;
    }
    rows.reverse();
    return rows.map((row) => {
      const id = moveTable.columns.to[row];
      const step = moveStep(row);
      return {
        id, x: nodes[id].x, y: nodes[id].y, z: nodes[id].z, ...step,
        ...(step.flight && seen.get(id) ? { exposed: true } : {}),
      };
    });
  };

  // Whether a tank drives straight from `a` to `b` on one level: every point
  // along the line is over a column with a node on that level -- floor, room
  // to stand -- and none of them is tight. The line itself is enough: a tank
  // leans out over an edge and stays up. A line through open floor, then,
  // which is what a grid route across a base or a field zigzags over.
  const straightWalk = (a, b, clearance = STRAIGHT_CLEARANCE) => {
    if (crossesTeleporter(a.x, a.y, b.x, b.y, a.z)) return false;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const steps = Math.ceil(Math.hypot(dx, dy) / STRAIGHT_SAMPLE);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (dx * t);
      const y = a.y + (dy * t);
      const ids = column(columnOf(x), rowOf(y));
      if (!ids) return false;
      const level = ids.find((id) => Math.abs(nodes[id].z - a.z) <= stepUp);
      if (level === undefined) return false;
      // Clear where the line actually runs, not at the column's centre, which
      // can be two units off it -- enough to shave a rib a column test passes.
      // Phasing, the ground is clear through anything.
      if (!(phasing && a.z === 0) && findTankObstacle(near(x, y), x, y, a.z + 0.01, { radius: clearance })) {
        return false;
      }
    }
    return true;
  };

  // A route with the zigzag taken out: from each point kept, on to the
  // furthest of the next few that a straight drive reaches. A jump, a drive-off
  // or a gap is kept as planned, and so is the node it leaves from.
  const smoothRoute = (route, from) => {
    if (!route || route.length < 2) return route;
    const startId = nodeAt(from.x, from.y, from.z);
    let anchor = startId === null ? from : nodes[startId];
    const out = [];
    let i = 0;
    while (i < route.length) {
      const node = route[i];
      if (node.jump || node.bridge || node.flight || node.teleport) {
        out.push(node);
        anchor = node;
        i++;
        continue;
      }
      let j = i;
      for (let k = i + 1; k < Math.min(route.length, i + SMOOTH_LOOKAHEAD); k++) {
        const next = route[k];
        if (next.jump || next.bridge || next.flight || next.teleport) break;
        if (Math.abs(next.z - anchor.z) > stepUp) break;
        // Where the grid route went close by something it is kept: its many
        // short legs are a curve round it, and a straight leg there is a
        // sharp corner a tank at speed swings wide of, into what it was
        // going round. Unless every node it skips lies along the leg: a
        // lane too narrow for the grid's diagonal moves, which steps
        // across and along it, is a straight line all the same, and is
        // driven with room for the tank alone.
        if (tight(route[k - 1].id) || tight(next.id)) {
          const along = route.slice(i, k).every((node) => segmentDistance(anchor, next, node) <= ZIGZAG_SLACK);
          if (!along || !straightWalk(anchor, next, STAND_RADIUS)) break;
        } else if (!straightWalk(anchor, next)) {
          break;
        }
        j = k;
      }
      out.push(route[j]);
      anchor = route[j];
      i = j + 1;
    }
    return out;
  };

  return { nodes, nodeAt, findRoute, smoothRoute };
}

const MOVE_JUMP = 1;
const MOVE_BRIDGE = 2;
// How far in front of a face a teleport move starts and ends, and what going
// through costs beyond the drive: a moment, so a route takes one only where
// it saves real distance.
const TELEPORT_APPROACH = 4;
const TELEPORT_COST = 1;

// Rows of numbers, one typed array per column, grown by doubling.
class PackedRows {
  constructor(types) {
    this.length = 0;
    this.capacity = 1024;
    this.names = Object.keys(types);
    this.columns = {};
    for (const name of this.names) this.columns[name] = new types[name](this.capacity);
  }

  push(...values) {
    if (this.length === this.capacity) {
      this.capacity *= 2;
      for (const name of this.names) {
        const grown = new this.columns[name].constructor(this.capacity);
        grown.set(this.columns[name]);
        this.columns[name] = grown;
      }
    }
    for (let i = 0; i < values.length; i++) this.columns[this.names[i]][this.length] = values[i];
    this.length += 1;
  }
}

// The nearest a segment comes to a point, across the ground.
function segmentDistance(a, b, p) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = (dx * dx) + (dy * dy);
  const t = length2 > 0 ? Math.max(0, Math.min(1, (((p.x - a.x) * dx) + ((p.y - a.y) * dy)) / length2)) : 0;
  return Math.hypot(a.x + (dx * t) - p.x, a.y + (dy * t) - p.y);
}

class MinHeap {
  constructor() {
    this.ids = [];
    this.keys = [];
  }

  get size() {
    return this.ids.length;
  }

  // Both move a hole rather than swap, so each level costs one write a
  // side, and the new entry is written once where it settles.
  push(id, key) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      ids[i] = ids[parent];
      keys[i] = keys[parent];
      i = parent;
    }
    ids[i] = id;
    keys[i] = key;
  }

  pop() {
    const { ids, keys } = this;
    const top = ids[0];
    const id = ids.pop();
    const key = keys.pop();
    const size = ids.length;
    if (size) {
      let i = 0;
      for (;;) {
        let m = (2 * i) + 1;
        if (m >= size) break;
        if (m + 1 < size && keys[m + 1] < keys[m]) m += 1;
        if (keys[m] >= key) break;
        ids[i] = ids[m];
        keys[i] = keys[m];
        i = m;
      }
      ids[i] = id;
      keys[i] = key;
    }
    return top;
  }
}
