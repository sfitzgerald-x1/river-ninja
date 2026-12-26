// THE DRILL YARD, the bandits' and their lieutenant's part, one row a rule, each with its control: the drill at the post (EnemySpawn.rest 'drill'), the yard's word
// (enemies/drillYard.ts, drillOrder: put in his ear here, when it is given is the runner's), and the way round ground that is not the battle's (Battle.yard).
import { expect, it, vi } from 'vitest';
import { FIXED_DT, type EnemySpawn, type Level, type NinjaClass, type Solid } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import * as stub from '../archer/testkit';
import { yawToward } from '../shared/targeting';
import type { BanditActor } from './bandit';
import { alertOn, at, flatLevel, setup, setupReal, solid, spawn } from './testkit';

type Order = { readonly last: boolean; readonly close: boolean } | undefined;
const ear = vi.hoisted(() => ({ word: undefined as unknown }));
vi.mock('../enemies/drillYard', () => ({ drillOrder: () => ear.word }));
const say = (o: Order) => void (ear.word = o);
const PI = Math.PI, SECS = (s: number) => Math.round(s / FIXED_DT);
const CLOSE: Order = { last: false, close: true }, LAST: Order = { last: true, close: false };

it('the drill is a pose on one clock: in the fight every man is the sentry he would be without it, step for step; one who sits is not (the control)', () => {
  /** The lieutenant before two rows of two; the real player runs up from before them and strikes. */
  const course = (rest?: EnemySpawn['rest']) => {
    say(undefined);
    const extra: Partial<EnemySpawn> = rest ? { rest } : {};
    const w = setupReal([spawn(900, at(0, 0, 36), PI, extra, 'lieutenant'), ...[[-1.5, 30], [1.5, 30], [-1.5, 33], [1.5, 33]].map(([x, z], i) => spawn(901 + i, at(x, 0, z), PI, extra))], at(0, 0, 4));
    const men = w.enemies as BanditActor[], steps: string[] = [];
    let alert = 0, early: { anims: string[]; clocks: number } | null = null;
    for (let k = 0; k < SECS(14); k++) {
      w.step(k < SECS(2.5) ? scriptedInput(['forward']) : k % 20 === 0 ? scriptedInput([], ['attack']) : emptyInput());
      if (k === SECS(0.5)) early = { anims: men.map((b) => b.view().anim), clocks: new Set(men.map((b) => b.view().animTime)).size };
      if (men.some((b) => b.awareness() === 'alert')) alert++;
      steps.push(JSON.stringify([w.player.pos, w.player.hp(), men.map((b) => [b.pos, b.yaw, b.hp(), b.awareness(), b.view().telegraph ?? null])]));
    }
    return { steps, alert, early };
  };
  const plain = course(), drilled = course('drill'), sits = course('sit');
  expect(drilled.early).toEqual({ anims: Array(5).fill('drill'), clocks: 1 });
  expect(plain.early!.anims).toEqual(Array(5).fill('idle'));
  expect(plain.alert).toBeGreaterThan(SECS(5)); // (they do fight)
  expect(drilled.steps.findIndex((s, i) => s !== plain.steps[i])).toBe(-1);
  expect(sits.steps.findIndex((s, i) => s !== plain.steps[i])).toBeGreaterThan(-1);
});

it('the yard’s word: the last come by themselves, one fallen behind comes round a wall, a lieutenant’s men leave their cover; without it none of them does (the control)', () => {
  /** 40 m off, unaware, his back to the player. */
  const last = (cls: NinjaClass, word: Order) => {
    say(undefined);
    const w = setup([spawn(900, at(0, 0, 40), 0, {}, cls)], at(0, 0, 0)), b = w.enemies[0] as BanditActor;
    w.step(emptyInput());
    say(word);
    for (let k = 0; k < SECS(10); k++) w.step(emptyInput());
    return distXZ(b.pos, w.player.pos);
  };
  /** Alert at 34 m, a wall 24 m wide between them: how many steps he was not alert, and the nearest he came. */
  const behind = (cls: NinjaClass, word: Order) => {
    say(undefined);
    const w = setup([spawn(900, at(0, 0, 34), PI, {}, cls)], at(0, 0, 0), flatLevel([solid(box3(-12, 0, 14, 12, 5, 14.6), 'stone')])), b = w.enemies[0] as BanditActor;
    w.step(emptyInput());
    alertOn(w, b);
    let near = Infinity, lost = 0;
    for (let k = 0; k < SECS(14); k++) {
      say(distXZ(b.pos, w.player.pos) <= 12 ? undefined : word); // (as the runner gives it: beyond 12 m)
      w.step(emptyInput());
      near = Math.min(near, distXZ(b.pos, w.player.pos));
      if (b.awareness() !== 'alert') lost++;
    }
    return { near, lost };
  };
  for (const cls of ['bandit', 'lieutenant'] as const) {
    expect(last(cls, LAST)).toBeLessThan(5);
    expect(last(cls, undefined)).toBe(40);
    const sent = behind(cls, CLOSE), plain = behind(cls, undefined);
    expect(sent.near).toBeLessThanOrEqual(12);
    expect(plain.lost).toBeGreaterThan(SECS(1));
    expect(sent.lost).toBeLessThan(plain.lost);
  }
  /** The player on a block nobody can climb, the lieutenant below him, his two men 40 m off behind a wall: how far off they end. */
  const covered = (word: Order) => {
    say(undefined);
    const level = flatLevel([solid(box3(-3, 0, -3, 3, 3, 3), 'stone'), solid(box3(-6, 0, 38, 6, 4, 38.6), 'stone')]);
    const w = setup([spawn(900, at(0, 0, 9), PI, {}, 'lieutenant'), spawn(901, at(-1, 0, 41), PI), spawn(902, at(1, 0, 41), PI)], at(0, 3, 0), level), men = w.enemies as BanditActor[];
    w.step(emptyInput());
    for (const b of men) alertOn(w, b);
    for (let k = 0; k < SECS(16); k++) {
      say(k > SECS(4) ? word : undefined);
      w.step(emptyInput());
    }
    return men.slice(1).map((b) => distXZ(b.pos, w.player.pos));
  };
  expect(Math.max(...covered(LAST))).toBeLessThan(8);
  expect(Math.min(...covered(undefined))).toBeGreaterThan(30);
});

it('up to a player on a walk, round a hole in the battle’s ground, in the yard and in a closed room (`room`): they stand beside him and nobody sets foot in it; in any other battle none gets there (the control)', () => {
  say(undefined);
  // the walk along the north (z 20 to 24), 2.5 m up, its only stair in the east; the hole x 0 to 9, from the wall 10 m out; the men come from the west
  let id = 9100;
  const stone = (b: ReturnType<typeof box3>): Solid => ({ id: id++, box: b, material: 'stone', tag: 'walk' });
  const stones = [stone(box3(-30, 0, 20, 30, 2.5, 24)), ...Array.from({ length: 10 }, (_, k) => stone(box3(18.75, 0, 16.4 + k * 0.36, 21.25, (k + 1) / 4, 20)))];
  const ground = [box3(-30, -2, -30, 0, 12, 24), box3(0, -2, -30, 9, 12, 10), box3(9, -2, -30, 30, 12, 24), box3(0, -2, 20, 9, 12, 24)];
  const he: Vec3 = { x: 11, y: 2.5, z: 22 };
  const play = (men: readonly NinjaClass[], kind: 'yard' | 'room' | null) => {
    const level: Level = { ...stub.flatLevel(stones), battles: [{ groupId: 84, gap: 0.4, ground, pressing: { max: 4, within: 6 }, ...(kind === 'yard' ? { yard: { blocks: [{ leader: 8501, ranks: [8502, 8503] }], raiseSec: 0, waysPerStep: 0 } } : kind === 'room' ? { room: true } : {}) }] };
    const w = stub.arena(men.map((cls, k): EnemySpawn => {
      const pos = { x: -20 + k * 2.5, y: 0, z: 13 };
      return { id: 8501 + k, kind: 'ninja', class: cls, pos, yaw: yawToward(pos, he), groupId: 84 };
    }), he, { level, player: 'stub' });
    const all = w.enemies as unknown as BanditActor[], beside = new Set<number>();
    let hole = 0;
    w.step();
    for (const a of all) a.notice(w.ctx() as never, { ...he }, 'group');
    for (let k = 0; k < SECS(14); k++) {
      Object.assign(w.player.pos, he);
      w.step();
      for (const { id: n, pos: q } of all) {
        if (q.x > 0 && q.x < 9 && q.z > 10 && q.z < 20) hole++;
        if (Math.abs(q.y - he.y) < 0.3 && distXZ(q, he) < 3) beside.add(n);
      }
    }
    return { beside: beside.size, hole };
  };
  for (const men of [['bandit', 'bandit', 'bandit'], ['lieutenant', 'bandit', 'bandit']] as const) {
    for (const kind of ['yard', 'room'] as const) {
      const { beside, hole } = play(men, kind);
      expect(beside).toBeGreaterThanOrEqual(2);
      expect(hole).toBe(0);
    }
    expect(play(men, null).beside).toBe(0);
  }
});

it('a marked bandit of the yard has his class\u2019s health and keeps his mark; in a battle without `yard` he still has 20 (the control); the lieutenant keeps his own', () => {
  say(undefined);
  const born = (yard: boolean, extra: Partial<EnemySpawn>) => {
    const level: Level = { ...stub.flatLevel([]), battles: [{ groupId: 84, gap: 0.4, ground: [box3(-30, -2, -30, 30, 12, 30)], ...(yard ? { yard: { blocks: [{ leader: 8501, ranks: [8502] }], raiseSec: 0, waysPerStep: 0 } } : {}) }] };
    const w = stub.arena([{ id: 8502, kind: 'ninja', class: 'bandit', pos: at(0, 0, 9), yaw: PI, groupId: 84, ...extra }], at(0, 0, 0), { level, player: 'stub' });
    const b = w.enemies[0] as unknown as BanditActor;
    return [b.hp(), b.maxHp(), b.fodder];
  };
  const [full] = born(false, {}) as [number];
  expect(full).toBeGreaterThan(20); // (or the cap would show nothing)
  expect(born(true, { fodder: true })).toEqual([full, full, true]);
  expect(born(false, { fodder: true })).toEqual([20, 20, true]);
  expect(born(true, { fodder: true, class: 'lieutenant' })).toEqual([...born(false, { class: 'lieutenant' })]);
});
