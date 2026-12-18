// Seals: a colony on the beach farthest from people, hauled out on it through
// the middle of the day and at sea from the evening to the morning, diving for
// fish that come off the stock of the stretch of sea it fishes, which is never
// the water people fish from. Pups are born on the beach in the summer and keep
// to their mothers, and someone coming near puts the whole colony into the
// water, to watch them from there until they have gone.

import { describe, expect, it } from 'vitest';
import type { EntityView } from '../api';
import { peoplesWater } from './colony';
import { B } from '../../world/blocks';
import { halt } from './motion';
import { FLOAT } from './movers';
import { afloat } from './sealplaces';
import type { Eco } from './state';
import type { WaterBody } from './habitat';
import { SEAL } from './species';
import { NO_ANIMALS, type Rig, makeRig, makeView, misplaced } from './testkit';
import { waterTop } from './terrain';
import { type Animal, MODE_SLIDE, MODE_STILL, ST_HUNT, ST_SWIM } from './types';

const only = (populations: Record<string, number>, fishing: { x: number; z: number }[] = []) => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false, fishing },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const seals = (rig: Rig): Animal[] => rig.living('seal').map((v) => v as unknown as Animal);
const doing = (rig: Rig, a: Animal): string => rig.eco.inspect(a.id)?.lines[0] ?? '';
const ashore = (rig: Rig, a: Animal): boolean => a.mode !== MODE_SLIDE && !afloat(state(rig), a);

/** Run until the clock next reads this hour of the day. */
function untilHour(rig: Rig, hour: number, each?: (tick: number) => void): void {
  const left = (): number => (hour - rig.clock.hour + 24) % 24;
  let guard = 0;
  while (left() > 0.01 && left() < 23.99 && guard++ < 30000) rig.ticks(1, each);
}

/** Where people fish from: off the south end of the beach. */
const QUAY = { x: 30, z: 236 };

describe('seals', () => {
  it('a colony keeps to the beach farthest from people, hauled out on it at midday and at sea from evening to morning', () => {
    const rig = makeRig({ ...only({ seal: 10 }, [QUAY]), startDay: 2, startHour: 6, weather: 'clear' });
    const e = state(rig);
    const all = seals(rig);
    expect(all.length).toBe(10);
    const g = (all[0] as Animal).group;
    // The far end of the coast from the quay.
    expect(Math.hypot(g.hx - QUAY.x, g.hz - QUAY.z)).toBeGreaterThan(120);
    untilHour(rig, 13);
    let out = 0;
    for (const a of seals(rig)) {
      if (!ashore(rig, a)) continue;
      out++;
      expect(Math.hypot(a.x - g.hx, a.z - g.hz), `#${a.id} on its colony's beach`).toBeLessThan(16);
      expect(['sleep', 'idle']).toContain(a.anim);
      expect(['Asleep on the beach.', 'Hauled out on the beach.']).toContain(doing(rig, a));
    }
    expect(out).toBeGreaterThanOrEqual(9);
    // No two lie in one another.
    const lying = seals(rig).filter((a) => ashore(rig, a));
    for (const a of lying) for (const b of lying) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.z - b.z), `#${a.id} and #${b.id}`).toBeGreaterThan(1);
    untilHour(rig, 23);
    for (const a of seals(rig)) expect(afloat(e, a), `#${a.id} at sea at night`).toBe(true);
    untilHour(rig, 13);
    expect(seals(rig).filter((a) => ashore(rig, a)).length).toBeGreaterThanOrEqual(9);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('they dive for fish that come off the stock of the stretch they fish, which is never the water people fish from', () => {
    const rig = makeRig({ ...only({ seal: 10 }), startDay: 2, startHour: 16, weather: 'clear' });
    const e = state(rig);
    const g = (seals(rig)[0] as Animal).group;
    // People take to fishing the very stretch the colony fishes: the colony leaves it to them.
    const was = g.body as WaterBody;
    expect(was).not.toBeNull();
    const spot = { x: 0, y: 0, z: 0 };
    e.habitat.pointIn(was, e.rng, spot);
    e.fishing = [{ x: spot.x, z: spot.z }];
    expect(peoplesWater(e, was)).toBe(true);
    g.feedUntil = 0;
    rig.ticks(100);
    expect(g.body).not.toBe(was);
    const theirs = was.stock;
    const before = new Map(e.habitat.bodies.map((b) => [b.id, b.stock]));
    const fished = new Set<WaterBody>();
    const eaten = e.eaten[SEAL] as number;
    let dives = 0;
    let under = 0;
    let home = 0;
    untilHour(rig, 7, (tick) => {
      if (tick % 10 !== 0) return;
      const body = g.body as WaterBody;
      expect(peoplesWater(e, body)).toBe(false);
      fished.add(body);
      for (const a of g.members) {
        if (a.state !== ST_HUNT) continue;
        dives++;
        // Never in the people's water; in the stretch the colony fishes (it may have just moved on from another);
        // and for most of a dive well under the surface (the sea's top cell is 15).
        const at = e.habitat.bodyNear(a.x, a.z, 2);
        expect(at, `#${a.id} diving in the people's water`).not.toBe(was);
        if (at === body) home++;
        if (a.y < 15) under++;
        expect(a.anim).toBe('dive');
      }
    });
    expect(dives).toBeGreaterThan(100);
    expect(under / dives).toBeGreaterThan(0.7);
    expect(home / dives).toBeGreaterThan(0.95);
    expect((e.eaten[SEAL] as number) - eaten).toBeGreaterThan(10);
    // What they caught came off the water they fished, and none of it off the people's.
    expect(was.stock).toBeGreaterThanOrEqual(theirs);
    expect([...fished].some((b) => b.stock < (before.get(b.id) as number))).toBe(true);
    for (const a of seals(rig)) expect(a.hunger).toBeLessThan(0.4);
  });

  it('pups are born on the beach in the summer, and keep to their mothers on the sand and in the sea', () => {
    const rig = makeRig({ ...only({ seal: 12 }), startDay: 4, startHour: 6, weather: 'clear' });
    const e = state(rig);
    const known = new Set(seals(rig).map((a) => a.id));
    const born: Animal[] = [];
    let apart = 0;
    let looks = 0;
    rig.days(8, (tick) => {
      if (tick % 20 !== 0) return;
      for (const a of seals(rig)) {
        if (known.has(a.id)) continue;
        known.add(a.id);
        born.push(a);
        expect(rig.clock.seasonIndex, `#${a.id} born in the summer`).toBe(1);
        expect(ashore(rig, a), `#${a.id} born on the beach`).toBe(true);
        expect(a.mother).not.toBeNull();
      }
      for (const p of born) {
        const m = p.mother;
        if (!p.alive || !m || !m.alive) continue;
        looks++;
        if (Math.hypot(p.x - m.x, p.z - m.z) > 8) apart++;
      }
    });
    expect(born.length).toBeGreaterThanOrEqual(2);
    expect(looks).toBeGreaterThan(1000);
    expect(apart / looks).toBeLessThan(0.05);
    // Pups that have been in the sea with their mothers, and out again.
    expect(born.filter((p) => p.alive).length).toBe(born.length);
    expect(seals(rig).filter((a) => a.mother && afloat(e, a)).length + seals(rig).filter((a) => a.mother && ashore(rig, a)).length).toBeGreaterThan(0);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('someone coming near puts the whole colony into the water, where it watches them until they have gone', () => {
    const person: EntityView = makeView(7, 'villager', 200, 20, 128);
    const rig = makeRig({ ...only({ seal: 10 }), startDay: 2, startHour: 8, people: [person], weather: 'clear' });
    const e = state(rig);
    untilHour(rig, 11);
    const g = (seals(rig)[0] as Animal).group;
    const out = (): Animal[] => g.members.filter((a) => ashore(rig, a));
    expect(out().length).toBeGreaterThanOrEqual(8);
    // Walk down the beach at the colony from up the shore.
    person.x = g.hx + 45;
    person.z = g.hz;
    person.y = (out()[0] as Animal).y;
    let all = -1;
    let closest = Infinity;
    rig.ticks(900, (tick) => {
      if (all >= 0) return;
      const d = Math.hypot(person.x - g.hx, person.z - g.hz);
      closest = Math.min(closest, d);
      if (out().length === 0) {
        all = tick;
        return;
      }
      if (d > 6) {
        person.x += ((g.hx - person.x) / d) * 0.14;
        person.z += ((g.hz - person.z) / d) * 0.14;
      }
    });
    expect(all).toBeGreaterThan(0);
    // Into the water while they were still a way off: a seal does not let anyone near it on land.
    expect(closest).toBeGreaterThan(8);
    // They stay in the water while the person stands on the beach, out from the edge and turned to them.
    let seen = 0;
    let looks = 0;
    let facing = 0;
    rig.ticks(600, (tick) => {
      seen += out().length;
      if (tick % 20 !== 0) return;
      for (const a of g.members) {
        if (a.mother || a.mode !== MODE_STILL || !afloat(e, a)) continue;
        looks++;
        const want = Math.atan2(person.x - a.x, person.z - a.z);
        const off = Math.abs(((want - a.yaw + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
        if (off < 0.6) facing++;
        expect(doing(rig, a)).toBe('Watching from the water.');
      }
    });
    expect(seen).toBe(0);
    expect(looks).toBeGreaterThan(100);
    expect(facing / looks).toBeGreaterThan(0.8);
    // Gone: within a couple of hours the colony is back out on its beach.
    person.x = g.hx + 300;
    let back = false;
    rig.ticks(2400, () => {
      if (!back && out().length >= 8) back = true;
    });
    expect(back).toBe(true);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('a seal in water that something stands high over still finds the surface, and gets on with fishing', () => {
    // The crown of a tree on the shore stands over the water. The column reads as roofed over to `waterTop`, and a
    // seal that had paddled in under it took itself to be under water with no surface above it: it starved there.
    const rig = makeRig({ ...only({ seal: 10 }), startDay: 2, startHour: 12, weather: 'clear' });
    const e = state(rig);
    const w = rig.world;
    const a = seals(rig)[0] as Animal;
    const spot = { x: 0, y: 0, z: 0 };
    e.habitat.pointIn(a.group.body as WaterBody, e.rng, spot);
    const x = Math.floor(spot.x);
    const z = Math.floor(spot.z);
    const top = waterTop(w, x, z);
    expect(top).toBeGreaterThan(0);
    w.set(x, top + 11, z, B.oak_leaves);
    expect(waterTop(w, x, z), 'the column reads as roofed over').toBe(-1);
    // Starving, and lying at the surface there.
    halt(a);
    a.x = x + 0.5;
    a.z = z + 0.5;
    a.cx = x;
    a.cz = z;
    a.cy = top;
    a.y = a.gy = top + FLOAT;
    a.arrived = true;
    a.state = ST_SWIM;
    a.until = 0;
    a.hunger = 0.9;
    a.nextThink = e.tick;
    e.hash.moved(a);
    expect(afloat(e, a)).toBe(true);
    rig.ticks(300);
    expect(a.cx !== x || a.cz !== z || a.y < top, `#${a.id} dives or swims off (${doing(rig, a)})`).toBe(true);
  });
});
