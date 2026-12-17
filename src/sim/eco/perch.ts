// A bird of prey getting about: its place on the nest, the boughs it watches
// from at the edge of open ground, coming down on them, and wheeling over the
// ground its pair hunts. The mind that decides where it goes is raptors.ts.

import { B, IS_LEAVES, SOLID } from '../../world/blocks';
import { perchAt, takeOff } from './birds';
import { wait } from './brain';
import { H_MEADOW, H_WOOD } from './country';
import { crownAt, nestTop } from './eyrie';
import type { Spot } from './habitat';
import { steerTo } from './movers';
import { OWL } from './species';
import type { Eco } from './state';
import { airFloor } from './terrain';
import { keptOff } from './travel';
import { type Animal, MODE_FLY, ST_FEED, ST_HUNT, ST_IDLE, ST_PERCH, ST_ROOST } from './types';

/** Seconds between turns of a bird wheeling over its ground. */
export const WHEELING = 0.4;
/** Seconds a bird may take to come down on a perch before it chooses another. */
const LAND_FOR = 30;

export const isOwl = (a: Animal): boolean => a.sp.index === OWL;

/** Its own place on the nest: the hen to one side of the crown, the cock to the other, the young between. */
export function nestSpot(e: Eco, a: Animal, out: Spot): void {
  nestTop(e, a.group, out);
  if (a.mother) {
    out.x += ((a.id % 3) - 1) * 0.22;
    out.z += ((a.id >> 2) % 2) * 0.3 - 0.15;
  } else if (a.female) {
    out.x -= 0.25;
    out.z -= 0.2;
  } else {
    out.x += 0.3;
    out.z += 0.25;
  }
}

/** Is it on a bough, rather than on the ground or in the air? */
export function onBough(e: Eco, a: Animal): boolean {
  return a.mode !== MODE_FLY && !!IS_LEAVES[e.world.get(a.cx, Math.floor(a.y + 0.01) - 1, a.cz)];
}

/**
 * The cell a vole would run in at this column, or -1: grass or the floor of a
 * glade under the open sky, in meadow or wood. Under a tree the column's top
 * is leaves, and nothing there can be seen from above.
 */
export function openGround(e: Eco, x: number, z: number): number {
  const h = e.habitat;
  if (!h.inWorld(x, z, 4) || h.inAvoid(x, z)) return -1;
  const c = h.classAt(x, z);
  if (c !== H_MEADOW && c !== H_WOOD) return -1;
  const w = e.world;
  const top = w.height(x, z);
  // The top of the column is the ground, or a plant standing on it.
  const y = SOLID[w.get(x, top - 1, z)] ? top : top - 1;
  const ground = w.get(x, y - 1, z);
  return ground === B.grass || ground === B.forest_floor ? y : -1;
}

/** Is there open ground it can watch from here, within `r` on some side? */
export function groundInSight(e: Eco, a: Animal, r: number): boolean {
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    for (const d of [r * 0.4, r * 0.8]) if (openGround(e, Math.floor(a.x + Math.sin(ang) * d), Math.floor(a.z + Math.cos(ang) * d)) >= 0) return true;
  }
  return false;
}

/** Take to the air from a perch or the ground, still about its business. */
export function launch(e: Eco, a: Animal, why: number): void {
  const state = a.state;
  takeOff(e, a);
  a.state = state === ST_FEED || state === ST_ROOST || state === ST_PERCH || state === ST_IDLE ? ST_HUNT : state;
  a.why = why;
}

/** A tree crown at the edge of open ground within `r` of (x, z), not near a person who frightened it: left in `a.px/py/pz`. */
export function lookout(e: Eco, a: Animal, x: number, z: number, r: number): boolean {
  const h = e.habitat;
  const spot = e.spot;
  for (let t = 0; t < 24; t++) {
    const px = Math.floor(x + e.rng.range(-r, r));
    const pz = Math.floor(z + e.rng.range(-r, r));
    if (!crownAt(e, px, pz, spot) || h.inAvoid(px, pz) || keptOff(e, a, px, pz)) continue;
    // At the edge of a wood: open ground a few blocks off on some side.
    const side = (t & 3) * (Math.PI / 2);
    if (h.classAt(px + Math.sin(side) * 7, pz + Math.cos(side) * 7) !== H_MEADOW) continue;
    a.px = spot.x;
    a.py = spot.y;
    a.pz = spot.z;
    return true;
  }
  return false;
}

/** Set off for the perch in `a.px/py/pz`, flying if it is not. */
export function goPerch(e: Eco, a: Animal, why: number): void {
  if (a.mode !== MODE_FLY) launch(e, a, why);
  a.why = why;
  a.landing = true;
  a.landTries = 0;
  approach(e, a);
}

/** Sat on a perch, it faces out over open ground: toward its hunting ground, or the nearest way to it that is open. */
function faceOut(e: Eco, a: Animal): void {
  const g = a.group;
  const w = e.world;
  const want = Math.atan2(g.ax - a.x, g.az - a.z);
  let best = want;
  let bestScore = -Infinity;
  for (let k = 0; k < 8; k++) {
    const off = Math.ceil(k / 2);
    const ang = want + (k % 2 === 1 ? 1 : -1) * off * (Math.PI / 4);
    let open = 0;
    for (let d = 1; d <= 3; d++) if (w.height(Math.floor(a.x + Math.sin(ang) * d), Math.floor(a.z + Math.cos(ang) * d)) <= a.cy) open++;
    const score = open * 2 - off * 0.5;
    if (score > bestScore) {
      bestScore = score;
      best = ang;
    }
  }
  a.yawT = best;
}

/** Fly to the perch it has chosen and come down on it. */
export function approach(e: Eco, a: Animal): void {
  const dx = a.px - a.x;
  const dz = a.pz - a.z;
  const flat = Math.sqrt(dx * dx + dz * dz);
  a.landTries++;
  if (flat < 0.8 && a.y - a.py < 1.5 && a.y - a.py > -0.5) {
    perchAt(e, a, a.px, a.py, a.pz);
    a.anim = 'idle';
    faceOut(e, a);
    wait(e, a, 0.3);
    return;
  }
  if (a.landTries > LAND_FOR * 5) {
    // It could not get down there: it goes on in the air and chooses again.
    a.landing = false;
    a.state = ST_HUNT;
    a.until = e.now + 10;
    wait(e, a, 1);
    return;
  }
  const sp = a.sp;
  if (flat > 6) steerTo(a, a.px, a.py + 3 + Math.min(flat * 0.15, 8), a.pz, sp.fly);
  else steerTo(a, a.px, a.py + 0.2, a.pz, Math.max(1.5, (sp.fly * flat) / 6));
  a.anim = 'fly';
  wait(e, a, 0.2);
}

/** Wheel over the pair's hunting ground: a hawk high and wide, an owl low over the grass. Call it every `WHEELING`. */
export function circle(e: Eco, a: Animal): void {
  const sp = a.sp;
  const g = a.group;
  const owl = isOwl(a);
  const r = owl ? 9 : 14 + (a.id % 3) * 4;
  const spin = a.id % 2 === 0 ? 1 : -1;
  // Along the tangent of the circle round the ground, corrected toward the circle.
  const gx = a.x - g.ax;
  const gz = a.z - g.az;
  const gd = Math.max(0.5, Math.sqrt(gx * gx + gz * gz));
  const pull = Math.max(-1, Math.min(1, (gd - r) / r));
  let fx = (gz / gd) * spin - (gx / gd) * pull * 1.3;
  let fz = (-gx / gd) * spin - (gz / gd) * pull * 1.3;
  const f = Math.sqrt(fx * fx + fz * fz) || 1;
  fx /= f;
  fz /= f;
  const w = e.world;
  const tx = Math.min(w.sx - 6, Math.max(6, a.x + fx * sp.fly * 2));
  const tz = Math.min(w.sz - 6, Math.max(6, a.z + fz * sp.fly * 2));
  const ty = airFloor(w, Math.floor(tx), Math.floor(tz)) + sp.altitude + (a.id % 3) * 2;
  steerTo(a, tx, ty, tz, sp.fly);
  a.anim = owl || a.vy > 0.6 ? 'fly' : 'glide';
}
