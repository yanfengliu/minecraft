// Songbirds, crows, gulls and (in the air) ducks and herons, one bird at a time. What a
// flock is doing is decided for it as a whole (flock.ts); here each bird acts
// on that. Perched, it roosts, rests or feeds. In the air it steers by the
// three boid rules against its flockmates, toward the flock's goal and over
// the terrain ahead (geese keep their places in a V instead); told to land, it
// finds a perch of its own and comes down on it. A startled bird puts its
// whole flock up (`flush`); the flock's other orders are in orders.ts.

import { clamp } from '../../core/math';
import { B, IS_LEAVES, SOLID, WATER_LEVEL } from '../../world/blocks';
import { crowded, forage, wait } from './brain';
import { gooseFlush, gooseLandsOnWater, skein, thinkGoose } from './geese';
import { H_WOOD } from './habitat';
import { halt } from './motion';
import { FLOAT, steerTo } from './movers';
import { transit, wheel } from './orders';
import { withdraw } from './population';
import { DUCK, GOOSE, GULL, HERON } from './species';
import type { Eco } from './state';
import { airFloor, waterTop } from './terrain';
import {
  type Animal, FM_DEPART, FM_FORAGE, FM_PERCH, FM_ROOST, FM_TRANSIT, FM_WHEEL, type Group, MODE_FLY, ST_EAT, ST_FLY, ST_PERCH,
  ST_ROOST, WHY_FED, WHY_FLOCK, WHY_HABIT, WHY_HUNGRY, WHY_NIGHT, WHY_PERSON, WHY_RAIN, WHY_SEASON,
} from './types';
import { bankPerch, thinkHeron } from './wading';
import { thinkDuck } from './water';

// Where a bird may come down.
const P_TREE = 0;
const P_GROUND = 1;
const P_SHORE = 2;
const P_WATER = 3;
/** Dry ground at the edge of the flock's own water. */
const P_BANK = 4;
/** Birds closer than this (squared) push apart. */
const SEPARATION2 = 2.2 * 2.2;
/** Ticks between a flying bird's corrections of course: coarser when cruising, finer on the way down to a perch. */
const STEER_TICKS = 8;
const LAND_TICKS = 4;
/** Seconds of feeding between a bird's thoughts while it forages. */
const PECK = 4;

function landingKind(g: Group): number {
  const k = g.sp.index;
  if (k === DUCK) return P_WATER;
  if (k === HERON) return g.then === FM_FORAGE ? P_BANK : P_TREE;
  if (k === GOOSE) return gooseLandsOnWater(g) ? P_WATER : P_GROUND;
  if (k === GULL) return g.then === FM_FORAGE ? P_WATER : P_SHORE;
  return g.then === FM_FORAGE ? P_GROUND : P_TREE;
}

/** How far apart, at the least, birds of a flock sit on the water, in blocks: a little more than a goose is long. */
const SPACE = 1.1;
/** Looks for a landing place after which a bird takes one with others close by, or far from the rest, rather than none. */
const LOOKED_LONG = 10;

/** Look for a place to come down within `r` of (x, z). Leaves it in the bird's perch fields. */
function findPerch(e: Eco, a: Animal, x: number, z: number, r: number, where: number): boolean {
  const w = e.world;
  const g = a.group;
  if (where === P_BANK) return g.body !== null && bankPerch(e, a, g.body, x, z, r + 10);
  if (where === P_WATER && g.body) {
    // A duck or a goose lands on its own water, near the rest of the raft and not on top of one of them. The
    // water's points are the corners of its two-metre cells, so each is shaken about its cell: two birds that drew
    // one corner once came down in one another. Only a bird that has looked a long while takes a place beside
    // another, or far from the rest; otherwise it looks again on its next turn, a little wider.
    const settleFor = a.landTries >= LOOKED_LONG;
    for (let t = 0; t < 8; t++) {
      e.habitat.pointIn(g.body, e.rng, e.spot);
      const sx = e.spot.x - 0.5 + e.rng.range(0.1, 1.9);
      const sz = e.spot.z - 0.5 + e.rng.range(0.1, 1.9);
      const dx = sx - x;
      const dz = sz - z;
      const fits = dx * dx + dz * dz <= (r + 6) * (r + 6) && !crowded(a, sx, sz, SPACE);
      if (!fits && !(settleFor && t === 7)) continue;
      const top = waterTop(w, Math.floor(sx), Math.floor(sz));
      if (top < 0) continue;
      a.px = sx;
      a.py = top + FLOAT;
      a.pz = sz;
      return true;
    }
    return false;
  }
  for (let t = 0; t < 12; t++) {
    const px = Math.floor(x + e.rng.range(-r, r));
    const pz = Math.floor(z + e.rng.range(-r, r));
    if (px < 3 || pz < 3 || px >= w.sx - 3 || pz >= w.sz - 3) continue;
    const h = w.height(px, pz);
    if (h < 1) continue;
    const top = w.get(px, h - 1, pz);
    const above = w.get(px, h, pz);
    let y = h;
    if (where === P_TREE) {
      if (!IS_LEAVES[top] || above !== B.air) continue;
    } else if (where === P_WATER) {
      const surface = waterTop(w, px, pz);
      if (surface < 0) continue;
      y = surface + FLOAT;
    } else {
      if (SOLID[above] || WATER_LEVEL[above]) continue;
      const beach = top === B.sand || top === B.gravel || top === B.stone;
      if (where === P_SHORE ? !beach && top !== B.grass : !beach && top !== B.grass && top !== B.forest_floor && top !== B.dirt) continue;
      if (e.habitat.inAvoid(px, pz)) continue;
    }
    a.px = px + 0.5;
    a.py = y;
    a.pz = pz + 0.5;
    return true;
  }
  return false;
}

/**
 * The flock has come to where it was going and is coming down. Any of it
 * already down, somewhere that will not do for what it has come to do, goes up
 * to find a place that will: a songbird on the grass when the flock is going
 * to roost in the trees, a goose on the water when the flock has come to graze.
 * Without this, birds that were feeding close by the place the flock went to,
 * and so were there before they ever took off, slept on the open ground.
 */
export function settle(e: Eco, g: Group): void {
  const where = landingKind(g);
  const w = e.world;
  for (const a of g.members) {
    if (a.mode === MODE_FLY) continue;
    const wet = WATER_LEVEL[w.get(a.cx, a.cy, a.cz)] !== 0;
    // (A heron at the bank finds its own place along it, in the shallows or out of them.)
    const wrong = where === P_TREE ? !IS_LEAVES[w.get(a.cx, a.cy - 1, a.cz)] : where === P_WATER ? !wet : where !== P_BANK && wet;
    if (wrong) takeOff(e, a);
  }
}

export function takeOff(e: Eco, a: Animal): void {
  a.mode = MODE_FLY;
  a.state = ST_FLY;
  a.anim = 'fly';
  a.why = WHY_FLOCK;
  a.landing = false;
  a.landTries = 0;
  a.vx = 0;
  a.vz = 0;
  a.vy = 2.2;
  a.dvx = 0;
  a.dvy = 2.5;
  a.dvz = 0;
  a.gy = airFloor(e.world, a.cx, a.cz) + 0.3;
  a.nextThink = e.tick + 1;
}

/** Put a bird down at a point: on a perch, the ground, or the water. */
export function perchAt(e: Eco, a: Animal, x: number, y: number, z: number): void {
  halt(a);
  a.x = x;
  a.y = y;
  a.z = z;
  a.cx = Math.floor(x);
  a.cy = Math.floor(y);
  a.cz = Math.floor(z);
  a.landing = false;
  a.landTries = 0;
  a.perchFloor = airFloor(e.world, a.cx, a.cz);
  a.state = ST_PERCH;
  a.anim = WATER_LEVEL[e.world.get(a.cx, a.cy, a.cz)] ? 'swim' : 'idle';
  a.yawT = a.yaw;
  e.hash.moved(a);
}

/** A short flight to another perch close by. */
function hop(e: Eco, a: Animal, r: number): void {
  const g = a.group;
  if (!findPerch(e, a, a.x, a.z, r, landingKind(g)) && !findPerch(e, a, g.ax, g.az, 8, landingKind(g))) return;
  takeOff(e, a);
  a.landing = true;
}

// -----------------------------------------------------------------------------
// One bird
// -----------------------------------------------------------------------------

export function thinkBird(e: Eco, a: Animal): void {
  const g = a.group;
  const sp = a.sp;
  if (a.mode === MODE_FLY) {
    fly(e, a, g);
    return;
  }
  a.nextThink = e.tick + sp.think + (a.id & 7);
  // The branch it sat on may have been cut from under it. (A goose walks about on its field, and the floor under it changes.)
  if (sp.index !== GOOSE && airFloor(e.world, a.cx, a.cz) !== a.perchFloor) {
    takeOff(e, a);
    return;
  }
  if (e.personNear(a.x, a.y, a.z, sp.flight)) {
    if (sp.index !== DUCK || e.personNear(a.x, a.y, a.z, sp.flight * 0.5)) {
      flush(e, g, e.px, e.pz);
      takeOff(e, a);
      a.why = WHY_PERSON;
      return;
    }
  }
  if ((g.mode === FM_TRANSIT || g.mode === FM_WHEEL || g.mode === FM_DEPART) && !g.landing) {
    takeOff(e, a);
    if (g.mode === FM_DEPART) a.why = WHY_SEASON;
    return;
  }
  if (sp.index === DUCK) {
    thinkDuck(e, a, g);
    return;
  }
  if (sp.index === HERON) {
    thinkHeron(e, a, g);
    return;
  }
  if (sp.index === GOOSE) {
    thinkGoose(e, a, g);
    return;
  }
  const afloat = WATER_LEVEL[e.world.get(a.cx, a.cy, a.cz)] !== 0;
  if (g.mode === FM_ROOST) {
    a.state = ST_ROOST;
    a.anim = afloat ? 'swim' : 'sleep';
    a.why = WHY_NIGHT;
    // The flock wakes its birds when it moves, and anyone coming near wakes them sooner.
    wait(e, a, 12);
  } else if (g.mode === FM_FORAGE) {
    a.state = ST_EAT;
    a.anim = afloat ? 'swim' : (a.id + (e.tick >> 5)) & 1 ? 'eat' : 'idle';
    a.why = a.hunger > 0.5 ? WHY_HUNGRY : WHY_HABIT;
    forage(e, a, PECK);
    // Birds on the ground are never still for long.
    if (e.rng.chance(0.2)) hop(e, a, 3.5);
    else wait(e, a, PECK);
  } else {
    a.state = ST_PERCH;
    a.anim = afloat ? 'swim' : 'idle';
    a.why = e.raining ? WHY_RAIN : WHY_FED;
    wait(e, a, 8);
  }
}

function fly(e: Eco, a: Animal, g: Group): void {
  a.nextThink = e.tick + STEER_TICKS;
  if (g.mode === FM_DEPART) {
    // High, and off the edge of the map until the season comes round: geese north, songbirds south.
    if (a.sp.index === GOOSE ? a.z < 6 : a.z > e.world.sz - 6) {
      leave(e, a, g);
      return;
    }
    steer(e, a, g);
    return;
  }
  if (a.landing) {
    a.nextThink = e.tick + LAND_TICKS;
    const dx = a.px - a.x;
    const dz = a.pz - a.z;
    const hd = Math.sqrt(dx * dx + dz * dz);
    if ((hd < 0.7 && Math.abs(a.py - a.y) < 1) || ++a.landTries > 80) {
      perchAt(e, a, a.px, a.py, a.pz);
      a.nextThink = e.tick + 1 + (a.id & 7);
      return;
    }
    // Come in over the perch, then drop onto it.
    steerTo(a, a.px, a.py + Math.min(5, hd * 0.7), a.pz, Math.min(a.sp.fly, 1.2 + hd * 1.1));
    a.yawT = Math.atan2(a.vx, a.vz);
    a.anim = 'glide';
    return;
  }
  if (g.landing || (g.mode !== FM_TRANSIT && g.mode !== FM_WHEEL)) {
    let where = landingKind(g);
    // Nowhere of the right kind after a good look: settle for the next best thing rather than fly for ever. (A goose
    // never takes to a tree: it looks wider for open ground.)
    if (a.landTries > 8 && where !== P_WATER && a.sp.index !== GOOSE) where = where === P_GROUND ? P_TREE : P_GROUND;
    else if (a.landTries > 8 && a.sp.index === GULL) where = P_SHORE;
    if (findPerch(e, a, g.ax, g.az, 5 + Math.min(a.landTries, 10) * 2, where)) {
      a.landing = true;
      a.landTries = 0;
      return;
    }
    a.landTries++;
  }
  steer(e, a, g);
}

/** The boid rules: toward the goal, with the flock, apart from neighbours, and over the ground ahead. */
function steer(e: Eco, a: Animal, g: Group): void {
  const goose = a.sp.index === GOOSE;
  if (goose && (g.mode === FM_TRANSIT || g.mode === FM_DEPART) && skein(e, a, g)) return;
  const w = e.world;
  let fx: number;
  let fz: number;
  let lift = 0;
  const gx = g.ax - a.x;
  const gz = g.az - a.z;
  const gd = Math.sqrt(gx * gx + gz * gz) + 1e-6;
  if (g.mode === FM_WHEEL) {
    // Round the goal at a set distance: along the tangent, corrected toward the circle.
    const pull = clamp((gd - g.radius) / g.radius, -1, 1);
    fx = (gz / gd) * g.spin + (gx / gd) * pull * 1.3;
    fz = (-gx / gd) * g.spin + (gz / gd) * pull * 1.3;
  } else {
    fx = (gx / gd) * 1.5;
    fz = (gz / gd) * 1.5;
  }
  // The goose that leads a skein flies for the goal: the rest keep their places behind it.
  if (g.flying > 1 && !goose) {
    // Cohesion: toward the middle of the flock. Alignment: the way the flock is going.
    const cx = g.mx - a.x;
    const cz = g.mz - a.z;
    const cd = Math.sqrt(cx * cx + cz * cz);
    if (cd > 2) {
      const k = Math.min(1, cd / 12) * 0.8;
      fx += (cx / cd) * k;
      fz += (cz / cd) * k;
    }
    const mv = Math.sqrt(g.mvx * g.mvx + g.mvz * g.mvz);
    if (mv > 0.5) {
      fx += (g.mvx / mv) * 0.6;
      fz += (g.mvz / mv) * 0.6;
    }
    // Separation: away from any flockmate that is too close.
    const members = g.members;
    for (let i = 0; i < members.length; i++) {
      const m = members[i] as Animal;
      if (m === a || m.mode !== MODE_FLY) continue;
      const dx = a.x - m.x;
      const dy = a.y - m.y;
      const dz = a.z - m.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= SEPARATION2 || d2 < 1e-4) continue;
      const k = ((SEPARATION2 - d2) / SEPARATION2 / Math.sqrt(d2)) * 1.8;
      fx += dx * k;
      fz += dz * k;
      lift += dy * k;
    }
  }
  // Turn in from the edge of the world, unless leaving it is the point.
  if (g.mode !== FM_DEPART) {
    const margin = 10;
    if (a.x < margin) fx += (margin - a.x) * 0.4;
    else if (a.x > w.sx - margin) fx -= (a.x - (w.sx - margin)) * 0.4;
    if (a.z < margin) fz += (margin - a.z) * 0.4;
    else if (a.z > w.sz - margin) fz -= (a.z - (w.sz - margin)) * 0.4;
  }
  const f = Math.sqrt(fx * fx + fz * fz) + 1e-6;
  // A goose leading a skein goes a little under its pace, so the others can take their places.
  const speed = a.sp.fly * (0.85 + 0.15 * a.cruise) * (goose && g.flying > 1 ? 0.85 : 1);
  a.dvx = (fx / f) * speed;
  a.dvz = (fz / f) * speed;

  // Hold height over the highest thing between here and two seconds ahead, so trees and hills are climbed in time.
  let floor = a.gy;
  const f1 = airFloor(w, Math.floor(a.x + a.vx * 1.2), Math.floor(a.z + a.vz * 1.2));
  const f2 = airFloor(w, Math.floor(a.x + a.vx * 2.4), Math.floor(a.z + a.vz * 2.4));
  if (f1 > floor) floor = f1;
  if (f2 > floor) floor = f2;
  const want = floor + a.sp.altitude * a.cruise * (g.mode === FM_DEPART ? 2 : 1);
  a.dvy = clamp((want - a.y) * 0.9 + lift, -2.5, 3.5);
  a.yawT = Math.atan2(a.vx, a.vz);
  // Gulls ride the air; small birds flap unless they are coming down.
  a.anim = a.sp.index === GULL ? (a.dvy > 0.8 ? 'fly' : 'glide') : a.dvy < -1 ? 'glide' : 'fly';
  a.state = ST_FLY;
}

// -----------------------------------------------------------------------------
// The flock
// -----------------------------------------------------------------------------

/** Someone came too close: the whole flock goes up and settles somewhere else. */
export function flush(e: Eco, g: Group, px: number, pz: number): void {
  if (g.mode === FM_TRANSIT || g.mode === FM_WHEEL || g.mode === FM_DEPART) return;
  const k = g.sp.index;
  if (k === GULL) {
    wheel(e, g);
    return;
  }
  if (k === GOOSE) {
    gooseFlush(e, g, px, pz);
    return;
  }
  if (k === DUCK) {
    // Off the water and away from the trouble, to come back round when it has had time to pass.
    const d = Math.hypot(g.mx - px, g.mz - pz) + 1e-6;
    transit(e, g, g.mx + ((g.mx - px) / d) * 40, g.mz + ((g.mz - pz) / d) * 40, FM_TRANSIT);
    return;
  }
  const then = g.mode === FM_ROOST ? FM_ROOST : FM_PERCH;
  const spot = e.spot;
  for (let t = 0; t < 6; t++) {
    if (!e.habitat.pickNear(H_WOOD, g.hx, g.hz, 0, 60, e.rng, spot)) break;
    const dx = spot.x - px;
    const dz = spot.z - pz;
    if (dx * dx + dz * dz < 20 * 20 && t < 5) continue;
    transit(e, g, spot.x, spot.z, then);
    return;
  }
  transit(e, g, g.hx, g.hz, then);
}

/** One bird of a departing flock reaches the edge of the map: it is gone until spring. */
function leave(e: Eco, a: Animal, g: Group): void {
  const k = a.sp.index;
  halt(a);
  e.hash.remove(a);
  withdraw(e, a);
  g.members.splice(g.members.indexOf(a), 1);
  g.absent.push(a);
  if (a.mother) a.mother.young = Math.max(0, a.mother.young - 1);
  a.mother = null;
  a.young = 0;
  e.count[k] = (e.count[k] as number) - 1;
  e.awayCount[k] = (e.awayCount[k] as number) + 1;
}
