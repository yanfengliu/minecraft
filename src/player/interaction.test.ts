import { describe, expect, it } from 'vitest';
import type { EntityView } from '../sim/api';
import { watchAttachments } from '../world/attach';
import { B, doorState, isDoor } from '../world/blocks';
import { dropOf, item } from '../world/items';
import { type World, createFlatWorld } from '../world/world';
import { type Aim, type Controls, Interaction, type InteractionHooks, useOf } from './interaction';
import { Inventory, SLOTS } from './inventory';
import { CREATURE_HEIGHT, pickCreature } from './pick';

const GROUND = 32; // feet rest here on the flat world

/** A player standing at (x, GROUND, z) looking at a point. */
function aimAt(x: number, z: number, tx: number, ty: number, tz: number): Aim {
  const eye = { x, y: GROUND + 1.62, z };
  const d = Math.hypot(tx - eye.x, ty - eye.y, tz - eye.z);
  const look = { x: (tx - eye.x) / d, y: (ty - eye.y) / d, z: (tz - eye.z) / d };
  return { x, y: GROUND, z, yaw: Math.atan2(look.x, look.z), eye, look };
}

/** Input for one frame: which buttons are held, and which were pressed this frame. */
const controls = (held: number[], clicked: number[] = []): Controls => ({
  buttons: new Set(held),
  enabled: true,
  click: (b) => clicked.includes(b),
  hit: () => false,
  consumeWheel: () => 0,
});

/** A world with the drops of everything that comes loose collected, as the game collects them. */
function scene(): { world: World; inv: Inventory; drops: number[]; hooks: InteractionHooks } {
  const world = createFlatWorld(32, 32, GROUND - 1, 64);
  const inv = new Inventory();
  const drops: number[] = [];
  const take = (id: number, count: number): void => {
    for (let i = 0; i < count; i++) drops.push(id);
  };
  watchAttachments(world, (_x, _y, _z, state) => {
    const d = dropOf(state);
    if (d) take(d.id, 1);
  });
  const hooks: InteractionHooks = {
    broke: (_x, _y, _z, _state, drop) => {
      if (drop) take(drop.item, drop.count);
    },
    gained: (_x, _y, _z, id, count) => take(id, count),
  };
  return { world, inv, drops, hooks };
}

describe('breaking, using and placing blocks', () => {
  it('takes as long to break a block as its hardness says, and yields its drop once', () => {
    const { world, inv, drops, hooks } = scene();
    world.set(10, GROUND, 12, B.oak_planks);
    const act = new Interaction();
    const player = aimAt(10.5, 9.5, 10.5, GROUND + 0.5, 12);
    // Wood takes a second by hand.
    for (let i = 0; i < 50; i++) act.update(1 / 60, controls([0]), player, world, inv, hooks);
    expect(world.get(10, GROUND, 12)).toBe(B.oak_planks);
    expect(act.progress).toBeGreaterThan(0.7);
    for (let i = 0; i < 20; i++) act.update(1 / 60, controls([0]), player, world, inv, hooks);
    expect(world.get(10, GROUND, 12)).toBe(B.air);
    expect(drops).toEqual([item('oak_planks').id]);
  });

  it('does not bring back a door that is broken and right-clicked in the same frame', () => {
    const { world, inv, drops, hooks } = scene();
    world.set(10, GROUND, 12, doorState(0, false, false));
    world.set(10, GROUND + 1, 12, doorState(0, true, false));
    const act = new Interaction();
    const player = aimAt(10.5, 9.5, 10.5, GROUND + 0.5, 12.1);
    let frames = 0;
    // Hold the left button until the frame that breaks it; on that very frame the right button is pressed too.
    while (isDoor(world.get(10, GROUND, 12)) && frames++ < 600) {
      const last = act.progress + (1 / 60) / 1 >= 1;
      act.update(1 / 60, controls([0, ...(last ? [2] : [])], last ? [2] : []), player, world, inv, hooks);
    }
    expect(frames).toBeLessThan(600);
    // Both halves are gone and stay gone, and the door came away once.
    expect(isDoor(world.get(10, GROUND, 12))).toBe(false);
    expect(isDoor(world.get(10, GROUND + 1, 12))).toBe(false);
    expect(drops.filter((d) => d === item('door').id)).toHaveLength(1);
  });

  it('opens a door with a right click, both halves together', () => {
    const { world, inv, hooks } = scene();
    world.set(10, GROUND, 12, doorState(0, false, false));
    world.set(10, GROUND + 1, 12, doorState(0, true, false));
    const act = new Interaction();
    act.update(1 / 60, controls([2], [2]), aimAt(10.5, 9.5, 10.5, GROUND + 0.5, 12.1), world, inv, hooks);
    expect(world.get(10, GROUND, 12)).toBe(doorState(0, false, true));
    expect(world.get(10, GROUND + 1, 12)).toBe(doorState(0, true, true));
  });

  it('uses what is aimed at when E is pressed, and never places a block with it', () => {
    const pressE = (): Controls => ({ ...controls([]), hit: (code) => code === 'KeyE' });
    const { world, inv, hooks } = scene();
    world.set(10, GROUND, 12, doorState(0, false, false));
    world.set(10, GROUND + 1, 12, doorState(0, true, false));
    const act = new Interaction();
    const door = aimAt(10.5, 9.5, 10.5, GROUND + 0.5, 12.1);
    // A door: E opens it, both halves, and the prompt then offers to close it.
    expect(useOf(world.get(10, GROUND, 12))).toBe('open the door');
    act.update(1 / 60, pressE(), door, world, inv, hooks);
    expect(world.get(10, GROUND, 12)).toBe(doorState(0, false, true));
    expect(world.get(10, GROUND + 1, 12)).toBe(doorState(0, true, true));
    expect(useOf(world.get(10, GROUND, 12))).toBe('close the door');

    // A lantern is lit, and put out by the next press; a ripe bush is there to be picked, a bare one is not.
    world.set(14, GROUND, 12, B.lantern);
    const lantern = aimAt(14.5, 10.5, 14.5, GROUND + 0.3, 12.5);
    expect(useOf(B.lantern)).toBe('light the lantern');
    act.update(1 / 60, pressE(), lantern, world, inv, hooks);
    expect(world.get(14, GROUND, 12)).toBe(B.lantern + 1);
    expect(useOf(B.lantern + 1)).toBe('put out the lantern');
    act.update(1 / 60, pressE(), lantern, world, inv, hooks);
    expect(world.get(14, GROUND, 12)).toBe(B.lantern);
    expect(useOf(B.berry_bush + 1)).toBe('pick the berries');
    expect(useOf(B.berry_bush)).toBeNull();

    // Somebody to talk to: whoever answers a right click answers E, and is asked before the block is.
    let asked = 0;
    act.update(1 / 60, pressE(), lantern, world, inv, { ...hooks, use: () => { asked++; return true; } });
    expect(asked).toBe(1);
    expect(world.get(14, GROUND, 12)).toBe(B.lantern);

    // Plain stone with a block in the hand: a right click would set the block down. E does nothing.
    inv.add(item('cobble').id, 5);
    inv.selected = inv.slots.findIndex((slot) => slot?.item === item('cobble').id);
    const ground = aimAt(20.5, 20.5, 20.5, GROUND - 0.5, 22.5);
    expect(useOf(world.get(20, GROUND - 1, 22))).toBeNull();
    act.update(1 / 60, pressE(), ground, world, inv, hooks);
    expect(inv.count(item('cobble').id)).toBe(5);
    expect(world.get(20, GROUND, 22)).toBe(B.air);
    // And with a panel open the key is the panel's.
    act.update(1 / 60, { ...pressE(), enabled: false }, lantern, world, inv, hooks);
    expect(world.get(14, GROUND, 12)).toBe(B.lantern);
  });

  it('picks a ripe bush into the world, and into a pack only when it fits', () => {
    const { world, inv, drops, hooks } = scene();
    const berries = item('berries').id;
    const player = aimAt(10.5, 9.5, 10.5, GROUND + 0.4, 12.5);
    const click = (h: InteractionHooks): void => new Interaction().update(1 / 60, controls([2], [2]), player, world, inv, h);

    // With the game's hook the berries are handed over and the bush is left bare.
    world.set(10, GROUND, 12, B.berry_bush + 1);
    click(hooks);
    expect(world.get(10, GROUND, 12)).toBe(B.berry_bush);
    expect(drops).toEqual([berries, berries]);

    // Without one they go into the pack, unless it is full: then the bush is left alone.
    world.set(10, GROUND, 12, B.berry_bush + 1);
    for (let i = 0; i < SLOTS; i++) inv.slots[i] = { item: item('stone').id, count: 99 };
    click({});
    expect(world.get(10, GROUND, 12)).toBe(B.berry_bush + 1);
    expect(inv.count(berries)).toBe(0);
    inv.slots[5] = null;
    click({});
    expect(world.get(10, GROUND, 12)).toBe(B.berry_bush);
    expect(inv.count(berries)).toBe(2);
  });

  it('places the held block against the face aimed at, and never where the player stands', () => {
    const { world, inv, hooks } = scene();
    inv.slots[0] = { item: item('cobble').id, count: 2 };
    const act = new Interaction();
    // Aimed at the ground two blocks ahead: the block goes on top of it.
    act.update(1 / 60, controls([2], [2]), aimAt(10.5, 9.5, 10.5, GROUND - 0.001, 11.5), world, inv, hooks);
    expect(world.get(10, GROUND, 11)).toBe(B.cobble);
    expect(inv.count(item('cobble').id)).toBe(1);
    // Aimed at the ground under their own feet: nothing is placed.
    const down = new Interaction();
    down.update(1 / 60, controls([2], [2]), aimAt(20.5, 20.5, 20.5, GROUND - 0.001, 20.5), world, inv, hooks);
    expect(world.get(20, GROUND, 20)).toBe(B.air);
    expect(inv.count(item('cobble').id)).toBe(1);
  });
});

describe('choosing from the belt', () => {
  const turn = (selected: number, wheel: number, enabled = true, key = ''): number => {
    const { world, inv, hooks } = scene();
    inv.selected = selected;
    const input: Controls = { buttons: new Set(), enabled, click: () => false, hit: (code) => code === key, consumeWheel: () => wheel };
    new Interaction().update(1 / 60, input, aimAt(10.5, 9.5, 10.5, GROUND + 0.5, 12), world, inv, hooks);
    return inv.selected;
  };

  it('wraps round the nine slots however far the wheel is spun in one frame', () => {
    expect(turn(0, 1)).toBe(1);
    expect(turn(8, 1)).toBe(0);
    expect(turn(0, -1)).toBe(8);
    // A free-spinning wheel: ten notches and more in a frame once left a negative slot, and nothing could be placed.
    expect(turn(0, -10)).toBe(8);
    expect(turn(3, -31)).toBe(8);
    expect(turn(3, 40)).toBe(7);
  });

  it('leaves the belt alone while a panel is open', () => {
    expect(turn(4, 3, false)).toBe(4);
    expect(turn(4, 0, false, 'Digit2')).toBe(4);
    expect(turn(4, 0, true, 'Digit2')).toBe(1);
  });
});

describe('the pack', () => {
  it('knows how much more of a thing it can take', () => {
    const inv = new Inventory();
    const bread = item('bread').id;
    expect(inv.room(bread)).toBe(SLOTS * 99);
    for (let i = 0; i < SLOTS; i++) inv.slots[i] = { item: item('stone').id, count: 99 };
    expect(inv.room(bread)).toBe(0);
    inv.slots[3] = { item: bread, count: 90 };
    inv.slots[4] = null;
    expect(inv.room(bread)).toBe(9 + 99);
    expect(inv.add(bread, 120)).toBe(12);
  });
});

describe('looking at creatures', () => {
  const creature = (kind: EntityView['kind'], scale: number): EntityView => ({
    id: 1, kind, look: 1, role: 0, x: 10.5, y: GROUND, z: 14.5, yaw: 0, anim: 'idle', animTime: 0, scale, held: -1, bubble: '',
  });

  it('finds a child by its head as well as its feet', () => {
    const child = creature('child', 0.68);
    const eye = { x: 10.5, y: GROUND + 1.62, z: 10.5 };
    const toward = (ty: number): { x: number; y: number; z: number } => {
      const d = Math.hypot(ty - eye.y, 4);
      return { x: 0, y: (ty - eye.y) / d, z: 4 / d };
    };
    // The head of a child drawn at this scale is about a metre up; its feet are on the ground.
    expect(pickCreature([child], eye, toward(GROUND + 1.03), 6.5)).toBe(child);
    expect(pickCreature([child], eye, toward(GROUND + 0.2), 6.5)).toBe(child);
    // Over its head there is nothing.
    expect(pickCreature([child], eye, toward(GROUND + CREATURE_HEIGHT.child * 0.68 + 0.25), 6.5)).toBeNull();
  });

  it('finds a sleeper anywhere along the bed, not standing at its foot', () => {
    // Asleep, facing +z: feet at z 14.5, head 1.8 m farther on.
    const sleeper: EntityView = { ...creature('villager', 1), anim: 'sleep', yaw: 0 };
    const eye = { x: 10.5, y: GROUND + 1.62, z: 12.5 };
    const toward = (ty: number, tz: number): { x: number; y: number; z: number } => {
      const d = Math.hypot(ty - eye.y, tz - eye.z);
      return { x: 0, y: (ty - eye.y) / d, z: (tz - eye.z) / d };
    };
    expect(pickCreature([sleeper], eye, toward(GROUND + 0.25, 16.0), 6.5)).toBe(sleeper);
    expect(pickCreature([sleeper], eye, toward(GROUND + 0.25, 14.7), 6.5)).toBe(sleeper);
    // Nobody is standing at the foot of the bed.
    expect(pickCreature([sleeper], eye, toward(GROUND + 1.5, 14.5), 6.5)).toBeNull();
    // Awake and on their feet, the same person is found there, and not where the pillow would be: looked
    // at from the side, level with the bed, a metre and a half up it from the feet.
    const awake: EntityView = { ...sleeper, anim: 'idle' };
    const beside = { x: 12.5, y: GROUND + 0.25, z: 16.0 };
    const west = { x: -1, y: 0, z: 0 };
    expect(pickCreature([awake], eye, toward(GROUND + 1.5, 14.5), 6.5)).toBe(awake);
    expect(pickCreature([awake], beside, west, 6.5)).toBeNull();
    expect(pickCreature([sleeper], beside, west, 6.5)).toBe(sleeper);
  });

  it('does not reach past a nearer block, nor beyond its range', () => {
    const adult = creature('villager', 1);
    const eye = { x: 10.5, y: GROUND + 1.62, z: 10.5 };
    const look = { x: 0, y: -0.15, z: 0.9887 };
    expect(pickCreature([adult], eye, look, 6.5)).toBe(adult);
    expect(pickCreature([adult], eye, look, 2)).toBeNull();
    expect(pickCreature([{ ...adult, z: 19 }], eye, look, 6.5)).toBeNull();
  });
});
