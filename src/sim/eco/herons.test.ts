// Herons: a pair to a fresh water wide enough for one, standing apart on its
// bank through the day and through rain, striking at fish that come off that
// water's stock, asleep in the trees beside it at night, and gone to another
// water when theirs has been fished out.

import { describe, expect, it } from 'vitest';
import { B, IS_LEAVES, WATER_LEVEL } from '../../world/blocks';
import { World, createFlatWorld } from '../../world/world';
import { H_WOOD } from './country';
import type { WaterBody } from './habitat';
import { kill } from './population';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, TICKS_PER_DAY, makeRig, misplaced } from './testkit';
import { type Animal, DIED_AGE, FM_FORAGE, type Group, MODE_STILL, ST_EAT, ST_HUNT, ST_ROOST } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const herons = (rig: Rig): Animal[] => rig.living('heron').map((v) => v as unknown as Animal);
const doing = (rig: Rig, a: Animal): string => rig.eco.inspect(a.id)?.lines[0] ?? '';
/** Down at the water's edge, watching or striking. */
const fishing = (a: Animal): boolean => a.mode === MODE_STILL && (a.state === ST_HUNT || a.state === ST_EAT);
const fresh = (rig: Rig): WaterBody[] => state(rig).habitat.bodies.filter((b) => !b.sea);

/** What a heron takes off a water's stock with one catch, and how far from it the water it fishes may be. */
const CATCH = 0.12;
const REACH = 5;
/** The smallest water a pair will keep, in columns. */
const POND = 200;

/** Run until the clock next reads this hour of the day. */
function untilHour(rig: Rig, hour: number, each?: (tick: number) => void): void {
  const left = (): number => (hour - rig.clock.hour + 24) % 24;
  let guard = 0;
  while (left() > 0.01 && left() < 23.99 && guard++ < 30000) rig.ticks(1, each);
}

/** True when there is water within three blocks of a standing bird in the direction it faces. */
function waterAhead(rig: Rig, a: Animal): boolean {
  const w = rig.world;
  for (let d = 1; d <= 3; d += 0.5) {
    const x = Math.floor(a.x + Math.sin(a.yaw) * d);
    const z = Math.floor(a.z + Math.cos(a.yaw) * d);
    if (WATER_LEVEL[w.get(x, a.cy - 1, z)] || WATER_LEVEL[w.get(x, a.cy, z)]) return true;
  }
  return false;
}

/** Level, treeless country with two sheets of still water in it, the western one the wider. */
function twoLakes(): World {
  const world = createFlatWorld(192, 96);
  world.trackDirty = false;
  const dig = (x0: number, z0: number, w: number, d: number): void => {
    for (let z = z0; z < z0 + d; z++) {
      for (let x = x0; x < x0 + w; x++) {
        world.setRaw(x, 31, z, B.water_source);
        world.setRaw(x, 30, z, B.water_source);
      }
    }
  };
  dig(24, 36, 28, 24);
  dig(136, 36, 24, 24);
  world.recomputeHeightmap();
  world.trackDirty = true;
  return world;
}

/** A lake with the sea along its east side and one column of land between the two. */
const SPIT_X = 44;
function lakeBySea(): World {
  const world = new World(128, 64, 96, 32);
  world.trackDirty = false;
  for (let z = 0; z < world.sz; z++) {
    for (let x = 0; x < world.sx; x++) {
      const wet = x > SPIT_X || (x >= 20 && x < SPIT_X && z >= 36 && z < 60);
      for (let y = 0; y <= 31; y++) {
        world.setRaw(x, y, z, y === 0 ? B.bedrock : wet && y >= 30 ? B.water_source : y === 31 ? B.grass : y >= 28 ? B.dirt : B.stone);
      }
    }
  }
  world.recomputeHeightmap();
  world.trackDirty = true;
  return world;
}

describe('herons at the water', () => {
  it('a pair is stocked by fresh water wide enough for it, a cock and a hen, with a roost in the trees beside it', () => {
    const rig = makeRig({ ...only({ heron: 2 }), startDay: 8, startHour: 10, weather: 'clear' });
    const e = state(rig);
    const all = herons(rig);
    expect(all.length).toBe(2);
    const [a, b] = all as [Animal, Animal];
    expect(a.female).not.toBe(b.female);
    expect(a.group).toBe(b.group);
    const g = a.group;
    const body = g.body as WaterBody;
    expect(body.sea).toBe(false);
    expect(body.area).toBeGreaterThanOrEqual(POND);
    // The water carries fish whether or not any are drawn in it.
    expect(body.capacity).toBeGreaterThan(5);
    expect(body.stock).toBe(body.capacity);
    expect(e.habitat.classAt(g.hx, g.hz)).toBe(H_WOOD);
    expect(e.habitat.bodyNear(g.hx, g.hz, 90)).not.toBeNull();
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('by day each stands on the bank facing the water, apart from its mate, and strikes at fish', () => {
    for (const seed of [1, 2, 3]) {
      const rig = makeRig({ seed, ...only({ heron: 2 }), startDay: 8, startHour: 6, weather: 'clear' });
      const e = state(rig);
      const w = rig.world;
      let seen = 0;
      let atBank = 0;
      let strikes = 0;
      let settled = 0;
      let facing = 0;
      let nearest = Infinity;
      const stood = new Map<number, number>();
      const problems = new Set<string>();
      rig.ticks(TICKS_PER_DAY / 2, (tick) => {
        const all = herons(rig);
        for (const a of all) {
          seen++;
          if (!fishing(a)) {
            stood.set(a.id, 0);
            continue;
          }
          atBank++;
          const still = (stood.get(a.id) ?? 0) + 1;
          stood.set(a.id, still);
          if (a.state === ST_EAT) strikes++;
          if (tick % 20 !== 0) continue;
          // On dry ground beside fresh water, not in it.
          if (WATER_LEVEL[w.get(a.cx, a.cy, a.cz)] || WATER_LEVEL[w.get(a.cx, a.cy - 1, a.cz)]) problems.add(`#${a.id} stands in the water`);
          const body = e.habitat.bodyNear(a.x, a.z, REACH);
          if (!body || body.sea) problems.add(`#${a.id} fishes with no fresh water in reach at ${a.x.toFixed(0)},${a.z.toFixed(0)}`);
          const says = doing(rig, a);
          if (says !== (a.state === ST_EAT ? 'Striking at a fish.' : 'Watching the water.')) problems.add(`#${a.id} is said to be: ${says}`);
          if (a.anim !== (a.state === ST_EAT ? 'eat' : 'idle')) problems.add(`#${a.id} is drawn ${a.anim}`);
          // Once it has had three seconds to turn, it looks at the water.
          if (still > 30) {
            settled++;
            if (waterAhead(rig, a)) facing++;
          }
        }
        const [a, b] = all as [Animal, Animal];
        if (fishing(a) && fishing(b)) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
      });
      expect([...problems]).toEqual([]);
      // Most of the day is spent at the water's edge.
      expect(atBank / seen).toBeGreaterThan(0.45);
      expect(strikes).toBeGreaterThan(50);
      expect(settled).toBeGreaterThan(200);
      expect(facing / settled).toBeGreaterThan(0.97);
      expect(nearest).toBeGreaterThanOrEqual(4.9);
      expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
    }
  });

  it('what it catches comes off the stock of the water it stands by, a little at a time, and keeps it fed', () => {
    const rig = makeRig({ ...only({ heron: 2 }), startDay: 8, startHour: 3, weather: 'clear' });
    const waters = fresh(rig);
    expect(waters.length).toBeGreaterThan(0);
    const before = waters.map((b) => b.stock);
    let taken = 0;
    let lowest = 1;
    rig.days(3, () => {
      waters.forEach((b, i) => {
        const was = before[i] as number;
        if (b.stock < was) taken += was - b.stock;
        before[i] = b.stock;
        lowest = Math.min(lowest, b.stock / b.capacity);
      });
    });
    const catches = rig.eco.stats().kills.heron;
    // A bird needs not quite two catches a day.
    expect(catches).toBeGreaterThanOrEqual(9);
    expect(catches).toBeLessThan(30);
    // Each catch is the same small bite out of the stock. (An hour's growth can hide part of one.)
    expect(taken).toBeLessThanOrEqual(catches * CATCH + 1e-9);
    expect(taken).toBeGreaterThan(catches * CATCH - 0.1);
    // A pair does not fish its water down.
    expect(lowest).toBeGreaterThan(0.9);
    for (const a of herons(rig)) expect(a.hunger, `#${a.id}`).toBeLessThan(0.35);
    expect(rig.row('heron').starved).toBe(0);
  });

  it('a water with few fish in it gives few: the strikes come back empty and the birds go hungry', () => {
    const day = (share: number): { catches: number; strikes: number; hunger: number } => {
      let catches = 0;
      let strikes = 0;
      let hunger = 0;
      for (const seed of [1, 2, 3]) {
        const rig = makeRig({ seed, ...only({ heron: 2 }), startDay: 8, startHour: 3, weather: 'clear' });
        for (const a of herons(rig)) a.hunger = 0.4;
        rig.days(1, () => {
          for (const b of fresh(rig)) b.stock = b.capacity * share;
          for (const a of herons(rig)) if (a.state === ST_EAT && a.mode === MODE_STILL) strikes++;
        });
        catches += rig.eco.stats().kills.heron;
        for (const a of herons(rig)) hunger += a.hunger / 6;
      }
      return { catches, strikes, hunger };
    };
    const full = day(1);
    const poor = day(0.05);
    expect(full.catches).toBeGreaterThan(15);
    expect(poor.catches).toBeLessThan(full.catches / 4);
    // They try as hard, or harder.
    expect(poor.strikes).toBeGreaterThanOrEqual(full.strikes);
    expect(full.hunger).toBeLessThan(0.2);
    expect(poor.hunger).toBeGreaterThan(0.6);
  });

  it('it leaves a water that has been fished out for one that holds more, and stays by one that still feeds it', () => {
    const day = (fishedOut: boolean, days = 0.5): { g: Group; home: WaterBody; other: WaterBody; at: Map<WaterBody, number>; late: Map<WaterBody, number>; rig: Rig } => {
      const rig = makeRig({ world: twoLakes(), ...only({ heron: 2 }), startDay: 8, startHour: 6, weather: 'clear' });
      const e = state(rig);
      const [first] = herons(rig) as [Animal];
      const g = first.group;
      const home = g.body as WaterBody;
      const other = fresh(rig).find((b) => b !== home) as WaterBody;
      expect(other.area).toBeGreaterThanOrEqual(POND);
      for (const m of g.members) m.hunger = 0.6;
      const at = new Map<WaterBody, number>();
      const late = new Map<WaterBody, number>();
      rig.days(days, (tick) => {
        if (fishedOut) home.stock = home.capacity * 0.02;
        for (const m of herons(rig)) {
          if (!fishing(m)) continue;
          const b = e.habitat.bodyNear(m.x, m.z, REACH) as WaterBody;
          at.set(b, (at.get(b) ?? 0) + 1);
          if (tick > TICKS_PER_DAY / 4) late.set(b, (late.get(b) ?? 0) + 1);
        }
      });
      return { g, home, other, at, late, rig };
    };
    const kept = day(false);
    // The pair was stocked on the wider water, and with fish in it has no reason to leave.
    expect(kept.home.area).toBeGreaterThan(kept.other.area);
    expect(kept.g.body).toBe(kept.home);
    expect(kept.at.get(kept.home) ?? 0).toBeGreaterThan(3000);
    expect(kept.at.get(kept.other) ?? 0).toBe(0);
    // Nor does it wander off between meals: in eight days it is never once seen at the other.
    const settled = day(false, 8);
    expect(settled.g.body).toBe(settled.home);
    expect(settled.at.get(settled.home) ?? 0).toBeGreaterThan(50000);
    expect(settled.at.get(settled.other) ?? 0).toBe(0);

    const left = day(true);
    expect(left.g.body).toBe(left.other);
    expect(left.late.get(left.other) ?? 0).toBeGreaterThan(1500);
    expect(left.late.get(left.home) ?? 0).toBe(0);
    // Its roost went with it: in this treeless country, the bank of the water it now keeps.
    expect(state(left.rig).habitat.bodyNear(left.g.hx, left.g.hz, REACH)).toBe(left.other);
    for (const a of herons(left.rig)) expect(a.hunger, `#${a.id} fed on the other water`).toBeLessThan(0.45);
    expect(misplaced(left.rig.world, left.rig.eco.views)).toEqual([]);
  });

  it('it fishes its own water where the sea is as near: on a spit between a lake and the sea', () => {
    const rig = makeRig({ world: lakeBySea(), ...only({ heron: 2 }), startDay: 8, startHour: 4, weather: 'clear' });
    const e = state(rig);
    const sea = e.habitat.bodies.find((b) => b.sea) as WaterBody;
    const [lake] = fresh(rig) as [WaterBody];
    expect(fresh(rig).length).toBe(1);
    expect(sea.area).toBeGreaterThan(lake.area);
    expect((herons(rig)[0] as Animal).group.body).toBe(lake);
    let seaWas = sea.stock;
    let seaTaken = 0;
    let onSpit = 0;
    let idle = 0;
    rig.days(3, () => {
      if (sea.stock < seaWas) seaTaken += seaWas - sea.stock;
      seaWas = sea.stock;
      for (const a of herons(rig)) {
        // Down on the spit while its pair is at the water to feed.
        if (a.mode !== MODE_STILL || a.group.mode !== FM_FORAGE || a.cx !== SPIT_X) continue;
        onSpit++;
        if (!fishing(a)) idle++;
      }
    });
    expect(onSpit).toBeGreaterThan(2000);
    // All but the moments between coming down and first looking at the water.
    expect(idle / onSpit).toBeLessThan(0.15);
    expect(seaTaken).toBe(0);
    expect(rig.eco.stats().kills.heron).toBeGreaterThan(8);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('it watches the water only from beside it: a bird still at the roost when its pair is feeding just sits', () => {
    const rig = makeRig({ ...only({ heron: 2 }), startDay: 8, startHour: 23, weather: 'clear' });
    const e = state(rig);
    const all = herons(rig);
    const g = (all[0] as Animal).group;
    untilHour(rig, 1);
    for (const a of all) {
      expect(a.state).toBe(ST_ROOST);
      expect(e.habitat.bodyNear(a.x, a.z, REACH + 3), `#${a.id} roosts away from the water`).toBeNull();
    }
    // The flock's business as it stands when a bird has not left the roost with the rest.
    g.mode = FM_FORAGE;
    g.until = e.now + 60;
    rig.ticks(200);
    expect(g.mode).toBe(FM_FORAGE);
    for (const a of all) {
      expect(fishing(a), `#${a.id}`).toBe(false);
      expect(doing(rig, a)).toBe('Perched.');
    }
  });

  it('it sleeps in the trees by its water through the night', () => {
    const rig = makeRig({ ...only({ heron: 4 }), startDay: 8, startHour: 17, weather: 'clear' });
    const w = rig.world;
    untilHour(rig, 23.5);
    const all = herons(rig);
    expect(all.length).toBe(4);
    for (const a of all) {
      expect(a.state, `#${a.id}`).toBe(ST_ROOST);
      expect(a.anim).toBe('sleep');
      expect(doing(rig, a)).toBe('Roosting.');
      // Up in a crown, by its own pair's roost.
      expect(IS_LEAVES[w.get(a.cx, Math.floor(a.y + 0.01) - 1, a.cz)], `#${a.id} on a tree`).toBe(1);
      expect(Math.hypot(a.x - a.group.hx, a.z - a.group.hz)).toBeLessThan(14);
    }
    // And nobody fishes before the first light.
    let nightFishing = 0;
    untilHour(rig, 2, () => {
      for (const a of herons(rig)) if (fishing(a)) nightFishing++;
    });
    expect(nightFishing).toBe(0);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('it fishes through rain that sends other birds to shelter', () => {
    /** The share of a wet morning a kind spends out feeding. */
    const feeding = (kind: 'heron' | 'crow'): number => {
      const rig = makeRig({ ...only({ [kind]: 4 }), startDay: 8, startHour: 4, weather: 'rain' });
      // Rain takes some hours to set in, and then a flock finishes the meal it was at.
      let guard = 0;
      while (!rig.weather.isRaining && guard++ < 6000) rig.ticks(1);
      expect(rig.weather.isRaining).toBe(true);
      rig.ticks(1500);
      expect(rig.clock.hour).toBeLessThan(12);
      let seen = 0;
      let out = 0;
      rig.ticks(TICKS_PER_DAY / 6, () => {
        for (const v of rig.living(kind)) {
          const a = v as unknown as Animal;
          seen++;
          if (kind === 'heron' ? fishing(a) : a.group.mode === FM_FORAGE) out++;
        }
      });
      expect(rig.weather.isRaining).toBe(true);
      expect(seen).toBe((TICKS_PER_DAY / 6) * 4);
      return out / seen;
    };
    expect(feeding('heron')).toBeGreaterThan(0.45);
    // The control: the rain in this rig is rain enough to shelter from.
    expect(feeding('crow')).toBe(0);
  });

  it('a pair breeds in spring, and the young stay on the water with it', () => {
    const rig = makeRig({ ...only({ heron: 2 }), startDay: 0, startHour: 6, weather: 'clear' });
    const [first] = herons(rig) as [Animal];
    const g = first.group;
    const home = g.body as WaterBody;
    const problems = new Set<string>();
    rig.days(14, (tick) => {
      if (tick % 200 !== 0) return;
      for (const a of herons(rig)) {
        const b = a.group.body;
        if (!b || b.sea || b.area < POND) problems.add(`#${a.id} keeps no fresh water`);
      }
    });
    expect([...problems]).toEqual([]);
    const row = rig.row('heron');
    expect(row.births).toBeGreaterThanOrEqual(1);
    expect(row.count).toBe(2 + row.births);
    expect(row.count).toBeLessThanOrEqual(row.cap);
    for (const a of herons(rig)) {
      expect(a.group, `#${a.id} with the family`).toBe(g);
      expect(a.group.body).toBe(home);
      expect(a.hunger).toBeLessThan(0.5);
    }
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('a hen whose own water has no cock takes one from another pair', () => {
    const births = (mix: boolean): number => {
      let n = 0;
      for (const seed of [1, 2]) {
        const rig = makeRig({ seed, ...only({ heron: 4 }), startDay: 0, startHour: 6, weather: 'clear' });
        const groups = [...new Set(herons(rig).map((a) => a.group))];
        expect(groups.length).toBe(2);
        const [hens, cocks] = groups as [Group, Group];
        // Two hens on one roost and two cocks on the other; or, for the control, hens only.
        for (const a of hens.members) a.female = true;
        for (const a of cocks.members) a.female = !mix;
        rig.days(10);
        n += rig.row('heron').births;
      }
      return n;
    };
    expect(births(true)).toBeGreaterThanOrEqual(2);
    expect(births(false)).toBe(0);
  });

  it('one left alone on its water joins another pair', () => {
    const rig = makeRig({ ...only({ heron: 4 }), startDay: 8, startHour: 8, weather: 'clear' });
    const e = state(rig);
    const groups = [...new Set(herons(rig).map((a) => a.group))];
    expect(groups.length).toBe(2);
    const [pair, broken] = groups as [Group, Group];
    const [lost, widowed] = broken.members as [Animal, Animal];
    kill(e, lost, DIED_AGE);
    rig.ticks(TICKS_PER_DAY / 4);
    expect(widowed.alive).toBe(true);
    expect(widowed.group).toBe(pair);
    expect(pair.members.length).toBe(3);
    expect(new Set(herons(rig).map((a) => a.group)).size).toBe(1);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });
});
