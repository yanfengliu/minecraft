import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { B, waterState } from '../world/blocks';
import { createFlatWorld } from '../world/world';
import { RuleWatch } from './displace.oracle';
import { setup, totalUnits } from './testkit';

// The fixed benchmark for displaced water. It was written after four searches
// had each passed the scenarios thought of for them and then lost water in one
// nobody had thought of, so it does not rely on scenarios: it throws random
// edits at random rubble full of water and holds every placement to the rule
// in displace.oracle.ts, which is worked out by brute force on the world as it
// stands at that moment.
//
// What does not count as passing: a limit of distance after which water is
// lost or settles for a worse place; a conclusion drawn from what was true
// some ticks ago; work between ticks that grows with the number of blocks set
// down; water still waiting in a world that has come to rest.
//
// A limit is caught here only where it takes effect in this yard of 4,000
// cells, whose largest body of water in the gate's twelve worlds is under
// 1,700 cells: a limit of 2,500 or 4,096 cells searched passes this test.
// Larger bodies are held to the same rule by the scenarios in
// displace.test.ts, the long flooded passage and the opening in a wide roof
// among them, in the same gate.

const FLOOR = 8;
const HEIGHT = 32;
/** Worlds per test. Twelve keeps the gate quick; `DISPLACE_FUZZ_WORLDS=300 npx vitest run src/physics/displace.fuzz.test.ts --testTimeout=1200000` is the long run. */
const WORLDS = ((): number => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const n = Number(env?.DISPLACE_FUZZ_WORLDS ?? '');
  return n > 0 ? Math.floor(n) : 12;
})();

interface Run {
  placed: number;
  waited: number;
  largest: number;
  mark: string;
}

/** One world of rubble and water, sixty edits with ticks between, then left alone. `budget` is the search allowance, both between ticks and on each. */
function run(seed: number, budget: number | null): Run {
  const rng = new Rng(seed);
  const world = createFlatWorld(32, 32, FLOOR, HEIGHT);
  const rule = new RuleWatch(world);
  const { fluid } = setup(world, { seed, watchDisplaced: rule.watch, ...(budget === null ? {} : { displaceAtOnce: budget, displacePerTick: budget }) });
  rule.attach(fluid);
  // A walled yard twenty cells square and ten high: about a third stone, most of the rest full water, some
  // part-full, some air, and now and then a source. Written raw: this is how the world is found, not an edit,
  // and nothing in it is at rest.
  const lo = 6;
  const hi = 25;
  const top = FLOOR + 10;
  for (let y = FLOOR + 1; y <= top; y++) {
    for (let z = lo - 1; z <= hi + 1; z++) {
      for (let x = lo - 1; x <= hi + 1; x++) {
        if (x < lo || x > hi || z < lo || z > hi) {
          world.setRaw(x, y, z, B.stone);
          continue;
        }
        const r = rng.float();
        const state = r < 0.3 ? B.stone : r < 0.74 ? waterState(16) : r < 0.82 ? waterState(1 + rng.int(15)) : r < 0.823 ? B.water_source : B.air;
        world.setRaw(x, y, z, state);
      }
    }
  }
  const began = totalUnits(world);
  const books = (): number => began + fluid.poured + fluid.created - fluid.absorbed - fluid.evaporated - fluid.lost - fluid.pending;
  let waited = 0;
  // Work done by the searches since the last tick, against what the allowance lets them do: the allowance and one body more.
  const allowance = budget ?? 4096;
  let since = fluid.searched;
  const spent = (): void => {
    expect(fluid.searched - since, `seed ${seed}: searching between ticks`).toBeLessThanOrEqual(allowance + rule.largest);
    since = fluid.searched;
  };
  const tick = (): void => {
    spent();
    fluid.tick();
    spent();
  };
  for (let step = 0; step < 60; step++) {
    const x = lo + rng.int(hi - lo + 1);
    const z = lo + rng.int(hi - lo + 1);
    const y = FLOOR + 1 + rng.int(11);
    const pick = rng.float();
    // Mostly what play does, a block set down; and everything else anyone writes: air, a plant water washes
    // out, a crop it does not, and water itself at some other level.
    const state = pick < 0.55 ? B.stone : pick < 0.7 ? B.air : pick < 0.78 ? B.oak_sapling : pick < 0.84 ? B.wheat : waterState(1 + rng.int(16));
    if (world.get(x, y, z) !== state) world.set(x, y, z, state);
    waited = Math.max(waited, fluid.pending);
    for (let n = rng.int(3); n > 0; n--) tick();
    expect(totalUnits(world), `seed ${seed}, edit ${step}: the books`).toBe(books());
  }
  // Left alone, whatever is waiting is placed: one parcel a tick at the very least.
  for (let i = 0; i < 80 && fluid.pending > 0; i++) tick();
  expect(fluid.pending, `seed ${seed}: water still waiting`).toBe(0);
  for (let i = 0; i < 20; i++) tick();
  expect(totalUnits(world), `seed ${seed}: the books at the end`).toBe(books());
  expect(rule.faults, `seed ${seed}`).toEqual([]);
  let mark = 0;
  for (let y = FLOOR; y < HEIGHT; y++) for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) mark = (Math.imul(mark, 31) + world.get(x, y, z)) | 0;
  return { placed: rule.placed, waited, largest: rule.largest, mark: `${mark}/${fluid.lost}/${fluid.absorbed}/${fluid.searched}` };
}

describe('displaced water, held to the rule on random worlds', () => {
  it('goes where the rule says, every time, with the search done in the call', () => {
    let placed = 0;
    let largest = 0;
    for (let seed = 1; seed <= WORLDS; seed++) {
      const r = run(seed, null);
      placed += r.placed;
      largest = Math.max(largest, r.largest);
    }
    // The benchmark has to have exercised what it claims to: many placements, through bodies of some size.
    expect(placed).toBeGreaterThan(20 * WORLDS);
    expect(largest).toBeGreaterThan(300);
    console.log(`displaced water fuzz: ${placed} placements checked against the rule over ${WORLDS} worlds, the largest body ${largest} cells`);
  });

  it('goes where the rule says when it has had to wait, with the world changed meanwhile', () => {
    let placed = 0;
    let waited = 0;
    for (let seed = 1001; seed <= 1000 + WORLDS; seed++) {
      // An allowance of eight cells: nearly every parcel waits for a tick, and other edits land before it is placed.
      const r = run(seed, 8);
      placed += r.placed;
      waited = Math.max(waited, r.waited);
    }
    expect(placed).toBeGreaterThan(20 * WORLDS);
    expect(waited).toBeGreaterThan(16);
    console.log(`displaced water fuzz: ${placed} placements checked with an allowance of 8 cells, up to ${waited} units waiting at once`);
  });

  it('gives the same world for the same edits', () => {
    expect(run(7, null).mark).toBe(run(7, null).mark);
    expect(run(1007, 8).mark).toBe(run(1007, 8).mark);
  });
});
