// Poses for the kinds that live between the land and the water: the goose,
// which grazes the fields by day and sleeps out on the lake, and the seal,
// which hauls out on the beach and fishes the sea.

import type { AnimState } from '../../sim/api';
import { type Pose, at } from './channels';

const HEAD = at('head');
const NECK = at('neck');
const TAIL = at('tail');
const LEG_L = at('legL');
const LEG_R = at('legR');
const WING_L = at('wingL');
const WING_R = at('wingR');
const FLIPPER_L = at('legFL');
const FLIPPER_R = at('legFR');

/**
 * A goose. Its wings are modelled spread, as a heron's are: down, they lie
 * back along its flanks. Its neck turns at the shoulders and its head at the
 * top of the neck, so that it can graze with its bill on the ground, stand
 * with its head high to look about, and fly with neck and bill stretched out
 * level ahead of it. 'work' is how it walks as it grazes, stepping on to the
 * next tuft with its bill kept down in the grass.
 */
export function goosePose(anim: AnimState, t: number, phase: number, legs: number, girth: number, out: Pose): void {
  const r = out.rot;
  const s = Math.sin;
  r[WING_L + 1] = -Math.PI / 2;
  r[WING_L + 2] = Math.PI / 2;
  r[WING_R + 1] = Math.PI / 2;
  r[WING_R + 2] = -Math.PI / 2;
  switch (anim) {
    case 'fly':
    case 'glide': {
      // Steady deep beats, or held out still and bowed a little as it comes in.
      const flap = anim === 'fly' ? s(t * 12 + phase) * 0.62 - 0.08 : 0.06 + s(t * 1.6 + phase) * 0.04;
      r[WING_L + 1] = 0;
      r[WING_L + 2] = -flap;
      r[WING_R + 1] = 0;
      r[WING_R + 2] = flap;
      // Neck and head stretched out level in front, the feet tucked up under the tail.
      r[NECK] = 1.35;
      r[HEAD] = -1.3;
      r[LEG_L] = 1.4;
      r[LEG_R] = 1.4;
      break;
    }
    case 'eat': {
      // Grazing: the body tipped forward, the neck down and the bill at the grass, jerking up as it tears a mouthful off.
      const tug = Math.max(0, s(t * 7 + phase));
      out.pitch = 0.1;
      r[NECK] = 1.85 - tug * 0.12;
      r[HEAD] = -0.85 + tug * 0.15;
      r[TAIL + 1] = s(t * 1.3 + phase) * 0.15;
      break;
    }
    case 'work': {
      // Grazing as it goes: short steps on to the next tuft, the body tipped forward and the bill kept in the grass.
      const step = s(t * 8);
      r[LEG_L] = step * 0.4;
      r[LEG_R] = -step * 0.4;
      out.roll = step * 0.05;
      out.pitch = 0.1;
      r[NECK] = 1.85;
      r[HEAD] = -0.85;
      r[TAIL + 1] = s(t * 1.3 + phase) * 0.15;
      break;
    }
    case 'walk':
    case 'run': {
      // A waddle: the body rolls from foot to foot, the neck a little forward.
      const k = anim === 'run' ? 13 : 8;
      const step = s(t * k);
      r[LEG_L] = step * 0.55;
      r[LEG_R] = -step * 0.55;
      out.roll = step * 0.07;
      r[NECK] = 0.3 + Math.abs(step) * 0.08;
      r[HEAD] = -0.3;
      if (anim === 'run') {
        // Wings half open for balance.
        r[WING_L + 2] = Math.PI / 2 - 0.5;
        r[WING_R + 2] = -Math.PI / 2 + 0.5;
      }
      break;
    }
    case 'swim':
      // Sitting on the water, the legs drawn up out of sight, the neck up and the head turning.
      r[LEG_L] = Math.PI;
      r[LEG_R] = Math.PI;
      r[NECK] = 0.08;
      r[NECK + 1] = s(t * 0.4 + phase) * 0.35;
      out.lift = -legs * 1.05 + s(t * 1.8 + phase) * 0.012;
      r[TAIL + 1] = s(t * 2.4 + phase) * 0.12;
      break;
    case 'sleep':
      // Sat down on its folded legs, the neck laid back along the body and the bill tucked into the feathers of the back.
      r[LEG_L] = Math.PI;
      r[LEG_R] = Math.PI;
      r[NECK] = -1.65;
      r[HEAD] = 1.3;
      r[HEAD + 1] = 0.4;
      out.lift = -legs * 0.95;
      break;
    case 'dead':
      out.roll = Math.PI / 2;
      out.lift = girth;
      break;
    default: {
      // Standing with the head up, turning it this way and that: how a goose keeps watch.
      r[NECK] = -0.08 + s(t * 0.21 + phase) * 0.05;
      r[NECK + 1] = s(t * 0.45 + phase) * 0.45;
      r[HEAD] = 0.1;
      r[TAIL + 1] = s(t * 1.9 + phase) * 0.08;
    }
  }
}

/**
 * A seal. Out of the water it lies on its belly: dozing, flat with its head
 * down; awake, with its head and its hind flippers held up off the sand; and it
 * gets along by humping its body, its fore flippers pulling. At the surface it
 * lies tipped up at the front, its head and shoulders out and the rest of it
 * slanting down under the water, and under the water it swims level, its hind
 * flippers sweeping from side to side and its fore flippers held in to its body.
 */
export function sealPose(anim: AnimState, t: number, phase: number, girth: number, out: Pose): void {
  const r = out.rot;
  const s = Math.sin;
  r[FLIPPER_L] = 0.9;
  r[FLIPPER_R] = 0.9;
  switch (anim) {
    case 'walk':
    case 'run': {
      // Humping along: the chest comes up and forward on the fore flippers, then the hips are drawn up after it.
      const k = anim === 'run' ? 9 : 5.5;
      const hump = s(t * k);
      out.pitch = -hump * 0.1;
      out.lift = Math.max(0, hump) * 0.05;
      r[HEAD] = -0.25 + hump * 0.12;
      r[TAIL] = Math.max(0, -hump) * 0.3;
      r[FLIPPER_L] = 0.5 + hump * 0.5;
      r[FLIPPER_R] = 0.5 + hump * 0.5;
      break;
    }
    case 'swim':
    case 'eat': {
      // At the surface: tipped up at the front, the head and shoulders out of the water and the rest of it slanting
      // down under, looking about; with a fish, the head jerks up and down as it tears at it.
      const tug = anim === 'eat' ? Math.max(0, s(t * 6 + phase)) : 0;
      out.pitch = -0.45;
      out.lift = -0.22 + s(t * 1.4 + phase) * 0.015;
      r[HEAD] = -0.1 + tug * 0.35 + s(t * 0.5 + phase) * 0.05;
      r[HEAD + 1] = anim === 'eat' ? 0 : s(t * 0.3 + phase) * 0.45;
      r[TAIL] = -0.2;
      break;
    }
    case 'dive': {
      // Under the water, level: the hind flippers sweep from side to side and the body flexes with them.
      const k = 6;
      r[TAIL + 1] = s(t * k + phase) * 0.5;
      out.turn = s(t * k + phase + 1.6) * 0.06;
      r[HEAD + 1] = -s(t * k + phase) * 0.1;
      r[FLIPPER_L] = 1.35;
      r[FLIPPER_R] = 1.35;
      break;
    }
    case 'sleep':
      // Flat out, the head down on the sand and breathing slowly.
      r[HEAD] = 0.2;
      out.lift = s(t * 0.7 + phase) * 0.003;
      break;
    case 'dead':
      // On its side, lying on the fore flipper that stands out from that flank.
      out.roll = Math.PI / 2;
      out.lift = girth + 0.045;
      break;
    default:
      // Hauled out and awake: head and hind flippers up off the sand, the head turning slowly to look about.
      r[HEAD] = -0.45 + s(t * 0.5 + phase) * 0.04;
      r[HEAD + 1] = s(t * 0.33 + phase) * 0.5;
      r[TAIL] = 0.3 + s(t * 0.6 + phase) * 0.06;
  }
}
