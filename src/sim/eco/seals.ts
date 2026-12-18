// The seal: a hunter of fish that hauls out to rest. It lies on the sand of its
// colony's beach (colony.ts), humps itself along there slowly, and gets
// between the sand and the sea by a short slide (movers.ts). At sea it swims at
// the surface and dives for fish, which come off the stock of the stretch of
// sea the colony fishes. From the evening to the morning it is at sea, fishing
// while it is hungry and lying at the surface off the beach while it is not;
// through the middle of the day it lies on the sand, unless it is starving. A
// cow near her time stays on the beach to have her pup there. Someone coming
// near sends the whole colony into the water, to watch them from there until
// they have gone, and a seal in the water that someone comes close to dives and
// swims off. A pup keeps to its mother on the sand and in the water, and lives
// on her milk until it is weaned.

import { SOLID } from '../../world/blocks';
import { FARE_FISH, FARE_NONE } from './bearfood';
import { wait } from './brain';
import { WATCH } from './colony';
import { H_SEA, type WaterBody } from './habitat';
import { footingOk, halt, setPace, unstick, walkTo } from './motion';
import { FLOAT, paddleTo, slideClear, slideTo, swimTo } from './movers';
import { BEACH, TO_WATER, afloat, atSurface, depthAt, haulSpot, openWaterNear, surfaceOver, swimUnder, waterNear } from './sealplaces';
import { ACT_FEED, SEAL } from './species';
import type { Eco } from './state';
import { waterTop } from './terrain';
import {
  type Animal, MODE_PADDLE, MODE_SLIDE, MODE_STILL, MODE_SWIM, MODE_WALK, ST_COURT, ST_EAT, ST_FLEE, ST_FOLLOW, ST_HUNT, ST_REST,
  ST_SLEEP, ST_SWIM, ST_TRAVEL, WHY_BREED, WHY_DAY, WHY_FED, WHY_HABIT, WHY_HUNGRY, WHY_MOTHER, WHY_PERSON, WHY_STARVING,
} from './types';

/** Speeds in the water: cruising, and away from someone. On land it goes at its species' walk and run. */
const SWIM = 1.3;
const DASH = 2.8;
/** Speed of the slide over the edge of the water, unhurried and in a rush. */
const SLIDE = 1;
const SLIDE_RUSH = 1.8;
/** Seconds under water on one dive, and at the surface getting its breath back between dives. */
const DIVE: readonly [number, number] = [16, 36];
const BREATHE: readonly [number, number] = [5, 12];
/** Seconds between chances at a fish under water; the chance of one where the water is full of them (it falls with the stock); and the stock one fish takes. */
const CATCH_EVERY = 4;
const TAKES = 0.3;
const PER_FISH = 0.2;
/** Hunger at which it goes fishing in its hours at sea, hunger below which a bout of fishing ends, and hunger at which it fishes whatever the hour. */
const PECKISH = 0.12;
const FED = 0.04;
const STARVING = 0.7;
/** Someone this near a seal in the water sends it off under water. */
const TOO_CLOSE = 9;
/** How far out from whoever it is watching a seal in the water keeps. */
const OFFSHORE = 12;
/** A cow this near her time, in seconds, stays on the beach to have her pup there. */
const NEAR_TIME = 720;
/** At sea and fed, it lies at the surface within this far of its beach. */
const LOAF_NEAR = 22;


/** Up to the surface where it is, and get its breath back there; from under a ledge, up beside it. */
function rise(e: Eco, a: Animal): void {
  const top = surfaceOver(e, a);
  if (top < 0) return;
  let x = a.x;
  let z = a.z;
  if (SOLID[e.world.get(a.cx, top + 1, a.cz)] && openWaterNear(e, a.cx, a.cz, top, 3, e.spot)) {
    x = e.spot.x;
    z = e.spot.z;
  }
  const y = top + FLOAT;
  swimTo(a, x, y, z, SWIM);
  a.anim = 'dive';
  if (a.state === ST_HUNT) a.state = ST_SWIM;
  a.until = e.now + Math.abs(y - a.y) / SWIM + e.rng.range(BREATHE[0], BREATHE[1]);
  wait(e, a, 1);
}

/** Come to rest at the surface. */
function bob(a: Animal): void {
  if (a.mode !== MODE_STILL) halt(a);
  a.anim = 'swim';
}

export function thinkSeal(e: Eco, a: Animal): void {
  const sp = a.sp;
  const g = a.group;
  const now = e.now;
  a.nextThink = e.tick + sp.think + (a.id & 3);
  // A slide is over in a moment, and it is woken when it is.
  if (a.mode === MODE_SLIDE) return;
  const wet = afloat(e, a);
  if (!wet && a.mode === MODE_STILL && !footingOk(e, a)) unstick(e, a);
  if (a.mother && a.mother.alive) {
    pup(e, a, wet);
    return;
  }
  // Someone coming. Seen from the beach, it sends the whole colony into the water; seen from the water while the
  // colony is watching, it keeps them watching; too close to one in the water, that one goes off under it.
  if (wet ? now < g.alarmUntil && e.personNear(a.x, a.y, a.z, sp.flight * 1.5) : e.personNear(a.x, a.y, a.z, sp.flight)) {
    raise(e, a, e.px, e.pz);
  }
  if (wet && e.personNear(a.x, a.y, a.z, TOO_CLOSE)) {
    away(e, a, e.px, e.pz);
    return;
  }
  if (a.state === ST_FLEE && wet && a.mode === MODE_SWIM && now < a.until) {
    wait(e, a, 1);
    return;
  }
  if (now < g.alarmUntil) {
    if (wet) watch(e, a);
    else toSea(e, a, true);
    return;
  }
  if (a.state === ST_COURT && now < a.until) {
    wait(e, a, Math.min(2, a.until - now));
    return;
  }
  if (a.state === ST_EAT) {
    if (now < a.until) {
      wait(e, a, a.until - now);
      return;
    }
    a.hunger = Math.max(0, a.hunger - a.meal);
    a.meal = 0;
    a.state = ST_SWIM;
    e.eaten[SEAL] = (e.eaten[SEAL] as number) + 1;
  }
  const feeding = e.act[SEAL] === ACT_FEED;
  // A cow near her time keeps to the beach, so that her pup is born on it.
  const due = a.dueAt > 0 && a.dueAt - now < NEAR_TIME;
  const want = a.fare === FARE_FISH ? FED : feeding && !due ? PECKISH : STARVING;
  if (a.hunger > want || a.meal > 0) {
    a.fare = FARE_FISH;
    a.why = a.hunger > STARVING ? WHY_STARVING : feeding ? WHY_HABIT : WHY_HUNGRY;
    fish(e, a, wet);
    return;
  }
  a.fare = FARE_NONE;
  if (feeding && !due) {
    a.why = WHY_FED;
    if (wet) loaf(e, a);
    else toSea(e, a, false);
    return;
  }
  a.why = due ? WHY_BREED : WHY_DAY;
  if (wet) haulOut(e, a);
  else lie(e, a);
}

/** The first of the colony to see someone gives the alarm, and the rest take it up within a moment. */
function raise(e: Eco, a: Animal, x: number, z: number): void {
  const g = a.group;
  const fresh = e.now >= g.alarmUntil;
  g.alarmUntil = e.now + WATCH;
  g.alarmX = x;
  g.alarmZ = z;
  if (!fresh) return;
  for (const m of g.members) if (m !== a) m.nextThink = Math.min(m.nextThink, e.tick + 1 + e.rng.int(10));
}

/** Off from someone too close: down and away under the water, or along the surface where it is too shallow to dive. */
function away(e: Eco, a: Animal, x: number, z: number): void {
  a.state = ST_FLEE;
  a.why = WHY_PERSON;
  a.fare = FARE_NONE;
  a.landing = false;
  a.until = e.now + 6;
  const dx = a.x - x;
  const dz = a.z - z;
  const d = Math.hypot(dx, dz) || 1;
  const tx = a.x + (dx / d) * 7;
  const tz = a.z + (dz / d) * 7;
  const top = waterTop(e.world, Math.floor(tx), Math.floor(tz));
  if (top < 0) {
    // No water that way: down where it is, if it can.
    if (swimUnder(e, a, 3, DASH)) a.anim = 'dive';
    else bob(a);
  } else if (depthAt(e, Math.floor(tx), Math.floor(tz), top) >= 2) {
    swimTo(a, tx, top - 1.2, tz, DASH);
    a.anim = 'dive';
  } else paddleTo(a, tx, tz, DASH);
  wait(e, a, 1);
}

/** Out of the water while the colony is watching: up to the surface, out a little from whoever it is, and turned to them. */
function watch(e: Eco, a: Animal): void {
  const g = a.group;
  a.why = WHY_PERSON;
  a.fare = FARE_NONE;
  a.landing = false;
  if (a.state === ST_HUNT || !atSurface(e, a)) {
    a.state = ST_SWIM;
    if (a.mode !== MODE_SWIM || a.arrived || a.failed) rise(e, a);
    else wait(e, a, 1);
    return;
  }
  a.state = ST_SWIM;
  if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) {
    wait(e, a, 1);
    return;
  }
  const dx = a.x - g.alarmX;
  const dz = a.z - g.alarmZ;
  const d = Math.hypot(dx, dz) || 1;
  if (d < OFFSHORE) {
    const k = (OFFSHORE - d + 2) / d;
    const tx = a.x + dx * k;
    const tz = a.z + dz * k;
    if (waterTop(e.world, Math.floor(tx), Math.floor(tz)) >= 0) {
      paddleTo(a, tx, tz, DASH);
      wait(e, a, 1);
      return;
    }
  }
  bob(a);
  a.yawT = Math.atan2(g.alarmX - a.x, g.alarmZ - a.z);
  wait(e, a, 1.5);
}

/** From the sand into the sea: a slide if the water is near enough, otherwise down the beach toward it first. */
function toSea(e: Eco, a: Animal, rush: boolean): void {
  if (rush) a.why = WHY_PERSON;
  a.landing = false;
  a.state = rush ? ST_FLEE : ST_TRAVEL;
  const spot = e.spot;
  if (waterNear(e, a, TO_WATER, spot)) {
    slideTo(a, spot.x, spot.z, rush ? SLIDE_RUSH : SLIDE);
    a.anim = rush ? 'run' : 'walk';
    return;
  }
  if (a.mode === MODE_WALK && !a.arrived && !a.failed) {
    if (rush) setPace(a, a.sp.run);
    wait(e, a, rush ? 0.6 : 1.5);
    return;
  }
  const g = a.group;
  if (e.habitat.pickNear(H_SEA, g.hx, g.hz, 0, 14, e.rng, spot)) walkTo(e, a, spot.x, spot.z, rush ? a.sp.run : a.sp.walk, 1);
  wait(e, a, rush ? 0.6 : 1.5);
}

/** A bout of fishing: out to the colony's fishing ground, then dive after dive until it has had enough. */
function fish(e: Eco, a: Animal, wet: boolean): void {
  const now = e.now;
  if (!wet) {
    toSea(e, a, false);
    return;
  }
  const body = a.group.body;
  if (!body) {
    loaf(e, a);
    return;
  }
  a.landing = false;
  if (a.state === ST_HUNT) {
    under(e, a, body);
    return;
  }
  if (!atSurface(e, a)) {
    if (a.mode !== MODE_SWIM || a.arrived || a.failed) rise(e, a);
    else wait(e, a, 1);
    return;
  }
  if (a.meal > 0) {
    // Up with a fish: it eats it at the surface.
    bob(a);
    a.state = ST_EAT;
    a.anim = 'eat';
    a.until = now + a.sp.eatTime;
    wait(e, a, a.sp.eatTime);
    return;
  }
  if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) {
    wait(e, a, 1);
    return;
  }
  if (e.habitat.bodyNear(a.x, a.z, 2) !== body) {
    // Out to the ground, a point of it the colony has not all gone to.
    e.habitat.pointIn(body, e.rng, e.spot);
    paddleTo(a, e.spot.x + e.rng.range(-0.8, 0.8), e.spot.z + e.rng.range(-0.8, 0.8), SWIM);
    a.state = ST_SWIM;
    a.until = 0;
    wait(e, a, 2);
    return;
  }
  bob(a);
  a.state = ST_SWIM;
  if (now < a.until) {
    // Getting its breath back between dives.
    wait(e, a, a.until - now);
    return;
  }
  if (swimUnder(e, a, 6, SWIM, body)) {
    a.state = ST_HUNT;
    a.anim = 'dive';
    a.until = now + e.rng.range(DIVE[0], DIVE[1]);
    a.nextHunt = now + CATCH_EVERY;
    wait(e, a, 1);
    return;
  }
  // Too shallow to dive here: on across the ground.
  e.habitat.pointIn(body, e.rng, e.spot);
  paddleTo(a, e.spot.x, e.spot.z, SWIM);
  wait(e, a, 2);
}

/** Under water on a dive: after the fish along the bottom, and up when it has one or needs breath. */
function under(e: Eco, a: Animal, body: WaterBody): void {
  const now = e.now;
  if (now >= a.nextHunt) {
    a.nextHunt = now + CATCH_EVERY;
    const plenty = body.capacity > 0 ? body.stock / body.capacity : 0;
    // Only in the colony's own water: one that has strayed out of it, or whose colony has moved on, comes up.
    if (e.habitat.bodyNear(a.x, a.z, 2) !== body) {
      rise(e, a);
      return;
    }
    if (body.stock >= PER_FISH && e.rng.chance(TAKES * plenty)) {
      body.stock -= PER_FISH;
      a.meal = a.sp.bite;
    }
  }
  if (a.meal > 0 || now >= a.until) {
    rise(e, a);
    return;
  }
  if ((a.mode !== MODE_SWIM || a.arrived || a.failed) && !swimUnder(e, a, 5, SWIM * 0.8, body)) {
    rise(e, a);
    return;
  }
  a.anim = 'dive';
  wait(e, a, 1);
}

/** At sea and fed: lying at the surface off its beach, drifting now and then. */
function loaf(e: Eco, a: Animal): void {
  const g = a.group;
  a.state = ST_SWIM;
  a.landing = false;
  if (!atSurface(e, a)) {
    if (a.mode !== MODE_SWIM || a.arrived || a.failed) rise(e, a);
    else wait(e, a, 1);
    return;
  }
  if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) {
    wait(e, a, 1.5);
    return;
  }
  const spot = e.spot;
  if (Math.hypot(a.x - g.hx, a.z - g.hz) > LOAF_NEAR && e.habitat.pickNear(H_SEA, g.hx, g.hz, 4, 14, e.rng, spot)) {
    paddleTo(a, spot.x, spot.z, SWIM);
    wait(e, a, 2);
    return;
  }
  if (e.rng.chance(0.2)) {
    const tx = a.x + e.rng.range(-3, 3);
    const tz = a.z + e.rng.range(-3, 3);
    if (waterTop(e.world, Math.floor(tx), Math.floor(tz)) === a.cy) {
      paddleTo(a, tx, tz, SWIM * 0.4);
      wait(e, a, 2);
      return;
    }
  }
  bob(a);
  a.yawT += e.rng.range(-0.5, 0.5);
  if (a.yawT > Math.PI) a.yawT -= 2 * Math.PI;
  else if (a.yawT < -Math.PI) a.yawT += 2 * Math.PI;
  wait(e, a, e.rng.range(4, 9));
}

/** Out of the water onto the beach: a place on the sand, in toward it, and the slide up. */
function haulOut(e: Eco, a: Animal): void {
  const g = a.group;
  if (!atSurface(e, a)) {
    a.state = ST_SWIM;
    if (a.mode !== MODE_SWIM || a.arrived || a.failed) rise(e, a);
    else wait(e, a, 1);
    return;
  }
  if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) {
    wait(e, a, 1);
    return;
  }
  if (!a.landing) {
    if (!haulSpot(e, a, g.hx, g.hz, BEACH, e.spot)) {
      loaf(e, a);
      return;
    }
    a.px = e.spot.x;
    a.py = e.spot.y;
    a.pz = e.spot.z;
    a.landing = true;
    a.landTries = 0;
  }
  landAt(e, a);
}

/** Toward the place on the sand it means to lie, and up onto it once near enough to slide there. */
function landAt(e: Eco, a: Animal): void {
  const d = Math.hypot(a.px - a.x, a.pz - a.z);
  if (d <= TO_WATER + 1.5 && slideClear(e, a.x, a.y, a.z, a.px, a.pz)) {
    slideTo(a, a.px, a.pz, SLIDE);
    a.state = ST_TRAVEL;
    a.anim = 'walk';
    return;
  }
  if (++a.landTries > 6) {
    // No way up there from anywhere it has tried: another place next time.
    a.landing = false;
    bob(a);
    wait(e, a, 2);
    return;
  }
  // In toward it. Over the shallows it comes up against the sand, and slides from there.
  paddleTo(a, a.px, a.pz, SWIM);
  a.state = ST_SWIM;
  wait(e, a, 1.5);
}

/** On the sand: lying turned to the sea, dozing, and now and then lifting its head to look about. */
function lie(e: Eco, a: Animal): void {
  if (a.mode === MODE_WALK && !a.arrived && !a.failed) {
    wait(e, a, 1);
    return;
  }
  if (a.landing) {
    // Just up out of the water, facing up the beach: it turns round to lie facing the sea.
    a.landing = false;
    a.yawT = a.yaw > 0 ? a.yaw - Math.PI : a.yaw + Math.PI;
  }
  if (a.mode !== MODE_STILL) halt(a);
  const doze = e.rng.chance(0.7);
  a.state = doze ? ST_SLEEP : ST_REST;
  a.anim = doze ? 'sleep' : 'idle';
  wait(e, a, doze ? e.rng.range(8, 20) : e.rng.range(3, 7));
}

/** A pup keeps to its mother: into the water after her, out after her, beside her on the sand and at the surface. */
function pup(e: Eco, a: Animal, wet: boolean): void {
  const m = a.mother as Animal;
  a.why = WHY_MOTHER;
  a.fare = FARE_NONE;
  if (m.mode === MODE_SLIDE) {
    wait(e, a, 0.5);
    return;
  }
  const hers = afloat(e, m);
  if (hers && !wet) {
    toSea(e, a, m.state === ST_FLEE || e.now < a.group.alarmUntil);
    a.why = WHY_MOTHER;
    return;
  }
  const dx = m.x - a.x;
  const dz = m.z - a.z;
  const d = Math.hypot(dx, dz) || 1;
  if (wet) {
    if (!atSurface(e, a)) {
      if (a.mode !== MODE_SWIM || a.arrived || a.failed) rise(e, a);
      else wait(e, a, 1);
      return;
    }
    if (!hers) {
      // She is out on the sand: up beside her.
      if (!a.landing) {
        a.px = m.x - (dz / d) * 0.9;
        a.pz = m.z + (dx / d) * 0.9;
        a.landing = true;
        a.landTries = 0;
      }
      if (a.mode === MODE_PADDLE && !a.arrived && !a.failed) wait(e, a, 1);
      else landAt(e, a);
      return;
    }
    a.landing = false;
    a.state = ST_FOLLOW;
    if (d > 2.2) {
      paddleTo(a, m.x - (dx / d) * 1.2, m.z - (dz / d) * 1.2, SWIM * 1.2);
      wait(e, a, 1);
      return;
    }
    bob(a);
    a.yawT = Math.atan2(dx, dz);
    wait(e, a, 1.5);
    return;
  }
  // Both on the sand: beside her, and asleep when she sleeps.
  a.landing = false;
  if (d > 1.6) {
    a.state = ST_FOLLOW;
    walkTo(e, a, m.x - (dx / d) * 0.9, m.z - (dz / d) * 0.9, a.sp.walk, 0.4);
    wait(e, a, 1.5);
    return;
  }
  if (a.mode !== MODE_STILL) halt(a);
  const asleep = m.state === ST_SLEEP;
  a.state = asleep ? ST_SLEEP : ST_FOLLOW;
  a.anim = asleep ? 'sleep' : 'idle';
  wait(e, a, 3);
}
