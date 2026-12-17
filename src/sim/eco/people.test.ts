// Wild animals and people, and a fox whose rabbits have gone. An animal that
// runs from somebody runs the way that leads away from everybody; it does not
// walk straight back into a person standing in its way, but goes round, or
// lies up where it is while they are at its door; and a fox with nothing left
// to hunt round its den goes to where there is, and the den follows it.

import { describe, expect, it } from 'vitest';
import { B } from '../../world/blocks';
import { isStandable, standHeight } from '../../world/walk';
import { type World, createFlatWorld } from '../../world/world';
import type { EntityView } from '../api';
import { H_MEADOW, H_WOOD } from './country';
import { WALK_OPT, placeWalker } from './motion';
import { kill } from './population';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, makeView } from './testkit';
import { type Animal, DIED_AGE, type Group, ST_FLEE, ST_SLEEP } from './types';

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** One fox by its den at midday, with the warrens it lives off, and a list to put people in. */
function foxAtHome(seed = 1): { rig: Rig; e: Eco; fox: Animal; den: Group; people: EntityView[] } {
  const people: EntityView[] = [];
  const rig = makeRig({ seed, eco: { populations: { ...NO_ANIMALS, rabbit: 32, fox: 1 }, immigration: false }, startDay: 9, startHour: 11, weather: 'clear', people });
  const e = state(rig);
  const fox = rig.living('fox')[0] as unknown as Animal;
  // Fed: it has no errand but its rest.
  fox.hunger = 0.1;
  return { rig, e, fox, den: fox.group, people };
}

/** The cell a walker's feet are in at a place: the ground under the trees, not the top of them. -1 where nothing can stand. */
function ground(rig: Rig, x: number, z: number): number {
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  for (let y = rig.world.height(cx, cz) + 1; y > 1; y--) if (isStandable(rig.world, cx, y, cz, WALK_OPT)) return y;
  return -1;
}

/** Somebody standing at a place, on the ground there. */
function person(rig: Rig, id: number, x: number, z: number): EntityView {
  const y = ground(rig, x, z);
  return makeView(id, 'villager', x, y < 0 ? rig.world.height(Math.floor(x), Math.floor(z)) + 1 : y, z);
}

/** Run, counting the times the animal takes fright, and noting how near it came to each person after the first. */
function run(rig: Rig, a: Animal, people: readonly EntityView[], ticks: number, until?: () => boolean): { flights: number; nearestAfter: number } {
  let flights = 0;
  let fleeing = a.state === ST_FLEE;
  let nearestAfter = Infinity;
  let done = false;
  rig.ticks(ticks, () => {
    if (done) return;
    const now = a.state === ST_FLEE;
    if (now && !fleeing) flights++;
    fleeing = now;
    if (flights > 0 && !now) for (const p of people) nearestAfter = Math.min(nearestAfter, dist(a, p));
    if (until?.()) done = true;
  });
  return { flights, nearestAfter };
}

/** Set the fox down on open ground some way from its den, with dry land between. Returns false if the country has no such place. */
function setAway(rig: Rig, fox: Animal, den: Group, from: number, to: number): boolean {
  const e = state(rig);
  const spot = { x: 0, y: 0, z: 0 };
  for (let t = 0; t < 60; t++) {
    if (!e.habitat.pickNear(t & 1 ? H_WOOD : H_MEADOW, den.hx, den.hz, from, to, e.rng, spot, 4)) continue;
    if (e.habitat.crossesWater(den.hx, den.hz, spot.x, spot.z)) continue;
    const cx = Math.floor(spot.x);
    const cz = Math.floor(spot.z);
    const cy = ground(rig, cx, cz);
    if (cy < 0) continue;
    placeWalker(e, fox, cx + 0.5, cy, cz + 0.5, standHeight(e.world, cx, cy, cz, WALK_OPT));
    e.hash.moved(fox);
    return true;
  }
  return false;
}

describe('wild animals and people', () => {
  it('one that runs from a person runs the way that leads away from everybody', () => {
    for (const seed of [1, 2, 3]) {
      const { rig, fox, people } = foxAtHome(seed);
      // One comes up on it, and another is standing where straight away from the first would take it.
      const at = { x: fox.x, z: fox.z };
      people.push(person(rig, 1, at.x + 8, at.z), person(rig, 2, at.x - 26, at.z));
      const seen = run(rig, fox, people, 300);
      expect(seen.flights, `seed ${seed}: times it took fright`).toBe(1);
      // It ends clear of both, not between them.
      for (const p of people) expect(dist(fox, p), `seed ${seed}: clear of person ${p.id}`).toBeGreaterThan(fox.sp.flight);
    }
  });

  it('does not run onto the ground it keeps off, and is not brought up short by it', () => {
    // Open, level country, so that nothing but the choice of a way decides how far it gets.
    const area = { x: 62, z: 96, radius: 18 };
    const people: EntityView[] = [];
    const rig = makeRig({ world: createFlatWorld(192, 192), eco: { avoid: [area], populations: { ...NO_ANIMALS, rabbit: 16, fox: 1 }, immigration: false }, startDay: 9, startHour: 11, weather: 'clear', people });
    const e = state(rig);
    const fox = rig.living('fox')[0] as unknown as Animal;
    fox.hunger = 0.1;
    // The village is on one side of it, and somebody comes at it from the other.
    const cy = ground(rig, 96, 96);
    expect(cy).toBeGreaterThan(0);
    placeWalker(e, fox, 96.5, cy, 96.5, standHeight(e.world, 96, cy, 96, WALK_OPT));
    e.hash.moved(fox);
    people.push(person(rig, 1, fox.x + 8, fox.z));
    const from = { x: fox.x, z: fox.z };
    let inside = 0;
    let flights = 0;
    let fleeing = false;
    let ran = 0;
    rig.ticks(300, () => {
      if (fox.state === ST_FLEE && !fleeing) flights++;
      fleeing = fox.state === ST_FLEE;
      if (fleeing && flights === 1) ran = dist(fox, from);
      if (dist(fox, area) < area.radius - 1) inside++;
    });
    expect(flights).toBe(1);
    expect(inside, 'ticks spent on the ground it keeps off').toBe(0);
    // It ran its full distance, round the edge of it.
    expect(ran, 'how far it ran').toBeGreaterThan(22);
  });

  it('going home, it goes round somebody standing in its way', () => {
    for (const seed of [1, 2, 3]) {
      const { rig, fox, den, people } = foxAtHome(seed);
      expect(setAway(rig, fox, den, 58, 80), `seed ${seed}: a place to start from`).toBe(true);
      const start = { x: fox.x, z: fox.z };
      // Half way home, and there for the day.
      people.push(person(rig, 1, (start.x + den.hx) / 2, (start.z + den.hz) / 2));
      const seen = run(rig, fox, people, 1800, () => dist(fox, { x: den.hx, z: den.hz }) < 5);
      expect(seen.flights, `seed ${seed}: times it took fright`).toBeLessThanOrEqual(1);
      expect(dist(fox, { x: den.hx, z: den.hz }), `seed ${seed}: home`).toBeLessThan(5);
      // Once it knew they were there it did not come within their reach again.
      expect(seen.nearestAfter, `seed ${seed}: how near it passed`).toBeGreaterThan(fox.sp.flight);
    }
  });

  it('with somebody at its den it lies up where it is, and goes home when they have gone', () => {
    const { rig, fox, den, people } = foxAtHome(1);
    expect(setAway(rig, fox, den, 58, 80)).toBe(true);
    people.push(person(rig, 1, den.hx + 3, den.hz + 3));
    // It goes home, finds them there and runs: once. Then it sleeps out, clear of them, and does not try the door again.
    const seen = run(rig, fox, people, 1100);
    expect(seen.flights).toBe(1);
    expect(seen.nearestAfter).toBeGreaterThan(fox.sp.flight);
    expect(fox.state).toBe(ST_SLEEP);
    expect(dist(fox, { x: den.hx, z: den.hz })).toBeGreaterThan(fox.sp.flight);
    const lay = { x: fox.x, z: fox.z };
    // Still there an hour on, in the same place.
    expect(run(rig, fox, people, 300).flights).toBe(0);
    expect(dist(fox, lay)).toBeLessThan(1);
    // They leave. Within a few hours it is home.
    people.length = 0;
    run(rig, fox, people, 2400, () => dist(fox, { x: den.hx, z: den.hz }) < 5);
    expect(dist(fox, { x: den.hx, z: den.hz })).toBeLessThan(5);
  });
});

describe('a fox whose rabbits have gone', () => {
  /** Empty every warren the fox can walk straight to from its den, leaving those over water or far off. Returns what is left. */
  function emptyItsCountry(e: Eco, den: Group): Group[] {
    const left: Group[] = [];
    for (const g of e.groups) {
      if (g.sp.kind !== 'rabbit') continue;
      if (Math.hypot(g.hx - den.hx, g.hz - den.hz) <= 150 && !e.habitat.crossesWater(den.hx, den.hz, g.hx, g.hz)) {
        for (const a of [...g.members]) kill(e, a, DIED_AGE);
      } else left.push(g);
    }
    return left;
  }

  it('goes to the nearest there are, round the water if it must, and its den follows it', () => {
    for (const seed of [1, 3]) {
      const rig = makeRig({ seed, eco: { populations: { ...NO_ANIMALS, rabbit: 32, fox: 1 }, immigration: false }, startDay: 9, startHour: 16, weather: 'clear' });
      const e = state(rig);
      const fox = rig.living('fox')[0] as unknown as Animal;
      const den = fox.group;
      const was = { x: den.hx, z: den.hz };
      // The day's look at what the den has to live on is taken with the rabbits still there; then they go.
      rig.ticks(100);
      const left = emptyItsCountry(e, den);
      // What is left is over water from the den: the test means something.
      expect(left.length, `seed ${seed}: warrens left`).toBeGreaterThan(0);
      for (const g of left) expect(e.habitat.crossesWater(was.x, was.z, g.hx, g.hz) || Math.hypot(g.hx - was.x, g.hz - was.z) > 150, `seed ${seed}`).toBe(true);
      fox.hunger = 0.7;
      // The first night, before anything has been decided about its den, it is already over there.
      let nearest = Infinity;
      rig.ticks(Math.round(7.5 * 600), () => {
        for (const g of left) nearest = Math.min(nearest, Math.hypot(g.hx - fox.x, g.hz - fox.z));
      });
      expect(Math.hypot(den.hx - was.x, den.hz - was.z), `seed ${seed}: the den that evening`).toBe(0);
      expect(nearest, `seed ${seed}: how near the rabbits it came that night`).toBeLessThan(30);
      rig.days(4);
      expect(fox.alive, `seed ${seed}: it lived`).toBe(true);
      // The den is by rabbits now, with no water between it and them.
      const by = left.filter((g) => !g.gone && g.members.length >= 3 && Math.hypot(g.hx - den.hx, g.hz - den.hz) <= 110 && !e.habitat.crossesWater(den.hx, den.hz, g.hx, g.hz));
      expect(Math.hypot(den.hx - was.x, den.hz - was.z), `seed ${seed}: how far the den moved`).toBeGreaterThan(30);
      expect(by.length, `seed ${seed}: warrens the den is by`).toBeGreaterThan(0);
      // And it is living off them.
      expect(rig.eco.stats().kills.fox ?? 0, `seed ${seed}: kills`).toBeGreaterThan(0);
      expect(fox.hunger, `seed ${seed}: hunger`).toBeLessThan(0.85);
    }
  });

  /** Level country cut nearly in two by a long lake, with a neck of land at one end of it. */
  function cutCountry(): World {
    const world = createFlatWorld(448, 96);
    world.trackDirty = false;
    for (let z = 0; z < 72; z++) {
      for (let x = 216; x < 232; x++) {
        world.setRaw(x, 31, z, B.water_source);
        world.setRaw(x, 30, z, B.water_source);
      }
    }
    world.recomputeHeightmap();
    world.trackDirty = true;
    return world;
  }

  it('goes a day\'s walk for the nearest of them when there are none nearer, and settles there', () => {
    // A country where the only rabbits left are on the far side of the lake and well outside the fox's own,
    // in more than one place, one of them plainly the nearest.
    const from = (g: Group, den: Group): number => Math.hypot(g.hx - den.hx, g.hz - den.hz);
    let found: { rig: Rig; e: Eco; fox: Animal; den: Group; left: Group[] } | null = null;
    for (let seed = 1; seed <= 16 && !found; seed++) {
      const rig = makeRig({ seed, world: cutCountry(), eco: { populations: { ...NO_ANIMALS, rabbit: 40, fox: 1 }, immigration: false }, startDay: 9, startHour: 16, weather: 'clear' });
      const e = state(rig);
      const fox = rig.living('fox')[0] as unknown as Animal;
      const den = fox.group;
      rig.ticks(100);
      const east = den.hx > 224;
      const left: Group[] = [];
      for (const g of e.groups) {
        if (g.sp.kind !== 'rabbit') continue;
        if (g.hx > 224 === east || Math.hypot(g.hx - den.hx, g.hz - den.hz) < 170) for (const a of [...g.members]) kill(e, a, DIED_AGE);
        else left.push(g);
      }
      left.sort((p, q) => from(p, den) - from(q, den));
      const plain = left.length > 1 && from(left[1] as Group, den) - from(left[0] as Group, den) > 30;
      if (plain && left.every((g) => e.habitat.crossesWater(den.hx, den.hz, g.hx, g.hz))) found = { rig, e, fox, den, left };
    }
    expect(found, 'a country that sets the question').not.toBeNull();
    const { rig, e, fox, den, left } = found as NonNullable<typeof found>;
    const was = { x: den.hx, z: den.hz };
    fox.hunger = 0.7;
    // That night, with its den still where it was, it has gone round the lake to the nearest of them.
    const first = left[0] as Group;
    let nearest = Infinity;
    rig.ticks(Math.round(7.5 * 600), () => {
      nearest = Math.min(nearest, Math.hypot(first.hx - fox.x, first.hz - fox.z));
    });
    expect(Math.hypot(den.hx - was.x, den.hz - was.z), 'the den that evening').toBe(0);
    expect(nearest, 'how near the nearest warren it came that night').toBeLessThan(30);
    rig.days(3);
    expect(fox.alive).toBe(true);
    const by = left.filter((g) => !g.gone && g.members.length >= 3 && Math.hypot(g.hx - den.hx, g.hz - den.hz) <= 110 && !e.habitat.crossesWater(den.hx, den.hz, g.hx, g.hz));
    expect(by.length, 'warrens the den is by').toBeGreaterThan(0);
    expect(rig.eco.stats().kills.fox ?? 0, 'kills').toBeGreaterThan(0);
    expect(fox.hunger).toBeLessThan(0.85);
  });
});
