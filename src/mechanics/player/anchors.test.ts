// P-ANCHORS: Player.resetHazardReturnAnchors() puts every hazard-return anchor (the motor's shore and last safe ground,
// the checkpoint / respawn point) at the nearest VALID return pose to where the player is — the run resume at a shrine
// otherwise sent the first hazard after it back down the road to the last plain checkpoint / shoreline.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level, River, Zone } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { inp, rig } from './testkit';

type Kind = 'killVolume' | 'deepWater';
/** A long flat road (y 0) along +z, a plain checkpoint at z 2, a hazard (surface-reaching) from z 82.6 to 90. */
const road = (kind: Kind, o: { terrain?: (x: number, z: number) => number; rivers?: River[]; extraCps?: Checkpoint[]; pit?: boolean } = {}) => (l: Level) => {
  l.terrain = terrainFromFn(-40, -20, 1, 81, 141, o.terrain ?? (() => 0));
  l.rivers = o.rivers ?? [];
  l.zones = [{ id: 701, kind, box: box3(-40, -2, 82.6, 40, 3, 90) } as Zone];
  if (o.pit) l.zones.push({ id: 702, kind: 'killVolume', box: box3(-40, -40, 30, 40, 0.5, 40) } as Zone);
  l.solids = [];
  l.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: 2 } }, ...(o.extraCps ?? [])];
  l.bounds = box3(-60, -30, -30, 60, 60, 140);
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
interface M {
  shore: Vec3;
  lastSafe: Vec3;
  placedSafe(c: Vec3, ph: unknown): Vec3 | null;
}
/** Touch the checkpoint, walk 40 m on, move to (0, 0, 82) beside the hazard — by respawn() (which now resets the
 *  anchors itself), by respawn() + the hook, or by a raw teleport (anchors untouched: today's behaviour) — then jump in. */
function resumeThenHazard(kind: Kind, how: 'respawn+hook' | 'respawn' | 'teleport') {
  const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: createCombatKit().combat, level: road(kind) } as never);
  r.run(20, {});
  const n = r.until(() => r.p.pos.z >= 42, { yaw: 0, down: ['forward'] }, 900);
  expect(n).toBeGreaterThanOrEqual(0);
  r.run(10, {});
  const ctx = r.sim.context(inp({}), 1 / 60);
  if (how === 'teleport') r.p.teleport({ x: 0, y: 0, z: 82 }, ctx);
  else r.p.respawn({ x: 0, y: 0, z: 82 }, ctx);
  if (how === 'respawn+hook') r.p.resetHazardReturnAnchors();
  const n0 = r.p.hazardReturns;
  let back: Vec3 | null = null;
  for (let i = 0; i < 120 && !back; i++) {
    r.step(i === 0 ? { yaw: 0, down: ['forward', 'jump'], pressed: ['jump'] } : { yaw: 0, down: ['forward'] });
    if (r.p.hazardReturns > n0) back = { ...r.p.pos };
  }
  return { r, back };
}
const validPose = (r: ReturnType<typeof rig>, p: Vec3) => {
  const m = r.p.body as unknown as M;
  const v = m.placedSafe({ ...p }, r.sim.physics);
  return !!v && Math.hypot(v.x - p.x, v.z - p.z) < 1e-6 && Math.abs(v.y - p.y) < 0.01;
};

describe('P-ANCHORS: resetHazardReturnAnchors', () => {
  for (const kind of ['killVolume', 'deepWater'] as Kind[]) {
    for (const how of ['respawn+hook', 'respawn'] as const)
      it(`${kind}: after a ${how} far down the road, the hazard returns him within 5 m of the respawn pose, on a valid pose`, () => {
        const { r, back } = resumeThenHazard(kind, how);
        expect(back).not.toBeNull();
        expect(Math.hypot(back!.x - 0, back!.z - 82)).toBeLessThan(5);
        expect(validPose(r, back!)).toBe(true);
        expect(r.p.alive()).toBe(true);
      });
    it(`${kind}: a raw teleport WITHOUT the hook (documented — the anchors stay): the return goes back ≈ 40 m, to the shoreline he last walked`, () => {
      const { back } = resumeThenHazard(kind, 'teleport');
      expect(back).not.toBeNull();
      expect(82 - back!.z).toBeGreaterThan(35);
    });
  }
  it('called in the AIR (2 m up): the anchors land on the ground below, a valid return pose', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume') } as never);
    r.run(5, {});
    r.p.teleport({ x: 0, y: 2, z: 20 }, r.sim.context(inp({}), 1 / 60));
    r.p.body.grounded = false;
    r.p.resetHazardReturnAnchors();
    const m = r.p.body as unknown as M;
    expect(m.shore.z).toBeCloseTo(20, 6);
    expect(m.shore.y).toBeLessThan(0.05);
    expect(validPose(r, m.shore)).toBe(true);
    expect(r.p.respawnPoint).toEqual(m.shore);
  });
  it('called on a 20° slope: a valid pose at the body', () => {
    const t = Math.tan((20 * Math.PI) / 180);
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume', { terrain: (_x, z) => (z > 15 && z < 40 ? (z - 15) * t : z >= 40 ? 25 * t : 0) }) } as never);
    r.run(5, {});
    r.p.teleport({ x: 0, y: 5 * t + 0.01, z: 20 }, r.sim.context(inp({}), 1 / 60));
    r.run(3, {});
    r.p.resetHazardReturnAnchors();
    const m = r.p.body as unknown as M;
    expect(Math.hypot(m.shore.x - r.p.pos.x, m.shore.z - r.p.pos.z)).toBeLessThan(0.6);
    expect(validPose(r, m.shore)).toBe(true);
  });
  it('called standing in shallow water (a 2 m strip): the nearest DRY valid pose, within 3 m', () => {
    const strip: River = { points: [{ x: -40, y: 21 }, { x: 40, y: 21 }], widths: [2, 2], surfaceY: [0.15, 0.15], flow: 0 };
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume', { rivers: [strip] }) } as never);
    r.run(5, {});
    r.p.teleport({ x: 0, y: 0, z: 21 }, r.sim.context(inp({}), 1 / 60));
    r.run(3, {});
    expect(r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z)).not.toBeNull();
    r.p.resetHazardReturnAnchors();
    const m = r.p.body as unknown as M;
    expect(r.sim.physics.waterAt(m.shore.x, m.shore.z)).toBeNull();
    expect(Math.hypot(m.shore.x - 0, m.shore.z - 21)).toBeLessThanOrEqual(3);
    expect(validPose(r, m.shore)).toBe(true);
  });
  it('called where NOTHING within 3 m validates (above a wide kill-volume pit): the anchors leave where he was before (the placement, then the level spawn); the hazard returns him alive', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume', { pit: true }) } as never);
    r.run(5, {});
    const m = r.p.body as unknown as M;
    const before = { shore: { ...m.shore }, safe: { ...m.lastSafe }, cp: { ...r.p.respawnPoint } };
    r.p.teleport({ x: 0, y: 6, z: 35 }, r.sim.context(inp({}), 1 / 60));
    r.p.body.grounded = false;
    r.p.resetHazardReturnAnchors();
    const sp = r.sim.physics.level.spawns.player;
    expect([m.shore, m.lastSafe].map((q) => [q.x, q.z])).toEqual([[0, 35], [0, 35]]);
    expect(r.p.respawnPoint).toEqual({ ...sp });
    expect(before.shore.z, '(it used to stay here)').toBeLessThan(20);
    const n0 = r.p.hazardReturns;
    r.until(() => r.p.hazardReturns > n0, {}, 240);
    expect(r.p.hazardReturns).toBeGreaterThan(n0);
    expect(r.p.alive()).toBe(true);
  });
  it('idempotent: calling it twice changes nothing more', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume') } as never);
    r.run(5, {});
    r.p.resetHazardReturnAnchors();
    const m = r.p.body as unknown as M;
    const a = { shore: { ...m.shore }, safe: { ...m.lastSafe }, cp: { ...r.p.respawnPoint }, pos: { ...r.p.pos }, vel: { ...r.p.vel }, hp: r.p.hp() };
    const events = r.log.length;
    r.p.resetHazardReturnAnchors();
    expect({ shore: m.shore, safe: m.lastSafe, cp: r.p.respawnPoint, pos: r.p.pos, vel: r.p.vel, hp: r.p.hp() }).toEqual(a);
    expect(r.log.length).toBe(events); // (no event is emitted by the call itself)
  });
  it('a later PLAIN checkpoint still takes over normally', () => {
    const r = rig({ x: 0, y: 0, z: 40 }, { settle: 0, level: road('killVolume', { extraCps: [{ id: 2, pos: { x: 0, y: 0, z: 50 } }] }) } as never);
    r.run(5, {});
    r.p.resetHazardReturnAnchors();
    expect(r.p.respawnPoint.z).toBeCloseTo(40, 3);
    r.until(() => r.p.pos.z >= 50, { yaw: 0, down: ['forward'] }, 600);
    r.run(3, {});
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toContain(2);
    expect(r.p.respawnPoint).toEqual({ x: 0, y: 0, z: 50 });
  });

  it('review S1: a BARE respawn() then a jump on the very first frame into boundary water → returned within 5 m of the pose', () => {
    // (the reviewer's: killed near the start, respawned 100 m on, Space on the first frame into water 2 m ahead — the
    //  motor's shoreline used to be the previous life's: returned 94.9 m back)
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: createCombatKit().combat, level: road('deepWater') } as never);
    r.run(20, {});
    r.until(() => r.p.pos.z >= 5.5, { yaw: 0, down: ['forward'] }, 300);
    const ctx = r.sim.context(inp({}), 1 / 60);
    r.p.respawn({ x: 0, y: 0, z: 80.5 }, ctx);
    const n0 = r.p.hazardReturns;
    let back: Vec3 | null = null;
    for (let i = 0; i < 150 && !back; i++) {
      r.step({ yaw: 0, down: ['forward', 'jump'], pressed: i === 0 ? ['jump'] : [] });
      if (r.p.hazardReturns > n0) back = { ...r.p.pos };
    }
    expect(back).not.toBeNull();
    expect(Math.hypot(back!.x, back!.z - 80.5)).toBeLessThan(5);
    expect(validPose(r, back!)).toBe(true);
  });
  it('review S2: after a resume, with every local candidate invalidated, the return goes to the resume pose — never the old checkpoint', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: createCombatKit().combat, level: road('killVolume') } as never);
    r.run(20, {});
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toEqual([1]);
    const ctx = r.sim.context(inp({}), 1 / 60);
    r.p.respawn({ x: 0, y: 0, z: 70 }, ctx);
    // walk on to z 75, then a kill volume covers z 71.5…82.6: the shoreline, the last safe ground and their rings are all
    // inside it (or within its margin); the resume pose at z 70 stays valid
    r.until(() => r.p.pos.z >= 75, { yaw: 0, down: ['forward'] }, 300);
    r.sim.physics.level.zones.push({ id: 703, kind: 'killVolume', box: box3(-40, -2, 71.5, 40, 3, 82.6) } as Zone);
    const n0 = r.p.hazardReturns;
    r.until(() => r.p.hazardReturns > n0, {}, 60);
    expect(r.p.hazardReturns).toBeGreaterThan(n0);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z - 70)).toBeLessThan(1);
    expect(validPose(r, { ...r.p.pos })).toBe(true);
    expect(r.p.alive()).toBe(true);
  });
  it('after a resume, the SAME plain checkpoint he held before reaching it again takes over and emits its id once more', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, level: road('killVolume') } as never);
    r.run(5, {});
    expect(r.p.checkpointId).toBe(1);
    r.p.respawn({ x: 0, y: 0, z: 20 }, r.sim.context(inp({}), 1 / 60));
    expect(r.p.checkpointId).toBeNull();
    expect(r.p.respawnPoint.z).toBeCloseTo(20, 3);
    r.until(() => r.p.pos.z <= 2, { yaw: Math.PI, down: ['forward'] }, 600);
    r.run(3, {});
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toEqual([1, 1]);
    expect(r.p.respawnPoint).toEqual({ x: 0, y: 0, z: 2 });
  });

  it('called while DEAD: ignored — the corpse never becomes an anchor; the auto-respawn comes back at the checkpoint', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, level: road('killVolume') } as never);
    r.run(20, {});
    r.until(() => r.p.pos.z >= 30, { yaw: 0, down: ['forward'] }, 600);
    const h = (r.p as unknown as { health: { hp: number } }).health;
    h.hp = 1;
    r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 5, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 1, z: 29 } } as never, r.sim.context(inp({}), 1 / 60));
    expect(r.p.alive()).toBe(false);
    r.p.resetHazardReturnAnchors();
    expect(r.p.respawnPoint).toEqual({ x: 0, y: 0, z: 2 });
    r.until(() => r.p.alive(), {}, 200);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z - 2)).toBeLessThan(0.5);
  });
  it('called EVERY tick while standing at a plain checkpoint: its id is emitted once, not every tick', () => {
    const r = rig({ x: 0, y: 0, z: 1 }, { settle: 0, level: road('killVolume') } as never);
    for (let i = 0; i < 600; i++) {
      r.step({});
      r.p.resetHazardReturnAnchors();
    }
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toEqual([1]);
  });
  it('after a resume, the resume pose itself turning hazardous → the level spawn, never the old checkpoint', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 0, combat: createCombatKit().combat, level: road('killVolume') } as never);
    r.sim.physics.level.spawns.player = { x: 0, y: 0, z: 40 };
    r.run(20, {});
    expect(r.events('checkpoint').map((e) => (e as { id: number }).id)).toEqual([1]);
    r.p.respawn({ x: 0, y: 0, z: 70 }, r.sim.context(inp({}), 1 / 60));
    r.until(() => r.p.pos.z >= 75, { yaw: 0, down: ['forward'] }, 300);
    // a kill volume over the whole resume area, the resume pose included
    r.sim.physics.level.zones.push({ id: 704, kind: 'killVolume', box: box3(-40, -2, 64, 40, 3, 82.6) } as Zone);
    const n0 = r.p.hazardReturns;
    r.until(() => r.p.hazardReturns > n0, {}, 60);
    expect(r.p.hazardReturns).toBeGreaterThan(n0);
    expect(Math.hypot(r.p.pos.x, r.p.pos.z - 40)).toBeLessThan(3.5);
    expect(r.p.pos.z).toBeGreaterThan(10);
    expect(r.p.alive()).toBe(true);
  });
});
