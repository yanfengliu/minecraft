// What a duck finds on its water. It feeds only while it is up-ended, so the
// share of its day spent paddling between one place and the next decides
// whether it holds its weight: that share must not grow with the width of the
// water, and what is left must see a raft through the shortest days of the
// year.

import { describe, expect, it } from 'vitest';
import { B } from '../../world/blocks';
import { type World, createFlatWorld } from '../../world/world';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig } from './testkit';
import { type Animal, FM_FORAGE, FM_ROOST, type Group, ST_DABBLE } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const ducks = (rig: Rig): Animal[] => rig.living('duck').map((v) => v as unknown as Animal);

/** Level country with one sheet of still water in the middle of it, `w` blocks by `d`. */
function lake(w: number, d: number): World {
  const size = 128;
  const world = createFlatWorld(size, size);
  world.trackDirty = false;
  const x0 = (size - w) >> 1;
  const z0 = (size - d) >> 1;
  for (let z = z0; z < z0 + d; z++) {
    for (let x = x0; x < x0 + w; x++) {
      world.setRaw(x, 31, z, B.water_source);
      world.setRaw(x, 30, z, B.water_source);
    }
  }
  world.recomputeHeightmap();
  world.trackDirty = true;
  return world;
}

const WIDE = { w: 64, d: 44 };
const POND = { w: 14, d: 14 };
/** The first day of winter, the shortest of the year. */
const SOLSTICE = 21;

/** A raft of hungry ducks on water of this size, at the turn of the year. */
function raft(size: { w: number; d: number }, seed: number, weather: 'clear' | 'rain' = 'clear', startHour = 6.5): Rig {
  const rig = makeRig({ world: lake(size.w, size.d), ...only({ duck: 8 }), seed, startDay: SOLSTICE, startHour, weather });
  expect(ducks(rig).length).toBe(8);
  for (const a of ducks(rig)) a.hunger = 0.5;
  return rig;
}

/** The share of a day the ducks spend up-ended, and the share of it their rafts spend feeding. */
function day(rig: Rig): { dabbling: number; feeding: number } {
  let dabbling = 0;
  let feeding = 0;
  let birds = 0;
  rig.days(1, () => {
    for (const a of ducks(rig)) {
      birds++;
      if (a.state === ST_DABBLE) dabbling++;
      if (a.group.mode === FM_FORAGE) feeding++;
    }
  });
  return { dabbling: dabbling / birds, feeding: feeding / birds };
}

const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('ducks dabbling', () => {
  it('a duck spends as much of its feeding time up-ended on wide water as on a pond', () => {
    const wide: number[] = [];
    const pond: number[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      const onWide = day(raft(WIDE, seed));
      const onPond = day(raft(POND, seed));
      // Both feed all the short day, so it is the same day for both.
      expect(onWide.feeding).toBeGreaterThan(0.3);
      expect(onPond.feeding).toBeGreaterThan(0.3);
      wide.push(onWide.dabbling / onWide.feeding);
      pond.push(onPond.dabbling / onPond.feeding);
    }
    expect(mean(wide)).toBeGreaterThan(mean(pond) * 0.9);
    // And on either, more of the time up-ended than paddling.
    expect(mean(wide)).toBeGreaterThan(0.5);
    expect(mean(pond)).toBeGreaterThan(0.5);
  });

  it('a raft on wide water holds its weight through the shortest days of the year', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const rig = raft(WIDE, seed);
      rig.days(3);
      const hunger = ducks(rig).map((a) => a.hunger);
      expect(hunger.length).toBe(8);
      expect(mean(hunger)).toBeLessThan(0.45);
      expect(Math.max(...hunger)).toBeLessThan(0.6);
    }
  });

  it('rain does not keep a raft asleep: ducks are up and feeding through a wet day', () => {
    const HOUR = 600;
    // From midnight: the rain takes four hours to come on.
    const rig = raft(POND, 1, 'rain', 0);
    const rafts = (): Group[] => [...new Set(ducks(rig).map((a) => a.group))];
    // Six in the morning, raining, and asleep: sunrise at the turn of the year is a little before eight.
    rig.ticks(6 * HOUR);
    expect(state(rig).raining).toBe(true);
    for (const g of rafts()) expect(g.mode).toBe(FM_ROOST);
    // From nine to three, still raining, they feed as on a dry day.
    rig.ticks(3 * HOUR);
    let dabbling = 0;
    let birds = 0;
    rig.ticks(6 * HOUR, () => {
      expect(state(rig).raining).toBe(true);
      for (const a of ducks(rig)) {
        birds++;
        if (a.state === ST_DABBLE) dabbling++;
      }
    });
    for (const g of rafts()) expect(g.mode).not.toBe(FM_ROOST);
    expect(dabbling / birds).toBeGreaterThan(0.4);
  });
});
