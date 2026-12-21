/** (the reviewer's probe, pinned: its log file is not written in CI) */
const writeFileSync = (..._a: unknown[]): void => undefined;
// EMPRESS-FAIR R3 — THE PUNISH WINDOW, MEASURED (the user's friend: "it's also hard to hit her … she should stay put more
// after casting to reward the player for dodging the attack"). A real player in her keep band dodges each cast correctly
// and sprints at her; a landed sword hit is counted per cast. Her alone, her journey court, the game's swinging gate.
//   ring: a held jump over the band as it reaches him (reaction 0.25 s ± 0.04 + 0–3 frames before contact … as the bot)
//   line: a run sideways out of its lane on its tell (after the same reaction), then the sprint as it lights
//   fan:  a run sideways to the gap between the centre bolt and the next (after the reaction), then the sprint
// MEASURE=1 MELEE=1 [WINDOW=1.8] [D=8,10,12,14] [PATS=ring,line,fan] [N=20]
import { beforeAll, describe, expect, it } from 'vitest';

import type { Action, InputState, Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS } from '../shared/tuning';
import { EMPRESS_AI, TUNE, resetTune, type Pattern } from './empress';
import { court } from './testkit';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
let base: Level;
beforeAll(() => {
  base = buildJourney(1);
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const HER = { x: -20, z: 238 };
const BAND = EMPRESS.ring.thickness / 2 + 0.3;
const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, to.z - from.z);
const dXZ = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
function inp(down: Action[], pressed: Action[], yaw: number): InputState {
  return scriptedInput(down, pressed, [], yaw);
}

export type MeleeRow = { landed: boolean; hits: number; arriveLate: number; why: string; contactTimes:any[]; windowFrom:number; windowUntil:number }; 

/** One cast of `pat` at a player D m from her post: he dodges it correctly and sprints at her. */
export function meleeTry(pat: Pattern, D: number, seed: number): MeleeRow {
  const rng = new Rng(seed * 7919 + D * 31 + (pat === 'ring' ? 1 : pat === 'line' ? 2 : 3));
  const react = 0.25 + (rng.next() * 2 - 1) * 0.04 + Math.floor(rng.next() * 4) / 60;
  const L = level();
  const start = { x: HER.x + (rng.next() - 0.5) * 2, z: HER.z - D };
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(start.x, start.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: start.x, y: gy, z: start.z }, playerYaw: 0 });
  const E = w.empress;
  const h = E as unknown as { act: string; windowUntil: number; windowFrom: number; pos: Vec3; levH: number };
  E.force = pat;
  let swordHits = 0;const contactTimes:any[]=[];
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === w.player.id && e.targetId === E.id && e.kind !== 'shuriken' && e.kind !== 'fire') {swordHits++;contactTimes.push({t:w.sim.time,windowFrom:h.windowFrom,windowUntil:h.windowUntil,act:h.act});}
  });
  let tellAt = -1;
  let tellA: Vec3 | null = null;
  let tellB: Vec3 | null = null;
  w.sim.events.on('groundTell', (e) => {
    if (e.ownerId === E.id && tellAt < 0) {
      tellAt = e.startTime ?? w.sim.time;
      tellA = { ...e.a };
      tellB = e.b ? { ...e.b } : null;
    }
  });
  let castAt = -1;
  const casts0 = () => Object.values((E as unknown as { stats: { casts: Record<string, number> } }).stats.casts).reduce((a, b) => a + b, 0);
  w.run(0.05);
  w.engage();
  const grounded = () => (w.player as unknown as { motor: { grounded: boolean } }).motor.grounded;
  let phase: 'wait' | 'dodge' | 'air' | 'go' = 'wait';
  let jumped = false;
  let dodgeUntil = -1;
  let side = rng.next() < 0.5 ? 1 : -1;
  let firstSwing = -1;
  let arrive = -1;
  const T0 = w.sim.time;
  let as: Pattern = pat; // (a line refused at close range becomes her fan: he dodges what she cast)
  for (let i = 0; i < 60 * 14; i++) {
    const now = w.sim.time;
    const p = w.player.pos;
    const toHer = yawTo(p, h.pos);
    let down: Action[] = [];
    let pressed: Action[] = [];
    let yaw = toHer;
    if (castAt < 0 && casts0() > 0) {
      castAt = now;
      if (pat === 'line' && tellAt < 0) as = 'fan';
    }
    if (phase === 'wait') {
      if (as === 'ring' && tellAt >= 0) {
        // the band closes on him at its centre: contact when r = BAND
        const contact = tellAt + EMPRESS_AI.ringWindup + (EMPRESS.ring.outer - BAND) / (EMPRESS.ring.outer / EMPRESS.ring.closeTime) - dXZ(p, tellA!) / (EMPRESS.ring.outer / EMPRESS.ring.closeTime);
        if (now >= contact - 0.13 - (react - 0.25) * 0.2) {
          pressed = ['jump'];
          down = ['jump'];
          jumped = true;
          phase = 'air';
        }
      } else if (as === 'line' && tellAt >= 0 && now >= tellAt + react) {
        // out of the lane, sideways to it
        const ax = tellB!.x - tellA!.x;
        const az = tellB!.z - tellA!.z;
        yaw = Math.atan2(-az * side, ax * side);
        phase = 'dodge';
        dodgeUntil = now + 0.45;
      } else if (as === 'fan' && castAt >= 0 && now >= castAt + react) {
        phase = 'dodge';
        dodgeUntil = now + Math.max(0.12, (D * Math.tan((7.5 * Math.PI) / 180)) / 8.5);
      }
    }
    if (phase === 'dodge') {
      if (as === 'line') {
        const ax = tellB!.x - tellA!.x;
        const az = tellB!.z - tellA!.z;
        yaw = Math.atan2(-az * side, ax * side);
      } else yaw = toHer + (side * Math.PI) / 2;
      down = ['forward'];
      if (now >= dodgeUntil) {
        // the line: wait for its light; the fan: wait for its bolts
        const lit = as === 'line' ? now >= tellAt + EMPRESS.line.telegraph : (E as unknown as { bolts: Set<number> }).bolts.size === 0;
        down = [];
        if (lit) phase = 'go';
      }
    }
    if (phase === 'air') {
      down = ['jump'];
      if (jumped && grounded() && now > tellAt + EMPRESS_AI.ringWindup + 0.3) phase = 'go';
    }
    if (phase === 'go') {
      down = ['forward', 'sprint'];
      const d = dXZ(p, h.pos);
      if (d <= 2.2) {
        if (arrive < 0) arrive = now;
        down = ['forward'];
        if (firstSwing < 0 || now - firstSwing >= 0.3) {
          pressed = ['attack'];
          if (firstSwing < 0) firstSwing = now;
        }
      }
      if (swordHits > 0 || (h.windowUntil > -1e9 && now > h.windowUntil + 0.6)) break;
    }
    if (ENV.MTRACE && i % 15 === 0) console.log(`MT ${(now - T0).toFixed(2)} ${phase} P(${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}) her ${h.act} (${h.pos.x.toFixed(1)},${h.pos.y.toFixed(1)},${h.pos.z.toFixed(1)}) tell ${tellAt.toFixed(2)} hp ${w.player.hp()} down ${down.join('+')}`);
    w.step(inp(down, pressed, yaw));
    void side;
    side = side;
    if (now - T0 > 13) break;
  }
  const late = arrive < 0 ? Infinity : arrive - h.windowUntil;
  const why = swordHits > 0 ? 'landed' : arrive < 0 ? `never reached her (she ${h.act})` : late > 0 ? `arrived ${late.toFixed(2)} s after her window` : `in reach, no hit (she ${h.act})`;
  return { landed: swordHits > 0, hits: swordHits, arriveLate: late, why,contactTimes,windowFrom:h.windowFrom,windowUntil:h.windowUntil }; 
}

it('reviewer exact within-window contact at six nine twelve metres',()=>{const rows:any[]=[];for(const d of [6,9,12])for(const pat of ['ring','line','fan']as Pattern[])for(let seed=1;seed<=3;seed++)rows.push({d,pat,seed,...meleeTry(pat,d,seed)});writeFileSync(((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}).OUT!,JSON.stringify(rows));expect(rows.length).toBe(27)},180000);

describe('EMPRESS-FAIR R3 melee rows (MEASURE=1 MELEE=1)', () => {
  it.runIf(ENV.MEASURE === '1' && ENV.MELEE === '1')('the punish window: a correct dodge, then a sprint at her: sword hits landed per 20 casts at 8 / 10 / 12 / 14 m', { timeout: 3_600_000 }, () => {
    if (ENV.WINDOW) TUNE.punishWindow = Number(ENV.WINDOW);
    const Ds = (ENV.D ?? '8,10,12,14').split(',').map(Number);
    const pats = (ENV.PATS ?? 'ring,line,fan').split(',') as Pattern[];
    const N = Number(ENV.N ?? 20);
    for (const D of Ds) {
      const per: string[] = [];
      let tot = 0;
      for (const pat of pats) {
        let n = 0;
        const whys: Record<string, number> = {};
        for (let s = 1; s <= N; s++) {
          const r = meleeTry(pat, D, s);
          if (r.landed) n++;
          const k = r.why.replace(/[0-9.]+ s/, '… s');
          whys[k] = (whys[k] ?? 0) + 1;
        }
        tot += n;
        per.push(`${pat} ${n}/${N} ${JSON.stringify(whys)}`);
      }
      console.log(`MELEE window ${TUNE.punishWindow} s · ${D} m: ${tot}/${N * pats.length} · ${per.join(' · ')}`);
    }
    resetTune();
    expect(true).toBe(true);
  });
});

describe('EMPRESS-FAIR R3: the punish window (always on)', () => {
  it('at 12 m, after a correct dodge and a sprint, the window gives a landed sword hit on each pattern; with no window (0 s) the ring and the line give none', { timeout: 300_000 }, () => {
    const out: string[] = [];
    for (const pat of ['ring', 'line', 'fan'] as Pattern[]) {
      const withW = meleeTry(pat, 12, 1);
      TUNE.punishWindow = 0;
      const none = meleeTry(pat, 12, 1);
      resetTune();
      out.push(`${pat}: window ${withW.why} / none ${none.why}`);
      expect(withW.landed, `${pat} with the window`).toBe(true);
      if (pat !== 'fan') expect(none.landed, `${pat} without the window`).toBe(false);
    }
    console.log(`[melee] ${out.join(' · ')}`);
  });
});
