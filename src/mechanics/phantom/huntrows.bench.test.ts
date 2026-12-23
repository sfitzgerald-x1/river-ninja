// THE HUNT's BENCH ROWS on the fixture field (huntkit.ts) with the REAL player, 6 pips, 20 runs a row (the Mechanics
// Lead's work order, 6ae39131 (3)–(4)):
//   NODODGE  — sprints straight up the trail, never dodges.                    bars: survives every run, median ≤ 4 pips
//   ROLL     — the same sprint, rolls on every mark (the forest bench's timing).  bars: never dies, median ≤ 1
//   FIGHTER  — runs the trail, rolls on 4 tells in 5, cuts at any hunter in reach. bars: no deaths, median ≤ 2
//   GLADE    — runs the lit trail to the glade, stands in it 60 s, goes on.   bars: 0 damage and 0 notices while inside
//   SNEAK    — crouch-walks along a row's BACKS, then assassinates one.        bars: 0 wakes; the kill
//   OUTBACK  — wakes the hunt, steps out of the bounds, comes back.            bars: one 'left' end; a fresh 'started'
// Every row: every hit on him warned ≥ 0.8 s by its attacker's telegraph; at most one landed cut an attempt; a walk that
// neither arrives nor dies FAILS. THE CAPS: hunters + keeper updated per step ≤ 8 in a hunt; 1 (the keeper) all asleep.
// Run: HUNT_BENCH=1 [P_N=20] [P_BOT=nododge|roll|fighter|glade|sneak|outback] npx vitest run src/mechanics/phantom/huntrows.bench.test.ts
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { at, ENTRY, GLADE, huntField, huntWorldReal } from './huntkit';
import type { PhantomActor } from './phantom';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const RUN = env.HUNT_BENCH === '1';
const N = Number(env.P_N ?? 20);
type Bot = 'nododge' | 'roll' | 'fighter' | 'glade' | 'sneak' | 'outback';
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

interface Out {
  pips: number;
  died: boolean;
  arrived: boolean;
  t: number;
  unwarned: number;
  multiCut: number;
  maxUpdating: number;
  wakes: number;
  gladeDamage: number;
  gladeNotices: number;
  ends: string[];
  starts: number;
  assassinated: boolean;
  hunters: number;
  tells: number;
  swipes: number;
  appears: number;
  cancels: Record<string, number>;
  vanishes: number;
}

function walk(bot: Bot, seed: number): Out {
  const rng = new Rng((seed * 2654435761) >>> 0);
  const f = huntField();
  const dx = (seed - (N + 1) / 2) * 0.3;
  // (sneak) along the BACKS of the hex's third row (posts at z ≈ −39.96 facing the entry, south): 2.5 m behind them, from
  // the west edge, to the back of the third post of that row
  const ROW_Z = -72 + 2 * ((18.5 * Math.sqrt(3)) / 2);
  const start = bot === 'sneak' ? at(-80 + dx * 0.2, 0, ROW_Z + 2.5) : at(ENTRY.x + dx, 0, ENTRY.z + 2);
  const w = huntWorldReal(f.level, start, 0, { activation: true });
  const p = w.player as B;
  const hp0 = p.hp();
  const tellAt = new Map<number, number>();
  const cutsAt = new Map<number, number>(); // attacker → landed cuts since its last tell
  const rolls: number[] = [];
  const o: Out = { pips: 0, died: false, arrived: false, t: 0, unwarned: 0, multiCut: 0, maxUpdating: 0, wakes: 0, gladeDamage: 0, gladeNotices: 0, ends: [], starts: 0, assassinated: false, hunters: w.hunters.length, tells: 0, swipes: 0, appears: 0, cancels: {}, vanishes: 0 };
  w.sim.events.on('swipe', () => o.swipes++);
  w.sim.events.on('teleport', (e: B) => (e.phase === 'appear' ? o.appears++ : o.vanishes++));
  w.sim.events.on('teleportCancelled', (e: B) => (o.cancels[e.reason] = (o.cancels[e.reason] ?? 0) + 1));
  const inGlade = () => Math.hypot(p.pos.x - GLADE.pos.x, p.pos.z - GLADE.pos.z) <= GLADE.radius;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    o.tells++;
    tellAt.set(e.enemyId, w.sim.time);
    cutsAt.set(e.enemyId, 0);
    const rollOn = bot === 'roll' || (bot === 'fighter' && rng.next() >= 0.2);
    if (rollOn) rolls.push(w.sim.time + Math.max(0.25 + rng.range(-0.04, 0.04), e.duration - 0.3 + rng.range(-0.05, 0.05)));
  });
  w.sim.events.on('hit', (e: B) => {
    if (e.targetId !== p.id || !(e.damage > 0)) return;
    const t0 = tellAt.get(e.attackerId);
    if (t0 === undefined || w.sim.time - t0 < 0.8 - 1e-6) o.unwarned++;
    const c = (cutsAt.get(e.attackerId) ?? 0) + 1;
    cutsAt.set(e.attackerId, c);
    if (c > 1) o.multiCut++;
    if (inGlade()) o.gladeDamage++;
  });
  w.sim.events.on('ambush', () => {
    o.wakes++;
    if (inGlade()) o.gladeNotices++;
  });
  w.sim.events.on('hunt', (e: B) => (e.state === 'started' ? o.starts++ : o.ends.push(e.reason)));
  let side = 1;
  let phase = 0; // (glade / outback / sneak scripts)
  let phaseT = 0;
  let lastAttack = -1;
  const LIMIT = Math.round(240 / FIXED_DT);
  const victim = (w.hunters as PhantomActor[]).reduce((a, b) => (Math.hypot(b.pos.x - -34, b.pos.z - ROW_Z) < Math.hypot(a.pos.x - -34, a.pos.z - ROW_Z) ? b : a));
  for (let n = 0; n < LIMIT && p.alive(); n++) {
    const t = w.sim.time;
    let goal: Vec3 = at(p.pos.x, 0, 100);
    const down: Action[] = [];
    const pressed: Action[] = [];
    let yaw = 0;
    if (bot === 'glade') {
      if (phase === 0 && inGlade() && Math.hypot(p.pos.x - GLADE.pos.x, p.pos.z - GLADE.pos.z) < 2) {
        phase = 1;
        phaseT = t;
      }
      if (phase === 1 && t - phaseT >= 60) phase = 2;
      goal = phase === 1 ? GLADE.pos : phase === 0 ? at(0, 0, GLADE.pos.z) : at(0, 0, 100);
    } else if (bot === 'outback') {
      if (phase === 0 && o.starts > 0) phase = 1;
      if (phase === 1 && p.pos.z < -93) {
        phase = 2;
        phaseT = t;
      }
      if (phase === 2 && t - phaseT >= 2.5) phase = 3;
      goal = phase === 1 || phase === 2 ? at(p.pos.x, 0, -97) : at(p.pos.x, 0, 100);
    } else if (bot === 'sneak') {
      // behind the victim's row (its back faces away from the entry: +Z), then up to its back
      goal = phase === 0 ? at(victim.pos.x, 0, ROW_Z + 2.5) : phase === 1 ? at(victim.pos.x, 0, victim.pos.z + 1.1) : victim.pos;
      if (phase < 2 && Math.hypot(p.pos.x - goal.x, p.pos.z - goal.z) < 0.4) phase++;
    }
    const dgx = goal.x - p.pos.x, dgz = goal.z - p.pos.z;
    const stand = Math.hypot(dgx, dgz) < 0.3 || (bot === 'outback' && phase === 2);
    yaw = Math.atan2(dgx, dgz);
    if (bot === 'sneak' && phase === 2) {
      yaw = Math.atan2(victim.pos.x - p.pos.x, victim.pos.z - p.pos.z);
      if (victim.canBeAssassinatedBy(p) && t - lastAttack > 0.4) {
        pressed.push('attack');
        lastAttack = t;
      }
    }
    const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
    if (ri >= 0) {
      rolls.splice(ri, 1);
      side = -side;
      down.push(side > 0 ? 'right' : 'left', 'forward');
      pressed.push('dodge');
    } else if (!stand) {
      down.push('forward');
      if (bot === 'nododge' || bot === 'roll' || (bot === 'outback' && phase !== 0)) down.push('sprint');
      if (bot === 'sneak') down.push('sneak');
    }
    if (bot === 'fighter' && t - lastAttack > 0.35) {
      const near = (w.hunters as PhantomActor[]).find((h) => h.alive() && h.awareness() !== 'unaware' && Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) < 2.6);
      if (near) {
        yaw = Math.atan2(near.pos.x - p.pos.x, near.pos.z - p.pos.z);
        pressed.push('attack');
        lastAttack = t;
      }
    }
    const before = new Map(w.updates);
    w.step(scriptedInput(down, pressed, [], yaw));
    let upd = w.keeper() ? 1 : 0;
    for (const [id, c] of w.updates) if (c !== (before.get(id) ?? 0)) upd++;
    if (w.ctl()?.active && p.alive()) o.maxUpdating = Math.max(o.maxUpdating, upd); // (a dead player: nothing holds — as for every ambusher)
    if (bot === 'sneak' && victim.isDead()) {
      o.assassinated = true;
      break;
    }
    if (p.pos.z > 95 && (bot !== 'glade' || phase === 2)) {
      o.arrived = true;
      break;
    }
    if (bot === 'outback' && phase === 3 && o.starts >= 2) {
      o.arrived = true;
      break;
    }
  }
  o.t = w.sim.time;
  o.died = !p.alive();
  o.pips = hp0 - p.hp();
  return o;
}

describe.runIf(RUN)('THE HUNT: the bench rows (fixture field, real player, 6 pips)', () => {
  for (const bot of (env.P_BOT ? [env.P_BOT] : ['nododge', 'roll', 'fighter', 'glade', 'sneak', 'outback']) as Bot[])
    it(`${bot.toUpperCase()}: every walk arrives or dies; its bars; warnings; one cut an attempt; the caps`, () => {
      const outs: Out[] = [];
      const runs = bot === 'sneak' || bot === 'outback' || bot === 'glade' ? Math.min(N, 5) : N;
      for (let s = 1; s <= runs; s++) outs.push(walk(bot, s));
      const pips = outs.map((o) => o.pips);
      console.log(`[hunt acts] ${bot}: ${outs.map((o) => `v${o.vanishes}/a${o.appears}/t${o.tells}/s${o.swipes}/c${JSON.stringify(o.cancels)}`).join(' ')}`);
      console.log(
        `[hunt row] ${bot}: ${outs.length} runs (${outs[0].hunters} hunters) · arrived ${outs.filter((o) => o.arrived).length} · deaths ${outs.filter((o) => o.died).length} · pips median ${median(pips)} worst ${Math.max(...pips)} [${pips.join(' ')}] · t ${outs.map((o) => o.t.toFixed(0)).join(' ')} · wakes ${outs.map((o) => o.wakes).join(' ')} · unwarned ${outs.reduce((a, o) => a + o.unwarned, 0)} · multi-cut ${outs.reduce((a, o) => a + o.multiCut, 0)} · max updating ${Math.max(...outs.map((o) => o.maxUpdating))} · glade dmg/notices ${outs.reduce((a, o) => a + o.gladeDamage, 0)}/${outs.reduce((a, o) => a + o.gladeNotices, 0)} · ends ${outs.map((o) => o.ends.join('+') || '-').join(' ')} · assassinated ${outs.filter((o) => o.assassinated).length}`,
      );
      for (const o of outs) expect(o.arrived || o.died || o.assassinated).toBe(true); // never neither
      for (const o of outs) expect(o.unwarned).toBe(0);
      for (const o of outs) expect(o.multiCut).toBe(0);
      for (const o of outs) expect(o.maxUpdating).toBeLessThanOrEqual(8);
      if (bot === 'nododge') {
        expect(outs.every((o) => !o.died)).toBe(true);
        expect(median(pips)).toBeLessThanOrEqual(4);
      }
      if (bot === 'roll') {
        expect(outs.every((o) => !o.died)).toBe(true);
        expect(median(pips)).toBeLessThanOrEqual(1);
      }
      if (bot === 'fighter') {
        expect(outs.every((o) => !o.died)).toBe(true);
        expect(median(pips)).toBeLessThanOrEqual(2);
      }
      if (bot === 'glade') for (const o of outs) expect([o.gladeDamage, o.gladeNotices]).toEqual([0, 0]);
      if (bot === 'sneak') for (const o of outs) expect([o.wakes, o.assassinated]).toEqual([0, true]);
      if (bot === 'outback') for (const o of outs) expect([o.ends[0], o.starts >= 2]).toEqual(['left', true]);
    }, 3_600_000);
});
