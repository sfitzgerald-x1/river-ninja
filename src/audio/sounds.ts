// The table of sounds. `takes` and `level` must agree with tools/make.py, which makes the files.

export type SoundName =
  | 'step-earth'
  | 'step-wood'
  | 'step-stone'
  | 'step-snow'
  | 'step-water'
  | 'jump'
  | 'land-soft'
  | 'land-hard'
  | 'roll'
  | 'sword-swish'
  | 'hit-body'
  | 'blade-on-blade'
  | 'shuriken-throw'
  | 'shuriken-wood'
  | 'shuriken-stone';

export interface Sound {
  /** The readable name. */
  says: string;
  versions: 1 | 2;
  /** Takes per version. */
  takes: number;
  /** Loudness the file is made to: RMS of its loudest 50 ms, dBFS. */
  level: number;
  /** Nothing is heard beyond this distance from the camera (m). */
  reach: number;
  /** Heard in the game already; the others only with `all`. */
  game: boolean;
  /** Each play is up to this much faster or slower. */
  vary: number;
}

const BODY = 0.06; // steps, landings, hits
const STEEL = 0.03; // a blade that changes its pitch much sounds like another blade

export const SOUNDS: Record<SoundName, Sound> = {
  'step-earth': { says: 'Step on earth', versions: 2, takes: 5, level: -31, reach: 18, game: true, vary: BODY },
  'step-wood': { says: 'Step on wood', versions: 2, takes: 5, level: -29, reach: 18, game: true, vary: BODY },
  'step-stone': { says: 'Step on stone', versions: 2, takes: 5, level: -30, reach: 18, game: true, vary: BODY },
  'step-snow': { says: 'Step on snow', versions: 2, takes: 5, level: -31, reach: 16, game: true, vary: BODY },
  'step-water': { says: 'Step in water', versions: 1, takes: 4, level: -28, reach: 20, game: true, vary: BODY },
  jump: { says: 'Jump', versions: 2, takes: 3, level: -31, reach: 14, game: true, vary: BODY },
  'land-soft': { says: 'Soft landing', versions: 1, takes: 3, level: -27, reach: 18, game: true, vary: BODY },
  'land-hard': { says: 'Hard landing', versions: 2, takes: 3, level: -20, reach: 30, game: true, vary: BODY },
  roll: { says: 'Roll', versions: 1, takes: 3, level: -28, reach: 14, game: false, vary: BODY },
  'sword-swish': { says: 'Sword swish', versions: 2, takes: 5, level: -25, reach: 24, game: true, vary: STEEL },
  'hit-body': { says: 'Blow on a body', versions: 2, takes: 4, level: -19, reach: 28, game: true, vary: BODY },
  'blade-on-blade': { says: 'Blade on blade', versions: 2, takes: 5, level: -19, reach: 36, game: true, vary: STEEL },
  'shuriken-throw': { says: 'Shuriken thrown', versions: 2, takes: 4, level: -26, reach: 20, game: true, vary: STEEL },
  'shuriken-wood': { says: 'Shuriken in wood', versions: 1, takes: 4, level: -22, reach: 30, game: true, vary: STEEL },
  'shuriken-stone': { says: 'Shuriken on stone', versions: 1, takes: 4, level: -23, reach: 30, game: true, vary: STEEL },
};

export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

/** Decibels to a factor. */
export const dB = (v: number): number => Math.pow(10, v / 20);
