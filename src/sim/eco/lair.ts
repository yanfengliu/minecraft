// Where bears live. Each has a den of its own, dug into a bank in the woods or
// on the high ground as far from people as the country allows, and a she-bear
// shares hers with her cubs until they are weaned and the spring comes. Bears
// are few and live far apart, so a she-bear ready in the summer is found by a
// he-bear from far off.

import { IS_LEAVES, IS_LOG } from '../../world/blocks';
import { wait } from './brain';
import { H_HIGH, H_WOOD, type Spot } from './habitat';
import { walkTo } from './motion';
import { addGroup, changeGroup, closeGroup, conceive, readyFemale, readyMale } from './population';
import { BEAR, SPECIES, type Species } from './species';
import type { Eco } from './state';
import { type Animal, type Group, ST_DEN } from './types';

/** How far a he-bear will come to a she-bear in season. */
const MATE_REACH = 400;
/** How far from its mother's den a young bear digs its own. */
const LAIR_NEAR = 40;
const LAIR_FAR = 220;
/** A den is dug into ground that rises at least this much beside it, and such a bank counts for this much distance. */
const BANK = 2;
const BANK_WORTH = 60;
/** Distance from people's ground beyond which one place is as remote as another. */
const REMOTE = 250;
/** Scratch for a site under consideration. */
const SITE: Spot = { x: 0, y: 0, z: 0 };

/** How far the ground rises beside a column: the most among the eight columns two blocks off, trees not counted. */
function bankBeside(e: Eco, x: number, z: number, y: number): number {
  const w = e.world;
  let rise = 0;
  for (let dz = -2; dz <= 2; dz += 2) {
    for (let dx = -2; dx <= 2; dx += 2) {
      if (dx === 0 && dz === 0) continue;
      const top = w.height(x + dx, z + dz);
      const ground = w.get(x + dx, top - 1, z + dz);
      if (IS_LEAVES[ground] || IS_LOG[ground]) continue;
      if (top - y > rise) rise = top - y;
    }
  }
  return rise;
}

/** Whether the ground a bear lies on in its den, its column and the eight round it, is all at one height. */
export function denLevel(e: Eco, cx: number, cz: number, y: number): boolean {
  const map = e.trails.map;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) if (map.levelAt(cx + dx, cz + dz) !== y) return false;
  }
  return true;
}

/**
 * How good a place for a den a spot is, or -1 where none could be dug: off
 * the ground people keep, on level ground in open country a bear can walk out
 * of, far from the other bears' dens and from people, and best of all into the
 * side of a bank.
 */
function lairWorth(e: Eco, x: number, z: number, own: Group | null): number {
  const h = e.habitat;
  const map = e.trails.map;
  if (h.inAvoid(x, z) || !h.inWorld(x, z, 8)) return -1;
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  const y = map.levelAt(cx, cz);
  // In a notch a step deep, a bear lying across the step was half in the ground, and its cubs beside it in it.
  if (y === 0 || !map.roomy(cx, cz) || !denLevel(e, cx, cz, y)) return -1;
  let near = Infinity;
  for (const g of e.groups) {
    if (g.gone || g === own || g.sp.index !== BEAR || g.members.length === 0) continue;
    near = Math.min(near, Math.hypot(g.hx - x, g.hz - z));
  }
  let people = REMOTE;
  for (const area of h.avoid) people = Math.min(people, Math.hypot(area.x - x, area.z - z) - area.radius);
  const apart = (SPECIES[BEAR] as Species).apart;
  return Math.min(near, apart) + Math.max(0, people) * 0.5 + (bankBeside(e, cx, cz, y) >= BANK ? BANK_WORTH : 0);
}

/**
 * The best place for a den that a few tries turn up: within `rMin`..`rMax` of
 * (x, z), or anywhere in the country when `rMax` is 0. Leaves it in `out`, at
 * the height a walker stands there, and returns false when none was found.
 */
export function lairSite(e: Eco, x: number, z: number, rMin: number, rMax: number, own: Group | null, out: Spot): boolean {
  const h = e.habitat;
  const s = SITE;
  let best = -1;
  for (let t = 0; t < 48; t++) {
    const cls = t % 3 === 2 ? H_HIGH : H_WOOD;
    if (rMax > 0 ? !h.pickNear(cls, x, z, rMin, rMax, e.rng, s, 4) : !h.pick(cls, e.rng, s)) continue;
    const worth = lairWorth(e, s.x, s.z, own);
    if (worth <= best) continue;
    best = worth;
    out.x = s.x;
    out.y = e.trails.map.levelAt(Math.floor(s.x), Math.floor(s.z));
    out.z = s.z;
  }
  return best >= 0;
}

/** The nearest grown he-bear ready to mate, within reach of a she-bear, or null. */
function mateFor(e: Eco, f: Animal): Animal | null {
  let best: Animal | null = null;
  let bestD = MATE_REACH;
  for (const g of e.groups) {
    if (g.gone || g.sp.index !== BEAR) continue;
    for (const m of g.members) {
      if (m.female || !readyMale(e, m)) continue;
      const d = Math.hypot(m.x - f.x, m.z - f.z);
      if (d >= bestD) continue;
      bestD = d;
      best = m;
    }
  }
  return best;
}

/** The den's group logic: a she-bear in season is found by a mate, and weaned young leave for dens of their own. */
export function updateLair(e: Eco, g: Group): void {
  const sp = g.sp;
  const k = sp.index;
  g.nextUpdate = e.tick + 60 + (g.id % 16);
  if (g.members.length === 0) {
    closeGroup(e, g);
    return;
  }
  const f = readyFemale(e, g);
  if (f) {
    const m = mateFor(e, f);
    if (m) {
      conceive(e, f, m);
      walkTo(e, m, f.x + 1.2, f.z, sp.walk * 1.6, 1.5);
      wait(e, f, 1);
      wait(e, m, 1);
    }
  }
  // Nobody moves house in the winter. Out of it, the first member holds the den and a weaned youngster
  // sharing it goes to dig its own, when the country has room for another.
  if (e.season === 3) return;
  for (let i = 1; i < g.members.length; i++) {
    const m = g.members[i] as Animal;
    if (m.mother || m.state === ST_DEN || (e.groupCount[k] as number) >= (e.maxGroups[k] as number)) continue;
    if (!lairSite(e, g.hx, g.hz, LAIR_NEAR, LAIR_FAR, null, e.spot)) continue;
    const ng = addGroup(e, sp);
    ng.hx = ng.ax = ng.bx = e.spot.x;
    ng.hz = ng.az = ng.bz = e.spot.z;
    changeGroup(m, ng);
    break;
  }
}
