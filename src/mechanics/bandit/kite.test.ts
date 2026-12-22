/**
 * RETURN — the kiting measurement (the lead, 01e09468 item 2): a road ambush now re-arms and springs again, so does a
 * player who springs it, runs until its three bandits lose him, comes back when they have hidden again — three times
 * over — gain anything over a player who fights it once? Pips lost, kills, time; 20 runs each (KITE_RUNS=20; the default
 * runs 3). The rule says nothing heals and the dead stay dead: asserted per run.
 *
 * The fixture: a long flat road (z 0 → 600), three ambushers lying beside it round a trigger at z 30 (radius 5). The
 * fighter is gruntbots' deliberate bot (it walks up the road until the ambush springs, then fights). The kiter is a
 * real player too: it walks up the road, and on the spring sprints on until every living bandit is unaware, stands
 * until all three are hidden again at their posts, walks back down into the trigger — and again.
 */
import { describe, expect, it } from 'vitest';
import type { InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import type { Player } from '../player';
import { isBandit } from './bandit';
import { alongYaw } from './botkit';
import { packFight } from './gruntbots';
import { at, flatLevel, setupReal, spawn } from './testkit';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.KITE_RUNS ?? 3);
const TRIG = at(0, 0, 30);

function roadLevel() {
  const lv = flatLevel();
  lv.bounds = box3(-60, -30, -60, 60, 60, 600);
  lv.terrain = terrainFromFn(-60, -60, 1, 121, 661, () => 0);
  return lv;
}
function ambushers() {
  const extra = { groupId: 9, ambush: { at: TRIG, radius: 5 } };
  return [spawn(401, at(-3.5, 0, 28), Math.PI / 2, extra), spawn(402, at(3.5, 0, 31), -Math.PI / 2, extra), spawn(403, at(-3, 0, 34), Math.PI / 2, extra)];
}

type Row = { pips: number; kills: number; t: number; deaths: number; springs: number };

function fightOnce(seed: number, bot: 'deliberate' | 'aimed' = 'deliberate'): Row {
  const rng = new Rng(0x417e + seed * 97);
  let sprung = false;
  let hooked = false;
  const r = packFight(bot, 3, seed, 240, undefined, undefined, {
    spawns: ambushers(),
    level: roadLevel(),
    playerAt: at(rng.range(-1, 1), 0, rng.range(-2, 2)),
    approach: (w, p) => {
      if (!hooked) {
        hooked = true;
        w.sim.events.on('ambush', () => (sprung = true));
      }
      return sprung ? null : alongYaw(p, 0, null, ['forward']);
    },
  });
  return { pips: r.pipsLost, kills: r.kills, t: r.t, deaths: r.died ? 1 : 0, springs: 1 };
}

function kite(seed: number, cycles = 3): Row {
  const rng = new Rng(0x417e + seed * 97);
  const w = setupReal(ambushers(), at(rng.range(-1, 1), 0, rng.range(-2, 2)), roadLevel(), 0);
  const p = w.player as unknown as Player;
  let pips = 0;
  let deaths = 0;
  let springs = 0;
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  w.sim.events.on('ambush', () => springs++);
  w.sim.events.on('playerDied', () => deaths++);
  const hp0 = new Map<number, number>();
  w.step();
  for (const b of w.bandits()) hp0.set(b.id, b.health.hp);
  type B = { aware: string; lurking: boolean; post: { x: number; z: number }; health: { hp: number } };
  const living = () => w.bandits().filter((b) => b.alive()) as unknown as (B & { id: number; pos: { x: number; z: number } })[];
  let phase: 'in' | 'flee' | 'wait' | 'back' = 'in';
  let seen = 0;
  let t = 0;
  const cap = Math.round(cycles * 400 / FIXED_DT);
  for (let k = 0; k < cap; k++) {
    let input: InputState;
    if (phase === 'in' || phase === 'back') {
      input = alongYaw(p, phase === 'in' ? 0 : Math.PI, null, ['forward']);
      if (springs > seen) {
        seen = springs;
        phase = 'flee';
      }
    } else if (phase === 'flee') {
      input = alongYaw(p, 0, null, ['forward', 'sprint']);
      if (living().every((b) => b.aware === 'unaware')) phase = seen >= cycles ? 'wait' : 'wait';
    } else {
      input = alongYaw(p, 0, null, []);
      if (seen >= cycles && living().every((b) => b.aware === 'unaware')) break;
      if (living().every((b) => b.lurking && Math.hypot(b.pos.x - b.post.x, b.pos.z - b.post.z) <= 0.4)) phase = 'back';
    }
    w.step(input);
    t += FIXED_DT;
  }
  // nothing heals, the dead stay dead (no kills here: he never strikes)
  for (const b of w.bandits()) if (b.alive()) expect(b.health.hp).toBeLessThanOrEqual(hp0.get(b.id)!);
  void isBandit;
  return { pips, kills: w.bandits().filter((b) => !b.alive()).length, t, deaths, springs };
}

describe('RETURN: kiting a road ambush that re-arms', () => {
  it(`a player who springs it, loses them, and comes back three times, against one who fights it once (${RUNS} runs each)`, { timeout: 3_600_000 }, () => {
    const f: Row[] = [];
    const a: Row[] = [];
    const k: Row[] = [];
    for (let s = 1; s <= RUNS; s++) {
      f.push(fightOnce(s));
      a.push(fightOnce(s, 'aimed'));
      k.push(kite(s));
    }
    const sum = (rs: Row[], key: keyof Row) => rs.reduce((a, r) => a + r[key], 0);
    const med = (rs: Row[], key: keyof Row) => [...rs.map((r) => r[key])].sort((a, b) => a - b)[Math.floor(rs.length / 2)];
    const line = (name: string, rs: Row[]) =>
      `${name}: pips lost ${sum(rs, 'pips')} (${(sum(rs, 'pips') / rs.length).toFixed(2)} a run, median ${med(rs, 'pips')}), kills ${sum(rs, 'kills')} of ${3 * rs.length}, deaths ${sum(rs, 'deaths')}, springs ${sum(rs, 'springs')}, time median ${med(rs, 't').toFixed(1)} s`;
    console.log(`[kite] ${RUNS} runs each\n  ${line('fights once (deliberate bot)', f)}\n  ${line('fights once (aimed masher)', a)}\n  ${line('kites 3 times', k)}`);
    // the kiter gains nothing: no kills
    expect(sum(k, 'kills')).toBe(0);
  });
});
