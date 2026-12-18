// M-RETURN (terrain review): the hazard return must never lift the player onto a cliff top. safeReturn's ring
// candidates were settled by placeOnGround, which raises the feet to the highest terrain under the footprint's corners
// with no limit — a candidate within ≈ 0.9 m of a cliff edge landed on the cliff TOP. Fixture: a deep-water hazard pool
// at y ≈ 0 whose bank is 1–2.5 m wide in front of a sheer wall 6 / 10 / 17 m tall (terrain or a solid).
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const POOL = 2; // the hazard pool: x, z ∈ [−2, 2]
const pool = (): Zone => ({ id: 991, kind: 'deepWater', box: box3(-POOL, -2, -POOL, POOL, 0.3, POOL) }) as Zone;
/** A wall `gap` m beyond the pool's +x edge (terrain or a solid), `h` m tall. */
function level(h: number, gap: number, kind: 'terrain' | 'solid') {
  return (l: Level) => {
    const wallX = POOL + gap;
    const solids: Solid[] = kind === 'solid' ? [{ id: 9921, box: box3(wallX, -1, -30, wallX + 6, h, 30), material: 'stone' } as Solid] : [];
    flatLevel(solids)(l);
    if (kind === 'terrain') l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (x) => (x >= wallX ? h : 0));
    l.zones = [pool()];
    l.bounds = { min: { x: -40, y: -10, z: -40 }, max: { x: 40, y: 40, z: 40 } };
  };
}
/** Walk from 3.4 m out at bearing `a` into the pool; the first hazard return's settled feet height. */
function returned(h: number, gap: number, kind: 'terrain' | 'solid', a: number) {
  const out = Math.min(3.4, POOL + gap - 0.5); // (start on the bank, in front of the wall)
  const sx = Math.cos(a) * out;
  const sz = Math.sin(a) * out;
  const yaw = Math.atan2(-sx, -sz); // facing the pool centre
  const r = rig({ x: sx, y: 0, z: sz }, { yaw, level: level(h, gap, kind) });
  let hp = r.p.hud().hp;
  let back: { x: number; y: number; z: number } | null = null;
  let prev = { ...r.p.pos };
  for (let i = 0; i < 180 && !back; i++) {
    r.step({ yaw, down: ['forward'] });
    const jump = Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z) > 0.6 || r.p.hud().hp < hp;
    if (jump) back = { ...r.p.pos };
    hp = r.p.hud().hp;
    prev = { ...r.p.pos };
  }
  return back;
}

describe('M-RETURN: a hazard return never lifts the player up a wall', () => {
  for (const kind of ['terrain', 'solid'] as const)
    for (const h of [6, 10, 17])
      for (const gap of [1, 1.5, 2.5])
        it(`${kind} wall ${h} m tall, ${gap} m beyond the pool: 12 approach bearings — every return settles ≤ 0.5 m above the bank`, () => {
          let n = 0;
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            const b = returned(h, gap, kind, a);
            if (!b) continue;
            n++;
            expect(b.y, `bearing ${(k * 30).toFixed(0)}°: returned to ${b.x.toFixed(2)}, ${b.y.toFixed(2)}, ${b.z.toFixed(2)}`).toBeLessThanOrEqual(0.5);
          }
          expect(n, 'returns observed').toBeGreaterThanOrEqual(10);
        });
  it('a pool ringed by 10 m walls on every side, no bank within 3 m: the last safe ground (far away), never a wall top', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-40, -40, 0.25, 321, 321, (x, z) => (Math.max(Math.abs(x), Math.abs(z)) <= POOL + 0.2 ? 0 : Math.hypot(x + 20, z) < 3 ? 0 : 10));
      l.zones = [pool()];
      l.bounds = { min: { x: -40, y: -10, z: -40 }, max: { x: 40, y: 40, z: 40 } };
    };
    // safe ground at (−20, 0, 0) on the floor of a separate pit; then dropped into the walled pool
    const r = rig({ x: -20, y: 0, z: 0 }, { yaw: 0, level: lvl });
    r.p.body.reset({ x: 0, y: 1, z: 0 }, r.sim.physics, 0);
    let back: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < 120 && !back; i++) {
      r.step({});
      if (Math.hypot(r.p.pos.x, r.p.pos.z) > 3) back = { ...r.p.pos };
    }
    expect(back, 'returned').not.toBe(null);
    expect(back!.y).toBeLessThanOrEqual(0.5);
    expect(Math.hypot(back!.x + 20, back!.z)).toBeLessThan(3.5);
  });
});

describe('M-RETURN 2: the last-resort reset never lifts the player', () => {
  it('a 10 m-walled pool, no bank, no usable checkpoint; the designer spawn beside a second cliff (only the outer placement corners touch a 10 m shelf with a kill volume): ends at the spawn at y ≈ 0.01, ≤ 1 return, 0 further frames in a hazard', () => {
    const cell = 0.035;
    const xc = -15 + 144 * cell; // the cliff's last high node (x −9.96): the spawn's full-radius corner sits on it
    const spawn = { x: xc + 0.35, y: 0.01, z: -7 };
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-15, -15, cell, 858, 858, (x, z) => {
        if (Math.abs(x) <= POOL + 0.2 && Math.abs(z) <= POOL + 0.2) return 0; // the pool, walled all round
        if (x > xc + 1e-6 && x <= -5 && z >= -10 && z <= -4) return 0; // the spawn's floor beside the second cliff
        return 10;
      });
      l.zones = [pool(), { id: 992, kind: 'killVolume', box: box3(-15, 9.9, -10, xc + 0.1, 12, -4) } as Zone];
      l.spawns.player = { ...spawn };
      l.checkpoints = [];
      l.bounds = { min: { x: -15, y: -10, z: -15 }, max: { x: 15, y: 40, z: 15 } };
    };
    const r = rig({ x: 0, y: 0.01, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    let returns = 0;
    let after = 0;
    let maxY = -Infinity;
    let prev = { ...r.p.pos };
    for (let i = 0; i < 100; i++) {
      r.step({});
      if (Math.hypot(r.p.pos.x - prev.x, r.p.pos.y - prev.y, r.p.pos.z - prev.z) > 1) returns++;
      const b = r.p.bounds();
      if (returns > 0 && (r.sim.physics.inZone(b, 'killVolume') || r.sim.physics.inZone(b, 'deepWater'))) after++;
      if (returns > 0) maxY = Math.max(maxY, r.p.pos.y);
      prev = { ...r.p.pos };
    }
    expect(returns).toBeLessThanOrEqual(1);
    expect(after).toBe(0);
    expect(r.p.pos.y).toBeLessThan(0.1);
    expect(maxY, 'never lifted onto the shelf').toBeLessThan(0.5);
    expect(Math.hypot(r.p.pos.x - spawn.x, r.p.pos.z - spawn.z)).toBeLessThan(0.5);
  });
});
