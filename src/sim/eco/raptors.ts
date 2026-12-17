// Hawks and owls, one bird at a time. A pair holds a country round its nest
// tree (eyrie.ts) and each bird hunts it alone: a hawk by day, soaring over
// the meadows or watching them from a tree at their edge; an owl by night,
// from a bough. It drops on what it sees in the open: a vole in the grass,
// which is not an animal of the simulation but a supply that follows the
// season as the birds' seeds do, or a rabbit or a squirrel caught away from
// its burrow or its tree. The stoop can be seen coming: quarry that sees it in
// time runs for cover, and a strike at one that has reached cover misses.

import { wait } from './brain';
import { steerTo } from './movers';
import { WHEELING, approach, circle, goPerch, groundInSight, isOwl, launch, lookout, nestSpot, onBough } from './perch';
import { ACT_SLEEP } from './species';
import type { Eco } from './state';
import { deliver, henToFeed, look, stoop } from './stoop';
import { airFloor } from './terrain';
import { SHY_FOR, keptOff } from './travel';
import {
  type Animal, MODE_FLY, ST_CHASE, ST_COURT, ST_FEED, ST_HUNT, ST_IDLE, ST_PERCH, ST_ROOST, WHY_BREED, WHY_DAY, WHY_FED, WHY_HUNGRY,
  WHY_MOTHER, WHY_NIGHT, WHY_PERSON, WHY_RAIN,
} from './types';

/** How far it sees quarry, hawk then owl: a hawk overhead sees farther. */
const SIGHT = [34, 20] as const;
/** Seconds between looks while it hunts. */
const LOOK = 1.5;
/** Below this hunger it sits and does not hunt. */
const PECKISH = 0.2;
/** Above this hunger a hen with eggs or young in the nest leaves it to hunt. */
const DESPERATE = 0.65;
/** How far a hen tied to her nest looks from it. */
const NEST_SIGHT = 24;
/** Seconds it watches from one perch before it tries another, and that a hawk soars between perches. */
const WATCH = [60, 150] as const;
const SOAR = [60, 180] as const;
/** A bird this hungry hunts through the rain. */
const RAIN_HUNGRY = 0.45;

/** A person came too near a bird that was down: it goes, and keeps away from there a while. */
function flushed(e: Eco, a: Animal): void {
  const sp = a.sp;
  a.shyX = e.px;
  a.shyZ = e.pz;
  a.shyUntil = e.now + SHY_FOR;
  if (a.state === ST_FEED) {
    // Half eaten, left for the crows.
    a.hunger = Math.max(0, a.hunger - a.meal * 0.5);
    a.meal = 0;
  }
  const away = Math.atan2(a.x - e.px, a.z - e.pz);
  const x = a.x + Math.sin(away) * 40;
  const z = a.z + Math.cos(away) * 40;
  launch(e, a, WHY_PERSON);
  if (lookout(e, a, x, z, 20)) goPerch(e, a, WHY_PERSON);
  else {
    a.state = ST_HUNT;
    a.until = e.now + 20;
    steerTo(a, x, airFloor(e.world, a.cx, a.cz) + sp.altitude, z, sp.fly);
    wait(e, a, 1);
  }
}

/** To the nest, and settle there: asleep, sheltering from the rain, or sitting on eggs and young. */
function atNest(e: Eco, a: Animal, state: number, why: number): void {
  const spot = e.spot;
  nestSpot(e, a, spot);
  const dx = spot.x - a.x;
  const dz = spot.z - a.z;
  if (a.mode === MODE_FLY || dx * dx + dz * dz > 0.25 || Math.abs(a.y - spot.y) > 1.5) {
    // A nest with people at it is no place to sleep: it roosts on a bough away from them.
    if (keptOff(e, a, spot.x, spot.z)) {
      if (onBough(e, a)) {
        a.state = state;
        a.why = why;
        a.anim = state === ST_ROOST ? 'sleep' : 'idle';
        wait(e, a, 10);
      } else if (lookout(e, a, a.x, a.z, 40)) goPerch(e, a, why);
      else {
        if (a.mode !== MODE_FLY) launch(e, a, why);
        circle(e, a);
        wait(e, a, WHEELING);
      }
      return;
    }
    a.px = spot.x;
    a.py = spot.y;
    a.pz = spot.z;
    goPerch(e, a, why);
    return;
  }
  a.state = state;
  a.why = why;
  a.anim = state === ST_ROOST ? 'sleep' : 'idle';
  wait(e, a, state === ST_ROOST ? 20 : LOOK);
}

export function thinkRaptor(e: Eco, a: Animal): void {
  const sp = a.sp;
  const now = e.now;
  if (a.state === ST_FEED) {
    if (now < a.until) {
      if (e.personNear(a.x, a.y, a.z, sp.flight)) flushed(e, a);
      else wait(e, a, Math.min(3, a.until - now));
      return;
    }
    a.hunger = Math.max(0, a.hunger - a.meal);
    a.meal = 0;
    a.state = ST_IDLE;
    a.why = WHY_FED;
  }
  if (a.state === ST_CHASE) {
    stoop(e, a);
    return;
  }
  if (a.carry > 0 && !(a.mode === MODE_FLY && a.landing)) {
    deliver(e, a);
    return;
  }
  if (a.state === ST_COURT) {
    if (now < a.until) {
      wait(e, a, a.until - now);
      return;
    }
    a.state = ST_PERCH;
  }
  if (a.mode === MODE_FLY && a.landing) {
    approach(e, a);
    return;
  }
  if (a.mode !== MODE_FLY && e.personNear(a.x, a.y, a.z, sp.flight)) {
    flushed(e, a);
    return;
  }
  const owl = isOwl(a);
  // Too young to hunt: it keeps to the nest and is fed there.
  if (a.mother) {
    atNest(e, a, e.act[sp.index] === ACT_SLEEP ? ST_ROOST : ST_PERCH, WHY_MOTHER);
    return;
  }
  if (e.act[sp.index] === ACT_SLEEP) {
    atNest(e, a, ST_ROOST, owl ? WHY_DAY : WHY_NIGHT);
    return;
  }
  const hen = henToFeed(a);
  if (e.raining && a.hunger < RAIN_HUNGRY && !hen) {
    atNest(e, a, ST_ROOST, WHY_RAIN);
    return;
  }
  // A hen with eggs or young keeps to the nest and hunts only what she can see from it, until hunger drives her off.
  if ((a.dueAt !== 0 || a.young > 0) && a.hunger < DESPERATE) {
    const spot = e.spot;
    nestSpot(e, a, spot);
    const home = a.mode !== MODE_FLY && (spot.x - a.x) * (spot.x - a.x) + (spot.z - a.z) * (spot.z - a.z) < 0.25;
    if (home && a.hunger >= PECKISH && e.now >= a.nextLook) {
      a.nextLook = e.now + LOOK;
      if (look(e, a, NEST_SIGHT)) return;
    }
    atNest(e, a, ST_PERCH, WHY_BREED);
    return;
  }
  if (a.hunger < PECKISH && !hen) {
    a.why = WHY_FED;
    if (a.mode === MODE_FLY) {
      if (lookout(e, a, a.x, a.z, 30)) goPerch(e, a, WHY_FED);
      else {
        circle(e, a);
        wait(e, a, WHEELING);
      }
      return;
    }
    if (!onBough(e, a)) {
      // Fed, and down where it ate: up to a bough to sit.
      if (lookout(e, a, a.x, a.z, 30)) goPerch(e, a, WHY_FED);
      else atNest(e, a, ST_PERCH, WHY_FED);
      return;
    }
    a.state = ST_PERCH;
    a.anim = 'idle';
    wait(e, a, 15);
    return;
  }
  hunt(e, a);
}

/** Hungry and in its hours: watching from a perch, or wheeling over the meadow. */
function hunt(e: Eco, a: Animal): void {
  const g = a.group;
  const now = e.now;
  const owl = isOwl(a);
  const sight = SIGHT[owl ? 1 : 0] as number;
  a.why = WHY_HUNGRY;
  if (a.mode === MODE_FLY) {
    if (a.state !== ST_HUNT) {
      a.state = ST_HUNT;
      a.until = now + (owl ? 8 : e.rng.range(SOAR[0], SOAR[1]));
    }
    if (now >= a.nextLook) {
      a.nextLook = now + LOOK;
      if (look(e, a, sight)) return;
      if (now >= a.until && lookout(e, a, g.ax, g.az, 30)) {
        goPerch(e, a, WHY_HUNGRY);
        return;
      }
    }
    circle(e, a);
    wait(e, a, WHEELING);
    return;
  }
  if (!onBough(e, a)) {
    // Down where it ate or missed: up again, to wheel over the meadow or to a bough over it.
    launch(e, a, WHY_HUNGRY);
    a.until = now + (owl ? 4 : e.rng.range(SOAR[0], SOAR[1]));
    circle(e, a);
    wait(e, a, WHEELING);
    return;
  }
  if (a.state !== ST_HUNT) {
    a.state = ST_HUNT;
    a.until = now + e.rng.range(WATCH[0], WATCH[1]);
  }
  a.anim = 'idle';
  if (now >= a.nextLook) {
    a.nextLook = now + LOOK;
    if (look(e, a, sight)) return;
  }
  // Too far from the ground it means to hunt, or on a bough with no grass in sight, such as at the nest in the wood.
  const far = (g.ax - a.x) * (g.ax - a.x) + (g.az - a.z) * (g.az - a.z) > 45 * 45 || !groundInSight(e, a, sight * 0.7);
  if (now >= a.until || far) {
    // On to soar a while, or to a bough over another part of the meadow.
    if (!owl && !far && e.rng.chance(0.6)) {
      launch(e, a, WHY_HUNGRY);
      a.until = now + e.rng.range(SOAR[0], SOAR[1]);
      circle(e, a);
      wait(e, a, WHEELING);
      return;
    }
    if (lookout(e, a, g.ax, g.az, 30)) {
      goPerch(e, a, WHY_HUNGRY);
      return;
    }
    // No bough to watch that ground from: it hunts it on the wing.
    launch(e, a, WHY_HUNGRY);
    a.until = now + (owl ? 30 : e.rng.range(SOAR[0], SOAR[1]));
    circle(e, a);
    wait(e, a, WHEELING);
    return;
  }
  wait(e, a, LOOK);
}
