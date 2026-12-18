// The seals' colony: the beach it hauls out on, the sea it fishes, and its
// breeding. A colony keeps to the beach farthest from people and fishes the
// stretch of sea within reach of it that has the most fish in it, never the
// water off the village's pier, whose fish are the fishers'. When one of it
// sees someone coming, the whole colony goes into the water and watches from
// there until they have gone (seals.ts).

import { B } from '../../world/blocks';
import { standCellNear } from '../../world/walk';
import { H_SEA, STRIDE, type Spot, type WaterBody } from './habitat';
import { WALK_OPT } from './motion';
import { BANK } from './movers';
import { closeGroup, conceive, readyFemale, readyMale } from './population';
import { GT_COLONY } from './species';
import type { Eco } from './state';
import { waterTop } from './terrain';
import type { Animal, Group } from './types';
import { FISHING_REACH } from './water';

/** How far from its beach a colony goes to fish, in blocks. */
const GROUND_REACH = 150;
/** A fishing ground fished down below this share of what it carries is left for another. */
const FISHED_OUT = 0.45;
/** Seconds between the colony's looks at where it fishes. */
const GROUND_EVERY = 600;
/** Seconds the colony stays in the water after the last sight of whoever put it there. */
export const WATCH = 90;
/** How far round a beach a colony counts its room to lie, in samples of the map each way; and the least room it needs, in columns. */
const ROOM_SPAN = 4;
const ROOM_LEAST = 12;

/** True when people fish this water: what they catch comes off it, and the seals leave it to them. */
export function peoplesWater(e: Eco, b: WaterBody): boolean {
  for (const p of e.fishing) if (e.habitat.bodyNear(p.x, p.z, FISHING_REACH) === b) return true;
  return false;
}

/** Distance from a point to the nearest water of a body, in blocks. */
function reachOf(b: WaterBody, hx: number, x: number, z: number): number {
  let best = Infinity;
  for (let k = 0; k < b.cells.length; k++) {
    const si = b.cells[k] as number;
    const i = si % hx;
    const dx = i * STRIDE + 0.5 - x;
    const dz = ((si - i) / hx) * STRIDE + 0.5 - z;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

/**
 * The stretch of sea a colony fishes: of those within reach of its beach and
 * not the people's, the one with most fish for what it carries, a nearer one
 * when there is little to choose between them. Null when there is none.
 */
export function chooseGround(e: Eco, g: Group): WaterBody | null {
  const h = e.habitat;
  let best: WaterBody | null = null;
  let bestScore = -Infinity;
  for (const b of h.bodies) {
    if (!b.sea || b.capacity <= 0) continue;
    const d = reachOf(b, h.hx, g.hx, g.hz);
    if (d > GROUND_REACH || peoplesWater(e, b)) continue;
    const score = b.stock / b.capacity - (0.4 * d) / GROUND_REACH;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

/** Ground a seal hauls out on: sand, gravel or bare rock. */
function hauledOn(ground: number): boolean {
  return ground === B.sand || ground === B.gravel || ground === B.stone || ground === B.granite;
}

/**
 * The feet cell of a place for a seal to lie at column (x, z), or -1: dry sand,
 * gravel or bare rock low enough over the sea for a seal to get up onto out of
 * the water and back into it from, at most a bank above the top of the sea.
 * Most of the island's coast stands higher than that.
 */
export function lyingCell(e: Eco, x: number, z: number): number {
  const w = e.world;
  if (waterTop(w, x, z) >= 0) return -1;
  const h = w.height(x, z);
  if (!hauledOn(w.get(x, h - 1, z))) return -1;
  const cy = standCellNear(w, x, z, h, 1, WALK_OPT);
  const above = cy - (w.seaLevel - 1);
  return cy >= 0 && above >= 1 && above <= BANK ? cy : -1;
}

/** Room to lie in each sample of the map: how many of its columns are places a seal could lie, near the sea. */
function roomMap(e: Eco): Uint8Array {
  const h = e.habitat;
  const { hx, hz, cls } = h;
  const out = new Uint8Array(hx * hz);
  for (let j = 1; j < hz - 1; j++) {
    for (let i = 1; i < hx - 1; i++) {
      let sea = false;
      for (let k = 0; k < 9 && !sea; k++) sea = cls[(j - 1 + Math.floor(k / 3)) * hx + i - 1 + (k % 3)] === H_SEA;
      if (!sea) continue;
      let n = 0;
      for (let k = 0; k < STRIDE * STRIDE; k++) if (lyingCell(e, i * STRIDE + (k % STRIDE), j * STRIDE + Math.floor(k / STRIDE)) >= 0) n++;
      out[j * hx + i] = n;
    }
  }
  return out;
}

/**
 * A beach for a new colony: room to lie by the sea, low enough to get out of
 * the water onto, as far as may be from people (their village, fields and
 * pens, and where they fish) and from any colony there is. With nobody on the
 * island, the beach farthest from the middle of it. False when there is no
 * such beach.
 */
export function colonySite(e: Eco, apart: number, out: Spot): boolean {
  const h = e.habitat;
  const { hx, hz, cls } = h;
  const people = h.avoid.length + e.fishing.length > 0;
  const room = roomMap(e);
  let best = -Infinity;
  for (let j = ROOM_SPAN; j < hz - ROOM_SPAN; j++) {
    for (let i = ROOM_SPAN; i < hx - ROOM_SPAN; i++) {
      if (!room[j * hx + i]) continue;
      const x = i * STRIDE + 0.5;
      const z = j * STRIDE + 0.5;
      if (!h.inWorld(x, z, 10) || h.inAvoid(x, z)) continue;
      let sea = 0;
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) if (cls[(j + dj) * hx + i + di] === H_SEA) sea++;
      }
      if (sea < 3) continue;
      let sand = 0;
      for (let dj = -ROOM_SPAN; dj <= ROOM_SPAN; dj++) {
        for (let di = -ROOM_SPAN; di <= ROOM_SPAN; di++) sand += room[(j + dj) * hx + i + di] as number;
      }
      if (sand < ROOM_LEAST) continue;
      let score: number;
      if (people) {
        let near = 1e9;
        for (const a of h.avoid) near = Math.min(near, Math.hypot(a.x - x, a.z - z) - a.radius);
        for (const p of e.fishing) near = Math.min(near, Math.hypot(p.x - x, p.z - z));
        score = Math.min(near, 600);
      } else score = Math.hypot(x - e.world.sx / 2, z - e.world.sz / 2);
      for (const g of e.groups) {
        if (!g.gone && g.sp.groupType === GT_COLONY) score = Math.min(score, Math.hypot(g.hx - x, g.hz - z) - apart);
      }
      // Room counts a little: a beach, not a ledge.
      score += sand * 0.5;
      if (score <= best) continue;
      best = score;
      out.x = x;
      out.y = h.top[j * hx + i] as number;
      out.z = z;
    }
  }
  return best > -Infinity;
}

/** The colony logic: where it fishes, and a cow ready to breed finding a bull of the colony. */
export function updateColony(e: Eco, g: Group): void {
  g.nextUpdate = e.tick + 60 + (g.id % 16);
  if (g.members.length === 0) {
    closeGroup(e, g);
    return;
  }
  const now = e.now;
  const b = g.body;
  if (!b || now >= g.feedUntil || b.stock < b.capacity * FISHED_OUT) {
    g.feedUntil = now + GROUND_EVERY;
    const next = chooseGround(e, g);
    if (next) g.body = next;
  }
  const f = readyFemale(e, g);
  if (!f) return;
  let m: Animal | null = null;
  let bestD = Infinity;
  for (const a of g.members) {
    if (a.female || !readyMale(e, a)) continue;
    const d = Math.hypot(a.x - f.x, a.z - f.z);
    if (d < bestD) {
      bestD = d;
      m = a;
    }
  }
  if (m) conceive(e, f, m);
}
