// The four seasons he travels through: how much of each there is where he stands, and the single calls round him. Pure: no Web Audio, no DOM.
// Asking allocates nothing.
import type { LevelPath, Solid } from '../core/contract';
import { Rng, type Vec3 } from '../core/math';
import type { Cue } from './listen';
import { SOUNDS, dB, type BedName, type CallName } from './sounds';

/** A season's sounds lie in a file of its own. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** In the order he comes through them: a leg of the journey each; only summer has two, its forest, and within the village's walls and beyond them the village, the way on and the castle. */
export const STRETCHES = ['spring', 'summer', 'village', 'autumn', 'winter'] as const;
export type Stretch = (typeof STRETCHES)[number];
const LEG = [0, 1, 1, 2, 3];

export const NO_SEASON: readonly number[] = STRETCHES.map(() => 0);
const GLIDES = 30; // m to each side of a border: there one season fades into the next
const NEARS = 14; // m before the village's walls: there the forest fades into it. Not more: his road runs through the wood along the outside of them before it crosses the moat
const TALL = 6; // m: a wall, and no parapet of its bridge
const AHEAD = 120; // m from its border: a season's file is fetched

export class Seasons {
  /** z of the border between a leg and the next, three of them; none on a level without paths of all four legs, which has no seasons. */
  readonly borders: readonly number[] = [];
  /** The near corners (x, z) of the village's walls: within them is all that lies past one of them both ways, and past the last nothing else. */
  private readonly walls: { x: number; z: number }[] = [];
  private readonly shares = [...NO_SEASON];

  /** `garden`: the game's own answer (spring, summer, autumn, winter), which goes first; null where it has none. Without a village's walls among `solids` summer is all forest. */
  constructor(paths: readonly LevelPath[] | undefined, private readonly garden?: (x: number, z: number) => readonly number[] | null, solids: readonly Solid[] = []) {
    const from = [0, 0, 0, 0].map(() => Infinity), to = from.map(() => -Infinity);
    for (const { leg, points } of paths ?? []) if (leg) for (const { z } of points) {
      from[leg - 1] = Math.min(from[leg - 1], z);
      to[leg - 1] = Math.max(to[leg - 1], z);
    }
    if (!from.every(Number.isFinite)) return;
    this.borders = [0, 1, 2].map((n) => (to[n] + from[n + 1]) / 2);
    const [spring, summer] = this.borders;
    for (const { tag, box: { min, max } } of solids) if (tag === 'town-wall' && max.y - min.y >= TALL && min.z > spring && min.z < summer) this.walls.push({ x: min.x, z: min.z });
    if (this.walls.length) this.walls.push({ x: -Infinity, z: Math.max(...this.walls.map((w) => w.z)) });
  }

  /** How much of each stretch is heard here, at equal power: the squares add up to 1. The same array each time. */
  weights(x: number, z: number): readonly number[] {
    const { borders, shares } = this;
    if (!borders.length) return NO_SEASON;
    const known = this.garden?.(x, z);
    let before = 1; // the power of all that comes from here on
    for (let i = 0; i < shares.length; i++) {
      if (i === 2) continue;
      if (known) {
        shares[i] = known[LEG[i]];
        continue;
      }
      // (never more than before: so they add up to 1 also where two borders lie close together)
      const past = LEG[i] < borders.length ? Math.min(before, rise((z - borders[LEG[i]] + GLIDES) / (2 * GLIDES))) : 0;
      shares[i] = Math.sqrt(before - past);
      before = past;
    }
    // (the garden's summer is as the village's: there is no forest in it)
    const within = known ? 1 : shares[1] > 0 ? rise(1 - this.outside(x, z) / NEARS) : 0;
    shares[2] = shares[1] * Math.sqrt(within);
    shares[1] *= Math.sqrt(1 - within);
    return shares;
  }

  /** Which part of the snow that its height would give a place lies there: all; but where the game itself knows the season, only winter has any. */
  snowy(x: number, z: number): number {
    const known = this.garden?.(x, z);
    return known ? known[3] ** 2 : 1;
  }

  /** m to where the village begins; 0 in it and past it. */
  private outside(x: number, z: number): number {
    let d = Infinity;
    for (const w of this.walls) d = Math.min(d, Math.hypot(Math.max(0, w.x - x), Math.max(0, w.z - z)));
    return d;
  }

  /** Is he where the `f`th of `FILES` is heard, or so near that he may soon be? In the garden all lie side by side. */
  near(f: number, x: number, z: number): boolean {
    const { borders } = this;
    if (!borders.length) return false;
    const known = this.garden?.(x, z);
    if (known) return known.some((v) => v > 0);
    return LEG.some((n, i) => FILE_OF[i] === FILES[f] && (n === 0 || z >= borders[n - 1] - AHEAD) && (n === borders.length || z <= borders[n] + AHEAD));
  }
}
/** 0 to 1 as power: a sine, squared. */
const rise = (t: number): number => Math.sin((Math.min(1, Math.max(0, t)) * Math.PI) / 2) ** 2;

/** `gap`: s from one to the next; `far`: m from him over the ground; `up`: m above his feet. `crowns`: it comes from a tree that he can see near him, and where there is none it does not come.
 *  `alone`: s from its beginning in which nothing else calls; and it is never the same twice running, nor from the same side. `crosses`: it passes over him, to the other side. */
interface Call { name: CallName; gap: readonly [number, number]; far?: readonly [number, number]; up: readonly [number, number]; crowns?: true; alone?: number; crosses?: true }
interface Background { bed?: BedName; softer?: number; calls: readonly Call[]; wind: number; within?: number }
/** ALL THAT IS HEARD OF A SEASON; one can have nothing. `bed`: what lasts, `softer` by so many dB than its file is; `calls`: single sounds from places round him; both lie in the season's own file, which is fetched only
 *  if there is any of it. Of what lasts anywhere (lasting.ts) so much is left there: `wind`, in canes, in leaves and over snow;
 *  `within`: m, a waterfall is heard only so near (rivers, streams and camp fires carry no farther anywhere). */
export const BACKGROUND: Readonly<Record<Stretch, Background>> = {
  spring: {
    bed: 'season-spring',
    calls: [
      { name: 'call-spring', gap: [0.7, 2.4], far: [9, 16], up: [2, 7] },
      { name: 'call-cuckoo', gap: [60, 150], far: [25, 35], up: [2, 7] },
    ],
    wind: 1,
  },
  // (the user, of the two he heard: "A when in the forrest section, C when in the village/empress castle": the same cicadas, near and far)
  summer: { bed: 'season-summer', calls: [{ name: 'call-summer', gap: [20, 30], far: [9, 16], up: [3, 8] }], wind: 0 },
  village: {
    bed: 'season-summer', softer: 14.5,
    calls: [
      { name: 'call-summer', gap: [6, 12], far: [9, 16], up: [3, 8] },
      { name: 'call-leaves', gap: [6, 10], up: [2, 5], crowns: true },
    ],
    wind: 0,
  },
  // (the user: "Leave out the leaves in the forest too": single calls in the quiet, and nothing else)
  autumn: {
    calls: [
      { name: 'call-autumn', gap: [10, 20], far: [12, 22], up: [4, 9], alone: 5 },
      { name: 'call-cricket', gap: [15, 25], far: [14, 20], up: [0, 1], alone: 4 },
      { name: 'call-owl', gap: [40, 90], far: [25, 35], up: [4, 9], alone: 5 },
      { name: 'call-jay', gap: [90, 180], far: [12, 20], up: [4, 9], alone: 5 },
      { name: 'call-geese', gap: [180, 300], far: [16, 22], up: [14, 20], alone: 7, crosses: true },
    ],
    wind: 0,
  },
  winter: { calls: [], wind: 0, within: 35 }, // (the user: "Winter's wind is too loud, best to have no sound": what is right beside him stays)
};
export const CALLS = STRETCHES.flatMap((s, stretch) => BACKGROUND[s].calls.map((c) => ({ ...c, stretch })));
/** Which season's file a stretch is heard from, if any; and all of those. */
const FILE_OF = STRETCHES.map((s) => { const { bed, calls } = BACKGROUND[s], n = bed ?? calls[0]?.name; return n && SOUNDS[n].file; });
export const FILES = [...new Set(FILE_OF)].filter((f) => f !== undefined);
/** The beds, each with how loud it is in which stretch. */
export const BEDS = [...new Set(STRETCHES.map((s) => BACKGROUND[s].bed))].filter((n) => n !== undefined).map((name) => ({ name, gain: STRETCHES.map((s) => (BACKGROUND[s].bed === name ? dB(-(BACKGROUND[s].softer ?? 0)) : 0)) }));

/** The mean of what each season makes of something, by their shares; `none` where there are none. */
function mean(shares: readonly number[], of: (s: Background) => number, none: number): number {
  let power = 0, sum = 0;
  for (let i = 0; i < STRETCHES.length; i++) {
    const p = shares[i] * shares[i];
    if (p === 0) continue;
    power += p;
    sum += p * of(BACKGROUND[STRETCHES[i]]);
  }
  return power > 0 ? sum / power : none;
}
const wind = (s: Background): number => s.wind;
const wide = (s: Background): number => (s.within === undefined ? 1 : 0);
/** How much of the wind is left there. */
export const windLeft = (shares: readonly number[]): number => mean(shares, wind, 1);
/** How much of a waterfall is heard there as far as ever; the rest of it only within `CLOSE`. */
export const farLeft = (shares: readonly number[]): number => mean(shares, wide, 1);
export const CLOSE = BACKGROUND.winter.within!;
/** One bird of spring in three is answered, so soon (s), from the other side, give or take so much (radians). */
const ANSWERS = { one: 1 / 3, after: [0.35, 0.8], aside: 0.5 } as const;
const ASIDE = Math.PI / 3; // radians between one call and the next, at least
const MOST = 0.5; // a season calls only where its share is over this
const FIGHT = { pace: 0.5, gain: dB(-6) };
const LOOKS = 1; // s until it looks round for a tree again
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
  /** s in which nothing calls yet, because of the last one that wants to be alone; and which that was */
  private hush = 0;
  private last = -1;
  private readonly cue: Cue = { name: 'call-spring', x: 0, y: 0, z: 0, owner: NOBODY, own: false, gain: 1, speed: 1, after: 0 };

  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0x5ea50f); // (not the same dice as the engine's)
    this.left = CALLS.map(({ gap }) => this.rng.range(gap[0], gap[1]));
  }

  /** Every frame the game runs. `dt`: s since the last one; `x`, `y`, `z`: his feet. The cue is reused. */
  step(dt: number, x: number, y: number, z: number, shares: readonly number[], roof: boolean, fight: boolean, trees: { crown(x: number, y: number, z: number, rng: Rng): Vec3 | null }): Cue | null {
    if (roof) return null;
    const { rng, left, cue } = this;
    const run = Math.min(FRAME, Math.max(0, dt)) * (fight ? FIGHT.pace : 1);
    this.hush -= run;
    let n = -1; // (two that are due in one frame: the other comes in the next)
    for (let i = 0; i < CALLS.length; i++) if (shares[CALLS[i].stretch] > MOST && (left[i] -= run) <= 0 && !(i === this.last && !SOUNDS[CALLS[i].name].kin)) n = i;
    if (n < 0 || this.hush > 0) return null;
    const { name, stretch, gap, far, up, crowns, alone, crosses } = CALLS[n];
    const tree = crowns ? trees.crown(x, y, z, rng) : null;
    if (crowns && !tree) {
      left[n] = LOOKS; // (it comes when he is among trees again)
      return null;
    }
    let angle = rng.range(0, 2 * Math.PI);
    left[n] = rng.range(gap[0], gap[1]);
    if (name === 'call-spring') {
      if (this.answers) angle = this.angle + Math.PI + rng.range(-ANSWERS.aside, ANSWERS.aside);
      this.answers = !this.answers && rng.chance(ANSWERS.one);
      if (this.answers) left[n] = rng.range(ANSWERS.after[0], ANSWERS.after[1]);
      this.angle = angle;
    }
    if (alone) {
      this.hush = alone;
      this.last = n;
      this.angle = angle = this.angle + rng.range(ASIDE, 2 * Math.PI - ASIDE);
    }
    const d = far ? rng.range(far[0], far[1]) : 0;
    cue.name = name;
    cue.x = tree ? tree.x : x + Math.sin(angle) * d;
    cue.y = (tree ? tree.y : y) + rng.range(up[0], up[1]);
    cue.z = tree ? tree.z : z + Math.cos(angle) * d;
    cue.to = crosses && { x: 2 * x - cue.x, z: 2 * z - cue.z };
    cue.gain = shares[stretch] * (fight ? FIGHT.gain : 1);
    return cue;
  }
}
