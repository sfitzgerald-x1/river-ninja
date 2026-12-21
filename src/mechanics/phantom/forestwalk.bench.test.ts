// THE FOREST WALKS (the Mechanics Lead's rows beside the fighter's forestloop.bench): a player who only TRAVELS the forest
// road while the pursuing assassins chase him, 20 seeds, 6 pips — the journey's level, its real player (its stuck-player
// net and hazard returns are in player.ts and always on), the five forest groups with their authored pursuit.
//   SPRINTER, DODGING       — sprints the road; rolls sideways ~0.5 s into four tells in five.   bars: 0 deaths, median ≤ 1, worst ≤ 2 (the Lead's bar; what he does today)
//   SPRINTER, NEVER DODGING — sprints the road; never rolls.                                       bars: 0 deaths, median 2 pips
//   RUNNER                  — runs the road (no sprint), never dodges, never fights.              bars: 0 deaths, median ≤ 1, worst ≤ 3
// Every row: every walk ARRIVES or DIES inside its time (a walk that does neither FAILS, loudly — a runner standing in a
// crease is not a death); the warning before every hit ≥ 0.80 s; no start by a member inside its own cooldown; no start
// within PHANTOM_AI.pursueStartGap of another LIVING member's start (a re-planned mark is part of its attempt, not a new
// start); at most ONE landed cut an attempt; the idle meter's bounds (2+ alive ≤ 3.0 s; the last ≤ its cooldown + 1.5 s).
// Optional: P_RATE_REF (strike starts a minute on a reference build, the same seeds) — this build within ± 10 %.
// Run: FOREST_BENCH=1 [P_N=20] [P_BOT=sprinter|nododge|runner] npx vitest run src/mechanics/phantom/forestwalk.bench.test.ts
import { describe, expect, it } from 'vitest';
import type { Action, EnemySpawn } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Rng } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { LEG4_ROAD_LOOPED } from '../../world/relief.draft';
import { attackVanish, IdleMeter, type IdleEvent } from './idlemeter';
import { PHANTOM_AI } from './phantom';
import { setupReal, TESTKIT } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = (globalThis as B).process?.env ?? {};
// (E-SLEEP) P_ACT=1: core's actor activation on (sleepers thinned / paused far from the player); HASH lines compare it
TESTKIT.activation = env.P_ACT === '1';
/** FNV-1a over the player's position every step: activation on must give the same walk, tick for tick. */
const hashPos = (h: number, q: { x: number; y: number; z: number }) => { const s = `${q.x.toFixed(5)},${q.y.toFixed(5)},${q.z.toFixed(5)};`; for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619) >>> 0; return h; };
const GROUPS = [260, 261, 262, 301, 302];
type Bot = 'sprinter' | 'nododge' | 'runner';

function walk(bot: Bot) {
  const N = Number(env.P_N ?? 20);
  const PIPS = 6;
  const L = buildJourney(1) as B;
  const ids = LEG4_ROAD_LOOPED.map((q) => q.id);
  const a = ids.indexOf('snow-road'), b = ids.indexOf('snow-road-3');
  const pts: B[] = [];
  for (const q of LEG4_ROAD_LOOPED.slice(a, b + 1)) for (const [x, y, z] of q.points) if (!pts.length || Math.hypot(pts[pts.length - 1].x - x, pts[pts.length - 1].z - z) > 0.5) pts.push({ x, y, z });
  const wpts: B[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[i], p1 = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.z - p0.z) / 2));
    for (let k = 0; k < n; k++) wpts.push({ x: p0.x + ((p1.x - p0.x) * k) / n, y: p0.y + ((p1.y - p0.y) * k) / n, z: p0.z + ((p1.z - p0.z) * k) / n });
  }
  wpts.push(pts[pts.length - 1]);
  const endI = wpts.length - 1;
  const spawns: EnemySpawn[] = L.spawns.enemies.filter((e: B) => e.class === 'phantom' && e.ambush && GROUPS.includes(e.groupId));
  const out = { deaths: 0, pips: [] as number[], neither: [] as string[], minWarn: Infinity, starts: 0, hits: 0, pursuit: 0, cooldownStarts: [] as string[], gapViolations: [] as string[], twoCuts: [] as string[], maxGroup: 0, loneExcess: -Infinity, rows: [] as string[] };
  for (let seed = 1; seed <= N; seed++) {
    const w = setupReal(spawns, { ...wpts[0], y: wpts[0].y + 0.05 }, L) as B;
    const p = w.player;
    p.health.max = PIPS;
    p.health.hp = PIPS;
    const rng = new Rng(0xf0e57 + seed * 131);
    const rolls: number[] = [];
    const tellAt = new Map<number, number>();
    const phIds = new Set((w.phantoms as B[]).map((q) => q.id));
    const byId = (id: number) => (w.phantoms as B[]).find((q) => q.id === id);
    // ATTEMPTS: a pursuing member's start (its attack vanish, or a ground strike's tell) opens one; its next start closes it
    const lastStart = new Map<number, { t: number; id: number }>(); // per group
    const cutsThisAttempt = new Map<number, number>(); // per member
    const start = (id: number) => {
      const q = byId(id);
      if (!q || !q.pursuingNow) return;
      out.starts++;
      // (its own cooldown) a portal start only once its cooldown has run out
      if (q.seq === 'vanish' && (q.untilVanish ?? 0) > 1e-6) out.cooldownStarts.push(`seed ${seed} t ${w.sim.time.toFixed(2)} #${id} cooldown ${q.untilVanish.toFixed(2)}`);
      const prev = lastStart.get(q.groupId);
      if (prev && prev.id !== id) {
        const pq = byId(prev.id);
        if (pq && !pq.dead && w.sim.time - prev.t < PHANTOM_AI.pursueStartGap - 1 / 60 - 1e-6) out.gapViolations.push(`seed ${seed} t ${w.sim.time.toFixed(2)} #${prev.id} → #${id} ${(w.sim.time - prev.t).toFixed(2)} s`);
      }
      lastStart.set(q.groupId, { t: w.sim.time, id });
      cutsThisAttempt.set(id, 0);
    };
    w.sim.events.on('teleport', (e: B) => { if (e.phase === 'vanish' && phIds.has(e.actorId) && attackVanish(byId(e.actorId)?.seq ?? 'none')) start(e.actorId); });
    w.sim.events.on('enemyTelegraph', (e: B) => {
      if (!phIds.has(e.enemyId)) return;
      tellAt.set(e.enemyId, w.sim.time);
      if (byId(e.enemyId)?.ground) start(e.enemyId);
      if (bot === 'sprinter' && rng.next() >= 0.2) rolls.push(w.sim.time + Math.max(0.25 + rng.range(-0.04, 0.04), e.duration - 0.3 + rng.range(-0.05, 0.05)));
    });
    w.sim.events.on('hit', (e: B) => {
      if (e.targetId !== p.id || !phIds.has(e.attackerId) || !(e.damage > 0)) return;
      const t0 = tellAt.get(e.attackerId);
      if (t0 !== undefined) out.minWarn = Math.min(out.minWarn, w.sim.time - t0);
      if (byId(e.attackerId)?.pursuingNow) {
        out.hits++;
        const c = (cutsThisAttempt.get(e.attackerId) ?? 0) + 1;
        cutsThisAttempt.set(e.attackerId, c);
        if (c > 1) out.twoCuts.push(`seed ${seed} t ${w.sim.time.toFixed(2)} #${e.attackerId}`);
      }
    });
    // the idle meter (as the fighter bench feeds it)
    const meter = new IdleMeter();
    const idleEvents: IdleEvent[] = [];
    w.sim.events.on('teleport', (e: B) => {
      if (!phIds.has(e.actorId)) return;
      if (e.phase === 'vanish' && !attackVanish(byId(e.actorId)?.seq ?? 'none')) return;
      idleEvents.push({ kind: e.phase === 'vanish' ? 'start' : 'arrive', actorId: e.actorId });
    });
    w.sim.events.on('enemyTelegraph', (e: B) => { if (phIds.has(e.enemyId)) idleEvents.push({ kind: 'tell', actorId: e.enemyId }); });
    w.sim.events.on('teleportCancelled', (e: B) => { if (phIds.has(e.actorId) && e.reason !== 'hit' && e.reason !== 'death') idleEvents.push({ kind: 'cancelled', actorId: e.actorId }); });
    w.sim.events.on('swipe', (e: B) => { if (phIds.has(e.ownerId)) idleEvents.push({ kind: 'strike', actorId: e.ownerId }); });
    w.sim.events.on('hit', (e: B) => { if (e.targetId === p.id && phIds.has(e.attackerId) && e.damage > 0) idleEvents.push({ kind: 'hit', actorId: e.attackerId }); });
    let wp = 1, side = 1, n = 0;
    let trail = 2166136261 >>> 0;
    const hp0 = p.hp();
    const LIMIT = 60 * 240;
    for (; n < LIMIT && p.alive() && wp < endI; n++) {
      const t = w.sim.time;
      while (wp < endI && Math.hypot(wpts[wp].x - p.pos.x, wpts[wp].z - p.pos.z) < 1.8) wp++;
      const pur = (w.phantoms as B[]).filter((q) => !q.dead && q.awareness() !== 'unaware' && q.pursuingNow);
      if (pur.length) out.pursuit += 1 / 60;
      meter.frame(
        t,
        pur.map((q) => ({ id: q.id, seq: q.seq, seqT: q.seqT, cooldown: Math.max(0, q.untilVanish ?? 0), held: !!q.perchWait, noStrike: (q.noStrikeT ?? 0) > 0, sees: w.ctx().physics.lineOfSight({ x: q.pos.x, y: q.pos.y + 1.1, z: q.pos.z }, { x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z }) })),
        !!p.view?.().grounded,
        idleEvents.splice(0),
        `seed ${seed} t ${t.toFixed(2)}`,
      );
      const tgt = wpts[wp];
      const yaw = Math.atan2(tgt.x - p.pos.x, tgt.z - p.pos.z);
      const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
      const down: Action[] = [], pressed: Action[] = [];
      if (ri >= 0) { rolls.splice(ri, 1); side = -side; down.push(side > 0 ? 'right' : 'left', 'forward'); pressed.push('dodge'); }
      else if (bot === 'runner') down.push('forward');
      else down.push('forward', 'sprint');
      w.step(scriptedInput(down, pressed, [], yaw));
      trail = hashPos(trail, p.pos);
    }
    console.log(`HASH ${bot} seed ${seed} #${trail.toString(16)}`);
    meter.finish(`seed ${seed} end`);
    out.maxGroup = Math.max(out.maxGroup, meter.maxGroup);
    out.loneExcess = Math.max(out.loneExcess, meter.loneExcess);
    const dead = !p.alive(), arrived = wp >= endI;
    if (dead) out.deaths++;
    if (!dead && !arrived) out.neither.push(`seed ${seed}: NEITHER arrived nor died in ${(n / 60).toFixed(0)} s — at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(1)}), road point ${wp}/${endI}`);
    const pips = dead ? hp0 : hp0 - p.hp();
    out.pips.push(pips);
    out.rows.push(`seed ${seed}: ${dead ? 'DIED' : arrived ? 'arrived' : 'NEITHER'} ${(n / 60).toFixed(1)} s pips ${pips}`);
  }
  return out;
}

const median = (xs: number[]) => { const s = [...xs].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

describe.skipIf(env.FOREST_BENCH !== '1')('THE FOREST WALKS (pursuit on; 6 pips)', () => {
  for (const bot of (env.P_BOT ? [env.P_BOT] : ['sprinter', 'nododge', 'runner']) as Bot[])
    it(`${bot === 'sprinter' ? 'SPRINTER, DODGING' : bot === 'nododge' ? 'SPRINTER, NEVER DODGING' : 'RUNNER'}: every walk arrives or dies; its bars; the cadence; one cut an attempt; the idle bounds`, () => {
      const o = walk(bot);
      const rate = (o.starts / Math.max(1e-9, o.pursuit)) * 60;
      console.log(`WALK ${bot}\n${o.rows.join('\n')}\nWALK ${bot} TOTAL deaths ${o.deaths}/${o.pips.length} · pips median ${median(o.pips)} worst ${Math.max(...o.pips)} mean ${(o.pips.reduce((x, y) => x + y, 0) / o.pips.length).toFixed(2)} · strike starts ${rate.toFixed(1)}/min over ${o.pursuit.toFixed(0)} s · hits per start ${(o.hits / Math.max(1, o.starts)).toFixed(3)} (${o.hits}/${o.starts}) · shortest warning ${o.minWarn.toFixed(3)} s · idle 2+ ${o.maxGroup.toFixed(2)} s, last member over its bound ${o.loneExcess.toFixed(2)} s`);
      if (o.neither.length) console.log(`WALK ${bot} NEITHER:\n${o.neither.join('\n')}`);
      if (o.cooldownStarts.length || o.gapViolations.length || o.twoCuts.length) console.log(`WALK ${bot} CADENCE: own-cooldown ${o.cooldownStarts.join(' | ') || '-'} · start gap ${o.gapViolations.join(' | ') || '-'} · two cuts ${o.twoCuts.join(' | ') || '-'}`);
      expect(o.neither, 'a walk that neither arrives nor dies').toEqual([]);
      expect(o.deaths).toBe(0);
      if (bot === 'sprinter') { expect(median(o.pips)).toBeLessThanOrEqual(1); expect(Math.max(...o.pips)).toBeLessThanOrEqual(2); }
      if (bot === 'nododge') expect(median(o.pips)).toBe(2);
      if (bot === 'runner') { expect(median(o.pips)).toBeLessThanOrEqual(1); expect(Math.max(...o.pips)).toBeLessThanOrEqual(3); }
      expect(o.minWarn).toBeGreaterThanOrEqual(0.8 - 1e-6);
      expect(o.cooldownStarts).toEqual([]);
      expect(o.gapViolations).toEqual([]);
      expect(o.twoCuts).toEqual([]);
      expect(o.maxGroup).toBeLessThanOrEqual(3.0 + 1e-6);
      expect(o.loneExcess).toBeLessThanOrEqual(1e-6);
      if (env.P_RATE_REF) expect(Math.abs(rate / Number(env.P_RATE_REF) - 1)).toBeLessThanOrEqual(0.1);
    });
});
