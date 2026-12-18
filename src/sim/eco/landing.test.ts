// A flock that comes down comes down where it meant to: on the leaves when it
// goes to roost, even when it was feeding on the ground so close by its roost
// that it had all but arrived before it set off. Such a flock once slept where
// it stood, on the open ground.

import { describe, expect, it } from 'vitest';
import { B, IS_LEAVES } from '../../world/blocks';
import { perchAt } from './birds';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, misplaced } from './testkit';
import { type Animal, FM_FORAGE, FM_ROOST } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});
const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const songbirds = (rig: Rig): Animal[] => rig.living('songbird').map((v) => v as unknown as Animal);
const onLeaves = (rig: Rig, a: Animal): boolean => IS_LEAVES[rig.world.get(a.cx, Math.floor(a.y + 0.01) - 1, a.cz)] === 1;

describe('where a flock comes down', () => {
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
});
