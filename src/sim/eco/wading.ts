// The heron: a bird that stands at the edge of fresh water until a fish comes
// within reach. Where it flies and when is flock business (flock.ts); here are
// the banks it stands on, the roost it keeps by its water, and what one heron
// does while it is down. What it catches comes off the stock of the water it
// stands by, so a lake the village has fished out feeds no herons either.

import { IS_LEAVES, IS_LOG, SOLID, WATER_LEVEL } from '../../world/blocks';
import { wait } from './brain';
import { H_FRESH, H_SEA, H_WOOD } from './country';
import { STRIDE, type Spot, type WaterBody } from './habitat';
import type { Eco } from './state';
import {
  type Animal, FM_FORAGE, FM_ROOST, type Group, ST_EAT, ST_HUNT, ST_PERCH, ST_ROOST, WHY_FED, WHY_HABIT, WHY_HUNGRY, WHY_NIGHT,
} from './types';

/** The four samples beside a sample, as (di, dj) pairs. */
const SIDES = [1, 0, -1, 0, 0, 1, 0, -1];
/** A bank is ground no higher than this above the top cell of the water it stands by. */
const BANK_RISE = 2;
/** Seconds between the thoughts of a heron watching the water, and the chance at each that it strikes. */
const WATCH = 6;
const STRIKES = 0.22;
/** The chance that a strike takes a fish from water that is full of them; it falls with the stock. */
const TAKES = 0.3;
/**
 * Fish a catch takes off the water's stock: small fry. A pair needs four
 * catches a day between them, which is half a fish, where a lake that carries
 * forty grows more than one a day when it is nearly full and several when it
 * has been fished down.
 */
const FISH_PER_CATCH = 0.12;
/** Below this hunger a heron stands and watches without striking. */
const SATED = 0.1;
/** How far from a heron the water it is fishing may be. */
const REACH = 5;
/** Herons stand at least this far from one another. */
const APART = 5;
/** How far from its water a heron looks for trees to roost in. */
const ROOST_REACH = 90;

interface Banks {
  day: number;
  /** Bank columns, packed as z * sx + x. */
  spots: Int32Array;
}

/** The banks of each water, as found on the day they were last asked for. Keyed by the water, so by the world it is in. */
const BANKS = new WeakMap<WaterBody, Banks>();

/**
 * The columns of dry ground a heron can stand on at the edge of a water: next
 * to its water, about level with it, clear of trees and off the ground wild
 * animals keep out of. Found afresh each day, since banks get dug and built on.
 */
function banksOf(e: Eco, body: WaterBody): Int32Array {
  const known = BANKS.get(body);
  if (known && known.day === e.day) return known.spots;
  const h = e.habitat;
  const w = e.world;
  const out: number[] = [];
  for (const si of body.cells) {
    const i = si % h.hx;
    const j = (si - i) / h.hx;
    const wy = h.top[si] as number;
    for (let s = 0; s < 8; s += 2) {
      const di = SIDES[s] as number;
      const dj = SIDES[s + 1] as number;
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= h.hx || nj >= h.hz) continue;
      const c = h.cls[nj * h.hx + ni] as number;
      if (c === H_SEA || c === H_FRESH) continue;
      // The first column on the way to that sample that is not water is the bank.
      for (let step = 1; step <= STRIDE; step++) {
        const bx = i * STRIDE + di * step;
        const bz = j * STRIDE + dj * step;
        const top = w.height(bx, bz);
        if (WATER_LEVEL[w.get(bx, top, bz)]) continue;
        const ground = w.get(bx, top - 1, bz);
        if (top >= wy && top <= wy + BANK_RISE && SOLID[ground] && !IS_LEAVES[ground] && !IS_LOG[ground] && !h.inAvoid(bx + 0.5, bz + 0.5)) {
          out.push(bz * w.sx + bx);
        }
        break;
      }
    }
  }
  const spots = Int32Array.from(out);
  BANKS.set(body, { day: e.day, spots });
  return spots;
}

/**
 * A place on the bank of a water within `r` of a point, or anywhere on its
 * banks when it has none that near. Leaves the middle of the column in `out`,
 * with the height to stand at. False for a water with no bank a heron can use.
 */
export function bankSpot(e: Eco, body: WaterBody, x: number, z: number, r: number, out: Spot): boolean {
  const spots = banksOf(e, body);
  if (spots.length === 0) return false;
  const sx = e.world.sx;
  let pick = spots[e.rng.int(spots.length)] as number;
  for (let t = 0; t < 8; t++) {
    const bx = pick % sx;
    const bz = (pick - bx) / sx;
    if ((bx + 0.5 - x) * (bx + 0.5 - x) + (bz + 0.5 - z) * (bz + 0.5 - z) <= r * r) break;
    pick = spots[e.rng.int(spots.length)] as number;
  }
  const bx = pick % sx;
  const bz = (pick - bx) / sx;
  out.x = bx + 0.5;
  out.y = e.world.height(bx, bz);
  out.z = bz + 0.5;
  return true;
}

/** A place on the bank of its water for one heron, clear of the others of its group. Leaves it in the bird's perch fields. */
export function bankPerch(e: Eco, a: Animal, body: WaterBody, x: number, z: number, r: number): boolean {
  const spot = e.spot;
  for (let t = 0; t < 5; t++) {
    if (!bankSpot(e, body, x, z, r, spot)) return false;
    let crowded = false;
    for (const m of a.group.members) {
      if (m === a) continue;
      // Where each of the others stands, or is coming down.
      const ox = m.landing ? m.px : m.x;
      const oz = m.landing ? m.pz : m.z;
      if ((ox - spot.x) * (ox - spot.x) + (oz - spot.z) * (oz - spot.z) < APART * APART) crowded = true;
    }
    if (crowded && t < 4) continue;
    a.px = spot.x;
    a.py = spot.y;
    a.pz = spot.z;
    return true;
  }
  return false;
}

/** Where the herons of a water roost: the trees nearest some part of its bank, or the bank itself in country with none. */
export function roostBy(e: Eco, body: WaterBody, out: Spot): void {
  const spot = e.spot;
  if (!bankSpot(e, body, body.cx, body.cz, 0, spot)) return;
  const bx = spot.x;
  const by = spot.y;
  const bz = spot.z;
  if (e.habitat.nearest(H_WOOD, bx, bz, ROOST_REACH, spot) && !e.habitat.inAvoid(spot.x, spot.z)) {
    out.x = spot.x;
    out.y = spot.y;
    out.z = spot.z;
    return;
  }
  out.x = bx;
  out.y = by;
  out.z = bz;
}

/**
 * True when some of this water lies within reach of a point. It is its own
 * water a heron fishes, not whichever is nearest: on a spit between a lake
 * and the sea, or where a river meets it, the sea is as near, and a bird that
 * took the nearest for its water stood out its whole spell there idle.
 */
function beside(e: Eco, body: WaterBody, x: number, z: number): boolean {
  const h = e.habitat;
  const i0 = Math.max(0, Math.floor((x - REACH) / STRIDE));
  const i1 = Math.min(h.hx - 1, Math.floor((x + REACH) / STRIDE));
  const j0 = Math.max(0, Math.floor((z - REACH) / STRIDE));
  const j1 = Math.min(h.hz - 1, Math.floor((z + REACH) / STRIDE));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (h.bodyOf[j * h.hx + i] !== body.id) continue;
      const dx = i * STRIDE + 0.5 - x;
      const dz = j * STRIDE + 0.5 - z;
      if (dx * dx + dz * dz <= REACH * REACH) return true;
    }
  }
  return false;
}

/** Turn an animal standing at the water's edge to face the water beside it, if there is any. */
export function faceWater(e: Eco, a: Animal): void {
  const w = e.world;
  for (let r = 1; r <= 2; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        if (!WATER_LEVEL[w.get(a.cx + dx, a.cy - 1, a.cz + dz)] && !WATER_LEVEL[w.get(a.cx + dx, a.cy, a.cz + dz)]) continue;
        a.yawT = Math.atan2(dx, dz);
        return;
      }
    }
  }
}

/** One heron that is down: asleep at the roost, standing about, or at the water's edge watching for a fish. */
export function thinkHeron(e: Eco, a: Animal, g: Group): void {
  const now = e.now;
  if (g.mode === FM_ROOST) {
    a.state = ST_ROOST;
    a.anim = 'sleep';
    a.why = WHY_NIGHT;
    wait(e, a, 12);
    return;
  }
  const body = g.mode === FM_FORAGE && g.body && beside(e, g.body, a.x, a.z) ? g.body : null;
  if (!body) {
    a.state = ST_PERCH;
    a.anim = 'idle';
    a.why = WHY_FED;
    wait(e, a, 8);
    return;
  }
  if (a.state === ST_EAT && now < a.until) {
    wait(e, a, a.until - now);
    return;
  }
  faceWater(e, a);
  a.why = a.hunger > 0.5 ? WHY_HUNGRY : WHY_HABIT;
  if (a.hunger > SATED && e.rng.chance(STRIKES)) {
    // The neck goes out. Whether it comes back with anything depends on how many fish the water holds.
    a.state = ST_EAT;
    a.anim = 'eat';
    a.until = now + a.sp.eatTime;
    const plenty = body.capacity > 0 ? body.stock / body.capacity : 0;
    if (body.stock >= FISH_PER_CATCH && e.rng.chance(TAKES * plenty)) {
      body.stock -= FISH_PER_CATCH;
      a.hunger = Math.max(0, a.hunger - a.sp.bite);
      e.kills[a.sp.index] = (e.kills[a.sp.index] as number) + 1;
    }
    wait(e, a, a.sp.eatTime);
    return;
  }
  a.state = ST_HUNT;
  a.anim = 'idle';
  wait(e, a, WATCH);
}
