// Woodland renewing itself. A crown drops a seed now and then, which stands as
// a sapling where it has room, and a sapling that has stood its days with sky
// above it becomes a tree. Felled woodland regrows on its own soil; onto grass
// the woods may creep only a little, and never against what is built.

import { type Rng, hash32 } from '../../core/rng';
import { B, IS_LEAVES, IS_LOG, NATURAL, SHAPE, SHAPE_CROP, SOLID } from '../../world/blocks';
import { SAPLING_OF, type TreeSpecies, growTree, speciesOfSapling } from '../../world/gen/trees';
import { H_WOOD } from './habitat';
import { ALL_KINDS, FISH, FOOD_GRASS, bit } from './species';
import type { Eco } from './state';
import { FOOD } from './terrain';

/** Chance that a visited crown block drops a seed that is given a try, by season. */
const SEEDING = [0.012, 0.006, 0.012, 0];
/** How far a seed falls from the crown it came from. */
const SEED_REACH = 6;
/** Days a sapling stands before it can become a tree, and after which one that cannot grow dies. */
const SAPLING_DAYS = 3;
const SAPLING_GIVE_UP = 14;
/** Sky light a sapling needs. */
const SAPLING_LIGHT = 12;
/** Ticks between one sapling becoming a tree and the next, when several are ready in the same hour. */
const GROW_SPACING = 20;
/** How far out from the trunk, and how far up from its foot, a crown can reach: the space kept clear of buildings. */
const CROWN_REACH = 5;
const CROWN_HEIGHT = 14;
/** Woodland may spread onto grass until it covers this much more than it did at the start. */
const WOOD_GROWTH = 1.12;

const WINTER = 3;

export class Saplings {
  /** Lifetime counts, for tests and the census. */
  seeded = 0;
  treesGrown = 0;
  lost = 0;

  private readonly e: Eco;
  private readonly rng: Rng;
  /** Known saplings: packed cell to the day each was first seen. */
  private readonly known = new Map<number, number>();
  private readonly woodLimit: number;
  /** Kinds whose presence holds a sapling back from becoming a tree on top of them. */
  private readonly inTheWay = ALL_KINDS & ~bit(FISH);
  /** Saplings are being looked over, and one may yet be ready to grow. */
  private growing = false;

  /** `rng` is the plants' own stream: seeds fall and trees take shape in step with everything else that grows. */
  constructor(e: Eco, rng: Rng) {
    this.e = e;
    this.rng = rng;
    this.woodLimit = (e.habitat.total[H_WOOD] as number) * WOOD_GROWTH + 8;
  }

  /** Saplings known to be standing. */
  get size(): number {
    return this.known.size;
  }

  /** A sapling was seen at this cell. One not known before is counted as standing from today. */
  note(x: number, y: number, z: number): void {
    const key = this.key(x, y, z);
    if (!this.known.has(key)) this.known.set(key, this.e.day);
  }

  /** The calendar was set forward or back by `days`: the saplings are no older or younger for it. */
  carry(days: number): void {
    for (const [key, since] of this.known) this.known.set(key, since + days);
  }

  /**
   * Once an hour the saplings are looked over, and those that are ready come
   * up one at a time, a couple of seconds apart. Saplings come of age by the
   * day, so several are ready in the same hour; a tree is some hundreds of
   * block writes, each relit, and all of them in one tick was a frame a tenth
   * of a second long.
   */
  tick(): void {
    if (this.e.tick % 600 === 0) this.growing = true;
    if (this.growing && this.e.tick % GROW_SPACING === 0) this.growing = this.grow();
  }

  /** A crown block may drop a seed onto open ground nearby, where it stands as a sapling. */
  dropSeed(x: number, z: number, leaf: number): void {
    const e = this.e;
    const p = SEEDING[e.season] as number;
    if (p <= 0 || this.rng.float() >= p) return;
    const w = e.world;
    const tx = x + this.rng.intRange(-SEED_REACH, SEED_REACH);
    const tz = z + this.rng.intRange(-SEED_REACH, SEED_REACH);
    if (tx < 3 || tz < 3 || tx >= w.sx - 3 || tz >= w.sz - 3) return;
    const ty = w.height(tx, tz);
    const ground = w.get(tx, ty - 1, tz);
    if (ground !== B.grass && ground !== B.forest_floor) return;
    const c = w.get(tx, ty, tz);
    if (c !== B.air && !(FOOD[c] & FOOD_GRASS)) return;
    if (e.habitat.inAvoid(tx, tz)) return;
    // Felled woodland regrows on its own soil; onto grass the woods may only creep a little, so meadows stay meadows.
    if (ground === B.grass && (e.habitat.total[H_WOOD] as number) > this.woodLimit) return;
    if (!this.clearForTree(tx, ty, tz)) return;
    const species: TreeSpecies = leaf === B.birch_leaves ? 'birch' : leaf === B.pine_leaves ? 'pine' : 'oak';
    w.set(tx, ty, tz, SAPLING_OF[species]);
    this.known.set(this.key(tx, ty, tz), e.day);
    this.seeded++;
  }

  private key(x: number, y: number, z: number): number {
    const w = this.e.world;
    return (y * w.sz + z) * w.sx + x;
  }

  /**
   * A tree may stand here only with no trunk or sapling within two blocks,
   * and nothing built, sown or paved within three: the village keeps its
   * fields, paths and walls clear of the woods.
   */
  private clearForTree(x: number, y: number, z: number, spaced = true): boolean {
    const w = this.e.world;
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const cx = x + dx;
        const cz = z + dz;
        const s = w.get(cx, y, cz);
        if (spaced && Math.abs(dx) <= 2 && Math.abs(dz) <= 2 && (dx !== 0 || dz !== 0)) {
          if (IS_LOG[s] || IS_LOG[w.get(cx, y + 1, cz)] || speciesOfSapling(s)) return false;
        }
        if (SHAPE[s] === SHAPE_CROP) return false;
        if (SOLID[s] && !NATURAL[s] && !IS_LEAVES[s]) return false;
        let g = w.get(cx, y - 1, cz);
        if (g === B.air) g = w.get(cx, y - 2, cz);
        if (g === B.path || g === B.farmland || g === B.farmland + 1) return false;
        if (SOLID[g] && !NATURAL[g] && !IS_LEAVES[g]) return false;
      }
    }
    return true;
  }

  /**
   * True if anything built stands in the space the crown will open into: five
   * blocks to every side of the trunk (a big oak's limbs reach that far), from
   * the sapling's own level to the top of the tallest tree. Looking only at the
   * sapling's level and below missed a house standing two blocks higher on a
   * terrace, and the crown grew in through its walls. Other trees' wood and
   * leaves are not building, and neither is the hillside. (Nor, to this test,
   * is a cabin of bare logs: wood set down by hand cannot be told from a trunk.)
   */
  private builtInCrown(x: number, y: number, z: number): boolean {
    const w = this.e.world;
    for (let dy = 0; dy <= CROWN_HEIGHT; dy++) {
      for (let dz = -CROWN_REACH; dz <= CROWN_REACH; dz++) {
        for (let dx = -CROWN_REACH; dx <= CROWN_REACH; dx++) {
          const s = w.get(x + dx, y + dy, z + dz);
          if (SOLID[s] && !NATURAL[s] && !IS_LEAVES[s] && !IS_LOG[s]) return true;
        }
      }
    }
    return false;
  }

  private roomToGrow(x: number, y: number, z: number): boolean {
    const w = this.e.world;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dz === 0) continue;
        for (let dy = 0; dy <= 3; dy++) if (IS_LOG[w.get(x + dx, y + dy, z + dz)]) return false;
      }
    }
    return true;
  }

  /**
   * Look over the saplings and make a tree of the first that has stood its
   * days and has room and sky. Returns true if one grew, so there may be more
   * waiting; false once all have been looked at.
   */
  private grow(): boolean {
    const e = this.e;
    const w = e.world;
    for (const [key, since] of this.known) {
      const x = key % w.sx;
      const rest = (key - x) / w.sx;
      const z = rest % w.sz;
      const y = (rest - z) / w.sz;
      const species = speciesOfSapling(w.get(x, y, z));
      if (!species) {
        this.known.delete(key);
        continue;
      }
      const age = e.day - since;
      // Three to five days, fixed for each sapling by where it stands.
      if (age < SAPLING_DAYS + (hash32(key) % 3) || e.season === WINTER) continue;
      if (w.exposed(x, y, z) && w.skyLight(x, y, z) >= SAPLING_LIGHT && this.roomToGrow(x, y, z)) {
        // Not while an animal is standing, or a bird perched, where the trunk and crown will be: a big oak's
        // limbs carry leaves five blocks out from the trunk. Nor while a villager or the player is: a tree
        // once grew round whoever stood by the sapling.
        if (e.hash.nearest(x + 0.5, z + 0.5, 7, this.inTheWay, null, -1) || e.personNear(x + 0.5, y, z + 0.5, 7)) continue;
        // Nor ever beside something built. Seeds do not fall there, but a sapling planted by hand against a
        // house did become a tree, and its crown filled the rooms with leaves. Such a sapling stands its
        // fortnight and dies, as one in deep shade does. (Other trunks near it are `roomToGrow`'s business.)
        if (!this.clearForTree(x, y, z, false) || this.builtInCrown(x, y, z)) {
          if (age > SAPLING_GIVE_UP) this.wither(key, x, y, z);
          continue;
        }
        if (growTree(w, x, y, z, species, this.rng)) {
          this.known.delete(key);
          this.treesGrown++;
          return true;
        }
      }
      if (age > SAPLING_GIVE_UP) this.wither(key, x, y, z);
    }
    return false;
  }

  /** Shaded out, crowded or hemmed in by what is built: the sapling never made a tree. */
  private wither(key: number, x: number, y: number, z: number): void {
    this.e.world.set(x, y, z, B.air);
    this.known.delete(key);
    this.lost++;
  }
}
