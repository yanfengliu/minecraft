// The species table: one record of numbers per kind of wild animal. Behaviour
// code is shared between species of a guild (grazers, hunters, birds, water
// life) and reads its differences from here, so tuning the ecosystem is a
// matter of editing this file, and a new kind is a new row.
//
// Units: speeds in blocks per simulated second, distances in blocks, lifespans
// and other long spans in simulated days (a year is 28 days), short spans in
// simulated seconds.

import type { EntityKind } from '../api';
import { H_HIGH, H_MEADOW, H_SEA, H_SHORE, H_WOOD } from './country';

// New kinds are added at the end: the order is the order they are stocked in, and so of the chance each draws.
export const WILD_KINDS = [
  'deer', 'rabbit', 'boar', 'fox', 'wolf', 'songbird', 'crow', 'gull', 'duck', 'fish', 'squirrel', 'ibex', 'heron', 'hawk', 'owl',
  'bear', 'goose', 'seal',
] as const satisfies readonly EntityKind[];
export type WildKind = (typeof WILD_KINDS)[number];
export const KIND_COUNT = WILD_KINDS.length;

// Indices into WILD_KINDS and SPECIES, as plain numbers so they index typed arrays.
export const DEER = 0;
export const RABBIT = 1;
export const BOAR = 2;
export const FOX = 3;
export const WOLF = 4;
export const SONGBIRD = 5;
export const CROW = 6;
export const GULL = 7;
export const DUCK = 8;
export const FISH = 9;
export const SQUIRREL = 10;
export const IBEX = 11;
export const HERON = 12;
export const HAWK = 13;
export const OWL = 14;
export const BEAR = 15;
export const GOOSE = 16;
export const SEAL = 17;

/** What a species is doing at this hour, by its daily habit. */
export const ACT_FEED = 0;
export const ACT_REST = 1;
export const ACT_SLEEP = 2;

/** How a group of this species lives together; picks the group logic. */
export const GT_BAND = 0;
export const GT_WARREN = 1;
export const GT_SOLO = 2;
export const GT_PACK = 3;
export const GT_FLOCK = 4;
export const GT_SCHOOL = 5;
/** A pair of birds of prey holding a country round their nest tree. */
export const GT_EYRIE = 6;
/** A lone animal with a den of its own, which a mother shares with her young: the bear. */
export const GT_LAIR = 7;
/** Animals that haul out together on one beach and fish the sea off it: the seals. */
export const GT_COLONY = 8;

// What a mouthful can be. A species' `diet` is a mask of these.
export const FOOD_GRASS = 1;
export const FOOD_FLOWER = 2;
export const FOOD_BERRY = 4;
export const FOOD_MUSHROOM = 8;

export interface Species {
  index: number;
  kind: WildKind;
  label: string;
  male: string;
  female: string;
  young: string;
  /** What a group is called: "herd", "warren", "pack". */
  band: string;
  groupType: number;
  /** Fewest and most animals in one group, and how many a newly made one has. */
  groupMin: number;
  groupMax: number;
  groupSize: number;
  /** Groups make their homes at least this far apart. */
  apart: number;
  /** The country it makes its home in, best first: habitat classes. */
  home: readonly number[];
  /** The country a herd feeds over and the country it lies up in. Read for herds only. */
  feeds: number;
  cover: number;
  /** Unhurried speed on the ground or on the water. */
  walk: number;
  /** Flat-out speed on the ground or on the water. */
  run: number;
  /** Cruising speed in the air; 0 for animals that do not fly. */
  fly: number;
  /** Height a flier likes to keep over what is below it. */
  altitude: number;
  /** Seconds of flat-out effort from fresh to spent. */
  stamina: number;
  /** How close a person may come before it leaves. */
  flight: number;
  /** How close a hunting animal may come before it is noticed: creeping, and at a run. Zeros for what nothing hunts. */
  wary: readonly [number, number];
  lifespan: number;
  /** Age in days at which it is full grown and can breed. */
  mature: number;
  /** Age in days at which the young stop depending on their mother. */
  wean: number;
  /** Hunger gained per day: 1 takes a sated animal to starving in one day. */
  hungerPerDay: number;
  /** Hunger one mouthful removes (for hunters: what a share of a kill removes, per unit of meat). */
  bite: number;
  /** Seconds one mouthful takes. */
  eatTime: number;
  diet: number;
  /** What a mouthful of mast takes from the woods' store; 0 for animals that do not turn the leaf litter over. */
  mast: number;
  /** For a bird that lives on what it picks up: how much there is to find, by season. Null for the rest. */
  supply: readonly [number, number, number, number] | null;
  /** A bird of the water: it feeds through rain, which keeps the birds of the woods at their roost. */
  wet: boolean;
  /** The least fresh water, in square blocks, a group settles on and keeps to; 0 for those that live on none. */
  pond: number;
  /** Lives in a tree, and goes up it out of danger. */
  climbs: boolean;
  /**
   * Sure of its feet on steep ground. From danger it runs for the heights, and
   * no hunter can hold it on the high ground: only below it is it prey.
   */
  crags: boolean;
  /**
   * Sleeps the winter through in its den, living on the fat it laid on in the
   * autumn, and its young are born there.
   */
  hibernates: boolean;
  /** Bears its young in spring, summer, autumn, winter. The courting runs a gestation ahead of the births. */
  breed: readonly [boolean, boolean, boolean, boolean];
  litter: readonly [number, number];
  /** Days from courtship to birth. */
  gestation: number;
  /** Days after a birth before the mother breeds again. */
  rebreed: number;
  /** Chance that a courtship takes, each time a ready pair is given one. */
  fertility: number;
  /** Size of the newborn relative to an adult. */
  birthScale: number;
  /** What the hunter takes from a full-grown animal. */
  meat: number;
  hide: number;
  /**
   * Daily habit: feeding hours relative to sunrise (from, to) and to sunset
   * (from, to), then what it does through the middle of the day and in the
   * dead of night.
   */
  habit: readonly [number, number, number, number, number, number];
  /** Ticks between thoughts when awake and unhurried. */
  think: number;
  /** The population may grow to this multiple of its starting number, and at least to `capMin`. */
  capFactor: number;
  capMin: number;
  /** How many arrive together when the species has died out and comes back. */
  arrive: number;
}

const SPRING = [true, false, false, false] as const;
const NEVER = [false, false, false, false] as const;
const SPRING_SUMMER = [true, true, false, false] as const;
const SUMMER = [false, true, false, false] as const;
const WINTER = [false, false, false, true] as const;
/** What most kinds are not: a row names only what it is. */
const PLAIN = {
  altitude: 0, mast: 0, supply: null, wet: false, pond: 0, climbs: false, crags: false, hibernates: false, feeds: H_MEADOW, cover: H_WOOD,
} as const;
const WOODLAND = [H_WOOD, H_MEADOW] as const;

export const SPECIES: readonly Species[] = [
  {
    ...PLAIN, index: DEER, kind: 'deer', label: 'Deer', male: 'Stag', female: 'Doe', young: 'Fawn', band: 'herd',
    groupType: GT_BAND, groupMin: 3, groupMax: 7, groupSize: 5, apart: 45, home: [H_MEADOW, H_WOOD],
    walk: 1.2, run: 8.8, fly: 0, stamina: 40, flight: 16, wary: [14, 22],
    lifespan: 150, mature: 20, wean: 6, hungerPerDay: 0.5, bite: 0.065, eatTime: 2.4,
    diet: FOOD_GRASS | FOOD_FLOWER | FOOD_BERRY,
    breed: SPRING, litter: [1, 2], gestation: 2.5, rebreed: 18, fertility: 0.4, birthScale: 0.5, meat: 5, hide: 2,
    habit: [-1.5, 2, -2, 1.5, ACT_REST, ACT_SLEEP], think: 14, capFactor: 2, capMin: 10, arrive: 3,
  },
  {
    ...PLAIN, index: RABBIT, kind: 'rabbit', label: 'Rabbit', male: 'Buck', female: 'Doe', young: 'Kit', band: 'warren',
    groupType: GT_WARREN, groupMin: 2, groupMax: 12, groupSize: 8, apart: 28, home: [H_MEADOW],
    walk: 0.9, run: 7.8, fly: 0, stamina: 25, flight: 7, wary: [5, 12],
    lifespan: 44, mature: 6, wean: 2.5, hungerPerDay: 0.7, bite: 0.2, eatTime: 1.8,
    diet: FOOD_GRASS | FOOD_FLOWER,
    breed: SPRING_SUMMER, litter: [3, 5], gestation: 2, rebreed: 4, fertility: 0.25, birthScale: 0.45, meat: 1, hide: 1,
    habit: [-1, 3.5, -3.5, 2, ACT_REST, ACT_SLEEP], think: 12, capFactor: 1.8, capMin: 16, arrive: 4,
  },
  {
    ...PLAIN, index: BOAR, kind: 'boar', label: 'Wild boar', male: 'Boar', female: 'Sow', young: 'Piglet', band: 'sounder',
    groupType: GT_BAND, groupMin: 2, groupMax: 6, groupSize: 3.4, apart: 30, home: WOODLAND,
    walk: 1.1, run: 7.2, fly: 0, stamina: 35, flight: 12, wary: [11, 18],
    lifespan: 120, mature: 16, wean: 5, hungerPerDay: 0.5, bite: 0.065, eatTime: 2.5,
    diet: FOOD_GRASS | FOOD_BERRY | FOOD_MUSHROOM, mast: 1,
    breed: SPRING, litter: [1, 3], gestation: 3, rebreed: 18, fertility: 0.3, birthScale: 0.4, meat: 4, hide: 1,
    habit: [-3, 1, -1.5, 4, ACT_SLEEP, ACT_REST], think: 14, capFactor: 2, capMin: 8, arrive: 2,
  },
  {
    ...PLAIN, index: FOX, kind: 'fox', label: 'Fox', male: 'Dog fox', female: 'Vixen', young: 'Cub', band: 'den',
    groupType: GT_SOLO, groupMin: 1, groupMax: 4, groupSize: 1, apart: 45, home: WOODLAND,
    walk: 1.5, run: 8.4, fly: 0, stamina: 45, flight: 14, wary: [0, 0],
    lifespan: 90, mature: 14, wean: 5, hungerPerDay: 0.25, bite: 0.75, eatTime: 22,
    diet: FOOD_BERRY,
    breed: SPRING, litter: [2, 3], gestation: 3, rebreed: 20, fertility: 0.5, birthScale: 0.45, meat: 0, hide: 1,
    habit: [-3, 0.5, -1, 4, ACT_SLEEP, ACT_FEED], think: 10, capFactor: 1.5, capMin: 4, arrive: 2,
  },
  {
    ...PLAIN, index: WOLF, kind: 'wolf', label: 'Wolf', male: 'Wolf', female: 'She-wolf', young: 'Pup', band: 'pack',
    groupType: GT_PACK, groupMin: 2, groupMax: 5, groupSize: 5, apart: 60, home: [H_HIGH, H_WOOD, H_MEADOW],
    walk: 1.6, run: 8.6, fly: 0, stamina: 75, flight: 20, wary: [0, 0],
    lifespan: 150, mature: 20, wean: 6, hungerPerDay: 0.15, bite: 0.6, eatTime: 55,
    diet: 0,
    breed: SPRING, litter: [1, 3], gestation: 3, rebreed: 22, fertility: 0.5, birthScale: 0.45, meat: 0, hide: 2,
    habit: [-3, 1, -1.5, 4, ACT_SLEEP, ACT_FEED], think: 10, capFactor: 1.25, capMin: 5, arrive: 3,
  },
  {
    ...PLAIN, index: SONGBIRD, kind: 'songbird', label: 'Songbird', male: 'Cock', female: 'Hen', young: 'Fledgling', band: 'flock',
    groupType: GT_FLOCK, groupMin: 3, groupMax: 12, groupSize: 8, apart: 30, home: WOODLAND,
    walk: 0, run: 0, fly: 6, altitude: 5, stamina: 200, flight: 6, wary: [0, 0],
    lifespan: 60, mature: 7, wean: 2, hungerPerDay: 0.6, bite: 0.3, eatTime: 2,
    diet: FOOD_BERRY, supply: [1.2, 1.3, 1.1, 0.8],
    breed: SPRING_SUMMER, litter: [1, 2], gestation: 2, rebreed: 8, fertility: 0.15, birthScale: 0.6, meat: 0, hide: 0,
    habit: [-0.7, 4, -4, 0.3, ACT_FEED, ACT_SLEEP], think: 20, capFactor: 1.5, capMin: 10, arrive: 5,
  },
  {
    ...PLAIN, index: CROW, kind: 'crow', label: 'Crow', male: 'Cock', female: 'Hen', young: 'Fledgling', band: 'murder',
    groupType: GT_FLOCK, groupMin: 2, groupMax: 10, groupSize: 8, apart: 40, home: WOODLAND,
    walk: 0, run: 0, fly: 7, altitude: 9, stamina: 200, flight: 10, wary: [0, 0],
    lifespan: 110, mature: 14, wean: 3, hungerPerDay: 0.5, bite: 0.3, eatTime: 2,
    diet: 0, supply: [1.1, 1.1, 1.1, 0.9],
    breed: SPRING, litter: [1, 2], gestation: 3, rebreed: 20, fertility: 0.3, birthScale: 0.6, meat: 0, hide: 0,
    habit: [-0.3, 5, -5, 0.3, ACT_FEED, ACT_SLEEP], think: 20, capFactor: 1.75, capMin: 6, arrive: 3,
  },
  {
    ...PLAIN, index: GULL, kind: 'gull', label: 'Gull', male: 'Cock', female: 'Hen', young: 'Fledgling', band: 'colony',
    groupType: GT_FLOCK, groupMin: 2, groupMax: 14, groupSize: 12, apart: 40, home: [H_SHORE, H_SEA],
    walk: 0.4, run: 0.4, fly: 8, altitude: 14, stamina: 200, flight: 9, wary: [0, 0],
    lifespan: 130, mature: 14, wean: 3, hungerPerDay: 0.5, bite: 0.3, eatTime: 2,
    diet: 0, supply: [1, 1, 1, 0.9], wet: true,
    breed: SPRING, litter: [1, 2], gestation: 3, rebreed: 20, fertility: 0.3, birthScale: 0.6, meat: 0, hide: 0,
    habit: [-0.5, 6, -6, 0.5, ACT_FEED, ACT_SLEEP], think: 20, capFactor: 1.5, capMin: 6, arrive: 4,
  },
  {
    ...PLAIN, index: DUCK, kind: 'duck', label: 'Duck', male: 'Drake', female: 'Hen', young: 'Duckling', band: 'raft',
    groupType: GT_FLOCK, groupMin: 2, groupMax: 14, groupSize: 6, apart: 0, home: WOODLAND,
    walk: 0.7, run: 1.9, fly: 9, altitude: 7, stamina: 200, flight: 8, wary: [0, 0],
    lifespan: 80, mature: 10, wean: 4, hungerPerDay: 0.5, bite: 0.3, eatTime: 4,
    diet: 0, supply: [1.2, 1.2, 1, 0.85], wet: true, pond: 60,
    breed: SPRING, litter: [2, 4], gestation: 3, rebreed: 20, fertility: 0.4, birthScale: 0.4, meat: 1, hide: 0,
    habit: [-0.5, 5, -5, 1, ACT_FEED, ACT_SLEEP], think: 16, capFactor: 1.8, capMin: 6, arrive: 3,
  },
  {
    ...PLAIN, index: FISH, kind: 'fish', label: 'Fish', male: 'Fish', female: 'Fish', young: 'Fry', band: 'school',
    groupType: GT_SCHOOL, groupMin: 1, groupMax: 8, groupSize: 8, apart: 0, home: WOODLAND,
    walk: 0.7, run: 2.6, fly: 0, stamina: 200, flight: 3.5, wary: [0, 0],
    lifespan: 40, mature: 3, wean: 0, hungerPerDay: 0, bite: 0, eatTime: 0,
    diet: 0,
    breed: [false, false, false, false], litter: [0, 0], gestation: 0, rebreed: 0, fertility: 0, birthScale: 0.5, meat: 1, hide: 0,
    habit: [-12, 12, -12, 12, ACT_FEED, ACT_FEED], think: 16, capFactor: 1, capMin: 0, arrive: 0,
  },
  {
    // Out from first light to dusk in every season, on the floor of its wood after what the trees have dropped
    // (the store the boar root in), and up its tree at night, in rain and at the first sign of anything. A doe has
    // two litters of two to four in a spring and summer: a drey of three bred so slowly that, on some worlds, the
    // foxes and hawks took all but one of them in their first year.
    ...PLAIN, index: SQUIRREL, kind: 'squirrel', label: 'Squirrel', male: 'Buck', female: 'Doe', young: 'Kit', band: 'drey',
    groupType: GT_WARREN, groupMin: 2, groupMax: 5, groupSize: 3, apart: 22, home: [H_WOOD], feeds: H_WOOD,
    walk: 1.1, run: 6.5, fly: 0, stamina: 20, flight: 9, wary: [6, 12],
    lifespan: 50, mature: 5, wean: 2.5, hungerPerDay: 0.6, bite: 0.05, eatTime: 1.6,
    diet: FOOD_MUSHROOM, mast: 0.08, climbs: true,
    breed: SPRING_SUMMER, litter: [2, 4], gestation: 2, rebreed: 6, fertility: 0.3, birthScale: 0.5, meat: 0.4, hide: 0,
    habit: [-0.3, 6, -6, 0.3, ACT_FEED, ACT_SLEEP], think: 12, capFactor: 2, capMin: 8, arrive: 3,
  },
  {
    // The grazer of the high ground, which nothing else feeds on: it keeps to the tops while they have grass
    // and comes down to the meadows when hunger sends it.
    ...PLAIN, index: IBEX, kind: 'ibex', label: 'Ibex', male: 'Billy', female: 'Nanny', young: 'Kid', band: 'herd',
    groupType: GT_BAND, groupMin: 2, groupMax: 7, groupSize: 4, apart: 40, home: [H_HIGH], feeds: H_HIGH, cover: H_HIGH,
    walk: 1.1, run: 8.2, fly: 0, stamina: 45, flight: 18, wary: [14, 22],
    lifespan: 140, mature: 18, wean: 6, hungerPerDay: 0.45, bite: 0.065, eatTime: 2.4,
    diet: FOOD_GRASS | FOOD_FLOWER, crags: true,
    breed: SPRING, litter: [1, 2], gestation: 2.5, rebreed: 18, fertility: 0.4, birthScale: 0.5, meat: 3, hide: 1,
    habit: [1, 4.5, -5.5, -2, ACT_REST, ACT_SLEEP], think: 14, capFactor: 2, capMin: 6, arrive: 3,
  },
  {
    // Stands at the edge of fresh water for a fish to come within reach; roosts in a tree by it.
    ...PLAIN, index: HERON, kind: 'heron', label: 'Heron', male: 'Cock', female: 'Hen', young: 'Fledgling', band: 'siege',
    groupType: GT_FLOCK, groupMin: 2, groupMax: 4, groupSize: 2, apart: 0, home: WOODLAND,
    walk: 0.5, run: 0.5, fly: 7, altitude: 10, stamina: 200, flight: 16, wary: [0, 0],
    lifespan: 140, mature: 14, wean: 4, hungerPerDay: 0.45, bite: 0.25, eatTime: 2.5,
    diet: 0, wet: true, pond: 200,
    breed: SPRING, litter: [1, 2], gestation: 3, rebreed: 20, fertility: 0.35, birthScale: 0.55, meat: 0, hide: 0,
    habit: [-1, 5, -5, 1.5, ACT_FEED, ACT_SLEEP], think: 30, capFactor: 2, capMin: 4, arrive: 2,
  },
  {
    // The hunter in the air by day: it soars over the meadows or watches them from a tree at their edge, drops on
    // voles in the grass, and takes a rabbit or a squirrel caught in the open. A pair holds its country.
    ...PLAIN, index: HAWK, kind: 'hawk', label: 'Hawk', male: 'Tiercel', female: 'Hawk', young: 'Eyas', band: 'cast',
    groupType: GT_EYRIE, groupMin: 1, groupMax: 4, groupSize: 2, apart: 110, home: WOODLAND,
    walk: 0.4, run: 0.4, fly: 8, altitude: 20, stamina: 200, flight: 20, wary: [0, 0],
    lifespan: 168, mature: 28, wean: 6, hungerPerDay: 0.45, bite: 0.85, eatTime: 40,
    diet: 0,
    breed: SPRING, litter: [1, 3], gestation: 3, rebreed: 24, fertility: 0.45, birthScale: 0.6, meat: 0, hide: 0,
    habit: [0.5, 6, -6, -0.5, ACT_FEED, ACT_SLEEP], think: 10, capFactor: 1.5, capMin: 4, arrive: 2,
  },
  {
    // The hunter of the night: it watches the meadows and the edges of the woods from a bough and drops on what
    // moves in the grass, voles mostly, now and then a rabbit out at dusk or dawn. It sleeps the day in its tree.
    ...PLAIN, index: OWL, kind: 'owl', label: 'Owl', male: 'Cock', female: 'Hen', young: 'Owlet', band: 'parliament',
    groupType: GT_EYRIE, groupMin: 1, groupMax: 4, groupSize: 2, apart: 90, home: WOODLAND,
    walk: 0.4, run: 0.4, fly: 6, altitude: 5, stamina: 200, flight: 12, wary: [0, 0],
    lifespan: 168, mature: 28, wean: 6, hungerPerDay: 0.45, bite: 0.85, eatTime: 40,
    diet: 0,
    breed: SPRING, litter: [1, 3], gestation: 3, rebreed: 24, fertility: 0.45, birthScale: 0.6, meat: 0, hide: 0,
    habit: [-1.5, 0.5, -0.5, 4, ACT_SLEEP, ACT_FEED], think: 10, capFactor: 1.5, capMin: 4, arrive: 2,
  },
  {
    // The great omnivore of the woods: grass and herbs when it comes out in spring, berries and fish through the
    // summer, mast and berries in the autumn, when it eats past its fill to lay on fat; then the winter asleep in
    // a den dug into a bank, where the sow bears her cubs. It mates in summer, and a sow that goes into the winter
    // too thin to feed cubs does not have them. `bite` is a mouthful of grass; its other foods are in bear.ts.
    ...PLAIN, index: BEAR, kind: 'bear', label: 'Bear', male: 'Bear', female: 'She-bear', young: 'Cub', band: 'den',
    groupType: GT_LAIR, groupMin: 1, groupMax: 4, groupSize: 1, apart: 70, home: [H_WOOD, H_HIGH],
    walk: 1.2, run: 8, fly: 0, stamina: 30, flight: 24, wary: [0, 0],
    lifespan: 200, mature: 42, wean: 36, hungerPerDay: 0.3, bite: 0.02, eatTime: 8,
    diet: FOOD_GRASS | FOOD_FLOWER | FOOD_BERRY, mast: 0.5, hibernates: true,
    breed: WINTER, litter: [1, 3], gestation: 11, rebreed: 40, fertility: 0.5, birthScale: 0.18, meat: 0, hide: 0,
    habit: [-1.5, 4, -4, 1.5, ACT_REST, ACT_SLEEP], think: 12, capFactor: 1.5, capMin: 4, arrive: 2,
  },
  {
    // A winter visitor: in from the north in the second half of the autumn and back to it in the spring, to breed
    // there. A flock sleeps on the largest fresh water and flies out at first light to graze the meadows, eating the
    // tall grass, a few heads up while the rest feed, and back at dusk. `litter` is the goslings a pair brings back
    // in the autumn, and `fertility` the chance that a pair whose goose left well fed raised any (migration.ts).
    ...PLAIN, index: GOOSE, kind: 'goose', label: 'Goose', male: 'Gander', female: 'Goose', young: 'Gosling', band: 'skein',
    groupType: GT_FLOCK, groupMin: 4, groupMax: 24, groupSize: 12, apart: 0, home: [H_MEADOW],
    walk: 0.6, run: 1.8, fly: 11, altitude: 12, stamina: 200, flight: 26, wary: [0, 0],
    lifespan: 220, mature: 28, wean: 0, hungerPerDay: 0.6, bite: 0.03, eatTime: 8,
    diet: FOOD_GRASS, wet: true, pond: 250,
    breed: NEVER, litter: [1, 4], gestation: 0, rebreed: 0, fertility: 0.55, birthScale: 0.85, meat: 2, hide: 0,
    habit: [-0.5, 5, -5, 0.3, ACT_FEED, ACT_SLEEP], think: 14, capFactor: 1.5, capMin: 12, arrive: 8,
  },
  {
    // A colony on the beach farthest from people. It lies hauled out on the sand through the middle of the day and is
    // at sea from the evening to the morning, diving for fish that come off the stock of the sea it fishes. A cow has
    // her pup on the beach in the summer, and it follows her in and out of the water until it is weaned. On land a
    // seal humps itself along slowly (`walk` and `run`); in the water it is quick (seals.ts). `bite` is one fish.
    ...PLAIN, index: SEAL, kind: 'seal', label: 'Seal', male: 'Bull', female: 'Cow', young: 'Pup', band: 'colony',
    groupType: GT_COLONY, groupMin: 2, groupMax: 24, groupSize: 10, apart: 150, home: [H_SHORE],
    walk: 0.45, run: 1.4, fly: 0, stamina: 60, flight: 24, wary: [0, 0],
    lifespan: 224, mature: 28, wean: 4, hungerPerDay: 0.45, bite: 0.15, eatTime: 4,
    diet: 0, wet: true,
    breed: SUMMER, litter: [1, 1], gestation: 3, rebreed: 24, fertility: 0.5, birthScale: 0.55, meat: 0, hide: 0,
    habit: [-1, 3, -2.5, 1, ACT_REST, ACT_FEED], think: 12, capFactor: 1.5, capMin: 8, arrive: 3,
  },
];

/** Bit of one species in a kind mask. */
export const bit = (index: number): number => 1 << index;
export const ALL_KINDS = (1 << KIND_COUNT) - 1;

/** The species that are somebody's prey, and so watch for hunters: a mask of species bits. */
export const WATCHFUL = SPECIES.reduce((mask, sp) => (sp.wary[1] > 0 ? mask | bit(sp.index) : mask), 0);

export function kindIndex(kind: EntityKind): number {
  return (WILD_KINDS as readonly string[]).indexOf(kind);
}
