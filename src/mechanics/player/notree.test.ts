// NOTREE (user: "Drop tree climbing: trees are scenery you collide with at the base"): a solid tagged 'trunk' is
// collision only — no climb, ledge grab, mantle, vault, wall run, cling or wall jump; it deflects like a stem; its top is
// not a standing place (a 1.8 m stump is never a launch beside every tree).
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig } from './testkit';

const ATTACHED = new Set(['wallRun', 'wallSlide', 'ledgeHang', 'mantle', 'climb']);
/** The world's new trunk: a short column at the base (1.8 m, radius r), not climbable. */
const column = (r = 0.25, h = 1.8, climbable = false): Solid =>
  ({ id: 7001, box: box3(-r, 0, -r, r, h, r), material: 'wood', shape: 'cylinder', tag: 'trunk', ...(climbable ? { climbable: true } : {}) }) as Solid;

/** Sprint at the column from `yaw`, Space `jumpAt` m from its axis (null: never), a double jump `dj` ticks later. */
function attempt(solids: Solid[], yaw: number, jumpAt: number | null, dj: number | null) {
  const r = rig({ x: -Math.sin(yaw) * 9, y: 0, z: -Math.cos(yaw) * 9 }, { yaw, level: flatLevel(solids) });
  const seen = new Set<string>();
  let vault = false;
  let peak = 0;
  let stoodOnTop = 0;
  let jumped = -1;
  const top = solids.length ? solids[0].box.max.y : 0;
  for (let i = 0; i < 150; i++) {
    const d = Math.hypot(r.p.pos.x, r.p.pos.z);
    const press = jumped < 0 && jumpAt !== null && r.p.body.grounded && d <= jumpAt;
    if (press) jumped = i;
    const second = dj !== null && jumped >= 0 && i === jumped + dj;
    const held = jumped >= 0 && r.p.vel.y > 0;
    r.step({ yaw, down: held || press || second ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press || second ? ['jump'] : [] });
    seen.add(r.p.body.mode);
    vault ||= (r.p.body as unknown as { vaulting: boolean }).vaulting;
    peak = Math.max(peak, r.p.pos.y);
    if (solids.length && r.p.body.grounded && r.p.pos.y >= top - 0.05 && Math.hypot(r.p.pos.x, r.p.pos.z) < 0.6) stoodOnTop++;
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  }
  return { seen, vault, peak, stoodOnTop };
}

describe('NOTREE: a trunk column is collision only', () => {
  it('8 directions × 5 jump distances (and a double jump): never attached, never a vault, never standing on its top, no height from it', () => {
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 4;
      for (const jumpAt of [0.8, 1.4, 2.2, 3.2, 4.4])
        for (const dj of [null, 14]) {
          const a = attempt([column()], yaw, jumpAt, dj);
          const label = `yaw ${k * 45}° jump at ${jumpAt} m dj ${dj}`;
          expect([...a.seen].filter((m) => ATTACHED.has(m)), label).toEqual([]);
          expect(a.vault, label).toBe(false);
          expect(a.stoodOnTop, label).toBe(0);
          const free = attempt([], yaw, jumpAt, dj);
          expect(a.peak, label).toBeLessThanOrEqual(free.peak + 0.05); // (the column adds no height)
        }
    }
  });
  it('a plain sprint at the column (no jump): no vault, no mantle — he collides and slides round it', () => {
    for (let k = 0; k < 8; k++) {
      const a = attempt([column()], (k * Math.PI) / 4, null, null);
      expect([...a.seen].filter((m) => ATTACHED.has(m))).toEqual([]);
      expect(a.vault).toBe(false);
      expect(a.peak).toBeLessThan(0.1);
    }
  });
  it('dropped onto the column\u2019s top: he is not grounded there and slides off within 0.5 s', () => {
    const r = rig({ x: 0, y: 2.2, z: 0 }, { yaw: 0, level: flatLevel([column(0.3)]) });
    let onTop = 0;
    let off = -1;
    for (let i = 0; i < 60; i++) {
      r.step({ yaw: 0 });
      if (r.p.body.grounded && r.p.pos.y > 1.7) onTop++;
      if (off < 0 && r.p.pos.y < 0.1 && r.p.body.grounded) off = i;
    }
    expect(onTop).toBe(0);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThanOrEqual(30);
  });
  it('an old-style tall CLIMBABLE trunk (0.7 m, 8 m, tag trunk): a jump at it never climbs, grabs or mantles', () => {
    const tall = { id: 7002, box: box3(-0.35, 0, -0.35, 0.35, 8, 0.35), material: 'wood', climbable: true, tag: 'trunk' } as Solid;
    for (let k = 0; k < 8; k++)
      for (const jumpAt of [1.0, 2.0]) {
        const a = attempt([tall], (k * Math.PI) / 4, jumpAt, 14);
        expect([...a.seen].filter((m) => ATTACHED.has(m)), `yaw ${k * 45}° jump at ${jumpAt}`).toEqual([]);
      }
  });
});
