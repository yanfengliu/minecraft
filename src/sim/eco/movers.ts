// Carrying forward the animals that do not walk: fliers ease toward a velocity
// their flock logic chose and stay above the terrain, swimmers stay in water,
// paddlers keep to its surface, and a seal slides between the sand and the sea.
// `advance` is the one loop that moves every animal each tick, the walkers
// included (motion.ts).

import { WATER_SOURCE } from '../../world/blocks';
import { standCellNear, standHeight } from '../../world/walk';
import { SIM_DT } from '../clock';
import { moveClimber } from './climbing';
import { TURN, WALK_OPT, halt, moveWalker, turn } from './motion';
import type { Eco } from './state';
import { airFloor, surfaceNear, waterTop } from './terrain';
import { type Animal, MODE_CLIMB, MODE_FLY, MODE_PADDLE, MODE_SLIDE, MODE_STILL, MODE_SWIM, MODE_WALK } from './types';

// Module-local copies of what the per-tick loop reads for every animal. A local constant costs nothing under any
// bundler or test runner; an imported binding is only as cheap as the tool that linked it chose to make it.
const DT = SIM_DT;
const STILL = MODE_STILL;
const WALK = MODE_WALK;
const FLY = MODE_FLY;
const SWIM = MODE_SWIM;
const CLIMB = MODE_CLIMB;
const SLIDE = MODE_SLIDE;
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
 * Set a seal off on a short straight slide over the edge of the water: down the
 * sand into the sea, or out of it up onto the sand. Walkers do not go into
 * deep water and paddlers do not leave it, so this is how a seal gets between
 * the two. The caller has looked along the way (`slideClear`).
 */
export function slideTo(a: Animal, x: number, z: number, speed: number): void {
  const dx = x - a.x;
  const dz = z - a.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  halt(a);
  a.arrived = false;
  a.failed = false;
  if (d < 0.05) {
    a.arrived = true;
    return;
  }
  a.vx = (dx / d) * speed;
  a.vz = (dz / d) * speed;
  a.speed = speed;
  a.leg = d;
  a.gaitK = 1 / a.sp.walk;
  a.yawT = Math.atan2(dx, dz);
  // The level of the column it sets off from is where it is now.
  a.gy = a.y;
  a.mode = MODE_SLIDE;
}

/**
 * How far above the water a seal gets out onto the land, and goes into the water
 * from: the feet cell on the sand at most this many cells above the top cell
 * of the water. Two is a bank a metre above the surface.
 */
export const BANK = 2;
/** How far ahead of its middle a seal coming out of the water looks for the bank, and how fast it heaves itself up. */
const AHEAD = 0.8;
const HEAVE = 4;

/**
 * What a sliding seal is on in a column, and how high: the surface of the water
 * there, or the sand. From water to water the surface is level, from sand to
 * sand it goes a step up or down, and between the two the sand is at most a
 * bank above the water. Leaves the cell it is in (the top cell of the water, or
 * the feet cell on the sand) in `cell.y` and whether it is water in
 * `cell.water`, and returns the height of the body there, or NaN where it
 * cannot go.
 */
const cell = { y: 0, water: false };
export function slideLevel(e: Eco, x: number, z: number, fromY: number, fromWater: boolean): number {
  const w = e.world;
  // The movers keep off the outermost column of the world.
  if (x < 1 || z < 1 || x >= w.sx - 1 || z >= w.sz - 1) return NaN;
  const top = waterTop(w, x, z);
  if (top >= 0) {
    if (fromWater ? Math.abs(top - fromY) > 1 : fromY - top < 0 || fromY - top > BANK) return NaN;
    cell.y = top;
    cell.water = true;
    return top + FLOAT;
  }
  const cy = fromWater ? standCellNear(w, x, z, fromY + 1, BANK - 1, WALK_OPT) : standCellNear(w, x, z, fromY, 1, WALK_OPT);
  if (cy < 0) return NaN;
  cell.y = cy;
  cell.water = false;
  return standHeight(w, x, cy, z, WALK_OPT);
}

/** True when a seal at (x, y, z) could slide straight to (tx, tz): every column on the way is water or ground it can go over. */
export function slideClear(e: Eco, x: number, y: number, z: number, tx: number, tz: number): boolean {
  const d = Math.hypot(tx - x, tz - z);
  const n = Math.ceil(d / 0.25);
  let cy = Math.floor(y);
  let cx = Math.floor(x);
  let czz = Math.floor(z);
  let wet = waterTop(e.world, cx, czz) >= 0;
  for (let i = 1; i <= n; i++) {
    const px = Math.floor(x + ((tx - x) * i) / n);
    const pz = Math.floor(z + ((tz - z) * i) / n);
    if (px === cx && pz === czz) continue;
    if (Number.isNaN(slideLevel(e, px, pz, cy, wet))) return false;
    cx = px;
    czz = pz;
    cy = cell.y;
    wet = cell.water;
  }
  return true;
}

/** One tick of a slide begun by `slideTo`: along the line, over the surface of the water and the steps of the sand, until it is done or the way fails. */
export function moveSlider(e: Eco, a: Animal): void {
  const wet = waterTop(e.world, a.cx, a.cz) >= 0;
  let heave = false;
  if (wet) {
    // Coming out onto a bank above the water: up as its head comes to the edge, so the body never goes into the bank.
    const look = Math.min(AHEAD, Math.max(0, a.leg));
    const fx = Math.floor(a.x + (a.vx / a.speed) * look);
    const fz = Math.floor(a.z + (a.vz / a.speed) * look);
    if (fx !== a.cx || fz !== a.cz) {
      const up = slideLevel(e, fx, fz, a.cy, true);
      if (up > a.gy) {
        heave = true;
        if (up > a.y) a.y = Math.min(up, a.y + HEAVE * DT);
      }
    }
  }
  const nx = a.x + a.vx * DT;
  const nz = a.z + a.vz * DT;
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  let inWater = wet;
  if (ix !== a.cx || iz !== a.cz) {
    const g = slideLevel(e, ix, iz, a.cy, wet);
    if (Number.isNaN(g)) {
      // Stopped short: at the level of the column it is in, not part way down into the water.
      a.y = a.gy;
      halt(a);
      a.failed = true;
      a.nextThink = e.tick;
      return;
    }
    a.cx = ix;
    a.cy = cell.y;
    a.cz = iz;
    a.gy = g;
    inWater = cell.water;
    e.hash.moved(a);
  }
  a.x = nx;
  a.z = nz;
  // Swimming while it is in the water, humping itself along on the sand and heaving itself out.
  a.anim = inWater && !heave ? 'swim' : a.speed > a.sp.run * 0.9 ? 'run' : 'walk';
  // Up a step at once, so the body is never inside the sand; down into the water over a few ticks.
  if (a.gy > a.y) a.y = a.gy;
  else if (a.y > a.gy && !heave) a.y = Math.max(a.gy, a.y - 2 * DT);
  const step = a.speed * DT;
  a.animTime += step * a.gaitK;
  if (a.yaw !== a.yawT) turn(a, TURN);
  a.leg -= step;
  if (a.leg <= 0) {
    a.y = a.gy;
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
    else if (mode === SLIDE) moveSlider(e, a);
    else movePaddler(e, a);
  }
}
