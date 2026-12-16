/*
 * Copyright (C) 2025-2026 Tim Riker <timriker@gmail.com>
 * Licensed under the GNU Affero General Public License v3.0 (AGPLv3).
 * Source: https://github.com/timriker/bzo
 * See LICENSE or https://www.gnu.org/licenses/agpl-3.0.html
 */

// A bot's tank, driven the way a browser drives one: shared by the server's
// bots (`server/bot-worker.cjs`) and offline play's (`offline-worker.mjs`),
// through `bot-host.mjs`.

import {
  createDriveState,
  movePacketFields,
  packetVelocity,
  readDriveInput,
  sentMoveStrayed,
  shotFromTank,
  standingDriver,
  stepDrive,
} from './drive.mjs';
import { TANK, getStockMuzzle } from './collision.mjs';
import {
  FLAG_ENDURANCE, getFiredShotFlag, getFlagEndurance, getShotEffects, getTankDimensionScale, shakeTimeoutSeconds,
} from './flags.mjs';

// How often a bot reports a move with nothing new in it, as a client's own
// heartbeat does.
const HEARTBEAT_SECONDS = 1;
// The smallest change in a reported speed worth a packet, as a client's
// VELOCITY_THRESHOLD.
const VELOCITY_THRESHOLD = 0.01;
// The most moves a second a stray position sends, as a client's
// `_updateThrottleRate`.
const STRAY_SECONDS = 1 / 30;

const round = (value, places) => Number(value.toFixed(places));

// One bot's tank. It drives by the shared `drive` step (public/js/drive.mjs), the
// one a browser's tank drives by, so a bot carrying Burrow goes underground and
// one carrying Agility gets the burst exactly as a person's tank does; what is
// here is only what a client does around that step -- ask its pilot, say where
// it went, fire. `env` is the server it lives in:
//   config()        GAME_CONFIG
//   colliders()     every solid a tank meets, world walls included
//   topOf(obs)      an obstacle's top
//   state()         { alive, x, y, z, azimuth } off the server's player
//   flag()          { type, zoned } of the flag the bot holds, or null
//   view(self)      the pilot's view, given the bot's own idea of itself
//   send(message)   a message as though the bot's client had sent it
//   act(self)       the per-frame checks a client makes: grab, capture
//   baseAt?(x, y, z) the team colour of the base at a point, or null
//   teleport?(from, to, state) a teleporter crossed on the way, as `drive` asks
export class BotDriver {
  constructor({ pilot, env }) {
    this.pilot = pilot;
    this.env = env;
    this.alive = false;
    this.clock = 0;
    this.lastSentAt = -Infinity;
    this.lastSent = null;
    this.lastDropAt = -Infinity;
    this.drive = createDriveState();
  }

  // The tank's state, read as the old driver's fields were.
  get x() { return this.drive.x; }
  get y() { return this.drive.y; }
  get z() { return this.drive.z; }
  get azimuth() { return this.drive.azimuth; }
  get vz() { return this.drive.verticalVelocity; }
  get angVel() { return this.drive.lastAngVel; }
  get speed() { return this.drive.lastSpeed; }
  get jumpDirection() { return this.drive.jumpDirection; }

  // Where the server put the tank, which is where every life starts.
  respawn(state) {
    this.drive = createDriveState({ x: state.x, y: state.y, z: state.z, azimuth: state.azimuth });
    this.lastSent = null;
    this.sentBase = undefined;
  }

  tankFor() {
    const flag = this.env.flag ? this.env.flag() : null;
    return { flag: flag?.type ?? null, motionFlag: flag?.type ?? null, zoned: flag?.zoned === true };
  }

  worldFor(config) {
    return { config, colliders: this.env.colliders(), topOf: this.env.topOf, teleport: this.env.teleport };
  }

  self() {
    const config = this.env.config();
    const d = this.drive;
    const inAir = d.jumpDirection !== null;
    return {
      x: d.x,
      y: d.y,
      z: d.z,
      azimuth: d.azimuth,
      inAir,
      muzzleForward: TANK.muzzleForward,
      muzzleHeight: TANK.muzzleHeight,
      // How the tank is moving, which a shot inherits -- as the client's view
      // says it.
      velocity: inAir
        ? { x: d.airVelocityX, y: d.airVelocityY, z: d.verticalVelocity }
        : { x: Math.cos(d.azimuth) * d.lastSpeed, y: Math.sin(d.azimuth) * d.lastSpeed, z: 0 },
      speed: d.lastSpeed,
      topSpeed: d.topSpeed || config.TANK_SPEED,
      accel: d.linearLimit,
      angVel: d.lastAngVel,
      angAccel: d.angularLimit,
      turnRate: d.turnRate || config.TANK_ROTATION_SPEED,
    };
  }

  // The shake countdown a client runs (`updateFlagShake` in client.js,
  // LocalPlayer::doUpdate): a bad flag held for `_shakeTimeout` is asked to
  // drop, once a second until the server agrees, as a player's client asks.
  // Without it a bot only ever shook one off by its wins.
  shakeBadFlag(dt, config) {
    const flag = this.env.flag ? this.env.flag() : null;
    const timeout = shakeTimeoutSeconds(config.FLAG_SHAKE_TIMEOUT);
    if (!flag || timeout === 0 || getFlagEndurance(flag.type) !== FLAG_ENDURANCE.STICKY) {
      this.shakeIndex = null;
      return;
    }
    if (flag.index !== this.shakeIndex) {
      this.shakeIndex = flag.index;
      this.shakeLeft = timeout;
    }
    this.shakeLeft -= dt;
    if (this.shakeLeft > 0 || this.clock - (this.lastShakeAt ?? -Infinity) < 1) return;
    this.lastShakeAt = this.clock;
    this.env.send({ type: 'dropFlag' });
  }

  // One frame, as a browser's: the pilot decides, the shared step drives, and
  // the move goes out before anything that rides on it.
  tick(dt) {
    // No pilot (Idle): the tank is left to the world, as under `/bot pause`.
    if (!this.pilot) {
      this.idle(dt);
      return;
    }
    this.clock += dt;
    const state = this.env.state();
    if (!state.alive) {
      this.alive = false;
      return;
    }
    if (!this.alive) {
      this.alive = true;
      this.respawn(state);
    }
    const config = this.env.config();
    const out = this.pilot.think(this.env.view(this.self()));
    this.lastOut = out;

    // A Guided Missile steers at a lock, which a player takes with Identify
    // (`requestLockOn` in client.js): the pilot names whom it is about to
    // shoot, and the server checks its sights.
    const wantsLock = out.lockTargetId ?? out.shotTargetId;
    if (wantsLock !== null && wantsLock !== undefined && this.env.flag()?.type === 'GM'
      && this.clock - (this.lastLockAt ?? -Infinity) > 0.5) {
      this.lastLockAt = this.clock;
      this.env.send({ type: 'identify' });
    }
    if (out.dropFlag && this.clock - this.lastDropAt > 1) {
      this.lastDropAt = this.clock;
      this.env.send({ type: 'dropFlag' });
    }
    this.shakeBadFlag(dt, config);

    this.move(dt, config, out);
    if (out.fire) this.fire();
  }

  // `/bot pause`: the pilot asks for nothing, but the world still moves the
  // tank -- a physics driver carries it, gravity drops it -- as it would a
  // player's tank with no key down.
  idle(dt) {
    this.clock += dt;
    const state = this.env.state();
    if (!state.alive) {
      this.alive = false;
      return;
    }
    if (!this.alive) {
      this.alive = true;
      this.respawn(state);
    }
    this.lastOut = null;
    this.move(dt, this.env.config(), { speed: 0, rotation: 0, jump: false, fire: false });
  }

  // One step of the tank under what the pilot asked for, and the move packet
  // a client would send for it.
  move(dt, config, out) {
    const tank = this.tankFor();
    const world = this.worldFor(config);
    const clock = { now: this.clock, random: Math.random };
    const intended = readDriveInput(this.drive, {
      forward: out.speed || 0, turn: out.rotation || 0, up: Boolean(out.jump),
    }, tank, world, clock);
    const events = stepDrive(this.drive, intended, tank, world, clock, dt);
    if (events.teleport) {
      const tp = events.teleport;
      this.env.send({
        type: 'tp',
        fromFaceId: tp.fromFaceId,
        toFaceId: tp.toFaceId,
        x: round(tp.source.x, 2),
        y: round(tp.source.y, 2),
        z: round(tp.source.z, 2),
        a: round(tp.sourceAzimuth, 2),
        vv: round(tp.verticalVelocity, 2),
        vx: round(tp.airVelocityX, 2),
        vy: round(tp.airVelocityY, 2),
        ja: tp.jumpDirection === null ? null : round(tp.jumpDirection, 2),
      });
    }
    // Onto or off a base the move goes out at once: a capture is claimed
    // against where the server last heard the tank was (`whoseBase`,
    // bzfs.cxx:3929), and a heartbeat can be a second old.
    const base = this.env.baseAt ? this.env.baseAt(this.drive.x, this.drive.y, this.drive.z) : null;
    const crossed = base !== this.sentBase;
    this.report(dt, events.forceSend || out.fire || crossed, Boolean(events.jumpStarted));
    if (this.lastSentAt === this.clock) this.sentBase = base;

    this.env.act(this.self());
  }

  // A move packet, sent as a client sends one: when a speed changed, on a jump
  // or a landing, before a shot, onto or off a base or a physics driver, when
  // the tank strays from where its last move predicts, and otherwise as a
  // heartbeat.
  report(dt, force, jumpStarted = false) {
    const packet = {
      type: 'm',
      ...movePacketFields(this.drive, { jumpStarted }),
      dt: round(dt, 3),
      sdt: round(Math.min(this.clock - this.lastSentAt, 60), 3),
      ct: round(this.clock, 3),
    };
    const last = this.lastSent;
    // Onto another physics driver too, as a client sends then: the others
    // predict the bot on the one its last move named.
    const changed = !last
      || Math.abs(packet.fs - last.fs) > VELOCITY_THRESHOLD
      || Math.abs(packet.rs - last.rs) > VELOCITY_THRESHOLD
      || packet.pd !== last.pd
      || (this.clock - this.lastSentAt >= STRAY_SECONDS
        && sentMoveStrayed(last, this.drive, this.clock - this.lastSentAt, this.env.config(), this.lastSentDriver));
    if (!force && !changed && this.clock - this.lastSentAt < HEARTBEAT_SECONDS) return;
    this.lastSent = packet;
    this.lastSentDriver = standingDriver(this.drive);
    this.lastSentAt = this.clock;
    this.env.send(packet);
  }

  // A stop, for a bot about to be left idle: whatever the server last heard is
  // what it keeps extrapolating, so the last thing it hears is standing still.
  halt() {
    if (!this.alive || this.drive.jumpDirection !== null) return;
    this.drive.forwardSpeed = 0;
    this.drive.rotationSpeed = 0;
    this.report(0, true);
  }

  // The shot every tank fires (`shotFromTank`), carrying the velocity the
  // server holds for the tank off the move `tick` has just sent.
  // A tank inside a building has none, as a player's does not: "Sealed"
  // (LocalPlayer::fireShot's `location == InBuilding`), unless zoned.
  fire() {
    const config = this.env.config();
    const tank = this.tankFor();
    if (this.drive.insideBuildings.length > 0 && !tank.zoned) return;
    const fired = getFiredShotFlag(tank.flag, tank.zoned);
    const fields = this.lastSent || movePacketFields(this.drive);
    this.env.send(shotFromTank({
      x: this.drive.x,
      y: this.drive.y,
      z: this.drive.z,
      azimuth: this.drive.azimuth,
      tankVelocity: packetVelocity(fields, config, this.lastSent ? this.lastSentDriver : standingDriver(this.drive)),
      config,
      shockwave: getShotEffects(fired).shockwave,
      // The stock tank's muzzle, its reach grown and shrunk with the tank.
      muzzleForward: getStockMuzzle({ lengthScale: getTankDimensionScale(tank.flag ?? null).length }).forward,
    }));
  }
}
