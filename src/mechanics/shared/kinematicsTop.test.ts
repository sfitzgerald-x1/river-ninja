// UN-STANDABLE TOPS (shared kinematics): a body whose step resolves onto a 'trunk' / 'ward' top is not grounded there and
// slides off at UNSTANDABLE_SHOVE by a CLEAR exit with SAFE footing; a class that does not call the helper is unchanged.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone, ZoneKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { applyGravity, isUnstandableTop, offTrunkTop, type TopExitOptions, UNSTANDABLE_SHOVE } from './kinematics';
import { MOVE } from './tuning';

let nextId = 1;
const level = (solids: Solid[], zones: Zone[] = [], h: (x: number, z: number) => number = () => 0): Level =>
  ({
    name: 'tops',
    bounds: box3(-20, -5, -20, 20, 30, 20),
    terrain: terrainFromFn(-20, -20, 0.25, 161, 161, h),
    solids,
    zones,
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: -10 }, playerYaw: 0, enemies: [] },
    forts: [],
  }) as unknown as Level;
const stem = (tag: string | undefined, r = 0.25, top = 1.8): Solid =>
  ({ id: nextId++, box: box3(-r, top - 1.8, -r, r, top, r), material: 'wood', shape: 'cylinder', ...(tag ? { tag } : {}) }) as Solid;
const wall = (x0: number, z0: number, x1: number, z1: number): Solid => ({ id: nextId++, box: box3(x0, -2, z0, x1, 4, z1), material: 'stone' }) as Solid;
const zone = (kind: ZoneKind, b: Box3): Zone => ({ id: nextId++, kind, box: b });
const bodyBox = (p: Vec3): Box3 => box3(p.x - 0.35, p.y, p.z - 0.35, p.x + 0.35, p.y + 1.7, p.z + 0.35);

interface Run {
  body: { pos: Vec3; vel: Vec3; radius: number; height: number };
  groundedOnTop: number;
  restingOnTop: number;
  acted: number;
  grounded: boolean;
  inZone: number;
}
/** Drop a 0.35 m body onto the top from 0.4 m above it (with an optional horizontal velocity); step `ticks` with (or
 *  without) the helper after each move. */
function drop(lvl: Level, use: boolean, o: { at?: Vec3; vel?: Vec3; top?: number; opts?: TopExitOptions; ticks?: number } = {}): Run {
  const phys = new PhysicsWorld(lvl);
  const top = o.top ?? 1.8;
  const at = o.at ?? { x: 0.05, y: 0, z: 0 };
  const body = { pos: { x: at.x, y: top + 0.4, z: at.z }, vel: { ...(o.vel ?? { x: 0, y: 0, z: 0 }) }, radius: 0.35, height: 1.7 };
  const ctx = { physics: phys };
  let grounded = false;
  const r: Run = { body, groundedOnTop: 0, restingOnTop: 0, acted: 0, grounded: false, inZone: 0 };
  for (let i = 0; i < (o.ticks ?? 90); i++) {
    body.vel.y = grounded ? 0 : applyGravity(body.vel.y, FIXED_DT);
    if (grounded) {
      body.vel.x *= 0.8; // (a class's own ground friction)
      body.vel.z *= 0.8;
    }
    const c = phys.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
    if (use && offTrunkTop(c, body, ctx, o.opts)) r.acted++;
    grounded = c.grounded;
    const onTop = Math.abs(body.pos.y - top) < 0.01;
    if (onTop) r.restingOnTop++;
    if (onTop && grounded) r.groundedOnTop++;
    if (phys.zonesAt(bodyBox(body.pos)).some((z) => z.kind === 'killVolume' || z.kind === 'deepWater')) r.inZone++;
  }
  r.grounded = grounded;
  return r;
}

describe('offTrunkTop: a trunk or ward top is never a standing place', () => {
  it('isUnstandableTop: trunk and ward only', () => {
    expect(isUnstandableTop({ tag: 'trunk' })).toBe(true);
    expect(isUnstandableTop({ tag: 'ward' })).toBe(true);
    expect(isUnstandableTop({ tag: 'gate' })).toBe(false);
    expect(isUnstandableTop({})).toBe(false);
    expect(isUnstandableTop(null)).toBe(false);
  });
  for (const tag of ['trunk', 'ward'])
    it(`a body dropped onto a ${tag} top: never grounded there, off it within 0.5 s, then grounded on the terrain`, () => {
      const r = drop(level([stem(tag)]), true);
      expect(r.acted).toBeGreaterThan(0);
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.y).toBeLessThan(0.05);
    });
  it('the exit order on open ground: outward from the axis when still, along its motion when moving, along yaw when dead centre', () => {
    const phys = new PhysicsWorld(level([stem('trunk')]));
    const ctx = { physics: phys };
    const top = (pos: Vec3, vel: Vec3, yaw = 0) => {
      const body = { pos: { ...pos }, vel: { ...vel }, radius: 0.35, height: 1.7 };
      const c = { grounded: true, groundSolid: phys.level.solids[0] };
      expect(offTrunkTop(c, body, ctx, { yaw })).toBe(true);
      expect(c.grounded).toBe(false);
      expect(c.groundSolid).toBeNull();
      return body.vel;
    };
    const still = top({ x: 0.1, y: 1.8, z: 0 }, { x: 0, y: 0, z: 0 });
    expect(still.x).toBeCloseTo(UNSTANDABLE_SHOVE, 6);
    expect(still.z).toBeCloseTo(0, 6);
    const moving = top({ x: 0.1, y: 1.8, z: 0 }, { x: 0, y: 0, z: 1 });
    expect(moving.z).toBeCloseTo(UNSTANDABLE_SHOVE, 6); // (on along its way: topped up to the shove)
    expect(moving.x).toBeCloseTo(0, 6);
    const fast = top({ x: 0.1, y: 1.8, z: 0 }, { x: 0, y: 0, z: 5 });
    expect(fast.z).toBe(5); // already faster than the shove: untouched
    const centre = top({ x: 0, y: 1.8, z: 0 }, { x: 0, y: 0, z: 0 }, Math.PI / 2);
    expect(centre.x).toBeCloseTo(UNSTANDABLE_SHOVE, 6);
  });

  it("the reviewer's WALL AHEAD (0.62 m north, the body dead centre facing it): off within 0.5 s, SIDEWAYS, on the ground", () => {
    for (const tag of ['trunk', 'ward']) {
      const r = drop(level([stem(tag), wall(-2, 0.62, 2, 0.82)]), true, { at: { x: 0, y: 0, z: 0 } });
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.y).toBeLessThan(0.05);
      expect(Math.abs(r.body.pos.x)).toBeGreaterThan(0.5); // sideways (east or west), not pressed against the wall
      expect(r.body.pos.z).toBeLessThan(0.3);
    }
  });
  for (const kind of ['killVolume', 'deepWater'] as ZoneKind[])
    it(`${kind} AHEAD (moving into it): it never exits into it while another bearing is clear`, () => {
      const r = drop(level([stem('trunk')], [zone(kind, box3(-3, -1, 0.43, 3, 1.25, 5))]), true, { vel: { x: 0, y: 0, z: 1 } });
      expect(r.inZone).toBe(0);
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.z).toBeLessThan(0.1);
    });
  for (const kind of ['killVolume', 'deepWater'] as ZoneKind[])
    it(`a NARROW ${kind} STRIP on the way (0.12 m wide, before the exit's end point; review): never crossed while the sides are open`, () => {
      // the strip lies across the northward exit between the top and where that exit would end
      for (const z0 of [0.45, 0.6, 0.8, 1.0]) {
        const r = drop(level([stem('trunk')], [zone(kind, box3(-3, -1, z0, 3, 1.25, z0 + 0.12))]), true, { vel: { x: 0, y: 0, z: 1 } });
        expect(r.inZone, `strip at z ${z0}`).toBe(0);
        expect(r.groundedOnTop).toBe(0);
        expect(r.restingOnTop, `strip at z ${z0}`).toBeLessThanOrEqual(30);
        expect(r.grounded).toBe(true);
        expect(r.body.pos.z).toBeLessThan(z0);
      }
    });
  for (const kind of ['killVolume', 'deepWater'] as ZoneKind[]) {
    it(`a small ${kind} grazing a DIAGONAL exit right beside the start pose, before any coarse sample (review): never entered`, () => {
      // the reviewer's probe: dead centre, at rest, facing north-east; a 2.5 cm × 2 cm zone just outside the standing
      // footprint's south-east corner, which the footprint sweeps over in the first 1–5 cm of the way
      const r = drop(level([stem('trunk')], [zone(kind, box3(0.361, 1.35, -0.315, 0.386, 2.2, -0.295))]), true, { at: { x: 0, y: 0, z: 0 }, opts: { yaw: Math.PI / 4 } });
      expect(r.inZone).toBe(0);
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.y).toBeLessThan(0.05);
    });
    it(`a ${kind} directly UNDER the trunk's own footprint is not on the way: it leaves normally and never overlaps it`, () => {
      const r = drop(level([stem('trunk')], [zone(kind, box3(-0.2, -1, -0.2, 0.2, 1.0, 0.2))]), true, { vel: { x: 0, y: 0, z: 1 } });
      expect(r.inZone).toBe(0);
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.z).toBeGreaterThan(0.5); // on along its own way (north), not turned aside
    });
  }
  it('a DROP AHEAD beyond what the class may take (a trunk 0.75 m from a 10 m cliff edge, facing it): it slides off on the plateau', () => {
    const cliff = (_x: number, z: number): number => (z <= 0.75 ? 10 : 0);
    for (const opts of [{ maxDrop: 6, yaw: 0 }, { yaw: 0 }]) {
      // (the second: no limit of its own — the default UNSTANDABLE_EXIT_MAX_DROP 6 m)
      const r = drop(level([stem('trunk', 0.25, 11.8)], [], cliff), true, { top: 11.8, at: { x: 0, y: 0, z: 0 }, opts });
      expect(r.groundedOnTop).toBe(0);
      expect(r.restingOnTop).toBeLessThanOrEqual(30);
      expect(r.grounded).toBe(true);
      expect(r.body.pos.y).toBeGreaterThan(9.9);
      expect(r.body.pos.z).toBeLessThan(0.75);
    }
    // the same with a class that may take the drop (maxDrop 15): over the edge, the way it faces
    const bold = drop(level([stem('trunk', 0.25, 11.8)], [], cliff), true, { top: 11.8, at: { x: 0, y: 0, z: 0 }, opts: { maxDrop: 15, yaw: 0 } });
    expect(bold.body.pos.y).toBeLessThan(0.1);
  });
  it('BOXED IN on all sides but one (walls N, E and W; moving north): it leaves by the open south', () => {
    const r = drop(level([stem('trunk'), wall(-2, 0.62, 2, 0.82), wall(0.62, -2, 0.82, 2), wall(-0.82, -2, -0.62, 2)]), true, {
      at: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 1 },
    });
    expect(r.groundedOnTop).toBe(0);
    expect(r.restingOnTop).toBeLessThanOrEqual(30);
    expect(r.grounded).toBe(true);
    expect(r.body.pos.y).toBeLessThan(0.05);
    expect(r.body.pos.z).toBeLessThan(-0.5);
  });
  it('anything else is untouched, and a class that does not call it is exactly as before', () => {
    const phys = new PhysicsWorld(level([]));
    const body = { pos: { x: 0, y: 1.8, z: 0 }, vel: { x: 0.2, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    const c = { grounded: true, groundSolid: stem('gate') };
    expect(offTrunkTop(c, body, { physics: phys })).toBe(false);
    expect(c.grounded).toBe(true);
    expect(body.vel).toEqual({ x: 0.2, y: 0, z: 0 });
    expect(offTrunkTop({ grounded: false, groundSolid: stem('trunk') }, body, { physics: phys })).toBe(false);
    // the same drops without the helper: it rests on the top, grounded (today's behaviour, unchanged)
    expect(drop(level([stem('trunk')]), false).groundedOnTop).toBeGreaterThan(60);
    expect(drop(level([stem('trunk'), wall(-2, 0.62, 2, 0.82)]), false, { at: { x: 0, y: 0, z: 0 } }).groundedOnTop).toBeGreaterThan(60);
    expect(drop(level([stem(undefined)]), true).groundedOnTop).toBeGreaterThan(60); // (an untagged stem stays standable)
  });
});
