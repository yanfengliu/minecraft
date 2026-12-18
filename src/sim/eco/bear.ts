// The bear: a lone omnivore (a she-bear keeps her cubs with her) that lives on
// whatever the season gives: grass and herbs when it comes out of its den in
// the spring, berries and fish through the summer, mast and berries in the
// autumn. Through the autumn it eats past its fill and lays on as fat what it
// does not need; in the winter it sleeps in its den (lair.ts) and lives on
// that. A she-bear that mated in the summer has her cubs in the den, and only
// if she went in fat enough to feed them, so a lean autumn shows in the spring
// as a she-bear with no cubs. It keeps well away from people and fears no
// animal on the island.

import { standHeight } from '../../world/walk';
import { fleeFrom, followMother, wait } from './brain';
import { FARE_NONE, bearBook, feed, roam, swallow } from './bearfood';
import { WALK_OPT, footingOk, halt, placeWalker, unstick, walkTo } from './motion';
import { ACT_REST, ACT_SLEEP, BEAR } from './species';
import type { Eco } from './state';
import { travelClear, underWay } from './travel';
import {
  type Animal, MODE_STILL, MODE_WALK, ST_COURT, ST_DEN, ST_EAT, ST_FLEE, ST_FOLLOW, ST_HUNT, ST_IDLE, ST_REST, ST_SLEEP, ST_TRAVEL,
  ST_WANDER, WHY_FATTEN, WHY_FED, WHY_HABIT, WHY_HUNGRY, WHY_MOTHER, WHY_NIGHT, WHY_PERSON, WHY_STARVING, WHY_WINTER,
} from './types';

/** Hunger above which it goes looking for food, by season. In the autumn it also feeds, whatever its hunger, while it is laying on fat. */
const PECKISH = [0.3, 0.2, 0.1, 0.5];

/** Fat at which it has laid on all it can. */
const FAT_FULL = 0.95;

/** A she-bear going into her den with less fat than this loses the cubs she carries. */
export const CUB_FAT = 0.5;

/** Half the breadth of a grown bear's body, in metres. */
const HALF_BREADTH = 0.35;

/** How near the middle of its den a bear lies down in it for the winter, in metres. */
const IN_DEN = 1;

/** A person this near rouses a bear asleep in its den: it lifts its head, and settles when they have gone. */
const ROUSE = 7;

/** Hunger that wakes a bear in its den to go and find food, and below which a woken bear goes back. */
const WAKE = 0.85;
const SETTLE = 0.45;

/** Is it the time of year this bear sleeps in its den? He-bears come out first in the spring, and she-bears with cubs last. */
function denTime(e: Eco, a: Animal): boolean {
  const lag = (a.id % 4) * 0.01;
  if (e.season === 3) return e.seasonT >= lag * 1.5;
  if (e.season !== 0) return false;
  return e.seasonT < (a.young > 0 ? 0.18 : a.female ? 0.06 : 0.02) + lag;
}

export function thinkBear(e: Eco, a: Animal): void {
  const sp = a.sp;
  const now = e.now;
  a.nextThink = e.tick + sp.think + (a.id & 3);
  if (a.mother && a.mother.alive) {
    cub(e, a);
    return;
  }
  // Her cubs are born in the den or not at all: a she-bear still carrying a day after they were due has lost them.
  if (a.dueAt > 0 && now > a.dueAt + 1440 && a.state !== ST_DEN) {
    a.dueAt = 0;
    bearBook(e).lost++;
  }
  const sleepy = denTime(e, a) && a.hunger < (a.state === ST_DEN ? WAKE : SETTLE);
  if (a.state === ST_DEN) {
    if (sleepy) {
      // Asleep for the winter. Someone at the mouth of the den rouses it, but it does not get up.
      const roused = e.personNear(a.x, a.y, a.z, ROUSE);
      a.anim = roused ? 'sit' : 'sleep';
      a.why = WHY_WINTER;
      wait(e, a, roused ? 2 : 20);
      return;
    }
    a.state = ST_IDLE;
    a.anim = 'idle';
  }
  if (e.personNear(a.x, a.y, a.z, sp.flight)) {
    a.fare = FARE_NONE;
    fleeFrom(e, a, e.px, e.pz, WHY_PERSON);
    return;
  }
  if (a.state === ST_FLEE) {
    if (a.mode === MODE_WALK && now < a.until) {
      wait(e, a, 0.5);
      return;
    }
    halt(a);
    a.state = ST_IDLE;
  }
  if (a.mode === MODE_STILL && !footingOk(e, a)) unstick(e, a);
  if (a.state === ST_COURT) {
    if (now < a.until) {
      wait(e, a, Math.min(2, a.until - now));
      return;
    }
    a.state = ST_IDLE;
  }
  if (a.state === ST_EAT) {
    if (now < a.until) {
      wait(e, a, a.until - now);
      return;
    }
    swallow(e, a);
  }

  if (sleepy) {
    toDen(e, a);
    return;
  }
  const act = e.act[BEAR] as number;
  const fattening = e.season === 2 && a.fat < FAT_FULL;
  if (act === ACT_SLEEP && a.hunger < 0.8) {
    bed(e, a, true);
    return;
  }
  const peckish = PECKISH[e.season] as number;
  if (a.hunger > peckish || (fattening && act !== ACT_SLEEP)) {
    a.why = a.hunger > 0.75 ? WHY_STARVING : a.hunger > peckish ? WHY_HUNGRY : WHY_FATTEN;
    feed(e, a);
    return;
  }
  if (act === ACT_REST) {
    bed(e, a, false);
    return;
  }
  loaf(e, a);
}

/**
 * Go to its den for the winter, and lie down in the middle of it; one that
 * cannot get there sleeps where it is. (It walks all the way in: let off a
 * metre and a half short, as it once was, a bear lay down at the den's mouth
 * or beside it, as the way it came in happened to fall.)
 */
function toDen(e: Eco, a: Animal): void {
  const g = a.group;
  a.fare = FARE_NONE;
  a.hasFood = false;
  const dx = g.hx - a.x;
  const dz = g.hz - a.z;
  if (dx * dx + dz * dz > IN_DEN * IN_DEN && !(a.failed && a.state === ST_TRAVEL)) {
    if (a.state !== ST_TRAVEL || !underWay(a)) {
      a.state = ST_TRAVEL;
      a.why = WHY_WINTER;
      travelClear(e, a, g.hx, g.hz, a.sp.walk * 1.6, IN_DEN * 0.6);
    }
    wait(e, a, 4);
    return;
  }
  if (a.mode !== MODE_STILL) halt(a);
  a.state = ST_DEN;
  a.anim = 'sleep';
  a.why = WHY_WINTER;
  // The cubs she carries come only if she has the fat to feed them through the winter.
  if (a.dueAt > 0 && a.fat < CUB_FAT) {
    a.dueAt = 0;
    bearBook(e).lost++;
  }
  wait(e, a, 20);
}

/** Lie down where it is: for the night, or through the middle of the day. */
function bed(e: Eco, a: Animal, night: boolean): void {
  a.fare = FARE_NONE;
  a.hasFood = false;
  if (a.mode !== MODE_STILL) halt(a);
  a.state = night ? ST_SLEEP : ST_REST;
  a.anim = night ? 'sleep' : a.id % 3 === 0 ? 'sit' : 'idle';
  a.why = night ? WHY_NIGHT : WHY_HABIT;
  wait(e, a, night ? 15 : 8);
}

/** Fed: rest, or amble about, not far from where it is. */
function loaf(e: Eco, a: Animal): void {
  a.fare = FARE_NONE;
  a.hasFood = false;
  if (a.state === ST_WANDER && underWay(a)) {
    wait(e, a, 3);
    return;
  }
  if (e.now >= a.until) {
    a.why = WHY_FED;
    if (e.rng.chance(0.3) && roam(e, a, 20)) {
      a.state = ST_WANDER;
      a.until = e.now + 20;
    } else {
      if (a.mode !== MODE_STILL) halt(a);
      a.state = ST_REST;
      a.anim = e.rng.chance(0.35) ? 'sit' : 'idle';
      a.until = e.now + e.rng.range(10, 30);
    }
  }
  wait(e, a, Math.max(1, Math.min(8, a.until - e.now)));
}

/** A cub keeps to its mother: asleep beside her in the den, and at her heels the rest of the year. */
/**
 * Where a cub lies in the den: against its mother's flank, on one side or the
 * other by its id and a little before or behind her middle so that a litter
 * does not lie in one heap, on ground level with hers. Null if neither flank
 * has such ground (a trunk or a step beside her), when it lies where it is.
 */
export function besideHer(e: Eco, m: Animal, c: Animal): [number, number] | null {
  const off = HALF_BREADTH * (m.scale + c.scale) + 0.05;
  const along = ((c.id % 3) - 1) * 0.3 * m.scale;
  const fx = Math.sin(m.yaw);
  const fz = Math.cos(m.yaw);
  for (const side of c.id & 1 ? [1, -1] : [-1, 1]) {
    const x = m.x + fz * side * off + fx * along;
    const z = m.z - fx * side * off + fz * along;
    const h = standHeight(e.world, Math.floor(x), m.cy, Math.floor(z), WALK_OPT);
    if (h === h && Math.abs(h - m.gy) < 0.3) return [x, z];
  }
  return null;
}

function cub(e: Eco, a: Animal): void {
  const m = a.mother as Animal;
  if (m.state === ST_DEN) {
    const spot = besideHer(e, m, a);
    if (a.state !== ST_DEN) {
      // In after her, to its place against her.
      const [sx, sz] = spot ?? [m.x, m.z];
      if (walkTo(e, a, sx, sz, a.sp.walk, 0.2)) {
        a.state = ST_FOLLOW;
        a.why = WHY_MOTHER;
        wait(e, a, 2);
        return;
      }
    } else if (spot && Math.hypot(a.x - m.x, a.z - m.z) < 0.2) {
      // Born where she lies, and put to her flank: too small to be seen to walk there. In her place it was inside her.
      placeWalker(e, a, spot[0], m.cy, spot[1], m.gy);
    }
    if (a.mode !== MODE_STILL) halt(a);
    a.state = ST_DEN;
    a.yaw = a.yawT = m.yaw;
    a.anim = m.anim === 'sit' ? 'sit' : 'sleep';
    a.why = WHY_WINTER;
    wait(e, a, 10);
    return;
  }
  if (a.state === ST_DEN) {
    a.state = ST_IDLE;
    a.anim = 'idle';
  }
  followMother(e, a);
  // Where she feeds it noses about beside her.
  if (a.state === ST_FOLLOW && a.mode === MODE_STILL && (m.state === ST_EAT || m.state === ST_HUNT)) a.anim = 'eat';
}
