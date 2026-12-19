// The boss reviewer's read of d89f8f5, its findings pinned (fixtures adapted from its probes, expectations as ruled):
//  1. THE LATE PORTAL RESPECTS A WARD's METRE: one spot filter (the blinker's inArena → the phantoms' `wardClearOf`) for
//     his portal, his late search and his echoes — a ward 0.64 m beside the late point moves the landing ≥ 1 m from it;
//     two wards round the point: the landing clears both;
//  2. THE CUT COMES FROM THE POINT THE TELL SHOWED: walking straight at the announced portal, his cut comes from within
//     0.1 m of it after the full 27-tick tell; a player standing exactly on the point, or backed against a wall on it,
//     cancels the step (nothing struck — the player's own Phase-reveal push is private to the player);
//  3. AT OR BELOW HALF HIS POOL A LEGAL PAIR IS STILL A STRING (the largest valid set wins);
//  4. a blocked LATE search cancels the string: limbo, all echoes gone on that tick, no cut.
import { describe, expect, it } from 'vitest';
import { FIXED_DT as DT } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3, distXZ, type Vec3 } from '../../../core/math';
import { makeHit } from '../../shared/damage';
import { ECHO } from './echo';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, pastPostRoar, setupReal, solid, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const clone = (p: Vec3) => ({ ...p });
const rad = (d: number) => (d * Math.PI) / 180;
function setup(low: boolean, draft = templeHall(), initial = at(0, 0, 2)) {
  const w = setupReal(initial, masterSpawn(), draft);
  const b = w.master as B;
  const p = w.player as B;
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  b.health.hp = 1;
  b.receiveHit(makeHit(p, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
  for (let i = 0; i < 300 && b.breaking; i++) w.step();
  pastPostRoar(w);
  if (low) b.health.hp = b.health.max * MASTER_AI.stage2.lowBelow;
  b.cooldown = 0;
  return { w, b, p };
}
function until(w: B, f: () => boolean, n = 180) {
  for (let i = 0; i < n && !f(); i++) w.step();
  expect(f()).toBe(true);
}
const tellOf = (w: B, t: number, b: B) => w.events('enemyTelegraph').find((e: B) => e.time >= t - 1e-9 && e.p.enemyId === b.id && e.p.kind === 'leap');
const hisSwipes = (w: B, t: number, b: B) => w.events('swipe').filter((e: B) => e.time >= t - 1e-9 && e.p.ownerId === b.id);
const wardDist = (q: { min: Vec3; max: Vec3 }, p: Vec3) => Math.hypot(Math.max(q.min.x - p.x, 0, p.x - q.max.x), Math.max(q.min.z - p.z, 0, p.z - q.max.z));

describe('the review of d89f8f5', () => {
  it("1. the late portal keeps a ward's metre: a ward 0.64 m beside the point moves the landing; two wards round it are both cleared", () => {
    const place = (wards: { min: Vec3; max: Vec3 }[]) => {
      const lvl = templeHall();
      if (wards.length) {
        lvl.forts[0] = { ...lvl.forts[0], wards } as (typeof lvl.forts)[number];
        for (const q of wards) lvl.solids.push(solid(box3(q.min.x, q.min.y, q.min.z, q.max.x, q.max.y, q.max.z), 'stone', 'boss-ward'));
      }
      const { w, b } = setup(false, lvl);
      const t = w.sim.time;
      expect(b.debugStartAttack('step', w.ctx())).toBe(true);
      until(w, () => b.state === 'stepTell' || b.state === 'limbo' || b.state === 'idle');
      return { w, b, t, point: clone(b.pos), state: b.state as string };
    };
    const base = place([]);
    expect(base.state).toBe('stepTell');
    const x = base.point.x;
    const z = base.point.z;
    const one = [{ min: { x: x + 0.64, y: 0, z: z - 0.14 }, max: { x: x + 0.75, y: 4, z: z + 0.14 } }];
    const two = [one[0], { min: { x: x - 0.75, y: 0, z: z - 0.14 }, max: { x: x - 0.64, y: 4, z: z + 0.14 } }];
    const rows: string[] = [`control (${x.toFixed(2)}, ${z.toFixed(2)})`];
    for (const [label, wards] of [['one ward 0.64 m beside', one], ['two wards round it', two]] as const) {
      const r = place(wards as unknown as { min: Vec3; max: Vec3 }[]);
      const d = Math.min(...(wards as unknown as { min: Vec3; max: Vec3 }[]).map((q) => wardDist(q, r.point)));
      rows.push(`${label}: ${r.state} at (${r.point.x.toFixed(2)}, ${r.point.z.toFixed(2)}), nearest ward ${d.toFixed(2)} m`);
      if (r.state === 'stepTell') expect(d).toBeGreaterThanOrEqual(1 - 1e-6);
      for (const e of r.b.echoes as B[]) for (const q of wards as unknown as { min: Vec3; max: Vec3 }[]) expect(wardDist(q, e.pos)).toBeGreaterThanOrEqual(1 - 1e-6);
    }
    console.log(`[review89] ${rows.join(' · ')}`);
  });

  it('2. walking straight at the announced portal: his cut comes from within 0.1 m of it, after the full 27-tick tell', () => {
    const { w, b, p } = setup(false);
    const t = w.sim.time;
    expect(b.debugStartAttack('step', w.ctx())).toBe(true);
    until(w, () => b.state === 'stepTell');
    const tell = tellOf(w, t, b)!;
    const a = clone(b.pos);
    const yaw = Math.atan2(a.x - p.pos.x, a.z - p.pos.z);
    let drift = 0;
    for (let i = 0; i < 40 && hisSwipes(w, t, b).length === 0 && b.state !== 'limbo'; i++) {
      w.step(scriptedInput(['forward'], [], [], yaw));
      if (b.state === 'stepTell') drift = Math.max(drift, distXZ(b.pos, a)); // (through the tell)
    }
    const cut = hisSwipes(w, t, b)[0];
    const cancelled = w.events('teleportCancelled').some((e: B) => e.time >= t - 1e-9);
    console.log(`[review89] walk at the portal: ${cut ? `cut from ${distXZ(a, cut.p.pos).toFixed(3)} m of the shown point after ${Math.round((cut.time - tell.time) / DT)} ticks` : cancelled ? 'cancelled (the player reached the point)' : 'no cut'}; his largest drift in the tell ${drift.toFixed(3)} m`);
    expect(drift).toBeLessThanOrEqual(0.1);
    if (cut) {
      expect(distXZ(a, cut.p.pos)).toBeLessThanOrEqual(0.1);
      expect(Math.round((cut.time - tell.time) / DT)).toBe(27);
    } else expect(cancelled).toBe(true);
  });

  it('2. a player standing exactly on the point, or backed against a wall on it, cancels the step: nothing is struck', () => {
    for (const wall of [false, true]) {
      const { w, b, p } = setup(false);
      const t = w.sim.time;
      expect(b.debugStartAttack('step', w.ctx())).toBe(true);
      until(w, () => b.state === 'stepTell');
      const a = clone(b.pos);
      if (wall) {
        const dx = p.pos.x - a.x;
        const dz = p.pos.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        const c = { x: a.x - (dx / l) * 0.6, z: a.z - (dz / l) * 0.6 }; // (a wall 0.6 m behind the point, away from where he came)
        w.sim.physics.setDynamicSolids([solid(box3(c.x - 0.15, 0, c.z - 0.15, c.x + 0.15, 4, c.z + 0.15), 'stone', 'back wall')]);
      }
      p.pos.x = a.x;
      p.pos.z = a.z;
      for (let i = 0; i < 40 && hisSwipes(w, t, b).length === 0 && b.state === 'stepTell'; i++) {
        p.pos.x = a.x;
        p.pos.z = a.z;
        w.step(emptyInput());
      }
      const cancelled = w.events('teleportCancelled').some((e: B) => e.time >= t - 1e-9);
      w.run(0.5);
      console.log(`[review89] player on the point${wall ? ', backed against a wall' : ''}: cancelled ${cancelled}, his cuts ${hisSwipes(w, t, b).length}`);
      expect(cancelled).toBe(true);
      expect(hisSwipes(w, t, b)).toHaveLength(0);
    }
  });

  it('3. at or below half his pool a legal PAIR is still a string (the largest valid set wins); one spot → none', () => {
    const near = (c: Vec3, p: Vec3, deg: number) => {
      const a = rad(deg) + Math.atan2(c.x - p.x, c.z - p.z);
      return at(p.x + 1.8 * Math.sin(a), p.y, p.z + 1.8 * Math.cos(a));
    };
    const got: string[] = [];
    for (const allowed of [[-15, 40], [15]] as const) {
      const { w, b } = setup(true);
      const p = { ...w.player.pos };
      const portal = at(p.x, p.y, p.z + 2.6);
      w.sim.physics.setDynamicSolids(
        ECHO.frontDegs
          .filter((d) => !(allowed as readonly number[]).includes(d))
          .map((d) => {
            const q = near(portal, p, d);
            return solid(box3(q.x - 0.035, q.y, q.z - 0.035, q.x + 0.035, q.y + 3, q.z + 0.035));
          }),
      );
      b.spawnEchoes(w.ctx(), p, portal, w.player);
      got.push(`[${allowed.join(',')}] at low pool → ${b.echoes.length} echoes`);
      expect(b.echoes.length).toBe(allowed.length === 2 ? 2 : 0);
    }
    console.log(`[review89] ${got.join(' · ')}`);
  });

  it('4. a blocked LATE search cancels the string: limbo, every echo gone on that tick, no cut', () => {
    const { w, b, p } = setup(true);
    const t = w.sim.time;
    expect(b.debugStartAttack('step', w.ctx())).toBe(true);
    const stale = clone(b.portal);
    const es = [...b.echoes];
    expect(es).toHaveLength(3);
    until(w, () => w.events('swipe').filter((e: B) => e.time >= t - 1e-9 && e.p.ownerId !== b.id).length === 3);
    const q = clone(p.pos);
    w.sim.physics.setDynamicSolids([
      solid(box3(q.x - 4, 0, q.z - 4, q.x - 1, 5, q.z + 4)),
      solid(box3(q.x + 1, 0, q.z - 4, q.x + 4, 5, q.z + 4)),
      solid(box3(q.x - 1, 0, q.z - 4, q.x + 1, 5, q.z - 1)),
      solid(box3(q.x - 1, 0, q.z + 1, q.x + 1, 5, q.z + 4)),
      solid(box3(stale.x - 0.6, 0, stale.z - 0.6, stale.x + 0.6, 4, stale.z + 0.6)),
    ]);
    until(w, () => b.state !== 'stepVanish');
    const cancel = w.events('teleportCancelled').find((e: B) => e.time >= t - 1e-9);
    const gone = es.every((e: B) => e.gone());
    w.run(0.4);
    console.log(`[review89] blocked late search: ${b.state}, cancelled ${!!cancel}, echoes gone on that tick ${gone}, his cuts ${hisSwipes(w, t, b).length}`);
    expect(cancel).toBeDefined();
    expect(gone).toBe(true);
    expect(b.echoes).toHaveLength(0);
    expect(hisSwipes(w, t, b)).toHaveLength(0);
  });
});
