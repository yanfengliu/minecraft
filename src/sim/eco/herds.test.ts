// Herds and sounders as families: every sow's litter is born whatever the
// size of the sounder, a sounder that divides leaves both halves able to
// breed, and one with no male sends for one from wherever there is one to
// spare.

import { describe, expect, it } from 'vitest';
import { standHeight } from '../../world/walk';
import { FIXTURE } from './fixture';
import { WALK_OPT, placeWalker } from './motion';
import { changeGroup, isAdult, pairUp, suitFailed } from './population';
import { BOAR } from './species';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig } from './testkit';
import type { Animal, Group } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const boars = (rig: Rig): Animal[] => rig.living('boar').map((v) => v as unknown as Animal);
const sounders = (rig: Rig): Group[] => [...new Set(boars(rig).map((a) => a.group))];
const grown = (rig: Rig, g: Group, female: boolean): Animal[] => g.members.filter((a) => a.female === female && !a.mother && isAdult(a, rig.clock.time));

/**
 * Make sounders of the tester's choosing out of the boar the world was
 * stocked with: each letter of a sounder's string is one grown animal, `M` or
 * `F`, in the order they stand in the sounder, and they are set down together
 * at the place given. Boar left over are taken out of the world.
 */
function arrange(rig: Rig, plan: readonly { sexes: string; x: number; z: number }[]): Group[] {
  const e = state(rig);
  const all = boars(rig);
  const groups = sounders(rig);
  expect(groups.length).toBeGreaterThanOrEqual(plan.length);
  for (const g of groups) g.members.length = 0;
  const out: Group[] = [];
  let next = 0;
  for (let i = 0; i < plan.length; i++) {
    const { sexes, x, z } = plan[i] as { sexes: string; x: number; z: number };
    const g = groups[i] as Group;
    const y = e.trails.map.levelAt(Math.floor(x), Math.floor(z));
    expect(y, `somewhere to stand at ${x},${z}`).toBeGreaterThan(0);
    g.hx = g.ax = g.bx = g.mx = x;
    g.hz = g.az = g.bz = g.mz = z;
    g.hasFeed = false;
    g.hasCover = false;
    for (let j = 0; j < sexes.length; j++) {
      const a = all[next++] as Animal;
      expect(a, 'boar enough in the world for the plan').toBeDefined();
      a.female = sexes[j] === 'F';
      a.group = g;
      g.members.push(a);
      // Side by side, a block or two apart.
      const px = Math.floor(x) + (j % 3) - 1;
      const pz = Math.floor(z) + Math.floor(j / 3) - 1;
      const py = e.trails.map.levelAt(px, pz);
      expect(py, `somewhere to stand at ${px},${pz}`).toBeGreaterThan(0);
      placeWalker(e, a, px + 0.5, py, pz + 0.5, standHeight(e.world, px, py, pz, WALK_OPT));
    }
    out.push(g);
  }
  for (; next < all.length; next++) {
    const a = all[next] as Animal;
    // Back in a group for the moment, so that it leaves the world as any animal does.
    a.group = out[0] as Group;
    a.group.members.push(a);
    expect(rig.eco.wildlife.harvest(a.id)).not.toBeNull();
  }
  return out;
}

const WOOD = FIXTURE.woods[0];
/** North of the river, which runs from the pond to the sea between here and the woods. */
const FAR_BANK = { x: 70, z: 40 };

/** Is the river between every one of these and every one of those? */
function parted(rig: Rig, these: readonly Animal[], those: readonly Animal[]): boolean {
  const h = state(rig).habitat;
  return these.every((a) => those.every((b) => h.crossesWater(a.x, a.z, b.x, b.z)));
}

describe('sounders', () => {
  it('a sounder bears every sow her litter, keeps together while the piglets are at heel, and then divides into sounders that can each breed', () => {
    for (let seed = 1; seed <= 2; seed++) {
      // The last days of winter, when the courting begins: the young are born in spring.
      const rig = makeRig({ ...only({ boar: 12 }), seed, startDay: 26, weather: 'clear' });
      const [sounder] = arrange(rig, [{ sexes: 'MMMFF', x: WOOD.x, z: WOOD.z }]) as [Group];
      const sows = grown(rig, sounder, true);
      const males = grown(rig, sounder, false);
      expect(sows.length).toBe(2);
      expect(males.length).toBe(3);
      const most = new Map<Animal, number>(sows.map((s) => [s, 0]));
      const strays: string[] = [];
      const watch = (tick: number): void => {
        if (tick % 50 !== 0) return;
        for (const s of sows) most.set(s, Math.max(most.get(s) as number, s.young));
        for (const a of boars(rig)) if (a.mother && a.group !== a.mother.group) strays.push(`piglet ${a.id} at tick ${tick}`);
      };
      // To the fourth day of spring: the litters are coming, and none is weaned yet.
      rig.days(5.2, watch);
      expect(rig.row('boar').births, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      for (const s of sows) expect(s.young > 0 || s.dueAt > 0, `seed ${seed}: sow ${s.id} has young or carries them`).toBe(true);
      // Nobody has left: with every sow nursing or carrying, boars going off by themselves would found nothing.
      for (const a of [...sows, ...males]) expect(a.group, `seed ${seed}: boar ${a.id}`).toBe(sounder);
      // Past the middle of spring's second week: all born, all weaned.
      rig.days(12.5, watch);
      expect(strays).toEqual([]);
      // Each sow had two or three, as sows do in a country with room. A sounder of six had room for one between them.
      for (const s of sows) expect(most.get(s), `seed ${seed}: sow ${s.id}`).toBeGreaterThanOrEqual(2);
      expect(rig.row('boar').births, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      // And then it divided, with a grown sow and a grown boar in each part.
      const parts = sounders(rig);
      expect(parts.length, `seed ${seed}`).toBe(2);
      for (const g of parts) {
        expect(grown(rig, g, true).length, `seed ${seed}: sows in sounder ${g.id} of ${g.members.length}`).toBe(1);
        expect(grown(rig, g, false).length, `seed ${seed}: boars in sounder ${g.id} of ${g.members.length}`).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('a sounder that divides sends boars and sows both, however they stand in it', () => {
    // High summer: nothing is born to change the numbers.
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 9, weather: 'clear' });
    const [sounder] = arrange(rig, [{ sexes: 'MMMMFFFF', x: WOOD.x, z: WOOD.z }]) as [Group];
    sounder.nextSplit = 0;
    for (let i = 0; i < 600 && sounders(rig).length < 2; i++) rig.ticks(1);
    const parts = sounders(rig);
    expect(parts.length).toBe(2);
    for (const g of parts) {
      expect(g.members.length).toBe(4);
      expect(grown(rig, g, true).length).toBe(2);
      expect(grown(rig, g, false).length).toBe(2);
    }
  });

  it('a sounder with one sow does not divide: there would be no sow in one of the halves', () => {
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 9, weather: 'clear' });
    const [sounder] = arrange(rig, [{ sexes: 'FMMMMM', x: WOOD.x, z: WOOD.z }]) as [Group];
    expect(sounder.members.length).toBe(sounder.sp.groupMax);
    for (let i = 0; i < 20; i++) {
      sounder.nextSplit = 0;
      rig.ticks(60);
    }
    expect(sounders(rig)).toEqual([sounder]);
    expect(sounder.members.length).toBe(6);
  });

  it('the nearest boar that can be spared is sent for, one at a time, and one that found no way is passed over for the next', () => {
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 26, weather: 'clear' });
    const [sows, bachelors] = arrange(rig, [
      { sexes: 'FFF', x: WOOD.x, z: WOOD.z },
      { sexes: 'MMM', ...FAR_BANK },
    ]) as [Group, Group];
    const e = state(rig);
    const three = [...bachelors.members];
    const sow = sows.members[0] as Animal;
    const byNearness = [...three].sort((a, b) => Math.hypot(a.x - sow.x, a.z - sow.z) - Math.hypot(b.x - sow.x, b.z - sow.z));
    // The sounder's chance to pair comes round every few hours and does not always take; here it is given again
    // and again, with nothing else in the world moving.
    const court = (times: number, until: () => boolean): void => {
      for (let i = 0; i < times && !until(); i++) {
        sows.nextCourt = 0;
        expect(pairUp(e, sows)).toBeNull();
      }
    };
    const onTheirWay = (): Animal[] => three.filter((m) => m.suit === sows);
    court(200, () => onTheirWay().length > 0);
    expect(onTheirWay()).toEqual([byNearness[0]]);
    // While he is on his way nobody else is sent for.
    court(60, () => false);
    expect(onTheirWay()).toEqual([byNearness[0]]);
    // He finds no way: he is left alone for a while, and it is the next nearest that is sent for.
    suitFailed(e, byNearness[0] as Animal);
    expect(onTheirWay()).toEqual([]);
    court(200, () => onTheirWay().length > 0);
    expect(onTheirWay()).toEqual([byNearness[1]]);
    suitFailed(e, byNearness[1] as Animal);
    court(200, () => onTheirWay().length > 0);
    expect(onTheirWay()).toEqual([byNearness[2]]);
    // With none left to send for, nobody is.
    suitFailed(e, byNearness[2] as Animal);
    court(60, () => false);
    expect(onTheirWay()).toEqual([]);
    // In half a day the first may be tried again.
    rig.ticks(7300);
    for (const m of three) m.suit = null;
    court(200, () => onTheirWay().length > 0);
    expect(onTheirWay().length).toBe(1);
  });

  it('a boar on his way is called off when the sounder has found one nearer', () => {
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 26, weather: 'clear' });
    const [sows, bachelors] = arrange(rig, [
      { sexes: 'FFF', x: WOOD.x, z: WOOD.z },
      { sexes: 'MMM', ...FAR_BANK },
    ]) as [Group, Group];
    const e = state(rig);
    const three = [...bachelors.members];
    let boar: Animal | undefined;
    for (let i = 0; i < 40000 && !boar; i++) {
      rig.ticks(1);
      boar = three.find((m) => m.suit === sows);
    }
    expect(boar).toBeDefined();
    const called = boar as Animal;
    // Another boar turns up among the sows before he has gone a step.
    const other = three.find((m) => m !== called) as Animal;
    const sow = sows.members[0] as Animal;
    changeGroup(other, sows);
    placeWalker(e, other, sow.cx + 0.5, sow.cy, sow.cz + 0.5, sow.gy);
    // At his next thought, which for a walker on a journey is a few seconds off.
    rig.ticks(150);
    expect(called.suit).toBeNull();
    // He is not passed over for it afterwards, as one that found no way is.
    expect(called.suitAfter).toBeLessThanOrEqual(rig.clock.time);
    rig.days(0.5);
    expect(called.group).toBe(bachelors);
    expect(called.z).toBeLessThan(62);
  });

  it('a boar that is sent for and can find no way there gives it up, and stays where he is', () => {
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 26, weather: 'clear' });
    const [sows, bachelors] = arrange(rig, [
      { sexes: 'FFF', x: WOOD.x, z: WOOD.z },
      { sexes: 'MMM', ...FAR_BANK },
    ]) as [Group, Group];
    const three = [...bachelors.members];
    // None of the three may ask the way of anybody for a week: the river is between, so there is no going by sight.
    for (const m of three) m.askAfter = rig.clock.time + 7 * 1440;
    const sent = new Set<Animal>();
    const gaveUp = new Set<Animal>();
    for (let i = 0; i < 3 * 14400 && gaveUp.size === 0; i++) {
      rig.ticks(1);
      for (const m of three) {
        if (m.suit === sows) sent.add(m);
        else if (sent.has(m) && m.suitAfter > rig.clock.time) gaveUp.add(m);
      }
    }
    expect(sent.size).toBeGreaterThanOrEqual(1);
    expect(gaveUp.size).toBeGreaterThanOrEqual(1);
    for (const m of three) {
      expect(m.group).toBe(bachelors);
      expect(m.z).toBeLessThan(62);
    }
    expect(grown(rig, sows, false).length).toBe(0);
  });

  it('a sounder with no boar sends for one that is not near, he walks round to it, and its sows farrow', () => {
    for (let seed = 1; seed <= 2; seed++) {
      const rig = makeRig({ ...only({ boar: 12 }), seed, startDay: 26, weather: 'clear' });
      // Sows in the oak wood, and three boars by themselves on the far bank of the river: no boar comes over from
      // a group with water between, so nothing would come of these sows for as long as he stayed there.
      const [sows, bachelors] = arrange(rig, [
        { sexes: 'FFF', x: WOOD.x, z: WOOD.z },
        { sexes: 'MMM', ...FAR_BANK },
      ]) as [Group, Group];
      const three = [...bachelors.members];
      let sent: Animal | undefined;
      for (let i = 0; i < 4000 && !sent; i++) {
        rig.ticks(10);
        sent = three.find((m) => m.suit === sows);
        // Until one is sent for they keep to their bank, and the river is between them and every sow.
        expect(parted(rig, three, sows.members), `seed ${seed}`).toBe(true);
      }
      expect(sent, `seed ${seed}: one of the three is sent for`).toBeDefined();
      const boar = sent as Animal;
      // Only one of them: the others stay where they are.
      expect(three.filter((m) => m.suit === sows).length).toBe(1);
      expect(boar.group).toBe(bachelors);
      // He sets off for that reason, and by the next day he is one of the sounder and with it.
      rig.ticks(100);
      expect(boar.suit === sows || boar.group === sows).toBe(true);
      if (boar.group !== sows) expect(rig.eco.inspect(boar.id)?.lines.join(' ')).toContain('It is the breeding season.');
      rig.days(1);
      expect(boar.alive).toBe(true);
      expect(boar.group, `seed ${seed}`).toBe(sows);
      expect(boar.suit).toBeNull();
      expect(Math.hypot(boar.x - sows.mx, boar.z - sows.mz), `seed ${seed}`).toBeLessThan(40);
      for (const other of three) {
        if (other === boar) continue;
        expect(other.group, `seed ${seed}`).toBe(bachelors);
        expect(other.suit).toBeNull();
        expect(other.z, `seed ${seed}: still on the far bank`).toBeLessThan(62);
      }
      // And in spring there are piglets, where without him there would have been none.
      rig.days(7);
      expect(rig.row('boar').births, `seed ${seed}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('the only boar of a sounder is not sent for while a sow of his own may still want him, and goes when she is carrying', () => {
    for (let seed = 1; seed <= 2; seed++) {
      const rig = makeRig({ ...only({ boar: 12 }), seed, startDay: 26, weather: 'clear' });
      const [sows, pair] = arrange(rig, [
        { sexes: 'FFF', x: WOOD.x, z: WOOD.z },
        { sexes: 'MF', ...FAR_BANK },
      ]) as [Group, Group];
      const boar = pair.members[0] as Animal;
      const mate = pair.members[1] as Animal;
      // His own sow is not ready until tomorrow: all of today the three across the river send for a boar in vain.
      mate.nextBreed = rig.clock.time + 1440;
      rig.days(0.95, () => expect(boar.suit, `seed ${seed}`).toBeNull());
      expect(boar.group).toBe(pair);
      expect(mate.dueAt).toBe(0);
      // Once she is carrying he is theirs to send for, and he goes.
      let went = false;
      rig.days(4, () => {
        if (went || boar.suit !== sows) return;
        went = true;
        expect(mate.dueAt, `seed ${seed}: his own sow is carrying when he is sent for`).toBeGreaterThan(0);
      });
      expect(went, `seed ${seed}`).toBe(true);
      expect(boar.group, `seed ${seed}`).toBe(sows);
      // Both sounders have piglets in spring.
      rig.days(4.5);
      expect(mate.young, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(sows.members.filter((a) => a.female && a.young > 0).length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('a full sounder of sows that cannot divide still takes in a boar', () => {
    const rig = makeRig({ ...only({ boar: 12 }), seed: 1, startDay: 26, weather: 'clear' });
    // Six sows, which is as many as a sounder holds, and boars a short walk off with no water between.
    const [sows, bachelors] = arrange(rig, [
      { sexes: 'FFFFFF', x: WOOD.x, z: WOOD.z },
      { sexes: 'MMM', x: FIXTURE.meadow.x, z: FIXTURE.meadow.z },
    ]) as [Group, Group];
    expect(Math.hypot(FIXTURE.meadow.x - WOOD.x, FIXTURE.meadow.z - WOOD.z)).toBeLessThan(125);
    expect(sows.members.length).toBe(sows.sp.groupMax);
    // The country has all the sounders it will hold, so this one stays as it is.
    state(rig).maxGroups[BOAR] = 2;
    rig.days(3.5);
    expect(sounders(rig).length).toBe(2);
    expect(grown(rig, sows, false).length).toBeGreaterThanOrEqual(1);
    expect(bachelors.members.length).toBeLessThan(3);
    expect(sows.members.filter((a) => a.female && a.dueAt > 0).length).toBeGreaterThanOrEqual(2);
  });
});
