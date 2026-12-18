// v4.5 (review of PICK B): the Phase sweep is continuous for ROUND solids (exact circle-vs-moving-rectangle contact)
// and for TERRAIN (heightfield cells crossed by each footprint path, exact bilinear maximum per piece), and a sweep
// stopped inside a segment ends at the first contact, not at the previous sample.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
function seam() {
  let next: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void } = {
    once: (d) => void (next = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const trunk = (id: number, cx: number, cz: number, rad: number): Solid => ({ id, box: box3(cx - rad, -1, cz - rad, cx + rad, 6, cz + rad), material: 'wood', shape: 'cylinder' }) as Solid;
const R = BODY_SIZE.player.radius;

describe('v4.5: round solids are swept exactly', () => {
  it('the reviewer\'s trunk (r 0.12 at 1.882513, 1.013090), diagonal: stopped at its first contact — 2.0475 m is the deepest pose; the grazing contact begins 6.9 mm before it', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([trunk(1, 1.882513, 1.01309, 0.12)]) });
    c.once({ phaseStep: { x: 1, z: 1 } } as never);
    r.step({ yaw: 0 });
    const travel = Math.hypot(r.p.pos.x, r.p.pos.z);
    expect(travel).toBeLessThanOrEqual(2.0475);
    expect(travel).toBeGreaterThan(2.0475 - 0.0075 - 0.002);
  });
  it('the grazing sweep: 20 of 20 trunks 0.2 mm into the body\'s corner path are stopped at their first contact', () => {
    let stopped = 0;
    for (let k = 0; k < 20; k++) {
      const s = 2.032 + k * 0.0031;
      const rad = 0.12;
      const off = R * Math.SQRT2 + rad - 0.0002;
      const cx = (s + off) * Math.SQRT1_2;
      const cz = (s - off) * Math.SQRT1_2;
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([trunk(1, cx, cz, rad)]) });
      expect(r.sim.physics.isFree(r.p.body.bounds(undefined, { x: s * Math.SQRT1_2, y: r.p.pos.y, z: s * Math.SQRT1_2 }))).toBe(false);
      c.once({ phaseStep: { x: 1, z: 1 } } as never);
      r.step({ yaw: 0 });
      const travel = Math.hypot(r.p.pos.x, r.p.pos.z);
      if (travel <= s && travel > s - 0.0095) stopped++;
    }
    expect(stopped).toBe(20);
  });
  for (const [gap, blocks] of [[0.34, true], [0.36, false]] as const)
    it(`a trunk whose edge is ${gap} m beside the path: ${blocks ? 'blocks' : 'passes'}`, () => {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([trunk(1, gap + 0.12, 2.2, 0.12)]) });
      c.once({ phaseStep: { x: 0, z: 1 } } as never);
      r.step({ yaw: 0 });
      if (blocks) expect(r.p.pos.z).toBeLessThan(2.2 - 0.12 * 0.5);
      else expect(r.p.pos.z).toBeCloseTo(ABILITY.phase.distance, 2);
    });
});

describe('v4.5: terrain is swept cell by cell', () => {
  for (const sz of [0.0025, 0.025])
    it(`a ${sz * 1000} mm heightfield ridge at z 2.0075 cresting 3 cm above airborne feet at y 1: stopped before the crest, never through it`, () => {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: (l) => { flatLevel([])(l); l.terrain = terrainFromFn(-1, 0, sz, Math.round(2 / sz) + 1, Math.round(6.2 / sz) + 1, (_x, z) => (Math.abs(z - 2.0075) < sz * 0.51 ? 1.03 : 0)); } });
      const b = r.p.body as unknown as { pos: { y: number }; grounded: boolean; mode: string; vel: { y: number } };
      b.pos.y = 1;
      b.grounded = false;
      b.mode = 'air';
      b.vel.y = 0;
      c.once({ phaseStep: { x: 0, z: 1 } } as never);
      r.step({ yaw: 0 });
      // (the leading footprint corners 0.9 R ahead meet the crest: the centre stops ≈ 0.315 m short of it)
      expect(r.p.pos.z).toBeLessThan(2.0075 - R * 0.9 + 0.02);
      expect(r.p.pos.z).toBeGreaterThan(1.5);
    });
  it('crossing OVER a kill volume\'s top (below airborne feet) is unaffected: the full distance', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: (l) => { flatLevel([])(l); l.zones = [{ id: 1, kind: 'killVolume', box: box3(-2, -2, 1.99, 2, 0.9, 2.08) }]; } });
    const b = r.p.body as unknown as { pos: { y: number }; grounded: boolean; mode: string; vel: { y: number } };
    b.pos.y = 1;
    b.grounded = false;
    b.mode = 'air';
    b.vel.y = 0;
    c.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(r.p.pos.z).toBeCloseTo(ABILITY.phase.distance, 2);
  });
  it('a wall face stops the step at its first contact, not at the previous 0.1 m sample', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([{ id: 1, box: box3(-4, -1, 3.07, 4, 4, 3.5), material: 'plaster' } as Solid]) });
    c.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(r.p.pos.z).toBeGreaterThan(3.07 - R - 0.002);
    expect(r.p.pos.z).toBeLessThanOrEqual(3.07 - R + 1e-6);
  });
});
