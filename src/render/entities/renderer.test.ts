import { describe, expect, it } from 'vitest';
import type { AnimState, EntityView } from '../../sim/api';
import { World } from '../../world/world';
import { type FakeGl, fakeGl } from '../fakeGl';
import { animalModel } from './models';
import { EntityRenderer } from './renderer';

/** Floats per instance, as the renderer lays them out: three rows of a 3x4 transform first. */
const STRIDE = 24;
const world = new World(64, 64, 64, 0);

interface Box {
  /** Centre of the box in the world. */
  x: number;
  y: number;
  z: number;
  /** The three rows of its 3x3: each column is one edge of the box. */
  rows: number[][];
  /** y of its lowest corner. */
  low: number;
  volume: number;
}

/** The boxes of the last upload a renderer made. */
function uploaded(fake: FakeGl): Box[] {
  const calls = fake.callsTo('bufferSubData');
  const [, , data, from, length] = calls[calls.length - 1]!.args as [number, number, Float32Array, number, number];
  const out: Box[] = [];
  for (let o = from; o < from + length; o += STRIDE) {
    const rows = [0, 4, 8].map((r) => [data[o + r]!, data[o + r + 1]!, data[o + r + 2]!]);
    const edge = (c: number): number => Math.hypot(rows[0]![c]!, rows[1]![c]!, rows[2]![c]!);
    const y = data[o + 7]!;
    out.push({
      x: data[o + 3]!, y, z: data[o + 11]!, rows,
      low: y - 0.5 * (Math.abs(rows[1]![0]!) + Math.abs(rows[1]![1]!) + Math.abs(rows[1]![2]!)),
      volume: edge(0) * edge(1) * edge(2),
    });
  }
  return out;
}

const AT = { x: 20.5, y: 30, z: 20.5 };

/** One person drawn alone: the boxes they are made of. The same child's model at whatever size is asked for. */
function figure(anim: AnimState, scale: number): Box[] {
  const fake = fakeGl();
  const r = new EntityRenderer(fake.gl);
  const view: EntityView = { id: 7, kind: 'child', look: 5, role: 0, ...AT, yaw: 0.7, anim, animTime: 1.3, scale, held: -1, bubble: '' };
  r.begin();
  r.addEntity(view, world, 1 / 60);
  r.finish();
  return uploaded(fake);
}

/** One animal drawn alone, facing +z: the boxes it is made of, in the order of its model's parts. */
function animal(kind: EntityView['kind'], look: number, anim: AnimState, animTime = 0, scale = 1): Box[] {
  const fake = fakeGl();
  const r = new EntityRenderer(fake.gl);
  const view: EntityView = { id: 7, kind, look, role: 0, ...AT, yaw: 0, anim, animTime, scale, held: -1, bubble: '' };
  r.begin();
  r.addEntity(view, world, 1 / 60);
  r.finish();
  return uploaded(fake);
}

/** The unit vector along one edge of a box: 0 its width, 1 its height, 2 its depth. */
function axis(b: Box, c: number): [number, number, number] {
  const v: [number, number, number] = [b.rows[0]![c]!, b.rows[1]![c]!, b.rows[2]![c]!];
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
}

describe('the creature renderer', () => {
  it('poses a small figure as the large one, scaled about where it stands', () => {
    // Sitting lowers the body and sleeping slides it along the bed, by distances that suit a grown
    // figure. Applied unscaled to a child, they sank it into the stool and laid it across the footboard.
    const small = 0.56;
    for (const anim of ['sit', 'sleep', 'dead', 'walk', 'idle'] as const) {
      const big = figure(anim, 1);
      const little = figure(anim, small);
      expect(little.length).toBe(big.length);
      for (let i = 0; i < big.length; i++) {
        const b = big[i]!;
        const l = little[i]!;
        const where = `${anim}, box ${i}`;
        expect(l.x - AT.x, where).toBeCloseTo((b.x - AT.x) * small, 5);
        expect(l.y - AT.y, where).toBeCloseTo((b.y - AT.y) * small, 5);
        expect(l.z - AT.z, where).toBeCloseTo((b.z - AT.z) * small, 5);
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) expect(l.rows[r]![c]!, where).toBeCloseTo(b.rows[r]![c]! * small, 5);
      }
    }
  });

  it('seats a child on the seat and lays it on the bed, at any size', () => {
    /** Where the figure's weight is: the mean of its boxes' centres, each counted by its volume. */
    const middle = (boxes: Box[]): { x: number; z: number } => {
      const total = boxes.reduce((sum, b) => sum + b.volume, 0);
      return { x: boxes.reduce((sum, b) => sum + b.x * b.volume, 0) / total, z: boxes.reduce((sum, b) => sum + b.z * b.volume, 0) / total };
    };
    const lowest = (boxes: Box[]): number => Math.min(...boxes.map((b) => b.low)) - AT.y;
    // The figure faces this way (see `figure`), and across it is this.
    const ahead = { x: Math.sin(0.7), z: Math.cos(0.7) };
    const along = (b: { x: number; z: number }): number => (b.x - AT.x) * ahead.x + (b.z - AT.z) * ahead.z;
    const across = (b: { x: number; z: number }): number => (b.x - AT.x) * ahead.z - (b.z - AT.z) * ahead.x;
    for (const scale of [1, 0.88, 0.52]) {
      // Seated, the thighs rest on the seat, which is the height the figure is placed at: neither sunk into it nor hovering.
      const seated = lowest(figure('sit', scale));
      expect(seated, `seated at scale ${scale}`).toBeGreaterThan(-0.04);
      expect(seated, `seated at scale ${scale}`).toBeLessThan(0.04);
      // Asleep, it lies on its back with the head pressed a little into the pillow.
      const asleep = figure('sleep', scale);
      expect(lowest(asleep), `asleep at scale ${scale}`).toBeGreaterThan(-0.15 * scale);
      expect(lowest(asleep), `asleep at scale ${scale}`).toBeLessThan(0.01);
      // It lies where the village lays it: feet at the place it was put, by the foot of the bed, and
      // the rest of it from there toward where it faces, which is the pillow. Not the other way about.
      const reach = asleep.map((b) => along(b));
      expect(Math.min(...reach), `asleep at scale ${scale}`).toBeGreaterThan(-0.1 * scale);
      expect(Math.max(...reach), `asleep at scale ${scale}`).toBeGreaterThan(1.3 * scale);
      expect(Math.max(...reach), `asleep at scale ${scale}`).toBeLessThan(1.95 * scale);
      expect(Math.abs(across(middle(asleep))), `asleep at scale ${scale}`).toBeLessThan(0.05);
      // Face up: the eyes, the two smallest boxes, are above the middle of the head, the biggest.
      const bySize = [...asleep].sort((a, b) => a.volume - b.volume);
      const head = bySize[bySize.length - 1]!;
      expect(bySize[0]!.y, `asleep at scale ${scale}`).toBeGreaterThan(head.y);
      expect(bySize[1]!.y, `asleep at scale ${scale}`).toBeGreaterThan(head.y);
    }
  });

  it('uploads the boxes queued, and nothing at all when there are none', () => {
    const fake = fakeGl();
    const r = new EntityRenderer(fake.gl);
    r.begin();
    r.finish();
    // A length of 0 would be read by WebGL as "to the end of the array": the whole of it, every frame.
    expect(fake.callsTo('bufferSubData')).toEqual([]);
    r.begin();
    for (let i = 0; i < 3; i++) r.addBox(i, 1, 2, 0.5, 0.5, 0.5, 0, 0, 0, 1, 1, 1, 1, 1, 0);
    r.finish();
    const sent = fake.callsTo('bufferSubData');
    expect(sent.length).toBe(1);
    expect(sent[0]!.args[4]).toBe(3 * STRIDE);
    expect(uploaded(fake).map((b) => b.x)).toEqual([0, 1, 2]);
    // And none again once the frame holds nothing.
    r.begin();
    r.finish();
    expect(fake.callsTo('bufferSubData').length).toBe(1);
  });

  it('grows its buffer on the GPU when the boxes outgrow it', () => {
    const fake = fakeGl();
    const r = new EntityRenderer(fake.gl);
    const made = fake.callsTo('bufferData').length;
    r.begin();
    for (let i = 0; i < 5000; i++) r.addBox(i, 1, 2, 0.5, 0.5, 0.5, 0, 0, 0, 1, 1, 1, 1, 1, 0);
    r.finish();
    const grown = fake.callsTo('bufferData');
    expect(grown.length).toBe(made + 1);
    expect(grown[grown.length - 1]!.args[1]).toBeGreaterThanOrEqual(5000 * STRIDE * 4);
    expect(fake.callsTo('bufferSubData')[0]!.args[4]).toBe(5000 * STRIDE);
    // Once grown it is not made again.
    r.begin();
    r.addBox(0, 1, 2, 0.5, 0.5, 0.5, 0, 0, 0, 1, 1, 1, 1, 1, 0);
    r.finish();
    expect(fake.callsTo('bufferData').length).toBe(made + 1);
  });

  it('carries a head hung on a neck round with the neck, and turns it about its own joint as well', () => {
    const parts = animalModel('heron', 1).parts;
    const necks = parts.filter((p) => p.channel === 'neck');
    const heads = parts.filter((p) => p.channel === 'head');
    expect(necks.length).toBe(2);
    expect(heads.every((p) => p.parent === necks[0])).toBe(true);
    const upper = parts.indexOf(necks[1]!);
    const head = parts.indexOf(heads[0]!);
    const bill = parts.indexOf(heads.reduce((a, b) => (b.d > a.d ? b : a)));
    /** How far the middle of the head is from the top end of the neck, in metres. */
    const gap = (boxes: Box[]): number => {
      const n = boxes[upper]!;
      const h = boxes[head]!;
      const up = [0, 1, 2].map((r) => n.rows[r]![1]! / 2);
      return Math.hypot(h.x - (n.x + up[0]!), h.y - (n.y + up[1]!), h.z - (n.z + up[2]!));
    };
    // The top of the strike: its clock is a quarter of the way through a reach.
    const strike = Math.PI / 2 / 2.6;
    for (const [anim, t] of [['idle', 0], ['walk', 0.3], ['eat', strike], ['fly', 0.2], ['glide', 0.2], ['sleep', 0]] as const) {
      const boxes = animal('heron', 1, anim, t);
      expect(boxes.length).toBe(parts.length);
      // A sixteenth of a metre and a bit: where the head sits on the neck, however either is turned.
      expect(gap(boxes), anim).toBeLessThan(0.1);
    }
    // Standing, the neck is upright and the bill level.
    const idle = animal('heron', 1, 'idle');
    expect(axis(idle[upper]!, 1)[1]).toBeGreaterThan(0.95);
    expect(Math.abs(axis(idle[bill]!, 2)[1])).toBeLessThan(0.1);
    // Flying, the neck lies back along the body, and the bill still points the way the bird is going.
    const flying = animal('heron', 1, 'fly', 0.2);
    expect(axis(flying[upper]!, 1)[1]).toBeLessThan(0.5);
    expect(axis(flying[upper]!, 1)[2]).toBeLessThan(-0.8);
    expect(Math.abs(axis(flying[bill]!, 2)[1])).toBeLessThan(0.15);
    expect(axis(flying[bill]!, 2)[2]).toBeGreaterThan(0.95);
    expect(flying[head]!.y).toBeLessThan(idle[head]!.y - 0.2);
    // Striking, the neck is out ahead and the bill points down at the water.
    const struck = animal('heron', 1, 'eat', strike);
    expect(struck[head]!.z).toBeGreaterThan(idle[head]!.z + 0.25);
    expect(axis(struck[bill]!, 2)[1]).toBeLessThan(-0.5);
    expect(axis(struck[bill]!, 2)[2]).toBeGreaterThan(0.3);
  });

  it('folds a heron\'s wings along its sides when it is down, and spreads them wider than it is long in the air', () => {
    const parts = animalModel('heron', 1).parts;
    const wings = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.channel === 'wingL' || p.channel === 'wingR');
    expect(wings.length).toBe(6);
    const body = parts.findIndex((p) => p.channel === 'body');
    const span = (boxes: Box[]): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const { i } of wings) {
        const b = boxes[i]!;
        const half = [0, 1, 2].reduce((sum, c) => sum + Math.abs(b.rows[0]![c]!) / 2, 0);
        lo = Math.min(lo, b.x - half);
        hi = Math.max(hi, b.x + half);
      }
      return hi - lo;
    };
    const bodyWidth = parts[body]!.w / 16;
    const bodyLength = parts[body]!.d / 16;
    for (const anim of ['idle', 'eat', 'sleep', 'walk'] as const) {
      const boxes = animal('heron', 1, anim);
      // Flat against the body: the pair is hardly wider than the bird.
      expect(span(boxes), anim).toBeLessThan(bodyWidth + 0.12);
      for (const { i } of wings) {
        // Each lies along the body, its long edge fore and aft.
        expect(Math.abs(axis(boxes[i]!, 0)[2]), anim).toBeGreaterThan(0.9);
        // And beside it, not inside it.
        expect(Math.abs(boxes[i]!.x - AT.x), anim).toBeGreaterThan(bodyWidth / 2);
      }
    }
    for (const anim of ['fly', 'glide'] as const) {
      // At the level of a beat, which comes somewhere in any stretch this long.
      let widest = 0;
      for (let t = 0; t < 1.2; t += 0.05) widest = Math.max(widest, span(animal('heron', 1, anim, t)));
      expect(widest, anim).toBeGreaterThan(bodyLength * 2.8);
      expect(widest, anim).toBeGreaterThan(1.25);
    }
  });

  it('folds a hawk\'s and an owl\'s wings down their flanks when they sit, spreads them wide in the air and draws them in to stoop', () => {
    for (const kind of ['hawk', 'owl'] as const) {
      const parts = animalModel(kind, 1).parts;
      const wings = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.channel === 'wingL' || p.channel === 'wingR');
      expect(wings.length, kind).toBe(12);
      const body = parts.findIndex((p) => p.channel === 'body');
      const head = parts.findIndex((p) => p.channel === 'head');
      const span = (boxes: Box[]): number => {
        let lo = Infinity;
        let hi = -Infinity;
        for (const { i } of wings) {
          const b = boxes[i]!;
          const half = [0, 1, 2].reduce((sum, c) => sum + Math.abs(b.rows[0]![c]!) / 2, 0);
          lo = Math.min(lo, b.x - half);
          hi = Math.max(hi, b.x + half);
        }
        return hi - lo;
      };
      const bodyWidth = parts[body]!.w / 16;
      const bodyLength = parts[body]!.d / 16;
      for (const anim of ['idle', 'eat', 'sleep'] as const) {
        const boxes = animal(kind, 1, anim);
        // Flat against the bird: the pair is hardly wider than it is.
        expect(span(boxes), `${kind} ${anim}`).toBeLessThan(bodyWidth + 0.15);
        // Down the flanks, not hunched up round the back: every wing's top edge a few centimetres under the line of
        // the back. (Eating, the head is down at the kill and the wings hood over it.)
        if (anim === 'eat') continue;
        const back = 2 * boxes[body]!.y - boxes[body]!.low;
        for (const { i } of wings) expect(2 * boxes[i]!.y - boxes[i]!.low, `${kind} ${anim}`).toBeLessThan(back - 0.04);
      }
      // Sitting, it is upright: the head is well above the body.
      const idle = animal(kind, 1, 'idle');
      expect(idle[head]!.y - idle[body]!.y, kind).toBeGreaterThan(0.15);
      let glide = 0;
      for (const anim of ['fly', 'glide'] as const) {
        // At the level of a beat, which comes somewhere in any stretch this long.
        let widest = 0;
        for (let t = 0; t < 1.2; t += 0.05) widest = Math.max(widest, span(animal(kind, 1, anim, t)));
        expect(widest, `${kind} ${anim}`).toBeGreaterThan(bodyLength * 2.5);
        expect(widest, `${kind} ${anim}`).toBeGreaterThan(0.9);
        if (anim === 'glide') glide = widest;
      }
      // Dropping on its quarry, the wings are half closed and swept back.
      expect(span(animal(kind, 1, 'run')), kind).toBeLessThan(glide * 0.75);
    }
  });

  it('folds a goose\'s wings along its sides when it is down, grazes with its bill at the grass, and flies with its neck out', () => {
    const parts = animalModel('goose', 1).parts;
    const wings = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.channel === 'wingL' || p.channel === 'wingR');
    expect(wings.length).toBe(12);
    const body = parts.findIndex((p) => p.channel === 'body');
    // The bill: the orange box hung on the neck, the one that reaches farthest forward.
    const bill = parts.reduce((best, p, i) => (p.channel === 'head' && p.oz > (parts[best]?.oz ?? -Infinity) ? i : best), -1);
    const span = (boxes: Box[]): number => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const { i } of wings) {
        const b = boxes[i]!;
        const half = [0, 1, 2].reduce((sum, c) => sum + Math.abs(b.rows[0]![c]!) / 2, 0);
        lo = Math.min(lo, b.x - half);
        hi = Math.max(hi, b.x + half);
      }
      return hi - lo;
    };
    const bodyWidth = parts[body]!.w / 16;
    for (const anim of ['idle', 'eat', 'work', 'sleep', 'walk', 'swim'] as const) {
      const boxes = animal('goose', 1, anim);
      expect(span(boxes), anim).toBeLessThan(bodyWidth + 0.15);
      for (const { i } of wings) expect(Math.abs(axis(boxes[i]!, 0)[2]), anim).toBeGreaterThan(0.85);
      // Down the flanks, not standing up past the back like the sides of a box, as they first did: seen from above, the
      // back is the top of the bird. (Grazing, the body is tipped forward and the wings with it.)
      if (anim === 'eat' || anim === 'work') continue;
      const back = 2 * boxes[body]!.y - boxes[body]!.low;
      for (const { i } of wings) expect(2 * boxes[i]!.y - boxes[i]!.low, anim).toBeLessThan(back - 0.02);
    }
    // In the air the wings are spread wider than a metre and a quarter, the neck stretched out ahead and the bill level.
    let widest = 0;
    for (let t = 0; t < 1.2; t += 0.05) widest = Math.max(widest, span(animal('goose', 1, 'fly', t)));
    expect(widest).toBeGreaterThan(1.25);
    const idle = animal('goose', 1, 'idle');
    const flying = animal('goose', 1, 'fly');
    expect(flying[bill]!.z).toBeGreaterThan(idle[bill]!.z + 0.15);
    expect(Math.abs(axis(flying[bill]!, 2)[1])).toBeLessThan(0.3);
    // Standing, it holds its head high; grazing, its bill is down at the grass in front of it, and stays there through
    // every step as it walks on to the next tuft.
    expect(idle[bill]!.y - AT.y).toBeGreaterThan(0.6);
    for (let t = 0; t < 1; t += 0.1) {
      for (const anim of ['eat', 'work'] as const) {
        const grazing = animal('goose', 1, anim, t);
        expect(grazing[bill]!.low - AT.y, `${anim} at ${t.toFixed(1)}`).toBeLessThan(0.08);
        expect(grazing[bill]!.z, `${anim} at ${t.toFixed(1)}`).toBeGreaterThan(idle[body]!.z + 0.3);
      }
    }
  });

  it('draws a bear as itself, on its feet, with a forepaw raised to fish and its head up when it lies roused', () => {
    const parts = animalModel('bear', 1).parts;
    const body = parts.findIndex((p) => p.channel === 'body');
    const head = parts.findIndex((p) => p.channel === 'head');
    const paw = parts.findIndex((p) => p.channel === 'legFR');
    const bulk = (p: { w: number; h: number; d: number }): number => p.w * p.h * p.d;
    // Its own model, not another beast's: the bulkiest body of any four-legged kind.
    for (const kind of ['boar', 'deer', 'wolf', 'sheep', 'cow'] as const) {
      const other = animalModel(kind, 1).parts.find((p) => p.channel === 'body')!;
      expect(bulk(parts[body]!), kind).toBeGreaterThan(bulk(other) * 1.3);
    }
    const ground = AT.y;
    const lowest = (boxes: Box[]): number => Math.min(...boxes.map((b) => b.low));
    // Whatever it is doing, nothing of it is sunk in the ground; standing, its feet are on it.
    for (const anim of ['idle', 'walk', 'run', 'eat', 'sleep', 'sit', 'work', 'dead'] as const) {
      for (const t of [0, 0.3, 0.7]) expect(lowest(animal('bear', 1, anim, t)), `${anim} at ${t}`).toBeGreaterThan(ground - 0.04);
    }
    expect(lowest(animal('bear', 1, 'idle'))).toBeLessThan(ground + 0.02);
    // Fishing, a forepaw goes up and comes down again, and its head is low over the water.
    let up = 0;
    let down = Infinity;
    for (let t = 0; t < 2; t += 0.05) {
      const b = animal('bear', 1, 'work', t)[paw]!;
      up = Math.max(up, b.low - ground);
      down = Math.min(down, b.low - ground);
    }
    expect(up).toBeGreaterThan(0.15);
    expect(down).toBeLessThan(0.1);
    const idle = animal('bear', 1, 'idle');
    expect(animal('bear', 1, 'work')[head]!.y).toBeLessThan(idle[head]!.y - 0.05);
    // Lying roused, its belly is down on its folded legs, far lower than standing, and its head up, higher than asleep.
    const sit = animal('bear', 1, 'sit');
    expect(sit[body]!.low - ground).toBeLessThan((idle[body]!.low - ground) * 0.4);
    expect(sit[head]!.y).toBeGreaterThan(animal('bear', 1, 'sleep')[head]!.y + 0.05);
  });

  it('draws a seal on its belly on the sand, low in the water with its head out at the surface, and level under it', () => {
    const parts = animalModel('seal', 1).parts;
    const body = parts.findIndex((p) => p.channel === 'body');
    const head = parts.findIndex((p) => p.channel === 'head');
    const flipper = parts.findIndex((p) => p.channel === 'tail' && p.d < 4);
    const ground = AT.y;
    const top = (b: Box): number => 2 * b.y - b.low;
    // On the sand nothing of it is in the ground, and it lies low: its back no higher than a knee, humping along too.
    for (const anim of ['idle', 'walk', 'run', 'sleep', 'dead'] as const) {
      for (const t of [0, 0.3, 0.7]) {
        const boxes = animal('seal', 1, anim, t);
        expect(Math.min(...boxes.map((b) => b.low)), `${anim} at ${t}`).toBeGreaterThan(ground - 0.04);
        if (anim !== 'dead') expect(top(boxes[body]!), `${anim} at ${t}`).toBeLessThan(ground + 0.5);
      }
    }
    // Awake it holds its head and hind flippers up off the sand; asleep it lies flat.
    const idle = animal('seal', 1, 'idle');
    const sleep = animal('seal', 1, 'sleep');
    expect(idle[head]!.y).toBeGreaterThan(sleep[head]!.y + 0.04);
    expect(idle[flipper]!.low).toBeGreaterThan(sleep[flipper]!.low + 0.04);
    // Afloat it is held 0.82 above the floor of the top cell of the water, whose surface is 0.18 above that: its head
    // is out, the most of its body under, and its hind flippers down in the water.
    const surface = ground + 0.18;
    for (const anim of ['swim', 'eat'] as const) {
      for (const t of [0, 0.5, 1]) {
        const boxes = animal('seal', 1, anim, t);
        expect(boxes[head]!.y, `${anim} at ${t}`).toBeGreaterThan(surface + 0.08);
        expect(boxes[body]!.y, `${anim} at ${t}`).toBeLessThan(surface - 0.1);
        expect(top(boxes[body]!), `${anim} at ${t}`).toBeLessThan(surface + 0.15);
        expect(top(boxes[flipper]!), `${anim} at ${t}`).toBeLessThan(surface);
      }
    }
    // Under the water the hind flippers sweep from side to side.
    const xs = [0, 0.1, 0.2, 0.3, 0.4, 0.5].map((t) => animal('seal', 1, 'dive', t)[flipper]!.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.15);
  });

  it('lays no creature that lives on the ground into it, whatever it is doing, dead ones on their side included', () => {
    // A carcass was rolled onto its side about its feet and lifted a fixed hand's breadth, which left the bigger
    // beasts half in the ground. (Hawks and owls are left out of the poses they hold on a perch, whose tails hang
    // below their feet; a fish is always in water.)
    const grounded: Record<string, readonly AnimState[]> = {
      sheep: [], cow: [], deer: [], rabbit: [], fox: [], wolf: [], boar: [], squirrel: [], ibex: [], bear: ['sit', 'work'],
      chicken: [], songbird: [], crow: [], gull: [], duck: [], heron: [], goose: [],
    };
    for (const [kind, own] of Object.entries(grounded)) {
      for (const anim of ['idle', 'walk', 'run', 'eat', 'sleep', 'dead', ...own] as const) {
        for (const t of [0, 0.4]) {
          const low = Math.min(...animal(kind as EntityView['kind'], 1, anim, t).map((b) => b.low));
          expect(low, `${kind} ${anim} at ${t}`).toBeGreaterThan(AT.y - 0.05);
        }
      }
    }
    for (const kind of ['hawk', 'owl'] as const) {
      for (const anim of ['eat', 'dead'] as const) expect(Math.min(...animal(kind, 1, anim).map((b) => b.low)), `${kind} ${anim}`).toBeGreaterThan(AT.y - 0.05);
    }
  });

  it('draws the young of a kind without what marks its male, and the grown male with it', () => {
    for (const kind of ['deer', 'ibex'] as const) {
      const hind = animal(kind, 2, 'idle').length;
      expect(animal(kind, 3, 'idle').length, kind).toBeGreaterThan(hind);
      expect(animal(kind, 3, 'idle', 0, 0.6).length, kind).toBe(hind);
      expect(animal(kind, 3, 'idle', 0, 0.9).length, kind).toBeGreaterThan(hind);
      expect(animal(kind, 2, 'idle', 0, 0.6).length, kind).toBe(hind);
    }
  });
});
