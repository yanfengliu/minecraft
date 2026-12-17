// The stuff every model is made of: coloured boxes hung from joints, and the
// small helpers that build them.
//
// Units are sixteenths of a metre. A model stands on y = 0 facing +z.

import { hash32 } from '../../core/rng';

export type Channel =
  | 'none' | 'body' | 'head' | 'neck' | 'tail'
  | 'armL' | 'armR' | 'legL' | 'legR'
  | 'legFL' | 'legFR' | 'legBL' | 'legBR'
  | 'wingL' | 'wingR';

export interface Part {
  /** Box size. */
  w: number; h: number; d: number;
  /** Joint the box turns about, relative to the feet. */
  px: number; py: number; pz: number;
  /** Centre of the box relative to the joint. */
  ox: number; oy: number; oz: number;
  /** Index into the model's palette. */
  color: number;
  channel: Channel;
  /**
   * The part this one is hung on: it goes round that part's joint as that part
   * turns, and then turns about its own. A head on a long neck is hung so.
   */
  parent?: Part;
}

export interface Model {
  parts: Part[];
  /** Linear-light RGB triples. */
  palette: number[][];
  /** Height of the eyes, for name tags and speech. */
  height: number;
}

type Rgb = [number, number, number];
export const srgb = (hex: string): Rgb => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as Rgb;
};
export const pick = <T>(list: readonly T[], seed: number, salt: number): T => list[hash32((seed * 31 + salt) >>> 0) % list.length] as T;

export function part(w: number, h: number, d: number, px: number, py: number, pz: number, ox: number, oy: number, oz: number, color: number, channel: Channel = 'none', parent?: Part): Part {
  return parent ? { w, h, d, px, py, pz, ox, oy, oz, color, channel, parent } : { w, h, d, px, py, pz, ox, oy, oz, color, channel };
}
