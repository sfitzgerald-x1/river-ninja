import { describe, expect, it } from 'vitest';
import type { Level } from './contract';
import { box3 } from './math';
import { PhysicsWorld, bodyBox, type Body } from './physics';
import { terrainFromFn } from './terrain';
import { makeTestLevel } from './testLevel';

const flat = (): Level => ({
  ...makeTestLevel(),
  terrain: terrainFromFn(-50, -50, 2, 51, 51, (x) => (x > 30 ? (x - 30) * 2 : 0)), // steep ramp beyond x=30
  solids: [
    { id: 1, box: box3(5, 0, -5, 6, 4, 5), material: 'stone' }, // wall
    { id: 2, box: box3(-6, 0, -1, -4, 0.3, 1), material: 'stone' }, // low step
    { id: 3, box: box3(-20, 0, -20, -10, 3, -10), material: 'rock' }, // platform
  ],
  zones: [],
  rivers: [],
  bounds: box3(-50, -50, -50, 50, 100, 50),
});

const body = (x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): Body => ({ pos: { x, y, z }, vel: { x: vx, y: vy, z: vz }, radius: 0.35, height: 1.7 });

describe('PhysicsWorld 3D', () => {
  it('falls and lands on terrain', () => {
    const w = new PhysicsWorld(flat());
    const b = body(0, 5, 0);
    let c;
    for (let i = 0; i < 120; i++) {
      b.vel.y -= 32 / 60;
      c = w.moveAndCollide(b, 1 / 60);
    }
    expect(b.pos.y).toBeCloseTo(0, 1);
    expect(c!.grounded).toBe(true);
  });

  it('lands on a box top', () => {
    const w = new PhysicsWorld(flat());
    const b = body(-15, 8, -15);
    let c;
    for (let i = 0; i < 120; i++) {
      b.vel.y -= 32 / 60;
      c = w.moveAndCollide(b, 1 / 60);
    }
    expect(b.pos.y).toBeCloseTo(3, 1);
    expect(c!.groundSolid?.id).toBe(3);
  });

  it('stops at walls at sprint speed and reports the wall normal', () => {
    const w = new PhysicsWorld(flat());
    const b = body(3, 0.001, 0, 20, 0, 0);
    let c;
    for (let i = 0; i < 20; i++) c = w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    expect(b.pos.x).toBeLessThan(5 - 0.34);
    expect(c!.walls.some((wc) => wc.normal.x === -1 && wc.solid?.id === 1)).toBe(true);
  });

  it('steps up low obstacles when grounded', () => {
    const w = new PhysicsWorld(flat());
    const b = body(-2, 0.001, 0, -6, 0, 0);
    for (let i = 0; i < 30; i++) {
      b.vel.x = -6;
      b.vel.y -= 32 / 60;
      w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    }
    expect(b.pos.x).toBeLessThan(-4.5);
  });

  it('blocks walking up terrain steeper than the walk slope', () => {
    const w = new PhysicsWorld(flat());
    const b = body(28, 0.001, 0, 8, 0, 0);
    for (let i = 0; i < 60; i++) {
      b.vel.x = 8;
      b.vel.y -= 32 / 60;
      w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    }
    expect(b.pos.x).toBeLessThan(31.5);
  });

  it('cannot walk up a steep slope at ANY slope orientation, approach angle or speed, but still climbs walkable slopes', () => {
    // ramp rising along direction `dir` (radians, in x/z), capped at 12 m
    const ramp = (grade: number, dir: number): Level => {
      const l = flat();
      const cx = Math.cos(dir);
      const cz = Math.sin(dir);
      return { ...l, solids: [], terrain: terrainFromFn(-40, -40, 0.5, 161, 161, (x, z) => Math.min(12, Math.max(0, (x * cx + z * cz - 2) * grade))) };
    };
    const run = (w: PhysicsWorld, yaw: number, speed: number, steps: number) => {
      const b = body(0, 0, 0);
      let grounded = true;
      let peak = 0;
      for (let i = 0; i < steps; i++) {
        b.vel.x = Math.cos(yaw) * speed;
        b.vel.z = Math.sin(yaw) * speed;
        b.vel.y = grounded ? 0 : b.vel.y - 32 / 60;
        grounded = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded }).grounded;
        peak = Math.max(peak, b.pos.y);
      }
      return peak;
    };
    for (const deg of [52, 55, 60, 70]) {
      const grade = Math.tan((deg * Math.PI) / 180);
      for (const dir of [0, Math.PI / 8, Math.PI / 4, (3 * Math.PI) / 8]) {
        const w = new PhysicsWorld(ramp(grade, dir));
        for (const speed of [3, 8.5, 12.5]) {
          for (const off of [0, 0.4, -0.4, 0.8]) {
            // straight up the fall line and at angles to it (the diagonal case the per-axis probe used to miss)
            expect(run(w, dir + off, speed, 180), `${deg}° slope facing ${dir.toFixed(2)} rad, yaw +${off}, ${speed} m/s`).toBeLessThan(0.7);
          }
        }
      }
    }
    // walkable slopes (35°, 45°) stay climbable at every orientation
    for (const deg of [35, 45]) {
      for (const dir of [0, Math.PI / 4]) {
        const w = new PhysicsWorld(ramp(Math.tan((deg * Math.PI) / 180), dir));
        expect(run(w, dir, 6, 150), `${deg}° walkable, facing ${dir.toFixed(2)}`).toBeGreaterThan(5);
      }
    }
  });

  it('raycast never skips a terrain crest that lies between march samples (grid-line crest, flat shots)', () => {
    // a 1 m ridge on the grid line z = 20, flat elsewhere
    const l = { ...flat(), solids: [], terrain: terrainFromFn(-40, -40, 1, 81, 81, (_x, z) => (Math.abs(z - 20) < 0.01 ? 1 : 0)) };
    const w = new PhysicsWorld(l);
    // both endpoints are above the terrain at their own x/z, the crest between them is not
    const h = w.raycast({ x: 0.3, y: 0.99, z: 19.7 }, { x: 0.3, y: 0.99, z: 20.4 });
    expect(h).not.toBeNull();
    expect(h!.point.z).toBeGreaterThan(19.7);
    expect(h!.point.z).toBeLessThanOrEqual(20.0001);
    // diagonal across cells: the bilinear surface can peak inside a cell; a ray grazing just below that peak hits
    const l2 = { ...flat(), solids: [], terrain: terrainFromFn(-40, -40, 1, 81, 81, (x, z) => ((x === 5 && z === 5) || (x === 6 && z === 6) ? 1 : 0)) };
    const w2 = new PhysicsWorld(l2);
    expect(w2.raycast({ x: 5.0, y: 0.95, z: 5.0 - 0.6 }, { x: 5.0, y: 0.95, z: 5.0 + 0.6 })).not.toBeNull();
    // and a ray above everything still misses
    expect(w.raycast({ x: 0.3, y: 1.01, z: 19.7 }, { x: 0.3, y: 1.01, z: 20.4 })).toBeNull();
    // the test level hill: the reviewer's repro (an arrow at 34 m/s across the 5.98 m crest at z = 20)
    const tl = new PhysicsWorld(makeTestLevel());
    const from = { x: 34, y: 5.975033, z: 19.72 };
    if (tl.terrainHeight(34, 20) > from.y) expect(tl.raycast(from, { x: 34, y: from.y, z: 19.72 + 34 / 60 })).not.toBeNull();
  });

  it('resolves against the nearest blocking solid first (a dynamic solid in front of a farther static never embeds the body)', () => {
    const l = { ...flat(), solids: [{ id: 50, box: box3(-3, -1, 15, 3, 1, 15.2), material: 'stone' as const }] };
    const w = new PhysicsWorld(l);
    w.setDynamicSolids([{ id: 51, box: box3(-1, 0.6, 14.97, 1, 3, 17), material: 'wood' }]);
    const b = body(0, 0.001, 14.61, 0, 0, 3);
    w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    // the dynamic solid's near face is at 14.97: the body (radius 0.35) must stop at or before 14.62
    expect(b.pos.z).toBeLessThanOrEqual(14.97 - 0.35 + 1e-6);
  });

  it('a round stem whose box starts nearer but whose bark is farther does not pre-empt a nearer wall', () => {
    const l = { ...flat(), solids: [
      { id: 1, box: box3(-3, -1, 15, 3, 1, 15.2), material: 'stone' as const },
      { id: 6, box: box3(-1.3, 1.1, 14.8, 0.7, 3, 16.8), material: 'wood' as const, shape: 'cylinder' as const },
    ] };
    const w = new PhysicsWorld(l);
    const b = body(0.67, 0.001, 14.54, 0, 0, 8.5);
    b.radius = 0.35;
    w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    expect(b.pos.z).toBeGreaterThan(14.6); // it advanced to the wall
    expect(b.pos.z).toBeLessThanOrEqual(15 - 0.35 + 1e-6); // and stopped at the wall's face
  });

  it('a low lip in front of a higher (still steppable) step does not stall the body', () => {
    const l = { ...flat(), solids: [
      { id: 70, box: box3(-1, 0, 14.97, 1, 0.15, 15), material: 'stone' as const },
      { id: 71, box: box3(-1, 0, 15, 1, 0.3, 16), material: 'stone' as const },
    ] };
    const w = new PhysicsWorld(l);
    const b = body(0, 0.001, 14.61, 0, 0, 3);
    let grounded = true;
    for (let i = 0; i < 12; i++) {
      b.vel.z = 3;
      b.vel.y = grounded ? 0 : b.vel.y - 32 / 60;
      grounded = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded }).grounded;
    }
    expect(b.pos.y).toBeGreaterThan(0.29);
    expect(b.pos.z).toBeGreaterThan(14.9);
  });

  it('a step-up onto a low box still runs the steep-terrain checks', () => {
    const l = { ...flat(), solids: [{ id: 80, box: box3(-1, 0, 14.98, 1, 0.1, 15.5), material: 'stone' as const }],
      terrain: terrainFromFn(-20, -20, 0.5, 81, 81, (_x, z) => Math.max(0, z - 15) * 3) };
    const w = new PhysicsWorld(l);
    const b = body(0, 0.001, 14.61, 0, 0, 6);
    w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    expect(b.pos.z).toBeLessThan(14.65); // blocked by the steep (71.6°) terrain rising at the lead edge
  });

  it('a ray aimed exactly along the seam between two coplanar boxes still hits the wall', () => {
    const l = { ...flat(), solids: [
      { id: 60, box: box3(-2, 0, 10, 0, 3, 11), material: 'stone' as const },
      { id: 61, box: box3(0, 0, 10, 2, 3, 11), material: 'stone' as const },
    ] };
    const w = new PhysicsWorld(l);
    const h = w.raycast({ x: 0, y: 1.5, z: 5 }, { x: 0, y: 1.5, z: 10.1 });
    expect(h).not.toBeNull();
    expect(h!.point.z).toBeCloseTo(10, 5);
    expect(w.lineOfSight({ x: 0, y: 1.5, z: 5 }, { x: 0, y: 1.5, z: 10.1 })).toBe(false);
  });

  it('raycasts against boxes and terrain', () => {
    const w = new PhysicsWorld(flat());
    const hit = w.raycast({ x: 0, y: 2, z: 0 }, { x: 10, y: 2, z: 0 });
    expect(hit?.solid?.id).toBe(1);
    expect(hit?.point.x).toBeCloseTo(5, 3);
    const down = w.raycast({ x: 0, y: 10, z: 0 }, { x: 0, y: -10, z: 0 });
    expect(down?.solid).toBeNull();
    expect(down?.point.y).toBeCloseTo(0, 2);
    expect(w.lineOfSight({ x: -2, y: 2, z: 0 }, { x: 4, y: 2, z: 0 })).toBe(true);
  });

  it('test level: water sample in the stream', () => {
    const w = new PhysicsWorld(makeTestLevel());
    expect(w.waterAt(0, 50)).not.toBeNull();
    expect(w.waterAt(0, 0)).toBeNull();
  });

  it('walks uphill on terrain without sinking, and lifts a body spawned under the terrain', () => {
    const level = makeTestLevel();
    const w = new PhysicsWorld(level);
    const b = body(10, 1, 14);
    let grounded = false;
    let minAbove = Infinity;
    for (let i = 0; i < 400; i++) {
      b.vel.x = 8; // toward the hill at x 35
      b.vel.y -= 32 / 60;
      const c = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded });
      grounded = c.grounded;
      if (i > 10) minAbove = Math.min(minAbove, b.pos.y - w.terrainHeight(b.pos.x, b.pos.z));
    }
    expect(minAbove).toBeGreaterThan(-0.05);
    const s = body(6, 0, 34); // terrain here is ~0.19 m above y=0
    for (let i = 0; i < 30; i++) {
      s.vel.y -= 32 / 60;
      w.moveAndCollide(s, 1 / 60);
    }
    expect(s.pos.y).toBeGreaterThan(w.terrainHeight(6, 34) - 0.02);
  });

  it('stays grounded sprinting downhill, and a body at support height on a slope is free (isFree matches groundUnder)', () => {
    const w = new PhysicsWorld(makeTestLevel());
    const b = body(35, 6.5, 20); // hill summit (~6 m)
    let grounded = false;
    for (let i = 0; i < 60; i++) {
      b.vel.y -= 32 / 60;
      grounded = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded }).grounded;
    }
    expect(grounded).toBe(true);
    let airborne = 0;
    for (let i = 0; i < 140; i++) {
      b.vel.x = 12.5; // sprint +X down the flank
      b.vel.y = Math.min(b.vel.y, 0) - 32 / 60;
      const c = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded });
      grounded = c.grounded;
      if (grounded) b.vel.y = 0;
      else airborne++;
    }
    expect(airborne).toBe(0);
    const s = body(25, 6, 20); // ~16 degree flank
    for (let i = 0; i < 60; i++) {
      s.vel.y -= 32 / 60;
      w.moveAndCollide(s, 1 / 60);
    }
    expect(w.isFree(bodyBox({ ...s, pos: { ...s.pos, y: s.pos.y + 0.001 } }))).toBe(true);
  });

  it('steps up a 0.3 m block for narrow and wide bodies without falling back (solid support uses the full radius)', () => {
    for (const radius of [0.35, 0.85]) {
      const w = new PhysicsWorld(flat());
      w.setDynamicSolids([{ id: 1, box: box3(2, 0, -3, 6, 0.3, 3), material: 'stone' }]);
      const b: Body = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius, height: radius > 0.5 ? 2.9 : 1.7 };
      let grounded = true;
      let airborne = 0;
      let onTopAt = -1;
      for (let i = 0; i < 90; i++) {
        b.vel.x = 2.6;
        b.vel.y = grounded ? 0 : b.vel.y - 32 / 60;
        grounded = w.moveAndCollide(b, 1 / 60, { wasGrounded: grounded }).grounded;
        if (!grounded) airborne++;
        if (onTopAt < 0 && grounded && b.pos.y > 0.29) onTopAt = i;
      }
      expect(onTopAt).toBeGreaterThanOrEqual(0);
      expect(onTopAt).toBeLessThanOrEqual(40);
      expect(airborne).toBeLessThanOrEqual(1);
    }
  });

  it('test level: slide tunnel has a 1.1 m gap', () => {
    const w = new PhysicsWorld(makeTestLevel());
    expect(w.isFree(box3(18.6, 12.01, 89.6, 19.4, 13.06, 90.4))).toBe(true);
    expect(w.isFree(box3(18.6, 12.01, 89.6, 19.4, 13.3, 90.4))).toBe(false);
  });
});

import { ThirdPersonCamera } from './camera';
describe('ThirdPersonCamera shake', () => {
  it('keeps position/target unshaken (shake is render-only)', () => {
    const a = new ThirdPersonCamera();
    const b = new ThirdPersonCamera();
    b.shake = { x: 0.3, y: -0.2, z: 0.1 };
    a.snap({ x: 1, y: 0, z: 2 }, 0.5);
    b.snap({ x: 1, y: 0, z: 2 }, 0.5);
    expect(b.position).toEqual(a.position);
    expect(b.target).toEqual(a.target);
  });
});

describe('broad-phase order independence (review #25)', () => {
  const lvl = (solids: Level['solids']): Level => ({ ...flat(), solids });

  it('a wall probe straddling two grid cells reports the first-authored of two coplanar faces, not the first cell', () => {
    // Heron Gate repro shape: a climbable wall (authored first) and a non-climbable gate (authored second) share one
    // face plane; the body straddles x = 4, a grid-cell boundary. The reported wall must not depend on cell traversal.
    const w = new PhysicsWorld(
      lvl([
        { id: 10, box: box3(4, 0, 5, 8, 6, 6), material: 'stone', climbable: true, tag: 'fort-wall' },
        { id: 11, box: box3(0, 0, 5, 4, 6, 6), material: 'wood', tag: 'gate' },
      ]),
    );
    const b = body(4, 0.001, 5 - 0.36, 0, 0, 0.5);
    const c = w.moveAndCollide(b, 1 / 60, { wasGrounded: true });
    const front = c.walls.find((wc) => wc.normal.z === -1);
    expect(front?.solid?.id).toBe(10);
  });

  it('rising under two ceilings stops at the LOWER one (never inside it)', () => {
    const w = new PhysicsWorld(
      lvl([
        { id: 20, box: box3(0, 2.25, -2, 4, 3, 2), material: 'stone' }, // higher ceiling, first grid cell
        { id: 21, box: box3(4, 2.2, -2, 8, 3, 2), material: 'stone' }, // lower ceiling, next cell
      ]),
    );
    const b = body(4, 0.45, 0, 0, 9, 0);
    const c = w.moveAndCollide(b, 1 / 60);
    expect(b.pos.y + b.height).toBeLessThanOrEqual(2.2 + 1e-6);
    expect(c.ceiling?.id).toBe(21);
  });
});

describe('zone broad-phase', () => {
  it('zonesAt / inZone match a linear scan, in level order, and follow edits to level.zones', async () => {
    const { makeTestLevel } = await import('./testLevel');
    const { PhysicsWorld } = await import('./physics');
    const { boxesOverlap, box3 } = await import('./math');
    const level = makeTestLevel();
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 400; i++) {
      const x = rnd() * 300 - 150, z = rnd() * 300 - 50, w = 0.5 + rnd() * 40, d = 0.5 + rnd() * 6;
      level.zones.push({ id: 10_000 + i, kind: rnd() < 0.7 ? 'deepWater' : 'grass', box: box3(x, -2, z, x + w, 3, z + d) });
    }
    const physics = new PhysicsWorld(level);
    const linear = (b: ReturnType<typeof box3>, kind?: string) => level.zones.filter((zn) => (kind === undefined || zn.kind === kind) && boxesOverlap(zn.box, b));
    for (let i = 0; i < 500; i++) {
      const x = rnd() * 320 - 160, z = rnd() * 320 - 60, s = rnd() * 12;
      const b = box3(x, 0, z, x + s, 2, z + s);
      expect(physics.zonesAt(b).map((zn) => zn.id)).toEqual(linear(b).map((zn) => zn.id));
      expect(physics.zonesAt(b, 'deepWater').map((zn) => zn.id)).toEqual(linear(b, 'deepWater').map((zn) => zn.id));
      expect(physics.inZone(b, 'grass')).toBe(linear(b, 'grass').length > 0);
    }
    const late = box3(500, -2, 500, 504, 3, 504);
    expect(physics.inZone(late, 'killVolume')).toBe(false);
    level.zones.push({ id: 99_999, kind: 'killVolume', box: late }); // added after construction
    expect(physics.inZone(late, 'killVolume')).toBe(true);
    // same-length REPLACEMENT (the documented way to edit bounds) is seen too
    const moved = box3(600, -2, 600, 604, 3, 604);
    level.zones = level.zones.map((zn) => (zn.id === 99_999 ? { ...zn, box: moved } : zn));
    expect(physics.inZone(late, 'killVolume')).toBe(false);
    expect(physics.inZone(moved, 'killVolume')).toBe(true);
    // (`ahead` passes over `returnOnly` on deep water only: a kill volume marked by mistake stays one)
    const deep = box3(-20, 50, 60, -16, 55, 64), kill = box3(-20, 50, 70, -16, 55, 74); // (over all the others)
    level.zones.push({ id: 99_997, kind: 'deepWater', box: deep, returnOnly: true }, { id: 99_998, kind: 'killVolume', box: kill, returnOnly: true });
    expect([physics.inZone(deep, 'deepWater'), physics.inZone(deep, 'deepWater', true)]).toEqual([true, false]);
    expect([physics.inZone(kill, 'killVolume'), physics.inZone(kill, 'killVolume', true)]).toEqual([true, true]);
  });

  it('the dedupe stamp wraps at 2^32 without returning a multi-cell zone more than once (review #47)', async () => {
    const { makeTestLevel } = await import('./testLevel');
    const { PhysicsWorld } = await import('./physics');
    const { box3 } = await import('./math');
    const level = makeTestLevel();
    level.zones = [{ id: 1, kind: 'grass', box: box3(0, -1, 0, 40, 2, 40) }]; // spans 5 × 5 cells
    const physics = new PhysicsWorld(level);
    const q = box3(-1, 0, -1, 41, 1, 41);
    expect(physics.zonesAt(q)).toHaveLength(1); // builds the grid
    (physics as unknown as { zoneStamp: number }).zoneStamp = 0xffffffff - 1;
    for (let i = 0; i < 4; i++) expect(physics.zonesAt(q)).toHaveLength(1);
  });
});
