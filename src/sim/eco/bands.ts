// Herds of deer, warrens of rabbits and sounders of boar, as groups. A group
// decides by the hour, the weather and how hungry its members are whether it
// is feeding, lying up, asleep or sheltering, and where: deer range over the
// meadow and lie up in the nearest wood, boar keep to their home wood and its
// edge, and rabbits never leave their warren but graze farther from it as the
// grass nearby is eaten down. Groups pair their members off in season, divide
// when they grow too large and merge when they shrink too small.

import { standHeight } from '../../world/walk';
import { wait } from './brain';
import { hasTree, treeFoot } from './climbing';
import { H_MEADOW, H_WOOD, STRIDE } from './habitat';
import { WALK_OPT, halt, walkTo } from './motion';
import { addGroup, changeGroup, closeGroup, isAdult, pairUp } from './population';
import { ACT_FEED, ACT_REST, BOAR, GT_BAND, GT_PACK, GT_WARREN } from './species';
import type { Eco } from './state';
import { FOOD } from './terrain';
import { type Animal, GM_ALARM, GM_FEED, GM_REST, GM_SHELTER, GM_SLEEP, type Group, ST_COURT } from './types';

/** A warren's rabbits graze this near home while the grass lasts, and this far when it does not. */
const RANGE_MIN = 10;
const RANGE_MAX = 34;
/** Mean hunger at which a group feeds whatever the hour. */
const GROUP_HUNGRY = 0.62;
/** Warrens are founded at least this far apart. */
const WARREN_SPACING = 26;
/** Mouthfuls of mast the forest floor carries per square block of woodland. */
const MAST_DENSITY = 0.05;
/** Growth rate per day of that store, by season: it falls in autumn. */
const MAST_GROWTH = [0.5, 0.6, 1.2, 0.2];
/** Mean hunger at which a herd of the high ground looks to the meadows below it, however its own ground stands. */
const COMES_DOWN = 0.45;
/**
 * What its own kind of ground is worth to such a herd, in cells of forage out
 * of the dozen glanced at: it feeds below only where there is this much more
 * to eat. With no more than `BARE` cells of forage on the best of its own
 * ground it looks below as soon as it is `PECKISH`; until then it stays up,
 * with nothing to go down for.
 */
const OWN_GROUND = 1.5;
const BARE = 1;
const PECKISH = 0.2;
/** How far a herd that has fed below the high ground will go to lie up on it. */
const BACK_UP = 160;
/** A herd keeps this far from where wolves den, while the country leaves it anywhere else to go. */
const DEN_BERTH = 32;

/** True within a wide berth of a den of wolves. */
function byDen(e: Eco, x: number, z: number): boolean {
  for (const o of e.groups) {
    if (o.gone || o.sp.groupType !== GT_PACK) continue;
    const dx = o.hx - x;
    const dz = o.hz - z;
    if (dx * dx + dz * dz < DEN_BERTH * DEN_BERTH) return true;
  }
  return false;
}

/** How much mast the woodland now standing can carry. Fell the woods and the boar go hungry. */
export function mastCapacity(e: Eco): number {
  return Math.max(1, (e.habitat.total[H_WOOD] as number) * STRIDE * STRIDE * MAST_DENSITY);
}

/**
 * Once an hour: the woods' store of mast, which the boar root through, grows
 * back toward what the woods can carry. It is a number, not blocks: acorns and
 * roots are too small to be voxels.
 */
export function tendMast(e: Eco): void {
  e.mastCap = mastCapacity(e);
  e.mast += ((MAST_GROWTH[e.season] as number) / 24) * e.mast * (1 - e.mast / e.mastCap) + 0.002 * e.mastCap;
  if (e.mast > e.mastCap) e.mast = e.mastCap;
}

export function updateBand(e: Eco, g: Group): void {
  const sp = g.sp;
  const now = e.now;
  const n = g.members.length;
  g.nextUpdate = e.tick + 40 + (g.id % 16);
  if (n === 0) {
    closeGroup(e, g);
    return;
  }
  let mx = 0;
  let mz = 0;
  let hunger = 0;
  for (const m of g.members) {
    mx += m.x;
    mz += m.z;
    hunger += m.hunger;
  }
  g.mx = mx / n;
  g.mz = mz / n;
  g.hunger = hunger / n;

  const act = e.act[sp.index] as number;
  let mode: number;
  if (now < g.alarmUntil) mode = GM_ALARM;
  else if (e.raining && g.hunger < 0.7) mode = GM_SHELTER;
  else if (act === ACT_FEED || g.hunger > GROUP_HUNGRY) mode = GM_FEED;
  // A herd that stops feeding while the sun is still up lies awake on its tops until dark.
  else mode = act === ACT_REST || (sp.habit[3] < 0 && !e.night) ? GM_REST : GM_SLEEP;
  if (mode !== g.mode) {
    g.mode = mode;
    // Wake the members to the change, a few ticks apart so they do not move as one.
    for (const m of g.members) if (m.nextThink > e.tick + 12) m.nextThink = e.tick + 1 + (m.id % 12);
  }

  if (sp.groupType === GT_WARREN) {
    // The warren is where rabbits feed from and where they rest; only how far they range changes.
    if (g.misses > n * 2) {
      g.range = Math.min(RANGE_MAX, g.range + 4);
      g.misses = 0;
    }
    if (g.rangeDay !== e.day) {
      g.rangeDay = e.day;
      g.range = Math.max(RANGE_MIN, g.range - 8);
      // A drey whose tree has been felled moves to the nearest one standing.
      if (sp.climbs && !hasTree(e, g.hx, g.hz) && treeFoot(e, g.hx, g.hz, 24, e.spot)) {
        g.hx = g.ax = g.bx = e.spot.x;
        g.hz = g.az = g.bz = e.spot.z;
      }
    }
  } else {
    if (mode === GM_FEED && (!g.hasFeed || g.misses > n * 3 || now > g.feedUntil)) pickFeed(e, g);
    if ((mode === GM_REST || mode === GM_SLEEP || mode === GM_SHELTER) && (!g.hasCover || g.coverDay !== e.day)) pickCover(e, g);
  }

  const pair = pairUp(e, g);
  if (pair) {
    // He comes over to her and she waits for him; either one that is down the burrow stays as it is.
    const [f, m] = pair;
    if (f.state === ST_COURT) {
      halt(f);
      f.anim = 'idle';
      wait(e, f, 1);
    }
    if (m.state === ST_COURT) {
      walkTo(e, m, f.x + 0.8, f.z, sp.walk * 1.5, 1.2);
      wait(e, m, 1);
    }
  }
  if (now >= g.nextSplit) {
    if (n >= sp.groupMax) split(e, g);
    else if (n < sp.groupMin) merge(e, g);
  }
}

/** A rough measure of how much there is to eat around a spot: glances at a dozen cells of ground there. */
function forageNear(e: Eco, x: number, z: number, diet: number): number {
  const w = e.world;
  let n = 0;
  for (let i = 0; i < 12; i++) {
    const px = Math.floor(x + e.rng.range(-7, 7));
    const pz = Math.floor(z + e.rng.range(-7, 7));
    if ((FOOD[w.get(px, w.height(px, pz), pz)] as number) & diet) n++;
  }
  return n;
}

/**
 * Choose where a herd or sounder feeds next: of a few reachable places, the
 * one with the most to eat. A herd that picked blindly would starve on a bare
 * patch with forage standing a minute's walk away.
 */
function pickFeed(e: Eco, g: Group): void {
  const h = e.habitat;
  const spot = e.spot;
  const sp = g.sp;
  const boar = sp.index === BOAR;
  // While the forest floor has mast in it, boar mostly root in their home wood.
  const rooting = boar && e.mast > e.mastCap * 0.2 && e.rng.chance(0.6);
  const upland = sp.feeds !== H_MEADOW;
  let best = -1;
  for (let t = 0; t < 7; t++) {
    // Boar keep to their home wood and its edge; deer range over the meadow, farther if they must. Ibex keep to
    // the high ground while there is anything on it to eat, and look to the meadows below when there is not, or
    // when they are hungry: they go down where there is enough more to eat to be worth leaving the heights for.
    const below = upland && t >= 4 && g.hunger > (best <= BARE + OWN_GROUND ? PECKISH : COMES_DOWN);
    const ok = boar
      ? rooting ? h.pickNear(H_WOOD, g.hx, g.hz, 0, 30, e.rng, spot) : h.pickNear(H_MEADOW, g.hx, g.hz, 8, 55, e.rng, spot)
      : h.pickNear(below ? H_MEADOW : sp.feeds, g.mx, g.mz, 8, t < 4 ? 60 : 110, e.rng, spot);
    if (!ok || h.inAvoid(spot.x, spot.z) || h.crossesWater(g.mx, g.mz, spot.x, spot.z)) continue;
    if (e.personNear(spot.x, spot.y, spot.z, 24) || (t < 5 && byDen(e, spot.x, spot.z))) continue;
    const score = rooting ? 0 : forageNear(e, spot.x, spot.z, sp.diet) + (upland && !below ? OWN_GROUND : 0);
    if (score <= best) continue;
    best = score;
    g.ax = spot.x;
    g.az = spot.z;
    if (rooting) break;
  }
  g.hasFeed = true;
  g.feedUntil = e.now + e.rng.range(100, 220);
  g.misses = 0;
}

/** Seconds after an alarm for which a herd keeps away from where it was frightened, and how far away. */
const SHY_FOR = 180;
const SHY = 45;

function pickCover(e: Eco, g: Group): void {
  const h = e.habitat;
  const spot = e.spot;
  const boar = g.sp.index === BOAR;
  const cover = g.sp.cover;
  // With no cover in reach the group lies up where it is, in the open.
  g.bx = g.mx;
  g.bz = g.mz;
  if (e.now < g.alarmUntil + SHY_FOR) {
    // Flushed from its bed, a herd does not walk back to it: it beds down in other cover, well away from what
    // frightened it, or failing that where its flight has brought it.
    let found = false;
    for (let t = 0; t < 6 && !found; t++) {
      if (!h.pickNear(cover, g.mx, g.mz, 0, 90, e.rng, spot)) break;
      const dx = spot.x - g.alarmX;
      const dz = spot.z - g.alarmZ;
      if (dx * dx + dz * dz < SHY * SHY || h.crossesWater(g.mx, g.mz, spot.x, spot.z) || h.inAvoid(spot.x, spot.z)) continue;
      g.bx = spot.x;
      g.bz = spot.z;
      found = true;
    }
    // Ibex do not stay below where a flight has left them: they go back up to the nearest of the heights.
    if (!found && g.sp.crags && h.nearest(cover, g.mx, g.mz, BACK_UP, spot) && !h.crossesWater(g.mx, g.mz, spot.x, spot.z)) {
      g.bx = spot.x;
      g.bz = spot.z;
    }
  } else if (cover !== H_WOOD) {
    // Ibex bed down on the tops: of a few places on the high ground round them, the highest. A herd that has been
    // feeding below goes back up to the nearest of it, however far it has strayed.
    let top = -1;
    for (let t = 0; t < 4; t++) {
      if (!h.pickNear(cover, g.mx, g.mz, 0, 50, e.rng, spot) || spot.y <= top) continue;
      if (h.crossesWater(g.mx, g.mz, spot.x, spot.z) || h.inAvoid(spot.x, spot.z) || (t < 3 && byDen(e, spot.x, spot.z))) continue;
      top = spot.y;
      g.bx = spot.x;
      g.bz = spot.z;
    }
    if (top < 0 && h.nearest(cover, g.mx, g.mz, BACK_UP, spot) && !h.crossesWater(g.mx, g.mz, spot.x, spot.z)) {
      g.bx = spot.x;
      g.bz = spot.z;
    }
  } else if (h.nearest(H_WOOD, boar ? g.hx : g.mx, boar ? g.hz : g.mz, 110, spot) && !h.crossesWater(g.mx, g.mz, spot.x, spot.z)) {
    g.bx = spot.x;
    g.bz = spot.z;
    // A little way in from the edge, and somewhere different each day.
    if (h.pickNear(H_WOOD, g.bx, g.bz, 0, 16, e.rng, spot) && !h.crossesWater(g.mx, g.mz, spot.x, spot.z) && !h.inAvoid(spot.x, spot.z)) {
      g.bx = spot.x;
      g.bz = spot.z;
    }
  }
  g.hasCover = true;
  g.coverDay = e.day;
}

/** True when a walker could stand at this spot from the habitat map. */
function standable(e: Eco, x: number, y: number, z: number): boolean {
  const s = standHeight(e.world, Math.floor(x), y, Math.floor(z), WALK_OPT);
  return s === s;
}

/** A full group divides: some of its members leave to live elsewhere, if there is room for another group. */
function split(e: Eco, g: Group): void {
  const sp = g.sp;
  const k = sp.index;
  g.nextSplit = e.now + 60;
  if ((e.groupCount[k] as number) >= (e.maxGroups[k] as number)) return;
  const party = leavers(e, g);
  if (party.length < sp.groupMin) return;
  const h = e.habitat;
  const spot = e.spot;
  const warren = sp.groupType === GT_WARREN;
  let found = false;
  for (let t = 0; t < 8 && !found; t++) {
    // From where the group lives: its warren, drey or home wood, or for deer and ibex, who have none, where the herd is now.
    const roams = !warren && k !== BOAR;
    if (!h.pickNear(sp.home[0] as number, roams ? g.mx : g.hx, roams ? g.mz : g.hz, 30, 110, e.rng, spot)) continue;
    if (h.inAvoid(spot.x, spot.z) || h.crossesWater(g.mx, g.mz, spot.x, spot.z)) continue;
    // A drey is the foot of a tree; anything else needs only ground to stand on.
    if (sp.climbs ? !treeFoot(e, spot.x, spot.z, 6, spot) : !standable(e, spot.x, spot.y, spot.z)) continue;
    found = true;
    if (!warren) break;
    const spacing = Math.min(WARREN_SPACING, sp.apart);
    for (const other of e.groups) {
      if (other.gone || other.sp !== sp) continue;
      const dx = other.hx - spot.x;
      const dz = other.hz - spot.z;
      if (dx * dx + dz * dz < spacing * spacing) found = false;
    }
  }
  if (!found) return;
  const ng = addGroup(e, sp);
  ng.hx = ng.ax = ng.bx = ng.mx = spot.x;
  ng.hz = ng.az = ng.bz = ng.mz = spot.z;
  ng.hasFeed = true;
  ng.feedUntil = e.now + 240;
  ng.mode = g.mode;
  ng.nextSplit = e.now + 600;
  for (const m of party) changeGroup(m, ng);
}

/**
 * Who goes when a group divides: about half of it, from those free to go (not
 * carrying, nursing or at heel). From a herd or sounder a grown female goes,
 * and a grown male when there is one to spare, with the half-grown and more
 * of the grown turn and turn about; the group they leave keeps a grown animal
 * of each sex if it had one. Taken in the order they happened to stand in,
 * the leavers were often the males alone, and neither half bred again. With
 * no grown female free to go, the herd waits until its young are weaned.
 */
function leavers(e: Eco, g: Group): Animal[] {
  const want = Math.floor(g.members.length / 2);
  const free = g.members.filter((m) => !m.mother && m.young === 0 && m.dueAt === 0);
  if (g.sp.groupType !== GT_BAND) return free.slice(0, want);
  const lists: Animal[][] = [[], [], []];
  const grown = [0, 0];
  for (const m of g.members) {
    if (m.mother || !isAdult(m, e.now)) continue;
    grown[m.female ? 0 : 1]++;
  }
  for (const m of free) (lists[!isAdult(m, e.now) ? 2 : m.female ? 0 : 1] as Animal[]).push(m);
  // One grown animal of each sex stays behind.
  const most = [(grown[0] as number) - 1, (grown[1] as number) - 1, Infinity];
  const out: Animal[] = [];
  if ((lists[0] as Animal[]).length === 0 || (most[0] as number) < 1) return out;
  const taken = [0, 0, 0];
  for (let any = true; any && out.length < want; ) {
    any = false;
    for (let c = 0; c < 3 && out.length < want; c++) {
      const list = lists[c] as Animal[];
      const t = taken[c] as number;
      if (t >= list.length || t >= (most[c] as number)) continue;
      out.push(list[t] as Animal);
      taken[c] = t + 1;
      any = true;
    }
  }
  return out;
}

/** A group too small to last joins the nearest other of its kind that has room. */
function merge(e: Eco, g: Group): void {
  const sp = g.sp;
  g.nextSplit = e.now + 120;
  let best: Group | null = null;
  let bestD = 200 * 200;
  for (const other of e.groups) {
    if (other === g || other.gone || other.sp !== sp || other.members.length + g.members.length > sp.groupMax) continue;
    if (other.members.length === 0) continue;
    const dx = other.mx - g.mx;
    const dz = other.mz - g.mz;
    const d = dx * dx + dz * dz;
    if (d < bestD && !e.habitat.crossesWater(g.mx, g.mz, other.mx, other.mz)) {
      bestD = d;
      best = other;
    }
  }
  if (!best) return;
  for (const m of g.members) {
    m.group = best;
    best.members.push(m);
  }
  g.members.length = 0;
  closeGroup(e, g);
}
