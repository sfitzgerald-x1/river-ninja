// Sol confirmation review of f13edf9: only STANDING refreshes the wall budget.
//  B  — a mantle / vault completion re-probes standable support under its destination (a removed platform → 'air').
//  S1 — land() and groundTick() share one predicate: centre over walkable support, or ≥ 2 of the 4 footprint corners,
//       held for ≥ 2 grounded steps (or a real landing): a toe on a sliver never refreshes, rebases or grants coyote.
//  S2 — a water-skim jump does not arm the post-jump run up.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);

describe('B: a mantle refreshes only onto a surface that is still there', () => {
  const platform = P(7001, -20, -1, 20, 20, 5, 23);
  const back = P(7002, -20, -1, 23, 20, 11.5, 29);
  /** The reviewer's repro; `keep`: the platform stays (moving sideways 0.5 m/s), else it is removed when the mantle starts. */
  const run = (keep: boolean, secondPressAt = 132) => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([back]) });
    r.sim.physics.setDynamicSolids([platform]);
    let mantleAt = -1;
    let completed: { mode: string; y: number; grounded: boolean } | null = null;
    let top = false;
    for (let i = 0; i < 360; i++) {
      if (mantleAt < 0 && r.p.motor.mode === 'mantle') mantleAt = i;
      if (keep) {
        const dx = 0.5 * i * (1 / 60);
        r.sim.physics.setDynamicSolids([{ ...platform, box: box3(-20 + dx, -1, 20, 20 + dx, 5, 23) }]);
      } else if (mantleAt >= 0) r.sim.physics.setDynamicSolids([]);
      const down: Action[] = ['forward', 'sprint'];
      const pressed: Action[] = [];
      if (i === 80) pressed.push('jump');
      if (i >= 80 && i <= 112) down.push('jump');
      if (i === secondPressAt) pressed.push('jump');
      if (i >= secondPressAt && i <= secondPressAt + 30) down.push('jump');
      const was = r.p.motor.mode;
      r.step({ down, pressed, yaw: 0 });
      if (was === 'mantle' && r.p.motor.mode !== 'mantle' && !completed) completed = { mode: r.p.motor.mode, y: r.p.pos.y, grounded: r.p.motor.grounded };
      if (topped(r, 11.5)) top = true;
    }
    return { r, mantleAt, completed, top };
  };
  it('the platform removed as the mantle starts: the mantle ends in the air (not grounded at y 5), and the 11.5 m top is never reached', () => {
    for (const press of [126, 129, 132, 135]) {
      const o = run(false, press);
      expect(o.mantleAt, 'the mantle started').toBeGreaterThan(0);
      expect(o.mantleAt).toBeLessThanOrEqual(112);
      expect(o.completed?.grounded, `press ${press}`).toBe(false);
      expect(o.completed?.mode, `press ${press}`).toBe('air');
      expect(o.top, `press ${press}`).toBe(false);
      expect(o.r.p.pos.y, `press ${press}: ends on the floor`).toBeLessThan(0.1);
    }
  });
  it('a RETAINED moving platform: the mantle completes on it (grounded at y ≈ 5.01)', () => {
    const o = run(true, 10_000);
    expect(o.completed?.mode).toBe('ground');
    expect(o.completed?.grounded).toBe(true);
    expect(o.completed?.y).toBeCloseTo(5.01, 1);
  });
  it('a vault over a 1 m wall lands beyond it on the ground, unchanged', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(7003, -5, 0, 8, 5, 1, 8.5)]) });
    let vaulted = false;
    let after: string | null = null;
    for (let i = 0; i < 120 && after === null; i++) {
      const was = r.p.motor.mode;
      r.step({ down: ['forward', 'sprint'], yaw: 0 });
      if (r.p.view().anim === 'vault') vaulted = true;
      if (was === 'mantle' && r.p.motor.mode !== 'mantle') after = r.p.motor.mode;
    }
    expect(vaulted).toBe(true);
    expect(after).toBe('ground');
    expect(r.p.pos.z).toBeGreaterThan(8.5);
    expect(r.p.pos.y).toBeLessThan(0.05);
  });
});

describe('S1: only a standable landing refreshes the budget', () => {
  const alley = (h: number, extra: Solid[]) => flatLevel([P(7101, -3, -1, -10, -1.5, h, 90), P(7102, 1.5, -1, -10, 3, h, 90), ...extra]);
  const sliver = P(7103, -1.5, 4.85, 23.12, -1.48, 5.05, 23.14);
  /** The reviewer's (b) alley script with the toe sliver, then a coyote jump toward +X from tick `t0` (± a search). */
  const toeRun = (h: number, t0: number, yawJ: number) => {
    const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level: alley(h, [sliver]) });
    let maxY = 0;
    for (let i = 0; i < 360; i++) {
      const pressed: Action[] = [13, 24, 45, 66, 87, 100, t0 + 1].includes(i) ? ['jump'] : [];
      const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
      const yaw = i > t0 ? yawJ : i >= 88 ? -Math.PI / 2 : -0.7;
      r.step({ down, pressed, yaw });
      maxY = Math.max(maxY, r.p.pos.y);
      if (topped(r, h)) return { top: true, maxY };
    }
    return { top: false, maxY };
  };
  it('the toe-contact alley (10 m and 7.5 m): the sliver never refreshes — the coyote jump toward +X never tops it (ticks 120–134, three headings)', () => {
    for (const h of [10, 7.5]) for (let t0 = 120; t0 <= 134; t0++) for (const yawJ of [0, Math.PI / 2, Math.PI / 4]) expect(toeRun(h, t0, yawJ).top, `${h} m t0 ${t0} yaw ${yawJ.toFixed(2)}`).toBe(false);
  });
  it('a toe resting on a crate corner (one footprint corner over it) is NOT standing: no refresh while it rests there', () => {
    const r = rig({ x: -0.3, y: 1.02, z: -0.3 }, { level: flatLevel([P(7104, 0, 0, 0, 1, 1, 1, { material: 'wood' as Solid['material'] })]) });
    r.run(20, {});
    if (r.p.motor.grounded && r.p.pos.y > 0.9) expect(r.p.body.wallHistory.standTicks).toBe(0);
  });
  it('the body centred near a crate corner (centre over the crate) IS standing: refreshed after 2 grounded steps', () => {
    const r = rig({ x: 0.1, y: 1.15, z: 0.1 }, { level: flatLevel([P(7105, 0, 0, 0, 1, 1, 1, { material: 'wood' as Solid['material'] })]) });
    r.until(() => r.p.motor.grounded, {}, 60);
    r.run(3, {});
    expect(r.p.pos.y).toBeGreaterThan(0.99);
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
    expect(r.p.body.wallHistory.baseY).toBeCloseTo(r.p.pos.y, 3);
  });
  it('walking along a 0.2 m-wide wall top: standing (refreshed) on every step after the first two', () => {
    const r = rig({ x: 0, y: 3.1, z: 0 }, { yaw: 0, level: flatLevel([P(7106, -0.1, 0, -5, 0.1, 3, 40)]) });
    r.until(() => r.p.motor.grounded, {}, 60);
    for (let i = 0; i < 90; i++) {
      r.step({ move: { x: 0, y: 0.4 }, yaw: 0 });
      if (i >= 2) {
        expect(r.p.motor.grounded, `step ${i}`).toBe(true);
        expect(r.p.body.wallHistory.standTicks, `step ${i}`).toBeGreaterThanOrEqual(2);
        expect(r.p.body.wallHistory.baseY, `step ${i}`).toBeCloseTo(r.p.pos.y, 3);
      }
    }
  });
  it('a real 0.6 m ledge mid-wall DOES refresh: jump from the floor onto it → standing, height origin rebased to the ledge', () => {
    const r = rig({ x: -3, y: 0, z: 10 }, { yaw: Math.PI / 2, level: flatLevel([P(7107, 1.5, 0, -10, 3, 12, 40), P(7108, 0.9, 0, -10, 1.5, 1.6, 40)]) });
    expect(r.p.body.wallHistory.baseY).toBeCloseTo(0, 2);
    let jumped = false;
    for (let i = 0; i < 120 && !(jumped && r.p.motor.grounded && r.p.pos.y > 1.5); i++) {
      const press = !jumped && r.p.motor.grounded && r.p.pos.x > -0.6;
      if (press) jumped = true;
      r.step({ down: press || jumped ? ['forward', 'jump'] : ['forward'], pressed: press ? ['jump'] : [], yaw: Math.PI / 2 });
    }
    expect(r.p.pos.y).toBeCloseTo(1.601, 2);
    expect(r.p.pos.x).toBeGreaterThan(0.9);
    r.run(3, {});
    expect(r.p.body.wallHistory.standTicks).toBeGreaterThanOrEqual(2);
    expect(r.p.body.wallHistory.baseY).toBeCloseTo(r.p.pos.y, 3);
  });
});

describe('S2: a water-skim jump does not arm the run up', () => {
  it('sprint onto the river, jump off the skim head-on into a 6.5 m plain wall: no vertical run, never on top', () => {
    const level = (l: Level) => {
      l.terrain = terrainFromFn(-40, -40, 1, 81, 121, () => -2);
      l.rivers = [{ points: [{ x: -40, y: 10 }, { x: 40, y: 10 }], widths: [40, 40], surfaceY: [0, 0], flow: 0 }];
      l.zones = [];
      l.solids = [P(7201, -40, -3, -40, 40, 0, -5, { material: 'stone' as Solid['material'] }), P(7202, -20, -3, 0, 20, 6.5, 2)];
      l.checkpoints = [];
      l.spawns.enemies = [];
      l.forts = [];
      l.decor = [];
    };
    for (const jumpZ of [-7, -5.5, -4, -2.5]) {
      const r = rig({ x: 0, y: 0.01, z: -30 }, { yaw: 0, level });
      let jumped = false;
      let skimmed = false;
      let ranUp = false;
      for (let i = 0; i < 400; i++) {
        if (r.p.motor.skimming) skimmed = true;
        const press = !jumped && r.p.motor.skimming && r.p.pos.z >= jumpZ;
        if (press) jumped = true;
        r.step({ down: press || (jumped && r.p.vel.y > 0) ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [], yaw: 0 });
        if (r.p.view().anim === 'wallRunUp') ranUp = true;
        expect(topped(r, 6.5), `jump at z ${jumpZ}`).toBe(false);
      }
      expect(skimmed, `jump at z ${jumpZ}`).toBe(true);
      expect(jumped, `jump at z ${jumpZ}`).toBe(true);
      expect(ranUp, `jump at z ${jumpZ}`).toBe(false);
    }
  });
});
