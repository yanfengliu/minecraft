// Where a seal can be: in the water, at its surface or under it, and on its
// colony's sand. A place to lie on the beach has room beside the others and
// water near enough to slide into; the water a seal on the sand goes into is
// the nearest it can slide straight to; a dive goes to a point between the
// bottom and the surface, in the stretch of sea the colony fishes.

import { WATER_SOURCE } from '../../world/blocks';
import { standHeight } from '../../world/walk';
import { lyingCell } from './colony';
import type { Spot, WaterBody } from './habitat';
import { WALK_OPT, placeWalker } from './motion';
import { BANK, FLOAT, slideClear, swimTo } from './movers';
import type { Eco } from './state';
import { waterTop } from './terrain';
import { type Animal, ST_SLEEP } from './types';

/** How far apart seals lie on the sand, at the least. */
const LIE_APART = 1.3;
/** How far from the middle of its colony's beach a seal looks for a place to lie. */
export const BEACH = 10;
/** How far up from the water's edge a seal lies at most, and how far it looks for water to slide into. */
export const TO_WATER = 5;

/**
 * The top water cell over a seal in the water: up from the cell it is in,
 * whatever stands high over the water there. `waterTop` counts a column that
 * anything overhangs as roofed over, and a seal that had paddled in under the
 * crown of a tree on the shore never found the surface again. -1 when it is not
 * in the water.
 */
export function surfaceOver(e: Eco, a: Animal): number {
  const w = e.world;
  let y = Math.floor(a.y);
  if (!WATER_SOURCE[w.get(a.cx, y, a.cz)]) {
    // Coming up from a dive it can end a little above the line it floats at.
    if (a.y - y >= 0.3 || !WATER_SOURCE[w.get(a.cx, y - 1, a.cz)]) return -1;
    y--;
  }
  while (y + 1 < w.sy && WATER_SOURCE[w.get(a.cx, y + 1, a.cz)]) y++;
  return y;
}

/** True when the seal is in the water, at the surface or under it. */
export function afloat(e: Eco, a: Animal): boolean {
  return surfaceOver(e, a) >= 0;
}

/** True when a seal in the water is at its surface. */
export function atSurface(e: Eco, a: Animal): boolean {
  const top = surfaceOver(e, a);
  return top >= 0 && a.y >= top + FLOAT - 0.15;
}

/** The nearest column within `r` of (x, z) whose water is open to the sky with its top cell at `top`, a point in it in `out`. */
export function openWaterNear(e: Eco, x: number, z: number, top: number, r: number, out: Spot): boolean {
  for (let ring = 1; ring <= r; ring++) {
    for (let k = 0; k < ring * 8; k++) {
      ringCell(ring, k);
      if (waterTop(e.world, x + rx, z + rz) !== top) continue;
      out.x = x + rx + 0.5;
      out.y = top;
      out.z = z + rz + 0.5;
      return true;
    }
  }
  return false;
}

// The columns of a square ring round a cell, one at a time, without allocating.
let rx = 0;
let rz = 0;
function ringCell(ring: number, k: number): void {
  const side = 2 * ring;
  const o = k % side;
  switch (Math.floor(k / side)) {
    case 0:
      rx = -ring + o;
      rz = -ring;
      break;
    case 1:
      rx = ring;
      rz = -ring + o;
      break;
    case 2:
      rx = ring - o;
      rz = ring;
      break;
    default:
      rx = -ring;
      rz = ring - o;
  }
}

/**
 * The nearest water a seal on the sand can slide straight into, within `r`:
 * a point a little way in, so that it ends afloat and not at the very edge.
 * Each seal starts round the ring at a place of its own, so that a colony
 * does not all go in at one point.
 */
export function waterNear(e: Eco, a: Animal, r: number, out: Spot): boolean {
  const w = e.world;
  for (let ring = 1; ring <= r; ring++) {
    const n = ring * 8;
    const start = (a.id * 7) % n;
    for (let k = 0; k < n; k++) {
      ringCell(ring, (start + k) % n);
      const x = a.cx + rx;
      const z = a.cz + rz;
      const top = waterTop(w, x, z);
      if (top < 0 || a.cy - top < 0 || a.cy - top > BANK) continue;
      const tx = x + 0.5;
      const tz = z + 0.5;
      if (!slideClear(e, a.x, a.y, a.z, tx, tz)) continue;
      out.x = tx;
      out.y = top;
      out.z = tz;
      const d = Math.hypot(tx - a.x, tz - a.z);
      const fx = tx + (tx - a.x) / d;
      const fz = tz + (tz - a.z) / d;
      if (waterTop(w, Math.floor(fx), Math.floor(fz)) === top && slideClear(e, a.x, a.y, a.z, fx, fz)) {
        out.x = fx;
        out.z = fz;
      }
      return true;
    }
  }
  return false;
}

/** True when there is water within `r` of (x, z) that a seal lying there with its feet in cell `cy` could go into. */
function waterWithin(e: Eco, x: number, cy: number, z: number, r: number): boolean {
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const top = waterTop(e.world, x + dx, z + dz);
      if (top >= 0 && cy - top >= 0 && cy - top <= BANK) return true;
    }
  }
  return false;
}

/** True when another of the colony lies within reach of (x, z), or is on its way to lie there. A pup lies against its mother. */
function taken(a: Animal, x: number, z: number): boolean {
  for (const m of a.group.members) {
    if (m === a || m.mother === a || a.mother === m) continue;
    const tx = m.landing ? m.px : m.x;
    const tz = m.landing ? m.pz : m.z;
    if ((tx - x) * (tx - x) + (tz - z) * (tz - z) < LIE_APART * LIE_APART) return true;
  }
  return false;
}

/** A place to lie on the colony's beach within `r` of (cx, cz): low by the water, near its edge, and with room. */
export function haulSpot(e: Eco, a: Animal, cx: number, cz: number, r: number, out: Spot): boolean {
  for (let t = 0; t < 24; t++) {
    const x = Math.floor(cx + e.rng.range(-r, r));
    const z = Math.floor(cz + e.rng.range(-r, r));
    if (!e.habitat.inWorld(x, z, 3)) continue;
    const cy = lyingCell(e, x, z);
    if (cy < 0 || taken(a, x + 0.5, z + 0.5) || !waterWithin(e, x, cy, z, TO_WATER)) continue;
    out.x = x + 0.5;
    out.y = cy;
    out.z = z + 0.5;
    return true;
  }
  return false;
}

/** Set a seal down on its colony's sand near (x, z), lying there. False when there is no room near enough. */
export function placeSeal(e: Eco, a: Animal, x: number, z: number): boolean {
  const spot = e.spot;
  if (!haulSpot(e, a, x, z, BEACH, spot)) return false;
  const w = e.world;
  const cx = Math.floor(spot.x);
  const cz = Math.floor(spot.z);
  placeWalker(e, a, spot.x, spot.y, spot.z, standHeight(w, cx, spot.y, cz, WALK_OPT));
  e.hash.insert(a);
  a.yaw = a.yawT = e.rng.range(-Math.PI, Math.PI);
  a.state = ST_SLEEP;
  a.anim = 'sleep';
  return true;
}

/** Depth of water below the top cell at a column: how many cells of it lie under that one. */
export function depthAt(e: Eco, x: number, z: number, top: number): number {
  let y = top;
  while (y > 1 && WATER_SOURCE[e.world.get(x, y - 1, z)]) y--;
  return top - y;
}

/**
 * Head for a point under water within `r` of where it is, between a little off
 * the bottom and a little under the surface, where the water is deep enough to
 * dive in, and in `body` if one is given. False when there is none.
 */
export function swimUnder(e: Eco, a: Animal, r: number, speed: number, body: WaterBody | null = null): boolean {
  const w = e.world;
  const here = surfaceOver(e, a);
  for (let t = 0; t < 8; t++) {
    const x = a.x + e.rng.range(-r, r);
    const z = a.z + e.rng.range(-r, r);
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const top = waterTop(w, ix, iz);
    if (top < 0 || top !== here || (body && e.habitat.bodyNear(x, z, 2) !== body)) continue;
    const deep = depthAt(e, ix, iz, top);
    if (deep < 2) continue;
    const y = e.rng.range(top - deep + 0.3, top - 0.8);
    // Halfway there it must be in the water too: a line along the bottom of a shelving beach runs into the sand.
    const mx = Math.floor((a.x + x) / 2);
    const my = Math.floor((a.y + y) / 2);
    const mz = Math.floor((a.z + z) / 2);
    if (!WATER_SOURCE[w.get(mx, my, mz)]) continue;
    swimTo(a, x, y, z, speed);
    return true;
  }
  return false;
}
