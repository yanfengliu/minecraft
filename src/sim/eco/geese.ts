// Geese: winter visitors from the north (their coming and going is in
// migration.ts). A flock sleeps on the largest fresh water, flies out at first
// light to graze a meadow, and back at dusk. On a field each goose walks from
// tuft to tuft and eats the tall grass, which is gone from the world after it,
// and at any moment one or two of them stand with their heads up while the
// rest feed. A field whose grass runs short, or someone coming near, sends the
// flock to another. In the air it flies in a V: the first goose up leads, and
// each of the others keeps a place behind it, right and left by turns.

import { clamp } from '../../core/math';
import { WATER_LEVEL } from '../../world/blocks';
import { crowded, eatFood, findFood, passOver, wait } from './brain';
import { transit } from './orders';
import { H_MEADOW, type Spot, type WaterBody } from './habitat';
import { halt, placeWalker, walkTo } from './motion';
import { paddleTo } from './movers';
import { FOOD_GRASS, type Species } from './species';
import type { Eco } from './state';
import { FOOD, airFloor } from './terrain';
import {
  type Animal, FM_FORAGE, FM_PERCH, FM_ROOST, type Group, MODE_FLY, MODE_PADDLE, MODE_STILL, MODE_WALK, ST_EAT, ST_FLY, ST_IDLE,
  ST_REST, ST_ROOST, ST_SEEK, WHY_FED, WHY_HABIT, WHY_HUNGRY, WHY_NIGHT, WHY_WATCH,
} from './types';

/** Fields a flock grazes lie between these distances from the water it sleeps on, in blocks. */
const FIELD_NEAR = 30;
const FIELD_FAR = 230;
/** A flock does not settle to graze within this many blocks of anybody. */
const FIELD_CLEAR = 45;
/** Columns looked at round a field to judge its grass, and how far out. */
const FIELD_LOOKS = 16;
const FIELD_SPREAD = 7;
/** Failed looks for grass among the flock after which it moves to another field. */
const FIELD_SPENT = 16;
/** A goose farther than this from the middle of its flock walks back toward the rest. */
const KEEP = 9;
/** A grazing goose stands this far short of the middle of the tuft it eats, and this far at the least from any other. */
const REACH = 0.45;
const ROOM = 0.75;
/** Tufts a grazing goose looks at before it gives up on one with room beside it. */
const TUFT_LOOKS = 3;
/** What a grazing goose's look for its next tuft found: one to eat, only tufts with another goose at them, or none. */
const TUFT = 0;
const CROWDED = 1;
const BARE = 2;
/** Chance, each time a goose finds no grass in reach, that the flock turns to work the field another way. */
const TURN = 0.2;
/** A flock less hungry than this, on the whole, as often goes to rest on its water for a while as grazes on. */
const SATED_FLOCK = 0.1;
/** Below this hunger a goose has had its fill: it stands about, preens or sits, and looks again in a while. */
const SATED = 0.05;
const IDLE_FOR: [number, number] = [20, 60];
/** Chance, between mouthfuls, that a goose stands with its head up and watches, and for how long. */
const WATCH = 0.14;
const WATCH_FOR: [number, number] = [6, 16];
/** Places in the V: blocks back and out to the side from the goose ahead, row by row. */
const V_BACK = 2.4;
const V_SIDE = 1.8;
/** How hard a goose in the V pulls toward its place: the share of the gap it would close in a second. */
const V_PULL = 0.7;

/** The water a flock of geese sleeps on: the largest fresh water wide enough, or null when there is none. */
export function roostWater(e: Eco, sp: Species): WaterBody | null {
  let best: WaterBody | null = null;
  for (const b of e.habitat.bodies) if (!b.sea && b.area >= sp.pond && (!best || b.area > best.area)) best = b;
  return best;
}

/**
 * Where a flock without fresh water sleeps: on the sea close in, by the
 * meadow nearest its home. Leaves the point in `out`; false when there is no
 * sea near any meadow.
 */
export function seaRoost(e: Eco, x: number, z: number, out: Spot): boolean {
  const h = e.habitat;
  if (!h.nearest(H_MEADOW, x, z, 400, out)) return false;
  const b = h.bodyNear(out.x, out.z, 60);
  if (!b || !b.sea) return false;
  h.pointIn(b, e.rng, out, true);
  return true;
}

/** How much grass stands round a point: tufts found among a few columns looked at. */
function grassAround(e: Eco, x: number, z: number): number {
  const w = e.world;
  let n = 0;
  for (let i = 0; i < FIELD_LOOKS; i++) {
    const cx = Math.floor(x + e.rng.range(-FIELD_SPREAD, FIELD_SPREAD));
    const cz = Math.floor(z + e.rng.range(-FIELD_SPREAD, FIELD_SPREAD));
    const y = w.height(cx, cz);
    if (FOOD[w.get(cx, y, cz)] & FOOD_GRASS) n++;
  }
  return n;
}

/**
 * A field for the flock to graze: open meadow within a flight of the water it
 * sleeps on, away from people and out of the ground wild animals avoid, the
 * one with most grass of a few looked at. `px`, `pz` is someone it is getting
 * away from, whose side of the country it avoids. Leaves it in `out`.
 */
function pasture(e: Eco, g: Group, out: Spot, px = NaN, pz = NaN): boolean {
  const h = e.habitat;
  const spot = e.spot;
  let best = 0;
  for (let t = 0; t < 8; t++) {
    if (!h.pickNear(H_MEADOW, g.hx, g.hz, FIELD_NEAR, FIELD_FAR, e.rng, spot, 6)) continue;
    if (h.inAvoid(spot.x, spot.z) || e.clearOfPeople(spot.x, spot.z) < FIELD_CLEAR) continue;
    if (px === px && (spot.x - px) * (spot.x - px) + (spot.z - pz) * (spot.z - pz) < 80 * 80) continue;
    const grass = grassAround(e, spot.x, spot.z);
    if (grass <= best) continue;
    best = grass;
    out.x = spot.x;
    out.y = spot.y;
    out.z = spot.z;
  }
  return best > 0;
}

/** True when most of the flock is down on the ground (rather than on the water or in the air). */
function onLand(e: Eco, g: Group): boolean {
  let land = 0;
  for (const m of g.members) if (m.mode !== MODE_FLY && !WATER_LEVEL[e.world.get(m.cx, m.cy, m.cz)]) land++;
  return land * 2 > g.members.length;
}

/** True when most of the flock is sitting on the water. */
export function afloatFlock(e: Eco, g: Group): boolean {
  let wet = 0;
  for (const m of g.members) if (m.mode !== MODE_FLY && WATER_LEVEL[e.world.get(m.cx, m.cy, m.cz)]) wet++;
  return wet * 2 > g.members.length;
}

/** Off to the water to rest on it: a new part of it, away from where they were. */
function toWater(e: Eco, g: Group, then: number): void {
  const spot = e.spot;
  if (g.body) e.habitat.pointIn(g.body, e.rng, spot);
  else {
    spot.x = g.hx;
    spot.z = g.hz;
  }
  transit(e, g, spot.x, spot.z, then);
}

/**
 * What a flock that is awake does next. While it is hungry, or as most often
 * by day, it grazes: on the field it is on while the grass there holds out,
 * otherwise on another. Between, it rests on the water.
 */
export function gooseActivity(e: Eco, g: Group): void {
  if (g.hunger > SATED_FLOCK || e.rng.chance(0.5)) {
    if (g.mode === FM_FORAGE && g.misses < FIELD_SPENT && onLand(e, g)) {
      g.until = e.now + e.rng.range(300, 700);
      return;
    }
    if (pasture(e, g, e.spot)) {
      g.misses = 0;
      g.drift = e.rng.range(0, Math.PI * 2);
      transit(e, g, e.spot.x, e.spot.z, FM_FORAGE);
      return;
    }
  }
  toWater(e, g, FM_PERCH);
}

/**
 * Someone has come too close: the flock goes up together. By day it flies to
 * another field on the far side of the country from them, or to its water;
 * by night it settles again on its water, away from where they stand.
 */
export function gooseFlush(e: Eco, g: Group, px: number, pz: number): void {
  if (g.mode === FM_ROOST) {
    const spot = e.spot;
    let bx = g.hx;
    let bz = g.hz;
    let far = 0;
    for (let t = 0; t < 6 && g.body; t++) {
      e.habitat.pointIn(g.body, e.rng, spot);
      const d = (spot.x - px) * (spot.x - px) + (spot.z - pz) * (spot.z - pz);
      if (d <= far) continue;
      far = d;
      bx = spot.x;
      bz = spot.z;
    }
    transit(e, g, bx, bz, FM_ROOST);
    return;
  }
  if (pasture(e, g, e.spot, px, pz)) {
    g.misses = 0;
    g.drift = e.rng.range(0, Math.PI * 2);
    transit(e, g, e.spot.x, e.spot.z, FM_FORAGE);
  } else toWater(e, g, FM_PERCH);
}

/** Where geese come down: on the ground to graze, otherwise on their water. */
export function gooseLandsOnWater(g: Group): boolean {
  return g.then !== FM_FORAGE;
}

/** One goose, down on the water or on a field. */
export function thinkGoose(e: Eco, a: Animal, g: Group): void {
  const w = e.world;
  if (WATER_LEVEL[w.get(a.cx, a.cy, a.cz)]) {
    afloat(e, a, g);
    return;
  }
  // Just down from the air: on its feet, a walker on the ground.
  if (a.mode === MODE_STILL && a.gy !== a.y) placeWalker(e, a, a.x, a.cy, a.z, a.y);
  if (g.mode === FM_FORAGE) {
    graze(e, a, g);
    return;
  }
  if (a.mode === MODE_WALK) halt(a);
  const asleep = g.mode === FM_ROOST;
  a.state = asleep ? ST_ROOST : ST_REST;
  a.anim = asleep ? 'sleep' : 'idle';
  a.why = asleep ? WHY_NIGHT : WHY_FED;
  wait(e, a, asleep ? 12 : 8);
}

/** On the water: asleep at night, otherwise resting, preening, now and then paddling a little way. */
function afloat(e: Eco, a: Animal, g: Group): void {
  const asleep = g.mode === FM_ROOST;
  if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) {
    wait(e, a, 3);
    return;
  }
  if (a.mode !== MODE_STILL) halt(a);
  a.state = asleep ? ST_ROOST : ST_REST;
  a.anim = asleep ? 'sleep' : 'swim';
  a.why = asleep ? WHY_NIGHT : WHY_FED;
  if (!asleep && g.body && e.rng.chance(0.3)) {
    // A few strokes, keeping with the rest.
    const ang = e.rng.range(0, Math.PI * 2);
    const tx = a.x + Math.sin(ang) * 2 + (g.mx - a.x) * 0.2;
    const tz = a.z + Math.cos(ang) * 2 + (g.mz - a.z) * 0.2;
    if (e.habitat.bodyNear(tx, tz, 1) === g.body && !crowded(a, tx, tz, 1.1)) {
      paddleTo(a, tx, tz, a.sp.walk);
      wait(e, a, 3);
      return;
    }
  }
  wait(e, a, asleep ? 12 : 8);
}

/** On a field: walk to the next tuft and eat it, keeping with the flock, and now and then stand and watch. */
function graze(e: Eco, a: Animal, g: Group): void {
  const sp = a.sp;
  const now = e.now;
  if (a.mode === MODE_WALK) {
    wait(e, a, 3);
    return;
  }
  if (a.state === ST_EAT || (a.state === ST_IDLE && a.why === WHY_WATCH)) {
    if (now < a.until) {
      wait(e, a, a.until - now);
      return;
    }
    if (a.state === ST_EAT && a.hasFood) eatFood(e, a);
    a.state = ST_SEEK;
  }
  if (a.state === ST_SEEK && a.hasFood) {
    if (a.arrived) {
      a.state = ST_EAT;
      a.anim = 'eat';
      a.until = now + sp.eatTime;
      a.yawT = Math.atan2(a.foodX + 0.5 - a.x, a.foodZ + 0.5 - a.z);
      wait(e, a, sp.eatTime);
      return;
    }
    passOver(e, a);
  }
  if (g.misses >= FIELD_SPENT && g.until > now + 30) {
    // The grass here is all but gone: the flock will try another field.
    g.until = now + 30;
  }
  if (a.hunger < SATED) {
    // Had its fill: it stands about or sits on the grass a while, and looks again later.
    a.state = ST_REST;
    a.anim = e.rng.chance(0.4) ? 'sleep' : 'idle';
    a.why = WHY_FED;
    a.hasFood = false;
    wait(e, a, e.rng.range(IDLE_FOR[0], IDLE_FOR[1]));
    return;
  }
  if (e.rng.chance(WATCH)) {
    // Head up, looking about, while the others feed.
    a.state = ST_IDLE;
    a.anim = 'idle';
    a.why = WHY_WATCH;
    a.until = now + e.rng.range(WATCH_FOR[0], WATCH_FOR[1]);
    wait(e, a, a.until - now);
    return;
  }
  const why = a.hunger > 0.5 ? WHY_HUNGRY : WHY_HABIT;
  const dx = g.mx - a.x;
  const dz = g.mz - a.z;
  const strayed = dx * dx + dz * dz >= KEEP * KEEP;
  const look = strayed ? BARE : nextTuft(e, a);
  if (look === CROWDED) {
    // Others at every tuft it looked at: a step out to the side, where the flock is thinner.
    const side = g.drift + (e.rng.chance(0.5) ? 1 : -1) * Math.PI * 0.5 + e.rng.range(-0.4, 0.4);
    a.state = ST_SEEK;
    a.why = why;
    a.hasFood = false;
    if (walkTo(e, a, a.x + Math.sin(side) * 1.6, a.z + Math.cos(side) * 1.6, sp.walk, 0.4)) a.anim = 'work';
    wait(e, a, 3);
    return;
  }
  if (look === TUFT) {
    if (g.misses > 0) g.misses -= 0.25;
    a.state = ST_SEEK;
    a.why = why;
    a.hasFood = true;
    if (walkTo(e, a, e.spot.x, e.spot.z, sp.walk, 0.25)) {
      // A step or two to the next tuft with its bill still in the grass ('work': a goose's way of walking as it feeds).
      a.anim = 'work';
      wait(e, a, 3);
      return;
    }
    if (a.arrived) {
      a.state = ST_EAT;
      a.anim = 'eat';
      a.until = now + sp.eatTime;
      wait(e, a, sp.eatTime);
      return;
    }
    passOver(e, a);
  }
  // Grass all eaten round it, or strayed from the rest: a few steps on across the field the way the flock is working
  // it, and toward the middle of the flock. (Back to the middle alone, as it once went, the flock grazed out the patch
  // it stood on and flew off to another field every hour or so, as no flock does.)
  if (!strayed) {
    g.misses++;
    if (e.rng.chance(TURN)) g.drift += (e.rng.chance(0.5) ? 1 : -1) * Math.PI * 0.5;
  }
  const tx = a.x + dx * 0.5 + Math.sin(g.drift) * 3 + e.rng.range(-1.5, 1.5);
  const tz = a.z + dz * 0.5 + Math.cos(g.drift) * 3 + e.rng.range(-1.5, 1.5);
  a.state = ST_SEEK;
  a.why = why;
  a.hasFood = false;
  if (walkTo(e, a, tx, tz, sp.walk, 1)) a.anim = 'walk';
  wait(e, a, 3);
}

/**
 * Find the next tuft for a grazing goose, and the place to stand to eat it:
 * just short of it, on the side the goose comes from, with room there clear of
 * the others. Leaves the tuft in the goose's food cell and the place in
 * `e.spot`, and returns TUFT; CROWDED when every tuft it looks at has another
 * goose by it, and BARE when there is no grass in its reach.
 */
function nextTuft(e: Eco, a: Animal): number {
  for (let t = 0; t < TUFT_LOOKS; t++) {
    if (!findFood(e, a, a.sp.diet)) return BARE;
    const fx = a.foodX + 0.5;
    const fz = a.foodZ + 0.5;
    const ddx = fx - a.x;
    const ddz = fz - a.z;
    const d = Math.sqrt(ddx * ddx + ddz * ddz);
    const sx = d > REACH ? fx - (ddx / d) * REACH : a.x;
    const sz = d > REACH ? fz - (ddz / d) * REACH : a.z;
    if (taken(a, sx, sz)) continue;
    e.spot.x = sx;
    e.spot.z = sz;
    return TUFT;
  }
  return CROWDED;
}

/** Is another goose of the flock standing at this place, or on its way to stand there? */
function taken(a: Animal, x: number, z: number): boolean {
  for (const m of a.group.members) {
    if (m === a || m.mode === MODE_FLY) continue;
    const going = m.mode === MODE_WALK && m.hasGoal && !m.arrived;
    const dx = (going ? m.gx : m.x) - x;
    const dz = (going ? m.gz : m.z) - z;
    if (dx * dx + dz * dz < ROOM * ROOM) return true;
  }
  return false;
}

/**
 * Steer a goose that is not the first of its flock on the wing: it makes for
 * its place in the V behind the leader, flying faster to close on it and
 * slower when ahead of it, so a flock that rose as a scatter draws out into a
 * V in its first seconds aloft. Returns false for the leader, which the caller
 * steers for the flock's goal as any bird.
 */
export function skein(e: Eco, a: Animal, g: Group): boolean {
  let leader: Animal | null = null;
  let rank = 0;
  let n = 0;
  for (const m of g.members) {
    if (m.mode !== MODE_FLY) continue;
    if (leader === null) {
      if (m === a) return false;
      leader = m;
      continue;
    }
    n++;
    if (m === a) {
      rank = n;
      break;
    }
  }
  if (leader === null || rank === 0) return false;
  const speed = Math.hypot(leader.vx, leader.vz);
  let hx = g.ax - leader.x;
  let hz = g.az - leader.z;
  if (speed > 2) {
    hx = leader.vx;
    hz = leader.vz;
  }
  const hd = Math.hypot(hx, hz) + 1e-6;
  hx /= hd;
  hz /= hd;
  // Rows of two, the first on the leader's right; the right of a heading (hx, hz) is (-hz, hx) seen from above.
  const row = (rank + 1) >> 1;
  const side = rank & 1 ? 1 : -1;
  const sx = leader.x - hx * V_BACK * row - hz * side * V_SIDE * row;
  const sz = leader.z - hz * V_BACK * row + hx * side * V_SIDE * row;
  const vx = hx * speed + (sx - a.x) * V_PULL;
  const vz = hz * speed + (sz - a.z) * V_PULL;
  const v = Math.hypot(vx, vz) + 1e-6;
  const fly = a.sp.fly;
  const k = v > fly * 1.35 ? (fly * 1.35) / v : v < fly * 0.55 ? (fly * 0.55) / v : 1;
  a.dvx = vx * k;
  a.dvz = vz * k;
  // Its place is a little above the goose ahead, and never lower than the ground ahead allows.
  const w = e.world;
  let floor = a.gy;
  const f1 = airFloor(w, Math.floor(a.x + a.vx * 1.2), Math.floor(a.z + a.vz * 1.2));
  const f2 = airFloor(w, Math.floor(a.x + a.vx * 2.4), Math.floor(a.z + a.vz * 2.4));
  if (f1 > floor) floor = f1;
  if (f2 > floor) floor = f2;
  const want = Math.max(leader.y + row * 0.15, floor + 3);
  a.dvy = clamp((want - a.y) * 0.9, -2.5, 3.5);
  a.yawT = Math.atan2(a.vx, a.vz);
  a.anim = a.dvy < -1 ? 'glide' : 'fly';
  a.state = ST_FLY;
  return true;
}
