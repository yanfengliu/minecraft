// Journeys. `walkTo` (motion.ts) takes a walker to a goal it can see its way
// to. These send one to a goal that may be far off or round a corner: by
// sight when the straight line can be walked, and otherwise by a route from
// the path service (trails.ts), which the walker stands and waits for, a
// second or so, and then follows. What it learns on the way is remembered for
// a while, so that a brain which sends it to the same place every thought
// does not have the same search made every thought.

import { standHeight } from '../../world/walk';
import { type Path, packCell } from '../nav';
import { WALK_OPT, halt, placeWalker, setGoal, setPace, takeRoute, walkTo } from './motion';
import type { Eco } from './state';
import { type Animal, type Ask, MODE_WALK } from './types';

/** A goal nearer than this is walked to by sight without first asking whether the straight line is open. */
const BY_SIGHT = 14;
/** Being sent to within this many blocks of where it is already bound changes nothing. */
const SAME_GOAL = 3;
/** Seconds a goal no route leads to is left alone, and how near to it another goal has to be to count as the same. */
const NO_WAY_FOR = 300;
const NO_WAY_NEAR = 12;
/** Seconds after any search that failed before an animal asks for another route. */
const ASK_AGAIN = 20;
/** A hunter keeps to its route while its quarry is within this many blocks of where the route leads. */
const QUARRY_DRIFT = 8;
/** How far round a goal that cannot be stood in a place to stand is looked for. */
const GOAL_REACH = 4;
/** How far an animal shut in where it stands will push through to open ground. */
const BREAK_OUT = 6;
/** Seconds a walker gives a berth to the place where a person frightened it: two hours of the day. */
export const SHY_FOR = 120;
/** How much wider than the distance it runs from people at that berth is, and how far outside it a walker goes round. */
const BERTH_OVER = 4;
const ROUND_BY = 4;
/** How far beyond the edge of ground it should keep off an animal comes out of it. */
const OUT_CLEAR = 3;
/** Which way round, in sixths of a circle from straight outward, the next way out is tried after one turned out shut. */
const OUT_TURNS = [0, 1, -1, 2, -2, 3];

/** True while a walker is on its way somewhere: walking, or standing waiting for the route it asked for. */
export function underWay(a: Animal): boolean {
  return a.mode === MODE_WALK || a.ask !== null;
}

/**
 * The feet cell nearest to a point that a route can end in: on the surface,
 * off the ground the animal keeps out of, and part of open country rather
 * than a pocket nothing leads to. Returns it packed, or -1.
 */
function goalCell(e: Eco, a: Animal, gx: number, gz: number): number {
  const map = e.trails.map;
  const cx = Math.floor(gx);
  const cz = Math.floor(gz);
  // An animal that is in a pocket itself may be bound for somewhere else in it: the search decides.
  const anywhere = !map.roomy(a.cx, a.cz);
  for (let ring = 0; ring <= GOAL_REACH; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const y = map.levelAt(cx + dx, cz + dz);
        if (y > 0 && (anywhere || map.roomy(cx + dx, cz + dz))) return packCell(cx + dx, y, cz + dz);
      }
    }
  }
  return -1;
}

/**
 * Set a walker off toward a point that may be far off or round a corner.
 * Returns true while the journey is on (under way, or waiting for a route)
 * and false with `arrived` or `failed` set, as `walkTo` does. Sent again to
 * the place it is already bound for, it only changes its pace: a brain may
 * call this every thought.
 */
export function travelTo(e: Eco, a: Animal, gx: number, gz: number, speed: number, reach = 0.6): boolean {
  if ((a.ask !== null || a.route !== null) && Math.abs(gx - a.tx) < SAME_GOAL && Math.abs(gz - a.tz) < SAME_GOAL) {
    if (speed !== a.speed) {
      const k = a.speed > 0 ? speed / a.speed : 0;
      a.vx *= k;
      a.vz *= k;
      setPace(a, speed);
      if (a.ask !== null) a.anim = 'idle';
    }
    return true;
  }
  const dx = gx - a.x;
  const dz = gz - a.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  // Routes keep off the ground wild animals avoid, so one bold enough to cross it goes by sight alone. So does an
  // animal that is on such ground and not bold, as long as that takes it outward; when it does not (a fence in the
  // way, or the edge of one area lying inside the next), it asks for the way off it.
  const within = e.avoid.length > 0 && e.habitat.inAvoid(a.x, a.z);
  const shut = e.now < a.shutUntil && Math.abs(gx - a.shutX) < SAME_GOAL && Math.abs(gz - a.shutZ) < SAME_GOAL;
  if (a.bold || (!shut && (within || d < BY_SIGHT || lineOpen(e, a, dx, dz, d, reach)))) {
    if (walkTo(e, a, gx, gz, speed, reach) || a.arrived) return !a.arrived;
    if (a.bold) return false;
  }
  return routeTo(e, a, gx, gz, speed, reach);
}

/** True while a place is too near where a person frightened this animal a little while ago for it to go there. */
export function keptOff(e: Eco, a: Animal, x: number, z: number): boolean {
  if (a.shyUntil <= e.now || a.bold) return false;
  const r = a.sp.flight + BERTH_OVER;
  return (x - a.shyX) * (x - a.shyX) + (z - a.shyZ) * (z - a.shyZ) < r * r;
}

/**
 * As `travelTo`, for a walker that keeps clear of people. Where one frightened
 * it a little while ago is given a berth: if that place lies on its way it
 * goes round, a leg at a time, so it may report itself arrived when it is only
 * round the corner. The caller goes by how far it still is from where it is
 * going, and sends it on. A place that is itself too near (`keptOff`) it does
 * not set out for: `failed`, as for one that cannot be reached. Sent straight
 * there instead, it would walk back into whoever is working in its way and
 * run off again, for as long as they stayed.
 */
export function travelClear(e: Eco, a: Animal, gx: number, gz: number, speed: number, reach = 0.6): boolean {
  if (a.shyUntil <= e.now || a.bold) return travelTo(e, a, gx, gz, speed, reach);
  if (keptOff(e, a, gx, gz)) {
    halt(a);
    a.arrived = false;
    a.failed = true;
    return false;
  }
  const dx = gx - a.x;
  const dz = gz - a.z;
  const len2 = dx * dx + dz * dz;
  // How far along the way the place is passed: behind it, or beyond where it is going, and there is nothing to go round.
  const t = len2 < 1 ? 0 : ((a.shyX - a.x) * dx + (a.shyZ - a.z) * dz) / len2;
  if (t <= 0 || t >= 1) return travelTo(e, a, gx, gz, speed, reach);
  let nx = a.x + dx * t - a.shyX;
  let nz = a.z + dz * t - a.shyZ;
  const off = Math.sqrt(nx * nx + nz * nz);
  const r = a.sp.flight + BERTH_OVER;
  if (off >= r) return travelTo(e, a, gx, gz, speed, reach);
  if (off < 0.01) {
    // Dead ahead: either side will do.
    const len = Math.sqrt(len2);
    nx = -dz / len;
    nz = dx / len;
  } else {
    nx /= off;
    nz /= off;
  }
  // Out to the side its way already passes on, clear of the berth; from there it looks again.
  return travelTo(e, a, a.shyX + nx * (r + ROUND_BY), a.shyZ + nz * (r + ROUND_BY), speed, 3);
}

/**
 * Where an animal on ground it should keep off comes out of it: straight
 * outward from the middle of the area it is in (and of any other that lands
 * it in), or, when ways out have already turned out shut, so many sixths of a
 * circle round from that. Returns the feet cell, packed, or -1.
 */
function wayOut(e: Eco, a: Animal): number {
  const map = e.trails.map;
  const turn = ((OUT_TURNS[a.outTurn % OUT_TURNS.length] as number) * Math.PI) / 3;
  let x = a.x;
  let z = a.z;
  for (let pass = 0; pass < 8; pass++) {
    let inside = false;
    for (const area of e.avoid) {
      const dx = x - area.x;
      const dz = z - area.z;
      if (dx * dx + dz * dz >= area.radius * area.radius) continue;
      const ang = Math.atan2(dx, dz) + (pass === 0 ? turn : 0);
      x = area.x + Math.sin(ang) * (area.radius + OUT_CLEAR);
      z = area.z + Math.cos(ang) * (area.radius + OUT_CLEAR);
      inside = true;
      break;
    }
    if (!inside) break;
  }
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  for (let ring = 0; ring <= BREAK_OUT; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const y = map.levelAt(cx + dx, cz + dz);
        if (y > 0 && map.roomy(cx + dx, cz + dz)) return packCell(cx + dx, y, cz + dz);
      }
    }
  }
  return -1;
}

/** Ask for a route to a point, and stand until it comes. Returns false, with `failed` set, when there is no asking. */
function routeTo(e: Eco, a: Animal, gx: number, gz: number, speed: number, reach: number): boolean {
  halt(a);
  if (e.now < a.askAfter || (e.now < a.noWayUntil && Math.abs(gx - a.noWayX) < NO_WAY_NEAR && Math.abs(gz - a.noWayZ) < NO_WAY_NEAR)) {
    a.failed = true;
    return false;
  }
  const cell = goalCell(e, a, gx, gz);
  if (cell < 0) {
    a.failed = true;
    return false;
  }
  const within = e.avoid.length > 0 && e.habitat.inAvoid(a.x, a.z);
  const out = within ? wayOut(e, a) : -1;
  if (within && out < 0) {
    // Nowhere to stand where that way comes out: another way round next time.
    a.outTurn++;
    a.failed = true;
    return false;
  }
  const x = cell & 1023;
  const z = (cell >> 10) & 1023;
  // A goal that cannot itself be stood in is moved to the nearest place that can.
  const moved = x !== Math.floor(gx) || z !== Math.floor(gz);
  setGoal(e, a, moved ? x + 0.5 : gx, moved ? z + 0.5 : gz, speed, reach);
  a.anim = 'idle';
  a.tx = gx;
  a.tz = gz;
  a.ask = e.trails.ask(a, x, cell >> 20, z, out);
  return true;
}

/** Can the straight line to a goal be walked, as far as within reach of it? */
function lineOpen(e: Eco, a: Animal, dx: number, dz: number, d: number, reach: number): boolean {
  const k = d > reach ? (d - reach) / d : 0;
  return e.trails.map.straight(a.x, a.cy, a.z, a.x + dx * k, a.z + dz * k);
}

/**
 * Go after something that moves: by sight while the straight way is open, and
 * by a route to where it is now when that is shut. The route is kept while
 * the quarry stays near where it leads, so a chase round a crag does not stop
 * to think at every step. Returns as `walkTo` does.
 */
export function pursue(e: Eco, a: Animal, tx: number, tz: number, speed: number, reach = 0.6): boolean {
  if (a.ask !== null || a.route !== null) {
    const dx = tx - a.tx;
    const dz = tz - a.tz;
    if (dx * dx + dz * dz < QUARRY_DRIFT * QUARRY_DRIFT) return travelTo(e, a, a.tx, a.tz, speed, reach);
  }
  // Not by sight again to where the straight way has just turned out shut.
  if (a.bold || !(e.now < a.shutUntil && Math.abs(tx - a.shutX) < QUARRY_DRIFT && Math.abs(tz - a.shutZ) < QUARRY_DRIFT)) {
    if (walkTo(e, a, tx, tz, speed, reach) || a.arrived) return !a.arrived;
    if (a.bold) return false;
  }
  return routeTo(e, a, tx, tz, speed, reach);
}

/**
 * An animal shut in where it stands, with the place it wants beyond: in the
 * hollow under a tree that has grown up round it, or on a ledge the ground
 * fell away from. It pushes through to the nearest open ground, a few blocks
 * at most. Returns false when there is none that near.
 */
function breakOut(e: Eco, a: Animal): boolean {
  const map = e.trails.map;
  if (map.levelAt(a.cx, a.cz) === a.cy && map.roomy(a.cx, a.cz)) return false;
  for (let ring = 1; ring <= BREAK_OUT; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = a.cx + dx;
        const z = a.cz + dz;
        const y = map.levelAt(x, z);
        if (y === 0 || Math.abs(y - a.cy) > 4 || !map.roomy(x, z)) continue;
        placeWalker(e, a, x + 0.5, y, z + 0.5, standHeight(e.world, x, y, z, WALK_OPT));
        return true;
      }
    }
  }
  return false;
}

/**
 * The path service's answer to a walker's request: set off along the route,
 * or give the journey up. `dry` says the search tried everywhere the animal
 * could walk to and the goal was not among it.
 */
export function routeAnswered(e: Eco, ask: Ask, path: Path | null, dry: boolean): void {
  const a = ask.a;
  if (a.ask !== ask) return;
  a.ask = null;
  if (path !== null) {
    a.outTurn = 0;
    takeRoute(e, a, path);
    return;
  }
  a.nextThink = e.tick;
  if (dry && breakOut(e, a)) return;
  if (ask.out >= 0) {
    // It is the way off this ground that was shut, not the way to the goal: another way out next time, and soon.
    a.outTurn++;
  } else {
    a.noWayX = a.tx;
    a.noWayZ = a.tz;
    a.noWayUntil = e.now + NO_WAY_FOR;
  }
  a.askAfter = e.now + ASK_AGAIN;
  halt(a);
  a.failed = true;
}
