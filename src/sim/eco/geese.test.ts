// Geese: winter visitors that sleep out on the widest fresh water, graze the
// meadows by day with a few of them keeping watch, fly between the two in a V,
// get up and go when someone walks at them, leave for the north in the spring
// and come back late in the autumn with the young they raised there, and only
// if they went well fed.

import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '../../world/blocks';
import { DAY_SECONDS } from '../clock';
import { roostWater } from './geese';
import { FOOD_GRASS, GOOSE, SPECIES, type Species } from './species';
import type { Eco } from './state';
import { FOOD, countFloor } from './terrain';
import { NO_ANIMALS, type Rig, makeRig, makeView, misplaced } from './testkit';
import { type Animal, MODE_FLY, ST_ROOST } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const geese = (rig: Rig): Animal[] => rig.living('goose').map((v) => v as unknown as Animal);
const doing = (rig: Rig, a: Animal): string => rig.eco.inspect(a.id)?.lines[0] ?? '';
const afloat = (rig: Rig, a: Animal): boolean => WATER_LEVEL[rig.world.get(a.cx, a.cy, a.cz)] !== 0;
const grass = (rig: Rig): number => countFloor(rig.world, (s) => ((FOOD[s] as number) & FOOD_GRASS) !== 0);
const GOOSE_SP = SPECIES[GOOSE] as Species;

/** Run until the clock next reads this hour of the day. */
function untilHour(rig: Rig, hour: number, each?: (tick: number) => void): void {
  const left = (): number => (hour - rig.clock.hour + 24) % 24;
  let guard = 0;
  while (left() > 0.01 && left() < 23.99 && guard++ < 30000) rig.ticks(1, each);
}

describe('geese', () => {
  it('a skein is put down on the widest fresh water, and sleeps out on it through the night, each goose with room of its own', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 22, startHour: 17, weather: 'clear' });
    const e = state(rig);
    const water = roostWater(e, GOOSE_SP);
    expect(water).not.toBeNull();
    for (const b of e.habitat.bodies) if (!b.sea) expect(b.area).toBeLessThanOrEqual((water as { area: number }).area);
    expect(geese(rig).length).toBe(12);
    for (const a of geese(rig)) expect(a.group.body).toBe(water);
    untilHour(rig, 23.5);
    const all = geese(rig);
    for (const a of all) {
      // On the water, and in a cell of the pond (the habitat's cells are two blocks across, so a point in one is within two of its corner).
      expect(afloat(rig, a), `#${a.id} on the water`).toBe(true);
      expect(e.habitat.bodyNear(a.x, a.z, 2)).toBe(water);
      expect(a.state).toBe(ST_ROOST);
      expect(a.anim).toBe('sleep');
      expect(doing(rig, a)).toBe('Asleep on the water.');
    }
    // No two of them sit in one another, as two once did.
    for (const a of all) for (const b of all) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.z - b.z), `#${a.id} and #${b.id}`).toBeGreaterThan(0.9);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('by day it grazes a meadow and the grass it eats is gone, while a few at a time stand with their heads up', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 22, startHour: 6, weather: 'clear' });
    const before = grass(rig);
    let samples = 0;
    let onField = 0;
    let eating = 0;
    let downMoments = 0;
    let watched = 0;
    untilHour(rig, 15, (tick) => {
      if (tick % 50 !== 0 || rig.clock.hour < 9) return;
      let down = 0;
      let watching = 0;
      for (const a of geese(rig)) {
        samples++;
        if (a.mode === MODE_FLY || afloat(rig, a)) continue;
        onField++;
        down++;
        if (a.anim === 'eat' || a.anim === 'work') eating++;
        if (doing(rig, a) === 'Keeping watch.') watching++;
      }
      if (down >= 8) {
        downMoments++;
        if (watching > 0) watched++;
      }
    });
    // Most of the day on a field, and a good part of that with their bills in the grass, eating or stepping on to the
    // next tuft. (Fed, a goose rests: by the afternoon, a flock that has grazed since first light is sitting about more.)
    expect(onField / samples).toBeGreaterThan(0.5);
    expect(eating / onField).toBeGreaterThan(1 / 3);
    // Nothing else lives here and nothing grows in the winter: every tuft gone is one they ate.
    expect(grass(rig)).toBeLessThan(before - 40);
    // Whenever the flock is down, nearly always one or more of it is keeping watch.
    expect(downMoments).toBeGreaterThan(30);
    expect(watched / downMoments).toBeGreaterThan(0.6);
  });

  it('in the air the skein draws out into a V behind the first goose up, half on each side of it', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 22, startHour: 6.5, weather: 'clear' });
    let behind = 0;
    let ahead = 0;
    let onArm = 0;
    let left = 0;
    let right = 0;
    untilHour(rig, 17.5, (tick) => {
      if (tick % 10 !== 0) return;
      for (const g of new Set(geese(rig).map((a) => a.group))) {
        const up = g.members.filter((m) => m.mode === MODE_FLY);
        // The whole skein in the air and going somewhere: not rising from the field or dropping onto the water.
        if (up.length < 6 || up.length < g.members.length || g.landing) continue;
        const lead = up[0] as Animal;
        const speed = Math.hypot(lead.vx, lead.vz);
        if (speed < 5) continue;
        for (const m of up.slice(1)) {
          const back = ((lead.x - m.x) * lead.vx + (lead.z - m.z) * lead.vz) / speed;
          const side = ((m.x - lead.x) * -lead.vz + (m.z - lead.z) * lead.vx) / speed;
          if (back > 0.5) behind++;
          else ahead++;
          // On one of the V's two arms, which run back from the leader at some 37 degrees to its line of flight.
          const angle = (Math.atan2(Math.abs(side), back) * 180) / Math.PI;
          if (back > 0.5 && angle > 20 && angle < 55) onArm++;
          if (side > 0.5) right++;
          else if (side < -0.5) left++;
        }
      }
    });
    // (Flocking alone, as a goose flock first flew, keeps four in five of them behind the leader but puts only one in
    // five or fewer on an arm: most trail straight behind it.)
    const all = behind + ahead;
    expect(all).toBeGreaterThan(200);
    expect(behind / all).toBeGreaterThan(0.95);
    expect(onArm / all).toBeGreaterThan(0.7);
    expect(Math.min(left, right) / (left + right)).toBeGreaterThan(0.35);
  });

  it('someone walking up to a grazing flock puts it up, and it comes down again well away from them', () => {
    const person = makeView(7, 'villager', 5, 20, 250);
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 22, startHour: 9, people: [person], weather: 'clear' });
    untilHour(rig, 10.5);
    const flock = (geese(rig)[0] as Animal).group;
    const down = (): Animal[] => flock.members.filter((m) => m.mode !== MODE_FLY && !afloat(rig, m));
    expect(down().length).toBe(flock.members.length);
    // Walk straight at the middle of it, at a walking pace, until it goes up.
    person.x = flock.mx + 40;
    person.z = flock.mz;
    person.y = (flock.members[0] as Animal).y;
    let went = false;
    let closest = Infinity;
    rig.ticks(600, () => {
      if (went) return;
      const dx = flock.mx - person.x;
      const dz = flock.mz - person.z;
      const d = Math.hypot(dx, dz);
      closest = Math.min(closest, d);
      if (flock.members.every((m) => m.mode === MODE_FLY)) {
        went = true;
        return;
      }
      person.x += (dx / d) * 0.15;
      person.z += (dz / d) * 0.15;
    });
    expect(went).toBe(true);
    // Up while the walker is still a good way off: geese do not let anyone near.
    expect(closest).toBeGreaterThan(15);
    // Down again within a minute, every one of them far from where the walker stopped. (Looked at as the last of them
    // lands: later in the day the flock may be up again, for another field or for its water.)
    let landed = false;
    rig.ticks(600, () => {
      if (landed || flock.members.some((m) => m.mode === MODE_FLY)) return;
      landed = true;
      for (const a of flock.members) expect(Math.hypot(a.x - person.x, a.z - person.z), `#${a.id}`).toBeGreaterThan(40);
    });
    expect(landed).toBe(true);
  });

  it('they fly off north in the spring, and come back late in the autumn with the young they raised', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 1, startHour: 6, weather: 'clear' });
    const e = state(rig);
    expect(rig.row('goose').count).toBe(12);
    const lastZ = new Map<number, number>();
    rig.days(1.5, () => {
      for (const a of geese(rig)) lastZ.set(a.id, a.z);
    });
    // All gone, and each went over the north edge of the map.
    expect(rig.row('goose').count).toBe(0);
    expect(rig.row('goose').away).toBe(12);
    expect(lastZ.size).toBe(12);
    for (const [id, z] of lastZ) expect(z, `#${id}`).toBeLessThan(8);
    // The summer passes: the clock is put on to the second half of the autumn.
    const born = rig.row('goose').births;
    rig.clock.time += 15 * DAY_SECONDS;
    const firstZ = new Map<number, number>();
    rig.ticks(1200, () => {
      for (const a of geese(rig)) if (!firstZ.has(a.id)) firstZ.set(a.id, a.z);
    });
    expect(rig.clock.season).toBe('autumn');
    const row = rig.row('goose');
    expect(row.away).toBe(0);
    expect(row.births).toBeGreaterThan(born);
    expect(row.count).toBe(12 + row.births - row.deaths);
    // The young are this year's, hatched at the start of the summer and nearly grown, in the skein with the rest.
    const young = geese(rig).filter((a) => (e.now - a.born) / DAY_SECONDS < GOOSE_SP.mature);
    expect(young.length).toBe(row.births - born);
    for (const a of young) expect((e.now - a.born) / DAY_SECONDS).toBeGreaterThan(5);
    // In over the north edge: each one first seen in the air in the strip along it, flying south.
    expect(firstZ.size).toBe(row.count);
    for (const [id, z] of firstZ) expect(z, `#${id}`).toBeLessThan(16);
    expect(rig.row('goose').count).toBeLessThanOrEqual(rig.row('goose').cap);
  });

  it('a skein that went north hungry brings back no young', () => {
    const rig = makeRig({ ...only({ goose: 12 }), startDay: 1, startHour: 6, weather: 'clear' });
    const e = state(rig);
    rig.days(1.5);
    expect(rig.row('goose').away).toBe(12);
    for (const g of e.groups) if (g.sp.index === GOOSE) for (const a of g.absent) a.hunger = 0.6;
    rig.clock.time += 15 * DAY_SECONDS;
    rig.ticks(600);
    expect(rig.row('goose').births).toBe(0);
    expect(rig.row('goose').count).toBeGreaterThan(0);
  });
});
