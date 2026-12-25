// UN-STANDABLE TOPS (shared kinematics): a body whose step resolves onto a 'trunk' / 'ward' top is not grounded there and
// slides off at UNSTANDABLE_SHOVE by a CLEAR exit with SAFE footing; a class that does not call the helper is unchanged.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone, ZoneKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { applyGravity, isUnstandableTop, offTrunkTop, type TopExitMemo, type TopExitOptions, UNSTANDABLE_SHOVE } from './kinematics';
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

describe('offTrunkTop EXIT COMMITMENT (TopExitOptions.memo): a chosen exit is kept while it stays clear and safe', () => {
  /** A body (radius r) dropped on a 0.6 m-wide trunk top with a horizontal velocity; the helper with / without a memo
   *  (and with / without the context's time); the bearing of every slide step it acted on. */
  function slide(lvl: Level, o: { r?: number; vel?: Vec3; memo?: boolean; time?: boolean; mid?: (phys: PhysicsWorld, memo: TopExitMemo, i: number) => void } = {}) {
    const phys = new PhysicsWorld(lvl);
    const r = o.r ?? 0.5;
    const body = { pos: { x: 0.05, y: 2.2, z: 0.05 }, vel: { ...(o.vel ?? { x: 0, y: 0, z: 0 }) }, radius: r, height: 1.7 };
    const memo: TopExitMemo = { yaw: 0, until: -Infinity };
    let grounded = false;
    let t = 0;
    const yaws: number[] = [];
    let firstAct = -1;
    let offAt = -1;
    let inside = 0;
    const trace: string[] = [];
    for (let i = 0; i < 120; i++) {
      body.vel.y = grounded ? 0 : applyGravity(body.vel.y, FIXED_DT);
      if (grounded) {
        body.vel.x *= 0.8;
        body.vel.z *= 0.8;
      }
      const c = phys.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
      t += FIXED_DT;
      const acted = offTrunkTop(c, body, o.time === false ? { physics: phys } : { physics: phys, time: t }, o.memo ? { memo } : undefined);
      if (acted) {
        if (firstAct < 0) firstAct = t;
        yaws.push(Math.atan2(body.vel.x, body.vel.z));
        o.mid?.(phys, memo, yaws.length);
      } else if (firstAct >= 0 && offAt < 0) offAt = t;
      grounded = c.grounded;
      trace.push(`${body.pos.x.toFixed(5)},${body.pos.y.toFixed(5)},${body.pos.z.toFixed(5)}`);
      if (phys.zonesAt(box3(body.pos.x - r, body.pos.y, body.pos.z - r, body.pos.x + r, body.pos.y + 1.7, body.pos.z + r)).length) inside++;
    }
    let changes = 0;
    for (let k = 1; k < yaws.length; k++) if (Math.abs(Math.atan2(Math.sin(yaws[k] - yaws[k - 1]), Math.cos(yaws[k] - yaws[k - 1]))) > 0.15) changes++;
    return { changes, onTop: offAt < 0 ? Infinity : offAt - firstAct, inside, yaws, body, trace };
  }
  const trunk = (): Solid => ({ id: nextId++, box: box3(-0.3, 0, -0.3, 0.3, 1.8, 0.3), material: 'wood', shape: 'cylinder', tag: 'trunk' }) as Solid;
  /** Kill volumes on three sides (N, E, W) `g` m from the trunk; the south open. */
  const boxed = (g: number): Level =>
    level(
      [trunk()],
      [zone('killVolume', box3(-3, -1, 0.3 + g, 3, 1.2, 4)), zone('killVolume', box3(0.3 + g, -1, -3, 4, 1.2, 0.3 + g)), zone('killVolume', box3(-4, -1, -3, -0.3 - g, 1.2, 0.3 + g))],
    );
  it('boxed by kill volumes on three sides (moving into a corner): with a memo off within 0.4 s with ≤ 1 change of bearing, never into a hazard (without one it wanders)', () => {
    for (const [g, r] of [[0.45, 0.5], [0.6, 0.5], [0.3, 0.35]] as const) {
      const vel = { x: 0.6, y: 0, z: -0.4 };
      const m = slide(boxed(g), { r, vel, memo: true });
      expect(m.onTop, `g ${g} r ${r}`).toBeLessThanOrEqual(0.4);
      expect(m.changes, `g ${g} r ${r}`).toBeLessThanOrEqual(1);
      expect(m.inside).toBe(0);
      const plain = slide(boxed(g), { r, vel });
      expect(plain.onTop > 0.4 || plain.changes > 1, `g ${g} r ${r}: the fixture wanders without a memo`).toBe(true);
      expect(plain.inside).toBe(0);
    }
  });
  it('a wall placed across the committed exit mid-slide: the exit is re-chosen on that very step, and he still gets off', () => {
    let placedAt = -1;
    const m = slide(level([trunk()]), {
      vel: { x: 1, y: 0, z: 0 }, // he commits to the way he moves: +X
      memo: true,
      mid: (phys, memo, n) => {
        if (n !== 3) return;
        expect(Math.abs(memo.yaw - Math.PI / 2)).toBeLessThan(1e-9);
        // a wall right across that exit (its near face 0.9 m out: inside the exit, clear of the body)
        phys.addSolid({ id: nextId++, box: box3(0.9, -2, -3, 1.2, 4, 3), material: 'stone' } as Solid);
        placedAt = n;
      },
    });
    expect(placedAt).toBe(3);
    const d = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    expect(d(m.yaws[1], m.yaws[2])).toBeLessThan(1e-9); // kept while it was clear
    expect(d(m.yaws[2], m.yaws[3])).toBeGreaterThan(0.5); // re-chosen on the step after the wall
    expect(m.onTop).toBeLessThanOrEqual(0.5);
  });
  it('a memo without the context time (or no memo at all) is exactly as before: the same trajectory to the bit', () => {
    for (const vel of [{ x: 0.6, y: 0, z: -0.4 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 }]) {
      const a = slide(boxed(0.6), { vel });
      expect(slide(boxed(0.6), { vel, memo: true, time: false }).trace).toEqual(a.trace);
    }
  });
});

describe('bounded sweep on long tops (> 4 m): Rules 1–3 and cost bound', () => {
  it('Rule 1: a top with span ≤ 4 m keeps the exact full-span sweep', () => {
    const cap = { id: nextId++, box: box3(-2, -1, -0.4, 2, 2, 0.4), material: 'stone', slideTop: true } as Solid;
    // Wall 3.5 m south (-Z): inside full-span reach (4 + 0.35 + 0.1 = 4.45 m), so -Z is walled and +Z is chosen
    const farSouth = { id: nextId++, box: box3(-5, -1, -4.0, 5, 5, -3.5), material: 'stone' } as Solid;
    const phys = new PhysicsWorld(level([cap, farSouth]));
    const body = { pos: { x: 0, y: 2, z: 0 }, vel: { x: 0, y: 0, z: -2 }, radius: 0.35, height: 1.7 };
    offTrunkTop({ grounded: false, groundSolid: null, capStop: cap } as { grounded: boolean; groundSolid: Solid | null }, body, { physics: phys, time: 1 });
    expect(Math.abs(body.vel.x), 'span 4 m still sees wall 3.5 m away and refuses straight -Z').toBeGreaterThan(1);
  });

  it('Rule 2: on a long coping (> 4 m), a far wall on the narrow side does not block stepping off the narrow side', () => {
    const coping = { id: nextId++, box: box3(-15, -1, -0.4, 15, 2, 0.4), material: 'stone', slideTop: true } as Solid;
    // Unrelated wall 10 m south (-Z): far past clearDist (0.75 m), so -Z stays clear and safe
    const farSouth = { id: nextId++, box: box3(-20, -1, -11, 20, 5, -10), material: 'stone' } as Solid;
    const phys = new PhysicsWorld(level([coping, farSouth]));
    const body = { pos: { x: 0, y: 2, z: 0 }, vel: { x: 0, y: 0, z: -2 }, radius: 0.35, height: 1.7 };
    offTrunkTop({ grounded: false, groundSolid: null, capStop: coping } as { grounded: boolean; groundSolid: Solid | null }, body, { physics: phys, time: 1 });
    expect(body.vel.z, 'long coping ignores wall 10 m away and exits -Z').toBeLessThan(-2);
  });

  it('Rule 3: a body with home on a 30 m coping walled on both narrow sides is sent home, never slid 30 m along the coping', () => {
    const coping = { id: nextId++, box: box3(-15, -1, -0.4, 15, 2, 0.4), material: 'stone', slideTop: true } as Solid;
    const north = { id: nextId++, box: box3(-16, -1, 0.4, 16, 5, 1.4), material: 'stone' } as Solid;
    const south = { id: nextId++, box: box3(-16, -1, -1.4, 16, 5, -0.4), material: 'stone' } as Solid;
    const phys = new PhysicsWorld(level([coping, north, south]));
    const home = { x: 0, y: 0, z: 8 };
    const body = { pos: { x: 0, y: 2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    for (let i = 0; i < 60; i++) {
      offTrunkTop({ grounded: false, groundSolid: null, capStop: coping } as { grounded: boolean; groundSolid: Solid | null }, body, { physics: phys, time: i * FIXED_DT }, { home });
      if (Math.hypot(body.pos.x - home.x, body.pos.z - home.z) < 0.5) break;
    }
    expect(Math.hypot(body.pos.x - home.x, body.pos.z - home.z), 'returned to home instead of sliding along 30 m coping').toBeLessThan(0.5);
  });

  // (The Lead, 25 Dec: this row used to assert a wall clock, under 16 ms a step, and went red on a loaded machine with nothing wrong. A clock is never
  //  asserted in a test file: the 16 ms bar is Performance's, on the Mac. What this row holds is the WORK: how many times a step asks the physics.)
  it('cost bound: 4 bodies on a 66 m coping, 60 steps — the physics queries of a step stay bounded, and far under a search of its whole length', () => {
    const coping = { id: nextId++, box: box3(-33, -1, -0.5, 33, 2, 0.5), material: 'stone', slideTop: true } as Solid;
    const phys = new PhysicsWorld(level([coping]));
    let asked = 0;
    const count = <K extends 'groundHeight' | 'isFree' | 'querySolids' | 'raycast' | 'lineOfSight'>(k: K): void => {
      const real = (phys[k] as (...a: unknown[]) => unknown).bind(phys);
      (phys as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => { asked++; return real(...a); };
    };
    (['groundHeight', 'isFree', 'querySolids', 'raycast', 'lineOfSight'] as const).forEach(count);
    let most = 0, first = 0;
    for (let step = 0; step < 60; step++) {
      asked = 0;
      for (let k = 0; k < 4; k++) {
        const body = { pos: { x: -25 + k * 16, y: 2, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
        offTrunkTop({ grounded: false, groundSolid: null, capStop: coping } as { grounded: boolean; groundSolid: Solid | null }, body, { physics: phys, time: step * FIXED_DT });
      }
      if (step === 0) first = asked;
      if (asked > most) most = asked;
    }
    console.log(`[kinematicsTop] 66 m coping, 4 bodies: ${first} physics queries in the first step, ${most} at the most in any of 60`);
    expect(most, 'something is asked at all (the counter is wired)').toBeGreaterThan(0);
    // (measured 25 Dec: 120 in every step, 30 a body, whatever the coping's length. A third over that is the bound; a sweep that grew with the
    //  wall's 66 m would be several times it.)
    expect(most, `at most ${most} queries in a step`).toBeLessThanOrEqual(160);
    expect(most, 'the same work in every step').toBe(first);
  });
});
