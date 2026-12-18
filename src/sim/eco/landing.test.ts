// A bird comes down where it meant to, and is not left inside a block. A flock
// going to roost comes down on the leaves, even one that was feeding on the
// ground so close by its roost that it had all but arrived before it set off:
// such a flock once slept where it stood, on the open ground. And a bird whose
// bough a tree grows round while it sleeps goes up out of it: an owl once slept
// on inside the crown of its nest tree for a day.

import { describe, expect, it } from 'vitest';
import { B, IS_LEAVES, WATER_LEVEL } from '../../world/blocks';
import { perchAt } from './birds';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, misplaced } from './testkit';
import { type Animal, FM_FORAGE, FM_ROOST, MODE_FLY, MODE_STILL, ST_ROOST } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});
const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const songbirds = (rig: Rig): Animal[] => rig.living('songbird').map((v) => v as unknown as Animal);
const owls = (rig: Rig): Animal[] => rig.living('owl').map((v) => v as unknown as Animal);
const geese = (rig: Rig): Animal[] => rig.living('goose').map((v) => v as unknown as Animal);
const onLeaves = (rig: Rig, a: Animal): boolean => IS_LEAVES[rig.world.get(a.cx, Math.floor(a.y + 0.01) - 1, a.cz)] === 1;

/** The cell a bird's body is in, as the check for animals inside blocks reads it. */
const bodyCell = (a: Animal): [number, number, number] => [a.cx, Math.floor(a.y + 0.4), a.cz];

describe('where a bird comes down', () => {
  it('songbirds feeding on the ground beside their roost at dusk go up into the trees to sleep, every one of them', () => {
    // A summer evening, a few minutes before the flock is called to roost.
    const rig = makeRig({ ...only({ songbird: 8 }), startDay: 8, startHour: 20.15, weather: 'clear' });
    const e = state(rig);
    const w = rig.world;
    const g = (songbirds(rig)[0] as Animal).group;
    expect(g.members.length).toBe(8);
    // Each one down on open ground a few blocks from the middle of the roost: grass or forest floor, under the sky.
    const spots: [number, number, number][] = [];
    for (let r = 3; r <= 9 && spots.length < g.members.length; r++) {
      for (let k = 0; k < 16 && spots.length < g.members.length; k++) {
        const x = Math.floor(g.hx + Math.sin(k * 0.39) * r);
        const z = Math.floor(g.hz + Math.cos(k * 0.39) * r);
        const h = w.height(x, z);
        const top = w.get(x, h - 1, z);
        if ((top === B.grass || top === B.forest_floor) && !spots.some(([sx, , sz]) => sx === x && sz === z)) spots.push([x, h, z]);
      }
    }
    expect(spots.length).toBe(g.members.length);
    g.members.forEach((a, i) => {
      const [x, y, z] = spots[i] as [number, number, number];
      perchAt(e, a, x + 0.5, y, z + 0.5);
    });
    g.mode = FM_FORAGE;
    g.ax = g.mx;
    g.az = g.mz;
    g.until = e.now + 5;
    for (const a of g.members) expect(onLeaves(rig, a), `#${a.id} starts on the ground`).toBe(false);

    rig.ticks(2 * 60 * 10);
    expect(rig.clock.hour).toBeGreaterThan(22);
    expect(g.mode).toBe(FM_ROOST);
    for (const a of songbirds(rig)) {
      expect(a.anim, `#${a.id}`).toBe('sleep');
      expect(onLeaves(rig, a), `#${a.id} at ${a.x.toFixed(1)},${a.y.toFixed(1)},${a.z.toFixed(1)} on the leaves`).toBe(true);
    }
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('an owl asleep on its nest when the crown grows up round it goes up out of the leaves, and settles again on the new top', () => {
    const rig = makeRig({ seed: 1, ...only({ owl: 2 }), startDay: 8, startHour: 11, weather: 'clear' });
    const w = rig.world;
    rig.ticks(600);
    const owl = owls(rig).find((a) => a.state === ST_ROOST && a.mode === MODE_STILL && onLeaves(rig, a)) as Animal;
    expect(owl, 'an owl asleep on its nest at midday').toBeDefined();
    // The crown grows a block, up through the sleeping bird (and its mate, if it sleeps there too): the nest's column
    // is one leaf taller.
    const [x, y, z] = bodyCell(owl);
    const leaf = w.get(x, y - 1, z);
    expect(IS_LEAVES[leaf]).toBe(1);
    w.set(x, y, z, leaf);
    const buried = owls(rig).filter((a) => bodyCell(a).join() === [x, y, z].join());
    expect(misplaced(w, rig.eco.views).length).toBe(buried.length);
    // Out of it at the next thought, and back down on the crown's new top before long, asleep again.
    rig.ticks(300);
    expect(misplaced(w, rig.eco.views)).toEqual([]);
    rig.ticks(1800);
    for (const a of buried) {
      expect(a.state, `#${a.id}`).toBe(ST_ROOST);
      expect(a.mode, `#${a.id}`).toBe(MODE_STILL);
      expect(onLeaves(rig, a), `#${a.id}`).toBe(true);
      expect(Math.floor(a.y + 0.01), `#${a.id}`).toBe(y + 1);
    }
    expect(misplaced(w, rig.eco.views)).toEqual([]);
  });

  it('a songbird asleep on a bough that the tree grows round goes up out of it, and roosts again on the leaves', () => {
    const rig = makeRig({ ...only({ songbird: 8 }), startDay: 8, startHour: 23, weather: 'clear' });
    const w = rig.world;
    rig.ticks(300);
    const bird = songbirds(rig).find((a) => a.state === ST_ROOST && onLeaves(rig, a)) as Animal;
    expect(bird, 'a songbird asleep on the leaves').toBeDefined();
    const [x, y, z] = bodyCell(bird);
    w.set(x, y, z, w.get(x, y - 1, z));
    expect(misplaced(w, rig.eco.views).length).toBe(1);
    rig.ticks(300);
    expect(misplaced(w, rig.eco.views)).toEqual([]);
    rig.ticks(1800);
    expect(bird.state).toBe(ST_ROOST);
    expect(onLeaves(rig, bird)).toBe(true);
    expect(misplaced(w, rig.eco.views)).toEqual([]);
  });

  it('a goose grazing where a block is put down on it gets out of it, and is down again on open ground', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 22, startHour: 9, weather: 'clear' });
    const w = rig.world;
    const onField = (a: Animal): boolean => a.mode === MODE_STILL && !WATER_LEVEL[w.get(a.cx, a.cy, a.cz)];
    for (let t = 0; t < 6000 && !geese(rig).some(onField); t += 10) rig.ticks(10);
    const goose = geese(rig).find(onField) as Animal;
    expect(goose, 'a goose standing on its field').toBeDefined();
    const [x, y, z] = bodyCell(goose);
    w.set(x, y, z, B.stone);
    expect(misplaced(w, rig.eco.views).length).toBe(1);
    rig.ticks(300);
    expect(misplaced(w, rig.eco.views)).toEqual([]);
    rig.ticks(1800);
    expect(goose.mode).not.toBe(MODE_FLY);
    expect(misplaced(w, rig.eco.views)).toEqual([]);
  });
});
