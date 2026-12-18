// What the inspector panel says about a wild animal: what it is, what it is
// doing and why, and how it is faring. Plain words built from the animal's
// state; nothing here feeds back into the simulation.

import type { InspectInfo } from '../api';
import { DAY_SECONDS, DAYS_PER_SEASON, DAYS_PER_YEAR } from '../clock';
import { FARE_BERRY, FARE_FISH, FARE_GRASS, FARE_MAST } from './bearfood';
import { WATER_LEVEL } from '../../world/blocks';
import { afloat } from './sealplaces';
import { FISH, GOOSE, GT_EYRIE, GT_LAIR, GT_SOLO, HERON, OWL, SEAL } from './species';
import type { Eco } from './state';
import {
  type Animal, FM_DEPART, MODE_FLY, MODE_SLIDE, MODE_STILL, ST_CHASE, ST_COURT, ST_DABBLE, ST_DEAD, ST_DEN, ST_EAT, ST_FEED, ST_FLEE, ST_FLY, ST_FOLLOW, ST_HIDE, ST_HUNT,
  ST_IDLE, ST_PERCH, ST_REST, ST_ROOST, ST_SEEK, ST_SLEEP, ST_STALK, ST_SWIM, ST_TRAVEL, ST_WANDER, WHY_BAND, WHY_BREED, WHY_DAY,
  WHY_FATTEN, WHY_FED, WHY_FLOCK, WHY_HABIT, WHY_HUNGRY, WHY_MOTHER, WHY_NIGHT, WHY_PERSON, WHY_PREDATOR, WHY_RAIN, WHY_SEASON,
  WHY_STARVING, WHY_TIRED, WHY_WATCH, WHY_WINTER,
} from './types';

const DOING: Record<number, string> = {
  [ST_IDLE]: 'Standing about',
  [ST_WANDER]: 'Ambling',
  [ST_SEEK]: 'Looking for something to eat',
  [ST_EAT]: 'Feeding',
  [ST_REST]: 'Resting',
  [ST_SLEEP]: 'Asleep',
  [ST_FLEE]: 'Running away',
  [ST_HUNT]: 'Ranging for prey',
  [ST_STALK]: 'Creeping up on its prey',
  [ST_CHASE]: 'Running its prey down',
  [ST_FEED]: 'Eating a kill',
  [ST_COURT]: 'Courting',
  [ST_FOLLOW]: 'Keeping to its mother',
  [ST_TRAVEL]: 'On the move',
  [ST_FLY]: 'On the wing',
  [ST_PERCH]: 'Perched',
  [ST_ROOST]: 'Roosting',
  [ST_SWIM]: 'Swimming',
  [ST_DABBLE]: 'Dabbling',
  [ST_HIDE]: 'Down its burrow',
  [ST_DEAD]: 'Dead',
  [ST_DEN]: 'Asleep in its den for the winter',
};

const WHY: Record<number, string> = {
  [WHY_HUNGRY]: 'It is hungry.',
  [WHY_HABIT]: 'This is the hour it feeds.',
  [WHY_DAY]: 'It lies up through the day.',
  [WHY_NIGHT]: 'It is night.',
  [WHY_PERSON]: 'Someone came too close.',
  [WHY_PREDATOR]: 'A hunter is near.',
  [WHY_RAIN]: 'It is sheltering from the rain.',
  [WHY_BREED]: 'It is the breeding season.',
  [WHY_MOTHER]: 'It is too young to be on its own.',
  [WHY_BAND]: 'It is keeping with the others.',
  [WHY_TIRED]: 'It is getting its breath back.',
  [WHY_FED]: 'It has eaten enough for now.',
  [WHY_STARVING]: 'It is starving.',
  [WHY_FLOCK]: 'The flock is moving.',
  [WHY_SEASON]: 'The season is turning.',
  [WHY_WINTER]: 'It sleeps the winter through.',
  [WHY_FATTEN]: 'It is laying on fat for the winter.',
  [WHY_WATCH]: 'Some of the flock keep their heads up while the rest feed.',
};

/** What a goose is about, where the general words would be wrong for geese. */
function gooseDoing(e: Eco, a: Animal): string | undefined {
  const wet = WATER_LEVEL[e.world.get(a.cx, a.cy, a.cz)];
  switch (a.state) {
    case ST_FLY:
      return a.group.mode === FM_DEPART ? 'Flying north for the summer' : a.why === WHY_SEASON ? 'Coming in for the winter' : undefined;
    case ST_PERCH:
      return wet ? 'Settling on the water' : 'Coming down on the field';
    case ST_ROOST:
      return wet ? 'Asleep on the water' : undefined;
    case ST_REST:
      return wet ? 'Resting on the water' : a.anim === 'sleep' ? 'Sitting on the grass' : 'Standing about';
    case ST_SEEK:
    case ST_EAT:
      return 'Grazing';
    case ST_IDLE:
      return a.why === WHY_WATCH ? 'Keeping watch' : undefined;
    default:
      return undefined;
  }
}

/** What a seal is about: on the sand, between the sand and the sea, or in the water. */
function sealDoing(e: Eco, a: Animal): string | undefined {
  const wet = afloat(e, a);
  if (a.mode === MODE_SLIDE) return a.landing ? 'Hauling out onto the beach' : 'Sliding into the sea';
  switch (a.state) {
    case ST_SLEEP:
      return wet ? undefined : 'Asleep on the beach';
    case ST_REST:
      return 'Hauled out on the beach';
    case ST_TRAVEL:
      return 'Humping itself down the beach';
    case ST_FLEE:
      return wet ? 'Diving away' : 'Making for the water';
    case ST_HUNT:
      return 'Diving for fish';
    case ST_EAT:
      return 'Eating a fish';
    case ST_SWIM:
      if (a.why === WHY_PERSON) return 'Watching from the water';
      if (a.fare === FARE_FISH) return a.mode === MODE_STILL ? 'Getting its breath between dives' : 'Swimming out to fish';
      return a.landing ? 'Swimming in to the beach' : a.mode === MODE_STILL ? 'Lying at the surface' : 'Swimming';
    default:
      return undefined;
  }
}

/** What a bear is about, by what it is out after. */
function bearDoing(a: Animal): string | undefined {
  switch (a.state) {
    case ST_DEN:
      return a.anim === 'sit' ? 'Roused in its den' : undefined;
    case ST_HUNT:
      return 'Fishing';
    case ST_EAT:
      return a.fare === FARE_FISH ? 'Eating a fish' : a.fare === FARE_BERRY ? 'Stripping a berry bush' : a.fare === FARE_MAST ? 'Rooting for mast' : 'Grazing';
    case ST_SEEK:
      return a.fare === FARE_FISH ? 'Going to the water to fish' : a.fare === FARE_BERRY ? 'Making for a berry bush' : a.fare === FARE_MAST ? 'Going into the wood for mast' : a.fare === FARE_GRASS ? 'Looking for grass' : undefined;
    default:
      return undefined;
  }
}

/** What a hawk or an owl is about, where the general words would be wrong for a bird of prey. */
function raptorDoing(a: Animal): string | undefined {
  const owl = a.sp.index === OWL;
  switch (a.state) {
    case ST_HUNT:
      if (a.mode === MODE_FLY) return owl ? 'Quartering the meadow' : 'Soaring over the meadow';
      return 'Watching the ground from a perch';
    case ST_CHASE:
      return a.prey ? `Stooping on a ${a.prey.sp.label.toLowerCase()}` : 'Dropping on something in the grass';
    case ST_FEED:
      if (a.why === WHY_BREED) return 'Eating what its mate brought';
      return a.meal > 0.11 ? 'Eating its kill' : 'Eating a vole';
    case ST_TRAVEL:
      return a.carry > 0 ? 'Taking food to the nest' : undefined;
    case ST_PERCH:
      return a.dueAt > 0 || a.young > 0 ? 'Sitting on the nest' : undefined;
    default:
      return undefined;
  }
}

function age(days: number): string {
  if (days < 1) return 'born today';
  if (days < DAYS_PER_YEAR) return `${Math.floor(days)} ${Math.floor(days) === 1 ? 'day' : 'days'} old`;
  const years = Math.floor(days / DAYS_PER_YEAR);
  const seasons = Math.floor((days % DAYS_PER_YEAR) / DAYS_PER_SEASON);
  const y = `${years} ${years === 1 ? 'year' : 'years'}`;
  return seasons === 0 ? `${y} old` : `${y} and ${seasons} ${seasons === 1 ? 'season' : 'seasons'} old`;
}

export function inspectAnimal(e: Eco, a: Animal): InspectInfo {
  const sp = a.sp;
  const days = (e.now - a.born) / DAY_SECONDS;
  const grown = days >= sp.mature;
  const lines: string[] = [];

  let doing = DOING[a.state] ?? 'Idle';
  if (a.state === ST_EAT && sp.mast > 0 && !a.hasFood) doing = sp.climbs ? 'Eating what the trees have dropped' : 'Rooting in the leaf litter';
  if (a.state === ST_HIDE && sp.climbs) doing = a.hidden ? 'Up its tree' : 'Going up its tree';
  if (a.state === ST_FLEE && sp.crags && e.trails.map.levelAt(Math.floor(a.gx), Math.floor(a.gz)) > a.cy) doing = 'Making for the heights';
  if (a.state === ST_SWIM && sp.index !== FISH) doing = 'Paddling';
  if (sp.index === HERON && a.state === ST_HUNT) doing = 'Watching the water';
  if (sp.index === HERON && a.state === ST_EAT) doing = 'Striking at a fish';
  if (sp.groupType === GT_EYRIE) doing = raptorDoing(a) ?? doing;
  if (sp.groupType === GT_LAIR) doing = bearDoing(a) ?? doing;
  if (sp.index === GOOSE) doing = gooseDoing(e, a) ?? doing;
  if (sp.index === SEAL) doing = sealDoing(e, a) ?? doing;
  lines.push(`${doing}.`);
  const why = a.alive ? WHY[a.why] : undefined;
  if (why) lines.push(why);

  if (a.alive) {
    const n = a.group.members.length;
    if (sp.groupType === GT_SOLO || sp.groupType === GT_LAIR) lines.push(n > 1 ? `Shares its den with ${n - 1} young.` : 'Lives alone.');
    else if (sp.groupType === GT_EYRIE) {
      const mate = a.group.members.some((m) => m !== a && !m.mother && m.female !== a.female && (e.now - m.born) / DAY_SECONDS >= sp.mature);
      if (a.mother) lines.push('Fed at the nest.');
      else lines.push(mate ? 'Holds a country with its mate.' : grown ? 'Has no mate.' : 'Not yet paired.');
    } else if (n > 1) lines.push(`One of a ${sp.band} of ${n}.`);
    else lines.push(`The last of its ${sp.band}.`);
    if (a.dueAt > 0) lines.push(sp.fly > 0 ? 'Has eggs.' : 'Carrying young.');
    else if (a.young > 0) lines.push(`Raising ${a.young} young.`);
  }

  return {
    title: sp.label,
    subtitle: `${grown ? (a.female ? sp.female : sp.male) : sp.young}, ${age(days)}`,
    lines,
    // Every bar reads "full is good", as the village's do, so the animal's hunger is shown as how well fed it is.
    bars: [
      { label: 'Fed', value: 1 - a.hunger },
      { label: 'Energy', value: a.energy },
      { label: 'Health', value: a.alive ? a.health : 0 },
      { label: 'Age', value: Math.min(1, (e.now - a.born) / a.lifespan) },
      ...(sp.hibernates ? [{ label: 'Fat', value: a.fat }] : []),
    ],
  };
}
