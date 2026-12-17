// Where animals make their homes, and when they give them up: a fox digs in
// by the rabbits it lives on and moves when they are gone.

import { describe, expect, it } from 'vitest';
import type { EntityView } from '../api';
import { NO_ANIMALS, type Rig, makeRig } from './testkit';
import type { Animal, Group } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const animals = (rig: Rig, kind: string): Animal[] => rig.living(kind).map((v: EntityView) => v as unknown as Animal);

/** The groups the living animals of a kind belong to. */
function groups(rig: Rig, kind: string): Group[] {
  return [...new Set(animals(rig, kind).map((a) => a.group))];
}

const apart = (a: Group, b: Group): number => Math.hypot(a.hx - b.hx, a.hz - b.hz);

/** How far a den is from the nearest warren with rabbits enough to be worth a fox's while. */
function toRabbits(rig: Rig, den: Group): number {
  let best = Infinity;
  for (const w of groups(rig, 'rabbit')) if (w.members.length >= 3) best = Math.min(best, apart(den, w));
  return best;
}

describe('fox dens', () => {
  it('a fox digs in a short walk from rabbits, clear of the other dens', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const rig = makeRig({ ...only({ rabbit: 24, fox: 3 }), seed, startDay: 8 });
      expect(groups(rig, 'rabbit').length).toBe(3);
      const dens = groups(rig, 'fox');
      expect(dens.length).toBe(3);
      for (const den of dens) {
        const d = toRabbits(rig, den);
        expect(d, `seed ${seed}: den at ${den.hx.toFixed(0)},${den.hz.toFixed(0)}`).toBeLessThanOrEqual(62);
        expect(d, `seed ${seed}`).toBeGreaterThanOrEqual(22);
      }
      for (let i = 0; i < dens.length; i++) {
        for (let j = 0; j < i; j++) expect(apart(dens[i] as Group, dens[j] as Group), `seed ${seed}`).toBeGreaterThanOrEqual(38);
      }
    }
  });

  it('when the rabbits in reach of its den are gone, a fox gives the den up for one by a warren that has some', () => {
    let tried = 0;
    for (let seed = 1; seed <= 8 && tried < 2; seed++) {
      const rig = makeRig({ ...only({ rabbit: 32, fox: 1 }), seed, startDay: 8, weather: 'clear' });
      const fox = animals(rig, 'fox')[0] as Animal;
      const den = fox.group;
      const warrens = groups(rig, 'rabbit');
      const far = warrens.filter((w) => apart(den, w) > 130);
      // Only a world with a warren well out of reach of the den can show it.
      if (far.length === 0) continue;
      tried++;
      const was = { x: den.hx, z: den.hz };
      expect(toRabbits(rig, den)).toBeLessThanOrEqual(62);
      // Every rabbit near enough to hunt from this den is taken.
      for (const w of warrens) {
        if (far.includes(w)) continue;
        for (const r of [...w.members]) expect(rig.eco.wildlife.harvest(r.id)).not.toBeNull();
      }
      expect(toRabbits(rig, den)).toBeGreaterThan(130);
      // By the day after tomorrow the den is somewhere else, with rabbits a short walk off again.
      rig.days(1.2);
      expect(fox.group).toBe(den);
      expect(Math.hypot(den.hx - was.x, den.hz - was.z), `seed ${seed}`).toBeGreaterThan(60);
      expect(toRabbits(rig, den)).toBeLessThanOrEqual(62);
      // And the fox has gone there: at the next noon it is asleep at its new den.
      while (Math.abs(rig.clock.hour - 12.5) > 0.02) rig.ticks(1);
      expect(fox.alive).toBe(true);
      expect(Math.hypot(fox.x - den.hx, fox.z - den.hz), `seed ${seed}: the fox is at ${fox.x.toFixed(0)},${fox.z.toFixed(0)}`).toBeLessThan(8);
      expect(fox.anim).toBe('sleep');
    }
    expect(tried).toBe(2);
  });
});
