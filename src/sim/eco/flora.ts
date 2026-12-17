// Plant life. Each tick a handful of random columns are visited and whatever
// grows there is given its chance: bare grass may sprout, grass may come into
// flower, a bush may ripen, a crown may drop a seed, a mushroom may come up or
// fade. Nothing is ever scanned, so the cost is fixed, and because the visits
// are uniform the same counts double as an estimate of plant cover for the
// census.
//
// Flowers are a season of the meadow and not a stock that can run out. They
// die back in winter, and in spring tall grass comes into flower until the
// meadow carries its share again, so it blooms every year whatever was eaten.
// (Before this, flowers came only from new sprouts, and with the grass that
// stood through the winter holding their places they fell from 9,400 to 450
// on the island in two years.)
//
// The rules only ever write to air above grass or forest floor, to plants, and
// to berry bushes: farmland, crops, paths and anything built are never touched.

import { clamp } from '../../core/math';
import { type Noise, createNoise, fbm2 } from '../../core/noise';
import type { Rng } from '../../core/rng';
import { B, IS_LEAVES } from '../../world/blocks';
import { speciesOfSapling } from '../../world/gen/trees';
import type { World } from '../../world/world';
import { H_WOOD } from './habitat';
import { Saplings } from './saplings';
import { FOOD_FLOWER, FOOD_GRASS } from './species';
import type { Eco } from './state';
import { FOOD, SOFT, isCanopy } from './terrain';

/** Chance that a visited cell of bare open grass sprouts, by season, on soaked ground. */
const GROWTH = [0.14, 0.07, 0.03, 0];
/** Dry ground grows at this share of the soaked rate. */
const DRY = 0.35;
/** A cell sprouts only with at most this many plants among its eight neighbours: the bound on density. */
const MAX_NEIGHBOURS = 1;
/** A cell with no plant beside it sprouts at this share of the rate: plants spread from plants. */
const ISOLATED = 0.5;
/** Flowers a meadow in bloom carries, as a share of the plants on its open grass. */
const FLOWER_SHARE = 0.22;
/** Chance that a visited blade of tall grass comes into flower, by season, where flowers grow thickest and the meadow has none. */
const BLOOM = [0.3, 0.12, 0, 0];
/** Chance that a visited flower dies back in winter. */
const DIE_BACK = 0.3;
/** Chance that a visited bare cell of woodland floor sends up a fern, by season, on soaked ground. Autumn is the mushrooms'. */
const UNDERSTOREY = [0.05, 0.03, 0, 0];
/** Share of the spring's new growth under the trees that is bluebells. */
const BLUEBELLS = 0.15;
/** Chance that a visited bush ripens, by season. */
const RIPEN = [0, 0.35, 0.5, 0];
const MUSHROOM = 0.02;
/** One visit per tick for every this many columns of world, so each column is seen about once a day. */
const COLUMNS_PER_VISIT = 16384;

const AUTUMN = 2;
const WINTER = 3;

export interface PlantCover {
  /** Share of open grass that carries a plant, 0..1. */
  cover: number;
  /** Estimated blocks of each kind in the world, scaled up from the columns sampled over the last day. */
  tallGrass: number;
  flowers: number;
  mushrooms: number;
  berryBushes: number;
  /** Bushes known to be ripe, and saplings known to be growing. */
  ripeBushes: number;
  saplings: number;
  /** Share of the world's columns under tree crowns, 0..1. */
  canopy: number;
}

interface Tally {
  visits: number;
  open: number;
  plants: number;
  tall: number;
  flowers: number;
  /** Flowers among `plants`: those on open grass. */
  blooms: number;
  mushrooms: number;
  bushes: number;
  canopy: number;
}

const emptyTally = (): Tally => ({ visits: 0, open: 0, plants: 0, tall: 0, flowers: 0, blooms: 0, mushrooms: 0, bushes: 0, canopy: 0 });

export class Flora {
  /** Columns visited each tick. */
  readonly perTick: number;
  /** Plants sprouted over the simulation's life, for tests and the census. */
  sprouted = 0;
  /** Blades of grass that came into flower. */
  bloomed = 0;
  /** Seeds, saplings and the trees they become. */
  readonly trees: Saplings;

  private readonly e: Eco;
  private readonly world: World;
  private readonly rng: Rng;
  private readonly ripe = new Set<number>();
  private readonly window: number;
  private now: Tally = emptyTally();
  private last: Tally = emptyTally();
  /** Where each kind of flower grows, and how thickly. */
  private readonly patch: Noise;
  /** Share of the plants on open grass that are in flower, as the last few hours of visits found it. */
  private inFlower = 0;
  /** Weight of one visit in that share. */
  private readonly recent: number;

  constructor(e: Eco, rng: Rng) {
    this.e = e;
    this.world = e.world;
    this.rng = rng;
    const columns = e.world.sx * e.world.sz;
    this.perTick = Math.max(1, Math.min(48, Math.round(columns / COLUMNS_PER_VISIT)));
    this.window = this.perTick * 14400;
    this.trees = new Saplings(e, rng);
    this.patch = createNoise(rng.fork('patches').u32());
    // About three hours of visits to plants: long enough to be steady, short enough that blooming stops when it should.
    this.recent = 1 / (this.perTick * 125);
    // A first look round without changing anything, so the cover figures mean something from the start.
    for (let i = 0; i < 6000; i++) this.visit(rng.int(e.world.sx), rng.int(e.world.sz), false);
    this.inFlower = this.now.blooms / Math.max(1, this.now.plants);
    this.now.visits = 6000;
    this.last = this.now;
    this.now = emptyTally();
  }

  tick(): void {
    const w = this.world;
    const rng = this.rng;
    for (let i = 0; i < this.perTick; i++) this.visit(rng.int(w.sx), rng.int(w.sz), true);
    this.now.visits += this.perTick;
    if (this.now.visits >= this.window) {
      this.last = this.now;
      this.now = emptyTally();
    }
    this.trees.tick();
  }

  /** The calendar was set forward or back by `days`: the saplings are no older or younger for it. */
  carry(days: number): void {
    this.trees.carry(days);
  }

  cover(): PlantCover {
    const t = this.last;
    const scale = (this.world.sx * this.world.sz) / Math.max(1, t.visits);
    return {
      cover: t.open > 0 ? t.plants / t.open : 0,
      tallGrass: Math.round(t.tall * scale),
      flowers: Math.round(t.flowers * scale),
      mushrooms: Math.round(t.mushrooms * scale),
      berryBushes: Math.round(t.bushes * scale),
      ripeBushes: this.ripe.size,
      saplings: this.trees.size,
      canopy: t.canopy / Math.max(1, t.visits),
    };
  }

  private key(x: number, y: number, z: number): number {
    return (y * this.world.sz + z) * this.world.sx + x;
  }

  /** Look at one column and let whatever is there take its turn. With `act` false, only count. */
  private visit(x: number, z: number, act: boolean): void {
    const w = this.world;
    const t = this.now;
    const h = w.height(x, z);
    if (h < 1 || h >= w.sy - 1) return;
    const roof = w.get(x, h - 1, z);
    let y = h;
    let shaded = false;
    if (isCanopy(roof)) {
      t.canopy++;
      if (act && IS_LEAVES[roof]) this.trees.dropSeed(x, z, roof);
      y = h - 2;
      while (y > 0 && SOFT[w.get(x, y, z)]) y--;
      y++;
      shaded = true;
    }
    // In the open `y` is the first cell above the top of the column, so it is exposed to the sky by construction.
    const ground = w.get(x, y - 1, z);
    const c = w.get(x, y, z);
    if (c === B.air) {
      if (ground === B.grass && !shaded) {
        t.open++;
        if (act) this.sprout(x, y, z);
      } else if (act && (ground === B.forest_floor || ground === B.grass)) {
        if (this.e.season === AUTUMN) this.mushroom(x, y, z, ground === B.grass ? 0.5 : 1);
        else this.understorey(x, y, z);
      }
      return;
    }
    const food = FOOD[c] as number;
    if (food & (FOOD_GRASS | FOOD_FLOWER)) {
      const flower = (food & FOOD_FLOWER) !== 0;
      const open = ground === B.grass && !shaded;
      if (open) {
        t.open++;
        t.plants++;
        if (flower) t.blooms++;
        this.inFlower += ((flower ? 1 : 0) - this.inFlower) * this.recent;
      }
      if (flower) {
        t.flowers++;
        // Flowers die back in winter. The grass that stands through it flowers again in spring.
        if (act && this.e.season === WINTER && this.rng.chance(DIE_BACK)) w.set(x, y, z, B.air);
      } else if (c === B.tall_grass) {
        t.tall++;
        if (act && open) this.bloom(x, y, z);
      }
      return;
    }
    if (c === B.berry_bush || c === B.berry_bush + 1) {
      t.bushes++;
      if (act) this.bush(x, y, z, c === B.berry_bush + 1);
      return;
    }
    if (c === B.mushroom_brown || c === B.mushroom_red) {
      t.mushrooms++;
      // Mushrooms are an autumn thing: gone with the first weeks of winter, and stragglers by spring.
      if (act && this.e.season !== AUTUMN && this.rng.chance(this.e.season === WINTER ? 0.5 : 0.25)) w.set(x, y, z, B.air);
      return;
    }
    if (act && speciesOfSapling(c)) this.trees.note(x, y, z);
  }

  private sprout(x: number, y: number, z: number): void {
    const e = this.e;
    const rate = (GROWTH[e.season] as number) * (DRY + (1 - DRY) * e.wetness);
    if (rate <= 0 || this.rng.float() >= rate) return;
    const w = this.world;
    let n = 0;
    let like = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const s = w.get(x + dx, y, z + dz);
        if (FOOD[s] & (FOOD_GRASS | FOOD_FLOWER)) {
          n++;
          like = s;
        }
      }
    }
    if (n > MAX_NEIGHBOURS) return;
    if (n === 0 && !this.rng.chance(ISOLATED)) return;
    // Often the same as a neighbour, so flowers stand in drifts rather than a speckle.
    w.set(x, y, z, like !== 0 && this.rng.chance(0.55) ? like : this.seedling(x, z));
    this.sprouted++;
  }

  /**
   * Grass comes into flower through spring and, more slowly, summer: thickest
   * where the ground suits flowers, and only while the meadow carries fewer
   * than its share, so the bloom tails off as it fills.
   */
  private bloom(x: number, y: number, z: number): void {
    const p = BLOOM[this.e.season] as number;
    const short = 1 - this.inFlower / FLOWER_SHARE;
    if (p <= 0 || short <= 0 || this.rng.float() >= p * short) return;
    if (this.rng.float() >= this.richness(x, z)) return;
    this.world.set(x, y, z, this.flowerFor(x, z));
    this.bloomed++;
  }

  /** How well the ground at a column suits flowers, 0..1: drifts of them in one place and hardly one in another. */
  private richness(x: number, z: number): number {
    return clamp(0.42 + 1.9 * fbm2(this.patch, x / 26, z / 26, 2), 0.04, 1);
  }

  /** The flower that grows at a column. Each kind keeps to its own patches, as it does in the world as generated. */
  private flowerFor(x: number, z: number): number {
    const q = fbm2(this.patch, x / 21 + 50, z / 21 - 50, 2);
    return q > 0.3 ? B.poppy : q > 0.08 ? B.buttercup : q > -0.12 ? B.daisy : B.bluebell;
  }

  /**
   * Under the trees nothing sprouted once it was eaten, and the woodland
   * floor only ever grew barer. A fern comes up in bare shade with no plant
   * beside it, and in spring some of that growth is bluebells.
   */
  private understorey(x: number, y: number, z: number): void {
    const e = this.e;
    const rate = (UNDERSTOREY[e.season] as number) * (DRY + (1 - DRY) * e.wetness);
    if (rate <= 0 || this.rng.float() >= rate) return;
    const w = this.world;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx !== 0 || dz !== 0) && (FOOD[w.get(x + dx, y, z + dz)] as number) & (FOOD_GRASS | FOOD_FLOWER)) return;
      }
    }
    w.set(x, y, z, e.season === 0 && this.rng.chance(BLUEBELLS) ? B.bluebell : B.fern);
    this.sprouted++;
  }

  private seedling(x: number, z: number): number {
    const e = this.e;
    const r = this.rng.float();
    // New growth is in flower where the ground suits flowers, about as often over the whole meadow as it was everywhere.
    const flowers = (e.season === 0 ? 0.24 : e.season === 1 ? 0.18 : 0.05) * 2.4 * this.richness(x, z);
    if (r < flowers) return this.flowerFor(x, z);
    // Ferns keep to the edge of the woods.
    const ferns = e.habitat.share(H_WOOD, x, z) > 0.1 ? 0.3 : 0.04;
    return r < flowers + ferns ? B.fern : B.tall_grass;
  }

  private bush(x: number, y: number, z: number, ripe: boolean): void {
    const key = this.key(x, y, z);
    const p = RIPEN[this.e.season] as number;
    if (p > 0) {
      if (!ripe && this.rng.chance(p)) {
        this.world.set(x, y, z, B.berry_bush + 1);
        this.ripe.add(key);
      } else if (ripe) this.ripe.add(key);
      else this.ripe.delete(key);
    } else if (ripe && this.rng.chance(0.8)) {
      // Out of season the berries drop.
      this.world.set(x, y, z, B.berry_bush);
      this.ripe.delete(key);
    } else if (!ripe) this.ripe.delete(key);
  }

  /** An animal or a forager has eaten the berries of the bush at this cell. */
  strip(x: number, y: number, z: number): void {
    if (this.world.get(x, y, z) === B.berry_bush + 1) this.world.set(x, y, z, B.berry_bush);
    this.ripe.delete(this.key(x, y, z));
  }

  /**
   * The ripe bush nearest to a point within `radius`, written to `out` as its
   * cell, of those `fit` accepts. False when none is known.
   */
  ripeNear(x: number, z: number, radius: number, out: { x: number; y: number; z: number }, fit?: (x: number, y: number, z: number) => boolean): boolean {
    const w = this.world;
    let best = radius * radius;
    let found = false;
    for (const key of this.ripe) {
      const bx = key % w.sx;
      const rest = (key - bx) / w.sx;
      const bz = rest % w.sz;
      const d = (bx - x) * (bx - x) + (bz - z) * (bz - z);
      if (d >= best) continue;
      const by = (rest - bz) / w.sz;
      if (w.get(bx, by, bz) !== B.berry_bush + 1) {
        // Someone else picked it since it was last seen.
        this.ripe.delete(key);
        continue;
      }
      if (fit && !fit(bx, by, bz)) continue;
      best = d;
      out.x = bx;
      out.y = by;
      out.z = bz;
      found = true;
    }
    return found;
  }

  /** Mushrooms come up in autumn; the caller has looked at the season. */
  private mushroom(x: number, y: number, z: number, share: number): void {
    const e = this.e;
    if (this.rng.float() >= MUSHROOM * share * (0.4 + 0.6 * e.wetness)) return;
    const w = this.world;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const s = w.get(x + dx, y, z + dz);
        if (s === B.mushroom_brown || s === B.mushroom_red) return;
      }
    }
    w.set(x, y, z, this.rng.chance(0.75) ? B.mushroom_brown : B.mushroom_red);
  }
}
