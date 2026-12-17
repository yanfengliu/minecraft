import { describe, expect, it } from 'vitest';
import { B } from '../../world/blocks';
import { isStandable } from '../../world/walk';
import { type World, createFlatWorld } from '../../world/world';
import { ANIMAL_WALK, AStar, COARSE_FAILED, COARSE_FOUND, COARSE_RUNNING, Regions, SEARCH_FOUND, SEARCH_RUNNING, type Waypoints } from './index';

/** Feet level on the flat test world: its grass is at y 31. */
const G = 32;

function wall(world: World, x0: number, z0: number, x1: number, z1: number, height = 3): void {
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (let y = G; y < G + height; y++) world.set(x, y, z, B.stone);
}

/** Run a search over regions to its end. Returns its waypoints, or null when it found no way. */
function way(map: Regions, sx: number, sz: number, gx: number, gz: number): Waypoints | null {
  map.begin(sx, sz, gx, gz, 100000);
  while (map.state === COARSE_RUNNING) map.run(50);
  return map.state === COARSE_FOUND ? map.waypoints() : null;
}

/** Join every waypoint to the next with the cell search, as a route is made. Returns the cells spent, or -1 if a pair would not join. */
function join(world: World, w: Waypoints): number {
  const search = new AStar(world, ANIMAL_WALK);
  search.headroom = false;
  let spent = 0;
  for (let i = 0; i + 1 < w.length; i++) {
    search.begin(w.xs[i]!, w.ys[i]!, w.zs[i]!, w.xs[i + 1]!, w.ys[i + 1]!, w.zs[i + 1]!, 1500, false);
    while (search.state === SEARCH_RUNNING) search.run(500);
    if (search.state !== SEARCH_FOUND) return -1;
    spent += search.expansions;
  }
  return spent;
}

describe('the map of the walkable surface', () => {
  it('knows the surface of open ground, and that a straight line across it can be walked', () => {
    const world = createFlatWorld(96, 96);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.levelAt(40, 40)).toBe(G);
    expect(map.regionAt(40, 40)).toBeGreaterThanOrEqual(0);
    // One region to a block on flat ground, and a different one in the next block.
    expect(map.regionAt(41, 43)).toBe(map.regionAt(40, 40));
    expect(map.regionAt(48, 40)).not.toBe(map.regionAt(40, 40));
    expect(map.roomy(40, 40)).toBe(true);
    expect(map.straight(10.5, G, 10.5, 80.2, 71.9)).toBe(true);
    expect(map.straight(80.2, G, 71.9, 10.5, 10.5)).toBe(true);
    // Not from a level the walker is not standing at, and not from outside the world or its outermost columns.
    expect(map.straight(10.5, G + 1, 10.5, 80.2, 71.9)).toBe(false);
    expect(map.levelAt(0, 40)).toBe(0);
    expect(map.levelAt(-3, 40)).toBe(0);
    expect(map.regionAt(200, 40)).toBe(-1);
  });

  it('a wall shuts the straight line, and the way round it goes through the gap', () => {
    const world = createFlatWorld(96, 96);
    wall(world, 48, 0, 48, 95);
    for (let y = G; y < G + 3; y++) world.set(48, y, 70, B.air);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.straight(20.5, G, 20.5, 75.5, 20.5)).toBe(false);
    expect(map.straight(20.5, G, 70.5, 75.5, 70.5)).toBe(true);
    const w = way(map, 20, 20, 75, 20);
    expect(w).not.toBeNull();
    const points = w as Waypoints;
    expect([points.xs[0], points.zs[0]]).toEqual([20, 20]);
    expect([points.xs[points.length - 1], points.zs[points.length - 1]]).toEqual([75, 20]);
    for (let i = 0; i < points.length; i++) expect(isStandable(world, points.xs[i]!, points.ys[i]!, points.zs[i]!, ANIMAL_WALK)).toBe(true);
    // It crosses the line of the wall at the gap and nowhere else.
    let crossings = 0;
    for (let i = 1; i < points.length; i++) {
      if (points.xs[i - 1]! < 48 === points.xs[i]! < 48) continue;
      crossings++;
      expect(Math.abs(points.zs[i]! - 70)).toBeLessThanOrEqual(8);
    }
    expect(crossings).toBe(1);
    // Each waypoint is a short walk from the last: the cell search joins them all for about the length of the route.
    const spent = join(world, points);
    expect(spent).toBeGreaterThan(0);
    expect(spent).toBeLessThan(900);
    // The search over regions itself looked at a small part of the map.
    expect(map.expansions).toBeLessThan(150);
  });

  it('a step of two blocks is a wall, a step of one is not', () => {
    const world = createFlatWorld(64, 64);
    // A terrace two blocks high across the map, with one stair of a single block up to it.
    for (let z = 2; z < 62; z++) for (let x = 32; x < 62; x++) for (let y = G; y < G + 2; y++) world.set(x, y, z, B.dirt);
    world.set(31, G, 20, B.dirt);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.levelAt(40, 40)).toBe(G + 2);
    expect(map.straight(20.5, G, 40.5, 40.5, 40.5)).toBe(false);
    expect(map.straight(20.5, G, 20.5, 40.5, 20.5)).toBe(true);
    const w = way(map, 20, 40, 40, 40);
    expect(w).not.toBeNull();
    expect(join(world, w as Waypoints)).toBeGreaterThan(0);
  });

  it('tells a pocket from open country, and learns of a change in the ground', () => {
    const world = createFlatWorld(96, 96);
    // A pen five columns square, walled all round.
    wall(world, 40, 40, 46, 40);
    wall(world, 40, 46, 46, 46);
    wall(world, 40, 40, 40, 46);
    wall(world, 46, 40, 46, 46);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.levelAt(43, 43)).toBe(G);
    expect(map.roomy(43, 43)).toBe(false);
    expect(map.roomy(20, 20)).toBe(true);
    expect(map.straight(43.5, G, 43.5, 20.5, 43.5)).toBe(false);
    // From inside, everywhere that can be reached is soon tried: the search runs dry rather than out of budget.
    map.begin(43, 43, 20, 20, 100000);
    while (map.state === COARSE_RUNNING) map.run(50);
    expect(map.state).toBe(COARSE_FAILED);
    expect(map.dry).toBe(true);
    expect(map.expansions).toBeLessThan(8);
    // Knock a hole in the wall. Until the map is told, it still believes what it saw.
    for (let y = G; y < G + 3; y++) world.set(40, y, 43, B.air);
    expect(map.roomy(43, 43)).toBe(false);
    map.invalidate(40, 43);
    expect(map.roomy(43, 43)).toBe(true);
    expect(way(map, 43, 43, 20, 20)).not.toBeNull();
    expect(map.straight(43.5, G, 43.5, 20.5, 43.5)).toBe(true);
  });

  it('a goal in a walled yard is turned down without searching the country round it', () => {
    const world = createFlatWorld(160, 160);
    // Wide enough inside to be open country by its size, and walled all round.
    wall(world, 60, 30, 84, 30);
    wall(world, 60, 54, 84, 54);
    wall(world, 60, 30, 60, 54);
    wall(world, 84, 30, 84, 54);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.roomy(72, 42)).toBe(true);
    map.begin(20, 42, 72, 42, 100000);
    expect(map.state).toBe(COARSE_FAILED);
    expect(map.expansions).toBe(0);
    // The other way about, the search from inside runs dry over the yard alone.
    map.begin(72, 42, 20, 42, 100000);
    while (map.state === COARSE_RUNNING) map.run(50);
    expect(map.state).toBe(COARSE_FAILED);
    expect(map.dry).toBe(true);
    expect(map.expansions).toBeLessThan(20);
    // Within the yard there is a way.
    expect(way(map, 64, 34, 80, 50)).not.toBeNull();
  });

  it('ground that is barred is no part of the surface', () => {
    const world = createFlatWorld(96, 96);
    // A round keep-out in the middle of the map.
    const barred = (x: number, z: number): boolean => (x - 48) * (x - 48) + (z - 48) * (z - 48) < 15 * 15;
    const map = new Regions(world, ANIMAL_WALK, barred);
    expect(map.levelAt(48, 48)).toBe(0);
    expect(map.regionAt(48, 48)).toBe(-1);
    expect(map.straight(20.5, G, 48.5, 80.5, 48.5)).toBe(false);
    const w = way(map, 20, 48, 80, 48) as Waypoints;
    expect(w).not.toBeNull();
    for (let i = 0; i < w.length; i++) expect(barred(w.xs[i]!, w.zs[i]!)).toBe(false);
    expect(join(world, w)).toBeGreaterThan(0);
  });

  it('finds the ground under trees, and no way onto their tops', () => {
    const world = createFlatWorld(64, 64);
    // A canopy over a patch of the map, two blocks clear of the ground, on a trunk.
    for (let z = 20; z < 30; z++) for (let x = 20; x < 30; x++) world.set(x, G + 3, z, B.oak_leaves);
    for (let y = G; y < G + 3; y++) world.set(25, y, 25, B.oak_log);
    const map = new Regions(world, ANIMAL_WALK);
    expect(map.levelAt(22, 22)).toBe(G);
    expect(map.levelAt(25, 25)).toBe(0);
    expect(map.straight(10.5, G, 22.5, 40.5, 22.5)).toBe(true);
    expect(map.straight(10.5, G, 25.5, 40.5, 25.5)).toBe(false);
  });
});
