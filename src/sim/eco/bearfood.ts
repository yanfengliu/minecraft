// What a bear eats and how it gets it: the four fares of its year, which it
// chooses between by the season and by what can be had from where it is, and
// keeps at while there is more to be had. Grass and herbs it crops as a deer
// does, berries it strips a bush at a time, mast it roots out of the leaf
// litter of the woods' store, and fish it swipes from the bank of fresh water,
// taking them off that water's stock. What it eats past its fill, out of the
// winter, it lays on as fat.

import { B } from '../../world/blocks';
import { findFood, passOver, passedOver, wait } from './brain';
import { H_MEADOW, H_WOOD, type Spot, type WaterBody } from './habitat';
import { scatter } from './hunting';
import { halt, walkTo } from './motion';
import { BEAR, FOOD_BERRY, FOOD_FLOWER, FOOD_GRASS } from './species';
import type { Eco } from './state';
import { FOOD } from './terrain';
import { keptOff, travelClear, underWay } from './travel';
import { type Animal, MODE_STILL, MODE_WALK, ST_EAT, ST_HUNT, ST_IDLE, ST_SEEK, ST_WANDER } from './types';
import { bankSpot, faceWater } from './wading';

// What a bear is out after (`Animal.fare`).
export const FARE_NONE = 0;
export const FARE_GRASS = 1;
export const FARE_BERRY = 2;
export const FARE_MAST = 3;
export const FARE_FISH = 4;
export const FARES = 5;

/** How much a bear wants each food in each season, as weights for grass, berries, mast and fish. */
const TASTE: readonly (readonly [number, number, number, number])[] = [
  // Spring: the new grass, what mast the winter left, and the fish.
  [1, 0, 0.3, 0.6],
  [0.3, 1, 0, 0.8],
  [0.1, 0.8, 1, 0.5],
  // Winter, for one that hunger has woken.
  [1, 0, 0.5, 0.4],
];

/** Fat laid on for each unit of hunger that what it ate past its fill would have taken off. */
const FAT_GAIN = 0.8;

/**
 * What a bush of berries, a mouthful of mast and a fish take off its hunger (a
 * mouthful of grass is `Species.bite`). A day spent rooting in a wood with a
 * good crop lays on about a seventh of what a bear can carry, so an autumn of
 * mast alone fattens it for the winter; berries and fish do it faster.
 */
const BERRY_WORTH = 0.035;
const MAST_WORTH = 0.009;
const FISH_WORTH = 0.045;

/** Seconds it takes to strip a bush, to root out a mouthful of mast, and to eat a fish. */
const BERRY_TIME = 14;
const MAST_TIME = 10;
const FISH_TIME = 12;

/** Fishing: seconds between swipes, the chance a swipe takes a fish from water full of them (it falls with the stock), and what a fish takes off the stock. */
const SWIPE = 5;
const TAKES = 0.22;
const FISH_STOCK = 0.3;

/** The chance, at each mouthful of grass or mast, that it looks round for something better to eat. */
const LOOK_UP = 0.12;
/** Fruitless swipes or mouthfuls in a row after which it tries elsewhere. */
const PATIENCE = 24;

/** Water fished down below this share of what it carries is not worth going to. */
const FISHED_OUT = 0.25;

/** How far it goes for berries, for fish, for mast and for grass, and how far from its den it ranges. */
const BERRY_REACH = 100;
const FISH_REACH = 220;
const MAST_REACH = 80;
const GRAZE_REACH = 60;
const RANGE = 260;

/** What the bears of a simulation have eaten, by fare, and the litters lost by she-bears that went into the winter thin. */
export interface BearBook {
  fares: Int32Array;
  lost: number;
}
const BOOKS = new WeakMap<Eco, BearBook>();

export function bearBook(e: Eco): BearBook {
  let b = BOOKS.get(e);
  if (!b) {
    b = { fares: new Int32Array(FARES), lost: 0 };
    BOOKS.set(e, b);
  }
  return b;
}

/** Set off for somewhere within `r`: toward its den when it has strayed far from it. Leaves the place in `e.spot`. */
export function roam(e: Eco, a: Animal, r: number): boolean {
  const g = a.group;
  const home = Math.hypot(a.x - g.hx, a.z - g.hz) > RANGE;
  scatter(e, home ? g.hx : a.x, home ? g.hz : a.z, home ? r * 2 : r);
  if (e.habitat.inAvoid(e.spot.x, e.spot.z) || !e.habitat.inWorld(e.spot.x, e.spot.z, 4) || keptOff(e, a, e.spot.x, e.spot.z)) return false;
  return travelClear(e, a, e.spot.x, e.spot.z, a.sp.walk, 1.5);
}

/** Feed: keep on at what it is eating while there is more of it to be had, and otherwise choose again. */
export function feed(e: Eco, a: Animal): void {
  if (a.fare === FARE_NONE) choose(e, a);
  switch (a.fare) {
    case FARE_FISH:
      fishing(e, a);
      break;
    case FARE_BERRY:
      berries(e, a);
      break;
    case FARE_MAST:
      mast(e, a);
      break;
    default:
      grazing(e, a);
  }
}

/** Choose what to go after, by what the season gives and what can be had from here. */
function choose(e: Eco, a: Animal): void {
  const taste = TASTE[e.season] as readonly number[];
  a.tries = 0;
  a.hasFood = false;
  // Grass and herbs are always somewhere about; the rest only where they are.
  const grass = taste[0] as number;
  const berry = (taste[1] as number) > 0 && ripeBush(e, a, e.spot) ? (taste[1] as number) : 0;
  const nuts = (taste[2] as number) > 0 && e.mast > e.mastCap * 0.15 ? (taste[2] as number) : 0;
  const fish = (taste[3] as number) > 0 && waterFor(e, a) ? (taste[3] as number) : 0;
  const r = e.rng.float() * (grass + berry + nuts + fish);
  if (r < grass) a.fare = FARE_GRASS;
  else if (r < grass + berry) a.fare = FARE_BERRY;
  else if (r < grass + berry + nuts) a.fare = FARE_MAST;
  else a.fare = FARE_FISH;
  a.state = ST_IDLE;
}

/** The nearest ripe bush it would go to, left in `out`: off people's ground, not where it was frightened, not one it failed to reach. */
function ripeBush(e: Eco, a: Animal, out: Spot): boolean {
  const h = e.habitat;
  return e.flora.ripeNear(a.x, a.z, BERRY_REACH, out, (x, y, z) => !h.inAvoid(x + 0.5, z + 0.5) && !keptOff(e, a, x + 0.5, z + 0.5) && !passedOver(e, x, y, z));
}

/** The fresh water nearest this bear that is worth fishing, or null. */
function waterFor(e: Eco, a: Animal): WaterBody | null {
  let best: WaterBody | null = null;
  let bestD = FISH_REACH;
  for (const b of e.habitat.bodies) {
    if (b.sea || b.capacity <= 0 || b.stock < b.capacity * FISHED_OUT) continue;
    const d = Math.hypot(b.cx - a.x, b.cz - a.z);
    if (d >= bestD) continue;
    bestD = d;
    best = b;
  }
  return best;
}

function nearFood(a: Animal, r: number): boolean {
  const dx = a.foodX + 0.5 - a.x;
  const dz = a.foodZ + 0.5 - a.z;
  return dx * dx + dz * dz <= r * r;
}

/** Settle to a mouthful: the grass, berries or mast where it stands, or the fish it has caught. */
function begin(e: Eco, a: Animal, seconds: number): void {
  if (a.mode !== MODE_STILL) halt(a);
  a.state = ST_EAT;
  a.anim = 'eat';
  a.until = e.now + seconds;
  if (a.hasFood && a.fare !== FARE_FISH) a.yawT = Math.atan2(a.foodX + 0.5 - a.x, a.foodZ + 0.5 - a.z);
  wait(e, a, seconds);
}

/** Done with a mouthful: what it was worth. */
export function swallow(e: Eco, a: Animal): void {
  a.state = ST_IDLE;
  a.anim = 'idle';
  if (a.fare === FARE_FISH) {
    nourish(e, a, FISH_WORTH, FARE_FISH);
    // Back to the water's edge for the next.
    a.state = ST_HUNT;
    return;
  }
  if (a.fare === FARE_MAST) {
    // What it turns up comes out of the woods' store, and in a wood that has little left it mostly turns up nothing.
    if (e.mast >= a.sp.mast && e.rng.float() < e.mast / e.mastCap) {
      e.mast -= a.sp.mast;
      e.eaten[BEAR] = (e.eaten[BEAR] as number) + 1;
      nourish(e, a, MAST_WORTH, FARE_MAST);
      a.tries = 0;
    } else a.tries++;
    if (e.rng.chance(LOOK_UP)) a.fare = FARE_NONE;
    return;
  }
  if (!a.hasFood) return;
  a.hasFood = false;
  const w = e.world;
  const food = FOOD[w.get(a.foodX, a.foodY, a.foodZ)] as number;
  if (food & FOOD_BERRY) {
    e.flora.strip(a.foodX, a.foodY, a.foodZ);
    nourish(e, a, BERRY_WORTH, FARE_BERRY);
  } else if (food & (FOOD_GRASS | FOOD_FLOWER)) {
    w.set(a.foodX, a.foodY, a.foodZ, B.air);
    nourish(e, a, a.sp.bite, FARE_GRASS);
    // Grazing, it looks up now and then for something better.
    if (e.rng.chance(LOOK_UP)) a.fare = FARE_NONE;
  } else return;
  a.tries = 0;
  e.eaten[BEAR] = (e.eaten[BEAR] as number) + 1;
}

/**
 * Take off its hunger what a mouthful is worth; what is left over, out of the
 * winter, it lays on as fat. Grass and herbs keep a bear going but put no fat
 * on it: that takes berries, mast and fish.
 */
function nourish(e: Eco, a: Animal, worth: number, fare: number): void {
  const left = a.hunger - worth;
  if (left >= 0) a.hunger = left;
  else {
    a.hunger = 0;
    if (e.season !== 3 && fare !== FARE_GRASS) a.fat = Math.min(1, a.fat - left * FAT_GAIN);
  }
  const book = bearBook(e);
  book.fares[fare] = (book.fares[fare] as number) + 1;
}

/** Grazing: grass and herbs within a few steps, and when there are none, on to a meadow or glade near by. */
function grazing(e: Eco, a: Animal): void {
  if (a.state === ST_SEEK && a.hasFood) {
    if (a.mode === MODE_WALK) {
      wait(e, a, 2);
      return;
    }
    if (nearFood(a, 1.6)) {
      begin(e, a, a.sp.eatTime);
      return;
    }
    passOver(e, a);
  }
  if (findFood(e, a, FOOD_GRASS | FOOD_FLOWER)) {
    a.state = ST_SEEK;
    a.hasFood = true;
    if (walkTo(e, a, a.foodX + 0.5, a.foodZ + 0.5, a.sp.walk, 1.2)) {
      wait(e, a, 2);
      return;
    }
    if (a.arrived) {
      begin(e, a, a.sp.eatTime);
      return;
    }
    passOver(e, a);
  }
  if (a.state === ST_SEEK && underWay(a)) {
    wait(e, a, 3);
    return;
  }
  // Nothing in reach: on to a meadow near by, or anywhere about. A few failures and it thinks again what to eat.
  a.hasFood = false;
  if (++a.tries > PATIENCE / 4) {
    a.fare = FARE_NONE;
    wait(e, a, 1);
    return;
  }
  const h = e.habitat;
  const spot = e.spot;
  if (!h.pickNear(H_MEADOW, a.x, a.z, 8, GRAZE_REACH, e.rng, spot, 6) || h.inAvoid(spot.x, spot.z) || keptOff(e, a, spot.x, spot.z)) {
    if (!roam(e, a, 25)) {
      wait(e, a, 2);
      return;
    }
  } else travelClear(e, a, spot.x, spot.z, a.sp.walk * 1.3, 2);
  a.state = ST_SEEK;
  wait(e, a, 3);
}

/** Berries: to the nearest ripe bush, strip it, and on to the next. */
function berries(e: Eco, a: Animal): void {
  if (a.state === ST_SEEK && a.hasFood) {
    if (underWay(a)) {
      wait(e, a, 3);
      return;
    }
    if (nearFood(a, 2.2)) {
      begin(e, a, BERRY_TIME);
      return;
    }
    passOver(e, a);
  }
  if (!ripeBush(e, a, e.spot)) {
    a.fare = FARE_NONE;
    a.hasFood = false;
    wait(e, a, 1);
    return;
  }
  a.foodX = e.spot.x;
  a.foodY = e.spot.y;
  a.foodZ = e.spot.z;
  a.hasFood = true;
  a.state = ST_SEEK;
  travelClear(e, a, a.foodX + 0.5, a.foodZ + 0.5, a.sp.walk * 1.4, 1.8);
  wait(e, a, 2);
}

/** Mast: into the wood, and rooting through the leaf litter a mouthful at a time, shuffling on every few. */
function mast(e: Eco, a: Animal): void {
  if ((a.state === ST_SEEK || a.state === ST_WANDER) && underWay(a)) {
    wait(e, a, 3);
    return;
  }
  const h = e.habitat;
  if (a.tries >= PATIENCE / 2 || e.mast < a.sp.mast) {
    a.fare = FARE_NONE;
    wait(e, a, 1);
    return;
  }
  if (h.classAt(a.x, a.z) === H_WOOD && a.state !== ST_SEEK) {
    if (e.rng.chance(0.25)) {
      scatter(e, a.x, a.z, 6);
      if (h.classAt(e.spot.x, e.spot.z) === H_WOOD && !h.inAvoid(e.spot.x, e.spot.z) && walkTo(e, a, e.spot.x, e.spot.z, a.sp.walk, 1)) {
        a.state = ST_WANDER;
        wait(e, a, 3);
        return;
      }
    }
    a.hasFood = false;
    begin(e, a, MAST_TIME);
    return;
  }
  if (h.classAt(a.x, a.z) === H_WOOD && a.state === ST_SEEK) {
    a.state = ST_IDLE;
    begin(e, a, MAST_TIME);
    return;
  }
  // Out of the wood: into the nearest of it.
  const spot = e.spot;
  if (!h.pickNear(H_WOOD, a.x, a.z, 0, MAST_REACH, e.rng, spot, 10) || h.inAvoid(spot.x, spot.z) || keptOff(e, a, spot.x, spot.z)) {
    a.tries += 4;
    wait(e, a, 1);
    return;
  }
  a.state = ST_SEEK;
  a.hasFood = false;
  travelClear(e, a, spot.x, spot.z, a.sp.walk * 1.3, 2);
  wait(e, a, 3);
}

/** Fishing: to a bank of fresh water, and there swipe at the fish that come within reach, eating each it lands. */
function fishing(e: Eco, a: Animal): void {
  if (a.state === ST_HUNT) {
    const body = e.habitat.bodyNear(a.x, a.z, 4);
    if (!body || body.sea || a.tries >= PATIENCE) {
      a.fare = FARE_NONE;
      a.state = ST_IDLE;
      a.anim = 'idle';
      wait(e, a, 1);
      return;
    }
    faceWater(e, a);
    a.tries++;
    const plenty = body.capacity > 0 ? body.stock / body.capacity : 0;
    if (body.stock >= FISH_STOCK && e.rng.chance(TAKES * plenty)) {
      body.stock -= FISH_STOCK;
      e.kills[BEAR] = (e.kills[BEAR] as number) + 1;
      a.tries = 0;
      begin(e, a, FISH_TIME);
      return;
    }
    a.anim = 'work';
    wait(e, a, SWIPE);
    return;
  }
  if (a.state === ST_SEEK && a.hasFood) {
    if (underWay(a)) {
      wait(e, a, 3);
      return;
    }
    if (nearFood(a, 1.8)) {
      halt(a);
      a.state = ST_HUNT;
      a.anim = 'idle';
      a.tries = 0;
      faceWater(e, a);
      wait(e, a, 2);
      return;
    }
    passOver(e, a);
  }
  const body = waterFor(e, a);
  const spot = e.spot;
  if (!body || !bankSpot(e, body, a.x, a.z, 40, spot) || keptOff(e, a, spot.x, spot.z) || passedOver(e, Math.floor(spot.x), spot.y, Math.floor(spot.z))) {
    a.fare = FARE_NONE;
    a.hasFood = false;
    wait(e, a, 1);
    return;
  }
  a.foodX = Math.floor(spot.x);
  a.foodY = spot.y;
  a.foodZ = Math.floor(spot.z);
  a.hasFood = true;
  a.state = ST_SEEK;
  travelClear(e, a, spot.x, spot.z, a.sp.walk * 1.4, 1.2);
  wait(e, a, 2);
}
