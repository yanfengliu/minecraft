// Hawks and owls: a pair to a nest tree by open ground, the hawk hunting by
// day and the owl by night, living on voles and taking a rabbit or a squirrel
// caught in the open, the cock feeding the hen while she sits, the young
// raised on the nest, and grown young leaving to hold a country of their own.

import { describe, expect, it } from 'vitest';
import { IS_LEAVES, IS_LOG } from '../../world/blocks';
import { H_MEADOW } from './country';
import { nestTree } from './eyrie';
import { FIXTURE } from './fixture';
import { HAWK, OWL, RABBIT, SQUIRREL } from './species';
import type { Eco } from './state';
import type { EntityView } from '../api';
import { NO_ANIMALS, type Rig, TICKS_PER_DAY, makeRig, makeView, misplaced } from './testkit';
import {
  type Animal, DIED_HUNGER, DIED_PREDATOR, MODE_CLIMB, MODE_FLY, MODE_STILL, ST_CHASE, ST_FEED, ST_HIDE, ST_ROOST, WHY_BREED,
} from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const living = (rig: Rig, kind: string): Animal[] => state(rig).animals.filter((a) => a.alive && a.sp.kind === kind);
const doing = (rig: Rig, a: Animal): string => rig.eco.inspect(a.id)?.lines[0] ?? '';
/** How far it is across the ground from the tree its pair nests in. */
const fromNest = (a: Animal): number => Math.hypot(a.x - a.group.hx, a.z - a.group.hz);

describe('hawks and owls', () => {
  it('a pair of each is stocked at a nest in the crown of a tree, with open ground near it, a cock and a hen', () => {
    for (const seed of [1, 2]) {
      const rig = makeRig({ seed, ...only({ hawk: 2, owl: 2 }), startDay: 8, startHour: 10, weather: 'clear' });
      const e = state(rig);
      const w = rig.world;
      for (const kind of ['hawk', 'owl']) {
        const all = living(rig, kind);
        expect(all.length, `${kind}s on seed ${seed}`).toBe(2);
        const [a, b] = all as [Animal, Animal];
        expect(a.group).toBe(b.group);
        expect(a.female).not.toBe(b.female);
        const g = a.group;
        const x = Math.floor(g.hx);
        const z = Math.floor(g.hz);
        expect(IS_LEAVES[w.get(x, w.height(x, z) - 1, z)], `${kind} nest on seed ${seed}`).toBeTruthy();
        expect(e.habitat.nearest(H_MEADOW, g.hx, g.hz, 40, e.spot)).toBe(true);
      }
      expect(misplaced(w, rig.eco.views)).toEqual([]);
    }
  });

  it('a hawk is out by day and asleep on its nest at night; an owl the other way about', () => {
    const rig = makeRig({ seed: 1, ...only({ hawk: 2, owl: 2 }), startDay: 8, startHour: 0, weather: 'clear' });
    const tally = { hawk: { dayOut: 0, day: 0, nightIn: 0, night: 0 }, owl: { dayOut: 0, day: 0, nightIn: 0, night: 0 } };
    const problems = new Set<string>();
    rig.ticks(TICKS_PER_DAY * 2, (tick) => {
      if (tick % 50 !== 0) return;
      const h = rig.clock.hour;
      // Midsummer: well inside the light, and well inside the dark.
      const light = h > 8 && h < 18;
      const dark = h < 2.5 || h > 23;
      if (!light && !dark) return;
      for (const kind of ['hawk', 'owl'] as const) {
        for (const a of living(rig, kind)) {
          const asleep = a.state === ST_ROOST;
          if (asleep) {
            if (a.mode !== MODE_STILL || fromNest(a) > 1.2) problems.add(`${kind} #${a.id} roosts away from its nest`);
            if (doing(rig, a) !== 'Roosting.') problems.add(`${kind} #${a.id} asleep is said to be: ${doing(rig, a)}`);
          }
          const t = tally[kind];
          // The hawk's day is the owl's night.
          const itsDay = kind === 'hawk' ? light : dark;
          if (itsDay) {
            t.day++;
            if (!asleep) t.dayOut++;
          } else {
            t.night++;
            if (asleep) t.nightIn++;
          }
        }
      }
    });
    expect([...problems]).toEqual([]);
    for (const kind of ['hawk', 'owl'] as const) {
      const t = tally[kind];
      expect(t.dayOut / t.day, `${kind} out in its hours`).toBeGreaterThan(0.95);
      expect(t.nightIn / t.night, `${kind} asleep out of them`).toBeGreaterThan(0.95);
    }
  });

  it('stoops on rabbits and squirrels only out in the open, breaks off when they reach a burrow, a tree or cover, and takes none there', () => {
    let taken = 0;
    const stoops = { rabbit: 0, squirrel: 0 };
    let escaped = 0;
    for (const seed of [1, 2]) {
      const rig = makeRig({ seed, ...only({ hawk: 2, owl: 2, rabbit: 48, squirrel: 9 }), startDay: 8, startHour: 5, weather: 'clear' });
      const e = state(rig);
      const w = rig.world;
      /** Where a rabbit or squirrel is safe from a bird: down its burrow, up its tree, or under the boughs. */
      const safe = (p: Animal): string =>
        p.hidden || p.state === ST_HIDE ? 'hidden' : p.mode === MODE_CLIMB && p.y > p.gy + 0.8 ? 'up its tree' : w.height(p.cx, p.cz) > p.cy + 1 ? 'under cover' : '';
      /** A trunk within two cells of it, at its feet or its head: a bound away, even after the tick it had to move. */
      const besideTrunk = (p: Animal): boolean => {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) if (IS_LOG[w.get(p.cx + dx, p.cy, p.cz + dz)] || IS_LOG[w.get(p.cx + dx, p.cy + 1, p.cz + dz)]) return true;
        }
        return false;
      };
      const before = new Map<number, string>();
      const chased = new Map<number, Animal>();
      const safeFor = new Map<number, number>();
      const problems = new Set<string>();
      const takenSoFar = (): number => e.died(RABBIT, DIED_PREDATOR) + e.died(SQUIRREL, DIED_PREDATOR);
      let counted = takenSoFar();
      let judged = 0;
      rig.ticks(TICKS_PER_DAY * 4, () => {
        for (const a of e.animals) {
          if (!a.alive || (a.sp.kind !== 'hawk' && a.sp.kind !== 'owl')) continue;
          const p = a.state === ST_CHASE ? a.prey : null;
          if (!p) {
            chased.delete(a.id);
            continue;
          }
          if (chased.get(a.id) !== p) {
            stoops[p.sp.kind as 'rabbit' | 'squirrel']++;
            safeFor.set(a.id, 0);
            // A squirrel beside a tree is round the trunk before anything can drop on it: no bird tries.
            if (p.sp.kind === 'squirrel' && besideTrunk(p)) problems.add(`${a.sp.kind} #${a.id} stooped on squirrel #${p.id} beside a trunk`);
          }
          chased.set(a.id, p);
          // The prey may reach safety in the tick after the bird looked: by the tick after that the stoop is over.
          const where = safe(p);
          const ticks = where === '' ? 0 : (safeFor.get(a.id) ?? 0) + 1;
          if (ticks === 1) escaped++;
          safeFor.set(a.id, ticks);
          if (ticks > 2) problems.add(`${a.sp.kind} #${a.id} still stooping on ${p.sp.kind} #${p.id} ${where}`);
        }
        const died: { name: string; was: string }[] = [];
        for (const p of e.animals) {
          if (p.sp.kind !== 'rabbit' && p.sp.kind !== 'squirrel') continue;
          if (p.alive) before.set(p.id, safe(p));
          else if (before.has(p.id)) {
            died.push({ name: `${p.sp.kind} #${p.id}`, was: before.get(p.id) as string });
            before.delete(p.id);
          }
        }
        // Those that died in a tick when as many were taken as died: each of them was taken.
        const now = takenSoFar();
        if (now > counted && now - counted === died.length) {
          for (const d of died) {
            judged++;
            if (d.was !== '') problems.add(`${d.name} taken while ${d.was}`);
          }
        }
        counted = now;
      });
      expect([...problems], `seed ${seed}`).toEqual([]);
      const killed = rig.row('rabbit').killed + rig.row('squirrel').killed;
      const stats = rig.eco.stats().kills as Record<string, number>;
      // With no foxes or wolves, every kill is a hawk's or an owl's, and is counted as theirs.
      expect(killed).toBe((stats.hawk ?? 0) + (stats.owl ?? 0));
      expect(judged, `seed ${seed}`).toBe(killed);
      taken += killed;
    }
    expect(stoops.rabbit).toBeGreaterThan(20);
    expect(stoops.squirrel).toBeGreaterThan(10);
    expect(escaped).toBeGreaterThan(5);
    expect(taken).toBeGreaterThan(5);
  });

  it('with no rabbits or squirrels it lives on voles, through a winter and a wet spell', () => {
    const rig = makeRig({ seed: 2, ...only({ hawk: 2, owl: 2 }), startDay: 20, startHour: 6 });
    const e = state(rig);
    let hungriest = 0;
    const watch = (tick: number): void => {
      if (tick % 100 !== 0) return;
      for (const a of e.animals) if (a.alive && (a.sp.kind === 'hawk' || a.sp.kind === 'owl')) hungriest = Math.max(hungriest, a.hunger);
    };
    // Two days and nights of rain in the middle of the winter, with the weather left to itself either side.
    rig.days(2, watch);
    rig.weather.force('rain');
    rig.days(2, watch);
    rig.weather.force(null);
    rig.days(3, watch);
    for (const kind of ['hawk', 'owl']) {
      expect(rig.count(kind), kind).toBe(2);
      expect(rig.row(kind).starved, kind).toBe(0);
    }
    expect(e.died(HAWK, DIED_HUNGER) + e.died(OWL, DIED_HUNGER)).toBe(0);
    expect(hungriest).toBeLessThan(0.8);
  });

  it('in spring the hen sits, the cock brings her food, and the young are raised on the nest', () => {
    const rig = makeRig({ seed: 1, ...only({ hawk: 2, owl: 2 }), startDay: 0, startHour: 6, weather: 'clear' });
    const e = state(rig);
    const fed = { hawk: 0, owl: 0 };
    const was = new Map<number, number>();
    const problems = new Set<string>();
    let hens = 0;
    let henHungriest = 0;
    rig.ticks(TICKS_PER_DAY * 9, (tick) => {
      for (const a of e.animals) {
        if (!a.alive || (a.sp.kind !== 'hawk' && a.sp.kind !== 'owl')) continue;
        const kind = a.sp.kind as 'hawk' | 'owl';
        // A meal brought to the nest: the hen goes from anything else to eating, for the reason that she is breeding.
        if (a.state === ST_FEED && a.why === WHY_BREED && was.get(a.id) !== ST_FEED) {
          fed[kind]++;
          if (!a.female) problems.add(`${kind} cock #${a.id} was brought food`);
          if (doing(rig, a) !== 'Eating what its mate brought.') problems.add(`${kind} hen fed is said to be: ${doing(rig, a)}`);
        }
        was.set(a.id, a.state);
        if (tick % 20 !== 0) continue;
        if (a.female && (a.dueAt !== 0 || a.young > 0)) {
          hens++;
          henHungriest = Math.max(henHungriest, a.hunger);
        }
        // A nestling stays on the nest, and is fed there.
        if (a.mother && a.mode === MODE_STILL && fromNest(a) > 1.2) problems.add(`${kind} nestling #${a.id} off the nest`);
      }
    });
    expect([...problems]).toEqual([]);
    expect(hens).toBeGreaterThan(0);
    expect(fed.hawk + fed.owl).toBeGreaterThan(4);
    expect(henHungriest).toBeLessThan(0.9);
    expect(rig.row('hawk').births + rig.row('owl').births).toBeGreaterThan(0);
    for (const kind of ['hawk', 'owl']) expect(rig.row(kind).starved, kind).toBe(0);
  });

  it('a grown young bird leaves its parents to hold a country of its own, well away from theirs', () => {
    const rig = makeRig({ seed: 1, ...only({ hawk: 2 }), startDay: 0, startHour: 6, weather: 'clear' });
    const e = state(rig);
    const first = (living(rig, 'hawk')[0] as Animal).group;
    rig.days(24);
    const groups = e.groups.filter((g) => !g.gone && g.sp.kind === 'hawk');
    expect(rig.row('hawk').births).toBeGreaterThan(0);
    expect(groups.length).toBe(2);
    const other = groups.find((g) => g !== first);
    expect(other).toBeDefined();
    if (!other) return;
    expect(Math.hypot(other.hx - first.hx, other.hz - first.hz)).toBeGreaterThanOrEqual(first.sp.apart);
    for (const m of other.members) expect(m.mother).toBeNull();
  });

  it('a bird down on a perch or at its meal flies off from a person coming near, and keeps away from them', () => {
    for (const seed of [1, 2]) {
      const people: EntityView[] = [];
      const rig = makeRig({ seed, ...only({ hawk: 2 }), startDay: 8, startHour: 9, weather: 'clear', people });
      let target: Animal | undefined;
      for (let i = 0; i < TICKS_PER_DAY / 2 && !target; i++) {
        rig.ticks(1);
        target = living(rig, 'hawk').find((a) => a.mode === MODE_STILL && a.state !== ST_ROOST && !a.mother);
      }
      expect(target, `seed ${seed}`).toBeDefined();
      if (!target) return;
      const a = target;
      const x = a.x + 6;
      const z = a.z;
      people.push(makeView(900001, 'villager', x, rig.world.height(Math.floor(x), Math.floor(z)), z));
      let flew = -1;
      let nearest = Infinity;
      for (let i = 0; i < TICKS_PER_DAY / 12; i++) {
        rig.ticks(1);
        if (flew < 0 && a.mode === MODE_FLY) flew = i;
        if (flew >= 0 && a.mode === MODE_STILL) nearest = Math.min(nearest, Math.hypot(a.x - x, a.z - z));
      }
      // Off within a couple of seconds, and down again only well away from where the person stands.
      expect(flew, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      expect(flew, `seed ${seed}`).toBeLessThan(30);
      expect(nearest, `seed ${seed}`).toBeGreaterThan(a.sp.flight);
      expect(nearest, `seed ${seed}`).toBeLessThan(Infinity);
    }
  });
});

describe('ground people keep for themselves', () => {
  it('a hawk or an owl may cross it on the wing, but never nests, perches, stoops or feeds in it', () => {
    let near = 0;
    let taken = 0;
    for (const seed of [1, 2]) {
      const setup = { ...only({ hawk: 2, owl: 2, rabbit: 48, squirrel: 9 }).eco };
      // The open meadow, and the trees each pair would have nested in had people not kept that ground.
      const nests = state(makeRig({ seed, eco: setup, startDay: 8, startHour: 5, weather: 'clear' })).groups.filter((g) => g.sp.kind === 'hawk' || g.sp.kind === 'owl');
      expect(nests.length).toBe(2);
      const areas = [{ x: FIXTURE.meadow.x, z: FIXTURE.meadow.z, radius: 32 }, ...nests.map((g) => ({ x: g.hx, z: g.hz, radius: 18 }))];
      const inside = (x: number, z: number): boolean => areas.some((r) => Math.hypot(x - r.x, z - r.z) < r.radius - 0.75);
      const rig = makeRig({ seed, eco: { ...setup, avoid: areas }, startDay: 8, startHour: 5, weather: 'clear' });
      const e = state(rig);
      const problems = new Set<string>();
      const homes = e.groups.filter((g) => g.sp.kind === 'hawk' || g.sp.kind === 'owl');
      expect(homes.length).toBe(2);
      for (const g of homes) if (inside(g.hx, g.hz)) problems.add(`${g.sp.kind} nest inside`);
      const alive = new Set<Animal>();
      const takenSoFar = (): number => e.died(RABBIT, DIED_PREDATOR) + e.died(SQUIRREL, DIED_PREDATOR);
      let counted = takenSoFar();
      rig.ticks(TICKS_PER_DAY * 2, () => {
        const died: Animal[] = [];
        for (const a of e.animals) {
          const kind = a.sp.kind;
          if (kind === 'rabbit' || kind === 'squirrel') {
            if (a.alive) alive.add(a);
            else if (alive.delete(a)) died.push(a);
            continue;
          }
          if (!a.alive || (kind !== 'hawk' && kind !== 'owl')) continue;
          if (areas.some((r) => Math.hypot(a.x - r.x, a.z - r.z) < r.radius + 30)) near++;
          if (a.state === ST_CHASE && inside(a.px, a.pz)) problems.add(`${kind} #${a.id} stooping on something inside`);
          if (a.mode !== MODE_FLY && inside(a.x, a.z)) problems.add(`${kind} #${a.id} down inside, state ${a.state}`);
        }
        // Those that died in a tick when as many were taken as died were taken where they lay.
        const now = takenSoFar();
        if (now > counted && now - counted === died.length) {
          taken += died.length;
          for (const p of died) if (inside(p.x, p.z)) problems.add(`${p.sp.kind} #${p.id} taken inside`);
        }
        counted = now;
      });
      // A pair looking for a tree in the middle of such ground finds one outside it, or none.
      for (const g of nests) {
        for (let i = 0; i < 20; i++) if (nestTree(e, g.hx, g.hz, 30, g.sp.index, null, e.spot) && inside(e.spot.x, e.spot.z)) problems.add(`${g.sp.kind} nest tree found inside`);
      }
      expect([...problems], `seed ${seed}`).toEqual([]);
    }
    // They hunted all round it, and took what they could outside it.
    expect(near).toBeGreaterThan(1000);
    expect(taken).toBeGreaterThan(0);
  });
});

describe('what the land carries', () => {
  it('a pair or two of each, their nests as far apart as a pair holds country', () => {
    const rig = makeRig({ seed: 1, startDay: 8, startHour: 10 });
    for (const kind of ['hawk', 'owl']) {
      const row = rig.row(kind);
      expect(row.count, kind).toBeGreaterThanOrEqual(2);
      expect(row.count, kind).toBeLessThanOrEqual(4);
      expect(row.count % 2, kind).toBe(0);
    }
    const nests = state(rig).groups.filter((g) => !g.gone && (g.sp.kind === 'hawk' || g.sp.kind === 'owl'));
    for (const g of nests) {
      for (const o of nests) {
        if (o === g || o.sp !== g.sp) continue;
        expect(Math.hypot(o.hx - g.hx, o.hz - g.hz), g.sp.kind).toBeGreaterThanOrEqual(g.sp.apart);
      }
    }
  });
});
