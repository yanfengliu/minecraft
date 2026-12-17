// The bear's year: what it eats with the season, the fat it lays on through
// the autumn and lives on in its den through the winter, cubs born there only
// to a she-bear that went in fat enough to feed them, a cub at its mother's
// heels until it leaves her in its second spring, and a bear that keeps away
// from people but only lifts its head at one who comes to its den.

import { describe, expect, it } from 'vitest';
import { standHeight } from '../../world/walk';
import type { EntityView } from '../api';
import { DAY_SECONDS } from '../clock';
import { FARES, FARE_BERRY, FARE_FISH, FARE_GRASS, FARE_MAST, bearBook } from './bearfood';
import { H_HIGH, H_WOOD } from './country';
import { denLevel } from './lair';
import { WALK_OPT, placeWalker } from './motion';
import { addAnimal } from './population';
import { BEAR } from './species';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, makeView } from './testkit';
import { type Animal, ST_DEN, ST_FLEE, WHY_PERSON } from './types';

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const bears = (e: Eco): Animal[] => e.animals.filter((a) => a.alive && a.sp.index === BEAR);
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
/** Whether a bear's den is on level ground. */
const levelDen = (e: Eco, g: { hx: number; hz: number }): boolean => {
  const cx = Math.floor(g.hx);
  const cz = Math.floor(g.hz);
  const y = e.trails.map.levelAt(cx, cz);
  return y > 0 && denLevel(e, cx, cz, y);
};

interface Year {
  /** The bears there at the start: sex, the kind of country their den is in, and whether it is on level ground. */
  start: { female: boolean; country: number; level: boolean }[];
  /** How far from the middle of its den each grown bear lay down in it for the winter. */
  denGap: number[];
  /** Meals of each fare in each season of the first year, and in the week of the second spring. */
  meals: number[][];
  /** Fat of each grown bear at the start of the autumn, the end of it, and the end of the winter. */
  fat: Map<number, number[]>;
  /** Ticks at which a bear grazing laid on fat. */
  grassFat: number;
  /** Looks at the grown bears from the second day of the winter on, and how many of them found them in their dens. */
  winterIn: number;
  winterAll: number;
  /** For each cub when it was first seen: whether its mother was in her den, and the season. */
  births: { inDen: boolean; season: number }[];
  /** When each bear that slept the winter came out of its den in the spring, as a share of the season. */
  out: { male: boolean; cubs: boolean; t: number }[];
  /** Looks at a cub out of the den with its mother, and how many of them found it near her. */
  cubNear: number;
  cubAll: number;
  starved: number;
  caught: number;
}

let year: Year | null = null;

describe('a year of bears', () => {
  it('runs a year and a week of four bears with the rest of the wild life', () => {
    const rig = makeRig({ seed: 1, startDay: 0, eco: { populations: { bear: 4 }, immigration: false } });
    const e = state(rig);
    const y: Year = {
      start: bears(e).map((a) => ({ female: a.female, country: e.habitat.classAt(a.group.hx, a.group.hz), level: levelDen(e, a.group) })),
      denGap: [],
      meals: [],
      fat: new Map(),
      grassFat: 0,
      winterIn: 0,
      winterAll: 0,
      births: [],
      out: [],
      cubNear: 0,
      cubAll: 0,
      starved: 0,
      caught: 0,
    };
    let list = bears(e);
    const lastFat = new Map<number, number>(list.map((a) => [a.id, a.fat]));
    const lastFare = new Map<number, number>(list.map((a) => [a.id, a.fare]));
    const seen = new Set<number>(list.map((a) => a.id));
    const inDen = new Set<number>();
    const denned = new Set<number>();
    let fares = Int32Array.from(bearBook(e).fares);
    let season = e.season;
    const grown = (): Animal[] => list.filter((a) => !a.mother);
    rig.days(34.5, (tick) => {
      // Fat is laid on as a mouthful is swallowed, and what it was is what the bear was eating the tick before: it may
      // have chosen something else since. A mouthful of grass must never lay on any.
      for (const a of list) {
        const was = lastFat.get(a.id) ?? a.fat;
        if (a.fat > was + 1e-9 && lastFare.get(a.id) === FARE_GRASS) y.grassFat++;
        lastFat.set(a.id, a.fat);
        lastFare.set(a.id, a.fare);
      }
      if (tick % 20 !== 0) return;
      list = bears(e);
      if (e.season !== season) {
        const now = bearBook(e).fares;
        y.meals.push(Array.from(now).map((v, i) => v - (fares[i] as number)));
        fares = Int32Array.from(now);
        // The fat of the grown at the turn into the autumn, into the winter, and into the spring.
        if (e.season === 2 || e.season === 3 || (e.season === 0 && e.day >= 28)) for (const a of grown()) y.fat.set(a.id, [...(y.fat.get(a.id) ?? []), a.fat]);
        if (e.season === 0) for (const a of list) if (a.state === ST_DEN) inDen.add(a.id);
        season = e.season;
      }
      for (const a of list) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        const m = a.mother;
        if (m) y.births.push({ inDen: m.state === ST_DEN, season: e.season });
      }
      if (e.season === 3) {
        for (const a of grown()) {
          if (a.state !== ST_DEN || denned.has(a.id)) continue;
          denned.add(a.id);
          y.denGap.push(apart(a, { x: a.group.hx, z: a.group.hz }));
        }
      }
      if (e.season === 3 && e.seasonT > 1 / 7) {
        for (const a of grown()) {
          y.winterAll++;
          if (a.state === ST_DEN) y.winterIn++;
        }
      }
      if (e.season === 0 && e.day >= 28) {
        for (const a of list) {
          if (!inDen.has(a.id) || a.state === ST_DEN) continue;
          inDen.delete(a.id);
          if (!a.mother) y.out.push({ male: !a.female, cubs: a.young > 0, t: e.seasonT });
        }
        for (const a of list) {
          const m = a.mother;
          if (!m || a.state === ST_DEN || m.state === ST_DEN) continue;
          y.cubAll++;
          if (apart(a, m) < 10) y.cubNear++;
        }
      }
    });
    const now = bearBook(e).fares;
    y.meals.push(Array.from(now).map((v, i) => v - (fares[i] as number)));
    y.starved = rig.row('bear').starved;
    y.caught = rig.eco.stats().kills.bear ?? 0;
    console.log(
      `Bears, seed 1: meals by season (grass, berries, mast, fish) ${y.meals.map((m) => m.slice(1).join('/')).join(' | ')}; fat at autumn, winter, spring ${[...y.fat.values()].map((f) => f.map((v) => v.toFixed(2)).join('>')).join(', ')}; in their dens ${((100 * y.winterIn) / Math.max(1, y.winterAll)).toFixed(1)}% of the winter; ${y.births.length} cubs; out in the spring ${y.out.map((o) => `${o.male ? 'M' : o.cubs ? 'F+cubs' : 'F'} ${o.t.toFixed(3)}`).join(', ')}; cubs near their mother ${((100 * y.cubNear) / Math.max(1, y.cubAll)).toFixed(0)}%; lay down in their dens ${y.denGap.map((g) => g.toFixed(2)).join(', ')} m from the middle`,
    );
    year = y;
  }, 600_000);

  it('are put down two of each sex, each with a den on level ground in the wood or on the high ground', () => {
    const y = year as Year;
    expect(y.start.length).toBe(4);
    expect(y.start.filter((s) => s.female).length).toBe(2);
    for (const s of y.start) expect([H_WOOD, H_HIGH]).toContain(s.country);
    for (const s of y.start) expect(s.level).toBe(true);
  });

  it('eat what the season gives: grass and mast in the spring, berries and fish in the summer, mast in the autumn', () => {
    const y = year as Year;
    expect(y.meals.length).toBe(5);
    const [spring, summer, autumn, winter] = y.meals as [number[], number[], number[], number[]];
    // No berries ripen in the spring, nor nuts in the summer.
    expect(spring[FARE_BERRY]).toBe(0);
    expect(spring[FARE_GRASS]).toBeGreaterThan(0);
    expect((spring[FARE_MAST] as number) + (spring[FARE_FISH] as number)).toBeGreaterThan(0);
    expect(summer[FARE_BERRY]).toBeGreaterThan(0);
    expect(summer[FARE_FISH]).toBeGreaterThan(0);
    expect(summer[FARE_MAST]).toBe(0);
    for (let f = 0; f < FARES; f++) if (f !== FARE_MAST) expect(autumn[FARE_MAST], `mast against fare ${f} in the autumn`).toBeGreaterThan(autumn[f] as number);
    expect(autumn[FARE_BERRY]).toBeGreaterThan(0);
    // In the winter they sleep.
    const total = (m: number[]): number => m.reduce((n, v) => n + v, 0);
    expect(total(winter)).toBeLessThan(total(autumn) * 0.1);
    // Every fish eaten was one caught, and nearly every one caught was eaten.
    const fish = y.meals.reduce((n, m) => n + (m[FARE_FISH] as number), 0);
    expect(y.caught).toBeGreaterThanOrEqual(fish);
    expect(y.caught).toBeLessThanOrEqual(fish + 3);
  });

  it('lay on fat through the autumn, never from grass, and live on it through the winter without starving', () => {
    const y = year as Year;
    expect(y.grassFat).toBe(0);
    expect(y.fat.size).toBe(4);
    const autumnEnd: number[] = [];
    for (const [id, f] of y.fat) {
      expect(f.length, `#${id}`).toBe(3);
      const [before, into, after] = f as [number, number, number];
      expect(into, `#${id} over the autumn`).toBeGreaterThan(before + 0.2);
      expect(after, `#${id} over the winter`).toBeLessThan(into - 0.15);
      autumnEnd.push(into);
    }
    expect(autumnEnd.reduce((n, v) => n + v, 0) / autumnEnd.length).toBeGreaterThan(0.6);
    expect(y.starved).toBe(0);
  });

  it('sleep the winter in their dens, and come out in the spring he-bears first and she-bears with cubs last', () => {
    const y = year as Year;
    // Each lies down in the middle of its den, on the level ground there.
    expect(y.denGap.length).toBe(4);
    for (const gap of y.denGap) expect(gap).toBeLessThan(1.05);
    expect(y.winterAll).toBeGreaterThan(1000);
    expect(y.winterIn / y.winterAll).toBeGreaterThan(0.95);
    const males = y.out.filter((o) => o.male);
    const mothers = y.out.filter((o) => o.cubs);
    expect(males.length).toBeGreaterThan(0);
    expect(mothers.length).toBeGreaterThan(0);
    expect(Math.max(...males.map((o) => o.t))).toBeLessThan(Math.min(...mothers.map((o) => o.t)));
  });

  it('have their cubs in the den in the winter, and the cubs keep to their mother when she brings them out', () => {
    const y = year as Year;
    expect(y.births.length).toBeGreaterThan(0);
    for (const b of y.births) expect(b).toEqual({ inDen: true, season: 3 });
    expect(y.cubAll).toBeGreaterThan(100);
    expect(y.cubNear / y.cubAll).toBeGreaterThan(0.85);
  });
});

/** Whether a cub lies against its mother's side: clear of her body, and no further off than another of her litter would be. */
function flank(c: Animal, m: Animal): boolean {
  const dx = c.x - m.x;
  const dz = c.z - m.z;
  const across = Math.abs(dx * Math.cos(m.yaw) - dz * Math.sin(m.yaw));
  const along = Math.abs(dx * Math.sin(m.yaw) + dz * Math.cos(m.yaw));
  return across > 0.34 * m.scale && across < 1 && along < 0.6;
}

/** A she-bear and a he-bear on the fixture with nothing else, the she-bear well fed. */
function pair(startDay: number, startHour: number, people: EntityView[] = []): { rig: Rig; e: Eco; she: Animal; he: Animal } {
  const rig = makeRig({ seed: 1, startDay, startHour, weather: 'clear', people, eco: { populations: { ...NO_ANIMALS, bear: 2 }, immigration: false } });
  const e = state(rig);
  const she = bears(e).find((a) => a.female) as Animal;
  const he = bears(e).find((a) => !a.female) as Animal;
  for (const a of [she, he]) a.hunger = 0.1;
  return { rig, e, she, he };
}

describe('cubs and the den', () => {
  it('a she-bear that goes into her den too lean to feed cubs loses them, and one fat enough has them there', () => {
    for (const fat of [0.3, 0.8]) {
      const { rig, e, she } = pair(21, 1);
      she.fat = fat;
      // She conceived in the summer: the cubs are due a day and a half into the winter.
      she.dueAt = e.now + 1.5 * DAY_SECONDS;
      rig.days(4);
      expect(she.state, `fat ${fat}`).toBe(ST_DEN);
      expect(she.dueAt, `fat ${fat}`).toBe(0);
      if (fat < 0.5) {
        expect(bearBook(e).lost).toBe(1);
        expect(she.young).toBe(0);
        expect(rig.row('bear').births).toBe(0);
      } else {
        expect(bearBook(e).lost).toBe(0);
        expect(she.young).toBeGreaterThan(0);
        const cubs = bears(e).filter((a) => a.mother === she);
        expect(cubs.length).toBe(she.young);
        for (const c of cubs) {
          expect(c.state).toBe(ST_DEN);
          // Against her flank, where they can be seen: born in her place, they lay inside her. And lying as she lies.
          expect(flank(c, she), `cub #${c.id}`).toBe(true);
          expect(c.yaw).toBeCloseTo(she.yaw, 5);
        }
        // And not in one heap.
        for (let i = 1; i < cubs.length; i++) expect(apart(cubs[i]!, cubs[0]!)).toBeGreaterThan(0.15);
        // She feeds them from her fat.
        expect(she.fat).toBeLessThan(fat);
      }
    }
  });

  it('a she-bear who is not in her den when her cubs are due does not have them in the open, and a day on has lost them', () => {
    // Out in the summer, as no she-bear should be with cubs due.
    const { rig, e, she } = pair(9, 11);
    she.fat = 0.8;
    she.dueAt = e.now + 0.05 * DAY_SECONDS;
    rig.days(0.5);
    expect(she.dueAt).toBeGreaterThan(0);
    expect(rig.row('bear').births).toBe(0);
    rig.days(1);
    expect(she.dueAt).toBe(0);
    expect(bearBook(e).lost).toBe(1);
    expect(she.young).toBe(0);
    expect(rig.row('bear').births).toBe(0);
  });

  it('young bears winter a second time in their mother\'s den and leave her in the spring for dens of their own', () => {
    // The last day of the autumn of their second year: two cubs born in the winter before, still at her heels.
    const { rig, e, she } = pair(48, 12);
    she.fat = 0.9;
    const cubs: Animal[] = [];
    for (const female of [false, true]) {
      const c = addAnimal(e, she.sp, she.group, 26, female);
      c.mother = she;
      she.young++;
      c.hunger = 0.1;
      placeWalker(e, c, she.x, she.cy, she.z + 0.4, standHeight(e.world, she.cx, she.cy, she.cz, WALK_OPT));
      e.hash.insert(c);
      cubs.push(c);
    }
    let winterIn = 0;
    let winterAll = 0;
    rig.days(12, (tick) => {
      if (tick % 50 !== 0 || e.season !== 3 || e.seasonT < 1 / 7) return;
      for (const c of cubs) {
        winterAll++;
        if (c.mother === she && c.state === ST_DEN && she.state === ST_DEN && flank(c, she)) winterIn++;
      }
    });
    expect(winterAll).toBeGreaterThan(100);
    expect(winterIn / winterAll).toBeGreaterThan(0.95);
    // Weaned in the spring, they have gone to dens of their own, not too near hers and not too far.
    expect(e.season).toBe(0);
    for (const c of cubs) {
      expect(c.alive).toBe(true);
      expect(c.mother).toBeNull();
      expect(c.group).not.toBe(she.group);
      const d = Math.hypot(c.group.hx - she.group.hx, c.group.hz - she.group.hz);
      expect(d).toBeGreaterThanOrEqual(39);
      expect(d).toBeLessThanOrEqual(221);
      expect(levelDen(e, c.group)).toBe(true);
    }
    expect(she.young).toBe(0);
    expect(rig.row('bear').starved).toBe(0);
  });
});

describe('bears and people', () => {
  it('a bear runs from someone who comes near, but one asleep in its den only lifts its head', () => {
    const people: EntityView[] = [];
    const summer = pair(9, 11, people);
    const bear = summer.he;
    people.push(makeView(1, 'villager', bear.x + 15, bear.y, bear.z));
    summer.rig.ticks(40);
    expect(bear.state).toBe(ST_FLEE);
    expect(bear.why).toBe(WHY_PERSON);

    const near: EntityView[] = [];
    const winter = pair(23, 11, near);
    winter.rig.days(1);
    const sleeper = winter.he;
    expect(sleeper.state).toBe(ST_DEN);
    expect(sleeper.anim).toBe('sleep');
    near.push(makeView(1, 'villager', sleeper.x + 5, sleeper.y, sleeper.z));
    winter.rig.ticks(60);
    expect(sleeper.state).toBe(ST_DEN);
    expect(sleeper.anim).toBe('sit');
    near.length = 0;
    winter.rig.ticks(400);
    expect(sleeper.state).toBe(ST_DEN);
    expect(sleeper.anim).toBe('sleep');
  });
});
