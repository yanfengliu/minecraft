// Procedural animation: for a creature's kind, what it is doing and how long it
// has been doing it, the angle of each joint and how the whole body sits.

import type { AnimState, EntityKind } from '../../sim/api';
import type { Channel } from './models';

export const CHANNELS: readonly Channel[] = [
  'none', 'body', 'head', 'neck', 'tail', 'armL', 'armR', 'legL', 'legR', 'legFL', 'legFR', 'legBL', 'legBR', 'wingL', 'wingR',
];
export const CHANNEL_INDEX = new Map<Channel, number>(CHANNELS.map((c, i) => [c, i]));

export interface Pose {
  /** Euler angles (x, y, z) per channel, in CHANNELS order. */
  rot: Float32Array;
  /**
   * Whole-body adjustments: raise and slide forward, then tip back, roll over and turn (radians).
   * `lift` and `shift` are in the model's own metres, those of a creature of scale 1, like the sizes
   * of its boxes: whoever places the creature scales them with it, so that a child sits on a stool
   * and lies on a bed as an adult does and not half a metre lower or further along.
   */
  lift: number;
  shift: number;
  pitch: number;
  roll: number;
  turn: number;
}

export function makePose(): Pose {
  return { rot: new Float32Array(CHANNELS.length * 3), lift: 0, shift: 0, pitch: 0, roll: 0, turn: 0 };
}

const BIRDS = new Set<EntityKind>(['songbird', 'crow', 'gull', 'duck', 'chicken', 'heron']);
const I = (c: Channel): number => (CHANNEL_INDEX.get(c) as number) * 3;
const HEAD = I('head');
const NECK = I('neck');
const TAIL = I('tail');
const BODY = I('body');
const ARM_L = I('armL');
const ARM_R = I('armR');
const LEG_L = I('legL');
const LEG_R = I('legR');
const LEG_FL = I('legFL');
const LEG_FR = I('legFR');
const LEG_BL = I('legBL');
const LEG_BR = I('legBR');
const WING_L = I('wingL');
const WING_R = I('wingR');

/**
 * Turn a head held on a body that the pose has tipped nose up by `tip`, so
 * that in the world it is turned `yaw` about the upright and nodded `nod`
 * forward. The part's turn is x first, then y, then z, about the body's own
 * axes; a turn about the body's y on a tipped body would swing the face up
 * and down, so the wanted turn is worked out whole and taken apart again.
 */
function headOnTipped(r: Float32Array, at: number, tip: number, yaw: number, nod: number): void {
  // H = Rx(tip) * Ry(yaw) * Rx(nod), row by row.
  const ct = Math.cos(tip), st = Math.sin(tip);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cn = Math.cos(nod), sn = Math.sin(nod);
  // Ry(yaw) * Rx(nod), the entries that are needed: its first column and its bottom two rows.
  const a0 = cy;
  const a4 = cn, a5 = -sn;
  const a6 = -sy, a7 = cy * sn, a8 = cy * cn;
  // Rx(tip) * that.
  const h0 = a0;
  const h3 = -st * a6;
  const h6 = ct * a6;
  const h7 = st * a4 + ct * a7;
  const h8 = st * a5 + ct * a8;
  r[at + 1] = Math.asin(Math.max(-1, Math.min(1, -h6)));
  r[at] = Math.atan2(h7, h8);
  r[at + 2] = Math.atan2(h3, h0);
}

/**
 * Fill `out` for one creature. `t` is its animation clock in seconds, `seed`
 * staggers idle motion between individuals, `legs` is the model's leg length
 * and `girth` half the width of its body, both in metres at scale 1. A body
 * rolled onto its side is lifted by its girth, so that it lies on the ground
 * and not half in it.
 */
export function computePose(kind: EntityKind, anim: AnimState, t: number, seed: number, legs: number, girth: number, out: Pose): void {
  const r = out.rot;
  r.fill(0);
  out.lift = out.shift = out.pitch = out.roll = out.turn = 0;
  const s = Math.sin;
  // The golden angle: creatures with neighbouring ids, such as a pair that took wing together, come out of step.
  const phase = seed * 2.39996;

  if (kind === 'villager' || kind === 'child') {
    switch (anim) {
      case 'walk':
      case 'run': {
        const k = anim === 'run' ? 12.5 : 8.5;
        const a = anim === 'run' ? 0.95 : 0.62;
        r[LEG_L] = s(t * k) * a;
        r[LEG_R] = -s(t * k) * a;
        r[ARM_L] = -s(t * k) * a * 0.8;
        r[ARM_R] = s(t * k) * a * 0.8;
        out.lift = Math.abs(s(t * k)) * 0.03;
        r[BODY] = anim === 'run' ? 0.12 : 0.03;
        break;
      }
      case 'work':
        // A swing of the tool arm: up, then down hard.
        r[ARM_R] = -1.5 + Math.pow(Math.abs(s(t * 4.2)), 0.6) * 1.3;
        r[ARM_L] = -0.5 + s(t * 4.2) * 0.12;
        r[BODY] = 0.12 + s(t * 4.2) * 0.05;
        r[HEAD] = 0.15;
        break;
      case 'eat':
        r[ARM_R] = -1.9 + s(t * 5) * 0.22;
        r[HEAD] = 0.12 + s(t * 5) * 0.05;
        break;
      case 'talk':
        r[HEAD + 1] = s(t * 1.9 + phase) * 0.22;
        r[HEAD] = s(t * 3.1) * 0.07;
        r[ARM_R] = -0.7 + s(t * 3.7 + phase) * 0.35;
        r[ARM_L] = -0.15 + s(t * 2.3) * 0.1;
        break;
      case 'sit':
        r[LEG_L] = -1.5;
        r[LEG_R] = -1.5;
        r[ARM_L] = -0.35;
        r[ARM_R] = -0.35 + s(t * 0.9 + phase) * 0.05;
        r[HEAD + 1] = s(t * 0.5 + phase) * 0.3;
        out.lift = -0.5;
        break;
      case 'sleep':
        // Flat on the back, lying from where the feet are toward where the sleeper faces: the village
        // puts the feet near the foot of the bed and the heading toward the pillow. Tipping back lays
        // the head behind the feet, so the body is turned about first.
        out.turn = Math.PI;
        out.pitch = -Math.PI / 2;
        out.lift = 0.17;
        r[ARM_L + 2] = 0.08;
        r[ARM_R + 2] = -0.08;
        break;
      case 'dead':
        out.roll = Math.PI / 2;
        out.lift = 0.2;
        break;
      default:
        r[ARM_L] = s(t * 1.3 + phase) * 0.04;
        r[ARM_R] = -s(t * 1.3 + phase) * 0.04;
        r[HEAD + 1] = s(t * 0.45 + phase) * 0.28;
        out.lift = s(t * 1.6 + phase) * 0.004;
    }
    return;
  }

  if (kind === 'fish') {
    const k = anim === 'idle' ? 5 : 11;
    r[TAIL + 1] = s(t * k + phase) * 0.7;
    out.turn = s(t * k + phase + 1.2) * 0.14;
    if (anim === 'dead') out.roll = Math.PI / 2;
    return;
  }

  if (kind === 'heron') {
    // A heron does everything slowly but strike. Its wings are modelled spread: down, they lie back along the body.
    r[WING_L + 1] = -Math.PI / 2;
    r[WING_L + 2] = Math.PI / 2;
    r[WING_R + 1] = Math.PI / 2;
    r[WING_R + 2] = -Math.PI / 2;
    switch (anim) {
      case 'fly':
      case 'glide': {
        const flap = anim === 'fly' ? s(t * 5.5 + phase) * 0.6 - 0.05 : 0.12 + s(t * 1.4 + phase) * 0.05;
        r[WING_L + 1] = 0;
        r[WING_L + 2] = -flap;
        r[WING_R + 1] = 0;
        r[WING_R + 2] = flap;
        // The neck folded back onto the shoulders with the bill level, the legs trailing out behind.
        r[NECK] = -1.2;
        r[HEAD] = 1.15;
        r[LEG_L] = 1.45;
        r[LEG_R] = 1.45;
        break;
      }
      case 'eat': {
        // The strike: the whole bird tips, the neck goes out and down, and the bill comes into line with it.
        const reach = 0.5 + 0.5 * s(t * 2.6);
        out.pitch = 0.3;
        r[NECK] = 0.55 + reach * 0.9;
        r[HEAD] = -0.2 - reach * 0.5;
        break;
      }
      case 'sleep':
        // Hunched, the neck drawn down and the bill on the breast.
        r[NECK] = -0.7;
        r[HEAD] = 1.1;
        break;
      case 'dead':
        out.roll = Math.PI / 2;
        out.lift = girth;
        break;
      case 'walk':
      case 'run': {
        // A slow stalk, the head held still over each step and then brought forward.
        const step = s(t * 4);
        r[LEG_L] = step * 0.5;
        r[LEG_R] = -step * 0.5;
        r[NECK] = 0.12 + Math.abs(step) * 0.1;
        r[HEAD] = -0.12 - Math.abs(step) * 0.1;
        break;
      }
      default:
        r[NECK + 1] = s(t * 0.3 + phase) * 0.3;
        r[NECK] = s(t * 0.17 + phase) * 0.05;
    }
    return;
  }

  if (kind === 'hawk' || kind === 'owl') {
    // Modelled in flight, wings spread. Down, it sits up on its perch with its wings folded along its back
    // and its tail hanging under it, its feet where it stands and its face to the front.
    const owl = kind === 'owl';
    const fold = (): void => {
      r[WING_L + 1] = -Math.PI / 2;
      r[WING_L + 2] = Math.PI / 2;
      r[WING_R + 1] = Math.PI / 2;
      r[WING_R + 2] = -Math.PI / 2;
    };
    const sitUp = (tip: number, yaw: number, nod: number): void => {
      out.pitch = -tip;
      r[LEG_L] = tip;
      r[LEG_R] = tip;
      // Tipped about its feet, the hips go back and down; the feet are brought back under them.
      out.lift = legs * (1 - Math.cos(tip));
      out.shift = legs * Math.sin(tip);
      headOnTipped(r, HEAD, tip, yaw, nod);
    };
    switch (anim) {
      case 'fly':
      case 'glide': {
        // Slow deep beats, or held out still and a little raised when it soars.
        const flap = anim === 'fly' ? s(t * (owl ? 6.5 : 5.5) + phase) * 0.55 - 0.05 : 0.1 + s(t * 1.1 + phase) * 0.04;
        r[WING_L + 2] = -flap;
        r[WING_R + 2] = flap;
        r[LEG_L] = 1.35;
        r[LEG_R] = 1.35;
        r[HEAD] = 0.15;
        break;
      }
      case 'run':
        // The stoop: wings drawn back half closed, head down, the whole bird tipped toward what it is dropping on.
        r[WING_L + 1] = -0.9;
        r[WING_L + 2] = 0.35;
        r[WING_R + 1] = 0.9;
        r[WING_R + 2] = -0.35;
        r[LEG_L] = 0.6;
        r[LEG_R] = 0.6;
        out.pitch = 0.5;
        break;
      case 'eat': {
        // Mantled over what it caught, low, tearing at it.
        fold();
        r[WING_L + 2] = Math.PI / 2 - 0.45;
        r[WING_R + 2] = -Math.PI / 2 + 0.45;
        sitUp(0.35, 0, 0.75 + Math.abs(s(t * 3.2 + phase)) * 0.45);
        break;
      }
      case 'sleep':
        // Hunched on the perch, the head sunk.
        fold();
        sitUp(owl ? 1.2 : 0.95, 0, 0.45);
        out.lift -= legs * 0.3;
        break;
      case 'dead':
        fold();
        out.roll = Math.PI / 2;
        out.lift = girth;
        break;
      case 'walk':
        fold();
        sitUp(0.55, 0, 0.2);
        r[LEG_L] += s(t * 8) * 0.4;
        r[LEG_R] -= s(t * 8) * 0.4;
        break;
      default: {
        fold();
        // A hawk looks about in short turns of the head; an owl turns its whole face slowly round, and far.
        const yaw = owl ? s(t * 0.3 + phase) * 1.25 + s(t * 0.71 + phase * 2) * 0.25 : (Math.floor(t * 0.6 + phase) % 3 - 1) * 0.55;
        sitUp(owl ? 1.2 : 0.95, yaw, owl ? s(t * 0.47 + phase) * 0.12 : 0.05);
        r[TAIL] = s(t * 0.9 + phase) * 0.04;
      }
    }
    return;
  }

  if (BIRDS.has(kind)) {
    switch (anim) {
      case 'fly':
      case 'glide': {
        const flap = anim === 'fly' ? s(t * (kind === 'gull' || kind === 'crow' ? 9 : 22) + phase) * 0.75 : s(t * 1.7 + phase) * 0.08;
        r[WING_L + 2] = -(Math.PI / 2 + flap);
        r[WING_R + 2] = Math.PI / 2 + flap;
        r[LEG_L] = 1.2;
        r[LEG_R] = 1.2;
        r[TAIL] = -0.2;
        out.pitch = anim === 'fly' ? -0.12 : 0;
        break;
      }
      case 'walk':
      case 'run':
        r[LEG_L] = s(t * 14) * 0.7;
        r[LEG_R] = -s(t * 14) * 0.7;
        r[HEAD] = s(t * 14) * 0.15;
        if (anim === 'run') { r[WING_L + 2] = -0.5 - Math.abs(s(t * 18)) * 0.5; r[WING_R + 2] = 0.5 + Math.abs(s(t * 18)) * 0.5; }
        break;
      case 'eat':
        r[HEAD] = 0.5 + Math.abs(s(t * 6 + phase)) * 0.8;
        break;
      case 'swim':
        r[LEG_L] = 1.3;
        r[LEG_R] = 1.3;
        out.lift = -0.1 + s(t * 2 + phase) * 0.012;
        r[TAIL + 1] = s(t * 3) * 0.15;
        break;
      case 'sleep':
        r[HEAD + 1] = 2.5;
        r[LEG_L] = 1.2;
        r[LEG_R] = 1.2;
        out.lift = -legs * 0.8;
        break;
      case 'dead':
        out.roll = Math.PI / 2;
        out.lift = girth;
        break;
      default:
        // Birds look about in quick jerks.
        r[HEAD + 1] = (Math.floor(t * 1.3 + phase) % 3 - 1) * 0.5;
        r[TAIL] = s(t * 2.1 + phase) * 0.08;
    }
    return;
  }

  if (kind === 'bear' && anim === 'work') {
    // Fishing at the water's edge: head down over the water, a forepaw raised and brought down.
    r[HEAD] = 0.8;
    r[LEG_FR] = -0.5 - Math.max(0, s(t * 4 + phase)) * 1.1;
    r[LEG_FL] = 0.15;
    return;
  }
  if (kind === 'bear' && (anim === 'sit' || anim === 'sleep')) {
    // Folded down on its belly: asleep with its head low, or lying with it up and looking about, resting or roused in
    // its den. Its folded legs are thick: it lies higher on them than other beasts do.
    r[LEG_FL] = r[LEG_FR] = -1.45;
    r[LEG_BL] = r[LEG_BR] = 1.45;
    if (anim === 'sit') {
      r[HEAD] = -0.2;
      r[HEAD + 1] = s(t * 0.3 + phase) * 0.45;
    } else r[HEAD] = 0.55;
    out.lift = -legs * 0.68;
    return;
  }

  // Four legs.
  switch (anim) {
    case 'climb':
    case 'descend': {
      // On a trunk: nose up going up, nose down coming down, belly to the bark either way, all four feet scrabbling.
      out.pitch = anim === 'climb' ? -Math.PI / 2 : Math.PI / 2;
      const k = 22;
      r[LEG_FL] = r[LEG_BR] = s(t * k) * 0.6;
      r[LEG_FR] = r[LEG_BL] = -s(t * k) * 0.6;
      r[TAIL] = anim === 'climb' ? 0.9 : -0.3;
      break;
    }
    case 'walk':
    case 'run': {
      const k = anim === 'run' ? 13 : 7.5;
      const a = anim === 'run' ? 0.95 : 0.55;
      r[LEG_FL] = s(t * k) * a;
      r[LEG_BR] = s(t * k) * a;
      r[LEG_FR] = -s(t * k) * a;
      r[LEG_BL] = -s(t * k) * a;
      r[HEAD] = s(t * k * 2) * 0.03;
      r[TAIL + 1] = s(t * k * 0.5) * 0.25;
      if (anim === 'run') {
        out.pitch = s(t * k) * 0.06;
        out.lift = Math.abs(s(t * k)) * 0.07;
      }
      break;
    }
    case 'eat':
      if (kind === 'squirrel') {
        // Sat up on its haunches with what it has found held to its mouth.
        out.pitch = -0.85;
        out.lift = 0.1;
        r[LEG_FL] = r[LEG_FR] = -1.1 + s(t * 9 + phase) * 0.1;
        r[LEG_BL] = r[LEG_BR] = 0.85;
        r[HEAD] = 0.75 + s(t * 9 + phase) * 0.07;
        r[TAIL] = 0.5;
        break;
      }
      r[HEAD] = 0.95 + s(t * 5 + phase) * 0.08;
      r[TAIL + 1] = s(t * 1.7 + phase) * 0.3;
      break;
    case 'sleep':
      // Folded down on the belly, head low.
      r[LEG_FL] = r[LEG_FR] = -1.45;
      r[LEG_BL] = r[LEG_BR] = 1.45;
      r[HEAD] = 0.55;
      out.lift = -legs * 0.82;
      break;
    case 'dead':
      out.roll = Math.PI / 2;
      out.lift = girth;
      break;
    case 'swim':
      r[LEG_FL] = s(t * 6) * 0.6;
      r[LEG_FR] = -s(t * 6) * 0.6;
      r[LEG_BL] = -s(t * 6) * 0.6;
      r[LEG_BR] = s(t * 6) * 0.6;
      out.lift = -legs * 0.9;
      break;
    default:
      r[HEAD + 1] = s(t * 0.4 + phase) * 0.35;
      r[HEAD] = s(t * 0.23 + phase) * 0.06;
      r[TAIL + 1] = s(t * 2.2 + phase) * 0.3;
  }
}
