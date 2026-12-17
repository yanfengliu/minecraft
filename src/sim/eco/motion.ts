// Moving the animals that walk. A walker is carried forward every tick, so
// this is the hot path and it does as little as it can: advance along a
// heading, and only when it crosses into another column ask the world whether
// it may. It follows the ground through `standHeight`, steps at most one
// block, and feels its way round what blocks it. That is enough for a goal in
// plain sight; one that is round a corner has a route found to it, which the
// walker follows cell by cell (travel.ts sets such journeys going). Where to
// go is decided elsewhere, a second or two at a time.

import { TAU } from '../../core/math';
import { SOLID } from '../../world/blocks';
import { type WalkOptions, standHeight } from '../../world/walk';
import { SIM_DT } from '../clock';
import type { Path } from '../nav';
import type { Eco } from './state';
import { type Animal, MODE_STILL, MODE_WALK } from './types';

const DT = SIM_DT;
const PI = Math.PI;
/** Wild animals are stopped by gates and doors. */
export const WALK_OPT: WalkOptions = { opensGates: false, opensDoors: false };
/** Blocks walked on a sidestep before looking at the goal again. */
const HOP = 2.2;
/** After this many legs by sight that bring it no nearer its goal, a walker gives the goal up. */
const STUCK_MAX = 9;
/** Blocks nearer the goal that count as getting somewhere. */
const PROGRESS = 0.25;
/** Looks at its route without having reached the next cell of it, after which a walker gives the route up. */
const ROUTE_PATIENCE = 12;
/** Blocks per second a walker drops when it steps down. */
const FALL = 7;
/** Radians a walker or swimmer turns per tick. */
export const TURN = 0.5;
/** Headings tried in turn when the straight way is shut, in eighths of a turn toward the chosen side. */
const SWEEP = [1, 2, 3, -1, -2, -3, 4];
/** Seconds a goal that could not be reached by sight is remembered as needing a route. */
const SHUT_FOR = 90;
/** Blocks a goal given again may have moved and still be the goal the walker was making for. */
const SAME_GOAL = 3;
/** Route cells ahead of the next one that a walker may make straight for. */
const LOOK = 3;
/** Blocks walked along a route before looking at it again. */
const ROUTE_LEG = 1.5;
/** Route cells taken exactly, one at a time, after a line the map called open turned out shut. */
const STRICT_FOR = 4;
const ON_WAY = 0;
const USED_UP = 1;
const LOST = 2;

let enterGy = 0;

/**
 * Can this walker step into column (ix, iz) from feet level `y`? Returns the
 * feet cell it would stand in, or -1, and leaves the surface height in `enterGy`.
 */
function canEnter(e: Eco, a: Animal, ix: number, iz: number, y: number): number {
  const w = e.world;
  if (ix < 1 || iz < 1 || ix >= w.sx - 1 || iz >= w.sz - 1) return -1;
  if (!a.bold && e.avoid.length > 0 && barred(e, a, ix + 0.5, iz + 0.5)) return -1;
  // NaN is the only value unequal to itself: `g === g` is the cheap test for "can stand".
  let g = standHeight(w, ix, y, iz, WALK_OPT);
  if (g === g) {
    enterGy = g;
    return y;
  }
  g = standHeight(w, ix, y + 1, iz, WALK_OPT);
  if (g === g) {
    enterGy = g;
    return y + 1;
  }
  g = standHeight(w, ix, y - 1, iz, WALK_OPT);
  if (g === g) {
    enterGy = g;
    return y - 1;
  }
  return -1;
}

/**
 * An avoided area bars a step that enters it or goes deeper into it; a step
 * outward is always allowed. An animal already on such ground and following
 * a route is on its way off it (the path service gives no other route that
 * touches it), and that way may have to go round a fence, or out of one area
 * through the edge of the next: it is let take every step of it.
 */
function barred(e: Eco, a: Animal, x1: number, z1: number): boolean {
  const x0 = a.x;
  const z0 = a.z;
  let stop = false;
  let within = false;
  for (const area of e.avoid) {
    const r2 = area.radius * area.radius;
    const d0 = (x0 - area.x) * (x0 - area.x) + (z0 - area.z) * (z0 - area.z);
    if (d0 < r2) within = true;
    const d1 = (x1 - area.x) * (x1 - area.x) + (z1 - area.z) * (z1 - area.z);
    if (d1 < r2 && (d0 >= r2 || d1 < d0)) stop = true;
  }
  return stop && !(within && a.route !== null);
}

/** Is the first column this heading crosses into open, and the one after it? */
function rayFree(e: Eco, a: Animal, hx: number, hz: number): boolean {
  const fx = a.x - a.cx;
  const fz = a.z - a.cz;
  const tx = hx > 1e-6 ? (1 - fx) / hx : hx < -1e-6 ? -fx / hx : Infinity;
  const tz = hz > 1e-6 ? (1 - fz) / hz : hz < -1e-6 ? -fz / hz : Infinity;
  let ix = a.cx;
  let iz = a.cz;
  if (tx < tz) ix += hx > 0 ? 1 : -1;
  else iz += hz > 0 ? 1 : -1;
  const y = canEnter(e, a, ix, iz, a.cy);
  if (y < 0) return false;
  // A second look, so a heading that only clips the corner of a free cell before a wall is not chosen.
  const jx = Math.floor(a.x + hx * 1.6);
  const jz = Math.floor(a.z + hz * 1.6);
  if ((jx === ix && jz === iz) || (jx === a.cx && jz === a.cz)) return true;
  return canEnter(e, a, jx, jz, y) >= 0;
}

export function turn(a: Animal, rate: number): void {
  let d = a.yawT - a.yaw;
  if (d > PI) d -= TAU;
  else if (d < -PI) d += TAU;
  if (d > rate) a.yaw += rate;
  else if (d < -rate) a.yaw -= rate;
  else a.yaw = a.yawT;
  if (a.yaw > PI) a.yaw -= TAU;
  else if (a.yaw < -PI) a.yaw += TAU;
}

/** Stop where it is, and forget where it was going. The caller sets the animation that goes with what it does next. */
export function halt(a: Animal): void {
  a.mode = MODE_STILL;
  a.speed = 0;
  a.vx = 0;
  a.vy = 0;
  a.vz = 0;
  a.hasGoal = false;
  a.route = null;
  if (a.ask !== null) {
    a.ask.dropped = true;
    a.ask = null;
  }
  if (a.anim === 'walk' || a.anim === 'run') a.anim = 'idle';
}

/**
 * Point a walker along its route. It makes for the farthest of the next few
 * cells that the map says can be walked straight to, so that it does not
 * trace every kink of a route across open ground; failing that, or when such
 * a line has just turned out shut, for the next cell exactly. Returns ON_WAY,
 * or USED_UP when the route is behind it (it is dropped, and the walker
 * finishes by sight), or LOST when it is getting nowhere along it.
 */
function follow(e: Eco, a: Animal): number {
  const r = a.route as Path;
  const last = r.length - 1;
  let i = a.routeAt;
  // Whatever of the route is under its feet or behind it is done with.
  for (let k = Math.min(last, i + LOOK); k >= i; k--) {
    if (r.xs[k] === a.cx && r.zs[k] === a.cz) {
      i = k + 1;
      break;
    }
  }
  if (i > last) {
    a.route = null;
    return USED_UP;
  }
  if (i !== a.routeAt) {
    a.routeAt = i;
    a.stuck = 0;
    if (a.strict > 0) a.strict--;
  } else if (++a.stuck > ROUTE_PATIENCE) {
    return LOST;
  }
  let tx = (r.xs[i] as number) + 0.5;
  let tz = (r.zs[i] as number) + 0.5;
  let exact = true;
  if (a.strict === 0) {
    const map = e.trails.map;
    for (let j = Math.min(last, i + LOOK); j > i; j--) {
      if (!map.straight(a.x, a.cy, a.z, (r.xs[j] as number) + 0.5, (r.zs[j] as number) + 0.5)) continue;
      tx = (r.xs[j] as number) + 0.5;
      tz = (r.zs[j] as number) + 0.5;
      exact = false;
      break;
    }
  }
  if (exact && r.xs[i] !== a.cx && r.zs[i] !== a.cz) {
    // A step to a cell that touches this one only at a corner is taken from the middle of this one, or it would clip a third.
    const ox = a.cx + 0.5 - a.x;
    const oz = a.cz + 0.5 - a.z;
    if (ox * ox + oz * oz > 0.04) {
      tx = a.cx + 0.5;
      tz = a.cz + 0.5;
    }
  }
  const dx = tx - a.x;
  const dz = tz - a.z;
  const d = Math.sqrt(dx * dx + dz * dz) + 1e-6;
  // The last short step of an exact move lands on the mark, or at a run the walker would overshoot it and turn back.
  const pace = exact && d < a.speed * DT ? d / DT : a.speed;
  a.vx = (dx / d) * pace;
  a.vz = (dz / d) * pace;
  a.yawT = Math.atan2(dx, dz);
  a.leg = exact ? d : Math.min(d, ROUTE_LEG);
  a.mode = MODE_WALK;
  return ON_WAY;
}

/**
 * Point a walker at its goal, along its route if it has one, or round
 * whatever is in the way. Returns false when every way is shut, or when it
 * has been trying for a while and is no nearer. Being within reach of the
 * goal counts as arriving.
 */
function aim(e: Eco, a: Animal): boolean {
  if (a.route !== null) {
    const state = follow(e, a);
    if (state === ON_WAY) return true;
    if (state === LOST) return false;
    a.stuck = 0;
    a.best = Infinity;
  }
  const dx = a.gx - a.x;
  const dz = a.gz - a.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < a.reach) {
    halt(a);
    a.arrived = true;
    a.nextThink = e.tick;
    return true;
  }
  // Feeling its way round something a walker may go on for ever and get no nearer: after so many legs of that it stops.
  if (d < a.best - PROGRESS) {
    a.best = d;
    a.stuck = 0;
  } else if (++a.stuck > STUCK_MAX) {
    return false;
  }
  const base = Math.atan2(dx, dz);
  let hx = dx / d;
  let hz = dz / d;
  let heading = base;
  let leg = d;
  if (!rayFree(e, a, hx, hz)) {
    // Keep going the same way round an obstacle once a side is chosen, or a walker dithers in front of it.
    const side = a.side !== 0 ? a.side : (a.id + e.tick) & 1 ? 1 : -1;
    let ok = false;
    for (let k = 0; k < SWEEP.length; k++) {
      const eighths = SWEEP[k] as number;
      heading = base + side * eighths * 0.7854;
      hx = Math.sin(heading);
      hz = Math.cos(heading);
      if (rayFree(e, a, hx, hz)) {
        ok = true;
        a.side = eighths > 0 ? side : -side;
        break;
      }
    }
    if (!ok) return false;
    // A sidestep, longer at a run so that an animal skirting a shore at speed is not re-planning every other tick.
    leg = Math.min(d, Math.max(HOP, a.speed * 0.5));
    if (heading > PI) heading -= TAU;
    else if (heading < -PI) heading += TAU;
  }
  a.vx = hx * a.speed;
  a.vz = hz * a.speed;
  a.yawT = heading;
  a.leg = leg;
  a.mode = MODE_WALK;
  return true;
}

/** The goal cannot be reached this way: stop, remember that it needs a route, and wake the brain. */
function giveUp(e: Eco, a: Animal): void {
  a.shutX = a.gx;
  a.shutZ = a.gz;
  a.shutUntil = e.now + SHUT_FOR;
  halt(a);
  a.failed = true;
  a.nextThink = e.tick;
}

/**
 * Give a walker a goal and a pace without setting it moving: `aim`, or the
 * route it is waiting for, does that. Given much the same goal as it is
 * already making for, as a follower is at every thought, it keeps its count of
 * legs that brought it no nearer and the side it was going round by. Started
 * afresh each time, a walker up a blind alley that points at its goal would go
 * to the end and back for ever, and never reach the count at which it gives
 * the straight way up and asks for a route.
 */
export function setGoal(e: Eco, a: Animal, gx: number, gz: number, speed: number, reach: number): void {
  const w = e.world;
  const nx = gx < 1.5 ? 1.5 : gx > w.sx - 1.5 ? w.sx - 1.5 : gx;
  const nz = gz < 1.5 ? 1.5 : gz > w.sz - 1.5 ? w.sz - 1.5 : gz;
  const shift = a.hasGoal && !a.arrived && !a.failed ? Math.hypot(nx - a.gx, nz - a.gz) : Infinity;
  if (shift < SAME_GOAL) {
    // It is not held to account for the goal having moved away from it.
    const away = Math.hypot(nx - a.x, nz - a.z) - Math.hypot(a.gx - a.x, a.gz - a.z);
    if (away > 0) a.best += away;
  } else {
    a.side = 0;
    a.stuck = 0;
    a.best = Infinity;
  }
  a.gx = nx;
  a.gz = nz;
  a.reach = reach;
  a.hasGoal = true;
  a.arrived = false;
  a.failed = false;
  a.strict = 0;
  setPace(a, speed);
}

export function setPace(a: Animal, speed: number): void {
  a.speed = speed;
  const running = speed > a.sp.walk * 1.7;
  a.gaitK = 1 / (running ? a.sp.run : a.sp.walk);
  a.anim = running ? 'run' : 'walk';
}

/**
 * Set a walker off toward a point by sight, at a speed. Returns false when it
 * does not set off: either it is already there (`arrived`) or every way is
 * shut (`failed`). Once under way, reaching the goal or giving it up wakes its
 * brain. For a goal that may be far off or out of sight use `travelTo`.
 */
export function walkTo(e: Eco, a: Animal, gx: number, gz: number, speed: number, reach = 0.6): boolean {
  if (a.route !== null || a.ask !== null) halt(a);
  setGoal(e, a, gx, gz, speed, reach);
  const thinkAt = a.nextThink;
  if (!aim(e, a)) {
    halt(a);
    a.failed = true;
    return false;
  }
  if (a.arrived) {
    // The caller is the brain: it needs no waking, and must not be woken every tick.
    a.nextThink = thinkAt;
    return false;
  }
  return true;
}

/** Set a walker that has its goal off along a route to it. */
export function takeRoute(e: Eco, a: Animal, path: Path): void {
  a.route = path;
  a.routeAt = 0;
  setPace(a, a.speed);
  if (!aim(e, a)) giveUp(e, a);
}

export function moveWalker(e: Eco, a: Animal): void {
  const nx = a.x + a.vx * DT;
  const nz = a.z + a.vz * DT;
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  if (ix !== a.cx || iz !== a.cz) {
    let y = a.cy;
    if (ix !== a.cx && iz !== a.cz) {
      // Into the column diagonally across in one step: by way of the neighbour its line crosses first, as `rayFree` looked.
      const tx = ((a.vx > 0 ? a.cx + 1 : a.cx) - a.x) / a.vx;
      const tz = ((a.vz > 0 ? a.cz + 1 : a.cz) - a.z) / a.vz;
      y = tx < tz ? canEnter(e, a, ix, a.cz, y) : canEnter(e, a, a.cx, iz, y);
    }
    if (y >= 0) y = canEnter(e, a, ix, iz, y);
    if (y < 0) {
      if (a.route !== null && a.strict === 0) {
        // A line the map called open turned out shut: take the next cells of the route exactly.
        a.strict = STRICT_FOR;
        if (aim(e, a)) return;
      }
      // By sight a walker feels for another way. On a route taken exactly there is none to feel for:
      // the ground has changed since the route was found, and it is given up for a new one.
      if (a.route !== null || !aim(e, a)) giveUp(e, a);
      return;
    }
    a.cx = ix;
    a.cz = iz;
    a.cy = y;
    a.gy = enterGy;
    // Up a step at once, so the body is never inside the riser; down one it drops over a few ticks.
    if (a.gy > a.y) a.y = a.gy;
    e.hash.moved(a);
  }
  a.x = nx;
  a.z = nz;
  if (a.y > a.gy) {
    a.y -= FALL * DT;
    if (a.y < a.gy) a.y = a.gy;
  }
  const step = a.speed * DT;
  a.animTime += step * a.gaitK;
  if (a.yaw !== a.yawT) turn(a, TURN);
  a.leg -= step;
  if (a.leg <= 0 && !aim(e, a)) giveUp(e, a);
}

/** Stand a walker at a point whose feet cell and surface height are known. */
export function placeWalker(e: Eco, a: Animal, x: number, cy: number, z: number, gy: number): void {
  a.x = x;
  a.z = z;
  a.y = gy;
  a.gy = gy;
  a.cx = Math.floor(x);
  a.cy = cy;
  a.cz = Math.floor(z);
  a.mode = MODE_STILL;
  a.speed = 0;
  a.vx = 0;
  a.vz = 0;
  a.hasGoal = false;
  // Wherever it was bound, it is not on that route any more.
  a.route = null;
  if (a.ask !== null) {
    a.ask.dropped = true;
    a.ask = null;
  }
  e.hash.moved(a);
}

/**
 * Put a walker on its feet in the column it is in, or the nearest column it
 * can stand in, after the ground under it changed. Returns false if there is
 * nowhere within reach.
 */
export function unstick(e: Eco, a: Animal): boolean {
  const w = e.world;
  for (let ring = 0; ring <= 3; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = a.cx + dx;
        const z = a.cz + dz;
        if (x < 1 || z < 1 || x >= w.sx - 1 || z >= w.sz - 1) continue;
        // Nearest level first: the same, then one down, one up, two down, and so on.
        for (let k = 0; k <= 8; k++) {
          const y = a.cy + (k & 1 ? -((k + 1) >> 1) : k >> 1);
          const g = standHeight(w, x, y, z, WALK_OPT);
          if (g !== g) continue;
          placeWalker(e, a, x + 0.5, y, z + 0.5, g);
          return true;
        }
      }
    }
  }
  return false;
}

/** True when a walker's cell can still be stood in; refreshes the height of the surface under it. */
export function footingOk(e: Eco, a: Animal): boolean {
  const g = standHeight(e.world, a.cx, a.cy, a.cz, WALK_OPT);
  if (g !== g) return false;
  a.gy = g;
  return true;
}

/** True when the cell holding the middle of an animal's body is free of solid blocks. */
export function bodyClear(e: Eco, a: Animal): boolean {
  return !SOLID[e.world.get(Math.floor(a.x), Math.floor(a.y + 0.4), Math.floor(a.z))];
}
