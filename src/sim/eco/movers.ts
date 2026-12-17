// Carrying forward the animals that do not walk: fliers ease toward a velocity
// their flock logic chose and stay above the terrain, swimmers stay in water,
// and paddlers keep to its surface. `advance` is the one loop that moves every
// animal each tick, the walkers included (motion.ts).

import { WATER_SOURCE } from '../../world/blocks';
import { SIM_DT } from '../clock';
import { moveClimber } from './climbing';
import { TURN, halt, moveWalker, turn } from './motion';
import type { Eco } from './state';
import { airFloor, surfaceNear } from './terrain';
import { type Animal, MODE_CLIMB, MODE_FLY, MODE_PADDLE, MODE_STILL, MODE_SWIM, MODE_WALK } from './types';

// Module-local copies of what the per-tick loop reads for every animal. A local constant costs nothing under any
// bundler or test runner; an imported binding is only as cheap as the tool that linked it chose to make it.
const DT = SIM_DT;
const STILL = MODE_STILL;
const WALK = MODE_WALK;
const FLY = MODE_FLY;
const SWIM = MODE_SWIM;
const CLIMB = MODE_CLIMB;
/** Radians a flier turns per tick: it banks more slowly than a walker turns. */
const TURN_AIR = 0.28;
/** Share of the gap to its wanted velocity a flier closes each tick. */
const EASE = 0.16;
/** Height of a paddling bird's feet above the bottom of the top water cell. */
export const FLOAT = 0.82;

/** Set a flier's wanted velocity toward a point in the air. */
export function steerTo(a: Animal, x: number, y: number, z: number, speed: number): void {
  const dx = x - a.x;
  const dy = y - a.y;
  const dz = z - a.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6;
  a.dvx = (dx / d) * speed;
  a.dvy = (dy / d) * speed;
  a.dvz = (dz / d) * speed;
}

export function moveFlier(e: Eco, a: Animal): void {
  a.vx += (a.dvx - a.vx) * EASE;
  a.vy += (a.dvy - a.vy) * EASE;
  a.vz += (a.dvz - a.vz) * EASE;
  let nx = a.x + a.vx * DT;
  let ny = a.y + a.vy * DT;
  let nz = a.z + a.vz * DT;
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  if (ix !== a.cx || iz !== a.cz) {
    const w = e.world;
    if (ix < 2 || iz < 2 || ix >= w.sx - 2 || iz >= w.sz - 2) {
      // The edge of the world: turn back.
      if (ix < 2 || ix >= w.sx - 2) {
        a.vx = -a.vx;
        a.dvx = -a.dvx;
        nx = a.x;
      }
      if (iz < 2 || iz >= w.sz - 2) {
        a.vz = -a.vz;
        a.dvz = -a.dvz;
        nz = a.z;
      }
    } else {
      a.cx = ix;
      a.cz = iz;
      a.gy = airFloor(w, ix, iz) + 0.3;
      e.hash.moved(a);
    }
  }
  if (ny < a.gy) {
    ny = a.gy;
    if (a.vy < 0) a.vy = 0;
  }
  a.x = nx;
  a.y = ny;
  a.z = nz;
  a.animTime += DT;
  if (a.yaw !== a.yawT) turn(a, TURN_AIR);
}

/** Set a swimmer off toward a point under water. Arriving, or meeting the bank, wakes its brain. */
export function swimTo(a: Animal, x: number, y: number, z: number, speed: number): void {
  const dx = x - a.x;
  const dy = y - a.y;
  const dz = z - a.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  a.arrived = false;
  a.failed = false;
  if (d < 0.05) {
    a.arrived = true;
    return;
  }
  a.vx = (dx / d) * speed;
  a.vy = (dy / d) * speed;
  a.vz = (dz / d) * speed;
  a.speed = speed;
  a.leg = d;
  a.gaitK = 1 / a.sp.walk;
  a.yawT = Math.atan2(dx, dz);
  a.mode = MODE_SWIM;
}

export function moveSwimmer(e: Eco, a: Animal): void {
  const nx = a.x + a.vx * DT;
  const ny = a.y + a.vy * DT;
  const nz = a.z + a.vz * DT;
  const ix = Math.floor(nx);
  const iy = Math.floor(ny);
  const iz = Math.floor(nz);
  if (ix !== a.cx || iz !== a.cz || iy !== a.cy) {
    const w = e.world;
    if (ix < 1 || iz < 1 || ix >= w.sx - 1 || iz >= w.sz - 1 || !WATER_SOURCE[w.get(ix, iy, iz)]) {
      halt(a);
      a.failed = true;
      a.nextThink = e.tick;
      return;
    }
    a.cx = ix;
    a.cy = iy;
    a.cz = iz;
    e.hash.moved(a);
  }
  a.x = nx;
  a.y = ny;
  a.z = nz;
  const step = a.speed * DT;
  a.animTime += step * a.gaitK;
  if (a.yaw !== a.yawT) turn(a, TURN);
  a.leg -= step;
  if (a.leg <= 0) {
    halt(a);
    a.arrived = true;
    a.nextThink = e.tick;
  }
}

/** Set a bird on the water off across its surface. */
export function paddleTo(a: Animal, x: number, z: number, speed: number): void {
  const dx = x - a.x;
  const dz = z - a.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  a.arrived = false;
  a.failed = false;
  if (d < 0.05) {
    a.arrived = true;
    return;
  }
  a.vx = (dx / d) * speed;
  a.vz = (dz / d) * speed;
  a.vy = 0;
  a.speed = speed;
  a.leg = d;
  a.gaitK = 1 / a.sp.walk;
  a.yawT = Math.atan2(dx, dz);
  a.mode = MODE_PADDLE;
  a.anim = 'swim';
}

export function movePaddler(e: Eco, a: Animal): void {
  const nx = a.x + a.vx * DT;
  const nz = a.z + a.vz * DT;
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  if (ix !== a.cx || iz !== a.cz) {
    const w = e.world;
    const y = ix < 1 || iz < 1 || ix >= w.sx - 1 || iz >= w.sz - 1 ? -1 : surfaceNear(w, ix, iz, a.cy);
    if (y < 0) {
      halt(a);
      a.failed = true;
      a.nextThink = e.tick;
      return;
    }
    a.cx = ix;
    a.cy = y;
    a.cz = iz;
    a.y = y + FLOAT;
    // What is overhead changes from one column of water to the next (a bough, a lily, a step in the river),
    // and a bird takes wing when the floor of open air over it is not what it settled under: so keep that
    // current as it paddles, or it flies up for no reason whenever it passes under anything.
    a.perchFloor = airFloor(w, ix, iz);
    e.hash.moved(a);
  }
  a.x = nx;
  a.z = nz;
  const step = a.speed * DT;
  a.animTime += step * a.gaitK;
  if (a.yaw !== a.yawT) turn(a, TURN);
  a.leg -= step;
  if (a.leg <= 0) {
    halt(a);
    a.arrived = true;
    a.nextThink = e.tick;
  }
}

/**
 * One tick for every animal: let those whose time has come think, then carry
 * each one forward. This is the hot loop of the whole simulation; an animal
 * standing still costs two comparisons and an addition.
 */
export function advance(e: Eco, think: (e: Eco, a: Animal) => void): void {
  const animals = e.animals;
  const tick = e.tick;
  // The list may grow (births) or shrink (a bird leaving for the winter) while it is walked.
  for (let i = 0; i < animals.length; i++) {
    const a = animals[i] as Animal;
    if (tick >= a.nextThink) think(e, a);
    const mode = a.mode;
    if (mode === STILL) {
      a.animTime += DT;
      if (a.yaw !== a.yawT) turn(a, TURN);
    } else if (mode === WALK) moveWalker(e, a);
    else if (mode === FLY) moveFlier(e, a);
    else if (mode === SWIM) moveSwimmer(e, a);
    else if (mode === CLIMB) moveClimber(e, a, DT);
    else movePaddler(e, a);
  }
}
