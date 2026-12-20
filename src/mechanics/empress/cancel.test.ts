// EMPRESS-FAIR: `groundTellCancel` (#393). Every tell of hers carries a `tellId`; a warning that will not reach its danger is
// cancelled — once, strictly before its danger starts — and nothing of that tell ever hurts afterwards.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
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
type Her = { resetFight(ctx: unknown): void; die(ctx: unknown): void; choose: (...a: unknown[]) => unknown; pendingRelease: unknown };
function rig(pat: Pattern) {
  const L = level();
  const at = { x: -20, z: 226 };
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: at.x, y: gy, z: at.z }, playerYaw: 0 });
  w.empress.force = pat;
  const tells: { kind: string; tellId?: number; t: number; a: Vec3; b?: Vec3; dangerStart?: number }[] = [];
  const cancels: { tellId: number; t: number }[] = [];
  const hits: number[] = [];
  w.sim.events.on('groundTell', (e) => e.ownerId === w.empress.id && tells.push({ kind: e.kind, tellId: e.tellId, t: e.startTime ?? w.sim.time, a: e.a, b: e.b, dangerStart: e.dangerStart }));
  w.sim.events.on('groundTellCancel', (e) => e.ownerId === w.empress.id && cancels.push({ tellId: e.tellId, t: w.sim.time }));
  w.sim.events.on('hit', (e) => e.targetId === w.player.id && e.attackerId === w.empress.id && e.kind === 'enemyFire' && hits.push(w.sim.time));
  w.run(0.05);
  w.engage();
  const heal = () => (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    heal();
  };
  const untilTell = (kind: string) => {
    for (let i = 0; i < 12 * 60 && !tells.some((t) => t.kind === kind); i++) step();
    return tells.find((t) => t.kind === kind)!;
  };
  const place = (p: { x: number; z: number }) => {
    Object.assign(w.player.pos, { x: p.x, y: w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    (w.empress as unknown as { prevPlayerPos: unknown }).prevPlayerPos = { ...w.player.pos };
  };
  return { w, E: w.empress as unknown as Her, tells, cancels, hits, step, untilTell, place };
}

describe('EMPRESS-FAIR groundTellCancel: a warning that will not reach its danger is cancelled once, strictly before it, and never hurts', () => {
  it('every tell of hers carries a tellId unique for the run (ring, line, meteor)', () => {
    const ids = new Set<number>();
    for (const pat of ['ring', 'line'] as Pattern[]) {
      const r = rig(pat);
      const t = r.untilTell(pat === 'ring' ? 'fireRing' : 'fireLine');
      expect(typeof t.tellId).toBe('number');
      for (let i = 0; i < 60 * 6; i++) r.step();
      for (const x of r.tells) {
        expect(ids.has(x.tellId! * 10 + (pat === 'ring' ? 1 : 2))).toBe(false);
        ids.add(x.tellId! * 10 + (pat === 'ring' ? 1 : 2));
      }
      const own = r.tells.map((x) => x.tellId);
      expect(new Set(own).size).toBe(own.length);
    }
  });

  it("a break during the ring's windup: its warning is cancelled once at the break, before it would light; a player standing on its band is never hit by it", () => {
    const r = rig('ring');
    const t = r.untilTell('fireRing');
    r.place({ x: t.a.x + 8, z: t.a.z });
    // four shurikens in her windup: a break
    for (let k = 0; k < EMPRESS.levitate.breakShurikens; k++) deliverHit(r.w.ctx(), r.w.empress, makeHit(r.w.player, r.w.empress, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
    for (let i = 0; i < 60 * 3; i++) r.step();
    console.log(`[cancel] break: cancels ${JSON.stringify(r.cancels.map((c) => ({ id: c.tellId, before: +(t.t + EMPRESS_AI.ringWindup - c.t).toFixed(3) })))}, ring hits ${r.hits.length}`);
    expect(r.cancels.filter((c) => c.tellId === t.tellId).length).toBe(1);
    expect(r.cancels[0].t).toBeLessThan(t.t + EMPRESS_AI.ringWindup - 1e-9);
    expect(r.hits.length).toBe(0);
  });

  it('a ring refused at its release (admitted again on its last windup tick): cancelled on that tick, before it lights; nothing of it hurts', () => {
    const r = rig('ring');
    const t = r.untilTell('fireRing');
    r.place({ x: t.a.x + 8, z: t.a.z });
    const real = r.E.choose.bind(r.E);
    r.E.choose = (...a: unknown[]) => (a[1] === 'ring' ? null : real(...a)); // her fire / way-out rule refuses it now
    for (let i = 0; i < 60 * 3; i++) r.step();
    r.E.choose = real;
    console.log(`[cancel] refused: cancels ${r.cancels.length}, at ${r.cancels.map((c) => (c.t - t.t).toFixed(3)).join(',')} s after the warning; ring hits ${r.hits.length}`);
    expect(r.cancels.filter((c) => c.tellId === t.tellId).length).toBe(1);
    expect(r.cancels[0].t).toBeLessThan(t.t + EMPRESS_AI.ringWindup - 1e-9);
    expect(r.hits.length).toBe(0);
  });

  for (const how of ['her reset (a disengage)', 'her death', 'his death'] as const)
    for (const pat of ['ring', 'line'] as Pattern[])
      it(`${how} while her ${pat}'s warning is live: cancelled once, and it never hurts`, () => {
        const r = rig(pat);
        const t = r.untilTell(pat === 'ring' ? 'fireRing' : 'fireLine');
        // he stands where it would hurt
        if (pat === 'ring') r.place({ x: t.a.x + 8, z: t.a.z });
        else r.place({ x: (t.a.x + t.b!.x) / 2, z: (t.a.z + t.b!.z) / 2 });
        const ctx = r.w.ctx();
        if (how === 'her death') r.E.die(ctx);
        else if (how === 'his death') r.w.sim.events.emit('playerDied', { playerId: r.w.player.id } as never);
        else r.E.resetFight(ctx);
        const n0 = r.hits.length;
        for (let i = 0; i < 60 * 3; i++) r.w.step(scriptedInput([], [], [], 0));
        expect(r.cancels.filter((c) => c.tellId === t.tellId).length).toBe(1);
        expect(r.cancels[0].t).toBeLessThan(t.t + (t.dangerStart ?? 0) - 1e-9);
        expect(r.hits.length - n0).toBe(0);
      });

  it('a tell that LIT is never cancelled afterwards (her reset after the light: no cancel for it)', () => {
    const r = rig('line');
    const t = r.untilTell('fireLine');
    for (let i = 0; i < 60; i++) r.step(); // past its light
    r.E.resetFight(r.w.ctx());
    expect(r.cancels.filter((c) => c.tellId === t.tellId).length).toBe(0);
  });
});

describe("EMPRESS-FAIR groundTellCancel: the meteor's mark", () => {
  it("her strike called off (her reset / a disengage) while its mark is live: cancelled once, before its impact; the top is never struck", () => {
    const L = level();
    const w = court({ level: L, gates: 'swing', playerAt: { x: -34.25, y: 34.2, z: 225.75 }, playerYaw: 0 });
    const tells: { tellId?: number; t: number; dangerStart?: number }[] = [];
    const cancels: { tellId: number; t: number }[] = [];
    const hits: number[] = [];
    w.sim.events.on('groundTell', (e) => e.ownerId === w.empress.id && e.kind === 'meteor' && tells.push({ tellId: e.tellId, t: e.startTime ?? w.sim.time, dangerStart: e.dangerStart }));
    w.sim.events.on('groundTellCancel', (e) => e.ownerId === w.empress.id && cancels.push({ tellId: e.tellId, t: w.sim.time }));
    w.sim.events.on('hit', (e) => e.targetId === w.player.id && e.attackerId === w.empress.id && hits.push(w.sim.time));
    w.run(0.05);
    w.empress.notice(w.ctx(), { ...w.player.pos }, 'sight');
    for (let i = 0; i < 60 * 8 && !tells.length; i++) w.step(scriptedInput([], [], [], 0));
    expect(tells.length, 'her meteor marks his top').toBe(1);
    expect(typeof tells[0].tellId).toBe('number');
    const n0 = hits.length;
    (w.empress as unknown as Her).resetFight(w.ctx());
    for (let i = 0; i < 60 * 2; i++) w.step(scriptedInput([], [], [], 0));
    console.log(`[cancel] meteor: cancels ${cancels.length}, ${(tells[0].t + (tells[0].dangerStart ?? 0) - (cancels[0]?.t ?? NaN)).toFixed(3)} s before its impact; hits after ${hits.length - n0}`);
    expect(cancels.filter((c) => c.tellId === tells[0].tellId).length).toBe(1);
    expect(cancels[0].t).toBeLessThan(tells[0].t + (tells[0].dangerStart ?? 0) - 1e-9);
    expect(hits.length - n0).toBe(0);
  });
});
