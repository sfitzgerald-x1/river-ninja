// WINTER's LOW WALL AND ITS ROUND GATE (`gardenEdge.ts`), alone on level ground. The stage gives the garden's outer walls as plain blocks. Every row has its control: the same
// measurement on a level where the thing is wrong.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { terrainFromFn } from '../../../core/terrain';
import { makeTestLevel } from '../../../core/testLevel';
import { createPlayer } from '../../../mechanics/player';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { MOVE } from '../../../mechanics/shared/tuning';
import { BODY } from '../../metrics';
import { EDGE_PARTS, edgeGates, gardenEdge } from './gardenEdge';
import { GARDEN_PLAN as B, type P2, type Rect } from './gardenPlan';
import { PalaceBuilder } from './kit';
import type { Site } from './templeCourt';

const T = 3_600_000;
const FLOOR: number = B.floor, OPEN: Rect = B.open, E = B.edge, R = BODY.player.radius;
const f2 = (v: number) => v.toFixed(2);
const at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} ${at3(s.box.min)} … ${at3(s.box.max)}`;

const STAGE = 'stage-wall';
function stage(): Level {
  const { bounds: O, hallCorner: H } = B, top = FLOOR + 18, t = 1;
  const walls: Rect[] = [
    { x0: H.x, z0: O.z0 - t, x1: O.x1 + t, z1: O.z0 }, // the south wall
    { x0: H.x - t, z0: O.z0 - t, x1: H.x, z1: H.z }, // the audience hall's east wall
    { x0: O.x0 - t, z0: H.z - t, x1: H.x - t, z1: H.z }, // the west garden's south wall
    { x0: O.x0 - t, z0: H.z, x1: O.x0, z1: O.z1 + t },
    { x0: O.x0, z0: O.z1, x1: O.x1 + t, z1: O.z1 + t }, // the inner wall
    { x0: O.x1, z0: O.z0, x1: O.x1 + t, z1: O.z1 }
  ];
  return {
    name: "winter's wall alone",
    bounds: box3(-66, 40, 824, 120, 120, 908),
    terrain: terrainFromFn(-66, 824, 2, 94, 43, () => FLOOR),
    solids: walls.map((r, i) => ({ id: i + 1, box: box3(r.x0, FLOOR - 1, r.z0, r.x1, top, r.z1), material: 'stone', tag: STAGE })),
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: (OPEN.x0 + OPEN.x1) / 2, y: FLOOR, z: (OPEN.z0 + OPEN.z1) / 2 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: makeTestLevel().backdrop,
  };
}
const L = ((): Level => {
  const level = stage(), S: Site = { level, b: new PalaceBuilder(level), changed: [], removed: [], stairs: [], coped: new Set() };
  gardenEdge(S);
  return level;
})();
const plainTops = (): Level => ({ ...L, solids: L.solids.map((s) => ({ ...s, slideTop: false })) });
const tagged = (tag: string) => L.solids.filter((s) => s.tag === tag);

type Pace = 'walk' | 'run';
const PACE = { walk: MOVE.walkSpeed, run: MOVE.runSpeed };
function world(level: Level, at: Vec3, yaw = 0) {
  const sim = new Sim({ ...level, spawns: { player: at, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: at, yaw }), w = { sim, p, jumps: 0, back: 0 };
  sim.add(p);
  sim.events.on('jump', () => void w.jumps++);
  sim.events.on('playerReturned', () => void w.back++);
  return w;
}
function heading(yaw: number, pace: Pace = 'run'): InputState {
  const i = emptyInput();
  i.move = { x: 0, y: pace === 'walk' ? 0.45 : 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
/** On foot through these points, never a jump. Null: he got there, and ended at the height `y` */
function goes(level: Level, from: Vec3, pts: readonly P2[], pace: Pace, y: number): string | null {
  const w = world(level, from, yawOf({ x: pts[0][0] - from.x, y: 0, z: pts[0][1] - from.z })), { sim, p } = w;
  for (const [x, z] of pts) {
    // (twice the time the way takes, and a second to get going)
    let left = Math.ceil(((2 * Math.hypot(x - p.pos.x, z - p.pos.z)) / PACE[pace] + 1) / FIXED_DT);
    for (; left > 0 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4; left--) sim.step(heading(yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z }), pace), FIXED_DT);
    if (left <= 0) return `held at ${at3(p.pos)} before (${x}, ${z})`;
  }
  if (w.jumps || w.back) return w.jumps ? 'he jumped' : 'put back';
  return Math.abs(p.pos.y - y) > 0.35 ? `ends at ${at3(p.pos)}` : null;
}

describe("winter's low wall, alone on level ground", () => {
  const [{ at: [gx, gz], wide, high }] = edgeGates();

  it('one round gate in line with winter’s door, as wide and as high as planned, and the wall open at both ends', () => {
    expect(edgeGates().map((g) => g.at)).toEqual(E.gates);
    expect([gx, gz]).toEqual([E.x, B.doors.places.find((d) => d.group === 4)!.at[1]]);
    const posts = tagged(EDGE_PARTS.postTag).map((s) => s.box).sort((p, q) => p.min.z - q.min.z), lintel = tagged(EDGE_PARTS.tag).filter((s) => s.box.min.z < gz && s.box.max.z > gz);
    expect(posts.length).toBe(2);
    expect(posts[1].min.z - posts[0].max.z).toBeCloseTo(wide, 6);
    expect(lintel.map((s) => s.box.min.y - FLOOR)).toEqual([expect.closeTo(high, 6)]);
    const all = [...tagged(EDGE_PARTS.tag), ...tagged(EDGE_PARTS.postTag)];
    expect([Math.min(...all.map((s) => s.box.min.z)), Math.max(...all.map((s) => s.box.max.z))]).toEqual([E.z0, E.z1]);
    expect(Math.max(...all.filter((s) => !lintel.includes(s) && s.tag === EDGE_PARTS.tag).map((s) => s.box.max.y)) - FLOOR).toBeCloseTo(E.high, 6);
  });

  it('he walks and runs through the gate and round both ends, 5 of 5 each way, never a jump', () => {
    const bad: string[] = [], side = wide / 2 - R - 0.1, far = 3;
    for (const pace of ['walk', 'run'] as Pace[]) for (const way of [1, -1]) {
      const a = gx + way * far, c = gx - way * far;
      for (let n = 0; n < 5; n++) {
        const lz = gz - side + (side * n) / 2, why = goes(L, { x: a, y: FLOOR, z: lz }, [[c, lz]], pace, FLOOR);
        if (why) bad.push(`through the gate at a ${pace}, z ${f2(lz)}: ${why}`);
      }
      for (const z of [E.z0 - 1.2, E.z1 + 1.2]) { const why = goes(L, { x: a, y: FLOOR, z }, [[c, z]], pace, FLOOR); if (why) bad.push(`round the end at z ${f2(z)} at a ${pace}: ${why}`); }
    }
    expect(bad).toEqual([]);
    const beside = gz + wide / 2 + 2;
    expect(goes(L, { x: gx + far, y: FLOOR, z: beside }, [[gx - far, beside]], 'walk', FLOOR), 'the control: beside the gate the wall stops him').toMatch(/^held/);
  }, T);

  it('whoever drops onto its top slides off, at 20 places, and can walk away', () => {
    const drop = (level: Level, from: Vec3): string | null => {
      const { sim, p, back } = world(level, from);
      let still = 0;
      for (let k = 0; k < 600 && still < 30; k++) { sim.step(emptyInput(), FIXED_DT); still = p.motor.grounded && !isUnstandableTop(p.body.groundSolid) ? still + 1 : 0; }
      return back || still < 30 ? `never at rest, at ${at3(p.pos)}` : p.body.groundSolid ? `he stands on ${show(p.body.groundSolid)}` : Math.abs(p.pos.y - FLOOR) > 0.1 ? `ends at ${at3(p.pos)}` : null;
    };
    const places = Array.from({ length: 20 }, (_, i): Vec3 => ({ x: E.x, y: FLOOR + 5, z: E.z0 + ((E.z1 - E.z0) * (i + 0.5)) / 20 }));
    expect(places.map((q) => drop(L, q)).filter(Boolean)).toEqual([]);
    expect(places.filter((q) => drop(plainTops(), q)?.startsWith('he stands on')).length, 'the control: plain tops keep him').toBe(20);
  }, T);

  it('a leap over it lands him on the ground behind, and none ends on it', () => {
    const bad: string[] = [];
    let over = 0;
    for (const way of [1, -1]) for (const z of [E.z0 + 4, gz + 6, E.z1 - 4]) for (const off of [2.4, 3.6]) {
      const yaw = way > 0 ? -Math.PI / 2 : Math.PI / 2, { sim, p } = world(L, { x: E.x + way * off, y: FLOOR, z }, yaw);
      for (let k = 0; k < 240; k++) {
        const i = k < 60 ? heading(yaw) : emptyInput();
        if (k < 40) i.down.jump = true;
        if (k === 2 || k === 20) i.pressed.jump = true;
        sim.step(i, FIXED_DT);
      }
      if (!p.motor.grounded || Math.abs(p.pos.y - FLOOR) > 0.1) bad.push(`from ${off} m, z ${f2(z)}: at ${at3(p.pos)}`);
      if ((p.pos.x - E.x) * way < -0.5) over++;
    }
    expect(bad).toEqual([]);
    expect(over, 'some of them do get over').toBeGreaterThan(0);
  }, T);
});
