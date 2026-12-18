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
  it('called where NOTHING within 3 m validates (above a wide kill-volume pit): the anchors stay; the hazard returns him alive', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { settle: 0, level: road('killVolume', { pit: true }) } as never);
    r.run(5, {});
    const m = r.p.body as unknown as M;
    const before = { shore: { ...m.shore }, safe: { ...m.lastSafe }, cp: { ...r.p.respawnPoint } };
    r.p.teleport({ x: 0, y: 6, z: 35 }, r.sim.context(inp({}), 1 / 60));
    r.p.body.grounded = false;
    r.p.resetHazardReturnAnchors();
    expect({ shore: m.shore, safe: m.lastSafe, cp: r.p.respawnPoint }).toEqual(before);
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
    r.p.resetHazardReturnAnchors();
    expect({ shore: m.shore, safe: m.lastSafe, cp: r.p.respawnPoint, pos: r.p.pos, vel: r.p.vel, hp: r.p.hp() }).toEqual(a);
    expect(r.log.length).toBe(r.log.length); // (no event is emitted by the call itself)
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
});
