import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildRiverValley } from '../world';
import { applyDebugStart, debugSections, resolveDebugStart } from './debugStart';

describe('debug starts', () => {
  it('lists start, both sides of every fort and every checkpoint, all on the ground', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const secs = debugSections(level, phys);
    expect(secs[0].id).toBe('start');
    for (let i = 1; i <= level.forts.length; i++) {
      expect(secs.some((s) => s.id === `boss${i}`)).toBe(true);
      expect(secs.some((s) => s.id === `arena${i}`)).toBe(true);
    }
    for (const c of level.checkpoints) expect(secs.some((s) => s.id === `cp${c.id}`)).toBe(true);
    for (const s of secs) {
      expect(Number.isFinite(s.pos.x + s.pos.y + s.pos.z + s.yaw)).toBe(true);
      if (s.id === 'start') continue;
      const g = phys.groundHeight(s.pos.x, s.pos.z, s.pos.y + 0.5);
      expect(Math.abs(g.y - s.pos.y)).toBeLessThan(0.2);
    }
  });

  it('?at=arenaN moves the spawn, skips earlier bosses and opens their seals', () => {
    const level = buildRiverValley();
    if (level.forts.length < 2) return;
    const phys = new PhysicsWorld(level);
    const first = level.forts[0];
    const before = level.spawns.enemies.length;
    const sec = resolveDebugStart(new URLSearchParams('at=arena2'), level, phys);
    expect(sec?.fortsBefore).toBe(1);
    applyDebugStart(level, sec!);
    expect(level.spawns.player).toEqual(sec!.pos);
    expect(level.spawns.enemies.some((e) => e.id === first.bossSpawnId)).toBe(false);
    expect(level.spawns.enemies.length).toBeLessThan(before);
    expect(level.forts[0].seal).toBeUndefined();
    expect(level.spawns.enemies.some((e) => e.id === level.forts[1].bossSpawnId)).toBe(true);
  });

  it('accepts raw coordinates and a yaw override; unknown ids start normally', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const { x, z } = level.spawns.player;
    const sec = resolveDebugStart(new URLSearchParams(`at=${x + 3},${z - 2}&yaw=90`), level, phys);
    expect(sec?.pos.x).toBe(x + 3);
    expect(sec?.yaw).toBeCloseTo(Math.PI / 2);
    expect(resolveDebugStart(new URLSearchParams('at=nope'), level, phys)).toBeNull();
    expect(resolveDebugStart(new URLSearchParams(''), level, phys)).toBeNull();
  });
});

describe('debug start review regressions (#96)', () => {
  it('skipped forts lose their seals before the GateController snapshots them; later forts stay sealed', async () => {
    const { Sim } = await import('../core/sim');
    const { GateController } = await import('../core/gates');
    const level = buildRiverValley();
    if (level.forts.length < 2) return;
    const sealBox = (f: (typeof level.forts)[number]) => ({ min: { ...f.courtyard.min }, max: { x: f.courtyard.min.x + 1, y: f.courtyard.min.y + 3, z: f.courtyard.min.z + 1 } });
    const seal0 = sealBox(level.forts[0]);
    level.forts[0].seal = [seal0];
    level.forts[1].seal = [sealBox(level.forts[1])];
    const sim = new Sim(level);
    const sec = resolveDebugStart(new URLSearchParams('at=arena2'), level, sim.physics)!;
    applyDebugStart(level, sec);
    const gates = new GateController(sim);
    expect(gates.isSealed(level.forts[0].id)).toBe(false);
    expect(gates.isSealed(level.forts[1].id)).toBe(true);
    expect(sim.physics.querySolids(seal0).some((s) => s.tag === 'seal')).toBe(false);
  });

  it('a y hint picks the floor at that height, not the roof above it', async () => {
    const { groundAt } = await import('./debugStart');
    const surfaces = [0, 50, 52.3];
    const probe = {
      terrainHeight: () => 0,
      groundHeight: (_x: number, _z: number, fromY = Infinity) => ({ y: Math.max(...surfaces.filter((s) => s <= fromY)) }),
    };
    expect(groundAt(probe, 0, 0, 50)!.y).toBeCloseTo(50.05);
    expect(groundAt(probe, 0, 0, 52.3)!.y).toBeCloseTo(52.35);
  });

  it('checkpoints and raw coordinates skip nothing unless &skip= says so; bossN skips the forts before it', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const cp = level.checkpoints[level.checkpoints.length - 1];
    if (cp) expect(resolveDebugStart(new URLSearchParams(`at=cp${cp.id}`), level, phys)?.fortsBefore).toBe(0);
    const { x, z } = level.spawns.player;
    expect(resolveDebugStart(new URLSearchParams(`at=${x},${z}`), level, phys)?.fortsBefore).toBe(0);
    expect(resolveDebugStart(new URLSearchParams(`at=${x},${z}&skip=1`), level, phys)?.fortsBefore).toBe(Math.min(1, level.forts.length));
    if (level.forts.length >= 2) expect(resolveDebugStart(new URLSearchParams('at=boss2'), level, phys)?.fortsBefore).toBe(1);
  });

  it('rejects empty tokens and coordinates outside the level before probing physics', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    for (const at of [',5', '5,', '1e12,0', '0,-1e12', `0,${level.bounds.max.y + 1000},0`, 'NaN,1']) {
      expect(resolveDebugStart(new URLSearchParams(`at=${at}`), level, phys)).toBeNull();
    }
  });
});

describe('a skipped fort loses its whole garrison (design walk)', () => {
  it('drops the boss, his group and everyone inside the fort; the road and later forts keep theirs', () => {
    const level = buildRiverValley();
    if (level.forts.length < 2) return;
    const phys = new PhysicsWorld(level);
    const f0 = level.forts[0];
    const boss0 = level.spawns.enemies.find((e) => e.id === f0.bossSpawnId)!;
    const inside = (e: (typeof level.spawns.enemies)[number]) => {
      const b = f0.bounds;
      return e.pos.x >= b.min.x && e.pos.x <= b.max.x && e.pos.z >= b.min.z && e.pos.z <= b.max.z && e.pos.y >= b.min.y - 1 && e.pos.y <= b.max.y + 1;
    };
    const garrison = level.spawns.enemies.filter((e) => e.id === boss0.id || e.groupId === boss0.groupId || inside(e));
    const rest = level.spawns.enemies.filter((e) => !garrison.includes(e));
    expect(garrison.length).toBeGreaterThan(1); // the King brings henchmen (and post archers once switched on)
    applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=start&skip=1'), level, phys)!);
    const ids = new Set(level.spawns.enemies.map((e) => e.id));
    for (const e of garrison) expect(ids.has(e.id)).toBe(false);
    for (const e of rest) expect(ids.has(e.id)).toBe(true);
    expect(ids.has(level.forts[1].bossSpawnId)).toBe(true);
  });

  it('a heart battle on a skipped boss’s ground keeps its members', () => {
    const level = buildRiverValley();
    const f = level.forts[0], mid = { x: (f.bounds.min.x + f.bounds.max.x) / 2, y: f.bounds.min.y, z: (f.bounds.min.z + f.bounds.max.z) / 2 };
    const three = [9801, 9802, 9803].map((id) => ({ id, kind: 'ninja' as const, pos: { ...mid }, yaw: 0, groupId: 980 }));
    level.spawns.enemies.push(...three);
    const left = (battles: Level['battles']) => {
      const l = { ...level, battles, forts: level.forts.map((q) => ({ ...q })), spawns: { ...level.spawns } };
      applyDebugStart(l, resolveDebugStart(new URLSearchParams('at=arena2'), l, new PhysicsWorld(l))!);
      return l.spawns.enemies.filter((e) => e.groupId === 980).length;
    };
    expect([left([{ groupId: 980, gap: 0.4 }]), left(undefined)]).toEqual([3, 0]);
  });

  it('skip=0 changes no enemy', () => {
    const level = buildRiverValley();
    const phys = new PhysicsWorld(level);
    const before = level.spawns.enemies.map((e) => e.id);
    applyDebugStart(level, resolveDebugStart(new URLSearchParams('at=start'), level, phys)!);
    expect(level.spawns.enemies.map((e) => e.id)).toEqual(before);
  });
});

describe('a closed (seal-only) fort', () => {
  it('offers bossN outside its shut door and no arenaN', () => {
    const level = buildRiverValley();
    const f0 = level.forts[0];
    const door = f0.gate ?? f0.entrances[0];
    if (!door) return;
    // stand the first fort in for a journey's closed arena: no gate, no entrances, its shut door is seal[0]
    level.forts[0] = { ...f0, gate: undefined, entrances: [], seal: [door, ...(f0.seal ?? [])], bossSpawnId: -1 };
    const phys = new PhysicsWorld(level);
    const secs = debugSections(level, phys);
    const boss = secs.find((s) => s.id === 'boss1');
    expect(boss).toBeDefined();
    expect(secs.some((s) => s.id === 'arena1')).toBe(false);
    const c = { x: (door.min.x + door.max.x) / 2, z: (door.min.z + door.max.z) / 2 };
    const d = Math.hypot(boss!.pos.x - c.x, boss!.pos.z - c.z);
    expect(d).toBeGreaterThan(6);
    expect(d).toBeLessThan(10);
  });

  it('#470: ?at=x,y,z or ?at=cpN over a slideTop cap never stands on the cap or the terrain beneath it: footing beside it, else no start', async () => {
    const { terrainFromFn } = await import('../core/terrain');
    const { box3 } = await import('../core/math');
    const mk = (walled: boolean) => {
      const level = buildRiverValley();
      level.terrain = terrainFromFn(-60, -60, 1, 121, 121, () => 0);
      level.solids = [{ id: 9001, box: box3(-0.6, 0, -0.6, 0.6, 1, 0.6), material: 'stone', slideTop: true } as (typeof level.solids)[number]];
      // (walled: every point within 3 m round it is another cap — no footing anywhere near)
      if (walled) for (let x = -4; x < 4; x += 1.2) for (let z = -4; z < 4; z += 1.2) level.solids.push({ id: 9100 + level.solids.length, box: box3(x, 0, z, x + 1.2, 1, z + 1.2), material: 'stone', slideTop: true } as (typeof level.solids)[number]);
      level.checkpoints = [{ id: 1, pos: { x: 0, y: 1, z: 0 }, yaw: 0 }];
      level.forts = [];
      level.sections = [];
      return level;
    };
    const level = mk(false);
    const phys = new PhysicsWorld(level);
    for (const at of ['0,1,0', 'cp1']) {
      const sec = resolveDebugStart(new URLSearchParams(`at=${at}`), level, phys);
      expect(sec, at).not.toBeNull();
      const p = sec!.pos;
      expect(Math.abs(p.x) < 0.6 && Math.abs(p.z) < 0.6, `${at}: not over the cap`).toBe(false);
      expect(phys.groundHeight(p.x, p.z, p.y + 0.5).solid?.slideTop ?? false).toBe(false);
      expect(p.y).toBeLessThan(0.1);
    }
    const walled = mk(true);
    const wphys = new PhysicsWorld(walled);
    expect(resolveDebugStart(new URLSearchParams('at=0,1,0'), walled, wphys)).toBeNull();
    expect(debugSections(walled, wphys).some((s) => s.id === 'cp1')).toBe(false);
  });

  it("#470, the reviewer's repro: ?at=0,0,0 beside an off-centre flagged chip (between the centre and corner samples) is moved off it — the full footprint's idle step reports no capStop there", async () => {
    const { terrainFromFn } = await import('../core/terrain');
    const { box3 } = await import('../core/math');
    const level = buildRiverValley();
    level.terrain = terrainFromFn(-60, -60, 1, 121, 121, () => 0);
    level.solids = [{ id: 9301, box: box3(0.11, 0, 0.06, 0.27, 0.0495, 0.22), material: 'stone', slideTop: true } as (typeof level.solids)[number]];
    level.forts = [];
    level.sections = [];
    const phys = new PhysicsWorld(level);
    const sec = resolveDebugStart(new URLSearchParams('at=0,0,0'), level, phys);
    expect(sec).not.toBeNull();
    const body = { pos: { ...sec!.pos }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    const c = phys.moveAndCollide(body, 1 / 60, { wasGrounded: true, stepHeight: 0.4, snapDown: 0.3 });
    expect(c.capStop ?? null).toBeNull();
    expect(Math.hypot(sec!.pos.x, sec!.pos.z)).toBeGreaterThan(0.1); // (not the rejected pose)
  });

  it("#470 round 6, the reviewer's (a): ?at=0,0,0 over a 25 mm flagged chip off the centre is moved off it (the shared predicate: no capStop under the pose it returns)", async () => {
    const { terrainFromFn } = await import('../core/terrain');
    const { box3 } = await import('../core/math');
    const { onCap } = await import('../mechanics/shared/kinematics');
    for (const [y0, y1] of [[0, 0.025], [-0.01, 0.0005]] as [number, number][]) {
      const level = buildRiverValley();
      level.terrain = terrainFromFn(-60, -60, 1, 121, 121, () => 0);
      level.solids = [{ id: 9302, box: box3(0.11, y0, 0.06, 0.27, y1, 0.22), material: 'stone', slideTop: true } as (typeof level.solids)[number]];
      level.forts = [];
      level.sections = [];
      const phys = new PhysicsWorld(level);
      expect(onCap(phys, { x: 0, y: 0.05, z: 0 }, 0.35, 1.7)).toBe(true); // (the reviewer's pose is on the chip)
      const sec = resolveDebugStart(new URLSearchParams('at=0,0,0'), level, phys);
      expect(sec).not.toBeNull();
      expect(onCap(phys, sec!.pos, 0.35, 1.7)).toBe(false);
    }
  });
});
