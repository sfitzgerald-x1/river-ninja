// M-RETURN (terrain review): the hazard return must never lift the player onto a cliff top. safeReturn's ring
// candidates were settled by placeOnGround, which raises the feet to the highest terrain under the footprint's corners
// with no limit — a candidate within ≈ 0.9 m of a cliff edge landed on the cliff TOP. Fixture: a deep-water hazard pool
// at y ≈ 0 whose bank is 1–2.5 m wide in front of a sheer wall 6 / 10 / 17 m tall (terrain or a solid).
import { describe, expect, it } from 'vitest';
import type { Actor, Level, Solid, Zone } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { TrainingDummy } from '../shared/testing/stubs';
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

/** The motor's safe-return search count (M-RETURN 5: a failed return searches ONCE). */
const searches = (r: Rig) => (r.p as unknown as { body: { returnSearches: number } }).body.returnSearches;

describe('M-RETURN 3: a return pose physics accepts', () => {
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
    expect(r.events('playerDied')).toHaveLength(0);
  });
});

describe('M-RETURN 4: normalised authored bases; the return pose is not placed twice', () => {
  it('the designer spawn (−14, 0, 0) on broad 6 m terrain, the player starting inside a kill volume, no other anchor: returned to (−14, 6.0, 0), and walking back in, the volume acts again', () => {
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
    expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
    expect(inside).toBeLessThanOrEqual(1);
    expect(r.events('playerDied')).toHaveLength(0);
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
          const at = { ...r.p.pos };
          r.step({});
          after = Math.hypot(r.p.pos.x - at.x, r.p.pos.y - at.y, r.p.pos.z - at.z);
        }
      }
      expect(after, 'a return happened').not.toBe(null);
      expect(after!).toBeLessThanOrEqual(0.003);
    });
});

describe('M-RETURN 5: no valid return pose anywhere → one search, then the ordinary death; no hazard is switched off', () => {
  /** Run `n` idle ticks; the motor's searches, playerDied events and the ticks spent alive inside a hazard. */
  const watch = (r: Rig, n: number, input: Parameters<Rig['step']>[0] = {}) => {
    let aliveInHazard = 0;
    for (let i = 0; i < n; i++) {
      r.step(input);
      const b = r.p.bounds();
      if (r.p.alive() && r.sim.physics.inZone(b, 'killVolume')) aliveInHazard++;
    }
    return { searches: searches(r), died: r.events('playerDied').length, aliveInHazard };
  };
  const fourVolumes = (cx: number, cz: number, half: number) => {
    // four kill volumes leaving exactly a (2·half)-wide square of VALID body centres round (cx, cz)
    const H = 0.35 + 0.5 + half; // body radius + hazardMarginXZ + half
    return [
      { id: 9971, kind: 'killVolume', box: box3(-10, -1, -10, cx - H, 3, 10) },
      { id: 9972, kind: 'killVolume', box: box3(cx + H, -1, -10, 10, 3, 10) },
      { id: 9973, kind: 'killVolume', box: box3(cx - H, -1, cz + H, cx + H, 3, 10) },
      { id: 9974, kind: 'killVolume', box: box3(cx - H, -1, -10, cx + H, 3, cz - H) },
    ] as Zone[];
  };
  it('the reviewer\'s 0.10 m square of valid centres at (1.1875, 0.0625) between four kill volumes, spawn inside one: exactly ONE search, then playerDied; no hazard suppressed; no further searches while dead', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = fourVolumes(1.1875, 0.0625, 0.05);
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    const w = watch(r, 60);
    expect(w.searches).toBe(1);
    expect(w.died).toBe(1);
    expect(r.p.alive()).toBe(false);
    expect(w.aliveInHazard).toBe(0);
    expect((r.p as unknown as { suppressed?: Set<number> }).suppressed, 'no suppression exists any more').toBeUndefined();
  });
  it('a pad of valid centres only ± 0.04 m wide at (1.145, 0) (the M-RETURN 4 pad: the rings miss it; the spawn is inside a volume) → now ONE search and death (was: found by the 0.125 m grid)', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = fourVolumes(1.145, 0, 0.04);
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    const w = watch(r, 60);
    expect(w.searches).toBe(1);
    expect(w.died).toBe(1);
    expect(w.aliveInHazard).toBe(0);
  });
  it('the same pad, but a VALID checkpoint elsewhere: returned to the checkpoint, alive', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = fourVolumes(1.145, 0, 0.04).map((z) => (z.id === 9974 ? { ...z, box: box3(z.box.min.x, -1, -10, z.box.max.x, 3, -0.89) } : z)) as Zone[];
      l.zones.push({ id: 9975, kind: 'killVolume', box: box3(-10, -1, -10, 10, 3, -12) } as Zone);
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    // (the body's own respawn point stands in for a touched checkpoint)
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 0, y: 0, z: -11 };
    r.step({});
    expect(r.p.alive()).toBe(true);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z + 11)).toBeLessThan(3.1);
    expect(searches(r)).toBe(1);
  });
  it('the only spawn inside a flat kill volume 20 m across: one search, death — never a suppressed volume he can sprint through', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 995, kind: 'killVolume', box: box3(-10, -1, -10, 10, 3, 10) } as Zone];
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    const w = watch(r, 60, { yaw: 0, down: ['forward', 'sprint'] });
    expect(w.searches).toBe(1);
    expect(w.died).toBe(1);
    expect(r.p.pos.z, 'never sprinted out').toBeLessThan(10);
  });
  it('below the kill floor with no volume (terrain at y −9 under a cutoff of −8, spawn there too): no pose under the cutoff is accepted — one search, death (was: a reset to −9 on every tick)', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => -9);
      l.zones = [];
      l.spawns.player = { x: 0, y: -9, z: 0 };
      l.checkpoints = [];
      l.bounds = { min: { x: -40, y: -10, z: -40 }, max: { x: 40, y: 40, z: 40 } };
    };
    const r = rig({ x: 0, y: -9, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    const w = watch(r, 24);
    expect(w.searches).toBe(1);
    expect(w.died).toBe(1);
  });
});

describe('M-RETURN 6: one damage event per lethal return; a body on an authored anchor never makes a hazard lethal', () => {
  const flatKill = (l: Level) => {
    flatLevel([])(l);
    l.zones = [{ id: 9601, kind: 'killVolume', box: box3(-10, -1, -10, 10, 3, 10) } as Zone];
    l.spawns.player = { x: 0, y: 0, z: 0 };
    l.checkpoints = [];
  };
  it('no valid pose from full HP: exactly ONE playerDamaged (all remaining HP, hp 0) then ONE playerDied — never a pip first', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: flatKill });
    const hp0 = r.p.hud().hp;
    r.run(30, {});
    const dmg = r.events('playerDamaged');
    expect(dmg).toHaveLength(1);
    expect(dmg[0].amount).toBe(hp0);
    expect(dmg[0].hp).toBe(0);
    expect(r.events('playerDied')).toHaveLength(1);
    expect(searches(r)).toBe(1);
  });
  it('the last pip: one damage event, one death, and no search at all', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9602, kind: 'killVolume', box: box3(-2, -1, 3, 2, 3, 6) } as Zone];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    (r.p as unknown as { health: { hp: number } }).health.hp = 1;
    r.until(() => !r.p.alive(), { yaw: 0, down: ['forward'] }, 120);
    expect(r.events('playerDamaged')).toHaveLength(1);
    expect(r.events('playerDied')).toHaveLength(1);
    expect(searches(r)).toBe(0);
  });
  it('the reviewer\'s 1.90 m opening round the spawn with a stationary dummy standing on it: the hazard returns him to the spawn anyway (no death); separation then parts them', () => {
    const h = 0.95;
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.bounds = box3(-20, -10, -20, 20, 20, 20);
      l.spawns.player = { x: 0, y: 0.01, z: 0 };
      l.zones = [
        { id: 9610, kind: 'killVolume', box: box3(-20, -1, -20, -h, 4, 20) },
        { id: 9611, kind: 'killVolume', box: box3(h, -1, -20, 20, 4, 20) },
        { id: 9612, kind: 'killVolume', box: box3(-h, -1, -20, h, 4, -h) },
        { id: 9613, kind: 'killVolume', box: box3(-h, -1, h, h, 4, 20) },
      ] as Zone[];
    };
    const r = rig({ x: 0, y: 0.01, z: 0 }, { yaw: 0, settle: 0, level: lvl });
    r.step({});
    r.sim.add(new TrainingDummy({ id: 9620, pos: { x: 0, y: 0.001, z: 0 } }) as unknown as Actor);
    r.p.body.reset({ x: 0, y: 0.01, z: 1.6 }, r.sim.physics);
    r.run(25, {});
    expect(r.events('playerDied')).toHaveLength(0);
    expect(r.p.alive()).toBe(true);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeLessThan(0.9);
    expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
  });
  it('… but a FREE pose near the last safe ground still wins over an occupied anchor', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9630, kind: 'killVolume', box: box3(-2, -1, 3, 2, 3, 6) } as Zone];
      l.spawns.player = { x: 30, y: 0, z: 0 };
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: lvl });
    r.sim.add(new TrainingDummy({ id: 9631, pos: { x: 30, y: 0.001, z: 0 } }) as unknown as Actor);
    r.until(() => r.events('playerDamaged').length > 0, { yaw: 0, down: ['forward'] }, 120);
    expect(r.p.pos.z).toBeLessThan(3);
    expect(Math.abs(r.p.pos.x)).toBeLessThan(5);
  });
});

describe('M-RETURN 7: separation never pushes the player into a hazard; bodies that would are passed through until clear', () => {
  const opening = (l: Level) => {
    flatLevel([])(l);
    l.bounds = box3(-40, -10, -40, 40, 40, 40);
    l.spawns.player = { x: 0, y: 0, z: 0 };
    l.checkpoints = [];
    const h = 0.95; // (the reviewer's 1.90 m opening round the spawn)
    l.zones = [
      { id: 9701, kind: 'killVolume', box: box3(-20, -1, -20, -h, 4, 20) },
      { id: 9702, kind: 'killVolume', box: box3(h, -1, -20, 20, 4, 20) },
      { id: 9703, kind: 'killVolume', box: box3(-h, -1, h, h, 4, 20) },
      { id: 9704, kind: 'killVolume', box: box3(-h, -1, -20, h, 4, -h) },
    ] as Zone[];
  };
  for (const [name, xs] of [
    ['one dummy 1.5 cm off centre', [0.015]],
    ['two dummies on one side', [0.01, 0.09]],
    ['two symmetric dummies (a wedge)', [-0.14, 0.14]],
    ['control: centred', [0]],
    ['control: half overlap', [0.35]],
  ] as [string, number[]][])
    it(`${name}: returned to the occupied spawn, then 600 idle ticks alive and outside the hazard, ≤ 1 search`, () => {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, level: opening });
      r.step({});
      xs.forEach((x, j) => r.sim.add(new TrainingDummy({ id: 9710 + j, pos: { x, y: 0.001, z: 0 } }) as unknown as Actor));
      r.p.body.reset({ x: 0, y: 0.001, z: 3.5 }, r.sim.physics);
      let inside = 0;
      for (let i = 0; i < 600; i++) {
        r.step({});
        if (r.sim.physics.inZone(r.p.bounds(), 'killVolume')) inside++;
      }
      expect(r.p.alive()).toBe(true);
      expect(r.events('playerDied')).toHaveLength(0);
      expect(inside).toBeLessThanOrEqual(1);
      expect(searches(r)).toBeLessThanOrEqual(1);
      if (xs.length === 2 && xs[0] < 0) {
        // the wedge does not hold him: he can walk OUT of each overlap (no clear spot exists inside this 1.90 m opening
        // with two bodies in it), never into the hazard
        const z0 = r.p.pos.z;
        r.run(30, { yaw: 0, down: ['forward'] });
        expect(Math.abs(r.p.pos.z - z0)).toBeGreaterThan(0.25);
        r.run(30, { yaw: Math.PI, down: ['forward'] });
        r.run(30, {});
        expect(r.p.alive()).toBe(true);
        expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
      }
    });
  it('an ordinary shove toward a river bank by a body running into him: never pushed into the deep water', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9720, kind: 'deepWater', box: box3(-20, -3, -20, 20, 0.3, -0.95) } as Zone];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: lvl });
    const d = new TrainingDummy({ id: 9721, pos: { x: 0.05, y: 0.001, z: 1.5 } });
    r.sim.add(d as unknown as Actor);
    const hp = r.p.hud().hp;
    for (let i = 0; i < 90; i++) {
      d.pos.z = Math.max(-0.2, d.pos.z - 12.5 / 60); // (sprinting through where he stands)
      r.step({});
      expect(r.sim.physics.inZone(r.p.body.hazardBox(r.sim.physics), 'deepWater'), `tick ${i}`).toBe(false);
    }
    expect(r.p.hud().hp).toBe(hp);
    expect(searches(r)).toBe(0);
  });
  it('away from hazards separation is unchanged: a body walked into him pushes him as before', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    const d = new TrainingDummy({ id: 9730, pos: { x: 0, y: 0.001, z: 0.5 } });
    r.sim.add(d as unknown as Actor);
    r.run(5, {});
    expect(Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z)).toBeGreaterThan(0.69);
  });
});

describe('M-RETURN 8: an exempt body is not walked through; only the bodies that pushed toward the hazard are exempt', () => {
  const staticBody = (r: Rig, id: number, pos: { x: number; y: number; z: number }, kind: 'ninja' | 'shogun' = 'ninja') => {
    const d = new TrainingDummy({ id, pos, kind } as never);
    (d as unknown as { update: () => void }).update = () => {};
    r.sim.add(d as unknown as Actor);
    return d;
  };
  const exempt = (r: Rig) => [...(r.p as unknown as { passThrough: Set<number> }).passThrough];
  const rad = (d: { bounds(): { min: { x: number; z: number }; max: { x: number; z: number } } }) => {
    const b = d.bounds();
    return Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
  };
  for (const bank of ['flat ground, a kill volume', 'a river bank over a submerged bed'] as const)
    it(`${bank}: 2 cm of contact with a boss at the bank — he cannot reach its far side without a dodge`, () => {
      const lvl = (l: Level) => {
        flatLevel([])(l);
        if (bank.startsWith('flat')) l.zones = [{ id: 9801, kind: 'killVolume', box: box3(0, -3, -10, 12, 4, 10) } as Zone];
        else {
          l.zones = [{ id: 9801, kind: 'deepWater', box: box3(0, -3, -10, 12, 4, 10) } as Zone];
          l.terrain = terrainFromFn(-10, -10, 0.1, 201, 201, (x) => -Math.max(0, Math.min(2, x * 4)));
          l.rivers = [{ points: [{ x: 2, y: -10 }, { x: 2, y: 10 }], widths: [4, 4], surfaceY: [0.4, 0.4], flow: 0 }] as never;
        }
      };
      const r = rig({ x: -0.36, y: 0, z: 0 }, { level: lvl });
      const boss = staticBody(r, 77, { x: -1.54, y: 0.001, z: 0 }, 'shogun');
      const sum = BODY_SIZE.player.radius + rad(boss);
      const overlap0 = sum - Math.hypot(r.p.pos.x - boss.pos.x, r.p.pos.z - boss.pos.z);
      r.step({});
      let closest = Infinity;
      let inHazard = 0;
      for (let i = 0; i < 60; i++) {
        r.step({ yaw: -Math.PI / 2, down: ['forward', 'sprint'] });
        closest = Math.min(closest, Math.hypot(r.p.pos.x - boss.pos.x, r.p.pos.z - boss.pos.z));
        if (r.sim.physics.inZone(r.p.bounds(), 'killVolume') || r.sim.physics.inZone(r.p.body.hazardBox(r.sim.physics), 'deepWater')) inHazard++;
      }
      expect(closest).toBeGreaterThanOrEqual(sum - Math.max(0, overlap0) - 1e-3);
      expect(r.p.pos.x, 'never on the far side').toBeGreaterThan(boss.pos.x);
      expect(inHazard).toBe(0);
    });
  it('the bystander boss (its own push parallel to the bank) is never exempted — only the ninja that pushed toward the hazard', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9802, kind: 'killVolume', box: box3(0, -3, -10, 12, 4, 10) } as Zone];
    };
    const r = rig({ x: -0.36, y: 0, z: 0 }, { level: lvl });
    staticBody(r, 77, { x: -0.36, y: 0.001, z: 0.22 }, 'shogun');
    staticBody(r, 78, { x: -0.56, y: 0.001, z: 0 });
    for (let i = 0; i < 10; i++) {
      r.step({});
      expect(exempt(r)).not.toContain(77);
    }
  });
  it('the overlap with an exempt body cannot be deepened: walking straight at it never gets closer, walking away clears it', () => {
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9803, kind: 'killVolume', box: box3(0, -3, -10, 12, 4, 10) } as Zone];
    };
    const r = rig({ x: -0.36, y: 0, z: 0 }, { level: lvl });
    const boss = staticBody(r, 77, { x: -0.42, y: 0.001, z: 0 }, 'shogun');
    r.step({});
    expect(exempt(r)).toContain(77);
    const d0 = Math.hypot(r.p.pos.x - boss.pos.x, r.p.pos.z - boss.pos.z);
    for (let i = 0; i < 30; i++) {
      r.step({ yaw: -Math.PI / 2, down: ['forward', 'sprint'] });
      expect(Math.hypot(r.p.pos.x - boss.pos.x, r.p.pos.z - boss.pos.z)).toBeGreaterThanOrEqual(d0 - 1e-3);
    }
    r.run(60, { yaw: 0, down: ['forward'] });
    expect(exempt(r)).toHaveLength(0);
    expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
  });
});

describe('M-RETURN 9: several exempt bodies are clipped together — no overlap deepens', () => {
  const lvl = (l: Level) => {
    flatLevel([])(l);
    l.zones = [{ id: 9901, kind: 'killVolume', box: box3(0, -2, -50, 12, 4, 50) } as Zone];
  };
  const body = (r: Rig, id: number, x: number, z: number, kind: 'ninja' | 'shogun') => {
    const d = new TrainingDummy({ id, pos: { x, y: 0.001, z }, kind } as never);
    (d as unknown as { update: () => void }).update = () => {};
    r.sim.add(d as unknown as Actor);
    return d;
  };
  const run = (bodies: [number, number, number, 'ninja' | 'shogun'][]) => {
    const r = rig({ x: -0.351, y: 0, z: 0 }, { level: lvl });
    const ds = bodies.map(([id, x, z, kind]) => body(r, id, x, z, kind));
    r.step({});
    const d0 = ds.map((d) => Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z));
    const worst = ds.map(() => 0);
    let inHazard = 0;
    for (let k = 0; k < 40; k++) {
      r.step({ yaw: -Math.PI / 2, down: ['forward', 'sprint'] });
      ds.forEach((d, j) => (worst[j] = Math.max(worst[j], d0[j] - Math.hypot(r.p.pos.x - d.pos.x, r.p.pos.z - d.pos.z))));
      if (r.sim.physics.inZone(r.p.bounds(), 'killVolume')) inHazard++;
    }
    return { worst, inHazard };
  };
  const boss: [number, number, number, 'shogun'] = [77, -0.891, 0.935307, 'shogun'];
  const ninja: [number, number, number, 'ninja'] = [78, -0.641, -0.502295, 'ninja'];
  for (const [name, order] of [['boss first', [boss, ninja]], ['ninja first', [ninja, boss]]] as const)
    it(`the reviewer's boss + ninja at the bank (${name}): sprinting inland deepens neither overlap by more than 1 mm`, () => {
      const { worst, inHazard } = run(order as never);
      for (const w of worst) expect(w).toBeLessThanOrEqual(0.001);
      expect(inHazard).toBe(0);
    });
  it('three exempt bodies round him: no overlap deepens; he can still leave sideways', () => {
    const sum = BODY_SIZE.player.radius + 0.35 - 0.12;
    const at = (deg: number): [number, number] => [-0.351 - Math.cos((deg * Math.PI) / 180) * sum, Math.sin((deg * Math.PI) / 180) * sum];
    const [a, b, c] = [at(50), at(-50), at(0)];
    const { worst, inHazard } = run([[81, a[0], a[1], 'ninja'], [82, b[0], b[1], 'ninja'], [83, c[0], c[1], 'ninja']]);
    for (const w of worst) expect(w).toBeLessThanOrEqual(0.001);
    expect(inHazard).toBe(0);
  });
});
