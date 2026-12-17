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
  // Routes keep off the ground wild animals avoid, so an animal on such ground (the way out is any way outward),
  // or one bold enough to cross it, goes by sight alone.
  const lawless = a.bold || e.habitat.inAvoid(a.x, a.z);
  const shut = e.now < a.shutUntil && Math.abs(gx - a.shutX) < SAME_GOAL && Math.abs(gz - a.shutZ) < SAME_GOAL;
  if (lawless || (!shut && (d < BY_SIGHT || lineOpen(e, a, dx, dz, d, reach)))) {
    if (walkTo(e, a, gx, gz, speed, reach) || a.arrived) return !a.arrived;
    if (lawless) return false;
  }
  return routeTo(e, a, gx, gz, speed, reach);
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
  const x = cell & 1023;
  const z = (cell >> 10) & 1023;
  // A goal that cannot itself be stood in is moved to the nearest place that can.
  const moved = x !== Math.floor(gx) || z !== Math.floor(gz);
  setGoal(e, a, moved ? x + 0.5 : gx, moved ? z + 0.5 : gz, speed, reach);
  a.anim = 'idle';
  a.tx = gx;
  a.tz = gz;
  a.ask = e.trails.ask(a, x, cell >> 20, z);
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
  const lawless = a.bold || e.habitat.inAvoid(a.x, a.z);
  // Not by sight again to where the straight way has just turned out shut.
  if (lawless || !(e.now < a.shutUntil && Math.abs(tx - a.shutX) < QUARRY_DRIFT && Math.abs(tz - a.shutZ) < QUARRY_DRIFT)) {
    if (walkTo(e, a, tx, tz, speed, reach) || a.arrived) return !a.arrived;
    if (lawless) return false;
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
    takeRoute(e, a, path);
    return;
  }
  a.nextThink = e.tick;
  if (dry && breakOut(e, a)) return;
  a.noWayX = a.tx;
  a.noWayZ = a.tz;
  a.noWayUntil = e.now + NO_WAY_FOR;
  a.askAfter = e.now + ASK_AGAIN;
  halt(a);
  a.failed = true;
}
