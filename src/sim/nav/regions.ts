// The walkable surface in the large. The land is cut into blocks of eight by
// eight columns, and the surface inside each block into regions: patches a
// walker can cross without leaving the block. Two regions are neighbours when
// a step leads from one to the other across the line between their blocks.
// A search over regions crosses the island in a few hundred expansions where
// a search over cells takes tens of thousands, and its answer is a string of
// waypoints, each a short and certain walk from the last, for the cell search
// to join up. The map also answers at once what would otherwise cost a
// search: whether a straight line can be walked, and whether a spot is open
// country or a pocket with no way out.
//
// Only the surface is mapped: the highest cell that can be stood in, in each
// column. A walker under an overhang or in a cave is off the map, and the
// caller falls back on the cell search. Blocks are surveyed when first asked
// about and again after the ground in them changes.

import type { WalkOptions } from '../../world/walk';
import type { World } from '../../world/world';
import { groundLevel } from './cells';
import { MinHeap } from './heap';

const SHIFT = 3;
const SIZE = 1 << SHIFT;
const LAST = SIZE - 1;
/** Regions a patch of ground must run to before it counts as open country. */
const ROOMY = 8;
/** Regions flooded back from the goal before a search, to turn down cheaply a goal in a walled yard or on an islet. */
const PROBE = 48;

export const COARSE_IDLE = 0;
export const COARSE_RUNNING = 1;
export const COARSE_FOUND = 2;
export const COARSE_FAILED = 3;

const SIDE_X = [1, -1, 0, 0];
const SIDE_Z = [0, 0, 1, -1];

export interface Waypoints {
  length: number;
  xs: Int16Array;
  ys: Int16Array;
  zs: Int16Array;
}

export class Regions {
  state = COARSE_IDLE;
  /** Regions expanded by the current search. */
  expansions = 0;
  /** After a failed search: true when every region that could be reached was tried, false when the budget ran out first. */
  dry = false;
  /** Blocks surveyed so far. Each is a few hundred reads of the world, paid once until the ground there changes. */
  surveys = 0;

  private readonly world: World;
  private readonly opt: WalkOptions;
  private readonly barred: ((x: number, z: number) => boolean) | null;
  private readonly sx: number;
  private readonly sz: number;
  private readonly bx: number;
  private readonly bz: number;
  /** Per column: feet level of the surface, or 0 where nothing can stand. */
  private readonly level: Uint8Array;
  /** Per column: which region of its block it belongs to, or -1. */
  private readonly label: Int8Array;
  private readonly known: Uint8Array;
  private readonly roomyOf = new Map<number, boolean>();
  private readonly stack = new Int32Array(SIZE * SIZE);

  // The crossings out of one region, as found by `crossings`.
  private readonly outA = new Int32Array(4 * SIZE);
  private readonly outB = new Int32Array(4 * SIZE);
  private readonly outRegion = new Int32Array(4 * SIZE);
  // The best crossing to each neighbouring region, while a node is expanded.
  private readonly pickRegion = new Int32Array(4 * SIZE);
  private readonly pickScore = new Float32Array(4 * SIZE);
  private readonly pickA = new Int32Array(4 * SIZE);
  private readonly pickB = new Int32Array(4 * SIZE);

  // The search: nodes are regions, each entered at one column.
  private readonly nodeOf = new Map<number, number>();
  private nodeRegion = new Int32Array(256);
  private nodeG = new Float32Array(256);
  private nodeParent = new Int32Array(256);
  private nodeEntry = new Int32Array(256);
  private nodeClosed = new Uint8Array(256);
  private count = 0;
  /** Open nodes by f; a node pushed again leaves a stale copy, skipped when it comes out. */
  private readonly open = new MinHeap();
  private goalRegion = -1;
  private goalX = 0;
  private goalZ = 0;
  private limit = 0;
  private found = -1;

  /** `barred` names columns that are no part of the walkable surface whatever the ground is like. */
  constructor(world: World, opt: WalkOptions, barred: ((x: number, z: number) => boolean) | null = null) {
    if (world.sy > 256) throw new Error('world too tall for the surface map');
    this.world = world;
    this.opt = opt;
    this.barred = barred;
    this.sx = world.sx;
    this.sz = world.sz;
    this.bx = Math.ceil(world.sx / SIZE);
    this.bz = Math.ceil(world.sz / SIZE);
    this.level = new Uint8Array(world.sx * world.sz);
    this.label = new Int8Array(world.sx * world.sz).fill(-1);
    this.known = new Uint8Array(this.bx * this.bz);
  }

  /** A block changed in column (x, z): what is known of the ground round it is forgotten. */
  invalidate(x: number, z: number): void {
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return;
    this.known[(z >> SHIFT) * this.bx + (x >> SHIFT)] = 0;
    if (this.roomyOf.size > 0) this.roomyOf.clear();
  }

  /** Feet level of the surface in a column, or 0 where nothing can stand (and outside the world). */
  levelAt(x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return 0;
    const b = (z >> SHIFT) * this.bx + (x >> SHIFT);
    if (!this.known[b]) this.survey(b);
    return this.level[z * this.sx + x] as number;
  }

  /** The region a column's surface belongs to, or -1. Regions are numbered afresh when their block is surveyed again. */
  regionAt(x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.sx || z >= this.sz) return -1;
    const b = (z >> SHIFT) * this.bx + (x >> SHIFT);
    if (!this.known[b]) this.survey(b);
    const l = this.label[z * this.sx + x] as number;
    return l < 0 ? -1 : b * 64 + l;
  }

  /**
   * True when the surface in this column is part of open country: ground that
   * runs on for several blocks. False for a ledge, a hollow under a tree or
   * the top of a rock, which a walker set down there could never leave.
   */
  roomy(x: number, z: number): boolean {
    const first = this.regionAt(x, z);
    if (first < 0) return false;
    const hit = this.roomyOf.get(first);
    if (hit !== undefined) return hit;
    const seen = [first];
    for (let head = 0; head < seen.length && seen.length < ROOMY; head++) {
      const n = this.crossings(seen[head] as number);
      for (let i = 0; i < n; i++) {
        const r = this.outRegion[i] as number;
        if (!seen.includes(r)) seen.push(r);
      }
    }
    const roomy = seen.length >= ROOMY;
    // Everything the flood touched is one piece of ground with the first region, so the answer is theirs too.
    for (const r of seen) this.roomyOf.set(r, roomy);
    return roomy;
  }

  /**
   * True when a walker standing at (x0, z0) with its feet at level `y0` can
   * walk the straight line to (x1, z1): every column the line crosses is
   * surface, and each a step of no more than one block from the last.
   */
  straight(x0: number, y0: number, z0: number, x1: number, z1: number): boolean {
    let cx = Math.floor(x0);
    let cz = Math.floor(z0);
    const tx = Math.floor(x1);
    const tz = Math.floor(z1);
    let lv = this.levelAt(cx, cz);
    if (lv === 0 || lv !== y0) return false;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const perX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const perZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let nextX = dx !== 0 ? (dx > 0 ? cx + 1 - x0 : x0 - cx) * perX : Infinity;
    let nextZ = dz !== 0 ? (dz > 0 ? cz + 1 - z0 : z0 - cz) * perZ : Infinity;
    for (let guard = this.sx + this.sz; (cx !== tx || cz !== tz) && guard > 0; guard--) {
      if (nextX < nextZ) {
        cx += stepX;
        nextX += perX;
      } else {
        cz += stepZ;
        nextZ += perZ;
      }
      const next = this.levelAt(cx, cz);
      if (next === 0 || Math.abs(next - lv) > 1) return false;
      lv = next;
    }
    return true;
  }

  /**
   * Start a search between the surface of two columns. Fails at once when
   * either has none, or when the ground at the goal runs out within a few
   * dozen regions without reaching the start: the search would otherwise try
   * the whole of the country the start is in before it could say so.
   */
  begin(sx: number, sz: number, gx: number, gz: number, maxExpansions: number): void {
    this.expansions = 0;
    this.dry = false;
    this.limit = maxExpansions;
    this.found = -1;
    const from = this.regionAt(sx, sz);
    const to = this.regionAt(gx, gz);
    if (from < 0 || to < 0 || (from !== to && this.sealed(to, from))) {
      this.state = COARSE_FAILED;
      return;
    }
    this.nodeOf.clear();
    this.count = 0;
    this.open.clear();
    this.goalRegion = to;
    this.goalX = gx;
    this.goalZ = gz;
    const node = this.addNode(from);
    this.nodeG[node] = 0;
    this.nodeEntry[node] = sz * this.sx + sx;
    this.open.push(node, Math.sqrt((gx - sx) * (gx - sx) + (gz - sz) * (gz - sz)));
    this.state = COARSE_RUNNING;
  }

  /** Spend up to `budget` expansions. Returns how many were used. */
  run(budget: number): number {
    if (this.state !== COARSE_RUNNING) return 0;
    let used = 0;
    while (used < budget) {
      if (this.open.size === 0 || this.expansions >= this.limit) {
        this.dry = this.open.size === 0;
        this.state = COARSE_FAILED;
        break;
      }
      const node = this.open.pop();
      if (this.nodeClosed[node]) continue;
      this.nodeClosed[node] = 1;
      if (this.nodeRegion[node] === this.goalRegion) {
        this.found = node;
        this.state = COARSE_FOUND;
        break;
      }
      used++;
      this.expansions++;
      this.expand(node);
    }
    return used;
  }

  /**
   * The way found by the last search, as feet cells: where it starts, where it
   * enters each region in turn, and where it ends. Each lies in the same
   * region as the one before it or a single step beyond, so the cell search
   * joins any two of them cheaply. Only valid in state COARSE_FOUND.
   */
  waypoints(): Waypoints {
    const sx = this.sx;
    const cols: number[] = [this.goalZ * sx + this.goalX];
    for (let i = this.found; i >= 0; i = this.nodeParent[i] as number) {
      const col = this.nodeEntry[i] as number;
      if (cols[cols.length - 1] !== col) cols.push(col);
    }
    const n = cols.length;
    const out: Waypoints = { length: n, xs: new Int16Array(n), ys: new Int16Array(n), zs: new Int16Array(n) };
    for (let i = 0; i < n; i++) {
      const col = cols[n - 1 - i] as number;
      const x = col % sx;
      out.xs[i] = x;
      out.zs[i] = (col - x) / sx;
      out.ys[i] = this.level[col] as number;
    }
    return out;
  }

  // -------------------------------------------------------------------------

  /** Find the surface of every column of a block, and flood it into regions. */
  private survey(b: number): void {
    const { world, opt, barred, sx, sz, level, label, stack } = this;
    const bxi = b % this.bx;
    const x0 = bxi << SHIFT;
    const z0 = ((b - bxi) / this.bx) << SHIFT;
    const x1 = Math.min(sx, x0 + SIZE);
    const z1 = Math.min(sz, z0 + SIZE);
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        let y = 0;
        // Nothing walks the outermost columns of the world.
        if (x >= 1 && z >= 1 && x < sx - 1 && z < sz - 1 && (barred === null || !barred(x, z))) {
          const g = groundLevel(world, x, z, opt);
          if (g > 0) y = g;
        }
        level[z * sx + x] = y;
        label[z * sx + x] = -1;
      }
    }
    let regions = 0;
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const start = z * sx + x;
        if (level[start] === 0 || (label[start] as number) >= 0) continue;
        let top = 0;
        stack[top++] = start;
        label[start] = regions;
        while (top > 0) {
          const c = stack[--top] as number;
          const cx = c % sx;
          const cz = (c - cx) / sx;
          const lv = level[c] as number;
          for (let side = 0; side < 4; side++) {
            const nx = cx + (SIDE_X[side] as number);
            const nz = cz + (SIDE_Z[side] as number);
            if (nx < x0 || nz < z0 || nx >= x1 || nz >= z1) continue;
            const n = nz * sx + nx;
            const nl = level[n] as number;
            if (nl === 0 || (label[n] as number) >= 0 || Math.abs(nl - lv) > 1) continue;
            label[n] = regions;
            stack[top++] = n;
          }
        }
        regions++;
      }
    }
    this.known[b] = 1;
    this.surveys++;
  }

  /** Does the ground at `region` run out within a few dozen regions, `other` not among them? */
  private sealed(region: number, other: number): boolean {
    const seen = [region];
    for (let head = 0; head < seen.length; head++) {
      if (seen.length > PROBE) return false;
      const n = this.crossings(seen[head] as number);
      for (let i = 0; i < n; i++) {
        const r = this.outRegion[i] as number;
        if (r === other) return false;
        if (!seen.includes(r)) seen.push(r);
      }
    }
    return true;
  }

  /**
   * Every step that leads out of a region into a neighbouring block: the
   * column left, the column entered and the region entered, in `outA`, `outB`
   * and `outRegion`. Returns how many.
   */
  private crossings(region: number): number {
    const { sx, sz, level, label, known } = this;
    const b = region >> 6;
    const k = region & 63;
    const bxi = b % this.bx;
    const bzi = (b - bxi) / this.bx;
    const x0 = bxi << SHIFT;
    const z0 = bzi << SHIFT;
    let n = 0;
    for (let side = 0; side < 4; side++) {
      const dx = SIDE_X[side] as number;
      const dz = SIDE_Z[side] as number;
      const nbx = bxi + dx;
      const nbz = bzi + dz;
      if (nbx < 0 || nbz < 0 || nbx >= this.bx || nbz >= this.bz) continue;
      const nb = nbz * this.bx + nbx;
      if (!known[nb]) this.survey(nb);
      for (let i = 0; i < SIZE; i++) {
        const ax = dx === 0 ? x0 + i : dx > 0 ? x0 + LAST : x0;
        const az = dz === 0 ? z0 + i : dz > 0 ? z0 + LAST : z0;
        if (ax >= sx || az >= sz || ax + dx >= sx || az + dz >= sz) continue;
        const a = az * sx + ax;
        if (label[a] !== k) continue;
        const c = a + dx + dz * sx;
        const l = label[c] as number;
        if (l < 0 || Math.abs((level[a] as number) - (level[c] as number)) > 1) continue;
        this.outA[n] = a;
        this.outB[n] = c;
        this.outRegion[n] = nb * 64 + l;
        n++;
      }
    }
    return n;
  }

  /**
   * Relax every neighbour of a region. Where several steps lead into the same
   * neighbour, the one that bends the way least is taken: the shortest from
   * where this region was entered, by way of the step, on to the goal.
   */
  private expand(node: number): void {
    const sx = this.sx;
    const entry = this.nodeEntry[node] as number;
    const ex = entry % sx;
    const ez = (entry - ex) / sx;
    const g = this.nodeG[node] as number;
    const n = this.crossings(this.nodeRegion[node] as number);
    let picks = 0;
    for (let i = 0; i < n; i++) {
      const a = this.outA[i] as number;
      const c = this.outB[i] as number;
      const ax = a % sx;
      const az = (a - ax) / sx;
      const cx = c % sx;
      const cz = (c - cx) / sx;
      const score = Math.sqrt((ax - ex) * (ax - ex) + (az - ez) * (az - ez)) + Math.sqrt((cx - this.goalX) * (cx - this.goalX) + (cz - this.goalZ) * (cz - this.goalZ));
      const region = this.outRegion[i] as number;
      let j = 0;
      while (j < picks && this.pickRegion[j] !== region) j++;
      if (j === picks) {
        this.pickRegion[picks++] = region;
      } else if (score >= (this.pickScore[j] as number)) {
        continue;
      }
      this.pickScore[j] = score;
      this.pickA[j] = a;
      this.pickB[j] = c;
    }
    for (let j = 0; j < picks; j++) {
      const a = this.pickA[j] as number;
      const c = this.pickB[j] as number;
      const ax = a % sx;
      const az = (a - ax) / sx;
      const ng = g + Math.sqrt((ax - ex) * (ax - ex) + (az - ez) * (az - ez)) + 1;
      const region = this.pickRegion[j] as number;
      let next = this.nodeOf.get(region);
      if (next === undefined) next = this.addNode(region);
      else if (this.nodeClosed[next] || ng >= (this.nodeG[next] as number)) continue;
      this.nodeG[next] = ng;
      this.nodeParent[next] = node;
      this.nodeEntry[next] = c;
      const cx = c % sx;
      const cz = (c - cx) / sx;
      this.open.push(next, ng + Math.sqrt((cx - this.goalX) * (cx - this.goalX) + (cz - this.goalZ) * (cz - this.goalZ)));
    }
  }

  private addNode(region: number): number {
    if (this.count >= this.nodeRegion.length) {
      const cap = this.count * 2;
      const widen = <T extends Int32Array | Float32Array | Uint8Array>(old: T, fresh: T): T => {
        fresh.set(old);
        return fresh;
      };
      this.nodeRegion = widen(this.nodeRegion, new Int32Array(cap));
      this.nodeG = widen(this.nodeG, new Float32Array(cap));
      this.nodeParent = widen(this.nodeParent, new Int32Array(cap));
      this.nodeEntry = widen(this.nodeEntry, new Int32Array(cap));
      this.nodeClosed = widen(this.nodeClosed, new Uint8Array(cap));
    }
    const node = this.count++;
    this.nodeRegion[node] = region;
    this.nodeG[node] = Infinity;
    this.nodeParent[node] = -1;
    this.nodeEntry[node] = 0;
    this.nodeClosed[node] = 0;
    this.nodeOf.set(region, node);
    return node;
  }
}
