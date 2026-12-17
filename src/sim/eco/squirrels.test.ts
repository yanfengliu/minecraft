// Squirrels: a drey is the foot of a tree, its squirrels go up the trunk for
// the night and out of danger and come down it again, they live under the
// trees on what the trees drop, and a fox takes one only on the ground.

import { describe, expect, it } from 'vitest';
import { B, IS_LOG } from '../../world/blocks';
import { standHeight } from '../../world/walk';
import type { EntityView } from '../api';
import { alarmGroup } from './brain';
import { comeDown, goUp, hasTree, treeFoot } from './climbing';
import type { Spot } from './habitat';
import { WALK_OPT, placeWalker } from './motion';
import { kill } from './population';
import type { Eco } from './state';
import { NO_ANIMALS, type Rig, makeRig, misplaced } from './testkit';
import { type Animal, DIED_AGE, type Group, MODE_CLIMB, ST_HIDE, ST_IDLE, ST_STALK, WHY_PREDATOR } from './types';

const only = (populations: Record<string, number>): { eco: { populations: Record<string, number>; immigration: boolean } } => ({
  eco: { populations: { ...NO_ANIMALS, ...populations }, immigration: false },
});

const state = (rig: Rig): Eco => (rig.eco as unknown as { e: Eco }).e;
const squirrels = (rig: Rig): Animal[] => rig.living('squirrel').map((v) => v as unknown as Animal);
const dreys = (rig: Rig): Group[] => [...new Set(squirrels(rig).map((a) => a.group))];
const doing = (rig: Rig, v: EntityView | Animal): string => rig.eco.inspect(v.id)?.lines[0] ?? '';

/** True when one of the four columns beside an animal holds a log at the height of its feet. */
function onBark(rig: Rig, a: Animal): boolean {
  const w = rig.world;
  const y = Math.floor(a.y);
  return IS_LOG[w.get(a.cx + 1, y, a.cz)] === 1 || IS_LOG[w.get(a.cx - 1, y, a.cz)] === 1 || IS_LOG[w.get(a.cx, y, a.cz + 1)] === 1 || IS_LOG[w.get(a.cx, y, a.cz - 1)] === 1;
}

/** Run until the clock next reads this hour of the day. */
function untilHour(rig: Rig, hour: number, each?: (tick: number) => void): void {
  const left = (): number => (hour - rig.clock.hour + 24) % 24;
  let guard = 0;
  while (left() > 0.01 && left() < 23.99 && guard++ < 30000) rig.ticks(1, each);
}

describe('squirrels and their trees', () => {
  it('a drey is the foot of a standing tree, and each squirrel is set down beside it', () => {
    const rig = makeRig({ ...only({ squirrel: 6 }), startDay: 8, startHour: 10, weather: 'clear' });
    const e = state(rig);
    const homes = dreys(rig);
    expect(homes.length).toBe(2);
    for (const g of homes) {
      expect(hasTree(e, g.hx, g.hz), `a trunk to climb at ${g.hx},${g.hz}`).toBe(true);
      for (const a of g.members) expect(Math.hypot(a.x - g.hx, a.z - g.hz)).toBeLessThan(9);
    }
    // Dreys are spread through the woods, not stacked on one tree.
    const [a, b] = homes as [Group, Group];
    expect(Math.hypot(a.hx - b.hx, a.hz - b.hz)).toBeGreaterThan(20);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('they go up the trunk at dusk and come down it in the morning, on the bark all the way', () => {
    const rig = makeRig({ ...only({ squirrel: 6 }), startDay: 8, startHour: 15, weather: 'clear' });
    const all = squirrels(rig);
    expect(all.length).toBe(6);
    const problems: string[] = [];
    const wentUp = new Set<number>();
    const cameDown = new Set<number>();
    const last = new Map<number, number>();
    const watch = (tick: number): void => {
      for (const a of all) {
        if (!a.alive) continue;
        const was = last.get(a.id);
        if (a.mode === MODE_CLIMB) {
          if (!onBark(rig, a)) problems.push(`#${a.id} is climbing with no trunk beside it at ${a.x.toFixed(1)},${a.y.toFixed(1)},${a.z.toFixed(1)}`);
          if (a.anim !== 'climb' && a.anim !== 'descend') problems.push(`#${a.id} climbs with anim ${a.anim}`);
          if (a.hidden) problems.push(`#${a.id} is hidden while still on the trunk`);
          // Up means up: its height only ever changes the way it is going.
          if (was !== undefined && (a.anim === 'climb' ? a.y < was - 1e-6 : a.y > was + 1e-6)) problems.push(`#${a.id} went the wrong way on the trunk`);
          if (a.y < a.gy - 1e-6) problems.push(`#${a.id} is below the ground`);
          (a.anim === 'climb' ? wentUp : cameDown).add(a.id);
          last.set(a.id, a.y);
        } else last.delete(a.id);
        // Out of sight means up in the crown, well off the ground; in sight and not climbing means on the ground,
        // or the part of a block above it that a walker is for a moment after stepping down.
        if (a.hidden && a.y < a.gy + 1.5) problems.push(`#${a.id} is hidden at ground level`);
        if (!a.hidden && a.mode !== MODE_CLIMB && (a.y < a.gy - 1e-6 || a.y >= a.gy + 1)) problems.push(`#${a.id} is at ${a.y.toFixed(2)} with the ground at ${a.gy}`);
      }
      if (tick % 20 === 0) problems.push(...misplaced(rig.world, rig.eco.views));
    };
    untilHour(rig, 23, watch);
    expect(problems.slice(0, 5)).toEqual([]);
    expect(wentUp.size).toBe(6);
    for (const a of all) {
      expect(a.hidden, `#${a.id} out of sight by night`).toBe(true);
      expect(doing(rig, a)).toBe('Up its tree.');
      expect(rig.eco.inspect(a.id)?.lines[1]).toMatch(/night|dark|sleep/i);
    }
    untilHour(rig, 10, watch);
    expect(problems.slice(0, 5)).toEqual([]);
    expect(cameDown.size).toBe(6);
    for (const a of all) expect(a.hidden, `#${a.id} about by day`).toBe(false);
  });

  it('one that sees a person goes up a tree, and comes down when the person has gone', () => {
    const player = { x: 5, y: 40, z: 250 };
    const rig = makeRig({ ...only({ squirrel: 3 }), startDay: 8, startHour: 11, player, weather: 'clear' });
    rig.ticks(300);
    const target = squirrels(rig).find((a) => !a.hidden && a.mode !== MODE_CLIMB) as Animal;
    expect(target).toBeDefined();
    const g = target.group;
    const from = { x: target.x, z: target.z };
    player.x = target.x + 5;
    player.z = target.z + 2;
    player.y = target.y;
    let climbed = false;
    for (let i = 0; i < 400 && !target.hidden; i++) {
      rig.ticks(1);
      if (target.mode === MODE_CLIMB) climbed = true;
      // The person keeps coming.
      player.x += Math.sign(target.x - player.x) * 0.05;
      player.z += Math.sign(target.z - player.z) * 0.05;
    }
    expect(climbed, 'seen going up the trunk').toBe(true);
    expect(target.hidden).toBe(true);
    // Its own tree, or one nearer to hand.
    const tree = { x: target.x, z: target.z };
    expect(hasTree(state(rig), tree.x, tree.z)).toBe(true);
    expect(Math.hypot(tree.x - from.x, tree.z - from.z)).toBeLessThanOrEqual(Math.hypot(g.hx - from.x, g.hz - from.z) + 1.5);
    // It stays up while the person stands under the tree.
    player.x = tree.x + 2;
    player.z = tree.z;
    rig.ticks(600);
    expect(target.hidden).toBe(true);
    // And is down again within a minute or two of being left alone.
    player.x = 5;
    player.z = 250;
    let down = false;
    for (let i = 0; i < 2400 && !down; i++) {
      rig.ticks(1);
      down = !target.hidden && target.mode !== MODE_CLIMB;
    }
    expect(down).toBe(true);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('one frightened far from its own tree goes up the one beside it, not across the open to its own', () => {
    const rig = makeRig({ ...only({ squirrel: 3 }), startDay: 8, startHour: 11, weather: 'clear' });
    const e = state(rig);
    rig.ticks(300);
    const target = squirrels(rig).find((a) => !a.hidden && a.mode !== MODE_CLIMB) as Animal;
    expect(target).toBeDefined();
    const g = target.group;
    // Another tree well away from its own, and a place on open ground three steps from the foot of it.
    const tree: Spot = { x: 0, y: 0, z: 0 };
    let start: [number, number, number] | null = null;
    for (let z = 8; z < rig.world.sz - 8 && !start; z += 3) {
      for (let x = 8; x < rig.world.sx - 8 && !start; x += 3) {
        if (Math.hypot(x - g.hx, z - g.hz) < 30 || !treeFoot(e, x, z, 1, tree)) continue;
        for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) {
          const cx = Math.floor(tree.x) + dx;
          const cz = Math.floor(tree.z) + dz;
          if (e.trails.map.levelAt(cx, cz) === tree.y && e.trails.map.roomy(cx, cz)) {
            start = [cx, tree.y, cz];
            break;
          }
        }
      }
    }
    expect(start).not.toBeNull();
    const [cx, cy, cz] = start as [number, number, number];
    placeWalker(e, target, cx + 0.5, cy, cz + 0.5, standHeight(e.world, cx, cy, cz, WALK_OPT));
    // A fox breaks cover on the far side of it from the tree.
    alarmGroup(e, g, cx + 0.5 + (cx + 0.5 - tree.x) * 3, cz + 0.5 + (cz + 0.5 - tree.z) * 3, WHY_PREDATOR);
    let climbed = false;
    for (let i = 0; i < 300 && !target.hidden; i++) {
      rig.ticks(1);
      if (target.mode === MODE_CLIMB) climbed = true;
    }
    expect(climbed, 'seen going up a trunk').toBe(true);
    expect(target.hidden).toBe(true);
    // Up a tree within a few steps of where it was frightened, not its own thirty and more off.
    expect(Math.hypot(target.x - (cx + 0.5), target.z - (cz + 0.5))).toBeLessThan(5);
    expect(Math.hypot(target.x - g.hx, target.z - g.hz)).toBeGreaterThan(25);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });

  it('one that dies up its tree, or on the trunk, falls to the foot of it', () => {
    const rig = makeRig({ ...only({ squirrel: 3 }), startDay: 8, startHour: 15, weather: 'clear' });
    const e = state(rig);
    const [first, second] = squirrels(rig) as [Animal, Animal];
    // One part-way up at dusk.
    for (let i = 0; i < 6000 && !(first.mode === MODE_CLIMB && first.y > first.gy + 1); i++) rig.ticks(1);
    expect(first.mode).toBe(MODE_CLIMB);
    kill(e, first, DIED_AGE);
    expect(first.y).toBe(first.gy);
    expect(first.anim).toBe('dead');
    // And one out of sight in the crown.
    untilHour(rig, 23);
    expect(second.hidden).toBe(true);
    expect(second.y).toBeGreaterThan(second.gy + 1.5);
    kill(e, second, DIED_AGE);
    expect(second.hidden).toBe(false);
    expect(second.y).toBe(second.gy);
    expect(rig.eco.views).toContain(second as unknown as EntityView);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
    expect(rig.row('squirrel').oldAge).toBe(2);
  });

  it('a drey whose tree is felled moves to another, and its squirrels sleep up that one', () => {
    const rig = makeRig({ ...only({ squirrel: 3 }), startDay: 8, startHour: 9, weather: 'clear' });
    const e = state(rig);
    const [g] = dreys(rig) as [Group];
    const hx = g.hx;
    const hz = g.hz;
    // Fell every trunk that stands against the drey's cell.
    const w = rig.world;
    const cx = Math.floor(hx);
    const cz = Math.floor(hz);
    let felled = 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      for (let y = 1; y < w.sy; y++) {
        if (!IS_LOG[w.get(cx + dx, y, cz + dz)]) continue;
        w.set(cx + dx, y, cz + dz, B.air);
        felled++;
      }
    }
    expect(felled).toBeGreaterThan(2);
    expect(hasTree(e, hx, hz)).toBe(false);
    untilHour(rig, 23.5);
    untilHour(rig, 23);
    expect(Math.hypot(g.hx - hx, g.hz - hz), 'the drey has moved').toBeGreaterThan(1);
    expect(hasTree(e, g.hx, g.hz)).toBe(true);
    for (const a of g.members) {
      expect(a.hidden, `#${a.id} up the new tree`).toBe(true);
      expect(Math.hypot(a.x - g.hx, a.z - g.hz)).toBeLessThan(1.5);
    }
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });
});

describe('how squirrels live', () => {
  it('they keep under the trees near their drey and feed themselves on what the trees drop', () => {
    const rig = makeRig({ ...only({ squirrel: 6 }), startDay: 8, startHour: 5, weather: 'clear' });
    const bare = makeRig({ ...only({}), startDay: 8, startHour: 5, weather: 'clear' });
    const e = state(rig);
    let seen = 0;
    let shaded = 0;
    let near = 0;
    let store = e.mast;
    let taken = 0;
    rig.days(3, (tick) => {
      // Nothing else in this world draws on the mast: every fall in the store is a squirrel's mouthful.
      if (e.mast < store) taken += store - e.mast;
      store = e.mast;
      if (tick % 50 !== 0) return;
      for (const a of squirrels(rig)) {
        if (a.hidden || a.mode === MODE_CLIMB) continue;
        seen++;
        if (rig.world.height(a.cx, a.cz) > a.cy + 1) shaded++;
        if (Math.hypot(a.x - a.group.hx, a.z - a.group.hz) < 30) near++;
      }
    });
    bare.days(3);
    expect(seen).toBeGreaterThan(2000);
    expect(shaded / seen).toBeGreaterThan(0.7);
    expect(near / seen).toBeGreaterThan(0.9);
    const row = rig.row('squirrel');
    expect(row.starved).toBe(0);
    for (const a of squirrels(rig)) expect(a.hunger, `#${a.id}`).toBeLessThan(0.5);
    // What they ate came out of the woods' store of mast, a twelfth of a boar's mouthful at a time, and the store
    // stands lower than in the same woods without them.
    const eaten = rig.eco.stats().eaten.squirrel as number;
    expect(eaten).toBeGreaterThan(100);
    expect(taken / 0.08).toBeGreaterThan(eaten * 0.5);
    expect(taken / 0.08).toBeLessThanOrEqual(eaten + 1e-6);
    expect(e.mast).toBeLessThan(state(bare).mast);
    // And in summer the drey has kits, born in the crown and never seen until they come down.
    expect(row.births).toBeGreaterThan(0);
  });

  it('a fox takes a squirrel it comes on, on the ground, and never one that is up its tree', () => {
    const rig = makeRig({ ...only({ squirrel: 12, fox: 4 }), startDay: 8, startHour: 5, weather: 'clear' });
    const bodies = new Map<number, Animal>();
    const problems: string[] = [];
    const lastUp = new Map<number, boolean>();
    rig.days(6, () => {
      for (const v of rig.eco.views) {
        if (v.kind !== 'squirrel') continue;
        const a = v as unknown as Animal;
        if (a.alive) {
          lastUp.set(a.id, a.hidden || a.mode === MODE_CLIMB);
          continue;
        }
        if (bodies.has(a.id)) continue;
        bodies.set(a.id, a);
        // The tick before it died it was on the ground and in sight, and its body lies on the ground.
        if (lastUp.get(a.id)) problems.push(`#${a.id} was taken off its tree`);
        if (Math.abs(a.y - a.gy) > 1e-6) problems.push(`#${a.id} lies in the air`);
      }
    });
    const row = rig.row('squirrel');
    expect(problems).toEqual([]);
    expect(row.killed).toBeGreaterThan(0);
    expect(rig.eco.stats().kills.fox).toBe(row.killed);
    expect(bodies.size).toBeGreaterThanOrEqual(row.killed);
    // Foxes do not clear the woods of them.
    expect(row.count).toBeGreaterThanOrEqual(6);
  });

  it('a fox at the foot of the trunk gives up the squirrel coming down it, and does not take it off the bark', () => {
    const rig = makeRig({ ...only({ squirrel: 3, fox: 1 }), startDay: 8, startHour: 10, weather: 'clear' });
    const e = state(rig);
    rig.ticks(300);
    const fox = rig.living('fox')[0] as unknown as Animal;
    expect(fox).toBeDefined();
    const problems: string[] = [];
    let trials = 0;
    for (let round = 0; round < 3; round++) {
      for (const sq of squirrels(rig)) {
        if (!sq.alive) continue;
        // Up its tree out of sight, then down it again with the fox waiting at the foot, hungry and with its eye on it.
        if (sq.hidden || sq.mode === MODE_CLIMB) continue;
        sq.state = ST_HIDE;
        sq.until = e.now + 1000;
        if (!goUp(e, sq)) continue;
        for (let i = 0; i < 100 && !sq.hidden; i++) rig.ticks(1);
        expect(sq.hidden).toBe(true);
        sq.state = ST_IDLE;
        expect(comeDown(e, sq)).toBe(true);
        placeWalker(e, fox, sq.cx + 0.5, sq.cy, sq.cz + 0.5, standHeight(e.world, sq.cx, sq.cy, sq.cz, WALK_OPT));
        fox.hunger = 0.9;
        fox.nextHunt = 0;
        fox.prey = sq;
        fox.state = ST_STALK;
        fox.nextThink = e.tick;
        trials++;
        let droppedOnBark = false;
        for (let i = 0; i < 100 && sq.mode === MODE_CLIMB; i++) {
          const up = sq.y - sq.gy;
          rig.ticks(1);
          if (!sq.alive) problems.push(`#${sq.id} taken off the bark ${up.toFixed(1)} m up`);
          if (sq.mode === MODE_CLIMB && fox.prey !== sq) droppedOnBark = true;
        }
        if (!droppedOnBark && sq.alive) problems.push(`#${sq.id} still in the fox's eye at the foot of the trunk`);
        // Fed, so that it leaves this one alone on the ground and is ready for the next.
        fox.prey = null;
        fox.hunger = 0;
      }
    }
    expect(problems).toEqual([]);
    expect(trials).toBeGreaterThanOrEqual(6);
    expect(misplaced(rig.world, rig.eco.views)).toEqual([]);
  });
});
