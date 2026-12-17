// Food an animal cannot get to: a mushroom under boughs too low to stand
// beneath, grass behind stones. It is the nearest thing to eat, and whatever
// sets out for it must give it up and eat elsewhere, not try for it again and
// again until it starves beside it.

import { describe, expect, it } from 'vitest';
import { B } from '../../world/blocks';
import { standCellNear } from '../../world/walk';
import { WALK_OPT } from './motion';
import { FOOD } from './terrain';
import { NO_ANIMALS, type Rig, makeRig } from './testkit';
import { type Animal, ST_SEEK } from './types';

const key = (x: number, z: number): number => z * 4096 + x;

/** Take everything this animal eats off the ground round a point, so that what is put there is the nearest. */
function clearFood(rig: Rig, a: Animal, cx: number, cz: number, r: number): void {
  const w = rig.world;
  for (let z = cz - r; z <= cz + r; z++) {
    for (let x = cx - r; x <= cx + r; x++) {
      for (let y = a.cy - 6; y <= a.cy + 8; y++) {
        if ((FOOD[w.get(x, y, z)] as number) & a.sp.diet) w.set(x, y, z, B.air);
      }
    }
  }
}

/**
 * Wall a cell in with stone on all eight sides, well over head height, and put
 * food in it: in plain sight from two blocks off, and no way to it. Returns
 * the height of the food, or -1 where the ground will not do or an animal is
 * standing where the wall would go.
 */
function trap(rig: Rig, x: number, z: number, nearY: number, food: number): number {
  const w = rig.world;
  const y = standCellNear(w, x, z, nearY, 1, WALK_OPT);
  if (y < 0) return -1;
  for (const v of rig.eco.views) if (Math.abs(v.x - (x + 0.5)) < 1.6 && Math.abs(v.z - (z + 0.5)) < 1.6) return -1;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      for (let h = -1; h <= 4; h++) w.set(x + dx, y + h, z + dz, B.stone);
    }
  }
  w.set(x, y, z, food);
  return y;
}

interface Seen {
  /** The most times any one animal had to give the same walled-in place up. */
  gaveUp: number;
  /** The animals that set out for one, and those of them that ate something afterwards. */
  tried: Animal[];
  ate: Set<number>;
  /** Places set, and how many still have their food at the end. */
  traps: number;
  left: number;
}

/**
 * Stock one kind, hungry enough to eat wherever it stands, set food it cannot
 * get to two blocks from each animal with nothing else to eat near, and
 * watch: which animals set out for it and how often, and which of them ate
 * something afterwards.
 */
function watch(kind: 'squirrel' | 'rabbit' | 'deer' | 'boar', food: number, hours: number): Seen {
  const rig = makeRig({ eco: { populations: { ...NO_ANIMALS, [kind]: 6 }, immigration: false }, startDay: 9, startHour: 9, weather: 'clear' });
  const all = rig.living(kind).map((v) => v as unknown as Animal);
  const traps: [number, number, number][] = [];
  const index = new Map<number, number>();
  for (const a of all) {
    a.hunger = 0.87;
    clearFood(rig, a, a.cx, a.cz, 10);
  }
  for (const a of all) {
    // One in sight of each animal is enough, and more round one place would wall it in.
    if (traps.some(([x, , z]) => Math.abs(x - a.cx) <= 6 && Math.abs(z - a.cz) <= 6)) continue;
    for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
      const y = trap(rig, a.cx + dx, a.cz + dz, a.cy, food);
      if (y < 0) continue;
      index.set(key(a.cx + dx, a.cz + dz), traps.length);
      traps.push([a.cx + dx, y, a.cz + dz]);
      break;
    }
  }
  const gaveUp = new Map<string, number>();
  const failing = new Set<number>();
  const tried = new Map<number, Animal>();
  const ate = new Set<number>();
  const hunger = new Map<number, number>();
  rig.ticks(hours * 600, () => {
    for (const a of all) {
      if (!a.alive) continue;
      const to = a.state === ST_SEEK && a.hasFood ? (index.get(key(a.foodX, a.foodZ)) ?? -1) : -1;
      if (to >= 0) tried.set(a.id, a);
      // The walk to it ending in failure is one giving up; the next one starts with the flag down again.
      const failed = to >= 0 && a.failed;
      if (failed && !failing.has(a.id)) gaveUp.set(`${a.id} ${to}`, (gaveUp.get(`${a.id} ${to}`) ?? 0) + 1);
      if (failed) failing.add(a.id);
      else failing.delete(a.id);
      const was = hunger.get(a.id);
      if (was !== undefined && a.hunger < was - 1e-9 && tried.has(a.id)) ate.add(a.id);
      hunger.set(a.id, a.hunger);
    }
  });
  let left = 0;
  for (const [x, y, z] of traps) if ((FOOD[rig.world.get(x, y, z)] as number) & (all[0] as Animal).sp.diet) left++;
  return { gaveUp: Math.max(0, ...gaveUp.values()), tried: [...tried.values()], ate, traps: traps.length, left };
}

describe('food out of reach', () => {
  for (const [kind, food] of [['squirrel', B.mushroom_brown], ['rabbit', B.tall_grass], ['deer', B.tall_grass], ['boar', B.mushroom_brown]] as const) {
    it(`a ${kind} gives up what it cannot get to and eats something else`, () => {
      const seen = watch(kind, food, 3);
      expect(seen.traps, 'places set').toBeGreaterThan(0);
      // It was tried for: the test means something.
      expect(seen.tried.length, 'animals that set out for it').toBeGreaterThan(0);
      // Nothing got it.
      expect(seen.left).toBe(seen.traps);
      // Each that tried gave it up once, and did not set out for it again.
      expect(seen.gaveUp, 'times one animal gave one place up').toBe(1);
      // And every animal that tried went on to eat.
      for (const a of seen.tried) {
        expect(a.alive, `#${a.id} lived`).toBe(true);
        expect(seen.ate.has(a.id), `#${a.id} ate after giving it up, hunger ${a.hunger.toFixed(2)}`).toBe(true);
      }
    });
  }

  it('it looks at the place again after ten hours, and no sooner', () => {
    // Long enough for the ten hours to run out twice: something may have changed there, and one more look costs little.
    // (A mushroom may wither in that time, of itself: that every one is still there is not asked here.)
    const seen = watch('squirrel', B.mushroom_brown, 28);
    expect(seen.gaveUp).toBeGreaterThanOrEqual(2);
    expect(seen.gaveUp).toBeLessThanOrEqual(3);
    for (const a of seen.tried) expect(a.alive, `#${a.id} lived`).toBe(true);
  });
});
