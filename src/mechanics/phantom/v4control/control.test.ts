// THE CONTROL OF THE FROZEN PLAYERS' VERSION 4: in a fight with none of its four new answers in it (a wisp's rush, a sorcerer's bolts or rain, the
// Sorceress's wave or lights) he must be version 3 STEP FOR STEP. 20 fights against a berserker and 20 against a ronin, for each player, every one
// played by both versions, 60 s at most, on the flat arena, 5 hearts, Berserk whenever it is ready and the enemy within 4 m.
// On every step: both positions, both healths and his whole input, hashed.
// Run: PATHS=v4control npx vitest run src/mechanics/phantom/v4control/control.test.ts     (or ROWS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACTIONS, FIXED_DT, type EnemySpawn, type InputState } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { yawOf, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { createArcher } from '../../archer';
import { createBerserker } from '../../berserker';
import { createCombatKit } from '../../combat';
import { flatArena, type BenchEvent } from '../../combat/bench';
import { GameEye, senseFor, viewOf } from '../../combat/fighter';
import { createPlayer } from '../../player';
import { HEALTH_RULES } from '../../player/player';
import type { EnemyFactory } from '../../shared/enemy';
import { createWanderer } from '../../wanderer';
import { lagFrames } from '../standardPlayers.copy.testkit';
import { stretchPlayerV2, VERSION as V3 } from '../stretchPlayersV2.testkit';
import { stretchPlayerV4, VERSION as V4 } from '../stretchPlayersV4.testkit';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUN = (env.PATHS ?? '').includes('v4control') || env.ROWS === '1';

type Cls = 'archer' | 'berserker' | 'wanderer';
type Who = 'decent' | 'ordinary';
const FACTORY: Readonly<Record<Cls, EnemyFactory>> = { archer: createArcher, berserker: createBerserker, wanderer: createWanderer };
const FIGHTS = 20;
const HEARTS = 5;
const STEPS = Math.round(60 / FIXED_DT);
const APART = 7; // m, as the fight begins
const RAGE_WITHIN = 4; // m
const RAGE_EVERY = 0.3; // s between two presses (his hands' delay is shorter)

/** FNV-1a over the bits of every number. */
const f64 = new Float64Array(1), bits = new Uint32Array(f64.buffer);
function hash(xs: readonly number[]): number {
  let h = 2166136261;
  for (const x of xs) {
    f64[0] = x;
    h = Math.imul(h ^ bits[0], 16777619);
    h = Math.imul(h ^ bits[1], 16777619);
  }
  return h >>> 0;
}
/** All that an input says; null (nothing to do) is an answer of its own. */
const keysOf = (i: InputState | null): number[] =>
  i ? [1, i.move.x, i.move.y, i.cameraYaw, i.cameraPitch, ...ACTIONS.map((a) => (i.down[a] ? 1 : 0) + (i.pressed[a] ? 2 : 0) + (i.released[a] ? 4 : 0))] : [0];
const said = (i: InputState | null): string => (i ? ACTIONS.filter((a) => i.down[a] || i.pressed[a]).join('+') || 'no key' : 'nothing');

interface Played { steps: number[]; say: string[]; rages: number; end: 'won' | 'died' | 'time' }
function play(make: typeof stretchPlayerV2, cls: Cls, who: Who, seed: number): Played {
  const level = flatArena(), sim = new Sim(level);
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const kit = createCombatKit();
  kit.combat.grantAbility?.('berserk');
  const turn = seed * 2.399963; // (he comes from another side each time)
  const apart = cls === 'archer' ? 24 : APART;
  const at: Vec3 = { x: Math.sin(turn) * apart, y: 0, z: Math.cos(turn) * apart }, yaw = yawOf({ x: -at.x, y: 0, z: -at.z });
  const player = createPlayer({ spawn: at, yaw, combat: kit.combat, autoRespawn: false, maxHp: HEARTS });
  sim.add(player);
  // (an enemy's own pace follows from his id)
  const spawn: EnemySpawn = { id: 100 + seed * 7, kind: 'ninja', class: cls, pos: { x: 0, y: 0, z: 0 }, yaw: turn, groupId: 9 };
  const enemy = FACTORY[cls](spawn, level, { shuriken: kit.shuriken });
  sim.add(enemy);

  const eye = new GameEye(sim.physics, player, yaw), foes = [enemy];
  const him = make(who, { eye, seed, physics: sim.physics, view: viewOf(foes) });
  const lag = lagFrames(seed), queue: (InputState | null)[] = [];
  const out: Played = { steps: [], say: [], rages: 0, end: 'time' };
  sim.step(eye.see(null), FIXED_DT);
  enemy.notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'boss');
  let seen = 0, ragedAt = -Infinity;
  for (let n = 0; n < STEPS; n++) {
    const events = log.slice(seen);
    seen = log.length;
    const s = senseFor(sim, player, foes, events);
    let input = him.decide(s);
    const rage = s.abilities?.find((a) => a.id === 'berserk');
    if (rage?.unlocked && rage.cooldown <= 1e-6 && !((rage.active ?? 0) > 0) && s.t - ragedAt > RAGE_EVERY && s.dist(enemy) < RAGE_WITHIN) {
      ragedAt = s.t;
      const i = input ?? scriptedInput([], [], [], eye.cam.yaw);
      input = { ...i, down: { ...i.down, ability1: true }, pressed: { ...i.pressed, ability1: true } };
      out.rages++;
    }
    const keys = keysOf(input), what = said(input); // (now: the camera writes into it as it is sent)
    queue.push(input);
    sim.step(eye.see(queue.length > lag ? queue.shift()! : null), FIXED_DT);
    const p = player.pos, e = enemy.pos;
    out.steps.push(hash([p.x, p.y, p.z, e.x, e.y, e.z, player.hp(), enemy.hp(), ...keys]));
    out.say.push(`${what}; he at (${p.x.toFixed(3)}, ${p.z.toFixed(3)}) ${player.hp()} hp, the enemy at (${e.x.toFixed(3)}, ${e.z.toFixed(3)}) ${enemy.hp().toFixed(1)} hp`);
    if (!player.alive()) { out.end = 'died'; break; }
    if (!enemy.alive()) { out.end = 'won'; break; }
  }
  return out;
}
/** The first step on which they differ; −1: none, and equally long. */
function firstDiff(a: Played, b: Played): number {
  const n = Math.min(a.steps.length, b.steps.length);
  for (let i = 0; i < n; i++) if (a.steps[i] !== b.steps[i]) return i;
  return a.steps.length === b.steps.length ? -1 : n;
}

describe.runIf(RUN)('the frozen players: version 4 is version 3 where nothing new happens', () => {
  const rule = HEALTH_RULES.regenByWaiting;
  beforeAll(() => { HEALTH_RULES.regenByWaiting = false; });
  afterAll(() => { HEALTH_RULES.regenByWaiting = rule; });

  for (const cls of ['archer', 'berserker', 'wanderer'] as const)
    for (const who of ['decent', 'ordinary'] as const)
      it(`${who} against a ${cls === 'wanderer' ? 'ronin' : cls}: ${FIGHTS} fights, step for step`, () => {
        let diffs = 0, steps = 0, rages = 0;
        const ends = { won: 0, died: 0, time: 0 };
        for (let seed = 1; seed <= FIGHTS; seed++) {
          const a = play(stretchPlayerV2, cls, who, seed), b = play(stretchPlayerV4, cls, who, seed);
          steps += a.steps.length;
          rages += a.rages;
          ends[a.end]++;
          const i = firstDiff(a, b);
          if (i < 0) continue;
          diffs++;
          // (is it version 4, or is the fight itself not the same twice?)
          const again = firstDiff(a, play(stretchPlayerV2, cls, who, seed));
          console.log(`[v4control] ${who} ${cls} seed ${seed}: FIRST DIFFERENT STEP ${i} (${(i * FIXED_DT).toFixed(2)} s)\n  v3: ${a.say[i] ?? 'over'}\n  v4: ${b.say[i] ?? 'over'}\n  v3 played again: ${again < 0 ? 'the same as v3' : `differs from itself at step ${again}`}`);
        }
        console.log(`[v4control] ${who} ${cls}: ${FIGHTS} fights compared, identical step for step ${FIGHTS - diffs} of ${FIGHTS} · ${steps} steps · Berserk ${rages} times · won ${ends.won}, died ${ends.died}, time up ${ends.time} · '${V3}' / '${V4}'`);
        if (cls !== 'archer') expect(rages, 'Berserk was used').toBeGreaterThan(0);
        expect(diffs).toBe(0);
      }, 3_600_000);
});
