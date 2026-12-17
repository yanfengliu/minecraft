// A pair of hawks or owls and their country. The pair keeps a nest in the
// crown of a tree near open ground; the group logic here keeps that tree (a new
// one when it is felled), chooses the meadow they hunt over, brings a mate to a
// bird left alone, has the pair breed in spring, and sends the grown young off
// to hold countries of their own. What each bird does is raptors.ts.

import { B, IS_LEAVES } from '../../world/blocks';
import { H_MEADOW } from './country';
import type { Spot } from './habitat';
import { addGroup, changeGroup, closeGroup, conceive, isAdult, readyFemale, readyMale } from './population';
import { DAY_SECONDS } from '../clock';
import { RABBIT, SPECIES, type Species } from './species';
import type { Eco } from './state';
import { type Animal, type Group, MODE_FLY } from './types';

/** How far from its nest a pair hunts. */
export const HUNT_RANGE = 100;
/** How far a nest tree may be from open ground for the pair to live off it. */
const MEADOW_NEAR = 40;
/** How far a bird left alone looks for a mate. */
const MATE_REACH = 420;
/** Seconds a pair hunts over one meadow before it tries another: one to two hours of the day. */
const GROUND_FOR = [60, 120] as const;

/** Is there a tree crown at this column, with open air over it? Leaves the height of the air cell in `out.y`. */
export function crownAt(e: Eco, x: number, z: number, out: Spot): boolean {
  const w = e.world;
  if (x < 4 || z < 4 || x >= w.sx - 4 || z >= w.sz - 4) return false;
  const h = w.height(x, z);
  if (h < 2 || !IS_LEAVES[w.get(x, h - 1, z)] || w.get(x, h, z) !== B.air) return false;
  out.x = x + 0.5;
  out.y = h;
  out.z = z + 0.5;
  return true;
}

/** Is the crown of the pair's nest tree still there? */
export function nestStands(e: Eco, g: Group): boolean {
  const w = e.world;
  const x = Math.floor(g.hx);
  const z = Math.floor(g.hz);
  const h = w.height(x, z);
  return h >= 2 && !!IS_LEAVES[w.get(x, h - 1, z)];
}

/** Where the pair's nest is, to perch on: the top of the crown. */
export function nestTop(e: Eco, g: Group, out: Spot): void {
  out.x = g.hx;
  out.z = g.hz;
  out.y = e.world.height(Math.floor(g.hx), Math.floor(g.hz));
}

/**
 * A tree for a nest within `r` of (x, z): a crown open to the sky, with
 * meadow near enough to hunt, off the ground wild animals keep out of, and
 * the kind's spacing from every other nest of its kind but `own`.
 */
export function nestTree(e: Eco, x: number, z: number, r: number, k: number, own: Group | null, out: Spot): boolean {
  const h = e.habitat;
  const apart = (SPECIES[k] as Species).apart;
  const spot: Spot = { x: 0, y: 0, z: 0 };
  for (let t = 0; t < 40; t++) {
    const px = Math.floor(x + e.rng.range(-r, r));
    const pz = Math.floor(z + e.rng.range(-r, r));
    if (!crownAt(e, px, pz, out) || h.inAvoid(px, pz)) continue;
    if (!h.nearest(H_MEADOW, px, pz, MEADOW_NEAR, spot)) continue;
    let crowded = false;
    for (const g of e.groups) {
      if (g === own || g.gone || g.sp.index !== k) continue;
      if ((g.hx - out.x) * (g.hx - out.x) + (g.hz - out.z) * (g.hz - out.z) < apart * apart) crowded = true;
    }
    if (!crowded) return true;
  }
  return false;
}

/** A meadow for the pair to hunt over: by a warren half the time, if there is one in reach, or anywhere open. */
function huntingGround(e: Eco, g: Group): void {
  const rng = e.rng;
  if (rng.chance(0.5)) {
    let best: Group | null = null;
    let bestW = 0;
    for (const w of e.groups) {
      if (w.gone || w.sp.index !== RABBIT || w.members.length === 0) continue;
      const d = Math.hypot(w.hx - g.hx, w.hz - g.hz);
      if (d > HUNT_RANGE) continue;
      const weight = (w.members.length * rng.float()) / (20 + d);
      if (weight > bestW) {
        bestW = weight;
        best = w;
      }
    }
    if (best) {
      g.ax = best.hx + rng.range(-10, 10);
      g.az = best.hz + rng.range(-10, 10);
      return;
    }
  }
  if (e.habitat.pickNear(H_MEADOW, g.hx, g.hz, 12, HUNT_RANGE, rng, e.spot)) {
    g.ax = e.spot.x;
    g.az = e.spot.z;
  } else {
    g.ax = g.hx;
    g.az = g.hz;
  }
}

/** The two that hold the nest: its first grown hen and its first grown cock. */
function pair(e: Eco, g: Group): [Animal | null, Animal | null] {
  let hen: Animal | null = null;
  let cock: Animal | null = null;
  for (const m of g.members) {
    if (m.mother || !isAdult(m, e.now)) continue;
    if (m.female) hen ??= m;
    else cock ??= m;
  }
  return [hen, cock];
}

/**
 * A bird on its own takes a mate: the nearest grown bird of the other sex that
 * is not one of a pair, whether on its own at a nest of its own or a grown
 * young bird still at its parents' nest.
 */
function findMate(e: Eco, g: Group, wantFemale: boolean): void {
  let best: Animal | null = null;
  let bestD = MATE_REACH * MATE_REACH;
  for (const o of e.groups) {
    if (o === g || o.gone || o.sp !== g.sp) continue;
    const [hen, cock] = pair(e, o);
    for (const m of o.members) {
      if (m.female !== wantFemale || m.mother || m.young > 0 || m.dueAt !== 0 || !isAdult(m, e.now)) continue;
      if (hen && cock && (m === hen || m === cock)) continue;
      const d = (o.hx - g.hx) * (o.hx - g.hx) + (o.hz - g.hz) * (o.hz - g.hz);
      if (d < bestD) {
        bestD = d;
        best = m;
      }
    }
  }
  if (best) changeGroup(best, g);
}

/** The group logic of a pair of hawks or owls. */
export function updateEyrie(e: Eco, g: Group): void {
  const sp = g.sp;
  const k = sp.index;
  g.nextUpdate = e.tick + 60 + (g.id % 16);
  if (g.members.length === 0) {
    closeGroup(e, g);
    return;
  }
  if (g.coverDay !== e.day) {
    // Once a day: is the nest tree still standing?
    g.coverDay = e.day;
    if (!nestStands(e, g) && (nestTree(e, g.hx, g.hz, 30, k, g, e.spot) || nestTree(e, g.hx, g.hz, 90, k, g, e.spot))) {
      g.hx = g.bx = e.spot.x;
      g.hz = g.bz = e.spot.z;
      e.moved[k] = (e.moved[k] as number) + 1;
    }
  }
  if (e.now >= g.until) {
    huntingGround(e, g);
    g.until = e.now + e.rng.range(GROUND_FOR[0], GROUND_FOR[1]);
  }
  const [hen, cock] = pair(e, g);
  if (hen && !cock) findMate(e, g, false);
  else if (cock && !hen) findMate(e, g, true);
  // The pair breed at the nest: both of them down, at the roost or on a bough by it.
  if (hen && cock && hen.mode !== MODE_FLY && cock.mode !== MODE_FLY) {
    const f = readyFemale(e, g);
    if (f === hen && readyMale(e, cock)) conceive(e, hen, cock);
  }
  // A young bird that has fended for itself through its first summer, and any other bird that is not one of the
  // pair, leaves to hold a country of its own where there is room for one.
  for (let i = 0; i < g.members.length; i++) {
    const m = g.members[i] as Animal;
    if (m === hen || m === cock || m.mother || m.young > 0 || e.now - m.born < (sp.mature / 2) * DAY_SECONDS) continue;
    if ((e.groupCount[k] as number) >= (e.maxGroups[k] as number)) break;
    if (!nestTree(e, g.hx, g.hz, 160, k, null, e.spot)) break;
    const ng = addGroup(e, sp);
    ng.hx = ng.ax = ng.bx = ng.mx = e.spot.x;
    ng.hz = ng.az = ng.bz = ng.mz = e.spot.z;
    changeGroup(m, ng);
    break;
  }
}
