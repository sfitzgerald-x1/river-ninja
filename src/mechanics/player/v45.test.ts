// v4.10 (review of v4.9): water excuses a fire point only where THAT point is submerged (the field's own rule: depth
// > FIRE.waterDepth). A Phase END is unsafe if any point of its grown footprint inside a hostile patch's radius and
// band is dry; the 0.3 m clearance is measured to the nearest DRY burning point.
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import { fireField } from '../shared/fire';
import { TrainingDummy } from '../shared/testing/stubs';
import { FIRE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { inp, rig, type Rig } from './testkit';

const R = 0.35;
const ctxOf = (r: Rig) => r.sim.context(inp({}), 1 / 60);
const light = (r: Rig, pos: Vec3, radius: number) => {
  const id = fireField(r.sim.physics).ignite(ctxOf(r), { ownerId: 911, faction: 'enemy', pos, radius, duration: 30, hitKind: 'enemyFire' } as never);
  expect(id).not.toBeNull();
};
const river = (zMid: number, width: number, depth: number, x0 = -5, x1 = 5) => (l: Level) => {
  flatLevel([])(l);
  l.rivers = [{ points: [{ x: x0, y: zMid }, { x: x1, y: zMid }], widths: [width, width], surfaceY: [depth, depth], flow: 0 }];
};
function world(level: (l: Level) => void = flatLevel([])) {
  const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: createCombatKit().combat, level, settle: 2 } as never);
  r.p.grantAbility('phase');
  const ticker = new TrainingDummy({ id: 9191, pos: { x: 40, y: 0, z: 40 } });
  ticker.update = (c) => fireField(r.sim.physics).update(c);
  r.sim.add(ticker as unknown as Actor);
  return r;
}
/** Forward + F; returns the END the motor validated (combat's `to` is the pose after the tick's own movement). */
function phase(r: Rig) {
  const m = r.p.body as unknown as { phaseEnd: (...a: unknown[]) => Vec3 | null; snapResult?: string };
  const orig = m.phaseEnd;
  let end: Vec3 | null = null;
  m.phaseEnd = (...a: unknown[]) => (end = orig.apply(m, a));
  r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });
  m.phaseEnd = orig;
  return { end: end as Vec3 | null, result: m.snapResult };
}
/** The nearest DRY burning point of the patch (centre c, radius rad) to the footprint box at `p`: gap (m), on a 1 cm grid. */
function dryGap(r: Rig, p: Vec3, c: Vec3, rad: number) {
  let g = Infinity;
  for (let x = c.x - rad; x <= c.x + rad; x += 0.01)
    for (let z = c.z - rad; z <= c.z + rad; z += 0.01) {
      if (Math.hypot(x - c.x, z - c.z) > rad) continue;
      const w = r.sim.physics.waterAt(x, z);
      if (w && w.depth > FIRE.waterDepth) continue;
      g = Math.min(g, Math.hypot(Math.max(0, Math.abs(x - p.x) - R), Math.max(0, Math.abs(z - p.z) - R)));
    }
  return g;
}

describe('v4.10: a submerged point never hides a dry burning one', () => {
  it("the reviewer's repro 1: 25 cm of water under the nearest sample — the end matches the dry control, no pip over 60 ticks", () => {
    const ends: number[] = [];
    for (const water of [false, true]) {
      const r = world(water ? river(6.55, 0.4, 0.25) : flatLevel([]));
      const c = { x: 0, y: 0, z: 7.5 };
      light(r, c, 2);
      const hp = r.p.hud().hp;
      const f = phase(r);
      expect(f.result).toBe('applied');
      expect(fireField(r.sim.physics).burns(ctxOf(r), f.end!, 'player')).toBe(false);
      expect(dryGap(r, f.end!, c, 2)).toBeGreaterThanOrEqual(0.3 - 0.011);
      r.run(60, { yaw: 0 });
      expect(r.p.hud().hp).toBe(hp);
      ends.push(f.end!.z);
    }
    expect(ends[1]).toBeLessThanOrEqual(ends[0] + 1e-9); // (the water lets him no closer to the dry fire)
  });
  it("the reviewer's repro 2 (a 20 cm channel at the rim): the end keeps 0.3 m from the nearest DRY burning point", () => {
    const r = world(river(6.65, 0.2, 0.25));
    const c = { x: 0, y: 0, z: 8.451 };
    light(r, c, 2);
    const f = phase(r);
    expect(f.result).toBe('applied');
    expect(dryGap(r, f.end!, c, 2)).toBeGreaterThanOrEqual(0.3 - 0.011);
    // the reviewer's dry witness at z 6.5 burns, and lies outside the end's grown footprint
    expect(fireField(r.sim.physics).burns(ctxOf(r), { x: 0, y: f.end!.y, z: 6.5 }, 'player')).toBe(true);
    expect(Math.abs(f.end!.z - 6.5)).toBeGreaterThan(R + 0.3);
  });
  it(`a patch's overlap wholly in water deeper than FIRE.waterDepth (${FIRE.waterDepth} m) is ignored: the full step beside it`, () => {
    // the patch (radius 1 at z 7.5, its centre on a dry bank) reaches back to z 6.5; a 25 cm channel covers z 6.3–7.3, so
    // the part of it the end's grown footprint (front at 6.65) overlaps is all submerged
    const dry = world();
    light(dry, { x: 0, y: 0, z: 7.5 }, 1);
    const fd = phase(dry);
    const wet = world(river(6.8, 1.0, 0.25));
    light(wet, { x: 0, y: 0, z: 7.5 }, 1);
    const fw = phase(wet);
    expect(fd.end!.z).toBeLessThan(6 - 0.1); // dry control: held off by the clearance
    expect(fw.result).toBe('applied');
    expect(fw.end!.z).toBeGreaterThan(6 - 0.12); // the full step: the overlap is in the water
    expect(dryGap(wet, fw.end!, { x: 0, y: 0, z: 7.5 }, 1)).toBeGreaterThanOrEqual(0.3 - 0.011);
  });
  it('a patch half on a bank, half over a channel (beside the path): the end keeps ≥ 0.3 m from the dry half', () => {
    // the channel runs along z on the player's side (x < 0.1); the patch centre at x 0.3 is on the bank; he phases up the
    // bank side of the line x 0 — the dry half (x ≥ 0.1) is what bounds him
    const r = world((l) => {
      flatLevel([])(l);
      l.rivers = [{ points: [{ x: -1.4, y: -5 }, { x: -1.4, y: 20 }], widths: [3, 3], surfaceY: [0.25, 0.25], flow: 0 }];
    });
    const c = { x: 0.3, y: 0, z: 7.5 };
    light(r, c, 2);
    const f = phase(r);
    expect(f.result).toBe('applied');
    expect(dryGap(r, f.end!, c, 2)).toBeGreaterThanOrEqual(0.3 - 0.011);
  });
});
