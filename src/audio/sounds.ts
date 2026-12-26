// The table of sounds. For those that are made, `takes` and `level` must agree with tools/make.py, which makes the files.
import type { Season } from './seasons';

/** Heard for as long as something lasts. */
export type LastingName =
  | 'berserk-on' | 'phase-on' | 'breath-charge' | 'breath-charge-2' | 'breath-charge-3' | 'fire-zone'
  | 'stream' | 'river' | 'waterfall-near' | 'waterfall-far'
  | 'wind-bamboo' | 'wind-leaves' | 'wind-snow'
  | 'campfire' | 'rain' | 'storm'
  | BedName;

/** What lasts of a season. */
export type BedName = 'season-spring' | 'season-summer';

/** The single sounds of a season, from places round him. */
export type CallName = 'call-spring' | 'call-cuckoo' | 'call-summer' | 'call-leaves' | 'call-autumn' | 'call-jay' | 'call-owl' | 'call-geese' | 'call-cricket';

export type SoundName =
  | 'step-earth'
  | 'step-wood'
  | 'step-stone'
  | 'step-snow'
  | 'step-water'
  | 'step-skim'
  | 'sneak-earth'
  | 'sneak-wood'
  | 'sneak-stone'
  | 'sneak-snow'
  | 'rustle'
  | 'rustle-sneak'
  | 'jump'
  | 'land-soft'
  | 'land-hard'
  | 'roll'
  | 'sword-swish'
  | 'sword-swish-heavy'
  | 'hit-body'
  | 'hit-body-heavy'
  | 'blade-on-blade'
  | 'shuriken-throw'
  | 'shuriken-wood'
  | 'shuriken-stone'
  | 'warn-light'
  | 'warn-heavy'
  | 'foe-swing'
  | 'foe-swing-long'
  | 'foe-swing-heavy'
  | 'foe-overhead'
  | 'heavy-step-earth'
  | 'heavy-step-stone'
  | 'heavy-step-wood'
  | 'berserker-roar'
  | 'heavy-roar'
  | 'ronin-draw'
  | 'bow-draw'
  | 'bow-release'
  | 'arrow-pass'
  | 'cast-charge'
  | 'cast-light'
  | 'fireball'
  | 'fire-rain'
  | 'fire-ring'
  | 'light-throw'
  | 'petal-swell'
  | 'petal-wave'
  | 'bar-shut'
  | 'bar-lift'
  | 'gate-swing'
  | 'gate-shut'
  | 'gate-open'
  | 'berserk-start'
  | 'phase-out'
  | 'phase-in'
  | 'phase-still'
  | 'breath-out'
  | 'breath-burst'
  | 'shrine'
  | 'cry-player'
  | 'cry-king'
  | CallName
  | LastingName;

export type Version = 'a' | 'b' | 'c' | 'd';
/** The versions in their order; a sound has the first `versions` of them. */
export const VERSIONS: readonly Version[] = ['a', 'b', 'c', 'd'];

export interface Sound {
  /** The readable name. */
  says: string;
  /** Its files are in public/sfx. Without them nothing plays, but `heard` lists it as silent. */
  made: boolean;
  versions: 1 | 2 | 3 | 4;
  /** So many takes in a row are of one kind (two calls of one bird): it is not heard twice running. */
  kin?: number;
  /** It lies in the file of this season, which is fetched only when he comes near it. Without it: in `first`, or in `loops` if it lasts. */
  file?: Season;
  /** Made with OpenAI's sound generation: not under CC0 (public/sfx/CREDITS.txt). */
  openai?: true;
  /** A real recording, CC0, named in the credits; played at its own speed. */
  real?: true;
  /** It follows the other one's choice and has none of its own. It has as many versions as that one. */
  like?: SoundName;
  /** Each version has at least so many takes; how many, public/sfx/first.json says. */
  takes: number;
  /** What voices are compared by (dB): for those that are made, how loud they are to the ear. */
  level: number;
  /** Nothing is heard beyond this distance from the camera (m). */
  reach: number;
  /** Heard in the game already; the others only with `all`. */
  game: boolean;
  /** Each play is up to this much faster or slower. */
  vary: number;
  /** Must be heard at once, clear from afar and from the full side. It always sounds, and gives its place only to another such sound: when
   *  all 32 places hold warnings, the oldest of them goes, as its blow has fallen or is about to. */
  first?: true;
  /** dB for one that the same owner lets go right after another (the sorcerer's three balls, his storm of twenty-four): the first is heard, the rest go with it. */
  volley?: number;
  /** It begins softer while a warning sounds. */
  yields?: true;
  /** The least of all: it takes no other sound's place, and any other takes its. */
  least?: true;
  /** So many of it at a time, if not `SAME`: the loudest, which is the nearest. */
  atOnce?: number;
  /** of one who is not the player: it loses no more than this by its distance */
  carries?: number;
  /** Two enemies' never count as one, however close together they begin: each says where somebody is. */
  apart?: true;
  /** A roar gives way to every warning, and two of them never begin within `ROARS` seconds. */
  roar?: true;
  /** Where in each of its takes the thud falls: s after the take begins to sound. With `Cue.falls` it is heard at just that time. */
  thud?: number;
  /** It belongs to what an enemy has announced and fades if that is called off; 'waiting': only as long as it has not begun.
   *  'death': he has announced nothing with it, so his own next warning does not end it, but his death does. */
  calledOff?: 'always' | 'waiting' | 'death';
}

const BODY = 0.06; // steps, landings, hits
const STEEL = 0.03; // his own blade, his stars and steel on steel: a blade that changes its pitch much sounds like another blade
const FOE = 0.06; // the enemies, bow and magic, and Phase, gates, bar, shrine, Berserk, cries: one hears them often, and never twice the same
/** Blade on blade: the measure for the others. Their levels say how far under it they are to the ear. */
const BLADE = -19;

export const SOUNDS: Record<SoundName, Sound> = {
  'step-earth': { says: 'Step on earth', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-wood': { says: 'Step on wood', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-stone': { says: 'Step on stone', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-snow': { says: 'Step on snow', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 24, reach: 16, game: true, vary: BODY },
  'step-water': { says: 'Wading', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 13, reach: 20, game: true, vary: BODY },
  'step-skim': { says: 'Step on the water', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 24, reach: 18, game: true, vary: BODY },
  'sneak-earth': { says: 'Sneaking on earth', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 32, reach: 10, game: true, vary: BODY },
  'sneak-wood': { says: 'Sneaking on wood', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 32, reach: 10, game: true, vary: BODY },
  'sneak-stone': { says: 'Sneaking on stone', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 32, reach: 10, game: true, vary: BODY },
  'sneak-snow': { says: 'Sneaking in snow', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 30, reach: 10, game: true, vary: BODY },
  rustle: { says: 'Through the brush', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 22, reach: 18, game: true, vary: BODY },
  'rustle-sneak': { says: 'Through the brush, sneaking', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 30, reach: 10, game: true, vary: BODY },
  jump: { says: 'Jump', made: true, openai: true, versions: 1, takes: 3, level: BLADE - 26, reach: 14, game: true, vary: BODY },
  'land-soft': { says: 'Soft landing', made: true, openai: true, versions: 1, takes: 3, level: BLADE - 22, reach: 18, game: true, vary: BODY },
  'land-hard': { says: 'Hard landing', made: true, openai: true, versions: 1, takes: 3, level: BLADE - 15, reach: 30, game: true, vary: BODY },
  roll: { says: 'Roll', made: true, openai: true, versions: 1, takes: 3, level: BLADE - 24, reach: 14, game: true, vary: BODY },
  'sword-swish': { says: 'Sword swish', made: true, openai: true, versions: 1, takes: 2, level: BLADE - 15, reach: 24, game: true, vary: STEEL },
  'sword-swish-heavy': { says: 'Charged stroke', made: true, openai: true, versions: 1, takes: 2, level: BLADE - 11, reach: 28, game: true, vary: STEEL },
  'hit-body': { says: 'Blow on a body', made: true, openai: true, versions: 1, takes: 2, level: BLADE - 7, reach: 28, game: true, vary: BODY },
  'hit-body-heavy': { says: 'Charged blow', made: true, openai: true, versions: 1, takes: 2, level: BLADE - 4, reach: 32, game: true, vary: BODY },
  'blade-on-blade': { says: 'Blade on blade', made: true, versions: 1, takes: 5, level: BLADE, reach: 36, game: true, vary: STEEL },
  'shuriken-throw': { says: 'Shuriken thrown', made: true, openai: true, versions: 1, takes: 2, level: BLADE - 24, reach: 20, game: true, vary: STEEL },
  'shuriken-wood': { says: 'Shuriken in wood', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 13, reach: 30, game: true, vary: STEEL },
  'shuriken-stone': { says: 'Shuriken on stone', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 12, reach: 30, game: true, vary: STEEL },

  // REAL blades and armour, and two shouts of real men. (The white ninja has the red one's warning and blade)
  'warn-light': { says: 'Warning: a light blow', made: true, real: true, versions: 1, takes: 5, level: BLADE - 8, reach: 70, game: true, vary: 0, first: true },
  'warn-heavy': { says: 'Warning: a heavy blow', made: true, real: true, versions: 1, takes: 3, level: BLADE - 4, reach: 70, game: true, vary: 0, first: true },
  'foe-swing': { says: 'An enemy’s short blade', made: true, real: true, versions: 1, takes: 4, level: BLADE - 16, reach: 30, game: true, vary: 0 },
  'foe-swing-long': { says: 'An enemy’s long blade', made: true, real: true, versions: 1, takes: 4, level: BLADE - 13, reach: 30, game: true, vary: 0 },
  'foe-swing-heavy': { says: 'An enemy’s heavy weapon', made: true, real: true, versions: 1, takes: 4, level: BLADE - 9, reach: 30, game: true, vary: 0 },
  'foe-overhead': { says: 'The knight’s blow from above', made: true, real: true, versions: 1, takes: 4, level: BLADE - 8, reach: 30, game: true, vary: 0, thud: 0.165, calledOff: 'waiting' },
  'heavy-step-earth': { says: 'The knight’s step on earth', made: true, real: true, versions: 1, takes: 4, level: BLADE - 16, reach: 30, game: true, vary: 0 },
  'heavy-step-stone': { says: 'The knight’s step on stone', made: true, real: true, versions: 1, takes: 5, level: BLADE - 16, reach: 30, game: true, vary: 0 },
  'heavy-step-wood': { says: 'The knight’s step on wood', made: true, real: true, versions: 1, takes: 5, level: BLADE - 16, reach: 30, game: true, vary: 0 },
  'berserker-roar': { says: 'A berserker roars', made: true, real: true, versions: 1, takes: 1, level: BLADE - 7, reach: 70, game: true, vary: 0, roar: true, calledOff: 'death' },
  'heavy-roar': { says: 'The knight shouts', made: true, real: true, versions: 1, takes: 1, level: BLADE - 8, reach: 70, game: true, vary: 0, roar: true, calledOff: 'death' },
  'ronin-draw': { says: 'A ronin draws', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 7, reach: 70, game: true, vary: FOE, first: true, calledOff: 'always' },
  'bow-draw': { says: 'A bow is drawn', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 8, reach: 70, game: true, vary: FOE, first: true, calledOff: 'always' },
  'bow-release': { says: 'A bow is let go', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 12, reach: 45, game: true, vary: FOE },
  'arrow-pass': { says: 'An arrow flies past', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 12, reach: 12, game: true, vary: FOE },
  'cast-charge': { says: 'A spell gathers', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 8, reach: 70, game: true, vary: FOE, first: true, calledOff: 'always' },
  'cast-light': { says: 'The sorceress gathers a spell', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 8, reach: 70, game: true, vary: FOE, first: true, calledOff: 'always' },
  fireball: { says: 'A bolt of fire leaves the hand', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 11, reach: 45, game: true, vary: FOE, volley: -6 },
  'fire-rain': { says: 'Fire comes down', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 11, reach: 45, game: true, vary: FOE },
  'fire-ring': { says: 'A ring of fire closes', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 9, reach: 45, game: true, vary: FOE },
  'light-throw': { says: 'The sorceress’s light', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 13, reach: 45, game: true, vary: FOE },
  'petal-swell': { says: 'The petal wave rises', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 5, reach: 70, game: true, vary: FOE, first: true, calledOff: 'always' },
  'petal-wave': { says: 'The petal wave rolls', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 8, reach: 45, game: true, vary: FOE, calledOff: 'waiting' },
  'breath-out': { says: 'Dragon’s Breath leaves him', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 9, reach: 45, game: true, vary: FOE, yields: true },

  'phase-out': { says: 'Phase: he leaves', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 20, reach: 30, game: true, vary: FOE, carries: 0.7, atOnce: 3, apart: true },
  // (for everybody who warps: the player, and any enemy where he appears)
  'phase-in': { says: 'Phase: he arrives', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 20, reach: 30, game: true, vary: FOE, carries: 0.7, atOnce: 3, apart: true },
  'phase-still': { says: 'Phase: he vanishes', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 20, reach: 30, game: true, vary: FOE },
  'bar-lift': { says: 'A bar lifts', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 9, reach: 60, game: true, vary: FOE },
  'gate-swing': { says: 'A fort gate swings', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 12, reach: 60, game: true, vary: FOE },
  'gate-shut': { says: 'A fort gate is shut', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 7, reach: 60, game: true, vary: FOE },
  'gate-open': { says: 'A fort gate opens', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 9, reach: 60, game: true, vary: FOE },
  'berserk-start': { says: 'Berserk begins', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 14, reach: 30, game: true, vary: FOE },
  'breath-burst': { says: 'Dragon’s Breath bursts', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 5, reach: 60, game: true, vary: FOE },
  shrine: { says: 'A shrine', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 14, reach: 20, game: true, vary: FOE },
  'cry-player': { says: 'His cry', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 14, reach: 30, game: true, vary: FOE },
  'cry-king': { says: 'The Bandit King’s cry', made: true, openai: true, versions: 1, takes: 5, level: BLADE - 6, reach: 60, game: true, vary: FOE },
  // (these last: one round each, in a file of their own. They are his, so they have no distance)
  'berserk-on': { says: 'In Berserk', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 22, reach: 0, game: true, vary: 0 },
  'phase-on': { says: 'In Phase', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 24, reach: 0, game: true, vary: 0 },
  // (one for each charge that is loaded; they take over from one another)
  'breath-charge': { says: 'Dragon’s Breath is held, one charge: it crackles', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 20, reach: 0, game: true, vary: 0 },
  'breath-charge-2': { says: 'Two charges: it draws the air in', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 17, reach: 0, game: true, vary: 0 },
  'breath-charge-3': { says: 'Three charges: the full fire', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 14, reach: 0, game: true, vary: 0 },

  // No files yet: `takes` is filled in and `level` settled when they are made. The lasting ones work out their own distance (lasting.ts).
  'bar-shut': { says: 'A barred gate shuts', made: false, versions: 1, takes: 0, level: -19, reach: 60, game: true, vary: FOE },
  'fire-zone': { says: 'Burning ground', made: false, versions: 1, takes: 0, level: -26, reach: 24, game: true, vary: 0 },
  stream: { says: 'Small stream', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 29, reach: 20, game: true, vary: 0 },
  river: { says: 'River', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 29, reach: 24, game: true, vary: 0 },
  'waterfall-near': { says: 'Waterfall (near)', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 24, reach: 42, game: true, vary: 0 },
  'waterfall-far': { says: 'Waterfall (far)', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 28, reach: 120, game: true, vary: 0 },
  'wind-bamboo': { says: 'Wind in bamboo', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 35, reach: 0, game: true, vary: 0 },
  'wind-leaves': { says: 'Wind in leaves', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 35, reach: 0, game: true, vary: 0 },
  'wind-snow': { says: 'Wind over snow', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 34, reach: 0, game: true, vary: 0 },
  campfire: { says: 'Camp fire', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 32, reach: 18, game: true, vary: 0 },
  rain: { says: 'Rain', made: false, versions: 1, takes: 0, level: BLADE - 30, reach: 0, game: true, vary: 0 },
  storm: { says: 'Storm', made: false, versions: 1, takes: 0, level: BLADE - 27, reach: 0, game: true, vary: 0 },

  // THE SEASONS (`BACKGROUND` in seasons.ts), a file for each that is heard: a bed that lasts, and single calls. Whose recordings they are, the credits say.
  'season-spring': { says: 'Spring', made: true, file: 'spring', versions: 1, takes: 1, level: BLADE - 34, reach: 0, game: true, vary: 0 },
  // (`reach`: the farthest place of each, and the camera may hang some metres behind him)
  'call-spring': { says: 'A bird in spring', made: true, file: 'spring', versions: 1, takes: 7, level: BLADE - 16, reach: 30, game: true, vary: 0, least: true },
  'call-cuckoo': { says: 'A cuckoo, far off', made: true, file: 'spring', versions: 1, takes: 1, level: BLADE - 12, reach: 50, game: true, vary: 0, least: true },
  'season-summer': { says: 'Cicadas', made: true, file: 'summer', versions: 1, takes: 1, level: BLADE - 34, reach: 0, game: true, vary: 0 },
  'call-summer': { says: 'A bird in summer', made: true, file: 'summer', versions: 1, takes: 14, kin: 2, level: BLADE - 20, reach: 30, game: true, vary: 0, least: true },
  'call-leaves': { says: 'Leaves stir in a tree', made: true, file: 'summer', versions: 1, takes: 3, level: BLADE - 23, reach: 30, game: true, vary: 0, least: true },
  'call-autumn': { says: 'A bird in autumn', made: true, file: 'autumn', versions: 1, takes: 6, kin: 2, level: BLADE - 19, reach: 30, game: true, vary: 0, least: true },
  'call-jay': { says: 'A jay', made: true, file: 'autumn', versions: 1, takes: 2, level: BLADE - 20, reach: 30, game: true, vary: 0, least: true },
  'call-owl': { says: 'An owl, far off', made: true, file: 'autumn', versions: 1, takes: 2, level: BLADE - 14, reach: 50, game: true, vary: 0, least: true },
  'call-geese': { says: 'Wild geese pass over', made: true, file: 'autumn', versions: 1, takes: 2, level: BLADE - 12, reach: 50, game: true, vary: 0, least: true },
  'call-cricket': { says: 'A cricket, far off', made: true, file: 'autumn', versions: 1, takes: 1, level: BLADE - 24, reach: 30, game: true, vary: 0, least: true },
};

/** Those with files. */
export const SOUND_NAMES = (Object.keys(SOUNDS) as SoundName[]).filter((n) => SOUNDS[n].made);

/** Decibels to a factor. */
export const dB = (v: number): number => Math.pow(10, v / 20);
