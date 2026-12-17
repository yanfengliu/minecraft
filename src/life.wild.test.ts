// The wild life of the island the game generates, with its village beside it,
// over a long run. The fixture soaks cannot show this: their map is a quarter
// of the size and has no village, no hunter and no fisher. Left alone it runs
// one spring, which is what the default run can afford; `ECO_SOAK_YEARS=2 npm
// test` runs two years, the look by which the island is judged to hold
// together: nothing comes in from beyond the map, nothing ends below half of
// what it started at, and no wolf starves beside prey it could have had.

import { describe, expect, it } from 'vitest';
import { Rng } from './core/rng';
import { Life } from './life';
import { createBasicActions } from './sim/api';
import { Clock, DAYS_PER_SEASON, DAY_SECONDS, SIM_DT } from './sim/clock';
import { Weather } from './sim/weather';
import type { CensusRow } from './sim/eco';
import { censusTable, envNumber, misplaced } from './sim/eco/testkit';
import { generateIsland } from './world/gen/island';
import { DEFAULT_ISLAND } from './world/gen/terrain';
import { buildVillage } from './world/gen/village';
import { LightEngine } from './world/light';

const YEARS = Math.max(0, envNumber('ECO_SOAK_YEARS', 0));
const DAYS = YEARS > 0 ? Math.round(YEARS * 4) * DAYS_PER_SEASON : DAYS_PER_SEASON;
/** The prey that a wolf starving beside would mean the pack cannot reach what is there. */
const WOLF_PREY = ['deer', 'boar', 'ibex'];

describe('the wild life of the island, with the village beside it', () => {
  it(`holds together for ${YEARS > 0 ? `${YEARS} years` : 'a spring'} without help from beyond the map`, () => {
    const { world, plan } = generateIsland(DEFAULT_ISLAND, buildVillage);
    new LightEngine(world).attach();
    const clock = new Clock(6.5);
    const rng = new Rng(DEFAULT_ISLAND.seed ^ 0x5eed);
    const weather = new Weather(rng.fork('weather'), clock);
    const life = new Life(world, clock, weather, rng.fork('life'), plan, createBasicActions(world));
    const eco = life.eco;
    const of = (rows: CensusRow[], kind: string): CensusRow => rows.find((r) => r.kind === kind) as CensusRow;
    const start = eco.census();
    const problems: string[] = [];
    const lines: string[] = [];
    let wolvesStarved = 0;
    const perDay = Math.round(DAY_SECONDS / SIM_DT);
    const hour = Math.round(perDay / 24);
    for (let day = 0; day < DAYS; day++) {
      for (let i = 0; i < perDay; i++) {
        clock.advance(SIM_DT);
        weather.update(SIM_DT);
        life.tick();
        if (i % hour !== 0) continue;
        const now = eco.census();
        for (const r of now) if (r.count > r.cap) problems.push(`${r.kind} ${r.count} over its cap of ${r.cap} on day ${day}`);
        const wolf = of(now, 'wolf');
        if (wolf.starved > wolvesStarved) {
          wolvesStarved = wolf.starved;
          const plenty = WOLF_PREY.filter((k) => of(now, k).count * 2 >= of(now, k).cap).map((k) => `${k} ${of(now, k).count}/${of(now, k).cap}`);
          if (plenty.length) problems.push(`a wolf starved on day ${day} with ${plenty.join(', ')}`);
        }
        if (i % (hour * 6) === 0 && problems.length < 20) problems.push(...misplaced(world, eco.views).map((m) => `day ${day}: ${m}`));
      }
      if ((day + 1) % DAYS_PER_SEASON === 0) lines.push(`  ${clock.format()}: ${eco.census().map((r) => `${r.kind} ${r.count + r.away}`).join('  ')}`);
    }
    const end = eco.census();
    console.log(`The island, ${DAYS} days, from ${start.map((r) => `${r.kind} ${r.count}`).join('  ')}\n${lines.join('\n')}\n${censusTable(eco)}`);
    expect(problems).toEqual([]);
    for (const r of end) {
      const was = of(start, r.kind).count;
      expect(r.arrived, `${r.kind} came in from beyond the map`).toBe(0);
      expect(r.count + r.away, `${r.kind}: ${was} at the start`).toBeGreaterThanOrEqual(Math.ceil(was / 2));
    }
  }, 3_600_000);
});
