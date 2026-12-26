// A WAY ROUND GROUND THAT IS NOT THE BATTLE'S (the drill yard: the shrine's doorstep, a hole in its ground before the north wall). The player stands on a wall-walk 2.5 m
// up whose only stair is in the east; the men come from the west, and the shortest way to the stair leads straight over the hole. A way over it is none for them, and
// they stood below him for good. The stub player, put on his place before every step and whole; no runner.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level, type Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { arena, flatLevel } from '../archer/testkit';
import { yawToward } from '../shared/targeting';
import { BanditActor } from './bandit';

const G = 84, UP = 2.5, TREADS = 10;
/** The walk along the north (z 20 to 24), its stair at x 18.75 to 21.25, 3.6 m deep, solid to the ground as the yard's. */
const stones = (): Solid[] => {
  let id = 9100;
  const box = (b: ReturnType<typeof box3>): Solid => ({ id: id++, box: b, material: 'stone', tag: 'walk' });
  return [box(box3(-30, 0, 20, 30, UP, 24)), ...Array.from({ length: TREADS }, (_, k) => box(box3(18.75, 0, 16.4 + k * 0.36, 21.25, (UP * (k + 1)) / TREADS, 20)))];
};
/** The hole: x 0 to 9, from the wall 10 m out. */
const HOLE = { x0: 0, x1: 9, z0: 10 };
const inHole = (q: Vec3) => q.x > HOLE.x0 && q.x < HOLE.x1 && q.z > HOLE.z0 && q.z < 20;
const holed = [box3(-30, -2, -30, HOLE.x0, 12, 24), box3(HOLE.x0, -2, -30, HOLE.x1, 12, HOLE.z0), box3(HOLE.x1, -2, -30, 30, 12, 24), box3(HOLE.x0, -2, 20, HOLE.x1, 12, 24)];
const whole = [box3(-30, -2, -30, 30, 12, 24)];

type Cls = 'bandit' | 'lieutenant';
function play(men: readonly Cls[], he: Vec3, ground: ReturnType<typeof box3>[] | null, secs: number, yard = true) {
  const at = (k: number): Vec3 => ({ x: -20 + k * 2.5, y: 0, z: 13 });
  const base = flatLevel(stones());
  const level: Level = ground ? { ...base, battles: [{ groupId: G, gap: 0.4, ground, pressing: { max: 4, within: 6 }, ...(yard ? { yard: { blocks: [{ leader: 8501, ranks: men.slice(1).map((_, k) => 8502 + k) }], raiseSec: 0, waysPerStep: 0 } } : {}) }] } : base;
  const w = arena(men.map((cls, k): EnemySpawn => ({ id: 8501 + k, kind: 'ninja', class: cls, pos: at(k), yaw: yawToward(at(k), he), groupId: G })), he, { level, player: 'stub' });
  const all = w.enemies as unknown as BanditActor[], beside = men.map(() => Infinity), steps: string[] = [];
  let hole = 0;
  w.step();
  for (const a of all) a.notice(w.ctx() as never, { ...he }, 'group');
  for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
    Object.assign(w.player.pos, he);
    w.step();
    all.forEach((a, i) => {
      if (inHole(a.pos)) hole++;
      if (Math.abs(a.pos.y - he.y) < 0.3 && distXZ(a.pos, he) < 3) beside[i] = Math.min(beside[i], k * FIXED_DT);
    });
    steps.push(JSON.stringify(all.map((a) => [a.pos, a.yaw, a.awareness()])));
  }
  return { beside, hole, steps };
}
afterEach(() => void vi.restoreAllMocks());
/** The planner as it was: told nothing of any edge. */
const untold = () => vi.spyOn(BanditActor.prototype as unknown as { keepsGround(ctx: unknown, g: { off: unknown }): unknown }, 'keepsGround').mockImplementation((_ctx, g) => ((g.off = null), g));

/** Everything as it was: the planner told nothing, and a way over ground that is not his given up for good, wherever he goes. */
const asItWas = () => {
  const p = BanditActor.prototype as unknown as { offLimits(...a: unknown[]): boolean; refuseWay(at: unknown, gen: unknown, from: unknown, high: unknown): void };
  const off = p.offLimits, no = p.refuseWay;
  let over = false;
  untold();
  vi.spyOn(p, 'offLimits').mockImplementation(function (this: unknown, ...a) {
    const v = off.apply(this, a);
    over ||= v;
    return v;
  });
  vi.spyOn(p, 'refuseWay').mockImplementation(function (this: unknown, at, gen, from, high) {
    no.call(this, at, gen, over ? null : from, high);
    over = false;
  });
};

const THREE: readonly Cls[] = ['bandit', 'bandit', 'bandit'], LED: readonly Cls[] = ['lieutenant', 'bandit', 'bandit'];
/** Past the hole (the sanmon's east spot), nearer to the stair, and beyond the stair (the north-east walk). `control`: as it was, nobody gets up there. Not beyond the
 *  stair: there it lies across the straight line to him, and one who runs along that, with no way at all, stumbles up over its side (12.2 s; the old files the same). */
const SPOTS: readonly { name: string; he: Vec3; control: boolean }[] = [
  { name: 'just past the hole', he: { x: 11, y: UP, z: 22 }, control: true },
  { name: 'between the hole and the stair', he: { x: 15, y: UP, z: 22 }, control: true },
  { name: 'beyond the stair', he: { x: 27, y: UP, z: 22 }, control: false },
];
const BEYOND = SPOTS[2].he;

describe('up to a player on a walk, round a hole in the battle’s ground', () => {
  for (const { name, he, control } of SPOTS)
    for (const [who, men] of [['three bandits', THREE], ['the lieutenant and two bandits', LED]] as const)
      it(`${name}: ${who} stand beside him within 14 s, and nobody sets foot in the hole${control ? '; as it was, none ever does (the control)' : ''}`, () => {
        const told = play(men, he, holed, 14);
        expect(told.beside.filter((t) => t < Infinity).length).toBeGreaterThanOrEqual(2);
        expect(told.hole).toBe(0);
        if (!control) return;
        asItWas();
        expect(play(men, he, holed, 14).beside).toEqual(men.map(() => Infinity));
      });

  it('and by asking again alone, from where he has got to: past the hole a way to the stair is one for him', () => {
    untold();
    const { beside, hole } = play(THREE, BEYOND, holed, 14);
    expect(beside.some((t) => t < Infinity)).toBe(true);
    expect(hole).toBe(0);
  });

  it('where the battle’s ground has no hole, and where there is no battle, every step is as it was', () => {
    for (const ground of [whole, null]) {
      const now = play(LED, BEYOND, ground, 14);
      const spy = untold(), then = play(LED, BEYOND, ground, 14);
      spy.mockRestore();
      expect(now.beside.some((t) => t < Infinity)).toBe(true); // (they do come up: a way was asked for and walked)
      expect(now.steps.findIndex((s, k) => s !== then.steps[k])).toBe(-1);
    }
  });

  it('in a battle without `yard` nothing of it speaks: over the same hole every step is as it was, and nobody gets there', () => {
    for (const men of [THREE, LED]) {
      const now = play(men, SPOTS[0].he, holed, 14, false);
      asItWas();
      const then = play(men, SPOTS[0].he, holed, 14, false);
      vi.restoreAllMocks();
      expect(now.beside).toEqual(men.map(() => Infinity));
      expect(now.steps.findIndex((s, k) => s !== then.steps[k])).toBe(-1);
      expect(play(men, SPOTS[0].he, holed, 14).steps.some((s, k) => s !== then.steps[k])).toBe(true); // (with `yard` it does speak)
    }
  });
});
