// The four seasons he travels through: how much of each there is where he stands, and the single calls round him. Pure: no Web Audio, no DOM.
// Asking allocates nothing.
import type { LevelPath } from '../core/contract';
import { Rng } from '../core/math';
import type { Cue } from './listen';
import { dB, type BedName, type CallName } from './sounds';

/** In the order he comes through them: one leg of the journey each. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

export const NO_SEASON: readonly number[] = [0, 0, 0, 0];
const GLIDES = 30; // m to each side of a border: there one season fades into the next
const AHEAD = 120; // m from its border: a season's file is fetched

export class Seasons {
  /** z of the border between a leg and the next, three of them; none on a level without paths of all four legs, which has no seasons. */
  readonly borders: readonly number[] = [];
  private readonly shares = [0, 0, 0, 0];

  /** `garden`: the game's own answer, which goes first; null where it has none. */
  constructor(paths: readonly LevelPath[] | undefined, private readonly garden?: (x: number, z: number) => readonly number[] | null) {
    const from = SEASONS.map(() => Infinity), to = SEASONS.map(() => -Infinity);
    for (const { leg, points } of paths ?? []) if (leg) for (const { z } of points) {
      from[leg - 1] = Math.min(from[leg - 1], z);
      to[leg - 1] = Math.max(to[leg - 1], z);
    }
    if (from.every(Number.isFinite)) this.borders = [0, 1, 2].map((n) => (to[n] + from[n + 1]) / 2);
  }

  /** How much of each season is heard here, at equal power: the squares add up to 1. The same array each time. */
  weights(x: number, z: number): readonly number[] {
    const { borders, shares } = this;
    if (!borders.length) return NO_SEASON;
    const known = this.garden?.(x, z);
    if (known) return known;
    let before = 1; // the power of all that comes from here on
    for (let i = 0; i < shares.length; i++) {
      // (never more than before: so they add up to 1 also where two borders lie close together)
      const past = i < borders.length ? Math.min(before, Math.sin((Math.min(1, Math.max(0, (z - borders[i] + GLIDES) / (2 * GLIDES))) * Math.PI) / 2) ** 2) : 0;
      shares[i] = Math.sqrt(before - past);
      before = past;
    }
    return shares;
  }

  /** Is he in the `n`th season, or so near it that he may soon hear it? In the garden all four lie side by side. */
  near(n: number, x: number, z: number): boolean {
    const { borders } = this;
    if (!borders.length) return false;
    const known = this.garden?.(x, z);
    if (known) return known.some((v) => v > 0);
    return (n === 0 || z >= borders[n - 1] - AHEAD) && (n === borders.length || z <= borders[n] + AHEAD);
  }
}

/** `gap`: s from one to the next; `far`: m from him over the ground; `up`: m above his feet. */
interface Call { name: CallName; gap: readonly [number, number]; far: readonly [number, number]; up: readonly [number, number] }
/** ALL THAT IS HEARD OF A SEASON; one can have nothing. `bed`: what lasts; `calls`: single sounds from places round him; both lie in the season's own file, which is fetched only
 *  if there is any of it. Of what lasts anywhere (lasting.ts) so much is left there: `wind`, in canes, in leaves and over snow;
 *  `within`: m, a waterfall is heard only so near (rivers, streams and camp fires carry no farther anywhere). */
export const BACKGROUND: Readonly<Record<Season, { bed?: BedName; calls: readonly Call[]; wind: number; within?: number }>> = {
  spring: {
    bed: 'season-spring',
    calls: [
      { name: 'call-spring', gap: [0.7, 2.4], far: [9, 16], up: [2, 7] },
      { name: 'call-cuckoo', gap: [60, 150], far: [25, 35], up: [2, 7] },
    ],
    wind: 1,
  },
  summer: { calls: [], wind: 0.5 },
  autumn: { calls: [], wind: 0.5 },
  winter: { calls: [], wind: 0, within: 35 }, // (the user: "Winter's wind is too loud, best to have no sound": what is right beside him stays)
};
export const CALLS = SEASONS.flatMap((s, season) => BACKGROUND[s].calls.map((c) => ({ ...c, season })));
/** Has it a file at all? */
export const FILED = SEASONS.map((s) => !!BACKGROUND[s].bed || BACKGROUND[s].calls.length > 0);

/** The mean of what each season makes of something, by their shares; `none` where there are none. */
function mean(shares: readonly number[], of: (s: (typeof BACKGROUND)[Season]) => number, none: number): number {
  let power = 0, sum = 0;
  for (let i = 0; i < SEASONS.length; i++) {
    const p = shares[i] * shares[i];
    if (p === 0) continue;
    power += p;
    sum += p * of(BACKGROUND[SEASONS[i]]);
  }
  return power > 0 ? sum / power : none;
}
const wind = (s: (typeof BACKGROUND)[Season]): number => s.wind;
const wide = (s: (typeof BACKGROUND)[Season]): number => (s.within === undefined ? 1 : 0);
/** How much of the wind is left there. */
export const windLeft = (shares: readonly number[]): number => mean(shares, wind, 1);
/** How much of a waterfall is heard there as far as ever; the rest of it only within `CLOSE`. */
export const farLeft = (shares: readonly number[]): number => mean(shares, wide, 1);
export const CLOSE = BACKGROUND.winter.within!;
/** One bird of spring in three is answered, so soon (s), from the other side, give or take so much (radians). */
const ANSWERS = { one: 1 / 3, after: [0.35, 0.8], aside: 0.5 } as const;
const MOST = 0.5; // a season calls only where its share is over this
const FIGHT = { pace: 0.5, gain: dB(-6) };
const FRAME = 0.25; // s: no frame counts for more, so a pause does not either
const NOBODY = -1; // (no actor has this id)

/** When the next call comes, and from where. The time of each runs only while it may be heard: in its season, in the open, and at half the pace in a fight. */
export class Calls {
  private readonly rng: Rng;
  /** s until the next one of each */
  private readonly left: number[];
  /** the next one of spring is the answer to the last, which came from `angle` */
  private answers = false;
  private angle = 0;
  private readonly cue: Cue = { name: 'call-spring', x: 0, y: 0, z: 0, owner: NOBODY, own: false, gain: 1, speed: 1, after: 0 };

  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0x5ea50f); // (not the same dice as the engine's)
    this.left = CALLS.map(({ gap }) => this.rng.range(gap[0], gap[1]));
  }

  /** Every frame the game runs. `dt`: s since the last one; `x`, `y`, `z`: his feet. The cue is reused. */
  step(dt: number, x: number, y: number, z: number, shares: readonly number[], roof: boolean, fight: boolean): Cue | null {
    if (roof) return null;
    const { rng, left, cue } = this;
    const run = Math.min(FRAME, Math.max(0, dt)) * (fight ? FIGHT.pace : 1);
    let n = -1; // (two that are due in one frame: the other comes in the next)
    for (let i = 0; i < CALLS.length; i++) if (shares[CALLS[i].season] > MOST && (left[i] -= run) <= 0) n = i;
    if (n < 0) return null;
    const { name, season, gap, far, up } = CALLS[n];
    let angle = rng.range(0, 2 * Math.PI);
    left[n] = rng.range(gap[0], gap[1]);
    if (name === 'call-spring') {
      if (this.answers) angle = this.angle + Math.PI + rng.range(-ANSWERS.aside, ANSWERS.aside);
      this.answers = !this.answers && rng.chance(ANSWERS.one);
      if (this.answers) left[n] = rng.range(ANSWERS.after[0], ANSWERS.after[1]);
      this.angle = angle;
    }
    const d = rng.range(far[0], far[1]);
    cue.name = name;
    cue.x = x + Math.sin(angle) * d;
    cue.y = y + rng.range(up[0], up[1]);
    cue.z = z + Math.cos(angle) * d;
    cue.gain = shares[season] * (fight ? FIGHT.gain : 1);
    return cue;
  }
}
