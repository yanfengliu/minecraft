// The joints a model's parts can turn about, and the pose that says how far
// each is turned: shared by the pose code for every kind of creature.

import type { Channel } from './boxes';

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

/** Where a channel's three angles start in `Pose.rot`. */
export const at = (c: Channel): number => (CHANNEL_INDEX.get(c) as number) * 3;
