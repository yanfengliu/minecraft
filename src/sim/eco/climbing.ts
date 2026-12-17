// Squirrels and their trees. A drey is the foot of a trunk: its squirrels feed
// out from it, go up it out of danger and sleep at the top of it. Here is how
// such a place is found, and how an animal gets on the bark and off it again.
// On the trunk it is out of reach; at the top it is out of sight, as a rabbit
// is down its burrow.

import { IS_LEAVES, IS_LOG, SOLID } from '../../world/blocks';
import { standCellNear, standHeight } from '../../world/walk';
import type { Spot } from './habitat';
import { WALK_OPT, halt } from './motion';
import type { Eco } from './state';
import { floorCellY } from './terrain';
import { type Animal, MODE_CLIMB, MODE_STILL } from './types';

/** The four columns beside a cell, as (dx, dz) pairs. */
const SIDES = [1, 0, -1, 0, 0, 1, 0, -1];
/** Blocks a second on a trunk, and the most it will go up. */
const CLIMB_SPEED = 3;
const CLIMB_MOST = 14;
/** How far out from the face of the trunk its feet are. */
const CLING = 0.06;
/** How far into the cell at the top of the climb it goes before it is out of sight. */
const INTO_CROWN = 0.55;

/** Which of the four columns beside a cell holds a log at that height: an index into `SIDES`, or -1. */
function trunkBeside(e: Eco, cx: number, cy: number, cz: number): number {
  const w = e.world;
  for (let i = 0; i < 8; i += 2) {
    if (IS_LOG[w.get(cx + (SIDES[i] as number), cy, cz + (SIDES[i + 1] as number))]) return i;
  }
  return -1;
}

/**
 * The highest cell it can reach going up its own column against the trunk on
 * that side: where the trunk ends, the leaves close over it, or something is
 * in the way.
 */
function climbTop(e: Eco, cx: number, cy: number, cz: number, side: number): number {
  const w = e.world;
  const tx = cx + (SIDES[side] as number);
  const tz = cz + (SIDES[side + 1] as number);
  let top = cy;
  while (top - cy < CLIMB_MOST && IS_LOG[w.get(tx, top + 1, tz)]) {
    const s = w.get(cx, top + 1, cz);
    if (IS_LEAVES[s] || SOLID[s]) break;
    top++;
  }
  return top;
}

/** True when the cell at the foot of this column has a trunk beside it that can be gone up. */
export function hasTree(e: Eco, x: number, z: number): boolean {
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  const cy = e.trails.map.levelAt(cx, cz);
  if (cy === 0) return false;
  const side = trunkBeside(e, cx, cy, cz);
  return side >= 0 && climbTop(e, cx, cy, cz, side) > cy;
}

/**
 * A place to live at the foot of a tree within `r` blocks of a point, nearest
 * first: a cell a walker can stand in with a trunk beside it, open ground to
 * leave by, and off the ground wild animals keep out of. Leaves the middle of
 * the cell in `out`.
 */
export function treeFoot(e: Eco, x: number, z: number, r: number, out: Spot): boolean {
  const w = e.world;
  const map = e.trails.map;
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  for (let ring = 0; ring <= r; ring++) {
    for (let dz = -ring; dz <= ring; dz++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const tx = x0 + dx;
        const tz = z0 + dz;
        if (tx < 3 || tz < 3 || tx >= w.sx - 3 || tz >= w.sz - 3) continue;
        // A trunk standing on the ground and going on up: something to climb.
        const ty = floorCellY(w, tx, tz);
        if (!IS_LOG[w.get(tx, ty, tz)] || !IS_LOG[w.get(tx, ty + 2, tz)]) continue;
        for (let i = 0; i < 8; i += 2) {
          const sx = tx + (SIDES[i] as number);
          const sz = tz + (SIDES[i + 1] as number);
          if (map.levelAt(sx, sz) !== ty || !map.roomy(sx, sz) || e.habitat.inAvoid(sx + 0.5, sz + 0.5)) continue;
          if (climbTop(e, sx, ty, sz, i ^ 2) <= ty) continue;
          out.x = sx + 0.5;
          out.y = ty;
          out.z = sz + 0.5;
          return true;
        }
      }
    }
  }
  return false;
}

/** Put an animal on the bark of the trunk on one side of its cell, at height `y`, facing `yaw`. */
function cling(a: Animal, side: number, y: number, yaw: number): void {
  a.x = a.cx + 0.5 + (SIDES[side] as number) * (0.5 - CLING);
  a.z = a.cz + 0.5 + (SIDES[side + 1] as number) * (0.5 - CLING);
  a.y = y;
  a.yaw = a.yawT = yaw;
  a.vx = 0;
  a.vz = 0;
  a.mode = MODE_CLIMB;
}

/**
 * Start up a tree from beside it: the one it ran for, when it got there, and
 * otherwise the tree its group lives by. Returns false when there is no such
 * tree any more, and the caller hides it as best it can.
 */
export function goUp(e: Eco, a: Animal): boolean {
  if (a.arrived && climbFrom(e, a, Math.floor(a.gx), Math.floor(a.gz))) return true;
  return climbFrom(e, a, Math.floor(a.group.hx), Math.floor(a.group.hz));
}

/** Start up the trunk beside the foot of a tree in column (cx, cz), from near it. */
function climbFrom(e: Eco, a: Animal, cx: number, cz: number): boolean {
  const w = e.world;
  const cy = standCellNear(w, cx, cz, a.cy, 2, WALK_OPT);
  if (cy < 0) return false;
  const side = trunkBeside(e, cx, cy, cz);
  if (side < 0) return false;
  const top = climbTop(e, cx, cy, cz, side);
  if (top <= cy) return false;
  halt(a);
  // Into the cell at the foot of the tree, if it stopped a step short of it.
  a.cx = cx;
  a.cy = cy;
  a.cz = cz;
  a.gy = standHeight(w, cx, cy, cz, WALK_OPT);
  // Nose up, belly to the bark.
  cling(a, side, a.gy, Math.atan2(SIDES[side] as number, SIDES[side + 1] as number));
  e.hash.moved(a);
  a.py = top + INTO_CROWN;
  a.vy = CLIMB_SPEED;
  a.anim = 'climb';
  return true;
}

/**
 * Come out of the crown and down the trunk, head first, to stand at its foot.
 * Returns false when the trunk has gone: the caller lets it out where it is.
 */
export function comeDown(e: Eco, a: Animal): boolean {
  const side = trunkBeside(e, a.cx, a.cy, a.cz);
  if (side < 0) return false;
  const top = climbTop(e, a.cx, a.cy, a.cz, side);
  if (top <= a.cy) return false;
  a.hidden = false;
  // Nose down, belly to the bark: it faces away from the trunk and tips forward.
  cling(a, side, top + INTO_CROWN, Math.atan2(-(SIDES[side] as number), -(SIDES[side + 1] as number)));
  a.py = a.gy;
  a.vy = -CLIMB_SPEED;
  a.anim = 'descend';
  return true;
}

/** One tick on a trunk. At the top it is gone from sight; at the bottom it stands in the middle of its cell. */
export function moveClimber(e: Eco, a: Animal, dt: number): void {
  a.y += a.vy * dt;
  a.animTime += dt;
  if (a.vy > 0 ? a.y < a.py : a.y > a.py) return;
  if (a.vy > 0) a.hidden = true;
  else {
    a.x = a.cx + 0.5;
    a.z = a.cz + 0.5;
    a.anim = 'idle';
  }
  a.y = a.py;
  a.vy = 0;
  a.mode = MODE_STILL;
  a.nextThink = e.tick;
}
