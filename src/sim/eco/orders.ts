// The orders a flock can be given, by the flock logic (flock.ts, geese.ts,
// migration.ts) or by one of its birds that took fright (birds.ts): wake up,
// go there, and circle over the water.

import { clamp } from '../../core/math';
import { H_SEA, H_SHORE } from './habitat';
import type { Eco } from './state';
import { type Animal, FM_TRANSIT, FM_WHEEL, type Group, MODE_FLY } from './types';

export function wake(e: Eco, g: Group): void {
  // A few ticks apart, so a flock rises as a ripple rather than a single jump.
  for (let i = 0; i < g.members.length; i++) {
    const m = g.members[i] as Animal;
    if (m.mode !== MODE_FLY && m.nextThink > e.tick + 2 + i) m.nextThink = e.tick + 1 + i * 2;
  }
}

/** Send the flock to (x, z), to do `then` when it lands. */
export function transit(e: Eco, g: Group, x: number, z: number, then: number): void {
  const w = e.world;
  g.ax = clamp(x, 4, w.sx - 4);
  g.az = clamp(z, 4, w.sz - 4);
  g.then = then;
  g.mode = FM_TRANSIT;
  g.landing = false;
  g.atBush = false;
  g.until = e.now + 45;
  wake(e, g);
}

/** Send a flock of gulls up to circle over the water near its home. */
export function wheel(e: Eco, g: Group): void {
  const h = e.habitat;
  const spot = e.spot;
  if (!h.pickNear(H_SEA, g.hx, g.hz, 0, 60, e.rng, spot) && !h.pickNear(H_SHORE, g.hx, g.hz, 0, 60, e.rng, spot)) {
    spot.x = g.hx;
    spot.z = g.hz;
  }
  g.ax = clamp(spot.x, 16, e.world.sx - 16);
  g.az = clamp(spot.z, 16, e.world.sz - 16);
  g.mode = FM_WHEEL;
  g.landing = false;
  g.radius = e.rng.range(9, 15);
  g.spin = e.rng.chance(0.5) ? 1 : -1;
  g.until = e.now + e.rng.range(40, 90);
  wake(e, g);
}
