// Routes for wild animals that walk. Steering by what is in front of it takes
// an animal across a meadow and round a tree, but not down a mountain or round
// a lake: a pack that left its den by sight alone scattered over the crags and
// starved in ones and twos. So a walker whose straight way is shut asks here
// for a route, stands until it has one, and follows it (motion.ts).
//
// A route is found in two steps. A map of the walkable surface in the large
// (nav/regions.ts) gives the way as a string of waypoints a few blocks apart,
// and the village's cell search joins each to the next: a few hundred
// expansions for a route across the island, where the cell search alone took
// tens of thousands. The ground wild animals keep off is no part of the map.
// Requests are worked off in the order they were made within a budget per
// tick, so the cost is bounded and the answers do not depend on how fast the
// machine is.

import { AStar, COARSE_FOUND, COARSE_RUNNING, Regions, SEARCH_FOUND, SEARCH_RUNNING, WALK_SIGNATURE, WalkGrid, makePath, type Path, type Waypoints } from '../nav';
import type { World } from '../../world/world';
import type { Animal, Ask } from './types';

/** Wild animals are stopped by gates and doors. */
const WALK = { opensGates: false, opensDoors: false };
/** Heuristic weight of the cell search: a step on grass costs about 1, so this heads for the goal and widens only round what is in the way. */
const GREED = 1.6;
/** Work done per tick on all requests together, counted in cell expansions. */
const BUDGET = 240;
/** What expanding a region is charged: it reads the edges of a block. */
const REGION_COST = 3;
/** What surveying a block of the map is charged: it finds the ground in sixty-four columns. */
const SURVEY_COST = 24;
/** Regions one search may expand. The whole island is a few thousand. */
const REGIONS_MOST = 6000;
/** Cell expansions one leg between two waypoints may take: they are a few blocks apart, on ground known to join them. */
const LEG_MOST = 1500;
/** Cell expansions for a walker that is off the map of the surface (under an overhang, in a hollow), searched for cell by cell. */
const DIRECT_MOST = 3000;

const IDLE = 0;
const DIRECT = 1;
const COARSE = 2;
const LEGS = 3;

export interface TrailStats {
  asked: number;
  found: number;
  failed: number;
  /** Cells expanded, regions expanded and blocks surveyed, over all requests. */
  cells: number;
  regions: number;
  surveys: number;
}

export type Answer = (ask: Ask, path: Path | null, dry: boolean) => void;

export class Trails {
  readonly stats: TrailStats = { asked: 0, found: 0, failed: 0, cells: 0, regions: 0, surveys: 0 };
  /** The walkable surface in the large, as wild animals may use it. */
  readonly map: Regions;

  private readonly grid: WalkGrid;
  private readonly search: AStar;
  private readonly queue: Ask[] = [];
  private head = 0;
  private active: Ask | null = null;
  private phase = IDLE;
  private way: Waypoints | null = null;
  private leg = 0;
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  private readonly zs: number[] = [];

  /** `barred` names the columns no route may cross: the areas wild animals keep out of. */
  constructor(world: World, barred: (x: number, z: number) => boolean) {
    this.map = new Regions(world, WALK, barred);
    this.grid = new WalkGrid(world, WALK, 15, barred);
    this.search = new AStar(world, WALK, this.grid);
    this.search.greed = GREED;
    // An animal is under a block tall: it ducks under the low boughs a villager has to walk round.
    this.search.headroom = false;
    // Grass eaten and flowers grown change nothing a walker cares about; only a change of footing is forgotten.
    world.changed.on((c) => {
      if (WALK_SIGNATURE[c.old] === WALK_SIGNATURE[c.state]) return;
      this.grid.invalidate(c.x, c.y, c.z);
      this.map.invalidate(c.x, c.z);
    });
  }

  /** Queue a request for a route from where the animal stands when its turn comes to a feet cell. */
  ask(a: Animal, gx: number, gy: number, gz: number): Ask {
    const ask: Ask = { a, gx, gy, gz, dropped: false };
    this.queue.push(ask);
    this.stats.asked++;
    return ask;
  }

  /**
   * Once a tick: carry on with the request in hand and start as many more as
   * the budget allows. `done` is called for each one answered, with the route
   * or with null when there is none; `dry` then says that everywhere the
   * animal could walk to was tried, so it is shut in where it stands.
   */
  update(done: Answer): void {
    let budget = BUDGET;
    while (budget > 0) {
      let ask = this.active;
      if (ask === null) {
        while (this.head < this.queue.length && (this.queue[this.head] as Ask).dropped) this.head++;
        if (this.head >= this.queue.length) {
          this.queue.length = 0;
          this.head = 0;
          return;
        }
        ask = this.queue[this.head++] as Ask;
        this.active = ask;
        this.start(ask);
      } else if (ask.dropped) {
        // Nobody is waiting for this one any more.
        this.active = null;
        this.phase = IDLE;
        continue;
      }
      // Every step costs something, so a run of hopeless requests cannot spin here.
      budget -= Math.max(4, this.work(ask, budget, done));
    }
  }

  private start(ask: Ask): void {
    const a = ask.a;
    const map = this.map;
    if (map.levelAt(a.cx, a.cz) === a.cy && map.levelAt(ask.gx, ask.gz) === ask.gy) {
      map.begin(a.cx, a.cz, ask.gx, ask.gz, REGIONS_MOST);
      this.phase = COARSE;
    } else {
      this.search.begin(a.cx, a.cy, a.cz, ask.gx, ask.gy, ask.gz, DIRECT_MOST);
      this.phase = DIRECT;
    }
  }

  /** Spend up to `budget` on the request in hand. Returns what was spent. */
  private work(ask: Ask, budget: number, done: Answer): number {
    const search = this.search;
    if (this.phase === COARSE) {
      const map = this.map;
      const surveyed = map.surveys;
      const used = map.run(Math.max(1, Math.floor(budget / REGION_COST)));
      const surveys = map.surveys - surveyed;
      this.stats.regions += used;
      this.stats.surveys += surveys;
      const cost = used * REGION_COST + surveys * SURVEY_COST;
      if (map.state === COARSE_RUNNING) return cost;
      if (map.state !== COARSE_FOUND) {
        this.finish(ask, null, map.dry, done);
        return cost;
      }
      const way = map.waypoints();
      this.xs.length = 0;
      this.ys.length = 0;
      this.zs.length = 0;
      this.xs.push(way.xs[0] as number);
      this.ys.push(way.ys[0] as number);
      this.zs.push(way.zs[0] as number);
      if (way.length < 2) {
        this.finish(ask, makePath(this.xs, this.ys, this.zs, 0), false, done);
        return cost;
      }
      this.way = way;
      this.leg = 0;
      this.phase = LEGS;
      this.beginLeg();
      return cost;
    }
    const used = search.run(budget);
    this.stats.cells += used;
    if (search.state === SEARCH_RUNNING) return used;
    if (search.state !== SEARCH_FOUND) {
      this.finish(ask, null, this.phase === DIRECT && search.dry, done);
      return used;
    }
    const part = search.path();
    if (this.phase === DIRECT) {
      this.finish(ask, part, false, done);
      return used;
    }
    for (let i = 1; i < part.length; i++) {
      this.xs.push(part.xs[i] as number);
      this.ys.push(part.ys[i] as number);
      this.zs.push(part.zs[i] as number);
    }
    const way = this.way as Waypoints;
    if (++this.leg >= way.length - 1) this.finish(ask, makePath(this.xs, this.ys, this.zs, 0), false, done);
    else this.beginLeg();
    return used;
  }

  private beginLeg(): void {
    const way = this.way as Waypoints;
    const i = this.leg;
    // The map has already said these two join, so the search need not probe for a walled-in goal.
    this.search.begin(way.xs[i] as number, way.ys[i] as number, way.zs[i] as number, way.xs[i + 1] as number, way.ys[i + 1] as number, way.zs[i + 1] as number, LEG_MOST, false);
  }

  private finish(ask: Ask, path: Path | null, dry: boolean, done: Answer): void {
    this.active = null;
    this.phase = IDLE;
    this.way = null;
    if (path !== null) this.stats.found++;
    else this.stats.failed++;
    done(ask, path, dry);
  }
}
