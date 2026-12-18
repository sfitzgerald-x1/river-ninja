// v4.8 (review of pick 2): a Phase end is judged against fire at the ACTUAL feet (ramps, stairs), the commit tick's own
// movement — v4.9: no rewinding; the END keeps PHASE_FIRE_CLEARANCE 0.3 m instead.
import { describe, expect, it } from 'vitest';
import type { Actor, Level, Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { fireField } from '../shared/fire';
import { TrainingDummy } from '../shared/testing/stubs';
import { flatLevel } from './kickkit';
import { inp, rig, type Rig } from './testkit';

const ctxOf = (r: Rig) => r.sim.context(inp({}), 1 / 60);
const light = (r: Rig, pos: Vec3, radius: number) =>
  fireField(r.sim.physics).ignite(ctxOf(r), { ownerId: 99, faction: 'enemy', pos, radius, duration: 30, hitKind: 'enemyFire' } as never);
/** Gap (m) from the body's footprint box at `p` to the nearest hostile patch edge (negative = overlapping). */
const gap = (r: Rig, p: Vec3) =>
  Math.min(...fireField(r.sim.physics).views().filter((v) => v.faction !== 'player').map((v) => Math.hypot(Math.max(0, Math.abs(v.pos.x - p.x) - 0.35), Math.max(0, Math.abs(v.pos.z - p.z) - 0.35)) - v.radius));
/** The footprint at the feet `p` grown by `grow`, sampled on an 11 × 11 grid, touches no hostile fire (y-aware, via burns). */
const clearOfFire = (r: Rig, p: Vec3, grow: number) => {
  const f = fireField(r.sim.physics);
  const c = ctxOf(r);
  const h = 0.35 + grow;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) if (f.burns(c, { x: p.x - h + (2 * h * i) / 10, y: p.y, z: p.z - h + (2 * h * j) / 10 }, 'player')) return false;
  return true;
};
function world(level: (l: Level) => void, from: Vec3 = { x: 0, y: 0, z: 0 }) {
  const kit = createCombatKit();
  const r = rig(from, { yaw: 0, level, combat: kit.combat, settle: 2 } as never);
  r.p.grantAbility('phase');
  // something has to age / burn the patches (in the game every fire user calls update)
  const burner = new TrainingDummy({ id: 9191, pos: { x: 40, y: 0, z: 40 } });
  burner.update = (c) => fireField(r.sim.physics).update(c);
  r.sim.add(burner as unknown as Actor);
  return r;
}
const phaseF = (r: Rig) => r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });

describe('v4.8: the fire at the end is judged at the actual feet', () => {
  for (const k of [0.2, 0.35, 0.5])
    it(`a ramp height = ${k} × z, a 2.2 m patch at z 7.9 on it: blocked or shortened, never in it; no pip over 60 idle ticks`, () => {
      const r = world((l) => {
        flatLevel([])(l);
        l.terrain = terrainFromFn(-20, -20, 0.5, 81, 81, (_x, z) => k * z);
      });
      light(r, { x: 0, y: k * 7.9, z: 7.9 }, 2.2);
      const hp0 = r.p.hud().hp;
      phaseF(r);
      expect(fireField(r.sim.physics).burns(ctxOf(r), r.p.pos, 'player')).toBe(false);
      if (r.events('abilityUsed').some((e) => e.id === 'phase')) expect(clearOfFire(r, r.p.pos, 0.1 - 1e-3)).toBe(true);
      r.run(60, { yaw: 0 });
      expect(r.p.hud().hp).toBe(hp0);
    });
  it('a stair (0.2 m risers, 0.3 m treads) with a patch on a tread: never ends in it; no pip over 60 idle ticks', () => {
    const steps: Solid[] = [];
    for (let i = 0; i < 30; i++) steps.push({ id: 9300 + i, box: box3(-4, -1, 1 + i * 0.3, 4, 0.2 * (i + 1), 1 + (i + 1) * 0.3), material: 'stone' } as Solid);
    const r = world(flatLevel(steps));
    const zf = 7.9;
    const tread = 0.2 * (Math.floor((zf - 1) / 0.3) + 1);
    light(r, { x: 0, y: tread, z: zf }, 2.2);
    const hp0 = r.p.hud().hp;
    phaseF(r);
    expect(fireField(r.sim.physics).burns(ctxOf(r), r.p.pos, 'player')).toBe(false);
    if (r.events('abilityUsed').some((e) => e.id === 'phase')) expect(clearOfFire(r, r.p.pos, 0.1 - 1e-3)).toBe(true);
    r.run(60, { yaw: 0 });
    expect(r.p.hud().hp).toBe(hp0);
  });
});

describe("v4.9: the END keeps 0.3 m from fire; the resolved step is never rewound", () => {
  const sprint = (r: Rig, n: number) => r.run(n, { yaw: 0, down: ['forward', 'sprint'] });
  it('at sprint, a radius-6 patch 9.951 m ahead: the published pose on the commit tick keeps ≥ 0.05 m', () => {
    const r = world(flatLevel([]));
    sprint(r, 30);
    light(r, { x: 0, y: 0, z: r.p.pos.z + 9.951 }, 6);
    r.step({ yaw: 0, down: ['forward', 'sprint', 'ability3'], pressed: ['ability3'] });
    expect(r.events('abilityUsed').some((e) => e.id === 'phase')).toBe(true);
    expect(gap(r, r.p.view().pos)).toBeGreaterThanOrEqual(0.05);
  });
  for (const run of [false, true])
    it(`starting inside a patch, a SEPARATE patch 10.351 m ahead${run ? ' at sprint' : ''}: the published footprint does not overlap it`, () => {
      const r = world(flatLevel([]));
      if (run) sprint(r, 30);
      const z0 = r.p.pos.z;
      light(r, { x: 0, y: 0, z: z0 }, 1);
      light(r, { x: 0, y: 0, z: z0 + 10.351 }, 6);
      r.step({ yaw: 0, down: ['forward', ...(run ? (['sprint'] as const) : []), 'ability3'], pressed: ['ability3'] });
      const far = fireField(r.sim.physics).views().find((v) => v.pos.z > z0 + 5)!;
      const p = r.p.view().pos;
      expect(Math.hypot(Math.max(0, Math.abs(far.pos.x - p.x) - 0.35), Math.max(0, Math.abs(far.pos.z - p.z) - 0.35)) - far.radius).toBeGreaterThanOrEqual(0);
    });
  it("the reviewer's repro 2 (a Phase just before a sprint-double-jump touchdown): contact state, events and resources are exactly the un-fired step's", () => {
    const go = (fire: boolean) => {
      const r = world(flatLevel([]));
      sprint(r, 12);
      let t = 0;
      for (; t < 150; t++) {
        r.step({ yaw: 0, down: ['forward', 'sprint', 'jump'], pressed: t === 0 || t === 14 ? ['jump'] : [] });
        const vy = r.p.body.vel.y;
        if (t > 20 && r.p.pos.y > 0.04 && r.p.pos.y < (-vy + 1) / 60 && vy < -3 && !r.p.body.grounded) break;
      }
      if (fire) light(r, { x: 0, y: 0, z: r.p.pos.z + 8.451 }, 2);
      const n0 = r.log.length;
      r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });
      const m = r.p.body as unknown as { grounded: boolean; vel: Vec3; airJumpAvailable: boolean; airDashAvailable: boolean; mode: string; snapResult?: string };
      const ground = r.sim.physics.groundHeight(r.p.pos.x, r.p.pos.z, r.p.pos.y + 0.01).y;
      return {
        t,
        snap: m.snapResult,
        grounded: m.grounded,
        mode: m.mode,
        vy: m.vel.y,
        airJump: m.airJumpAvailable,
        airDash: m.airDashAvailable,
        events: r.log.slice(n0).map((e) => e[0]).filter((k) => k !== 'fireZone' && k !== 'abilityUsed' && k !== 'teleport'),
        feetAboveGround: r.p.pos.y - ground,
      };
    };
    const a = go(false);
    const b = go(true);
    expect(b.t).toBe(a.t);
    expect(b.snap).toBe('applied');
    expect({ ...b, feetAboveGround: 0 }).toEqual({ ...a, feetAboveGround: 0 });
    // and no ghost: grounded only where the published feet actually rest on the ground
    if (b.grounded) expect(b.feetAboveGround).toBeLessThan(0.06);
    else expect(b.events).not.toContain('land');
  });
  it("the reviewer's repro 1 (an airborne Phase holding Space): the landing column below the END keeps 0.3 m from fire on the commit tick — what follows is ballistic (his own jump)", () => {
    const r = world(flatLevel([]));
    sprint(r, 12);
    for (let t = 0; t < 25; t++) {
      r.step({ yaw: 0, down: ['forward', 'sprint', 'jump'], pressed: t === 0 ? ['jump'] : [] });
      if (r.p.pos.y > 2.01) break;
    }
    light(r, { x: 0, y: 0, z: r.p.pos.z + 12.451 }, 6);
    // (the END the motor validated — combat's `to` is the published pose after the tick's own air movement)
    const m = r.p.body as unknown as { phaseEnd: (...a: unknown[]) => Vec3 | null };
    const orig = m.phaseEnd.bind(m);
    let endPose: Vec3 | null = null;
    m.phaseEnd = (...a: unknown[]) => (endPose = orig(...a));
    r.step({ yaw: 0, down: ['forward', 'ability3', 'jump'], pressed: ['ability3'] });
    expect(r.events('abilityUsed').some((x) => x.id === 'phase')).toBe(true);
    expect(endPose).not.toBeNull();
    const end = endPose! as Vec3;
    expect(end.y).toBeGreaterThan(1.5); // (an airborne end)
    const g = r.sim.physics.groundHeight(end.x, end.z, end.y + 0.01).y;
    expect(clearOfFire(r, { x: end.x, y: g, z: end.z }, 0.3 - 1e-3)).toBe(true);
    expect(clearOfFire(r, end, 0.3 - 1e-3)).toBe(true);
  });
});
