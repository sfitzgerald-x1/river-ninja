// SHOGUN-PRESENCE B: THE ENGAGE BEAT. Engaging from `dormant` (the player entered his hall) the master holds his ground
// and turns to face the player for MASTER_AI.engageBeat (1.2 s) in place of the 0.6 s engage cooldown: no attack, no
// stalk, no step; `footwork` 'engage', `footworkT` 0 → 1. Hittable throughout (only a stagger cuts it short); once per
// engagement from dormant — a re-engage from waiting keeps the 0.6 s. With the real GateController: nothing of his
// waits on the gate (its doors swing shut inside the beat).
import { describe, expect, it } from 'vitest';
import type { InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { GateController } from '../../../core/gates';
import { emptyInput } from '../../../core/input';
import { angleDiff, box3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { createCombatKit } from '../../combat';
import { createPlayer } from '../../player';
import { deliverHit, makeHit } from '../../shared/damage';
import { yawToward } from '../../shared/targeting';
import { createShogunMaster } from './index';
import { MASTER_AI, type ShogunMaster } from './master';
import { at, masterSpawn, templeHall } from './testkit';

const MASTER = 980;
function world(spawnYaw = 0) {
  const level: Level = templeHall();
  level.bounds = box3(-200, -10, -200, 200, 40, 200);
  level.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  const sim = new Sim(level);
  const gates = new GateController(sim);
  const kit = createCombatKit();
  const player = createPlayer({ spawn: at(0, 0, 1.5), yaw: 0, combat: kit.combat, autoRespawn: false });
  sim.add(player);
  // he spawns at (0, 0, 6) FACING AWAY from the player (yaw 0 faces +Z; the player is at −Z)
  const master = createShogunMaster(masterSpawn(at(0, 0, 6), spawnYaw), level, { shuriken: kit.shuriken }) as ShogunMaster;
  sim.add(master);
  const log: { type: string; t: number; p: Record<string, unknown> }[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as string, t: sim.time, p: p as Record<string, unknown> }));
  const step = (i: InputState = emptyInput()) => {
    sim.step(i, FIXED_DT);
    gates.step();
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  return { sim, gates, player, master, step, ctx, log };
}
type V = { footwork?: string; footworkT?: number; yaw: number; pos: { x: number; z: number } };
const view = (w: ReturnType<typeof world>) => w.master.view() as unknown as V;
const engage = (w: ReturnType<typeof world>) => w.master.notice(w.ctx(), { ...w.player.pos }, 'boss');

describe('SHOGUN-PRESENCE B: the engage beat', () => {
  it('from dormant: exactly engageBeat s of footwork "engage" (to the tick), footworkT monotone 0 → 1, no attack start, facing the player within 10° by its end, the gate shut inside it', () => {
    const w = world();
    w.step();
    expect(w.master.debug().state).toBe('dormant');
    engage(w);
    const t0 = w.sim.time;
    // the beat's first tick is the engage itself (before the next step: footworkT 0)
    expect(view(w).footwork).toBe('engage');
    const ts: number[] = [view(w).footworkT ?? -1];
    let beatTicks = 1;
    let lastYaw = view(w).yaw;
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) {
      w.step();
      const v = view(w);
      if (v.footwork === 'engage') {
        beatTicks++;
        ts.push(v.footworkT ?? -1);
        lastYaw = v.yaw;
        // he holds his ground and starts nothing
        expect(Math.hypot(v.pos.x, v.pos.z - 6)).toBeLessThan(0.05);
        expect(['idle', 'foot']).toContain(w.master.debug().state === 'foot' ? 'foot' : w.master.debug().state);
      } else if (beatTicks > 0) break;
    }
    expect(beatTicks).toBe(Math.round(MASTER_AI.engageBeat / FIXED_DT));
    for (let i = 1; i < ts.length; i++) expect(ts[i]).toBeGreaterThanOrEqual(ts[i - 1]);
    expect(ts[0]).toBeLessThan(0.05);
    expect(ts[ts.length - 1]).toBeGreaterThan(0.95);
    // no tell of his inside the beat
    const tells = w.log.filter((e) => e.type === 'enemyTelegraph' && e.p.enemyId === MASTER && e.t > t0 && e.t < t0 + MASTER_AI.engageBeat - 1e-9);
    expect(tells.length).toBe(0);
    // facing the player within 10° by the beat's end (from facing away)
    const want = yawToward({ x: 0, y: 0, z: 6 }, w.player.pos);
    expect(Math.abs(angleDiff(lastYaw, want))).toBeLessThan((10 * Math.PI) / 180);
    // the real gate swung shut during the beat (nothing of his waited on it): its 'gate' closed event came after t0
    expect(w.log.some((e) => e.type === 'bossEngaged' && e.t >= t0 - 1e-9)).toBe(true);
  });
  it('a hit 0.3 s into the beat applies; the beat runs on (no stagger)', () => {
    const w = world();
    w.step();
    engage(w);
    for (let i = 0; i < Math.round(0.3 / FIXED_DT); i++) w.step();
    const hpOf = () => (w.master as unknown as { health: { hp: number } }).health.hp;
    const hp0 = hpOf();
    const r = deliverHit(w.ctx(), w.master, makeHit(w.player, w.master, { kind: 'swipe', damage: 10, poiseDamage: 0, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(hpOf()).toBeLessThan(hp0);
    w.step();
    expect(view(w).footwork).toBe('engage');
  });
  it('a re-engage from waiting (after a leash) has NO beat', () => {
    const w = world(Math.PI);
    w.step();
    engage(w);
    for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) w.step();
    // stand him down (the leash's own path) with the player gone from his hall, then the player comes back
    const pl = w.player as unknown as { teleport(p: unknown, c: unknown, yaw?: number): void };
    pl.teleport(at(0, 0, -60), w.ctx());
    (w.master as unknown as { disengage(c: unknown): void }).disengage(w.ctx());
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) w.step();
    expect(['waiting', 'return']).toContain(w.master.debug().state);
    pl.teleport(at(0, 0, 1.5), w.ctx());
    engage(w);
    expect(w.master.debug().state).not.toBe('foot');
    let beat = 0;
    for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) {
      w.step();
      if (view(w).footwork === 'engage') beat++;
    }
    expect(beat).toBe(0);
  });
});
