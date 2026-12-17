// Deer, ibex, rabbits, squirrels and boar, one animal at a time: the animals
// that live on plants. Where its group is feeding or lying up is decided for
// the group as a whole (bands.ts); here each member walks there, finds its own
// mouthfuls and eats them out of the world, runs from danger, and rests.
// Rabbits differ in having a burrow they bolt to, and squirrels a tree
// (climbing.ts); boar and squirrels in turning over the forest floor for what
// the trees have dropped.

import { B } from '../../world/blocks';
import { standCellNear } from '../../world/walk';
import { alarmGroup, eatFood, findFood, fleeFrom, followMother, passOver, runSpeed, wait } from './brain';
import { comeDown, goUp, treeFoot } from './climbing';
import type { Spot } from './habitat';
import { WALK_OPT, footingOk, halt, unstick, walkTo } from './motion';
import { changeGroup, courting, readyMale, suitFailed } from './population';
import { H_MEADOW } from './country';
import { GT_WARREN } from './species';
import type { Eco } from './state';
import { travelClear, travelTo, underWay } from './travel';
import {
  type Animal, GM_ALARM, GM_FEED, GM_SHELTER, GM_SLEEP, type Group, MODE_CLIMB, MODE_STILL, MODE_WALK, ST_COURT, ST_EAT, ST_FLEE, ST_HIDE,
  ST_IDLE, ST_REST, ST_SEEK, ST_SLEEP, ST_TRAVEL, ST_WANDER, WHY_BAND, WHY_BREED, WHY_DAY, WHY_FED, WHY_HABIT, WHY_HUNGRY, WHY_MOTHER,
  WHY_NIGHT, WHY_NONE, WHY_PERSON, WHY_RAIN, WHY_STARVING,
} from './types';

/** How far from where the group is feeding a member will graze. */
const FEED_RANGE = 14;
/** How near the lying-up place counts as being there. */
const COVER_RANGE = 7;
/** Below this hunger an animal does not bother to eat. */
const PECKISH = 0.12;
/** Above this it is starving, and feeds whatever the hour and wherever it is, until its hunger is down to `FED_ENOUGH`. */
const STARVING = 0.85;
const FED_ENOUGH = 0.5;
/**
 * Seconds between thoughts for an animal that is asleep, resting or in its
 * burrow, and for one that is walking somewhere. They can be long because
 * nothing depends on them: arriving, a change of plan by the group, a hunter
 * and a person coming near each wake the animal themselves.
 */
const LONG_NAP = 10;
const ON_THE_WAY = 4;
/** How far an animal caught in the open by rain will look for a tree to stand under. */
const SHELTER_REACH = 6;
/** How near the group that sent for him a male counts as having come to it. */
const SUIT_NEAR = 24;

/** Where a rabbit sits in its warren: all in the home cell, a little apart. */
function seatX(a: Animal): number {
  return a.group.hx + ((a.id % 3) - 1) * 0.3;
}
function seatZ(a: Animal): number {
  return a.group.hz + ((Math.floor(a.id / 3) % 3) - 1) * 0.3;
}

function enterBurrow(e: Eco, a: Animal, seconds: number): void {
  if (a.mode !== MODE_STILL) halt(a);
  a.state = ST_HIDE;
  a.until = e.now + seconds;
  a.anim = 'idle';
  // A squirrel's burrow is its tree: it is seen going up, and is gone from sight at the top.
  if (!a.sp.climbs || !goUp(e, a)) a.hidden = true;
  wait(e, a, Math.max(1, Math.min(seconds, LONG_NAP)));
}

/** True when what is under an animal's feet is ground that mast lies on: leaf litter, or for a squirrel anywhere under a crown. */
function onMast(e: Eco, a: Animal): boolean {
  const w = e.world;
  return w.get(a.cx, a.cy - 1, a.cz) === B.forest_floor || (a.sp.climbs && w.height(a.cx, a.cz) > a.cy + 1);
}

/** How far a squirrel dashes for a tree that is not its own. */
const DASH = 8;
/** Scratch for the trunk it dashes for. */
const REFUGE: Spot = { x: 0, y: 0, z: 0 };

/** Take fright: rabbits bolt for the warren, squirrels up the nearest tree, the rest run straight away from the danger. */
function bolt(e: Eco, a: Animal, fx: number, fz: number, why: number): void {
  if (a.sp.groupType !== GT_WARREN) {
    fleeFrom(e, a, fx, fz, why);
    return;
  }
  a.state = ST_FLEE;
  a.why = why;
  a.until = e.now + 10;
  a.hasFood = false;
  let tx = seatX(a);
  let tz = seatZ(a);
  // A squirrel goes up the nearest trunk, not across the open to its own: that run is what the fox and the hawk wait
  // for. Not one that takes it towards what frightened it.
  if (a.sp.climbs && treeFoot(e, a.x, a.z, DASH, REFUGE)) {
    const closer = Math.hypot(REFUGE.x - a.x, REFUGE.z - a.z) < Math.hypot(tx - a.x, tz - a.z);
    const away = Math.hypot(REFUGE.x - fx, REFUGE.z - fz) > Math.hypot(a.x - fx, a.z - fz) - 1;
    if (closer && away) {
      tx = REFUGE.x;
      tz = REFUGE.z;
    }
  }
  if (walkTo(e, a, tx, tz, runSpeed(e, a), 0.7)) wait(e, a, 0.6);
  else if (a.arrived) enterBurrow(e, a, e.rng.range(10, 22));
  else fleeFrom(e, a, fx, fz, why);
}

export function thinkGrazer(e: Eco, a: Animal): void {
  const sp = a.sp;
  const g = a.group;
  const now = e.now;
  a.nextThink = e.tick + sp.think + (a.id & 3);
  // On the bark, going up or coming down: there is nothing to decide until it is off it.
  if (a.mode === MODE_CLIMB) return;

  // A burrow is safe: nothing reaches a rabbit there, and it stays until all is quiet and it is time to feed.
  if (a.state === ST_HIDE) {
    if (e.personNear(a.x, a.y, a.z, sp.flight)) a.until = Math.max(a.until, now + 8);
    // A kit stays down as long as its mother does.
    const below = a.mother !== null && a.mother.state === ST_HIDE;
    if (now < a.until || a.alarmUntil > now || g.mode !== GM_FEED || below) {
      a.anim = g.mode === GM_SLEEP ? 'sleep' : 'idle';
      if (now >= a.until && a.alarmUntil <= now) {
        a.why = g.mode === GM_SLEEP ? WHY_NIGHT : g.mode === GM_SHELTER ? WHY_RAIN : g.mode === GM_FEED ? WHY_MOTHER : WHY_DAY;
      }
      // The warren coming out wakes its members; only a kit waiting on its mother has to keep looking.
      wait(e, a, now < a.until ? Math.min(a.until - now + 0.2, LONG_NAP) : below && g.mode === GM_FEED ? 3 : LONG_NAP);
      return;
    }
    a.state = ST_IDLE;
    // A squirrel comes down the trunk it went up; with no trunk left, it is simply out.
    if (sp.climbs && comeDown(e, a)) return;
    a.hidden = false;
  }

  // --- danger comes before everything ---
  if (e.personNear(a.x, a.y, a.z, sp.flight)) {
    alarmGroup(e, g, e.px, e.pz, WHY_PERSON);
    if (a.state === ST_FLEE && a.mode === MODE_WALK) {
      a.until = Math.max(a.until, now + 3);
      wait(e, a, 0.6);
    } else bolt(e, a, e.px, e.pz, WHY_PERSON);
    return;
  }
  if (a.alarmUntil > now) {
    if (a.state !== ST_FLEE || a.mode !== MODE_WALK) bolt(e, a, a.alarmX, a.alarmZ, a.alarmWhy);
    else wait(e, a, 0.5);
    return;
  }
  if (a.state === ST_FLEE) {
    if (a.mode === MODE_WALK && now < a.until) {
      wait(e, a, 0.5);
      return;
    }
    if (sp.groupType === GT_WARREN && a.arrived) {
      enterBurrow(e, a, e.rng.range(10, 22));
      return;
    }
    // Far enough: stop, look back, get its breath.
    halt(a);
    a.state = ST_IDLE;
    a.anim = 'idle';
    a.until = now + 2;
    wait(e, a, 2);
    return;
  }

  // A youngster keeps to its mother. A rabbit kit goes down the burrow on its own when the warren is in, and
  // after its mother when she has gone to ground: it does not sit at the mouth of the burrow waiting for her.
  if (a.mother && sp.groupType === GT_WARREN && a.mother.state === ST_HIDE) {
    layUp(e, a, g, WHY_MOTHER);
    return;
  }
  if (a.mother && (sp.groupType !== GT_WARREN || g.mode === GM_FEED) && followMother(e, a)) return;

  if (a.state === ST_EAT) {
    if (now < a.until) {
      wait(e, a, a.until - now);
      return;
    }
    if (a.hasFood) eatFood(e, a);
    else if (sp.mast > 0 && e.mast > 0 && e.rng.float() < e.mast / e.mastCap) {
      // What a boar or a squirrel turns up from the forest floor comes out of the woods' store of mast.
      e.mast -= sp.mast;
      a.hunger = Math.max(0, a.hunger - sp.bite);
      e.eaten[sp.index] = (e.eaten[sp.index] as number) + 1;
    }
    a.state = ST_IDLE;
    a.anim = 'idle';
  }
  if (a.state === ST_COURT) {
    if (now < a.until) {
      wait(e, a, Math.min(2, a.until - now));
      return;
    }
    a.state = ST_IDLE;
  }

  // The ground can change under an animal that is standing still: a block placed, or dug away.
  if (a.mode === MODE_STILL && !footingOk(e, a)) unstick(e, a);

  if (a.suit !== null && courtAfar(e, a)) return;

  if (g.mode === GM_FEED || a.hunger > STARVING || a.astray) feed(e, a, g);
  else if (g.mode === GM_ALARM) {
    // The herd is alert but nothing has come near this one: stand and watch.
    if (a.mode === MODE_STILL) a.anim = 'idle';
    wait(e, a, 1);
  } else layUp(e, a, g);
}

/**
 * A male sent for by a herd or sounder that has none (`sendFor` in
 * population.ts) walks to it, through the night if need be, and is one of
 * them when he gets there. Returns true while that is what he is doing.
 */
function courtAfar(e: Eco, a: Animal): boolean {
  const to = a.suit as Group;
  // Called off: they are gone, the season is over, or they have a male now.
  if (to.gone || to.members.length === 0 || !courting(a.sp, e.now) || to.members.some((m) => readyMale(e, m))) {
    a.suit = null;
    return false;
  }
  // Starving, he eats where he stands until he can travel on, as one cut off from his herd does.
  if (a.hunger > STARVING) a.astray = true;
  if (a.astray) {
    if (a.hunger >= FED_ENOUGH) return false;
    a.astray = false;
  }
  const dx = to.mx - a.x;
  const dz = to.mz - a.z;
  if (dx * dx + dz * dz < SUIT_NEAR * SUIT_NEAR) {
    changeGroup(a, to);
    wait(e, a, 1);
    return true;
  }
  if (a.state !== ST_TRAVEL || a.why !== WHY_BREED || !underWay(a)) {
    a.state = ST_TRAVEL;
    a.why = WHY_BREED;
    if (!travelTo(e, a, to.mx, to.mz, a.sp.walk * 2.4, 4) && a.failed) {
      suitFailed(e, a);
      return false;
    }
  }
  wait(e, a, underWay(a) ? ON_THE_WAY : 2);
  return true;
}

function beginEating(e: Eco, a: Animal): void {
  a.state = ST_EAT;
  a.anim = 'eat';
  a.until = e.now + a.sp.eatTime;
  if (a.hasFood) a.yawT = Math.atan2(a.foodX + 0.5 - a.x, a.foodZ + 0.5 - a.z);
  wait(e, a, a.sp.eatTime);
}

/** A random point within `r` of (x, z), left in `e.spot`. */
function scatter(e: Eco, x: number, z: number, r: number): void {
  const ang = e.rng.range(0, Math.PI * 2);
  const d = r * Math.sqrt(e.rng.float());
  e.spot.x = x + Math.sin(ang) * d;
  e.spot.z = z + Math.cos(ang) * d;
}

function feed(e: Eco, a: Animal, g: Group): void {
  const sp = a.sp;
  const now = e.now;
  const range = sp.groupType === GT_WARREN ? g.range : FEED_RANGE;
  const dx = g.ax - a.x;
  const dz = g.az - a.z;
  const d2 = dx * dx + dz * dz;
  const far = d2 > (range + 4) * (range + 4);
  // A starving animal eats what is in front of it, and goes on eating there until it has had enough to travel
  // on. One cut off from its herd by a river or a bank it cannot climb would otherwise walk up and down in
  // sight of grass until it died.
  if (!far || a.hunger < FED_ENOUGH) a.astray = false;
  else if (a.hunger > STARVING) a.astray = true;
  const alone = a.astray;
  if (far && !alone) {
    // Too far from where the group is feeding: go there first.
    if (a.state !== ST_TRAVEL || !underWay(a)) {
      scatter(e, g.ax, g.az, range * 0.6);
      a.state = ST_TRAVEL;
      a.why = WHY_BAND;
      travelClear(e, a, e.spot.x, e.spot.z, d2 > 2500 ? sp.walk * 2.4 : sp.walk * 1.5, 1.5);
      if (a.failed) g.misses += 2;
    }
    wait(e, a, underWay(a) ? ON_THE_WAY : 2);
    return;
  }
  if (a.hunger > PECKISH) {
    const why = a.hunger > STARVING ? WHY_STARVING : a.hunger > 0.5 ? WHY_HUNGRY : WHY_HABIT;
    if (a.state === ST_SEEK && a.hasFood) {
      if (a.mode === MODE_WALK) {
        wait(e, a, ON_THE_WAY);
        return;
      }
      if (a.arrived) {
        beginEating(e, a);
        return;
      }
      passOver(e, a);
    }
    if (findFood(e, a, sp.diet)) {
      a.state = ST_SEEK;
      a.why = why;
      a.hasFood = true;
      if (walkTo(e, a, a.foodX + 0.5, a.foodZ + 0.5, sp.walk, 0.9)) {
        wait(e, a, ON_THE_WAY);
        return;
      }
      if (a.arrived) {
        beginEating(e, a);
        return;
      }
      passOver(e, a);
    }
    const rooting = sp.mast > 0 && a.mode === MODE_STILL && onMast(e, a) && e.rng.chance(0.6);
    // A squirrel with mast under its feet has not come up short: its drey need range no wider.
    if (!rooting || !sp.climbs) g.misses++;
    if (rooting) {
      a.why = why;
      beginEating(e, a);
      return;
    }
    // Nothing in reach: move on and look again, round where the group feeds or, cut off from it, round where it is.
    if (a.mode !== MODE_WALK || a.state !== ST_SEEK) {
      if (alone) scatter(e, a.x, a.z, FEED_RANGE);
      // A squirrel keeps under the trees: the next place it tries is in its wood.
      else if (sp.feeds === H_MEADOW || sp.groupType !== GT_WARREN || !e.habitat.pickNear(sp.feeds, g.ax, g.az, 0, range, e.rng, e.spot, 4)) scatter(e, g.ax, g.az, range);
      a.state = ST_SEEK;
      a.why = why;
      walkTo(e, a, e.spot.x, e.spot.z, sp.walk * 1.3, 1);
    }
    return;
  }
  // Fed: stand about, with the odd stroll.
  if (a.mode === MODE_WALK) {
    wait(e, a, ON_THE_WAY);
    return;
  }
  if (now >= a.until) {
    a.why = WHY_FED;
    if (e.rng.chance(0.2)) {
      scatter(e, g.ax, g.az, range * 0.7);
      a.state = ST_WANDER;
      walkTo(e, a, e.spot.x, e.spot.z, sp.walk, 1);
      a.until = now + 4;
    } else {
      a.state = ST_IDLE;
      a.anim = 'idle';
      a.until = now + e.rng.range(6, 14);
    }
  }
  wait(e, a, a.mode === MODE_WALK ? ON_THE_WAY : Math.max(1, a.until - now));
}

/** Go to where the group lies up and rest or sleep there: for the group's reason, or for one of the animal's own. */
function layUp(e: Eco, a: Animal, g: Group, reason = WHY_NONE): void {
  const warren = a.sp.groupType === GT_WARREN;
  const why = reason !== WHY_NONE ? reason : g.mode === GM_SLEEP ? WHY_NIGHT : g.mode === GM_SHELTER ? WHY_RAIN : WHY_DAY;
  let tx: number;
  let tz: number;
  let near: number;
  if (warren) {
    tx = seatX(a);
    tz = seatZ(a);
    near = 0.8;
  } else {
    // Each member has its own place around the spot, so a herd lies in a loose group, not a heap.
    const ang = a.id * 2.4;
    const r = 1.5 + (a.id % 4);
    tx = g.bx + Math.sin(ang) * r;
    tz = g.bz + Math.cos(ang) * r;
    near = COVER_RANGE;
  }
  const dx = g.bx - a.x;
  const dz = g.bz - a.z;
  const d2 = dx * dx + dz * dz;
  // Out of the rain already, and near enough the others: stay put rather than walk back into it.
  const dry = g.mode === GM_SHELTER && !warren && a.mode === MODE_STILL && !e.world.exposed(a.cx, a.cy, a.cz);
  if (dry && d2 < (near + SHELTER_REACH + 2) * (near + SHELTER_REACH + 2)) {
    rest(e, a, g, why);
    return;
  }
  if (d2 > near * near) {
    if (a.state !== ST_TRAVEL || !underWay(a)) {
      a.state = ST_TRAVEL;
      a.why = why;
      travelClear(e, a, tx, tz, d2 > 2500 ? a.sp.walk * 2.4 : a.sp.walk * 1.5, warren ? 0.7 : 2);
      // A lying-up place that cannot be reached is no use: the group will choose another.
      if (a.failed && d2 > 400) g.hasCover = false;
      if (a.failed) {
        rest(e, a, g, why);
        return;
      }
    }
    wait(e, a, ON_THE_WAY);
    return;
  }
  if (warren) {
    a.why = why;
    enterBurrow(e, a, 0);
    return;
  }
  if (a.mode === MODE_WALK && a.state === ST_TRAVEL) {
    // Inside the lying-up place and still walking to its own spot.
    wait(e, a, ON_THE_WAY);
    return;
  }
  rest(e, a, g, why);
}

/**
 * Find the nearest cell within reach that a walker can stand in and that has
 * something overhead to keep the rain off. Leaves it in `e.spot`.
 */
function findShelter(e: Eco, a: Animal): boolean {
  const w = e.world;
  for (let ring = 1; ring <= SHELTER_REACH; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const x = a.cx + dx;
        const z = a.cz + dz;
        // One read of the heightmap rules most columns out: nothing above head height.
        if (w.height(x, z) <= a.cy + 2) continue;
        const y = standCellNear(w, x, z, a.cy, 1, WALK_OPT);
        if (y < 0 || w.exposed(x, y, z)) continue;
        e.spot.x = x + 0.5;
        e.spot.z = z + 0.5;
        return true;
      }
    }
  }
  return false;
}

function rest(e: Eco, a: Animal, g: Group, why: number): void {
  if (a.mode !== MODE_STILL) halt(a);
  // In hard rain an animal standing in the open shuffles under the nearest crown before it settles.
  if (g.mode === GM_SHELTER && e.world.exposed(a.cx, a.cy, a.cz) && findShelter(e, a)) {
    a.state = ST_TRAVEL;
    a.why = why;
    if (walkTo(e, a, e.spot.x, e.spot.z, a.sp.walk * 1.5, 0.4)) {
      wait(e, a, ON_THE_WAY);
      return;
    }
  }
  // By day they doze on and off; at night they sleep.
  const asleep = g.mode === GM_SLEEP || ((a.id + Math.floor(e.now / 90)) & 3) === 0;
  a.state = asleep ? ST_SLEEP : ST_REST;
  a.anim = asleep ? 'sleep' : 'idle';
  a.why = why;
  wait(e, a, LONG_NAP);
}
