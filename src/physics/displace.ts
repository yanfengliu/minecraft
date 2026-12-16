// Where finite water goes when something is put into the cell it was in: a
// block the player sets down, a seed sown, a trunk grown.
//
// The rule.
//   1. It falls if it can: into the cell below, as much as that will take.
//   2. What is left is pressed into the water it stood in, and a full body
//      passes the push along to wherever it has an opening. So it goes to the
//      lowest place it can reach; at one height into water that has room (or a
//      source, which swallows it) before open air; and of places that are equal,
//      to the nearest to the block in a straight line. It can reach its own
//      cell if that can hold water again, the cells round it, and every cell
//      that lies against the full water joined to it through faces. A place it
//      fills is full water from then on, and what lies against that is in
//      reach as well.
//   3. Only water that can reach no place at all is lost, and it is counted.
// In a pond at rest the lowest place is the surface, so the pond rises; in a
// pond that is brim-full it is the air on top, so the pond overflows; for water
// that was falling it is farther down.
//
// Every search is finished in the call that starts it, on the world as it
// stands, and nothing it learned is kept. This is the fifth version. Three had
// a limit of distance, and each lost water that lay beyond it. The fourth had
// none, and to bound its cost it carried a search on from one tick to the
// next; what it remembered of the world went out of date, and it lost water,
// or let a pool overflow that had room, on the strength of things that were no
// longer so. A search that does not outlive the call cannot be wrong in that
// way. What is bounded instead is how many searches are begun: once the
// searches since the last tick have passed through so many full cells, water
// displaced after that waits in line, and each tick takes up the line under
// the same limit. A search once begun is finished, so the work between two
// ticks is at most that limit and one body more. Water waiting is in
// `pending`: it is not in the world, and it is not lost. It is placed by the
// same rule when its turn comes, in the world as it is by then.
//
// The rule is written a second time, the slow and obvious way, in
// displace.oracle.ts, and the tests hold every placement to that.

import { REPLACEABLE, WATER_LEVEL, WATER_SOURCE } from '../world/blocks';
import type { World } from '../world/world';
import { CellSet } from './cellset';
import { DX, DZ } from './leveling';

/** Put up to `units` of finite water into a cell and return what fitted. A source swallows all of it; a cell that cannot hold water takes none. */
export type PutWater = (x: number, y: number, z: number, units: number) => number;

/** Told just before and just after one parcel of displaced water is placed: for tests, which check where it went. */
export type DisplacedWatch = (when: 'before' | 'after', x: number, y: number, z: number, units: number, turn: number) => void;

/** Full cells the searches may pass through between one fluid tick and the next before displaced water starts to wait. */
export const DISPLACE_AT_ONCE = 4096;
/** Full cells the searches may pass through on a fluid tick before the rest of the line is left for the next. */
export const DISPLACE_PER_TICK = 4096;

interface Parcel {
  x: number;
  y: number;
  z: number;
  units: number;
  /** 0..3: which way round ties between equal places are broken, so that the same side is not always favoured. */
  turn: number;
}

/**
 * The last word in the order of places: among those of one height and kind and
 * one distance from the block, by their offset from it turned `turn` quarter
 * turns. Any fixed order would do, so long as it does not depend on the order
 * cells were looked at in.
 */
function tieOrder(dx: number, dz: number, turn: number): number {
  const rx = turn === 0 ? dx : turn === 1 ? dz : turn === 2 ? -dx : -dz;
  const rz = turn === 0 ? dz : turn === 1 ? -dx : turn === 2 ? -dz : dx;
  return (rx + 32768) * 65536 + (rz + 32768);
}

export class Displacement {
  /** Units given up: displaced, with nowhere at all to go. */
  lost = 0;
  /** Full cells every search so far has passed through: the work done. */
  passed = 0;

  private readonly waiting: Parcel[] = [];
  /** How far along `waiting` the line has been served. */
  private next = 0;
  private waitingUnits = 0;
  /** Full cells the searches may still pass through before the next tick. */
  private allowance: number;

  // Scratch for the one search under way. All of it is reset when a search begins.
  private readonly seen: CellSet;
  /** Full cells joined to the block, in the order they were found. */
  private readonly body: number[] = [];
  /** Places that can take water, and the three parts of each one's order: rank (twice the height, plus one for open air), distance squared, tie. */
  private readonly places: number[] = [];
  private readonly rank: number[] = [];
  private readonly far: number[] = [];
  private readonly tie: number[] = [];

  constructor(
    private readonly world: World,
    private readonly put: PutWater,
    private readonly atOnce = DISPLACE_AT_ONCE,
    private readonly perTick = DISPLACE_PER_TICK,
    private readonly watch: DisplacedWatch | null = null,
  ) {
    this.seen = new CellSet(world);
    this.allowance = atOnce;
  }

  /** Units displaced and not yet placed. */
  get pending(): number {
    return this.waitingUnits;
  }

  /** True while there is water still to be placed. */
  get busy(): boolean {
    return this.next < this.waiting.length;
  }

  /** `units` of water have lost their cell at (x, y, z) to something written there. */
  displace(x: number, y: number, z: number, units: number, turn: number): void {
    this.waiting.push({ x, y, z, units, turn });
    this.waitingUnits += units;
    if (this.allowance > 0) this.allowance = this.serve(this.allowance);
  }

  /** Once each fluid tick: take up the line. */
  advance(): void {
    this.serve(Math.max(1, this.perTick));
    this.allowance = this.atOnce;
  }

  // -------------------------------------------------------------------------

  /** Place the water at the head of the line, parcel by parcel, until the searches have passed through `budget` full cells. Returns what is left of it. */
  private serve(budget: number): number {
    while (budget > 0 && this.next < this.waiting.length) {
      const p = this.waiting[this.next++] as Parcel;
      this.waitingUnits -= p.units;
      budget -= this.place(p);
    }
    if (this.next === this.waiting.length) {
      this.waiting.length = 0;
      this.next = 0;
    }
    return budget;
  }

  /** Put one parcel where the rule says. Returns the full cells passed through to do it. */
  private place(p: Parcel): number {
    this.watch?.('before', p.x, p.y, p.z, p.units, p.turn);
    let units = p.units;
    units -= this.put(p.x, p.y - 1, p.z, units);
    let cost = 0;
    if (units > 0) {
      const w = this.world;
      const layer = w.sx * w.sz;
      const body = this.body;
      const places = this.places;
      this.seen.clear();
      body.length = 0;
      places.length = 0;
      // The block's own cell is a place if it can hold water again, and is never passed through.
      this.look(p, p.x, p.y, p.z, true);
      this.around(p, p.x, p.y, p.z);
      let head = 0;
      while (units > 0) {
        for (; head < body.length; head++) {
          const k = body[head] as number;
          const cy = Math.floor(k / layer);
          const cz = Math.floor((k - cy * layer) / w.sx);
          this.around(p, k - cy * layer - cz * w.sx, cy, cz);
        }
        let best = -1;
        for (let i = 0; i < places.length; i++) {
          if (best < 0 || this.before(i, best)) best = i;
        }
        if (best < 0) break;
        const k = places[best] as number;
        const last = places.length - 1;
        places[best] = places[last] as number;
        this.rank[best] = this.rank[last] as number;
        this.far[best] = this.far[last] as number;
        this.tie[best] = this.tie[last] as number;
        places.length = last;
        const cy = Math.floor(k / layer);
        const cz = Math.floor((k - cy * layer) / w.sx);
        units -= this.put(k - cy * layer - cz * w.sx, cy, cz, units);
        // Water left over means the place is full: it is part of the body now, and what lies against it is in reach.
        if (units > 0) body.push(k);
      }
      cost = body.length;
      this.passed += cost;
    }
    this.lost += units;
    this.watch?.('after', p.x, p.y, p.z, p.units, p.turn);
    return cost;
  }

  /** True when place `a` comes before place `b`: lower, then water before air, then nearer, then by the tie. */
  private before(a: number, b: number): boolean {
    const ra = this.rank[a] as number;
    const rb = this.rank[b] as number;
    if (ra !== rb) return ra < rb;
    const fa = this.far[a] as number;
    const fb = this.far[b] as number;
    if (fa !== fb) return fa < fb;
    return (this.tie[a] as number) < (this.tie[b] as number);
  }

  /** Look at the six cells round one. */
  private around(p: Parcel, cx: number, cy: number, cz: number): void {
    this.look(p, cx, cy - 1, cz, false);
    for (let i = 0; i < 4; i++) this.look(p, cx + (DX[i] as number), cy, cz + (DZ[i] as number), false);
    this.look(p, cx, cy + 1, cz, false);
  }

  /** Look at one cell, once: a place that can take water is noted, and full water joined to the block is queued to be passed through. */
  private look(p: Parcel, cx: number, cy: number, cz: number, own: boolean): void {
    const w = this.world;
    if (!w.inBounds(cx, cy, cz) || this.seen.has(cx, cy, cz)) return;
    this.seen.add(cx, cy, cz);
    const s = w.get(cx, cy, cz);
    const level = WATER_LEVEL[s] as number;
    const key = (cy * w.sz + cz) * w.sx + cx;
    let open: number;
    if (WATER_SOURCE[s] || (level > 0 && level < 16)) open = 0;
    else if (level === 0 && REPLACEABLE[s]) open = 1;
    else {
      if (level === 16 && !own) this.body.push(key);
      return;
    }
    const dx = cx - p.x;
    const dy = cy - p.y;
    const dz = cz - p.z;
    this.places.push(key);
    const i = this.places.length - 1;
    this.rank[i] = cy * 2 + open;
    this.far[i] = dx * dx + dy * dy + dz * dz;
    this.tie[i] = tieOrder(dx, dz, p.turn);
  }
}
