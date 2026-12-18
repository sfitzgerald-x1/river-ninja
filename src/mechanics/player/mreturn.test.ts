// M-RETURN (terrain review): the hazard return must never lift the player onto a cliff top. safeReturn's ring
// candidates were settled by placeOnGround, which raises the feet to the highest terrain under the footprint's corners
// with no limit — a candidate within ≈ 0.9 m of a cliff edge landed on the cliff TOP. Fixture: a deep-water hazard pool
// at y ≈ 0 whose bank is 1–2.5 m wide in front of a sheer wall 6 / 10 / 17 m tall (terrain or a solid).
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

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

describe('M-RETURN 3: a return pose physics accepts; a failed return breaks the loop', () => {
  it('the walled pool with the spawn 0.30 m from the last high node (its standing corners on the shelf): returned near the spawn on the floor, and NO idle step lifts it — 0 frames in the shelf hazard, never above 0.5 m', () => {
    const cell = 0.035;
    const xc = -15 + 144 * cell;
    const spawn = { x: xc + 0.3, y: 0.01, z: -7 };
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-15, -15, cell, 858, 858, (x, z) => {
        if (Math.abs(x) <= POOL + 0.2 && Math.abs(z) <= POOL + 0.2) return 0;
        if (x > xc + 1e-6 && x <= -5 && z >= -10 && z <= -4) return 0;
        return 10;
      });
      l.zones = [pool(), { id: 994, kind: 'killVolume', box: box3(-15, 9.9, -10, xc + 0.1, 12, -4) } as Zone];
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
    expect(returns).toBe(1);
    expect(after).toBe(0);
    expect(maxY).toBeLessThan(0.5);
    expect(Math.hypot(r.p.pos.x - spawn.x, r.p.pos.z - spawn.z)).toBeLessThan(3.5);
  });
  const flatKill = (extra: Zone[] = []) => (l: Level) => {
    flatLevel([])(l);
    l.zones = [{ id: 995, kind: 'killVolume', box: box3(-10, -1, -10, 10, 3, 10) } as Zone, ...extra];
    l.spawns.player = { x: 0, y: 0, z: 0 };
    l.checkpoints = [];
  };
  it('the only spawn inside a flat kill volume 20 m across (farther than a mercy window\'s sprint): one failed return, then he sprints OUT of it (no second return)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: flatKill() });
    const hp0 = r.p.hud().hp;
    let maxZ = 0;
    for (let i = 0; i < 120; i++) {
      r.step({ yaw: 0, down: ['forward', 'sprint'] });
      maxZ = Math.max(maxZ, r.p.pos.z);
    }
    expect(maxZ, 'cleared the 20 m volume').toBeGreaterThan(10.5);
    expect(r.p.pos.z, 'and stays out (no return to the spawn inside it)').toBeGreaterThan(10.5);
    expect(hp0 - r.p.hud().hp).toBeLessThanOrEqual(1);
  });
  it('… once he has left it, the same volume is active again (walking back in → a return to the ground he left)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: flatKill() });
    expect(r.until(() => r.p.pos.z > 11.5, { yaw: 0, down: ['forward', 'sprint'] }, 160)).toBeGreaterThanOrEqual(0);
    r.run(60, { yaw: 0 }); // (stands on safe ground: the last safe ground is out here now; the mercy window passes)
    const hp0 = r.p.hud().hp;
    let returned = false;
    let prev = { ...r.p.pos };
    let minZ = Infinity;
    for (let i = 0; i < 120 && !returned; i++) {
      r.step({ yaw: Math.PI, down: ['forward'] });
      // (the hazard acted: a pip and / or a jump back to the ground he left)
      if (r.p.hud().hp < hp0 || Math.hypot(r.p.pos.x - prev.x, r.p.pos.z - prev.z) > 0.3) returned = true;
      minZ = Math.min(minZ, r.p.pos.z);
      prev = { ...r.p.pos };
    }
    expect(returned, `min z ${minZ.toFixed(2)}`).toBe(true);
    for (let i = 0; i < 5; i++) r.step({});
    expect(r.p.pos.z).toBeGreaterThan(10);
  });
  it('… and a NEW hazard acts even while the first is suppressed', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: flatKill([{ id: 996, kind: 'killVolume', box: box3(-12, -1, 3, -4, 3, 5) } as Zone]) });
    r.step({}); // the failed return: volume 995 suppressed
    const sup = (r.p as unknown as { suppressed: Set<number> }).suppressed;
    expect(sup.has(995)).toBe(true);
    const yaw = Math.atan2(-5, 4);
    let acted = false;
    for (let i = 0; i < 120 && !acted; i++) {
      r.step({ yaw, down: ['forward'] });
      acted = sup.has(996);
    }
    expect(acted, 'the new hazard was processed (its own failed return suppressed it)').toBe(true);
  });
});

describe('M-RETURN 4: a valid return is found before any suppression; the return pose is not placed twice', () => {
  const sup = (r: Rig) => (r.p as unknown as { suppressed: Set<number> }).suppressed;
  it('the designer spawn (−14, 0, 0) on broad 6 m terrain, the player starting inside a kill volume, no other anchor: returned to (−14, 6.0, 0), the volume NOT suppressed, a second entry returns him again', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (x) => (x <= -10 ? 6 : 0));
      l.zones = [{ id: 997, kind: 'killVolume', box: box3(-4, -1, -4, 4, 4, 6) } as Zone];
      l.spawns.player = { x: -14, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    r.step({});
    expect(r.p.pos.x).toBeCloseTo(-14, 0);
    expect(r.p.pos.y).toBeGreaterThan(5.9);
    expect(r.p.pos.y).toBeLessThan(6.1);
    expect(sup(r).size).toBe(0);
    // walk east off the plateau and back into the volume: it acts again (another return, never inside it for long)
    r.run(90, {});
    const hp = r.p.hud().hp;
    let acted = false;
    let inside = 0;
    for (let i = 0; i < 240 && !acted; i++) {
      r.step({ yaw: Math.PI / 2, down: ['forward'] });
      if (r.p.hud().hp < hp) acted = true; // (the volume acted again: a pip and a return)
      if (r.sim.physics.inZone(r.p.bounds(), 'killVolume')) inside++;
    }
    expect(acted).toBe(true);
    expect(sup(r).size).toBe(0);
    expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
    expect(inside).toBeLessThanOrEqual(1);
  });
  it('flat ground: a valid pad centred at (1.145, 0) between the sampled ring points is found (refined search) — no suppression', () => {
    const R = 0.35, m = 0.5, H = R + m + 0.04, cx = 1.145;
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [
        { id: 9971, kind: 'killVolume', box: box3(-10, -1, -10, cx - H, 3, 10) },
        { id: 9972, kind: 'killVolume', box: box3(cx + H, -1, -10, 10, 3, 10) },
        { id: 9973, kind: 'killVolume', box: box3(cx - H, -1, H, cx + H, 3, 10) },
        { id: 9974, kind: 'killVolume', box: box3(cx - H, -1, -10, cx + H, 3, -H) },
      ] as Zone[];
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    r.step({});
    expect(sup(r).size).toBe(0);
    expect(Math.abs(r.p.pos.x - cx)).toBeLessThan(0.05);
    expect(Math.abs(r.p.pos.z)).toBeLessThan(0.05);
    expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
  });
  for (const [name, solids, terrain] of [
    ['a 0.3 m kerb', [{ id: 9981, box: box3(-10, -1, -10, 10, 0.3, 2), material: 'stone' } as Solid], null],
    ['stairs (0.2 m risers)', Array.from({ length: 6 }, (_, k) => ({ id: 9982 + k, box: box3(-10, -1, -10 + 2 * k, 10, 0.2 * (6 - k), 2), material: 'stone' }) as Solid), null],
    ['the toe of a 49° slope', [], (_x: number, z: number) => (z < -2 ? (-2 - z) * Math.tan((49 * Math.PI) / 180) : 0)],
  ] as const)
    it(`${name}: the first idle tick after a return moves the feet ≤ 3 mm`, () => {
      const lvl = (l: Level) => {
        flatLevel(solids as unknown as Solid[])(l);
        if (terrain) l.terrain = terrainFromFn(-20, -20, 0.25, 161, 161, terrain);
        l.zones = [{ id: 9990, kind: 'killVolume', box: box3(-10, -1, 3.5, 10, 3, 10) } as Zone];
      };
      const r = rig({ x: 0, y: 2, z: 1 }, { yaw: 0, level: lvl });
      r.run(30, {});
      const hp = r.p.hud().hp;
      let after: number | null = null;
      for (let i = 0; i < 120 && after === null; i++) {
        r.step({ yaw: 0, down: ['forward'] });
        if (r.p.hud().hp < hp) {
          // (the return happened on this step: the next idle step must not move the validated pose)
          const at = { ...r.p.pos };
          r.step({});
          after = Math.hypot(r.p.pos.x - at.x, r.p.pos.y - at.y, r.p.pos.z - at.z);
        }
      }
      expect(after, 'a return happened').not.toBe(null);
      expect(after!).toBeLessThanOrEqual(0.003);
    });
});
