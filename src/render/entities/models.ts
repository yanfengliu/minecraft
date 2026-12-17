// Box models for every creature: villagers, livestock and wildlife. Each model
// is a list of coloured boxes hung from joints (`boxes.ts`); `pose.ts` swings
// the joints. The figures are this game's own: stocky folk in tunics and trade
// dress here, and animals reduced to a handful of blocks in `animals.ts`.
//
// Units are sixteenths of a metre. The model stands on y = 0 facing +z.

import { hash32 } from '../../core/rng';
import { type Model, type Part, part, pick, srgb } from './boxes';

export type { Channel, Model, Part } from './boxes';
export { animalModel } from './animals';

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

const SKIN = ['#e8b98f', '#d9a074', '#c68a5e', '#f0c9a4', '#a9714b'];
const HAIR = ['#3a2a1c', '#6b4a2b', '#a6753a', '#d9b96a', '#8a8a86', '#1f1a17', '#93411f'];
const CLOTH = ['#7a5a3a', '#5d7a4a', '#4a6a8c', '#8c4a3a', '#8a7a4a', '#6a5a7a', '#9a8a6a', '#4a7a78'];

/** What each trade wears. The index is the trade's position in the village simulation's list; unknown trades get plain dress. */
export interface Dress {
  tunic?: string;
  hat?: 'straw' | 'cap' | 'hood' | 'helm' | 'toque' | 'wide' | 'scarf' | 'feather';
  hatColor?: string;
  apron?: string;
  robe?: boolean;
}

export const TRADE_DRESS: Record<string, Dress> = {
  farmer: { hat: 'straw', hatColor: '#d4b958' },
  miller: { tunic: '#d8d2c0', hat: 'cap', hatColor: '#c9c2ae', apron: '#efe9da' },
  baker: { tunic: '#e9e2d0', hat: 'toque', hatColor: '#f4f0e6', apron: '#f4f0e6' },
  brewer: { tunic: '#7a4a2c', apron: '#5a3a22' },
  innkeeper: { tunic: '#8c3a2e', apron: '#e2d9c2' },
  smith: { tunic: '#4a4a4e', apron: '#3a2a1c' },
  carpenter: { tunic: '#8a6a3a', apron: '#6a4a2a', hat: 'cap', hatColor: '#5a4a32' },
  weaver: { tunic: '#6a5a8c', hat: 'scarf', hatColor: '#c9b05a' },
  storekeeper: { tunic: '#3e5fa8', hat: 'feather', hatColor: '#2a3f78' },
  merchant: { tunic: '#3e5fa8', hat: 'feather', hatColor: '#2a3f78' },
  priest: { tunic: '#2e2a34', robe: true },
  reeve: { tunic: '#7a2a3a', hat: 'feather', hatColor: '#4a1a26' },
  fisher: { tunic: '#4a7a8c', hat: 'wide', hatColor: '#8a7a4a' },
  hunter: { tunic: '#4a6a3a', hat: 'hood', hatColor: '#3a5a2e' },
  woodcutter: { tunic: '#5a7a3a', hat: 'hood', hatColor: '#6a4a2a' },
  miner: { tunic: '#6a6258', hat: 'cap', hatColor: '#3a3632' },
  shepherd: { tunic: '#9a8a6a', hat: 'wide', hatColor: '#6a5a3a' },
  guard: { tunic: '#8c2f2a', hat: 'helm', hatColor: '#9a9ea4' },
  watch: { tunic: '#8c2f2a', hat: 'helm', hatColor: '#9a9ea4' },
};

/** A villager's model: build, colouring and dress from their trade and appearance seed. */
export function personModel(look: number, trade: string, child: boolean): Model {
  const dress = TRADE_DRESS[trade] ?? {};
  const palette: number[][] = [
    srgb(pick(SKIN, look, 1)),                        // 0 skin
    srgb(pick(HAIR, look, 2)),                        // 1 hair
    srgb(dress.tunic ?? pick(CLOTH, look, 3)),        // 2 tunic
    srgb(pick(['#4a3a2a', '#3a3a44', '#5a4a36', '#2e3a2e'], look, 4)), // 3 hose
    srgb('#2a2018'),                                  // 4 belt, shoes, eyes
    srgb(dress.hatColor ?? '#6a5a3a'),                // 5 hat
    srgb(dress.apron ?? '#000000'),                   // 6 apron
  ];
  const parts: Part[] = [];
  const stout = 1 + ((hash32(look * 7 + 5) % 5) - 2) * 0.05;
  const hip = 10;
  // Legs and shoes.
  for (const [side, ch] of [[-1, 'legL'], [1, 'legR']] as const) {
    parts.push(part(3, 8, 3, side * 2, hip, 0, 0, -4, 0, dress.robe ? 2 : 3, ch));
    parts.push(part(3.2, 2, 4, side * 2, hip, 0, 0, -9, 0.4, 4, ch));
  }
  // Tunic, its skirt, and a belt.
  parts.push(part(8 * stout, 10, 5 * stout, 0, hip, 0, 0, 5, 0, 2, 'body'));
  parts.push(part(9 * stout, dress.robe ? 9 : 3, 6 * stout, 0, hip, 0, 0, dress.robe ? -4 : -0.5, 0, 2, 'body'));
  parts.push(part(8.3 * stout, 1.2, 5.3 * stout, 0, hip, 0, 0, 2.2, 0, 4, 'body'));
  if (dress.apron) parts.push(part(5.5, 8.5, 0.7, 0, hip, 0, 0, 3.5, 2.6 * stout, 6, 'body'));
  // Arms with hands.
  for (const [side, ch] of [[-1, 'armL'], [1, 'armR']] as const) {
    const sx = side * (4 * stout + 1.4);
    parts.push(part(2.6, 7.5, 2.8, sx, 19.2, 0, 0, -3.6, 0, 2, ch));
    parts.push(part(2.4, 2, 2.6, sx, 19.2, 0, 0, -8.3, 0, 0, ch));
  }
  // Head, with hair, eyes and whatever the trade wears on it.
  const head = part(7, 7, 7, 0, 20, 0, 0, 3.5, 0, 0, 'head');
  parts.push(head);
  const onHead = (w: number, h: number, d: number, ox: number, oy: number, oz: number, color: number): void => {
    parts.push(part(w, h, d, 0, 20, 0, ox, oy, oz, color, 'head'));
  };
  onHead(1, 1.2, 0.4, -1.6, 4, 3.5, 4);
  onHead(1, 1.2, 0.4, 1.6, 4, 3.5, 4);
  const bald = !dress.hat && hash32(look * 13 + 1) % 9 === 0;
  if (!bald) {
    onHead(7.5, 2.2, 7.5, 0, 6.3, 0, 1);
    onHead(7.5, 4, 1.4, 0, 3.6, -3.2, 1);
    if (hash32(look * 17 + 3) % 2 === 0) {
      // Longer hair down the sides.
      onHead(1.2, 4, 6, 3.3, 3.2, -0.8, 1);
      onHead(1.2, 4, 6, -3.3, 3.2, -0.8, 1);
    }
  }
  switch (dress.hat) {
    case 'straw': onHead(12, 0.9, 12, 0, 7.1, 0, 5); onHead(6.4, 2.6, 6.4, 0, 8.6, 0, 5); break;
    case 'wide': onHead(11, 0.9, 11, 0, 7.1, 0, 5); onHead(6, 3.4, 6, 0, 9, 0, 5); break;
    case 'cap': onHead(7.6, 2.4, 7.6, 0, 7.4, 0, 5); onHead(4, 0.8, 2.4, 0, 6.6, 4.4, 5); break;
    case 'toque': onHead(7.4, 1.4, 7.4, 0, 7.2, 0, 5); onHead(8.2, 3.4, 8.2, 0, 9.4, 0, 5); break;
    case 'hood': onHead(8, 5, 8, 0, 5.2, -0.6, 5); onHead(8.2, 2, 5, 0, 8, -1.4, 5); break;
    case 'helm': onHead(7.8, 3.6, 7.8, 0, 6.6, 0, 5); onHead(1, 4, 0.8, 0, 3.4, 3.8, 5); break;
    case 'scarf': onHead(7.8, 3, 7.8, 0, 6.4, 0, 5); onHead(7.8, 5, 1.6, 0, 2.8, -3.4, 5); break;
    case 'feather': onHead(8.4, 1.6, 8.4, 0, 7.4, 0, 5); onHead(1, 4, 1, 2.6, 9.6, -1, 6); break;
  }
  if (child) {
    // Children are small and big-headed.
    for (const p of parts) {
      if (p.channel === 'head') { p.w *= 1.18; p.h *= 1.18; p.d *= 1.18; p.ox *= 1.18; p.oy *= 1.18; p.oz *= 1.18; }
    }
  }
  return { parts, palette, height: child ? 18 : 28 };
}
