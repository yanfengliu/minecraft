// The animals: livestock and wildlife, each reduced to a handful of boxes.
// Four-legged kinds are built from proportions by `quadruped` and given what
// makes the species; birds from `bird`, and the birds of prey with broad wings.
//
// Units are sixteenths of a metre. The model stands on y = 0 facing +z.

import { hash32 } from '../../core/rng';
import type { EntityKind } from '../../sim/api';
import { type Model, type Part, part, pick, srgb } from './boxes';

interface Quad {
  body: [number, number, number];
  legs: [number, number, number];
  head: [number, number, number];
  /** How far the head sits above the back and ahead of the chest. */
  neck: [number, number];
  tail: [number, number, number];
}

/** A four-legged animal from proportions; the caller adds what makes the species. */
function quadruped(q: Quad, body: number, legs: number, head: number, tail: number): { parts: Part[]; headPart: Part; top: number } {
  const [bw, bh, bd] = q.body;
  const [lw, lh, ld] = q.legs;
  const parts: Part[] = [];
  const hip = lh;
  parts.push(part(bw, bh, bd, 0, hip, 0, 0, bh / 2, 0, body, 'body'));
  const lx = bw / 2 - lw / 2 - 0.3;
  const lz = bd / 2 - ld / 2 - 0.6;
  for (const [sx, sz, ch] of [[-1, 1, 'legFL'], [1, 1, 'legFR'], [-1, -1, 'legBL'], [1, -1, 'legBR']] as const) {
    parts.push(part(lw, lh, ld, sx * lx, hip + 0.5, sz * lz, 0, -lh / 2 - 0.25, 0, legs, ch));
  }
  const [hw, hh, hd] = q.head;
  const headPart = part(hw, hh, hd, 0, hip + bh - 1 + q.neck[0], bd / 2 - 1 + q.neck[1], 0, hh / 2 - 1, hd / 2 - 1, head, 'head');
  parts.push(headPart);
  const [tw, th, td] = q.tail;
  parts.push(part(tw, th, td, 0, hip + bh - 1.5, -bd / 2, 0, -th / 2 + 1, -td / 2 + 0.5, tail, 'tail'));
  return { parts, headPart, top: hip + bh + q.neck[0] + hh };
}

function onPart(parts: Part[], anchor: Part, w: number, h: number, d: number, ox: number, oy: number, oz: number, color: number): void {
  parts.push(part(w, h, d, anchor.px, anchor.py, anchor.pz, anchor.ox + ox, anchor.oy + oy, anchor.oz + oz, color, anchor.channel));
}

function eyes(parts: Part[], head: Part, spread: number, up: number, color: number): void {
  // Eyes sit on the sides of the face toward the front.
  onPart(parts, head, 0.5, 1, 1, -head.w / 2 - 0.05, up, head.d / 2 - spread, color);
  onPart(parts, head, 0.5, 1, 1, head.w / 2 + 0.05, up, head.d / 2 - spread, color);
}

/**
 * The broad wing of a bird of prey, modelled spread and level from the
 * shoulder: two thin layers, the upper side dark and the under side pale, and
 * fingered tips dark on both. The pose folds it along the back when the bird
 * is down. `spans` are the widths of the inner, outer and tip sections out from
 * the shoulder; `chords` their depths front to back.
 */
function raptorWings(parts: Part[], shoulder: [number, number, number], spans: [number, number, number], chords: [number, number, number], upper: number, under: number, tips: number): void {
  const [sx, sy, sz] = shoulder;
  for (const s of [-1, 1]) {
    const ch = s < 0 ? 'wingL' : 'wingR';
    let out = 0;
    for (let i = 0; i < 3; i++) {
      const w = spans[i] as number;
      const d = chords[i] as number;
      const back = -(chords[0] - d) / 2 - 0.3;
      parts.push(part(w, 0.32, d, s * sx, sy, sz, s * (out + w / 2), 0.16, back, i === 2 ? tips : upper, ch));
      parts.push(part(w, 0.32, d, s * sx, sy, sz, s * (out + w / 2), -0.16, back, i === 2 ? tips : under, ch));
      out += w;
    }
  }
}

function bird(look: number, body: [number, number, number], wing: number, colors: string[], beak: string, legs: string): Model {
  const palette = [srgb(pick(colors, look, 1)), srgb(pick(colors, look, 2)), srgb(beak), srgb(legs), srgb('#15120f')];
  const [bw, bh, bd] = body;
  const leg = Math.max(1.5, bh * 0.6);
  const parts: Part[] = [];
  parts.push(part(bw, bh, bd, 0, leg, 0, 0, bh / 2, 0, 0, 'body'));
  const head = part(bw * 0.8, bh * 0.8, bw * 0.85, 0, leg + bh * 0.75, bd / 2 - 0.5, 0, bh * 0.3, bw * 0.3, 1, 'head');
  parts.push(head);
  onPart(parts, head, 0.8, 0.8, 1.6, 0, -0.2, head.d / 2 + 0.6, 2);
  eyes(parts, head, 1, 0.4, 4);
  parts.push(part(0.6, bh * 0.8, wing, -bw / 2 - 0.2, leg + bh * 0.85, 0, 0, -bh * 0.35, -0.3, 1, 'wingL'));
  parts.push(part(0.6, bh * 0.8, wing, bw / 2 + 0.2, leg + bh * 0.85, 0, 0, -bh * 0.35, -0.3, 1, 'wingR'));
  parts.push(part(bw * 0.7, 0.6, bd * 0.5, 0, leg + bh * 0.7, -bd / 2, 0, 0, -bd * 0.22, 1, 'tail'));
  parts.push(part(0.5, leg, 0.5, -bw * 0.22, leg, 0, 0, -leg / 2, 0, 3, 'legL'));
  parts.push(part(0.5, leg, 0.5, bw * 0.22, leg, 0, 0, -leg / 2, 0, 3, 'legR'));
  return { parts, palette, height: leg + bh * 1.6 };
}

/**
 * The model for an animal of this kind; `look` varies coat and markings. A
 * wild animal's lowest bit of `look` is its sex, and `male` says whether to
 * draw what marks the male of its kind: antlers, long horns, a green head.
 */
export function animalModel(kind: EntityKind, look: number, male = (look & 1) === 1): Model {
  switch (kind) {
    case 'sheep': {
      const wool = pick(['#e9e4d6', '#ddd6c4', '#efe9da', '#5a4a3a'], look, 1);
      const palette = [srgb(wool), srgb('#3a322a'), srgb('#2a241e'), srgb('#15120f')];
      const q = quadruped({ body: [9, 8, 13], legs: [2, 5, 2], head: [5, 5, 6], neck: [-1, 0], tail: [2, 3, 2] }, 0, 1, 2, 0);
      eyes(q.parts, q.headPart, 2, 1.4, 3);
      onPart(q.parts, q.headPart, 1.4, 1.4, 2.4, -3.2, 2.2, -1.2, 2);
      onPart(q.parts, q.headPart, 1.4, 1.4, 2.4, 3.2, 2.2, -1.2, 2);
      return { parts: q.parts, palette, height: q.top };
    }
    case 'cow': {
      const palette = [srgb(pick(['#e8e2d4', '#7a4a2c', '#2e2924'], look, 1)), srgb(pick(['#2e2924', '#e8e2d4', '#5a3a22'], look, 2)), srgb('#d9a89a'), srgb('#e9e0c8'), srgb('#15120f')];
      const q = quadruped({ body: [10, 10, 18], legs: [3, 8, 3], head: [6, 6, 7], neck: [-2, 0], tail: [1, 8, 1] }, 0, 0, 0, 1);
      // Patches of the second colour, a pale muzzle, horns and an udder.
      const b = q.parts[0] as Part;
      onPart(q.parts, b, 10.4, 5, 6, 0, 2, 3, 1);
      onPart(q.parts, b, 10.3, 4, 5, 0, -1.5, -5, 1);
      onPart(q.parts, q.headPart, 4.6, 3, 2, 0, -1.4, 3.6, 2);
      onPart(q.parts, q.headPart, 1, 2.2, 1, -2.6, 3.8, -2.4, 3);
      onPart(q.parts, q.headPart, 1, 2.2, 1, 2.6, 3.8, -2.4, 3);
      onPart(q.parts, b, 4, 2, 4, 0, -5.6, -4.5, 2);
      eyes(q.parts, q.headPart, 2, 1.5, 4);
      return { parts: q.parts, palette, height: q.top };
    }
    case 'chicken': {
      const m = bird(look, [4, 4.5, 6], 4, ['#efe9da', '#b9783f', '#d9c9a8', '#3a322a'], '#e0a02e', '#e0a02e');
      const head = m.parts[1] as Part;
      m.palette.push(srgb('#c22b2b'));
      onPart(m.parts, head, 0.8, 1.6, 2, 0, head.h / 2 + 0.5, 0.2, 5);
      onPart(m.parts, head, 0.8, 1.2, 0.8, 0, -1.6, head.d / 2, 5);
      return m;
    }
    case 'deer': {
      const stag = male;
      const palette = [srgb(pick(['#a6753f', '#96683a', '#b3824a'], look, 1)), srgb('#7a5530'), srgb('#efe6d2'), srgb('#d9c9a0'), srgb('#15120f')];
      const q = quadruped({ body: [7, 8, 16], legs: [2, 10, 2], head: [4, 4.5, 7], neck: [5, 1], tail: [2, 2.5, 2] }, 0, 1, 0, 2);
      const b = q.parts[0] as Part;
      // A long neck up to the head, a pale belly.
      q.parts.push(part(3.6, 8, 3.6, 0, b.py + 6, 6.5, 0, 3, 0.6, 0, 'head'));
      onPart(q.parts, b, 5.6, 1.2, 12, 0, -3.7, 0, 2);
      eyes(q.parts, q.headPart, 2.6, 1.2, 4);
      onPart(q.parts, q.headPart, 1.2, 2.6, 1.6, -2.4, 2.8, -2.4, 0);
      onPart(q.parts, q.headPart, 1.2, 2.6, 1.6, 2.4, 2.8, -2.4, 0);
      if (stag) {
        for (const s of [-1, 1]) {
          onPart(q.parts, q.headPart, 0.9, 5, 0.9, s * 1.6, 5.2, -1.8, 3);
          onPart(q.parts, q.headPart, 0.9, 0.9, 3, s * 2.2, 6.4, -0.4, 3);
          onPart(q.parts, q.headPart, 2.4, 0.9, 0.9, s * 2.8, 7.4, -1.8, 3);
        }
      }
      return { parts: q.parts, palette, height: q.top + (stag ? 4 : 0) };
    }
    case 'rabbit': {
      const palette = [srgb(pick(['#9a8468', '#8a7a6a', '#b39a78', '#6a5a4a'], look, 1)), srgb('#efe9da'), srgb('#15120f')];
      const q = quadruped({ body: [4, 4, 7], legs: [1.2, 2, 1.6], head: [3.6, 3.6, 4], neck: [0, 0], tail: [1.8, 1.8, 1.4] }, 0, 0, 0, 1);
      onPart(q.parts, q.headPart, 1, 4.4, 1, -1, 3.6, -1.2, 0);
      onPart(q.parts, q.headPart, 1, 4.4, 1, 1, 3.6, -1.2, 0);
      eyes(q.parts, q.headPart, 1.4, 0.8, 2);
      return { parts: q.parts, palette, height: q.top + 3 };
    }
    case 'fox': {
      const palette = [srgb('#c8651f'), srgb('#2a1e16'), srgb('#efe6d2'), srgb('#15120f')];
      const q = quadruped({ body: [5, 5, 12], legs: [1.6, 5, 1.6], head: [5, 4, 5], neck: [0, 0], tail: [3, 3, 8] }, 0, 1, 0, 0);
      onPart(q.parts, q.headPart, 2.2, 2, 3, 0, -1, 3.6, 2);
      onPart(q.parts, q.headPart, 1.6, 2.4, 1, -1.6, 2.8, -1.4, 1);
      onPart(q.parts, q.headPart, 1.6, 2.4, 1, 1.6, 2.8, -1.4, 1);
      const tail = q.parts[6] as Part;
      onPart(q.parts, tail, 3.2, 3.2, 2.6, 0, 0, -3.6, 2);
      onPart(q.parts, q.parts[0] as Part, 3.6, 1, 8, 0, -2.2, 0, 2);
      eyes(q.parts, q.headPart, 1.8, 0.9, 3);
      return { parts: q.parts, palette, height: q.top };
    }
    case 'wolf': {
      const palette = [srgb(pick(['#7c7a76', '#66625c', '#928e86', '#4a4640'], look, 1)), srgb('#3a3632'), srgb('#d6d2c6'), srgb('#15120f')];
      const q = quadruped({ body: [6, 7, 15], legs: [2, 8, 2], head: [6, 5, 6], neck: [1, 0], tail: [3, 3, 8] }, 0, 0, 0, 0);
      onPart(q.parts, q.headPart, 2.6, 2.4, 3.4, 0, -1.2, 4.4, 2);
      onPart(q.parts, q.headPart, 1.8, 2.6, 1, -1.9, 3.4, -1.6, 1);
      onPart(q.parts, q.headPart, 1.8, 2.6, 1, 1.9, 3.4, -1.6, 1);
      onPart(q.parts, q.parts[0] as Part, 6.3, 3, 9, 0, 2.3, -1, 1);
      eyes(q.parts, q.headPart, 2, 1.1, 3);
      return { parts: q.parts, palette, height: q.top };
    }
    case 'boar': {
      const palette = [srgb(pick(['#4a3a2e', '#3a2e26', '#5a4634'], look, 1)), srgb('#2a211b'), srgb('#e9e0c8'), srgb('#15120f')];
      const q = quadruped({ body: [8, 8, 14], legs: [2, 5, 2], head: [6, 6, 6], neck: [-2, 0], tail: [1, 3, 1] }, 0, 1, 0, 1);
      onPart(q.parts, q.headPart, 3, 3, 3, 0, -1.6, 4.4, 1);
      onPart(q.parts, q.headPart, 0.8, 2, 0.8, -1.8, -0.4, 4.6, 2);
      onPart(q.parts, q.headPart, 0.8, 2, 0.8, 1.8, -0.4, 4.6, 2);
      onPart(q.parts, q.parts[0] as Part, 2, 2, 12, 0, 4.6, 0, 1);
      eyes(q.parts, q.headPart, 2, 1.4, 3);
      return { parts: q.parts, palette, height: q.top };
    }
    case 'bear': {
      // Heavy and low-headed, with a hump of muscle over the shoulders, thick legs, a short pale muzzle and small round ears.
      // Mid browns, the legs darker: in the shade of a wood a darker coat read as black.
      const palette = [srgb(pick(['#76523a', '#86603e', '#644632', '#8a6646'], look, 1)), srgb('#4a3524'), srgb('#a4865f'), srgb('#15120f')];
      const q = quadruped({ body: [11, 11, 21], legs: [3.6, 8, 4], head: [7, 6.4, 6.5], neck: [-4, 1], tail: [2, 2, 1.5] }, 0, 1, 0, 0);
      onPart(q.parts, q.parts[0] as Part, 10, 3, 7, 0, 6.4, 5.5, 0);
      onPart(q.parts, q.headPart, 4, 3.4, 3.6, 0, -1.2, 4.6, 2);
      onPart(q.parts, q.headPart, 1.6, 1, 1, 0, -0.2, 6.5, 3);
      onPart(q.parts, q.headPart, 2, 2, 1.2, -2.8, 3.6, -1.2, 0);
      onPart(q.parts, q.headPart, 2, 2, 1.2, 2.8, 3.6, -1.2, 0);
      eyes(q.parts, q.headPart, 2.2, 1, 3);
      return { parts: q.parts, palette, height: q.top + 2 };
    }
    case 'songbird':
      return bird(look, [2.4, 2.4, 3.6], 3, ['#b5562a', '#3e6fb0', '#d9b23a', '#6b5a48', '#8aa04a'], '#3a3028', '#5a4a3a');
    case 'crow':
      return bird(look, [3, 3.2, 5.4], 5, ['#1a1a1e', '#23232a'], '#2a2a2e', '#2a2a2e');
    case 'gull':
      return bird(look, [3, 3, 6], 7, ['#f2f2ee', '#c9ccd2'], '#e0a02e', '#d98a3a');
    case 'duck': {
      const drake = male;
      const m = bird(look, [4.4, 3.6, 7], 5, drake ? ['#8a7a6a', '#8a7a6a'] : ['#8a6a48', '#8a6a48'], '#d9a02e', '#d98a3a');
      m.palette[1] = srgb(drake ? '#1f6a3f' : '#7a5a3a');
      return m;
    }
    case 'squirrel': {
      const palette = [srgb(pick(['#8f5e40', '#80543a', '#75523e', '#996a48'], look, 1)), srgb('#efe0c8'), srgb('#15120f')];
      const q = quadruped({ body: [3, 3, 6], legs: [1, 1.6, 1.2], head: [3, 3, 3.2], neck: [0.4, 0], tail: [0.1, 0.1, 0.1] }, 0, 0, 0, 0);
      const b = q.parts[0] as Part;
      // A pale belly, tufted ears, and the tail: a plume as long as the body, carried up over the back.
      onPart(q.parts, b, 2.2, 0.8, 4.6, 0, -1.3, 0, 1);
      onPart(q.parts, q.headPart, 0.8, 1.6, 0.8, -1, 2.1, -0.9, 0);
      onPart(q.parts, q.headPart, 0.8, 1.6, 0.8, 1, 2.1, -0.9, 0);
      eyes(q.parts, q.headPart, 1.2, 0.5, 2);
      q.parts.push(part(2.4, 5.2, 2.4, 0, b.py + 2.4, -3, 0, 2.3, -1, 0, 'tail'));
      q.parts.push(part(2.4, 2.2, 3, 0, b.py + 2.4, -3, 0, 5.2, 0.5, 0, 'tail'));
      return { parts: q.parts, palette, height: q.top + 2 };
    }
    case 'ibex': {
      const billy = male;
      const palette = [srgb(pick(['#8c7a62', '#7d6c56', '#9a8a70'], look, 1)), srgb('#4a3f33'), srgb('#d9cdb4'), srgb('#6b5a44'), srgb('#15120f')];
      const q = quadruped({ body: [7, 8, 14], legs: [2, 8, 2], head: [4.5, 5, 6.5], neck: [2, 0.5], tail: [1.6, 2.5, 1.6] }, 0, 1, 0, 1);
      onPart(q.parts, q.parts[0] as Part, 5.6, 1.2, 10, 0, -3.7, 0, 2);
      eyes(q.parts, q.headPart, 2.6, 1.2, 4);
      for (const s of [-1, 1]) {
        // Horns that go up and sweep back over the neck: long and heavy on a billy, a short pair on a nanny.
        onPart(q.parts, q.headPart, 1.3, billy ? 5 : 2.6, 1.5, s * 1.4, billy ? 5 : 3.8, -1.6, 3);
        if (billy) {
          onPart(q.parts, q.headPart, 1.3, 1.5, 5.5, s * 1.4, 7.5, -4.6, 3);
          onPart(q.parts, q.headPart, 1.3, 4, 1.4, s * 1.4, 6, -7.6, 3);
        }
      }
      if (billy) onPart(q.parts, q.headPart, 1, 2.2, 1, 0, -3.4, 2, 1);
      return { parts: q.parts, palette, height: q.top + (billy ? 6 : 2.5) };
    }
    case 'heron': {
      // Long legs, a long neck held upright, a long bill: grey above, white at the neck, dark at the wing tips and behind the eye.
      const palette = [srgb(pick(['#8e9aa6', '#8792a0'], look, 1)), srgb('#eef0ee'), srgb('#e0b040'), srgb('#6a6a4a'), srgb('#3a3d42'), srgb('#15120f'), srgb('#74808c')];
      const leg = 6.5;
      const parts: Part[] = [];
      parts.push(part(3.4, 3.6, 7, 0, leg, 0, 0, 1.8, 0, 0, 'body'));
      // The wings are modelled spread, each longer than the body: the pose folds them back along the flank
      // when the bird is down, where they reach the tip of the tail and their dark ends lie over it.
      for (const s of [-1, 1]) {
        const ch = s < 0 ? 'wingL' : 'wingR';
        const wing = (w: number, d: number, out: number, color: number): void => {
          parts.push(part(w, 0.6, d, s * 1.6, leg + 2, 2.4, s * (out + w / 2), 0.5, -0.6, color, ch));
        };
        wing(5.5, 4.2, 0, 6);
        wing(2.3, 4, 5.5, 6);
        wing(1.4, 3.6, 7.8, 4);
      }
      parts.push(part(2.6, 0.6, 3.4, 0, leg + 3, -3.5, 0, 0, -1.6, 0, 'tail'));
      parts.push(part(0.6, leg, 0.6, -0.9, leg, 0, 0, -leg / 2, 0, 3, 'legL'));
      parts.push(part(0.6, leg, 0.6, 0.9, leg, 0, 0, -leg / 2, 0, 3, 'legR'));
      // The neck turns at the shoulders, and the head at the top of the neck: hung on it, so that the
      // neck can lie back along the body in flight and the bill still point the way the bird is going.
      const neck = part(1.4, 3.6, 1.4, 0, leg + 3.2, 3, 0, 1.6, 0.7, 1, 'neck');
      parts.push(neck);
      parts.push(part(1.3, 3.2, 1.3, 0, leg + 3.2, 3, 0, 4.8, 0.1, 1, 'neck'));
      const head = (w: number, h: number, d: number, oy: number, oz: number, color: number): void => {
        parts.push(part(w, h, d, 0, leg + 9.6, 3.3, 0, oy, oz, color, 'head', neck));
      };
      head(2, 1.9, 3, 0.8, 0.6, 1);
      head(0.7, 0.7, 4, 0.6, 4, 2);
      head(0.6, 0.6, 2.6, 1.6, -1.8, 4);
      head(2.1, 0.6, 0.6, 1.1, 1.1, 5);
      return { parts, palette, height: leg + 12 };
    }
    case 'goose': {
      // A grey goose: grey-brown, the head and neck a shade darker, the back darker still and the belly pale, white under
      // the tail, an orange bill and pink legs; the neck thick and held up, the wings long and broad with dark grey ends.
      const palette = [
        srgb(pick(['#8a8478', '#837c70', '#918a7d'], look, 1)), srgb('#6e6558'), srgb('#d6d0c2'), srgb('#f0eee8'), srgb('#e8894a'),
        srgb('#e3a28e'), srgb('#5c5852'), srgb('#15120f'), srgb('#b8b4ac'), srgb('#766e62'),
      ];
      const leg = 2.6;
      const parts: Part[] = [];
      const body = part(5, 4.4, 9.4, 0, leg, 0, 0, 2.2, 0, 0, 'body');
      parts.push(body);
      // The pale belly, the darker back, the white under the tail.
      onPart(parts, body, 4.6, 0.4, 7.6, 0, -2.15, 0.3, 2);
      onPart(parts, body, 4.2, 0.4, 6.4, 0, 2.15, -0.8, 1);
      onPart(parts, body, 3.4, 1.8, 1.2, 0, -0.9, -4.6, 3);
      raptorWings(parts, [2.3, leg + 1.8, 2.6], [4.4, 3.4, 2.4], [3.4, 3.2, 2.6], 1, 8, 6);
      parts.push(part(3.4, 0.7, 2.6, 0, leg + 3.4, -4.4, 0, 0, -1.2, 0, 'tail'));
      parts.push(part(3.5, 0.75, 0.5, 0, leg + 3.4, -4.4, 0, 0, -2.5, 3, 'tail'));
      for (const s of [-1, 1]) {
        const ch = s < 0 ? 'legL' : 'legR';
        parts.push(part(0.8, leg, 0.8, s * 1.1, leg, 0.4, 0, -leg / 2, 0, 5, ch));
        // Webbed feet, wider than the leg and reaching forward.
        parts.push(part(1.6, 0.35, 1.8, s * 1.1, leg, 0.4, 0, -leg + 0.17, 0.5, 5, ch));
      }
      // The neck turns at the shoulders, and the head at the top of the neck, hung on it.
      const neck = part(1.9, 5.4, 1.9, 0, leg + 3.6, 3.6, 0, 2.5, 0.5, 9, 'neck');
      parts.push(neck);
      const head = (w: number, h: number, d: number, oy: number, oz: number, color: number): void => {
        parts.push(part(w, h, d, 0, leg + 8.8, 4.1, 0, oy, oz, color, 'head', neck));
      };
      head(2.1, 2.1, 3, 0.6, 0.7, 9);
      head(1.1, 0.9, 2, 0.35, 3, 4);
      head(0.7, 0.5, 0.5, 0.45, 4.05, 3);
      head(2.2, 0.5, 0.5, 1, 1.5, 7);
      return { parts, palette, height: leg + 11 };
    }
    case 'hawk': {
      // Brown above and pale below, barred across the breast, a hooked dark bill over a yellow cere, yellow legs,
      // and the wings broad and long, pale underneath with dark fingered tips: how one looks soaring overhead.
      const palette = [
        srgb(pick(['#6e4c34', '#5f4330', '#7d5a3c', '#54402e'], look, 1)), srgb(pick(['#e2d3b2', '#d8c4a0', '#e8dcc0'], look, 2)),
        srgb('#2a2420'), srgb('#d9b23a'), srgb('#15120f'), srgb('#4a3424'), srgb('#2a201a'), srgb('#8a6a4a'),
      ];
      const leg = 2.6;
      const parts: Part[] = [];
      const body = part(3.8, 3.6, 6.4, 0, leg, 0, 0, 1.8, 0, 0, 'body');
      parts.push(body);
      // The pale breast and underside, barred dark across.
      onPart(parts, body, 3.5, 0.4, 5.8, 0, -1.75, 0.2, 1);
      onPart(parts, body, 3.1, 2.2, 0.4, 0, -0.6, 3.15, 1);
      for (const z of [-1.6, -0.2, 1.2, 2.5]) onPart(parts, body, 3.6, 0.45, 0.5, 0, -1.75, z, 5);
      // The shoulders sit low enough that the wings, folded, lie along the flanks and not up over the back.
      raptorWings(parts, [1.7, leg + 1.6, 1.6], [4, 3, 1.4], [4.2, 3.8, 3], 5, 1, 6);
      parts.push(part(3.2, 0.5, 4.2, 0, leg + 2.4, -3, 0, 0, -2.1, 7, 'tail'));
      parts.push(part(3.3, 0.55, 0.8, 0, leg + 2.4, -3, 0, 0, -3.5, 5, 'tail'));
      for (const s of [-1, 1]) {
        const ch = s < 0 ? 'legL' : 'legR';
        parts.push(part(0.6, leg, 0.6, s * 0.8, leg, 0.6, 0, -leg / 2, 0, 3, ch));
        // Feathered thighs over the top of the leg, and dark talons under it.
        parts.push(part(1.3, 1.3, 1.5, s * 0.8, leg, 0.6, 0, -0.2, 0, 0, ch));
        parts.push(part(1, 0.4, 1.4, s * 0.8, leg, 0.6, 0, -leg + 0.2, 0.3, 2, ch));
      }
      const head = part(2.5, 2.6, 2.9, 0, leg + 3, 2.8, 0, 1, 1, 0, 'head');
      parts.push(head);
      // A dark brow over the eyes, a pale throat, the yellow cere and the hooked bill.
      onPart(parts, head, 2.7, 0.5, 2.1, 0, 1.2, 0.45, 5);
      eyes(parts, head, 1, 0.45, 4);
      onPart(parts, head, 1.7, 0.4, 1.4, 0, -1.2, 0.8, 1);
      onPart(parts, head, 1.1, 0.55, 0.5, 0, 0.15, head.d / 2 + 0.15, 3);
      onPart(parts, head, 0.9, 0.9, 1, 0, -0.3, head.d / 2 + 0.55, 2);
      onPart(parts, head, 0.7, 0.8, 0.55, 0, -0.85, head.d / 2 + 0.85, 2);
      return { parts, palette, height: leg + 7 };
    }
    case 'owl': {
      // Round and big-headed, tawny and mottled, a pale disc for a face with two large dark eyes in it and a
      // small pale bill; broad rounded wings, buff underneath, barred dark at the ends.
      const palette = [
        srgb(pick(['#8a5a34', '#7a5230', '#6e5e4e', '#94643c'], look, 1)), srgb('#c8a880'), srgb('#d8c4a0'), srgb('#0f0c0a'),
        srgb('#c9b27a'), srgb('#4a3020'),
      ];
      const leg = 1.8;
      const parts: Part[] = [];
      const body = part(4.2, 4, 5.2, 0, leg, 0, 0, 2, 0, 0, 'body');
      parts.push(body);
      onPart(parts, body, 3.6, 0.4, 4.2, 0, -1.95, 0.4, 2);
      for (const x of [-0.9, 0.3, 1.2]) onPart(parts, body, 0.45, 0.45, 2.4, x, -1.95, 0.6 + x * 0.3, 5);
      raptorWings(parts, [1.9, leg + 1.8, 1.4], [3, 2.2, 1], [4, 3.6, 2.8], 0, 2, 5);
      parts.push(part(3, 0.5, 2.4, 0, leg + 2.4, -2.4, 0, 0, -1.2, 0, 'tail'));
      parts.push(part(3.1, 0.55, 0.5, 0, leg + 2.4, -2.4, 0, 0, -2.1, 5, 'tail'));
      for (const s of [-1, 1]) {
        const ch = s < 0 ? 'legL' : 'legR';
        parts.push(part(1, leg, 1, s * 0.9, leg, 0.6, 0, -leg / 2, 0, 2, ch));
        parts.push(part(1, 0.4, 1.3, s * 0.9, leg, 0.6, 0, -leg + 0.2, 0.3, 5, ch));
      }
      const head = part(4, 3.6, 3.4, 0, leg + 3.2, 2, 0, 1.6, 1.4, 0, 'head');
      parts.push(head);
      // The face: a pale disc, the eyes in it, the bill between them, and a darker rim round the disc.
      onPart(parts, head, 3.6, 3.2, 0.3, 0, -0.1, head.d / 2 + 0.05, 5);
      onPart(parts, head, 3.2, 2.8, 0.4, 0, -0.1, head.d / 2 + 0.1, 1);
      for (const s of [-1, 1]) onPart(parts, head, 1, 1, 0.4, s * 0.8, 0.3, head.d / 2 + 0.3, 3);
      onPart(parts, head, 0.5, 0.9, 0.5, 0, -0.5, head.d / 2 + 0.35, 4);
      return { parts, palette, height: leg + 8 };
    }
    case 'seal': {
      // A seal hauled out: a long round-backed body lying on its belly, grey or grey-brown with darker spots and a
      // paler belly; a round head with big dark eyes on a short neck and a short muzzle; small fore flippers at the
      // sides, and the hind flippers held together behind like a tail.
      const palette = [
        srgb(pick(['#7d7a72', '#8b867b', '#6d6a64', '#959082', '#76706a'], look, 1)), srgb('#b9b3a5'), srgb('#46423c'), srgb('#4f4b45'),
        srgb('#15120f'), srgb(pick(['#706d66', '#7e796e', '#625f59', '#878275', '#6a645e'], look, 1)),
      ];
      const parts: Part[] = [];
      const body = part(7.6, 6, 12, 0, 0, 0, 0, 3, 0, 0, 'body');
      parts.push(body);
      // The shoulders, narrowing to the neck; the paler belly; the spots, scattered over the back and flanks by its looks.
      onPart(parts, body, 6.6, 5.4, 3, 0, -0.2, 7, 0);
      onPart(parts, body, 6.4, 0.4, 10.5, 0, -2.85, 0.4, 1);
      for (let i = 0; i < 9; i++) {
        const u = hash32((look * 977 + i * 131) >>> 0);
        const z = ((u & 255) / 255 - 0.5) * 10.5;
        const side = i % 3;
        if (side === 0) onPart(parts, body, 1.1 + ((u >> 8) & 1) * 0.5, 0.3, 1 + ((u >> 9) & 1) * 0.6, (((u >> 10) & 255) / 255 - 0.5) * 5, 3.05, z, 2);
        else onPart(parts, body, 0.3, 0.9 + ((u >> 8) & 1) * 0.4, 1.1, (side === 1 ? -1 : 1) * 3.85, 0.4 + ((u >> 10) & 3) * 0.5, z, 2);
      }
      // The hips taper back into the hind flippers, which turn together at the hips as a fish's tail does.
      parts.push(part(5.6, 4.4, 4, 0, 2.6, -5.5, 0, -0.1, -1.6, 5, 'tail'));
      for (const s of [-1, 1]) parts.push(part(2.2, 0.8, 3.4, 0, 2.6, -5.5, s * 1.1, -1.2, -5, 3, 'tail'));
      // The fore flippers hang from the shoulders, swept back along the flanks.
      parts.push(part(0.8, 2.6, 2, -3.9, 2.4, 4.6, -0.2, -1.2, 0, 3, 'legFL'));
      parts.push(part(0.8, 2.6, 2, 3.9, 2.4, 4.6, 0.2, -1.2, 0, 3, 'legFR'));
      // The head turns at the top of the neck: round, with a short muzzle, a dark nose and the eyes set wide and forward.
      const head = part(5, 4.6, 4.6, 0, 3.8, 8.4, 0, 0.6, 2, 5, 'head');
      parts.push(head);
      onPart(parts, head, 3.2, 2.4, 2.2, 0, -0.6, 3.2, 5);
      onPart(parts, head, 1.5, 0.8, 0.4, 0, -0.1, 4.4, 4);
      eyes(parts, head, 1.4, 0.7, 4);
      return { parts, palette, height: 7 };
    }
    case 'fish': {
      const palette = [srgb(pick(['#8fa6b0', '#6f8f9a', '#a8a070', '#7a9a8a'], look, 1)), srgb('#d8dde0'), srgb('#15120f')];
      const parts: Part[] = [];
      parts.push(part(1.6, 3.4, 6.5, 0, 2, 0, 0, 0, 0, 0, 'body'));
      parts.push(part(1.3, 1.2, 5.5, 0, 2, 0, 0, -1.4, 0, 1, 'body'));
      parts.push(part(0.5, 3.6, 2.6, 0, 2, -3.2, 0, 0, -1.4, 0, 'tail'));
      parts.push(part(0.5, 1.4, 2.4, 0, 2, 0, 0, 2.2, -0.4, 0, 'body'));
      parts.push(part(1.8, 0.9, 0.9, 0, 2, 0, 0, 0.5, 2.2, 2, 'body'));
      return { parts, palette, height: 4 };
    }
    default:
      return animalModel('sheep', look, male);
  }
}
