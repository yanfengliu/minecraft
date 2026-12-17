// A bird of prey's kill: marking quarry or a vole in the open, the stoop,
// the strike, and the meal, eaten where it fell or carried to the hen on the
// nest. The quarry can see the stoop coming, and reaching cover saves it.

import { IS_LOG } from '../../world/blocks';
import { perchAt } from './birds';
import { alarmGroup, vigour, wait } from './brain';
import { mealOf } from './hunting';
import { steerTo } from './movers';
import { goPerch, isOwl, launch, nestSpot, openGround } from './perch';
import { kill } from './population';
import { RABBIT, SQUIRREL, bit } from './species';
import type { Eco } from './state';
import { airFloor } from './terrain';
import {
  type Animal, DIED_PREDATOR, MODE_CLIMB, MODE_FLY, ST_CHASE, ST_FEED, ST_HIDE, ST_HUNT, ST_PERCH, ST_TRAVEL, WHY_BREED, WHY_HUNGRY,
  WHY_PREDATOR,
} from './types';

/** What a hawk or an owl takes besides voles: rabbits and squirrels, on the ground in the open. */
const QUARRY = bit(RABBIT) | bit(SQUIRREL);
/** How fast it stoops, hawk then owl: a hawk comes down faster. */
const STOOP = [18, 11] as const;
/** The chance that a look at quarry in sight is the one that marks it. */
const MARKS = 0.5;
/** How many voles there are in the grass, by season: fewest at the end of winter. */
const VOLES = [1, 1.2, 0.9, 0.45] as const;
/**
 * The chance at each look, at a season's supply of 1, that it sees a vole move
 * in meadow grass within sight: one in fifteen minutes or so. A bird of prey
 * lives on voles, five or so a day, and a cock feeding a hen on the nest needs
 * twice that from a night or a day's hunting.
 */
const VOLE_SEEN = 0.1;
/** The chance a drop on a vole takes it, what one is worth, and the seconds it takes to eat. */
const VOLE_TAKEN = 0.6;
const VOLE_MEAL = 0.1;
const VOLE_EAT = 8;
/** The chance a strike at quarry still in the open takes it; the young, the old and the starving are easier. */
const TAKES = 0.45;
/** A strike at quarry that saw it coming and is running takes it this much less often. */
const SEEN_TAKES = 0.6;
/** The chance, each tenth of a second of a stoop within its quarry's wariness, that the quarry sees it. */
const SEES = 0.15;
/**
 * How near a trunk a squirrel need be to be safe from a stoop, a bound or
 * two; and how much harder one is to hold than a rabbit, caught in the open
 * all the same: it twists and jinks, and a squirrel is a small part of what a
 * hawk or an owl lives on.
 */
const TRUNK_BOUND = 3;
const AGILE = 0.4;
/** A hen fed this well is not brought food, and a cock this hungry eats what he catches. */
const HEN_FED = 0.15;
const SELF_FIRST = 0.6;
/** Seconds a stoop may last before it is given up. */
const STOOP_FOR = 6;

/**
 * The hen this bird feeds: its mate, kept on the nest by eggs or young, if she
 * could eat. A cock that is starving himself feeds himself first: one that
 * gave all he caught would die, and the hen and the young with him.
 */
export function henToFeed(a: Animal): Animal | null {
  if (a.female || a.mother || a.hunger > SELF_FIRST) return null;
  for (const m of a.group.members) {
    if (m.female && !m.mother && m.alive && (m.dueAt !== 0 || m.young > 0) && m.hunger > HEN_FED) return m;
  }
  return null;
}

/** Is this animal out under the open sky, where a bird above can see it? */
function inOpen(e: Eco, p: Animal): boolean {
  return e.world.height(p.cx, p.cz) <= p.cy + 1;
}

/**
 * A trunk within `r` blocks of a squirrel on the ground. One that near a tree
 * is no mark for a bird: it is round the far side of the trunk, and up it,
 * before anything can drop on it.
 */
function trunkNear(e: Eco, p: Animal, r: number): boolean {
  const w = e.world;
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      if (IS_LOG[w.get(p.cx + dx, p.cy, p.cz + dz)] || IS_LOG[w.get(p.cx + dx, p.cy + 1, p.cz + dz)]) return true;
    }
  }
  return false;
}

/**
 * One look round for something to drop on, within `reach` of where it is.
 * Starts the stoop and returns true when it sees something.
 */
export function look(e: Eco, a: Animal, reach: number): boolean {
  const n = e.hash.collect(a.x, a.z, reach, QUARRY, e.found);
  let best: Animal | null = null;
  let bestD = reach * reach;
  for (let i = 0; i < n; i++) {
    const p = e.found[i] as Animal;
    if (!p.alive || p.hidden || p.state === ST_HIDE || p.mode === MODE_CLIMB || !inOpen(e, p) || e.habitat.inAvoid(p.x, p.z)) continue;
    if (p.sp.climbs && trunkNear(e, p, TRUNK_BOUND)) continue;
    const d = (p.x - a.x) * (p.x - a.x) + (p.z - a.z) * (p.z - a.z);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best && e.rng.chance(MARKS)) {
    stoopAt(e, a, best, best.x, best.y, best.z);
    return true;
  }
  if (!e.rng.chance(VOLE_SEEN * (VOLES[e.season] as number))) return false;
  // Somewhere in the open it can see: a few tries, since a perch at the edge of a wood looks half on trees.
  for (let t = 0; t < 4; t++) {
    const ang = e.rng.range(0, Math.PI * 2);
    const d = e.rng.range(2, reach * 0.7);
    const x = Math.floor(a.x + Math.sin(ang) * d);
    const z = Math.floor(a.z + Math.cos(ang) * d);
    const y = openGround(e, x, z);
    if (y < 0) continue;
    stoopAt(e, a, null, x + 0.5, y, z + 0.5);
    return true;
  }
  return false;
}

function stoopAt(e: Eco, a: Animal, prey: Animal | null, x: number, y: number, z: number): void {
  if (a.mode !== MODE_FLY) launch(e, a, WHY_HUNGRY);
  a.state = ST_CHASE;
  a.why = WHY_HUNGRY;
  a.prey = prey;
  a.seen = false;
  a.landing = false;
  a.px = x;
  a.py = y;
  a.pz = z;
  a.until = e.now + STOOP_FOR;
  // Drawn with its wings drawn back: the one time a bird of prey is drawn running.
  a.anim = 'run';
  wait(e, a, 0.1);
}

/** One tenth of a second of a stoop. */
export function stoop(e: Eco, a: Animal): void {
  const p = a.prey;
  if (p) {
    // Down its burrow, up its tree, under the boughs where no bird can stoop, or gone: there is nothing to strike at.
    if (!p.alive || p.hidden || p.state === ST_HIDE || (p.mode === MODE_CLIMB && p.y > p.gy + 0.8) || !inOpen(e, p)) {
      missed(e, a);
      return;
    }
    a.px = p.x;
    a.py = p.y;
    a.pz = p.z;
    if (!a.seen) {
      const r = p.sp.wary[1];
      const d2 = (p.x - a.x) * (p.x - a.x) + (p.y - a.y) * (p.y - a.y) + (p.z - a.z) * (p.z - a.z);
      if (d2 < r * r && e.rng.chance(SEES)) {
        a.seen = true;
        alarmGroup(e, p.group, a.x, a.z, WHY_PREDATOR);
      }
    }
  }
  if (e.now > a.until) {
    missed(e, a);
    return;
  }
  const dx = a.px - a.x;
  const dy = a.py + 0.3 - a.y;
  const dz = a.pz - a.z;
  if (dx * dx + dy * dy + dz * dz < 1.4 * 1.4) {
    strike(e, a);
    return;
  }
  steerTo(a, a.px, a.py + 0.3, a.pz, (STOOP[isOwl(a) ? 1 : 0] as number) * vigour(e, a));
  a.anim = 'run';
  wait(e, a, 0.1);
}

/** The talons go in: it has its kill, or it has not. */
function strike(e: Eco, a: Animal): void {
  const p = a.prey;
  const sp = a.sp;
  a.prey = null;
  if (p) {
    const chance = Math.min(0.95, TAKES * (2 - vigour(e, p)) * (a.seen ? SEEN_TAKES : 1) * (p.sp.climbs ? AGILE : 1));
    if (p.alive && !p.hidden && p.state !== ST_HIDE && e.rng.chance(chance)) {
      const eat = 12 + 28 * p.sp.meat;
      e.kills[sp.index] = (e.kills[sp.index] as number) + 1;
      // A cock with a hen on the nest takes it to her, and nothing is left where it fell.
      const home = henToFeed(a) !== null;
      const meal = mealOf(a, p);
      const x = p.x;
      const y = p.y;
      const z = p.z;
      kill(e, p, DIED_PREDATOR, home ? 0.5 : eat + 2);
      if (home) carryHome(e, a, meal);
      else {
        a.meal = meal;
        feedAt(e, a, x, y, z, eat);
      }
      return;
    }
    alarmGroup(e, p.group, a.x, a.z, WHY_PREDATOR);
  } else if (e.rng.chance(VOLE_TAKEN)) {
    if (henToFeed(a)) carryHome(e, a, VOLE_MEAL);
    else {
      a.meal = VOLE_MEAL;
      feedAt(e, a, a.px, a.py, a.pz, VOLE_EAT);
    }
    return;
  }
  missed(e, a);
}

/** Up from the kill with it, for the nest. */
function carryHome(e: Eco, a: Animal, meal: number): void {
  a.carry = meal;
  nestSpot(e, a, e.spot);
  a.px = e.spot.x;
  a.py = e.spot.y;
  a.pz = e.spot.z;
  goPerch(e, a, WHY_BREED);
  a.state = ST_TRAVEL;
}

/** At the nest with food: the hen has it if she is there to take it, and otherwise he eats it. */
export function deliver(e: Eco, a: Animal): void {
  const spot = e.spot;
  nestSpot(e, a, spot);
  const dx = spot.x - a.x;
  const dz = spot.z - a.z;
  if (a.mode === MODE_FLY || dx * dx + dz * dz > 1 || Math.abs(a.y - spot.y) > 1.5) {
    a.px = spot.x;
    a.py = spot.y;
    a.pz = spot.z;
    goPerch(e, a, WHY_BREED);
    a.state = ST_TRAVEL;
    return;
  }
  const hen = henToFeed(a);
  const meal = a.carry;
  a.carry = 0;
  if (hen && hen.mode !== MODE_FLY && hen.state !== ST_FEED && Math.hypot(hen.x - a.x, hen.z - a.z) < 3) {
    hen.state = ST_FEED;
    hen.anim = 'eat';
    hen.why = WHY_BREED;
    hen.meal = meal;
    hen.until = e.now + 10 + 30 * meal;
    wait(e, hen, 1);
    a.state = ST_PERCH;
    a.anim = 'idle';
    a.why = WHY_BREED;
    wait(e, a, 4);
    return;
  }
  a.meal = meal;
  a.state = ST_FEED;
  a.anim = 'eat';
  a.why = WHY_HUNGRY;
  a.until = e.now + 10 + 30 * meal;
  wait(e, a, 1);
}

/** Down on the ground over what it caught, to eat it there. */
function feedAt(e: Eco, a: Animal, x: number, y: number, z: number, seconds: number): void {
  perchAt(e, a, x, y, z);
  a.state = ST_FEED;
  a.anim = 'eat';
  a.why = WHY_HUNGRY;
  a.until = e.now + seconds;
  wait(e, a, 1);
}

/** Up again from a stoop that came to nothing. */
function missed(e: Eco, a: Animal): void {
  const sp = a.sp;
  a.prey = null;
  a.state = ST_HUNT;
  a.why = WHY_HUNGRY;
  a.until = e.now + (isOwl(a) ? e.rng.range(2, 6) : e.rng.range(20, 60));
  steerTo(a, a.x + a.vx, airFloor(e.world, a.cx, a.cz) + sp.altitude, a.z + a.vz, sp.fly);
  a.anim = 'fly';
  wait(e, a, 1);
}
