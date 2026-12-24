// The table of sounds. For those that are made, `takes` and `level` must agree with tools/make.py, which makes the files.

/** Heard for as long as something lasts. */
export type LastingName =
  | 'berserk-on' | 'phase-on' | 'breath-charge' | 'fire-zone'
  | 'stream' | 'river' | 'waterfall-near' | 'waterfall-far'
  | 'wind-bamboo' | 'wind-leaves' | 'wind-snow'
  | 'campfire' | 'rain' | 'storm';

export type SoundName =
  | 'step-earth'
  | 'step-wood'
  | 'step-stone'
  | 'step-snow'
  | 'step-water'
  | 'step-skim'
  | 'rustle'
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
  /** Made with OpenAI's sound generation: not under CC0 (public/sfx/CREDITS.txt). */
  openai?: true;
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
}

const BODY = 0.06; // steps, landings, hits
const STEEL = 0.03; // a blade that changes its pitch much sounds like another blade
/** Blade on blade: the measure for the others. Their levels say how far under it they are to the ear. */
const BLADE = -19;

export const SOUNDS: Record<SoundName, Sound> = {
  'step-earth': { says: 'Step on earth', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-wood': { says: 'Step on wood', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-stone': { says: 'Step on stone', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 26, reach: 18, game: true, vary: BODY },
  'step-snow': { says: 'Step on snow', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 24, reach: 16, game: true, vary: BODY },
  'step-water': { says: 'Wading', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 13, reach: 20, game: true, vary: BODY },
  'step-skim': { says: 'Step on the water', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 24, reach: 18, game: true, vary: BODY },
  rustle: { says: 'Through the brush', made: true, openai: true, versions: 1, takes: 4, level: BLADE - 22, reach: 18, game: true, vary: BODY },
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

  // No files yet: `takes` is filled in and `level` settled when they are made. The lasting ones work out their own distance (lasting.ts).
  'warn-light': { says: 'Warning: a light blow', made: false, versions: 1, takes: 0, level: -20, reach: 70, game: true, vary: STEEL, first: true },
  'warn-heavy': { says: 'Warning: a heavy blow', made: false, versions: 1, takes: 0, level: -17, reach: 70, game: true, vary: STEEL, first: true },
  'bar-shut': { says: 'A barred gate shuts', made: false, versions: 1, takes: 0, level: -19, reach: 60, game: true, vary: BODY },
  'bar-lift': { says: 'A bar lifts', made: false, versions: 1, takes: 0, level: -20, reach: 60, game: true, vary: BODY },
  'gate-swing': { says: 'A fort gate swings', made: false, versions: 1, takes: 0, level: -24, reach: 60, game: true, vary: BODY },
  'gate-shut': { says: 'A fort gate is shut', made: false, versions: 1, takes: 0, level: -18, reach: 60, game: true, vary: BODY },
  'gate-open': { says: 'A fort gate opens', made: false, versions: 1, takes: 0, level: -21, reach: 60, game: true, vary: BODY },
  'berserk-start': { says: 'Berserk begins', made: false, versions: 1, takes: 0, level: -18, reach: 30, game: true, vary: STEEL },
  'phase-out': { says: 'Phase: he leaves', made: false, versions: 1, takes: 0, level: -23, reach: 30, game: true, vary: STEEL },
  'phase-in': { says: 'Phase: he arrives', made: false, versions: 1, takes: 0, level: -23, reach: 30, game: true, vary: STEEL },
  'phase-still': { says: 'Phase: he vanishes', made: false, versions: 1, takes: 0, level: -24, reach: 30, game: true, vary: STEEL },
  'breath-out': { says: 'Dragon’s Breath leaves him', made: false, versions: 1, takes: 0, level: -20, reach: 40, game: true, vary: BODY },
  'breath-burst': { says: 'Dragon’s Breath bursts', made: false, versions: 1, takes: 0, level: -17, reach: 60, game: true, vary: BODY },
  'berserk-on': { says: 'In Berserk', made: false, versions: 1, takes: 0, level: -28, reach: 0, game: true, vary: 0 },
  'phase-on': { says: 'In Phase', made: false, versions: 1, takes: 0, level: -30, reach: 0, game: true, vary: 0 },
  'breath-charge': { says: 'Dragon’s Breath is held', made: false, versions: 1, takes: 0, level: -26, reach: 0, game: true, vary: 0 },
  'fire-zone': { says: 'Burning ground', made: false, versions: 1, takes: 0, level: -26, reach: 24, game: true, vary: 0 },
  stream: { says: 'Small stream', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 29, reach: 20, game: true, vary: 0 },
  river: { says: 'River', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 29, reach: 24, game: true, vary: 0 },
  'waterfall-near': { says: 'Waterfall (near)', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 24, reach: 42, game: true, vary: 0 },
  'waterfall-far': { says: 'Waterfall (far)', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 28, reach: 120, game: true, vary: 0 },
  'wind-bamboo': { says: 'Wind in bamboo', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 35, reach: 0, game: true, vary: 0 },
  'wind-leaves': { says: 'Wind in leaves', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 35, reach: 0, game: true, vary: 0 },
  'wind-snow': { says: 'Wind over snow', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 34, reach: 0, game: true, vary: 0 },
  campfire: { says: 'Camp fire', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 32, reach: 18, game: true, vary: 0 },
  rain: { says: 'Rain', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 30, reach: 0, game: true, vary: 0 },
  storm: { says: 'Storm', made: true, openai: true, versions: 1, takes: 1, level: BLADE - 27, reach: 0, game: true, vary: 0 },
};

/** Those with files. */
export const SOUND_NAMES = (Object.keys(SOUNDS) as SoundName[]).filter((n) => SOUNDS[n].made);

/** Decibels to a factor. */
export const dB = (v: number): number => Math.pow(10, v / 20);
