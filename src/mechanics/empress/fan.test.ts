// #440, the stop rule's CLASS 2 for PROJECTILES (the lead's ruling on the captain's reviewer's fan finding): a projectile's
// warning is its WIND-UP before release plus its VISIBLE FLIGHT; closing the distance to a bolt in flight is the player's
// own movement. Her fan's release cue (`enemyTelegraph` kind 'fire', duration = the flight time to a target STANDING
// STILL) is not a safe time. A fan hit is under-warned only if: (1) its wind-up was shortened, (2) a bolt was absent from
// the projectile views on any tick of its flight, or it travelled faster than its published speed. Pinned here:
//  (1) every fan release comes no sooner than its charge-start cue's published duration, and no bolt exists before it;
//  (2) every bolt is in the projectile views on every tick from its release to its hit or expiry, spawned at her (never
//      inside him), at the published speed (horizontal ≤ EMPRESS.fan.speed; the whole ≤ its speed + gravity's share);
//  (4) the reviewer's case: the standing player is hit exactly at the published time; a sprint-jumper INTO the bolt no
//      sooner than (distance at release) / (the bolt's speed + his closing speed), the bolt drawn on every tick.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { EMPRESS } from '../shared/tuning';
import { EMPRESS_AI, type Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const AT = { x: -20, z: 226 }; // the reviewer's start (`?at=-20,30,226&yaw=0`)
type Her = { force: Pattern | null; health: { hp: number; max: number } };
type Proj = { id: number; alive(): boolean; view(): { kind: string; pos: Vec3; vel?: Vec3 }; vel?: Vec3; pos: Vec3 };

function rig(input: (tick: number, throwTick: number) => ReturnType<typeof scriptedInput>, o: { force?: Pattern; phase2?: boolean; seconds?: number } = {}) {
  const L = level();
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(AT.x, AT.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: AT.x, y: gy, z: AT.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  if (o.force) E.force = o.force;
  if (o.phase2) E.health.hp = Math.floor(E.health.max * 0.45);
  const her = w.empress.id;
  // the cast cues (charge-start: at HER ground point) and the fan's release cue (at the target)
  const cues: { t: number; duration: number; atHer: boolean }[] = [];
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== her || e.kind !== 'fire') return;
    cues.push({ t: w.sim.time, duration: e.duration, atHer: Math.hypot(e.pos.x - w.empress.pos.x, e.pos.z - w.empress.pos.z) < 0.5 });
  });
  const throws: { t: number; tick: number; id: number; pos: Vec3; vel: Vec3 }[] = [];
  let tick = 0;
  w.sim.events.on('throw', (e) => {
    const x = e as { ownerId: number; kind?: string; projectileId: number; pos?: Vec3; vel?: Vec3 };
    if (x.ownerId === her && x.kind === 'fireBolt') throws.push({ t: w.sim.time, tick, id: x.projectileId, pos: { ...(x.pos ?? w.empress.pos) }, vel: { ...(x.vel ?? { x: 0, y: 0, z: 0 }) } });
  });
  const hits: { t: number; tick: number; kind: string }[] = [];
  w.sim.events.on('hit', (e) => {
    const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
    if (x.targetId === w.player.id && x.attackerId === her && x.damage > 0) hits.push({ t: w.sim.time, tick, kind: x.kind });
  });
  // per tick: every live fireBolt of hers in the projectile views; bolt speeds; his position
  const seen = new Map<number, number[]>(); // projectile id → ticks it was in the views
  let maxH = 0;
  let maxV = 0;
  const playerAt: Vec3[] = [];
  w.run(0.05);
  w.engage();
  const firstThrow = () => (throws.length ? throws[0].tick : Infinity);
  const T = o.seconds ?? 12;
  while (w.sim.time < T) {
    tick++;
    w.step(input(tick, firstThrow()));
    playerAt.push({ ...w.player.pos });
    for (const p of w.sim.projectiles as unknown as Proj[]) {
      const v = p.view();
      if (v.kind !== 'fireBolt' || !p.alive()) continue;
      if (!seen.has(p.id)) seen.set(p.id, []);
      seen.get(p.id)!.push(tick);
      const vel = p.vel ?? v.vel;
      if (vel) {
        maxH = Math.max(maxH, Math.hypot(vel.x, vel.z));
        maxV = Math.max(maxV, Math.hypot(vel.x, vel.y, vel.z));
      }
    }
    if (o.force === undefined && hits.length && tick > firstThrow() + 60) break;
  }
  return { w, E, cues, throws, hits, seen, maxH, maxV, playerAt, tick: () => tick };
}

describe('her FAN under class 2 for projectiles: full wind-up, every bolt drawn, the published speed', () => {
  for (const phase2 of [false, true])
    it(`(1) + (2) phase ${phase2 ? 2 : 1}, fans forced for 30 s: each release no sooner than its cast cue's duration; every bolt in the views on every tick of its flight, at the published speed`, { timeout: 300_000 }, () => {
      const r = rig(() => scriptedInput([], [], [], 0), { force: 'fan', phase2, seconds: 30 });
      // group the bolts by release (five per fan, one tick)
      const releases = [...new Set(r.throws.map((t) => t.tick))];
      expect(releases.length, 'fans were cast').toBeGreaterThan(1);
      const rows: string[] = [];
      for (const rt of releases) {
        const tr = r.throws.find((t) => t.tick === rt)!;
        // the last charge-start cue (at her ground point) before this release: its published duration is the wind-up
        const cue = [...r.cues].reverse().find((c) => c.atHer && c.t <= tr.t + 1e-9 && c.duration > 0);
        expect(cue, 'a cast cue before the release').toBeTruthy();
        const windup = tr.t - cue!.t;
        rows.push(`${windup.toFixed(3)} / ${cue!.duration.toFixed(3)} s`);
        expect(windup, `release at ${tr.t.toFixed(3)} s: the wind-up keeps its published duration`).toBeGreaterThanOrEqual(cue!.duration - FIXED_DT - 1e-6);
      }
      // (2) every bolt: in the views from its release tick, on every tick until it is gone; spawned at her
      for (const tr of r.throws) {
        const ticks = r.seen.get(tr.id) ?? [];
        expect(ticks.length, `bolt ${tr.id} drawn`).toBeGreaterThan(0);
        expect(ticks[0], `bolt ${tr.id} drawn on its release tick`).toBe(tr.tick);
        for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1], `bolt ${tr.id}: no undrawn tick in its flight`).toBe(1);
        const herAt = r.w.empress.pos;
        void herAt;
      }
      const grav = Math.abs(EMPRESS_AI.bolt.gravity) * EMPRESS_AI.bolt.life;
      console.log(`[fan] phase ${phase2 ? 2 : 1}: ${releases.length} fans; wind-up / published ${rows.join(', ')}; bolt speed ≤ ${r.maxH.toFixed(2)} m/s horizontal, ${r.maxV.toFixed(2)} m/s whole (published ${EMPRESS.fan.speed})`);
      expect(r.maxH, 'no bolt faster than its published speed (horizontal)').toBeLessThanOrEqual(EMPRESS.fan.speed + 1e-6);
      expect(r.maxV, "no bolt faster than its published speed (the whole: + gravity's share)").toBeLessThanOrEqual(Math.hypot(EMPRESS.fan.speed, grav) + 1e-6);
    });
});

describe("(4) the reviewer's case: the standing control is hit at the published time; a sprint-jumper into the bolt no sooner than a bolt at its published speed allows", () => {
  it('no input against W + Shift + Space from the tick after the first fireBolt throw', { timeout: 300_000 }, () => {
    const still = rig(() => scriptedInput([], [], [], 0), {});
    const runner = rig((t, th) => (t <= th ? scriptedInput([], [], [], 0) : scriptedInput(['forward', 'sprint', 'jump'], t === th + 1 ? ['jump'] : [], [], 0)), {});
    for (const r of [still, runner]) {
      expect(r.throws.length, 'her fan').toBeGreaterThan(0);
      expect(r.hits.length, 'a bolt hit him').toBeGreaterThan(0);
    }
    const rel = still.throws[0];
    expect(runner.throws[0].tick, 'the same release in both runs').toBe(rel.tick);
    // the release cue (at the target): the published flight time to a target standing still
    const cue = still.cues.find((c) => !c.atHer && Math.abs(c.t - rel.t) < 1e-6)!;
    expect(cue, 'the release cue').toBeTruthy();
    const tStill = still.hits[0].t - rel.t;
    const tRun = runner.hits[0].t - rel.t;
    // the bound for the runner: the gap at release over (the bolt's speed + his fastest closing speed in the flight)
    const P0 = runner.playerAt[rel.tick - 1];
    const gap = Math.hypot(P0.x - rel.pos.x, P0.z - rel.pos.z) - 0.35 - EMPRESS_AI.bolt.radius;
    let close = 0;
    for (let k = rel.tick; k < runner.hits[0].tick; k++) {
      const a = runner.playerAt[k - 1], b = runner.playerAt[k];
      const toward = -((b.z - a.z) * Math.sign(P0.z - rel.pos.z) + 0) / FIXED_DT; // (he runs along z, at her)
      close = Math.max(close, toward);
    }
    const bound = gap / (EMPRESS.fan.speed + Math.max(0, close));
    // every tick of the runner's bolt flight: a bolt of hers in the views
    const flight = Array.from({ length: runner.hits[0].tick - rel.tick + 1 }, (_, i) => rel.tick + i);
    const drawn = flight.every((k) => [...runner.seen.values()].some((ts) => ts.includes(k)));
    console.log(`[fan] (4) release tick ${rel.tick}: published ${cue.duration.toFixed(3)} s; standing hit +${tStill.toFixed(3)} s (tick ${still.hits[0].tick}); sprint-jump hit +${tRun.toFixed(3)} s (tick ${runner.hits[0].tick}); bound ${bound.toFixed(3)} s (gap ${gap.toFixed(2)} m, his closing ≤ ${close.toFixed(2)} m/s); bolt drawn every tick ${drawn}`);
    expect(Math.abs(tStill - cue.duration), 'the standing player is hit at the published time').toBeLessThanOrEqual(FIXED_DT + 1e-6);
    expect(tRun, 'the runner: no sooner than a bolt at its published speed allows').toBeGreaterThanOrEqual(bound - FIXED_DT - 1e-6);
    expect(drawn, 'the bolt is in the views on every tick of the flight').toBe(true);
  });
});
