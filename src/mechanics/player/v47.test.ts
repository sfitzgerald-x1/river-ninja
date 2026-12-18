// v5.0 (user ruling, 2026-12-18: "can we fix it such that you cant take damage in water?"): WATER NEVER HURTS THE
// PLAYER. A 'deepWater' zone is boundary water — "the current" returns him to the last safe ground with the same search
// and pose rules as a hazard return, but with no pip, no playerDamaged, no hurt, no mercy window; a failed search costs
// nothing (he swims; retried every 10 ticks). Kill volumes and the kill plane are unchanged.
import { describe, expect, it } from 'vitest';
import type { Level, Zone } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { PLAYER } from '../shared/tuning';
import { inp, rig } from './testkit';

/** A bank (z ≤ 4, y 0) dropping into a 3 m pool (z > 4) of deep water; the zone of `kind` over the pool (a kill volume
 *  reaches the surface: it tests the plain body box, while boundary water tests the swimmer's water column). */
const pool = (kind: Zone['kind'] = 'deepWater') => (l: Level) => {
  l.terrain = terrainFromFn(-40, -40, 1, 81, 81, (_x, z) => (z > 4 ? -3 : 0));
  // (36 m of water: a sprint off the bank now starts a water run — M-WATER — which sinks into the zone when it ends)
  l.rivers = [{ points: [{ x: -40, y: 22 }, { x: 40, y: 22 }], widths: [36, 36], surfaceY: [-0.5, -0.5], flow: 0 }];
  l.zones = [{ id: 950, kind, box: box3(-40, -4, 4.5, 40, kind === 'killVolume' ? 0 : -1, 40) }];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
type Entry = 'walk' | 'sprint' | 'roll' | 'jump' | 'phase' | 'fall' | 'knocked';
/** Drive one entry into the pool; returns the pose of the first return, the run, and whether hurt mode was ever seen. */
function enter(entry: Entry, kind: Zone['kind'] = 'deepWater', hp?: number) {
  const kit = createCombatKit();
  const r = rig({ x: 0, y: 0, z: entry === 'phase' ? -1.5 : entry === 'knocked' ? 2.5 : 0 }, { settle: 0, combat: kit.combat, level: pool(kind) } as never);
  r.p.grantAbility('phase');
  if (hp !== undefined) (r.p as unknown as { health: { hp: number } }).health.hp = hp;
  const ctx = () => r.sim.context(inp({}), 1 / 60);
  let hurt = false;
  let back: Vec3 | null = null;
  const n0 = r.p.hazardReturns;
  if (entry === 'fall') {
    r.p.teleport({ x: 0, y: 10, z: 9 }, ctx());
    r.p.body.grounded = false;
  }
  if (entry === 'knocked')
    r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 4, z: 9 }, pos: { x: 0, y: 1, z: -1 }, heavy: true } as never, ctx());
  for (let i = 0; i < 400 && !back; i++) {
    const spec =
      entry === 'walk' ? { down: ['forward'] } :
      entry === 'sprint' ? { down: ['forward', 'sprint'] } :
      entry === 'roll' ? (i % 30 === 0 ? { down: ['forward', 'dodge'], pressed: ['dodge'] } : { down: ['forward'] }) :
      entry === 'jump' ? (i === 10 ? { down: ['forward', 'jump'], pressed: ['jump'] } : { down: ['forward'] }) :
      entry === 'phase' ? (i === 0 ? { down: ['forward', 'ability3'], pressed: ['ability3'] } : { down: ['forward'] }) :
      {};
    r.step({ yaw: 0, ...spec } as never);
    if ((r.p.motor.mode as string) === 'hurt' && entry !== 'knocked') hurt = true;
    if (r.p.hazardReturns > n0) back = { ...r.p.pos };
  }
  return { r, back, hurt };
}

const ENTRIES: Entry[] = ['walk', 'sprint', 'roll', 'jump', 'phase', 'fall', 'knocked'];

describe('v5.0: boundary water never hurts', () => {
  for (const entry of ENTRIES)
    it(`${entry} into a deepWater zone: hp unchanged, 0 playerDamaged from it, no hurt mode, returned to the same pose a kill volume there returns him to`, () => {
      const w = enter(entry);
      const k = enter(entry, 'killVolume');
      expect(w.back, 'returned').not.toBeNull();
      const hits = entry === 'knocked' ? 1 : 0; // (the knock itself is an enemy hit: it lands, as anywhere)
      expect(w.r.events('playerDamaged')).toHaveLength(hits);
      expect(w.r.p.hud().hp).toBe(PLAYER.maxHp - hits);
      expect(w.hurt).toBe(false);
      // the same search and pose rules (main's return): the kill volume's first return lands on the same pose
      expect(k.back).not.toBeNull();
      expect(Math.hypot(w.back!.x - k.back!.x, w.back!.z - k.back!.z)).toBeLessThan(1e-9);
      expect(w.back!.y).toBeCloseTo(k.back!.y, 9);
      // and the kill volume still costs its pip (unchanged; after the knock's hit the mercy window absorbs it, as on main)
      expect(k.r.p.hud().hp).toBe(PLAYER.maxHp - hits - (entry === 'knocked' ? 0 : PLAYER.hazardDamage));
    });
  for (const entry of ENTRIES.filter((e) => e !== 'knocked'))
    it(`at 1 HP: ${entry} into the water — alive, still 1 HP, no death`, () => {
      const w = enter(entry, 'deepWater', 1);
      expect(w.back).not.toBeNull();
      expect(w.r.p.alive()).toBe(true);
      expect(w.r.p.hud().hp).toBe(1);
      expect(w.r.events('playerDied')).toHaveLength(0);
    });
  it('at 1 HP the same walk into a KILL VOLUME is lethal (unchanged)', () => {
    const k = enter('walk', 'killVolume', 1);
    expect(k.r.events('playerDied').length).toBeGreaterThanOrEqual(1); // (then the default auto-respawn walks him in again)
  });
});

describe('v5.0: a failed water return search costs nothing; a kill volume stays lethal', () => {
  /** Nothing to return to: the whole level is the pool (no bank, the spawn in the water). */
  const sea = (kind: Zone['kind']) => (l: Level) => {
    l.terrain = terrainFromFn(-40, -40, 1, 81, 81, () => -3);
    l.rivers = [{ points: [{ x: -40, y: 0 }, { x: 40, y: 0 }], widths: [80, 80], surfaceY: [-0.5, -0.5], flow: 0 }];
    l.zones = [{ id: 951, kind, box: box3(-40, -4, -40, 40, -1, 40) }];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.player = { x: 0, y: -3, z: 0 };
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  it('deepWater, no pose anywhere: no damage, no death, he swims, the search is retried every 10 ticks', () => {
    const r = rig({ x: 0, y: -3, z: 0 }, { settle: 0, level: sea('deepWater') } as never);
    let searches = 0;
    const p = r.p as unknown as { findReturn: (...a: unknown[]) => unknown };
    const f0 = p.findReturn.bind(p);
    p.findReturn = (...a: unknown[]) => {
      searches++;
      return f0(...a);
    };
    const err = console.error;
    console.error = () => {};
    try {
      r.run(100, {});
    } finally {
      console.error = err;
    }
    expect(r.p.alive()).toBe(true);
    expect(r.events('playerDamaged')).toHaveLength(0);
    expect(r.events('playerDied')).toHaveLength(0);
    expect(r.p.motor.mode).toBe('swim');
    expect(searches).toBeGreaterThanOrEqual(9);
    expect(searches).toBeLessThanOrEqual(11);
  });
  it('a kill volume with no pose anywhere: lethal after one search (unchanged)', () => {
    const r = rig({ x: 0, y: -3, z: 0 }, { settle: 0, level: sea('killVolume') } as never);
    const err = console.error;
    console.error = () => {};
    try {
      r.run(30, {});
    } finally {
      console.error = err;
    }
    expect(r.p.alive()).toBe(false);
    expect(r.events('playerDied')).toHaveLength(1);
  });
  it('a body in BOTH a kill volume and a deepWater zone: the kill volume wins (a pip)', () => {
    const both = (l: Level) => {
      pool('deepWater')(l);
      l.zones.push({ id: 952, kind: 'killVolume', box: box3(-40, -4, 4.5, 40, 0, 16) });
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, level: both } as never);
    r.until(() => r.p.hazardReturns > 0, { down: ['forward'] }, 400);
    expect(r.p.hud().hp).toBe(PLAYER.maxHp - PLAYER.hazardDamage);
    expect(r.events('playerDamaged')).toHaveLength(1);
  });
});

describe('v5.0: water without a zone never hurts either (the level side of the rule)', () => {
  const crossing = (deep: boolean) => (l: Level) => {
    l.terrain = terrainFromFn(-40, -40, 1, 81, 81, (_x, z) => (z > 4 && z < 16 ? (deep ? -3 : -0.3) : 0));
    l.rivers = [{ points: [{ x: -40, y: 10 }, { x: 40, y: 10 }], widths: [12, 12], surfaceY: [-0.05, -0.05], flow: 0.5 }];
    l.zones = [];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  for (const [what, deep, spec] of [
    ['running across a shallow crossing', false, { down: ['forward'] }],
    ['sprinting / water-running across it', false, { down: ['forward', 'sprint'] }],
    ['rolling across it', false, null],
    ['swimming a deep pool with no zone', true, { down: ['forward'] }],
    ['sprinting into the deep pool', true, { down: ['forward', 'sprint'] }],
  ] as const)
    it(`${what}: 0 damage events`, () => {
      const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, level: crossing(deep) } as never);
      for (let i = 0; i < 360; i++) r.step({ yaw: 0, ...(spec ?? (i % 30 === 0 ? { down: ['forward', 'dodge'], pressed: ['dodge'] } : { down: ['forward'] })) } as never);
      expect(r.events('playerDamaged')).toHaveLength(0);
      expect(r.p.hazardReturns).toBe(0);
      expect(r.p.pos.z).toBeGreaterThan(deep ? 5 : 16);
    });
});

describe('M-WATER.1 (review S1): a SUBMERGED boundary zone is crossed by a water run — the level must not rely on one', () => {
  /** The original 12 m v5.0 pool: a bank (z ≤ 4, y 0) dropping into a 3 m pool to z 16 (dry ground beyond, at −3);
   *  the zone either submerged (top 0.5 m under the surface) or reaching the surface. */
  const pool12 = (surfaceZone: boolean) => (l: Level) => {
    l.terrain = terrainFromFn(-40, -40, 1, 81, 81, (_x, z) => (z > 4 ? -3 : 0));
    l.rivers = [{ points: [{ x: -40, y: 10 }, { x: 40, y: 10 }], widths: [12, 12], surfaceY: [-0.5, -0.5], flow: 0 }];
    l.zones = [{ id: 953, kind: 'deepWater', box: box3(-40, -4, 4.5, 40, surfaceZone ? 1.5 : -1, 16) }];
    l.solids = [];
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };
  const sprint = (surfaceZone: boolean) => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, level: pool12(surfaceZone) } as never);
    const n0 = r.p.hazardReturns;
    let skimmed = false;
    let returnedAt = -1;
    for (let i = 0; i < 180 && returnedAt < 0; i++) {
      r.step({ yaw: 0, down: ['forward', 'sprint'] });
      skimmed ||= r.p.body.skimming;
      if (r.p.hazardReturns > n0) returnedAt = i;
    }
    return { r, skimmed, returnedAt };
  };
  it('submerged zone: the sprint off the bank skims across and reaches the far side with ZERO returns (documented)', () => {
    const o = sprint(false);
    expect(o.skimmed).toBe(true);
    expect(o.returnedAt).toBe(-1);
    expect(o.r.p.pos.z).toBeGreaterThan(16);
  });
  it('surface-reaching zone: the same sprint is returned on the skim', () => {
    const o = sprint(true);
    expect(o.returnedAt).toBeGreaterThanOrEqual(0);
    expect(o.r.p.hud().hp).toBe(PLAYER.maxHp);
  });
});
