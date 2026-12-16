// The rule for displaced water (it is stated at the top of displace.ts),
// worked out the slow and obvious way, and a watcher that holds the fluid to it
// every time water is placed. Used by the tests only. It shares no code with
// the game's search: it keeps nothing between steps, looks through the whole
// body again from the block after every cell it fills, and works on a copy of
// the levels, so a mistake in what the search remembers, queues or reuses
// shows up as a difference between the two.

import { REPLACEABLE, WATER_LEVEL, WATER_SOURCE } from '../world/blocks';
import type { World } from '../world/world';
import type { Fluid } from './fluid';

const SIX = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0]] as const;

export interface Ruling {
  /** Units the rule adds to each cell, by cell index ((y * sz + z) * sx + x). */
  gains: Map<number, number>;
  /** Units it gives to sources. */
  swallowed: number;
  /** Units it must count as lost. */
  lost: number;
  /** Full cells joined to the block when the last of the water was placed: what had to be looked through. */
  body: number;
}

/** Where `units` displaced from (x, y, z) must go, in the world as it stands. */
export function ruling(world: World, x: number, y: number, z: number, units: number, turn: number): Ruling {
  const gains = new Map<number, number>();
  const index = (cx: number, cy: number, cz: number): number => (cy * world.sz + cz) * world.sx + cx;
  /** What a cell can take now: 0 when it is full or cannot hold water. `water` says whether it already holds some. */
  const room = (cx: number, cy: number, cz: number): { fits: number; water: boolean; source: boolean } => {
    if (!world.inBounds(cx, cy, cz)) return { fits: 0, water: false, source: false };
    const s = world.get(cx, cy, cz);
    if (WATER_SOURCE[s]) return { fits: Infinity, water: true, source: true };
    const level = (WATER_LEVEL[s] as number) + (gains.get(index(cx, cy, cz)) ?? 0);
    if (level > 0) return { fits: 16 - level, water: true, source: false };
    return { fits: REPLACEABLE[s] ? 16 : 0, water: false, source: false };
  };
  let left = units;
  let swallowed = 0;
  const give = (cx: number, cy: number, cz: number): void => {
    const r = room(cx, cy, cz);
    const take = Math.min(left, r.fits);
    if (take <= 0) return;
    if (r.source) swallowed += take;
    else gains.set(index(cx, cy, cz), (gains.get(index(cx, cy, cz)) ?? 0) + take);
    left -= take;
  };

  // 1. It falls if it can.
  give(x, y - 1, z);

  // 2. The lowest place in reach, water before air, the nearest in a straight line; over again after every cell filled.
  let body = 0;
  while (left > 0) {
    const seen = new Set<number>([index(x, y, z)]);
    const full: [number, number, number][] = [];
    const found: { cx: number; cy: number; cz: number; order: [number, number, number] }[] = [];
    const consider = (cx: number, cy: number, cz: number, own: boolean): void => {
      const r = room(cx, cy, cz);
      if (r.fits > 0) {
        const dx = cx - x;
        const dz = cz - z;
        const rx = turn === 0 ? dx : turn === 1 ? dz : turn === 2 ? -dx : -dz;
        const rz = turn === 0 ? dz : turn === 1 ? -dx : turn === 2 ? -dz : dx;
        found.push({ cx, cy, cz, order: [cy * 2 + (r.water ? 0 : 1), dx * dx + (cy - y) * (cy - y) + dz * dz, (rx + 32768) * 65536 + (rz + 32768)] });
      } else if (r.water && !own) full.push([cx, cy, cz]);
    };
    consider(x, y, z, true);
    body = 0;
    let from: [number, number, number] | undefined = [x, y, z];
    while (from) {
      for (const [dx, dy, dz] of SIX) {
        const cx = from[0] + dx;
        const cy = from[1] + dy;
        const cz = from[2] + dz;
        if (!world.inBounds(cx, cy, cz) || seen.has(index(cx, cy, cz))) continue;
        seen.add(index(cx, cy, cz));
        consider(cx, cy, cz, false);
      }
      from = full.pop();
      if (from) body++;
    }
    if (found.length === 0) break;
    found.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2]);
    const best = found[0] as (typeof found)[number];
    give(best.cx, best.cy, best.cz);
  }
  return { gains, swallowed, lost: left, body };
}

/**
 * Holds a fluid to the rule. Pass `watch` as the fluid's `watchDisplaced`
 * option and call `attach` with the fluid once it exists. Every placement
 * that differs from the ruling in any cell is described in `faults`.
 */
export class RuleWatch {
  readonly faults: string[] = [];
  /** Parcels of displaced water seen placed. */
  placed = 0;
  /** The largest body any of them had to be looked through. */
  largest = 0;

  private fluid: Fluid | null = null;
  private levels: Uint8Array | null = null;
  private want: Ruling | null = null;
  private absorbed = 0;
  private lost = 0;

  constructor(private readonly world: World) {}

  attach(fluid: Fluid): void {
    this.fluid = fluid;
  }

  readonly watch = (when: 'before' | 'after', x: number, y: number, z: number, units: number, turn: number): void => {
    const fluid = this.fluid;
    if (!fluid) return;
    if (when === 'before') {
      this.levels = this.snapshot();
      this.want = ruling(this.world, x, y, z, units, turn);
      this.absorbed = fluid.absorbed;
      this.lost = fluid.lost;
      return;
    }
    const want = this.want;
    const before = this.levels;
    if (!want || !before) return;
    this.want = null;
    this.placed++;
    this.largest = Math.max(this.largest, want.body);
    const w = this.world;
    const after = this.snapshot();
    const where = (i: number): string => `${i % w.sx},${Math.floor(i / (w.sx * w.sz))},${Math.floor(i / w.sx) % w.sz}`;
    const wrong: string[] = [];
    for (let i = 0; i < after.length; i++) {
      const got = (after[i] as number) - (before[i] as number);
      const due = want.gains.get(i) ?? 0;
      if (got !== due) wrong.push(`${where(i)} got ${got}, due ${due}`);
    }
    const swallowed = fluid.absorbed - this.absorbed;
    const lost = fluid.lost - this.lost;
    if (swallowed !== want.swallowed) wrong.push(`sources got ${swallowed}, due ${want.swallowed}`);
    if (lost !== want.lost) wrong.push(`${lost} lost, where the rule loses ${want.lost}`);
    if (wrong.length > 0) this.faults.push(`${units} units displaced from ${x},${y},${z} (turn ${turn}): ${wrong.slice(0, 6).join('; ')}`);
  };

  /** Finite water in every cell, in sixteenths: sources and everything else are 0. */
  private snapshot(): Uint8Array {
    const w = this.world;
    const levels = new Uint8Array(w.sx * w.sy * w.sz);
    let i = 0;
    for (let y = 0; y < w.sy; y++) {
      for (let z = 0; z < w.sz; z++) {
        for (let x = 0; x < w.sx; x++, i++) {
          const s = w.get(x, y, z);
          if (!WATER_SOURCE[s]) levels[i] = WATER_LEVEL[s] as number;
        }
      }
    }
    return levels;
  }
}
