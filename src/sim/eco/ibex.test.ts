// Ibex: a herd of the high ground. It lies up on the tops and feeds in broad
// day, below them when they are bare; from danger it runs uphill; and a pack
// of wolves cannot take one on the heights, only one it catches below.

import { describe, expect, it } from 'vitest';
import { B } from '../../world/blocks';
import { standHeight } from '../../world/walk';
import { sunTimes } from '../sky';
import { H_HIGH, H_MEADOW } from './country';
import { FIXTURE } from './fixture';
import { WALK_OPT, placeWalker } from './motion';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, misplaced } from './testkit';
import type { Animal, Group } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const of = (rig: Rig, kind: string): Animal[] => rig.living(kind).map((v) => v as unknown as Animal);
const doing = (rig: Rig, a: Animal): string => rig.eco.inspect(a.id)?.lines[0] ?? '';
const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const onHigh = (rig: Rig, a: Animal): boolean => state(rig).habitat.classAt(a.x, a.z) === H_HIGH;

/** Run until the clock next reads this hour of the day. */
function untilHour(rig: Rig, hour: number, each?: (tick: number) => void): void {
  const left = (): number => (hour - rig.clock.hour + 24) % 24;
  let guard = 0;
  while (left() > 0.01 && left() < 23.99 && guard++ < 30000) rig.ticks(1, each);
}

/** Stand a group's members together at a place, and make that place where the group is. */
function moveGroup(rig: Rig, g: Group, x: number, z: number): void {
  const e = state(rig);
  g.hx = g.ax = g.bx = g.mx = x;
  g.hz = g.az = g.bz = g.mz = z;
  g.hasFeed = false;
  g.hasCover = false;
  g.members.forEach((a, j) => {
    const px = Math.floor(x) + (j % 3) * 2 - 2;
    const pz = Math.floor(z) + Math.floor(j / 3) * 2 - 1;
    const py = e.trails.map.levelAt(px, pz);
    expect(py, `somewhere to stand at ${px},${pz}`).toBeGreaterThan(0);
    placeWalker(e, a, px + 0.5, py, pz + 0.5, standHeight(e.world, px, py, pz, WALK_OPT));
  });
}

/** Grow grass on every column of the high ground, as on a hill whose tops are green; and on the meadows too, if asked. */
function greenTheTops(rig: Rig, meadows = false): number {
  const w = rig.world;
  const h = state(rig).habitat;
  let n = 0;
  for (let z = 2; z < w.sz - 2; z++) {
    for (let x = 2; x < w.sx - 2; x++) {
      const c = h.classAt(x + 0.5, z + 0.5);
      if (c !== H_HIGH && !(meadows && c === H_MEADOW)) continue;
      const y = w.height(x, z);
      if (w.get(x, y, z) !== B.air) continue;
      w.set(x, y, z, B.tall_grass);
      n++;
    }
  }
  return n;
}

describe('ibex and the high ground', () => {
  it('a herd is stocked on the high ground and lies up on its tops every night', () => {
    const rig = makeRig({ ...only({ ibex: 4 }), startDay: 8, startHour: 5, weather: 'clear' });
    const all = of(rig, 'ibex');
    expect(all.length).toBe(4);
    for (const a of all) expect(onHigh(rig, a), `#${a.id} set down on the high ground`).toBe(true);
    let nights = 0;
    let nightHigh = 0;
    const nightY: number[] = [];
    const dayY: number[] = [];
    let fedByNight = 0;
    const problems: string[] = [];
    rig.days(3, (tick) => {
      if (tick % 50 !== 0) return;
      const { rise, set } = sunTimes(rig.clock);
      const hour = rig.clock.hour;
      const night = hour < rise - 1 || hour > set + 1;
      for (const a of of(rig, 'ibex')) {
        const feeding = doing(rig, a) === 'Feeding.';
        if (night) {
          nights++;
          if (onHigh(rig, a)) nightHigh++;
          nightY.push(a.y);
          if (feeding) fedByNight++;
        } else if (hour > rise + 1.5 && hour < set - 2.5) dayY.push(a.y);
      }
      if (tick % 500 === 0) problems.push(...misplaced(rig.world, rig.eco.views));
    });
    expect(problems).toEqual([]);
    expect(nights).toBeGreaterThan(500);
    expect(nightHigh).toBe(nights);
    // It feeds itself, by day and not by night, and beds down higher than it spends the day.
    expect(rig.eco.stats().eaten.ibex).toBeGreaterThan(40);
    expect(fedByNight).toBe(0);
    expect(mean(nightY)).toBeGreaterThan(mean(dayY) + 1.5);
    for (const a of of(rig, 'ibex')) expect(a.hunger, `#${a.id}`).toBeLessThan(0.6);
    expect(rig.row('ibex').starved).toBe(0);
  });

  it('it goes up to the tops well before dark and lies there awake until the light goes', () => {
    const rig = makeRig({ ...only({ ibex: 4 }), startDay: 8, startHour: 12, weather: 'clear' });
    const { set } = sunTimes(rig.clock);
    untilHour(rig, set - 0.75);
    const evening = of(rig, 'ibex').map((a) => doing(rig, a));
    for (const a of of(rig, 'ibex')) expect(onHigh(rig, a), `#${a.id} on the heights before sunset`).toBe(true);
    // Lying up, most of them awake: one or another dozes, as at any rest.
    for (const d of evening) expect(['Resting.', 'Asleep.']).toContain(d);
    expect(evening.filter((d) => d === 'Resting.').length).toBeGreaterThanOrEqual(2);
    untilHour(rig, 0.5);
    for (const a of of(rig, 'ibex')) expect(doing(rig, a)).toBe('Asleep.');
  });

  it('a herd whose tops are bare feeds below them by day, and one whose tops are green stays up', () => {
    const lowShare = (green: boolean, hunger = 0): number => {
      const rig = makeRig({ ...only({ ibex: 4 }), startDay: 8, startHour: 5, weather: 'clear' });
      // For the hungry herd the meadows are as green as the tops: there is as much below as above, and no more.
      if (green) expect(greenTheTops(rig, hunger > 0)).toBeGreaterThan(1000);
      if (hunger > 0) for (const a of of(rig, 'ibex')) a.hunger = hunger;
      let seen = 0;
      let low = 0;
      rig.days(2, (tick) => {
        if (tick % 50 !== 0) return;
        const { rise, set } = sunTimes(rig.clock);
        if (rig.clock.hour < rise + 1.5 || rig.clock.hour > set - 2.5) return;
        for (const a of of(rig, 'ibex')) {
          seen++;
          if (!onHigh(rig, a)) low++;
        }
      });
      expect(seen).toBeGreaterThan(400);
      for (const a of of(rig, 'ibex')) expect(a.hunger, `#${a.id}, tops ${green ? 'green' : 'bare'}`).toBeLessThan(0.6);
      return low / seen;
    };
    // The fixture's highland is stone: there is next to nothing to eat on it, and the herd goes down for its meals.
    expect(lowShare(false)).toBeGreaterThan(0.1);
    expect(lowShare(true)).toBeLessThan(0.02);
    // Hunger sends a herd looking below as well, but not away from tops that feed it as well as the meadows would.
    expect(lowShare(true, 0.6)).toBeLessThan(0.02);
  });

  it('a herd that has strayed far below goes back up to the heights to lie', () => {
    const rig = makeRig({ ...only({ ibex: 4 }), startDay: 8, startHour: 21, weather: 'clear' });
    const [first] = of(rig, 'ibex') as [Animal];
    moveGroup(rig, first.group, FIXTURE.meadow.x, FIXTURE.meadow.z);
    const h = state(rig).habitat;
    // Too far from the high ground for a herd looking round itself for a bed to find any.
    const spot = { x: 0, y: 0, z: 0 };
    expect(h.nearest(H_HIGH, FIXTURE.meadow.x, FIXTURE.meadow.z, 50, spot)).toBe(false);
    rig.ticks(3000);
    for (const a of of(rig, 'ibex')) {
      expect(onHigh(rig, a), `#${a.id} back on the heights`).toBe(true);
      expect(doing(rig, a)).toBe('Asleep.');
    }
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('from danger it runs uphill: a herd on the slope with a person coming along the contour ends on the tops', () => {
    for (const [dx, dz] of [[0, 45], [-45, 0], [0, 52]] as const) {
      for (const side of [1, -1]) {
        const player = { x: 5, y: 40, z: 250 };
        const rig = makeRig({ ...only({ ibex: 4 }), startDay: 8, startHour: 9, player, weather: 'clear' });
        const [first] = of(rig, 'ibex') as [Animal];
        const x = FIXTURE.highland.x + dx;
        const z = FIXTURE.highland.z + dz;
        moveGroup(rig, first.group, x, z);
        rig.ticks(5);
        const all = of(rig, 'ibex');
        const from = all.map((a) => a.y);
        // The person is level with the herd, at right angles to the way up: straight away from them is along the hill.
        const len = Math.hypot(dx, dz);
        player.x = x + (-dz / len) * 12 * side;
        player.z = z + (dx / len) * 12 * side;
        player.y = mean(from);
        let said = false;
        rig.ticks(160, () => {
          if (all.some((a) => doing(rig, a) === 'Making for the heights.')) said = true;
        });
        expect(said, 'the inspector says where it is running').toBe(true);
        all.forEach((a, i) => {
          expect(a.y - (from[i] as number), `#${a.id} from ${dx},${dz}, person on side ${side}`).toBeGreaterThan(4);
          expect(onHigh(rig, a)).toBe(true);
        });
        expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
      }
    }
  });
});

describe('ibex and wolves', () => {
  /**
   * A herd set down at one place and a starving pack at another, in the dark,
   * until an hour before the herd would go to feed.
   */
  function meet(seed: number, x: number, z: number, px: number, pz: number): { rig: Rig; chased: number; chasedOnHigh: number } {
    const rig = makeRig({ seed, ...only({ ibex: 4, wolf: 4 }), startDay: 8, startHour: 21, weather: 'clear' });
    const [ibex] = of(rig, 'ibex') as [Animal];
    const [wolf] = of(rig, 'wolf') as [Animal];
    const pack = wolf.group;
    moveGroup(rig, ibex.group, x, z);
    moveGroup(rig, pack, px, pz);
    for (const w of pack.members) w.hunger = 0.9;
    let chased = 0;
    let run = 0;
    let chasedOnHigh = 0;
    rig.ticks(3600, () => {
      const t = pack.target;
      if (!t) {
        run = 0;
        return;
      }
      chased++;
      // The longest the pack kept after one that had reached the heights.
      run = onHigh(rig, t) ? run + 1 : 0;
      chasedOnHigh = Math.max(chasedOnHigh, run);
    });
    return { rig, chased, chasedOnHigh };
  }

  it('a starving pack beside a herd on the tops takes none of it', () => {
    for (const seed of [1, 2, 3]) {
      const { rig, chasedOnHigh } = meet(seed, FIXTURE.highland.x, FIXTURE.highland.z, FIXTURE.highland.x + 18, FIXTURE.highland.z + 6);
      expect(rig.row('ibex').killed, `seed ${seed}`).toBe(0);
      expect(rig.count('ibex')).toBe(4);
      // The pack looks to its quarry every three seconds or so: no longer than that after one it cannot hold.
      expect(chasedOnHigh, `seed ${seed}`).toBeLessThan(40);
      expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
    }
  });

  it('the same pack beside the herd in the meadow goes after it, and gives up what reaches the heights', () => {
    for (const seed of [1, 2, 3]) {
      const { chased, chasedOnHigh } = meet(seed, FIXTURE.meadow.x, FIXTURE.meadow.z, FIXTURE.meadow.x + 18, FIXTURE.meadow.z + 6);
      expect(chased, `seed ${seed}`).toBeGreaterThan(50);
      expect(chasedOnHigh, `seed ${seed}`).toBeLessThan(40);
    }
  });

  it('a herd caught below with the pack between it and its hill loses an animal: there it is a deer with horns', () => {
    let killed = 0;
    for (const seed of [1, 2, 3]) {
      // The hill is to the north of the meadow, and so is the pack.
      const { rig, chased } = meet(seed, FIXTURE.meadow.x, FIXTURE.meadow.z + 20, FIXTURE.meadow.x, FIXTURE.meadow.z - 2);
      expect(chased, `seed ${seed}`).toBeGreaterThan(50);
      const row = rig.row('ibex');
      expect(rig.eco.stats().kills.wolf).toBe(row.killed);
      killed += row.killed;
      // Whatever fell, fell below the heights.
      for (const v of rig.eco.views) {
        if (v.kind === 'ibex' && v.anim === 'dead') expect(onHigh(rig, v as unknown as Animal), `the body of #${v.id}, seed ${seed}`).toBe(false);
      }
    }
    expect(killed).toBeGreaterThan(0);
  });
});
