// Where animals make their homes, and when they give them up: a fox digs in
// by the rabbits it lives on and moves when they are gone, and ducks keep to
// rafts that divide when they are full and take in a duck left on its own.

import { describe, expect, it } from 'vitest';
import type { EntityView } from '../api';
import { NO_ANIMALS, type Rig, makeRig } from './testkit';
import { type Animal, type Group, MODE_FLY } from './types';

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

describe('rafts of ducks', () => {
  it('no water is stocked with a duck on its own, and a full raft divides so that both halves can breed', () => {
    for (let seed = 1; seed <= 3; seed++) {
      // Spring, and as many ducks as one raft holds.
      const rig = makeRig({ ...only({ duck: 14 }), seed, startDay: 0, weather: 'clear' });
      for (const raft of groups(rig, 'duck')) expect(raft.members.length, `seed ${seed}: a raft as stocked`).toBeGreaterThanOrEqual(2);
      // A duckling is always in the raft its mother is in, whatever dividing goes on round it.
      const parted: string[] = [];
      let ducklings = 0;
      rig.days(6.5, (tick) => {
        if (tick % 50 !== 0) return;
        for (const d of animals(rig, 'duck')) {
          if (!d.mother) continue;
          ducklings++;
          if (d.group !== d.mother.group) parted.push(`duckling ${d.id} at tick ${tick}`);
        }
      });
      expect(ducklings).toBeGreaterThan(100);
      expect(parted).toEqual([]);
      const rafts = groups(rig, 'duck');
      const row = rig.row('duck');
      // Ducklings: in a raft that stayed full there was room for none.
      expect(row.births, `seed ${seed}`).toBeGreaterThanOrEqual(6);
      expect(rafts.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      for (const raft of rafts) {
        expect(raft.members.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
        expect(raft.members.length, `seed ${seed}`).toBeLessThanOrEqual(raft.sp.groupMax + 3);
        expect(raft.body, `seed ${seed}: a raft has its water`).not.toBeNull();
      }
    }
  });

  it('a raft that divides leaves the hens with ducklings, and the ducklings, where they are', () => {
    const rig = makeRig({ ...only({ duck: 24 }), seed: 1, startDay: 0, weather: 'clear' });
    // Until there are ducklings on the water.
    let raft: Group | undefined;
    for (let i = 0; i < 60 && !raft; i++) {
      rig.days(0.1);
      raft = groups(rig, 'duck').find((g) => g.members.filter((m) => m.mother).length >= 2);
    }
    expect(raft).toBeDefined();
    const full = raft as Group;
    // Grown ducks from the other rafts come over until this one is past its limit. (They are put at the head
    // of the raft, so that the families are the last of it: the end a division takes from. Only ducks on the
    // water: a raft does not divide while any of it is in the air, and one that tries waits two minutes.)
    const free = (m: Animal): boolean => m.mother === null && m.young === 0;
    for (const other of groups(rig, 'duck')) {
      if (other === full) continue;
      for (let i = other.members.length - 1; i >= 0 && full.members.length < full.sp.groupMax + 2; i--) {
        const m = other.members[i] as Animal;
        if (!free(m) || other.members.length <= 2 || m.mode === MODE_FLY) continue;
        other.members.splice(i, 1);
        m.group = full;
        full.members.unshift(m);
      }
    }
    expect(full.members.length).toBeGreaterThanOrEqual(full.sp.groupMax);
    const families = full.members.filter((m) => !free(m));
    expect(families.length).toBeGreaterThanOrEqual(3);
    const size = full.members.length;
    full.nextSplit = 0;
    for (let i = 0; i < 400 && full.members.length === size; i++) rig.ticks(1);
    // It divided, and every hen with ducklings and every duckling is still in it.
    expect(full.members.length).toBeLessThan(size);
    expect(full.members.length).toBeGreaterThanOrEqual(families.length);
    for (const m of families) expect(m.group, `duck ${m.id}`).toBe(full);
    // Those that left are a raft of grown ducks of both sexes, bound for water of their own.
    const left = animals(rig, 'duck').filter((a) => a.group !== full && a.group.nextSplit > rig.clock.time + 300);
    expect(left.length).toBeGreaterThanOrEqual(2);
    expect(left.every(free)).toBe(true);
    expect(left.some((a) => a.female) && left.some((a) => !a.female)).toBe(true);
  });

  it('a duck left on its own joins another raft', () => {
    let tried = 0;
    for (let seed = 1; seed <= 6 && tried < 2; seed++) {
      // High summer: nothing is born to make up a raft's numbers.
      const rig = makeRig({ ...only({ duck: 20 }), seed, startDay: 9, startHour: 9, weather: 'clear' });
      const rafts = groups(rig, 'duck').sort((a, b) => a.members.length - b.members.length);
      if (rafts.length < 2) continue;
      tried++;
      const small = rafts[0] as Group;
      const last = small.members[0] as Animal;
      for (const d of small.members.slice(1)) expect(rig.eco.wildlife.harvest(d.id)).not.toBeNull();
      expect(small.members.length).toBe(1);
      // The rest of the morning: the raft it could join is full at first, and divides.
      rig.days(0.2);
      expect(last.alive).toBe(true);
      expect(last.group, `seed ${seed}`).not.toBe(small);
      expect(last.group.members.length).toBeGreaterThanOrEqual(2);
      expect(last.group.members.includes(last)).toBe(true);
      // It is on the water with them, not left behind where it was.
      const near = last.group.members.filter((m) => m !== last).map((m) => Math.hypot(m.x - last.x, m.z - last.z));
      expect(Math.min(...near), `seed ${seed}`).toBeLessThan(40);
    }
    expect(tried).toBe(2);
  });
});
