// Where foxes live. A den is dug within easy reach of a warren, a den the
// rabbits have gone from is given up for one near a warren that few other
// foxes live off, and a grown cub leaves to dig its own: that is what spreads
// the foxes over the country.

import { wait } from './brain';
import { H_MEADOW, H_WOOD, type Spot } from './habitat';
import { walkTo } from './motion';
import { addGroup, closeGroup, conceive, isAdult, readyFemale, readyMale } from './population';
import { FOX, RABBIT, bit } from './species';
import type { Eco } from './state';
import type { Animal, Group } from './types';

/**
 * A fox leaves alone a warren with fewer rabbits than this: the last few keep
 * to the mouth of the burrow and are not worth a night's stalking. This is the
 * rabbits' refuge when they are scarce, and what lets them come back.
 */
export const WORTH_STALKING = 3;
/** A den with no warren worth stalking this near is given up. */
const DEN_REACH = 110;
/** How far from the warren it lives off a den is dug: not on top of it, and a short walk away. */
const DEN_NEAR = 24;
const DEN_FAR = 60;
/** Dens are dug at least this far apart. */
const DENS_APART = 40;
/** How far a fox will move to find rabbits. */
export const MOVE_FAR = 360;
/** Scratch for a den site under consideration. */
const SITE: Spot = { x: 0, y: 0, z: 0 };

function warrenInReach(e: Eco, x: number, z: number, reach: number): boolean {
  for (const g of e.groups) {
    if (g.gone || g.sp.index !== RABBIT || g.members.length < WORTH_STALKING) continue;
    if (Math.hypot(g.hx - x, g.hz - z) <= reach && !e.habitat.crossesWater(x, z, g.hx, g.hz)) return true;
  }
  return false;
}

/**
 * The warren a fox looking for a home from (x, z) would settle by: the one
 * with the most rabbits to each fox already living off it, nearer ones first.
 * `own` is the den of the fox that is looking, which does not count against it.
 */
function warrenFor(e: Eco, x: number, z: number, own: Group | null): Group | null {
  let best: Group | null = null;
  let bestW = 0;
  for (const g of e.groups) {
    if (g.gone || g.sp.index !== RABBIT || g.members.length < WORTH_STALKING) continue;
    const d = Math.hypot(g.hx - x, g.hz - z);
    if (d > MOVE_FAR || e.habitat.crossesWater(x, z, g.hx, g.hz)) continue;
    let foxes = 1;
    for (const o of e.groups) {
      if (o.gone || o === own || o.sp.index !== FOX) continue;
      if (Math.hypot(o.hx - g.hx, o.hz - g.hz) < DEN_REACH) foxes += o.members.length;
    }
    const w = g.members.length / foxes / (60 + d);
    if (w > bestW) {
      bestW = w;
      best = g;
    }
  }
  return best;
}

/**
 * A place to dig a den for a fox that is at (x, z): in wood or meadow a short
 * walk from a warren with rabbits in it, off the ground foxes keep out of,
 * clear of other dens and with no water between it and its rabbits. Returns
 * false when the country has no such place in reach.
 */
export function denSite(e: Eco, x: number, z: number, own: Group | null, out: Spot): boolean {
  const warren = warrenFor(e, x, z, own);
  if (!warren) return false;
  const h = e.habitat;
  const map = e.trails.map;
  // `out` is only written when a place is found: the caller may have its fallback in it.
  const s = SITE;
  for (let t = 0; t < 16; t++) {
    if (!h.pickNear(t & 1 ? H_MEADOW : H_WOOD, warren.hx, warren.hz, DEN_NEAR, DEN_FAR, e.rng, s, 4)) continue;
    if (h.inAvoid(s.x, s.z) || !h.inWorld(s.x, s.z, 6) || h.crossesWater(warren.hx, warren.hz, s.x, s.z)) continue;
    // On open ground a walker can leave: a den in a hollow under a pine is a home nothing could walk out of.
    const y = map.levelAt(Math.floor(s.x), Math.floor(s.z));
    if (y === 0 || !map.roomy(Math.floor(s.x), Math.floor(s.z))) continue;
    let crowded = false;
    for (const o of e.groups) {
      if (!o.gone && o !== own && o.sp.index === FOX && Math.hypot(o.hx - s.x, o.hz - s.z) < DENS_APART) crowded = true;
    }
    if (crowded) continue;
    out.x = s.x;
    out.y = y;
    out.z = s.z;
    return true;
  }
  return false;
}

/** The den's group logic: a vixen finds a mate, a den the rabbits have left is given up, and grown cubs leave to dig dens of their own. */
export function updateDen(e: Eco, g: Group): void {
  const sp = g.sp;
  const k = sp.index;
  g.nextUpdate = e.tick + 60 + (g.id % 16);
  if (g.members.length === 0) {
    closeGroup(e, g);
    return;
  }
  if (g.coverDay !== e.day) {
    // Once a day: is there still anything to live on here?
    g.coverDay = e.day;
    g.hasFeed = warrenInReach(e, g.hx, g.hz, DEN_REACH);
  }
  if (!g.hasFeed) {
    // There is not, and it moves to where there is: by a warren it can walk straight to from the den or, when
    // the nearest are farther off or over water, by the one its hunting has brought it to.
    const holder = g.members[0] as Animal;
    if (denSite(e, g.hx, g.hz, g, e.spot) || denSite(e, holder.x, holder.z, g, e.spot)) {
      g.hx = g.ax = g.bx = e.spot.x;
      g.hz = g.az = g.bz = e.spot.z;
      g.hasFeed = true;
      e.moved[k] = (e.moved[k] as number) + 1;
    }
  }
  const f = readyFemale(e, g);
  if (f) {
    const n = e.hash.collect(f.x, f.z, 180, bit(k), e.found);
    for (let i = 0; i < n; i++) {
      const m = e.found[i] as Animal;
      if (!readyMale(e, m)) continue;
      conceive(e, f, m);
      walkTo(e, m, f.x + 0.8, f.z, sp.walk * 1.6, 1.2);
      wait(e, f, 1);
      wait(e, m, 1);
      break;
    }
  }
  // The first member holds the den. A grown animal sharing it moves out when there is room in the country.
  for (let i = 1; i < g.members.length; i++) {
    const m = g.members[i] as Animal;
    if (m.mother || !isAdult(m, e.now) || (e.groupCount[k] as number) >= (e.maxGroups[k] as number)) continue;
    const h = e.habitat;
    const spot = e.spot;
    // By a warren of its own if the country has one to spare; failing that, somewhere a walk from where it was born.
    if (!denSite(e, g.hx, g.hz, null, spot)) {
      if (!h.pickNear(H_WOOD, g.hx, g.hz, 40, 140, e.rng, spot) && !h.pickNear(H_MEADOW, g.hx, g.hz, 40, 140, e.rng, spot)) continue;
      if (h.inAvoid(spot.x, spot.z) || h.crossesWater(g.hx, g.hz, spot.x, spot.z)) continue;
    }
    const ng = addGroup(e, sp);
    ng.hx = ng.ax = ng.bx = spot.x;
    ng.hz = ng.az = ng.bz = spot.z;
    g.members.splice(i, 1);
    m.group = ng;
    ng.members.push(m);
    break;
  }
}
