// THE DRILL YARD: a bandit and a lieutenant who train at their posts (EnemySpawn.rest 'drill'), and the lieutenant's health by EnemySpawn.hpMul.
// The drill is a POSE on the sim's clock. In all he does and notices he is the standing sentry he would be without it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { BERSERK_RESPECT } from '../shared/berserkRespect';
import { BanditActor } from './bandit';
import { LIEUTENANT, type LieutenantActor } from './lieutenant';
import { at, flatLevel, setup, setupReal, spawn, type World } from './testkit';

const PI = Math.PI, SECS = (s: number) => Math.round(s / FIXED_DT);
const drill: Partial<EnemySpawn> = { rest: 'drill' };
/** The lieutenant before two rows of two, all with their backs to the player. */
const block = (extra: Partial<EnemySpawn>): EnemySpawn[] => [
  spawn(900, at(0, 0, 36), 0, extra, 'lieutenant'),
  ...[[-1.5, 30], [1.5, 30], [-1.5, 33], [1.5, 33]].map(([x, z], i) => spawn(901 + i, at(x, 0, z), 0, extra)),
];
const men = (w: World) => w.enemies as BanditActor[];
const poses = (w: World) => men(w).map((b) => b.view().anim);
const clocks = (w: World) => men(w).map((b) => b.view().animTime);

describe('training at his post', () => {
  for (const activation of [false, true])
    it(`all of a block in time, for 20 s, no blow and no warning (${activation ? 'asleep, as in the game' : 'awake'})`, () => {
      const w = setup(block(drill), at(0, 0, -50), flatLevel(), 0, { activation });
      const posts = men(w).map((b) => ({ ...b.pos }));
      w.step(emptyInput());
      let before = clocks(w)[0];
      for (let k = 0; k < SECS(20); k++) {
        w.step(emptyInput());
        expect(poses(w)).toEqual(Array(5).fill('drill'));
        const now = clocks(w);
        expect(new Set(now).size).toBe(1);
        expect(now[0] - before).toBeCloseTo(FIXED_DT, 9);
        before = now[0];
      }
      men(w).forEach((b, i) => expect(distXZ(b.pos, posts[i])).toBeLessThan(0.01));
      expect(w.events('enemyTelegraph', () => true)).toHaveLength(0);
      expect(w.events('swipe', () => true)).toHaveLength(0);
      for (const b of men(w)) expect([b.view().telegraph, b.view().attackPhase, b.awareness()]).toEqual([undefined, undefined, 'unaware']);
    });

  it('without the word they stand (the control)', () => {
    const w = setup(block({}), at(0, 0, -50));
    for (let k = 0; k < SECS(1); k++) w.step(emptyInput());
    expect(poses(w)).toEqual(Array(5).fill('idle'));
  });

  it('a noise: he breaks off in that step, and once back at his post he falls in with the others', () => {
    const w = setup(block(drill), at(0, 0, -50)), b = men(w)[1];
    for (let k = 0; k < SECS(3.3); k++) w.step(emptyInput());
    b.notice(w.ctx(), at(-9, 0, 30), 'noise');
    w.step(emptyInput());
    expect(b.awareness()).toBe('suspicious');
    expect(b.view().anim).not.toBe('drill');
    let away = 0, back = -1;
    for (let k = 0; k < SECS(60) && back < 0; k++) {
      w.step(emptyInput());
      away = Math.max(away, distXZ(b.pos, at(-1.5, 0, 30)));
      if (b.view().anim === 'drill') back = k;
    }
    expect(away).toBeGreaterThan(1); // (he had gone to look, or his coming back shows nothing)
    expect(back).toBeGreaterThan(0);
    for (let k = 0; k < 5; k++) {
      expect(new Set(clocks(w)).size).toBe(1);
      expect(distXZ(b.pos, at(-1.5, 0, 30))).toBeLessThanOrEqual(0.4);
      w.step(emptyInput());
    }
  });

  /** The real player runs up from before them and strikes; every step of everybody, but for the pose. */
  const course = (extra: Partial<EnemySpawn>) => {
    const spawns = block(extra).map((s) => ({ ...s, yaw: PI })), w = setupReal(spawns, at(0, 0, 4)), steps: string[] = [];
    let alert = 0;
    for (let k = 0; k < SECS(14); k++) {
      const input: InputState = k < SECS(2.5) ? scriptedInput(['forward']) : k % 20 === 0 ? scriptedInput([], ['attack']) : emptyInput();
      w.step(input);
      if (men(w).some((b) => b.awareness() === 'alert')) alert++;
      steps.push(JSON.stringify([w.player.pos, w.player.hp(), men(w).map((b) => [b.pos, b.yaw, b.hp(), b.awareness(), b.view().telegraph ?? null])]));
    }
    return { steps, alert };
  };
  it('in the fight he is the sentry he would be without it, step for step; one who sits is not (the control)', () => {
    const plain = course({}), drilled = course(drill), sits = course({ rest: 'sit' });
    expect(plain.alert).toBeGreaterThan(SECS(5));
    expect(drilled.steps.findIndex((s, i) => s !== plain.steps[i])).toBe(-1);
    expect(sits.steps.findIndex((s, i) => s !== plain.steps[i])).toBeGreaterThan(-1);
  });
});

describe('the lieutenant by hpMul', () => {
  const made = (extra: Partial<EnemySpawn>) => setup([spawn(900, at(0, 0, 10), PI, extra, 'lieutenant')], at(0, 0, 0)).enemies[0] as LieutenantActor;
  it('one and a half times his health; without it, and as one of the many, what he always had', () => {
    expect([{ hpMul: 1.5 }, {}, { hpMul: 1.5, fodder: true }].map((e) => [made(e).hp(), made(e).maxHp()])).toEqual([[195, 195], [LIEUTENANT.hp, LIEUTENANT.hp], [LIEUTENANT.hp, LIEUTENANT.hp]]);
  });
  it('and he bears as much more of a Berserk before he breaks away', () => {
    const state = (extra: Partial<EnemySpawn>, lost: number) => {
      const r = (made(extra) as unknown as { respect: { step(b: boolean, a: boolean): string; took(n: number): void } }).respect;
      r.step(true, true);
      r.took(lost);
      return r.step(true, true);
    };
    const lost = LIEUTENANT.hp * BERSERK_RESPECT.share + 1;
    expect(state({}, lost)).toBe('away');
    expect(state({ hpMul: 1.5 }, lost)).toBe('wary');
    expect(state({ hpMul: 1.5 }, 195 * BERSERK_RESPECT.share + 1)).toBe('away');
  });
});
