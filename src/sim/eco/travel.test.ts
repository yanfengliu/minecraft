import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/rng';
import { B } from '../../world/blocks';
import { isStandable } from '../../world/walk';
import { type World, createFlatWorld } from '../../world/world';
import { type Area, createBasicActions } from '../api';
import { Clock, SIM_DT } from '../clock';
import { Weather } from '../weather';
import { WALK_OPT, placeWalker } from './motion';
import { advance } from './movers';
import { addAnimal, addGroup } from './population';
import { SPECIES, type Species, WOLF } from './species';
import { Eco } from './state';
import { pursue, routeAnswered, travelTo, underWay } from './travel';
import type { Animal } from './types';

/** Feet level on the flat test world: its grass is at y 31. */
const G = 32;

function wall(world: World, x0: number, z0: number, x1: number, z1: number, state = B.stone): void {
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let y = G; y < G + 3; y++) world.set(x, y, z, state);
}

interface Bench {
  e: Eco;
  a: Animal;
  /** Run ticks until `until` says stop or `most` have gone by; `think` is the animal's brain. Returns the ticks run. */
  run(most: number, think: (a: Animal) => void, until: () => boolean): number;
  /** Everywhere the animal stood, as "x,z" columns. */
  trod: Set<string>;
  /** Anything wrong with where it stood, at any tick. */
  problems: string[];
}

/** One wolf on a world of its own, with nothing deciding for it but the test. */
function bench(world: World, x: number, z: number, avoid: readonly Area[] = []): Bench {
  const rng = new Rng(11);
  const clock = new Clock(12);
  const weather = new Weather(rng.fork('weather'), clock);
  const e = new Eco({ world, clock, weather, rng, actions: createBasicActions(world), player: null }, avoid, rng.fork('eco'));
  const g = addGroup(e, SPECIES[WOLF] as Species);
  const a = addAnimal(e, g.sp, g, 6, false);
  placeWalker(e, a, x + 0.5, G, z + 0.5, G);
  e.hash.insert(a);
  const trod = new Set<string>();
  const problems: string[] = [];
  const run = (most: number, think: (a: Animal) => void, until: () => boolean): number => {
    let n = 0;
    while (n < most && !until()) {
      clock.advance(SIM_DT);
      e.tick++;
      e.now = clock.time;
      e.trails.update((ask, path, dry) => routeAnswered(e, ask, path, dry));
      advance(e, (_, who) => {
        think(who);
        who.nextThink = e.tick + 10;
      });
      n++;
      trod.add(`${a.cx},${a.cz}`);
      if (a.cx !== Math.floor(a.x) || a.cz !== Math.floor(a.z)) problems.push(`cell ${a.cx},${a.cz} is not where it stands, ${a.x.toFixed(2)},${a.z.toFixed(2)}`);
      if (!isStandable(world, a.cx, a.cy, a.cz, WALK_OPT)) problems.push(`stood where nothing can stand, ${a.cx},${a.cy},${a.cz}`);
      for (const area of avoid) if (Math.hypot(a.x - area.x, a.z - area.z) < area.radius - 0.75) problems.push(`inside avoided ground at ${a.x.toFixed(1)},${a.z.toFixed(1)}`);
    }
    return n;
  };
  return { e, a, run, trod, problems };
}

const near = (a: Animal, x: number, z: number, r: number): boolean => Math.hypot(a.x - x, a.z - z) <= r;

describe('journeys', () => {
  it('over open ground a walker goes straight there and asks nobody the way', () => {
    const b = bench(createFlatWorld(96, 96), 20, 20);
    const { e, a } = b;
    expect(travelTo(e, a, 75.5, 60.5, a.sp.walk * 1.6, 1)).toBe(true);
    expect(a.ask).toBeNull();
    const ticks = b.run(2000, () => undefined, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(near(a, 75.5, 60.5, 1.01)).toBe(true);
    expect(e.trails.stats.asked).toBe(0);
    // As the crow flies, at the pace it was given.
    expect(ticks * SIM_DT * a.sp.walk * 1.6).toBeLessThan(Math.hypot(55, 40) + 2);
    expect(b.problems).toEqual([]);
  });

  it('round a wall it cannot see past, it waits for a route and follows it through the gap', () => {
    const world = createFlatWorld(96, 96);
    wall(world, 48, 0, 48, 95);
    for (let y = G; y < G + 3; y++) world.set(48, y, 70, B.air);
    const b = bench(world, 20, 20);
    const { e, a } = b;
    let sent = 0;
    // A brain that sends it there again every thought, as the real ones do.
    const think = (who: Animal): void => {
      if (who.arrived) return;
      travelTo(e, who, 75.5, 20.5, who.sp.walk * 1.6, 1);
      sent++;
    };
    think(a);
    // It stands until the route comes, and then it is under way.
    expect(a.ask).not.toBeNull();
    expect(underWay(a)).toBe(true);
    expect(a.anim).toBe('idle');
    b.run(4000, think, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(near(a, 75.5, 20.5, 1.01)).toBe(true);
    expect(b.trod.has('48,70')).toBe(true);
    expect(b.problems).toEqual([]);
    // Sent there dozens of times, it asked once.
    expect(sent).toBeGreaterThan(20);
    expect(e.trails.stats.asked).toBe(1);
    expect(e.trails.stats.found).toBe(1);
    // The search was cheap: about the length of the route in cells, not the area of the map.
    expect(e.trails.stats.cells).toBeLessThan(1200);
    expect(e.trails.stats.regions).toBeLessThan(200);
  });

  it('a route keeps off the ground wild animals avoid', () => {
    const world = createFlatWorld(96, 96);
    const avoid = [{ x: 48, z: 48, radius: 16 }];
    const b = bench(world, 20, 48, avoid);
    const { e, a } = b;
    const think = (who: Animal): void => {
      if (!who.arrived) travelTo(e, who, 78.5, 48.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    b.run(4000, think, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(b.problems).toEqual([]);
    expect(e.trails.stats.found).toBeGreaterThan(0);
  });

  it('left on ground it should keep off, behind a fence, it finds the way off it and goes on to where it was bound', () => {
    const world = createFlatWorld(96, 96);
    const avoid = [{ x: 48, z: 48, radius: 20 }];
    // A pen open only toward the middle of the ground: the one way out of it starts by going deeper in.
    wall(world, 58, 42, 58, 54);
    wall(world, 50, 42, 58, 42);
    wall(world, 50, 54, 58, 54);
    const b = bench(world, 54, 48, avoid);
    const { e, a } = b;
    let out = false;
    const back: string[] = [];
    const think = (who: Animal): void => {
      if (!who.arrived) travelTo(e, who, 88.5, 48.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    b.run(6000, think, () => {
      const inside = Math.hypot(a.x - 48, a.z - 48) < 20 - 0.75;
      if (!inside) out = true;
      else if (out) back.push(`${a.x.toFixed(1)},${a.z.toFixed(1)}`);
      return a.arrived;
    });
    expect(a.arrived).toBe(true);
    expect(near(a, 88.5, 48.5, 1.01)).toBe(true);
    // Once off that ground it did not set foot on it again, and it never walked through the fence.
    expect(back).toEqual([]);
    expect(b.problems.filter((p) => !p.startsWith('inside avoided ground'))).toEqual([]);
    expect(e.trails.stats.found).toBe(1);
    expect(e.trails.stats.cells).toBeLessThan(2500);
  });

  it('with the straight way off that ground walled up, it tries another way round', () => {
    const world = createFlatWorld(96, 96);
    const avoid = [{ x: 48, z: 48, radius: 20 }];
    // The same pen, and beyond it a wall right across the map with no gap: where straight outward comes out cannot be reached.
    wall(world, 58, 42, 58, 54);
    wall(world, 50, 42, 58, 42);
    wall(world, 50, 54, 58, 54);
    wall(world, 64, 0, 64, 95);
    const b = bench(world, 54, 48, avoid);
    const { e, a } = b;
    const think = (who: Animal): void => {
      if (!who.arrived) travelTo(e, who, 20.5, 48.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    b.run(12000, think, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(near(a, 20.5, 48.5, 1.01)).toBe(true);
    expect(e.trails.stats.failed).toBeGreaterThan(0);
    expect(b.problems.filter((p) => !p.startsWith('inside avoided ground'))).toEqual([]);
  });

  it('a place nothing leads to is given up after one cheap look, and not asked about again for a while', () => {
    const world = createFlatWorld(96, 96);
    // A walled yard, too wide for anywhere outside it to count as "beside" its middle.
    wall(world, 60, 30, 76, 30);
    wall(world, 60, 46, 76, 46);
    wall(world, 60, 30, 60, 46);
    wall(world, 76, 30, 76, 46);
    const b = bench(world, 20, 38);
    const { e, a } = b;
    const think = (who: Animal): void => {
      travelTo(e, who, 68.5, 38.5, who.sp.walk, 1);
    };
    think(a);
    expect(a.ask).not.toBeNull();
    // A minute of being sent there every second.
    b.run(600, think, () => false);
    expect(a.failed).toBe(true);
    expect(underWay(a)).toBe(false);
    expect(near(a, 20.5, 38.5, 0.01)).toBe(true);
    expect(e.trails.stats.asked).toBe(1);
    expect(e.trails.stats.failed).toBe(1);
    // The look that said no flooded the yard from inside, and no more.
    expect(e.trails.stats.regions).toBe(0);
    expect(e.trails.stats.cells).toBe(0);
  });

  it('a goal that cannot be stood on is moved to the nearest open ground beside it', () => {
    const world = createFlatWorld(96, 96);
    wall(world, 48, 0, 48, 95);
    for (let y = G; y < G + 3; y++) world.set(48, y, 70, B.air);
    // A boulder where the goal is.
    wall(world, 74, 19, 76, 21);
    const b = bench(world, 20, 20);
    const { e, a } = b;
    const think = (who: Animal): void => {
      if (!who.arrived && !who.failed) travelTo(e, who, 75.5, 20.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    b.run(4000, think, () => a.arrived || a.failed);
    expect(a.arrived).toBe(true);
    expect(near(a, 75.5, 20.5, 3.6)).toBe(true);
    expect(b.problems).toEqual([]);
  });

  it('shut in a pocket with its goal outside, it pushes through to open ground and goes on', () => {
    const world = createFlatWorld(96, 96);
    // A hollow five columns square under a ring of foliage, as a pine's skirts make.
    wall(world, 40, 40, 46, 40, B.pine_leaves);
    wall(world, 40, 46, 46, 46, B.pine_leaves);
    wall(world, 40, 40, 40, 46, B.pine_leaves);
    wall(world, 46, 40, 46, 46, B.pine_leaves);
    const b = bench(world, 43, 43);
    const { e, a } = b;
    expect(e.trails.map.roomy(43, 43)).toBe(false);
    const think = (who: Animal): void => {
      if (!who.arrived) travelTo(e, who, 80.5, 43.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    b.run(4000, think, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(near(a, 80.5, 43.5, 1.01)).toBe(true);
    expect(b.problems).toEqual([]);
  });

  it('when the ground changes under a route it gives the route up and finds another', () => {
    const world = createFlatWorld(96, 96);
    wall(world, 48, 0, 48, 95);
    for (let y = G; y < G + 3; y++) world.set(48, y, 70, B.air);
    const b = bench(world, 20, 20);
    const { e, a } = b;
    const think = (who: Animal): void => {
      if (!who.arrived) travelTo(e, who, 75.5, 20.5, who.sp.walk * 1.6, 1);
    };
    think(a);
    // Let it get well on its way, then wall up the gap it is making for and open another behind it.
    b.run(4000, think, () => a.z > 45);
    expect(a.route).not.toBeNull();
    for (let y = G; y < G + 3; y++) world.set(48, y, 70, B.stone);
    for (let y = G; y < G + 3; y++) world.set(48, y, 10, B.air);
    b.run(6000, think, () => a.arrived);
    expect(a.arrived).toBe(true);
    expect(b.trod.has('48,10')).toBe(true);
    expect(b.trod.has('48,70')).toBe(false);
    expect(e.trails.stats.asked).toBeGreaterThanOrEqual(2);
    expect(b.problems).toEqual([]);
  });

  it('one following another that has gone round a corner asks for a route instead of pacing at the wall', () => {
    const world = createFlatWorld(96, 96);
    // A wall between them, with its end a dozen blocks off: near enough to go by sight, but not in a straight line.
    wall(world, 48, 30, 48, 60);
    const b = bench(world, 44, 45);
    const { e, a } = b;
    let thoughts = 0;
    const think = (who: Animal): void => {
      thoughts++;
      if (!near(who, 52.5, 45.5, 1.2)) pursue(e, who, 52.5, 45.5, who.sp.walk * 1.5, 1);
    };
    b.run(3000, think, () => near(a, 52.5, 45.5, 1.2));
    expect(near(a, 52.5, 45.5, 1.2)).toBe(true);
    expect(b.problems).toEqual([]);
    // It did not take all day about it.
    expect(thoughts).toBeLessThan(150);
  });

  it('one following another up a blind alley that points at it gives the straight way up and is led round', () => {
    const world = createFlatWorld(96, 96);
    // A passage one block wide and twelve long, open only at the end away from the one it follows, as a spur of
    // high ground with a drop on three sides is.
    wall(world, 44, 40, 44, 52);
    wall(world, 46, 40, 46, 52);
    wall(world, 45, 52, 45, 52);
    const b = bench(world, 45, 46);
    const { e, a } = b;
    // Sent after it again every second, as a cub is after its mother: each time the walker is given much the same goal.
    let thoughts = 0;
    const think = (who: Animal): void => {
      thoughts++;
      if (!near(who, 45.5, 80.5, 1.6)) pursue(e, who, 45.5 + (thoughts % 3) * 0.2, 80.5, who.sp.walk * 1.5, 1.4);
    };
    b.run(3000, think, () => near(a, 45.5, 80.5, 1.6));
    expect(near(a, 45.5, 80.5, 1.6)).toBe(true);
    expect(e.trails.stats.asked).toBeGreaterThanOrEqual(1);
    expect(b.problems).toEqual([]);
  });
});
