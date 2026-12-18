// Birds that spend only part of the year on the island. Half the songbird
// flocks winter in the south: they leave at the end of the autumn and come back
// in the spring. Geese are the other way about: they breed in the north, come
// in for the winter in the second half of the autumn and go back in the spring.
// A flock that is away keeps its members in `Group.absent`, each one still
// itself, and brings them back when its season comes round. Geese bring back
// the young they raised, and a goose that went north hungry raised none.

import { clamp, lerp } from '../../core/math';
import { DAYS_PER_SEASON } from '../clock';
import { takeOff } from './birds';
import { transit, wake } from './orders';
import { halt } from './motion';
import { addAnimal, bury, closeGroup, isAdult, withdraw } from './population';
import { GOOSE } from './species';
import type { Eco } from './state';
import { airFloor } from './terrain';
import { type Animal, CAUSES, DIED_AGE, DIED_HUNGER, FM_AWAY, FM_DEPART, FM_PERCH, FM_ROOST, type Group, WHY_SEASON } from './types';

/** Chance that a bird gone for the season does not come back. */
const PASSAGE_LOSS = 0.1;
/** A goose that left hungrier than this raised no young in the north. */
const WELL_FED = 0.4;
/** Day of the year, counted from the first of spring, on which the goslings hatch in the north. */
const HATCH_DAY = 7.5;

/** Geese come and go by the north edge of the map, songbirds by the south. */
export function goesNorth(k: number): boolean {
  return k === GOOSE;
}

/** True while a migratory flock of this kind should be on its way out: geese from the spring on, songbirds at the end of the autumn. */
export function leaving(e: Eco, k: number): boolean {
  if (k === GOOSE) return (e.season === 0 && e.seasonT > 0.35) || e.season === 1 || (e.season === 2 && e.seasonT < 0.45);
  return e.season === 3 || (e.season === 2 && e.seasonT > 0.55);
}

/**
 * True while a flock that is away stays away: geese until the second half of
 * the autumn, songbirds until the spring. It starts when `leaving` does, so a
 * flock put down in the world at the start is away just when one that had
 * lived there would have gone; it ends a little after `leaving` does, so a
 * flock that has come back does not turn round and go again.
 */
export function awaySeason(e: Eco, k: number): boolean {
  if (k === GOOSE) return (e.season === 0 && e.seasonT > 0.35) || e.season === 1 || (e.season === 2 && e.seasonT < 0.5);
  return e.season === 3 || (e.season === 2 && e.seasonT > 0.55);
}

/** The flock sets off, high, for the edge of the map it leaves by. */
export function depart(e: Eco, g: Group): void {
  g.mode = FM_DEPART;
  g.landing = false;
  g.ax = clamp(g.mx, 12, e.world.sx - 12);
  g.az = goesNorth(g.sp.index) ? -40 : e.world.sz + 40;
  wake(e, g);
}

/** A flock made while its kind is away for the season is away from the first: it comes in when its season comes round. */
export function sendAway(e: Eco, g: Group): void {
  const k = g.sp.index;
  for (const a of g.members) {
    halt(a);
    e.hash.remove(a);
    withdraw(e, a);
    g.absent.push(a);
  }
  e.count[k] = (e.count[k] as number) - g.members.length;
  e.awayCount[k] = (e.awayCount[k] as number) + g.members.length;
  g.members.length = 0;
  g.mode = FM_AWAY;
}

/** A flock with nobody in it: either all gone for the season, to be brought back when it comes round, or dead. */
export function away(e: Eco, g: Group): void {
  const k = g.sp.index;
  if (g.absent.length === 0) {
    closeGroup(e, g);
    return;
  }
  g.mode = FM_AWAY;
  g.nextUpdate = e.tick + 600;
  if (awaySeason(e, k)) return;
  const back: Animal[] = [];
  for (const a of g.absent) {
    e.awayCount[k] = (e.awayCount[k] as number) - 1;
    // Not all of them make it back.
    const old = e.now - a.born > a.lifespan;
    if (old || e.rng.chance(PASSAGE_LOSS)) {
      e.deaths[k] = (e.deaths[k] as number) + 1;
      const cause = old ? DIED_AGE : DIED_HUNGER;
      e.deathsBy[k * CAUSES + cause] = (e.deathsBy[k * CAUSES + cause] as number) + 1;
      a.alive = false;
      bury(e, a);
      continue;
    }
    a.slot = e.animals.length;
    e.animals.push(a);
    g.members.push(a);
    e.count[k] = (e.count[k] as number) + 1;
    back.push(a);
  }
  g.absent.length = 0;
  // Read before they are put back: how hungry each went is how well she bred.
  if (k === GOOSE) for (const a of broods(e, g, back)) back.push(a);
  for (const a of back) comeBack(e, g, a);
  if (g.members.length === 0) {
    closeGroup(e, g);
    return;
  }
  transit(e, g, g.hx, g.hz, k === GOOSE ? FM_ROOST : FM_PERCH);
  g.nextUpdate = e.tick + 10;
}

/** One bird of a flock coming back flies in over the edge of the map toward its home. */
function comeBack(e: Eco, g: Group, a: Animal): void {
  const w = e.world;
  const north = goesNorth(g.sp.index);
  a.x = clamp(g.hx + e.rng.range(-14, 14), 8, w.sx - 8);
  a.z = north ? 8 + e.rng.range(0, 6) : w.sz - 8 - e.rng.range(0, 6);
  a.cx = Math.floor(a.x);
  a.cz = Math.floor(a.z);
  a.y = airFloor(w, a.cx, a.cz) + 12 + e.rng.range(0, 6);
  a.thought = e.now;
  a.hunger = 0.35;
  a.energy = 0.6;
  e.hash.insert(a);
  takeOff(e, a);
  a.vz = north ? a.sp.fly : -a.sp.fly;
  a.why = WHY_SEASON;
}

/**
 * The goslings that come back with a flock of geese. A pair breeds in the
 * north if the goose went there fed (a hard winter on the island shows in the
 * next autumn's young), and fewer young come back the nearer the geese are to
 * what the island will hold. They hatched at the start of the summer and are
 * nearly grown. Returns the young, placed in the flock but not yet in the air.
 */
function broods(e: Eco, g: Group, back: readonly Animal[]): Animal[] {
  const sp = g.sp;
  const k = sp.index;
  let geese = 0;
  let ganders = 0;
  for (const a of back) {
    if (!isAdult(a, e.now)) continue;
    if (!a.female) ganders++;
    else if (a.hunger < WELL_FED) geese++;
  }
  const cap = e.cap[k] as number;
  const out: Animal[] = [];
  const ageDays = Math.max(1, (e.season + e.seasonT) * DAYS_PER_SEASON - HATCH_DAY);
  for (let pair = 0; pair < Math.min(geese, ganders); pair++) {
    if (!e.rng.chance(sp.fertility)) continue;
    const have = (e.count[k] as number) + (e.awayCount[k] as number);
    if (have >= cap) break;
    const crowd = cap > 0 ? have / cap : 1;
    let n = Math.round(lerp(sp.litter[1], sp.litter[0], crowd) + e.rng.range(-0.5, 0.5));
    n = Math.min(Math.max(n, sp.litter[0]), sp.litter[1], cap - have);
    for (let i = 0; i < n; i++) out.push(addAnimal(e, sp, g, ageDays, e.rng.chance(0.5)));
    e.births[k] = (e.births[k] as number) + n;
  }
  return out;
}
