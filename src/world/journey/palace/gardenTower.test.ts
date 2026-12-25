// SUMMER's TOWER in the real garden, at the heights the palace is built at (`asBuilt`): three round platforms, a chain of equal steps, room on the top and round the foot, and the places where the knight leaps. Every row has
// its control: the same measurement where the thing is wrong.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { GARDEN_PLAN as P, type P2 } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { battlementStones, TOWER_PARTS as K } from './gardenTower';
import { waterEdge } from './gardenWaters';
import { HALL_FIRST_ON } from './hallIsFirst';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON } from './templeCourt';

const TIME = 1_800_000, T = P.tower, F: number = P.floor, tops = T.platforms.map((p) => p.top);
const PLAYER = { r: BODY.player.radius, h: BODY.player.height }, KNIGHT = { r: 0.5, h: 2.05 };
const f2 = (v: number) => v.toFixed(2);
const apart = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (at: P2, r: number, n = 72): P2[] => Array.from({ length: n }, (_, k) => [at[0] + r * Math.cos((2 * Math.PI * k) / n), at[1] + r * Math.sin((2 * Math.PI * k) / n)]);

let L: Level, ph: PhysicsWorld, mine: Solid[];
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = asBuilt(() => buildJourney(1)); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  ph = new PhysicsWorld(L);
  mine = L.solids.filter((s) => s.tag?.startsWith('summer-tower'));
}, TIME);

/** the highest floor under a point, from over the top */
const floorAt = ([x, z]: P2) => ph.groundHeight(x, z, tops[2] + 0.6).y;
const stands = ([x, z]: P2, y: number, b: { r: number; h: number }) => Math.abs(floorAt([x, z]) - y) < 0.02 && ph.isFree(box3(x - b.r, y + 0.02, z - b.r, x + b.r, y + b.h, z + b.r));

describe("summer's tower", () => {
  it('is three round platforms, one on the other, each 3.5 m high, solid from the ground', () => {
    const discs = mine.filter((s) => s.tag === K.platform);
    expect(discs.map((s) => [s.shape, s.material, s.box.max.y])).toEqual(tops.map((y) => ['cylinder', 'stone', y]));
    expect([F, ...tops].slice(1).map((y, i) => y - [F, ...tops][i])).toEqual([3.5, 3.5, 3.5]);
    expect(discs.slice(1).map((s, i) => s.box.min.y - discs[i].box.max.y)).toEqual([0, 0]);
    expect(discs[0].box.min.y).toBeLessThan(ph.terrainHeight(...T.at) - 0.5);
    // (none reaches out over the one below)
    expect(T.platforms.slice(1).every((p, i) => apart(p.at, T.platforms[i].at) + p.r <= T.platforms[i].r + 0.005)).toBe(true);
    expect(mine.some((s) => /stair|rail|post|roof|bracket/.test(s.tag!)), 'nothing of the old one').toBe(false);
  });

  it('its terraces are 2.7 m deep or more on their deep side, and its top has 12 m of clear floor', () => {
    const deep = (i: number) => Math.max(...round(T.platforms[i].at, T.platforms[i].r, 360).map((q) => apart(q, T.platforms[i + 1].at) - T.platforms[i + 1].r));
    expect(deep(0)).toBeGreaterThan(2.7);
    expect(deep(1)).toBeGreaterThan(2.7);
    const top = T.platforms[2], clear = (r: number) => [0, 1.5, 3, 4.5, r - PLAYER.r - 0.02].flatMap((d) => round(top.at, d, 48)).every((q) => stands(q, top.top, PLAYER));
    // (12 m of floor: nothing on the rim, stone or tree, comes nearer to the middle than 6 m)
    const near = (s: Solid) => s.shape === 'cylinder' ? apart([(s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2], top.at) - (s.box.max.x - s.box.min.x) / 2
      : Math.hypot(Math.max(s.box.min.x - top.at[0], 0, top.at[0] - s.box.max.x), Math.max(s.box.min.z - top.at[1], 0, top.at[1] - s.box.max.z));
    const rim = mine.filter((s) => s.box.max.y > top.top + 0.05);
    expect(rim.length).toBe(battlementStones().length + 1);
    expect(Math.min(...rim.map(near))).toBeGreaterThanOrEqual(6);
    // (and he can stand there: his body is a square, its corners reach 0.5 m out from his middle)
    expect(clear(5.85)).toBe(true);
    expect(clear(6.5), 'the control: at 6.5 m is the edge').toBe(false);
  });

  it('there are 3 m or more of free ground round its foot, to the water and to the walls', () => {
    const { at, ring: r } = T, B = P.bounds;
    expect(Math.min(...round(at, r, 360).map(([x, z]) => waterEdge(x, z)))).toBeGreaterThan(3);
    expect(Math.min(at[1] - r - B.z0, B.x1 - at[0] - r)).toBeGreaterThan(3);
    // (nothing solid stands within 2 m of it but its own footholds)
    const close = (d: number) => L.solids.filter((s) => !mine.includes(s) && s.tag !== SCENE_PARTS.edge.tag && s.box.max.y > F + 0.5 && s.box.min.y < F + 2)
      .filter(({ box: { min: a, max: b } }) => Math.hypot(Math.max(a.x - at[0], 0, at[0] - b.x), Math.max(a.z - at[1], 0, at[1] - b.z)) < r + d).map((s) => `${s.tag} (${f2(s.box.min.x)}, ${f2(s.box.min.z)})`);
    expect(close(2)).toEqual([]);
    expect(close(25).length, 'the control').toBeGreaterThan(0);
  });

  it('the battlement stands at the rim, sheds him, and is open where they land and in the breach', () => {
    const wall = mine.filter((s) => s.tag === K.battlement), top = T.platforms[2];
    expect(wall.length).toBe(battlementStones().length);
    expect(wall.length).toBeGreaterThan(40);
    expect(wall.every((s) => s.slideTop && Math.abs(s.box.max.y - top.top - T.battlement.high) < 1e-6)).toBe(true);
    const blocked = (deg: number) => { const a = (deg * Math.PI) / 180, d = top.r - 0.13, x = top.at[0] + d * Math.cos(a), z = top.at[1] + d * Math.sin(a); return !ph.isFree(box3(x - 0.05, top.top + 0.2, z - 0.05, x + 0.05, top.top + 0.4, z + 0.05)); };
    expect([90, 100, 110, 120, 130, 140, 146].map(blocked), 'toward the river').toEqual(Array(7).fill(false));
    expect(blocked(45), 'the breach: the great tree fills it').toBe(true);
    const bearing = (s: Solid) => (Math.atan2((s.box.min.z + s.box.max.z) / 2 - top.at[1], (s.box.min.x + s.box.max.x) / 2 - top.at[0]) * 180) / Math.PI;
    expect(wall.filter((s) => bearing(s) > 28 && bearing(s) < 60).length, 'no stone there').toBe(0);
    expect([70, 160, 200, 240, 290, 340].map(blocked), 'the control: elsewhere it stands').toEqual(Array(6).fill(true));
  });

  it('the player gets up by himself, platform by platform, over the footholds', () => {
    const climb = (level: Level, i: number) => {
      const { rect: q } = T.footholds[i], below = i ? tops[i - 1] : F, c: P2 = [(q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2], into: P2 = T.platforms[i].at, away = i === 2 ? [0, 1] : [-1, 0];
      const from: Vec3 = { x: c[0] + away[0] * 1.5, y: below + 0.03, z: c[1] + away[1] * 1.5 }, yaw = yawOf({ x: into[0] - from.x, y: 0, z: into[1] - from.z });
      const sim = new Sim({ ...level, spawns: { player: from, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: from, yaw });
      sim.add(p);
      // (he holds forward and jumps whenever he stands on something)
      for (let k = 0; k < 420; k++) {
        const at = p.pos, i2: InputState = emptyInput(), w = yawOf({ x: into[0] - at.x, y: 0, z: into[1] - at.z }), go = k > 10;
        i2.move = { x: 0, y: go ? 1 : 0 };
        i2.down.forward = go;
        i2.cameraYaw = w;
        i2.aimDir = { x: Math.sin(w), y: 0, z: Math.cos(w) };
        i2.pressed.jump = go && p.motor.grounded && k % 12 === 0;
        i2.down.jump = go && k % 60 < 40;
        sim.step(i2, FIXED_DT);
        if (p.motor.grounded && p.pos.y > tops[i] - 0.05) return { up: true };
      }
      return { up: false };
    };
    expect([0, 1, 2].map((i) => climb(L, i).up)).toEqual([true, true, true]);
    // THE CONTROL: the first platform twice as high and without its foothold: he stays below
    const high: Level = { ...L, solids: L.solids.filter((s) => s.tag !== SCENE_PARTS.edge.tag).map((s) => (s.tag === K.platform && s.box.max.y === tops[0] ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, tops[1], s.box.max.z) } : s)) };
    expect(climb(high, 0).up).toBe(false);
  }, TIME);

  it("the knight's leaps: a place to stand below and one above, in a chain from the ground to the top, 1.25 m in from the rim, clear of archers and footholds; his men beside him", () => {
    const heights = [F, ...tops], bad: string[] = [];
    T.leaps.forEach(({ from, to, reds }, i) => {
      if (i === 0 ? Math.abs(floorAt(from) - F) > 0.3 : !stands(from, heights[i], KNIGHT)) bad.push(`${i}: no place to leap from, floor ${f2(floorAt(from))}`);
      if (!stands(to, heights[i + 1], KNIGHT)) bad.push(`${i}: no place to land, floor ${f2(floorAt(to))}`);
      const p = T.platforms[i];
      if (p.r - apart(to, p.at) < 1.25) bad.push(`${i}: ${f2(p.r - apart(to, p.at))} m from the rim`);
      if (i < 2 && p.r - apart(T.platforms[i + 1].at, p.at) - T.platforms[i + 1].r > 0 && apart(to, T.platforms[i + 1].at) - T.platforms[i + 1].r < 1.2) bad.push(`${i}: too near the next wall`);
      for (const a of T.archers) if (a.top === p.top && apart(a.at, to) < 1) bad.push(`${i}: at an archer`);
      for (const h of T.footholds) if (Math.hypot(Math.max(h.rect.x0 - to[0], 0, to[0] - h.rect.x1), Math.max(h.rect.z0 - to[1], 0, to[1] - h.rect.z1)) < 1) bad.push(`${i}: at a foothold`);
      if (reds.length !== 2) bad.push(`${i}: ${reds.length} men`);
      for (const q of reds) if (!stands(q, heights[i + 1], PLAYER) || apart(q, to) < 1.5) bad.push(`${i}: a man at (${q.join(', ')}), ${f2(apart(q, to))} m from him, floor ${f2(floorAt(q))}`);
    });
    expect(bad).toEqual([]);
    expect(stands([T.at[0] + 8.8, T.at[1]], tops[0], KNIGHT), 'the control: at the back there is no ledge').toBe(false);
  });

  it('its archers stand on the terraces and see the seal; none has a line onto the top', () => {
    const seal: Vec3 = { x: P.seal.at[0], y: F + 1.2, z: P.seal.at[1] }, sees = (at: P2, top: number, to: Vec3) => ph.raycast({ x: at[0], y: top + 1.6, z: at[1] }, to) === null;
    expect(T.archers.map((a) => stands(a.at, a.top, PLAYER))).toEqual([true, true, true]);
    expect(T.archers.map((a) => sees(a.at, a.top, seal))).toEqual([true, true, true]);
    const mid: Vec3 = { x: T.platforms[2].at[0], y: tops[2] + 1.2, z: T.platforms[2].at[1] };
    expect(T.archers.map((a) => sees(a.at, a.top, mid)), 'onto the middle of the top').toEqual([false, false, false]);
  });
});
