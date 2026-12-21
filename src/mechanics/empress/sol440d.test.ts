// SOL's read of #440 @ e7c68ee3 (the lead's rulings):
// (1) CLASS 2 — THE TWO-CUT HURTS EXACTLY THE WEDGE IT PUBLISHES: a feet centre inside its published 2.8 m (range + 0.4),
//     140° wedge. The reviewer's case: startCut with him 2.00 m in front, his feet centre then held at 3.02 m on the same
//     bearing through the first cut: no pip (it took one on e7c68ee3); 2.79 m: a pip.
// (2) CLASS 3 — ONE LIT PREDICATE for the fire field (shared/fire.ts `isLit`): on the step a pip first becomes possible the
//     zone's view says `lit: true`, on the step before `lit: false`; ages within 1e-9 of `dangerStart` both sides.
// (3) The fan's target marker: her view publishes castPattern 'fan' / castPhase / castT / castAim through the wind-up.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, FireZoneView, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { fireField, isLit } from '../shared/fire';
import { EMPRESS } from '../shared/tuning';
import type { Pattern } from './empress';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.id === her.id).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
const AT = { x: -20, z: 226 };
type Her = { force: Pattern | null; pos: Vec3; yaw: number; prevPlayerPos: unknown; act: string; startCut(ctx: SimContext): boolean; view(): { castPattern?: string; castPhase?: string; castT?: number; castAim?: number } };
function rig() {
  const L = level();
  const probe = court({ level: L, gates: 'swing' });
  const gy = probe.sim.physics.groundHeight(AT.x, AT.z, 60).y;
  const w = court({ level: L, gates: 'swing', playerAt: { x: AT.x, y: gy, z: AT.z }, playerYaw: 0 });
  const E = w.empress as unknown as Her;
  const hits: { t: number; kind: string }[] = [];
  w.sim.events.on('hit', (e) => {
    const x = e as { targetId: number; attackerId?: number; kind: string; damage: number };
    if (x.targetId === w.player.id && x.attackerId === w.empress.id && x.damage > 0) hits.push({ t: w.sim.time, kind: x.kind });
  });
  const place = (p: { x: number; z: number }) => {
    Object.assign(w.player.pos, { x: p.x, y: w.sim.physics.groundHeight(p.x, p.z, 60).y, z: p.z });
    w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
    E.prevPlayerPos = { ...w.player.pos };
  };
  const step = () => {
    w.step(scriptedInput([], [], [], 0));
    (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
  };
  w.run(0.05);
  w.engage();
  return { w, E, hits, place, step };
}

describe('(1) the two-cut hurts exactly its published wedge (feet centre)', () => {
  for (const [d, want] of [
    [3.02, 0],
    [2.79, 1],
  ] as const)
    it(`startCut with him 2.00 m in front, then his feet centre held ${d} m out on the same bearing through the first cut: ${want ? 'a pip' : 'no pip'}`, { timeout: 300_000 }, () => {
      const { w, E, hits, place, step } = rig();
      for (let i = 0; i < 30; i++) step();
      const f = { x: Math.sin(E.yaw), z: Math.cos(E.yaw) };
      const o = { x: E.pos.x, z: E.pos.z };
      place({ x: o.x + f.x * 2.0, z: o.z + f.z * 2.0 });
      expect(E.startCut(w.ctx()), 'her cut started').toBe(true);
      const n0 = hits.length;
      const end = w.sim.time + EMPRESS.twoCut.telegraph + 0.1;
      while (w.sim.time < end) {
        place({ x: o.x + f.x * d, z: o.z + f.z * d });
        Object.assign(E.pos, { x: o.x, z: o.z }); // (she holds her ground: the reviewer's case measures the published radius)
        step();
      }
      const cuts = hits.slice(n0).filter((h) => h.kind === 'enemySlash').length;
      console.log(`[sol440d] two-cut, feet centre ${d} m out: ${cuts} pip(s)`);
      expect(cuts).toBe(want);
    });
});

describe('(2) one lit predicate: the view says lit on exactly the steps a pip is possible', () => {
  it("a grace patch: `lit` false on the step before its first possible pip, true on that step; isLit at dangerStart ± 1e-9", { timeout: 120_000 }, () => {
    // the predicate itself, at the tolerance
    const p = { born: 1.0, grace: 0.5 };
    expect(isLit(p, 1.5 - 2e-9)).toBe(false);
    expect(isLit(p, 1.5 - 0.5e-9)).toBe(true); // (within the field's 1e-9 tolerance: lit, as able() admits it)
    expect(isLit(p, 1.5 + 1e-9)).toBe(true);
    // in a court: a patch lit under him; per step, the view's `lit` against the first pip of that patch
    const { w, E, hits, step } = rig();
    for (let i = 0; i < 20; i++) step();
    const f = fireField(w.sim.physics);
    const id = (E as unknown as { ignite(ctx: SimContext, pos: Vec3, r: number): number | null }).ignite(w.ctx(), { ...w.player.pos }, 1.5)!;
    expect(id).not.toBeNull();
    const rows: { t: number; lit?: boolean; age: number; dangerStart?: number; pip: boolean }[] = [];
    for (let i = 0; i < 60; i++) {
      const n0 = hits.length;
      step();
      const v = f.views().find((z) => (z as { id: number }).id === id) as (FireZoneView & { id: number; lit?: boolean }) | undefined;
      if (!v) break;
      rows.push({ t: w.sim.time, lit: v.lit, age: v.age, dangerStart: v.dangerStart, pip: hits.length > n0 });
    }
    const first = rows.findIndex((r) => r.pip);
    expect(first, 'the patch burned him').toBeGreaterThan(0);
    console.log(`[sol440d] lit: step before the first pip lit=${rows[first - 1].lit} (age ${rows[first - 1].age.toFixed(12)}), the first pip's step lit=${rows[first].lit} (age ${rows[first].age.toFixed(12)}), dangerStart ${rows[first].dangerStart}`);
    expect(rows[first].lit, "lit on the step of the first pip").toBe(true);
    expect(rows[first - 1].lit, 'not lit on the step before').toBe(false);
    for (const r of rows) if (r.pip) expect(r.lit, `no pip while drawn unlit (t ${r.t.toFixed(3)})`).toBe(true);
  });
});

describe("(3) the fan's target marker: her view publishes the cast fields through the wind-up", () => {
  it("a forced fan: castPattern 'fan' with castPhase rise → charge (castT 0..1, castAim toward him), then 'release' in her cast pose", { timeout: 300_000 }, () => {
    const { w, E, step } = rig();
    E.force = 'fan';
    const phases: string[] = [];
    let aimOk = true;
    let released = false;
    for (let i = 0; i < 20 * 60 && !released; i++) {
      step();
      const v = E.view();
      if (v.castPattern === 'fan') {
        if (phases.at(-1) !== v.castPhase) phases.push(v.castPhase!);
        if (v.castT === undefined || v.castT < 0 || v.castT > 1) aimOk = false;
        if (v.castPhase === 'release') released = true;
        if (v.castPhase === 'charge' && v.castAim !== undefined) {
          const p = w.player.pos;
          const want = Math.atan2(p.x - E.pos.x, p.z - E.pos.z);
          const dYaw = Math.abs(Math.atan2(Math.sin(v.castAim - want), Math.cos(v.castAim - want)));
          if (dYaw > 0.6) aimOk = false;
        }
      }
    }
    console.log(`[sol440d] fan marker fields: phases ${phases.join(' → ')}; castT and castAim sane ${aimOk}`);
    expect(phases).toEqual(['rise', 'charge', 'release']);
    expect(aimOk).toBe(true);
  });
});
export type { Actor };
void FIXED_DT;
