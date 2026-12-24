// THE GARDEN's FOUR GATES (`gardenDoors.ts`) in the real garden, at the heights the palace is built at (`asBuilt`): shut nobody gets in, open the way is as wide as planned, and winter's
// stone rolls clear of everything and takes nobody with it. Every row has its control: the same measurement where the thing is wrong.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { doorPlaces, doorTag, stoneRolled, type DoorPlace } from './gardenDoors';
import { GARDEN_PLAN as P } from './gardenPlan';
import { SCENE_PARTS } from './gardenScenes';
import { HALL_FIRST_ON } from './hallIsFirst';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON } from './templeCourt';

const TIME = 1_800_000, F: number = P.floor, Q = P.doors.stone, E = SCENE_PARTS.edge;
const PLAYER = { r: BODY.player.radius, h: BODY.player.height };
const f2 = (v: number) => v.toFixed(2);

let L: Level, open: Level, ph: PhysicsWorld, free: PhysicsWorld, places: DoorPlace[], stone: Solid[];
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = asBuilt(() => buildJourney(1)); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  places = doorPlaces();
  const tags = new Set(places.map((d) => doorTag(d.group)));
  open = { ...L, solids: L.solids.filter((s) => !tags.has(s.tag ?? '')) };
  stone = L.solids.filter((s) => s.tag === doorTag(4));
  ph = new PhysicsWorld(L);
  free = new PhysicsWorld(open);
}, TIME);

/** a point before a gate: `u` along its face, `m` out of its shut leaves' front into the garden */
const at = (D: DoorPlace, u: number, m: number, y = F + 0.02): Vec3 => (D.into === '+z' ? { x: D.mid + u, y, z: D.leaf + m } : { x: D.into === '+x' ? D.leaf + m : D.leaf - m, y, z: D.mid + u });
/** how far before the shut leaves' front somebody stands; less than nothing: behind it */
const before = (D: DoorPlace, p: Vec3) => (D.into === '+z' ? p.z - D.leaf : D.into === '+x' ? p.x - D.leaf : D.leaf - p.x);
const inward = (D: DoorPlace) => (D.into === '+z' ? Math.PI : D.into === '+x' ? -Math.PI / 2 : Math.PI / 2);
const body = (p: Vec3, r: number, y0: number, y1: number) => box3(p.x - r, y0, p.z - r, p.x + r, y1, p.z + r);
function heading(yaw: number): InputState {
  const i = emptyInput();
  i.move = { x: 0, y: 1 };
  i.down.forward = true;
  i.cameraYaw = yaw;
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
function world(level: Level, p0: Vec3, yaw: number) {
  const sim = new Sim({ ...level, spawns: { player: p0, playerYaw: yaw, enemies: [] } }), p = createPlayer({ spawn: p0, yaw });
  sim.add(p);
  return { sim, p };
}
const rolled = (by: number): Solid[] => stone.map((s) => ({ ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z + by, s.box.max.x, s.box.max.y, s.box.max.z + by) }));

describe("the garden's four gates", () => {
  it('open, the way is free for a knight from the room behind the leaves out into the garden', () => {
    const blocked = (w: PhysicsWorld, D: DoorPlace) => {
      const deep = D.into === '+z' ? D.inside.z1 - D.inside.z0 : D.inside.x1 - D.inside.x0, out: string[] = [], wide = D.group === 4 ? 2 : P.doors.half - 0.55, thick = D.group === 4 ? Q.thick : 0.4;
      for (let m = -(deep + thick) + 0.6; m <= Math.abs(D.face - D.leaf) + 2; m += 0.25) for (let u = -wide; u <= wide + 1e-6; u += wide / 4) {
        const p = at(D, u, m);
        if (!w.isFree(body(p, 0.5, F + 0.35, F + 2.05))) out.push(`gate ${D.group}: (${f2(p.x)}, ${f2(p.z)})`);
      }
      return out;
    };
    expect(places.flatMap((D) => blocked(free, D))).toEqual([]);
    expect(places.map((D) => blocked(ph, D).length > 0), 'the control: shut').toEqual([true, true, true, true]);
  });

  it('shut, the real player gets behind none of them, running and jumping at three places of each', () => {
    const farthest = (level: Level, D: DoorPlace, u: number) => {
      const yaw = inward(D), { sim, p } = world(level, at(D, u, 5), yaw);
      let least = Infinity;
      for (let k = 0; k < 270; k++) {
        const i = heading(yaw);
        i.down.jump = k % 70 > 30;
        i.pressed.jump = k % 70 === 31;
        sim.step(i, FIXED_DT);
        least = Math.min(least, p.pos.y < F + P.doors.high ? before(D, p.pos) : Infinity);
      }
      return least;
    };
    const us = [-1.9, 0, 1.9];
    expect(places.flatMap((D) => us.map((u) => ({ gate: D.group, u, m: farthest(L, D, u) }))).filter((q) => q.m < 0)).toEqual([]);
    expect(places.map((D) => farthest(open, D, 0) < -1), 'the control: open, he runs in').toEqual([true, true, true, true]);
  }, TIME);

  it("winter's stone is felt where it is seen: no corner of its courses more than 0.2 m outside the disc, and its mouth is covered", () => {
    const y = F + Q.axle, z = places.find((d) => d.group === 4)!.mid;
    const corners = stone.flatMap(({ box: { min, max } }) => [min.z, max.z].flatMap((cz) => [Math.max(min.y, F), max.y].map((cy) => Math.hypot(cz - z, cy - y))));
    expect(stone.length).toBeGreaterThan(8);
    expect(Math.max(...corners)).toBeLessThan(Q.r + 0.2);
    expect(Math.max(...corners), 'the control: not a smaller disc').toBeGreaterThan(Q.r - 0.05);
    const covered = (r: number) => Array.from({ length: 48 }, (_, k) => (k * Math.PI) / 24).every((a) => {
      const pz = z + r * Math.sin(a), py = y + r * Math.cos(a);
      return py < F || stone.some(({ box: q }) => pz > q.min.z && pz < q.max.z && py > q.min.y && py < q.max.y);
    });
    expect(covered(Q.mouth)).toBe(true);
    expect(covered(Q.r + 0.3), 'the control').toBe(false);
  });

  it("winter's mouth is round: at 48 places on its edge there is air 0.15 m inside and stone 0.15 m outside", () => {
    const y = F + Q.axle, D = places.find((d) => d.group === 4)!, x = D.face - Q.front / 2;
    const wrong = (r: number) => Array.from({ length: 48 }, (_, k) => (k * Math.PI) / 24).filter((a) => {
      const solid = (q: number) => { const pz = D.mid + q * Math.sin(a), py = y + q * Math.cos(a); return !free.isFree(box3(x - 0.01, py - 0.005, pz - 0.005, x + 0.01, py + 0.005, pz + 0.005)); };
      return y + (r + 0.15) * Math.cos(a) > F + 0.1 && (solid(r - 0.15) || !solid(r + 0.15));
    }).length;
    expect(wrong(Q.mouth)).toBe(0);
    expect(wrong(Q.mouth + 0.5), 'the control').toBeGreaterThan(10);
  });

  it('it rolls 7 m in its time, starts and stops softly, and meets nothing on its way', () => {
    const T = P.doors.opens[4], way = Array.from({ length: 49 }, (_, k) => stoneRolled((T * k) / 48));
    expect(way[0]).toBeCloseTo(0, 6);
    expect(way[48]).toBeCloseTo(-7, 6);
    expect(way.every((v, k) => !k || v < way[k - 1])).toBe(true);
    expect(Math.abs(way[1])).toBeLessThan(0.02);
    const hits = (by: number) => rolled(by).flatMap(({ box: b }) => free.querySolids(box3(b.min.x + 0.005, Math.max(b.min.y, F + 0.05), b.min.z + 0.005, b.max.x - 0.005, b.max.y, b.max.z - 0.005)).map((s) => `${f2(by)} m: ${s.tag}`));
    expect([...new Set(way.flatMap(hits))]).toEqual([]);
    expect(hits(-8).length, 'the control: a metre farther it runs into the ledge').toBeGreaterThan(0);
    // rolled aside, nothing of it stands before the mouth
    const z = places.find((d) => d.group === 4)!.mid;
    expect(Math.max(...rolled(way[48]).map((s) => s.box.max.z))).toBeLessThan(z - Q.mouth);
  });

  it('whoever stands in its way is pushed aside and never ends up in it', () => {
    const run = (from: Vec3, moving: boolean) => {
      const { sim, p } = world(open, from, 0);
      let deepest = 0;
      for (let k = 0; k < 200; k++) {
        const now = rolled(stoneRolled((k - 20) * FIXED_DT));
        if (moving) sim.physics.setDynamicSolids(now);
        sim.step(emptyInput(), FIXED_DT);
        for (const { box: b } of now) {
          if (b.max.y < p.pos.y + 0.1 || b.min.y > p.pos.y + PLAYER.h) continue;
          deepest = Math.max(deepest, Math.min(b.max.x - (p.pos.x - PLAYER.r), p.pos.x + PLAYER.r - b.min.x, b.max.z - (p.pos.z - PLAYER.r), p.pos.z + PLAYER.r - b.min.z));
        }
      }
      return { deepest, x: p.pos.x, y: p.pos.y, z: p.pos.z };
    };
    const D = places.find((d) => d.group === 4)!, x = D.face + Q.gap + Q.thick / 2, zs = [862.2, 863.5, 865, 866.5, 868, 869.1];
    const ends = zs.map((z) => run({ x, y: F + 0.02, z }, true));
    console.log('STONE pushes him', JSON.stringify(ends.map((q, i) => ({ from: zs[i], in: +f2(q.deepest), to: [+f2(q.x), +f2(q.y), +f2(q.z)] }))));
    expect(ends.filter((q) => q.deepest > 0.15)).toEqual([]);
    expect(ends.filter((q) => Math.abs(q.y - F) > 0.6), 'he stays on the ground').toEqual([]);
    expect(run({ x, y: F + 0.02, z: 866 }, false).deepest, 'the control: a stone that is only drawn rolls through him').toBeGreaterThan(0.3);
  }, TIME);

  it('two edges at each lead up onto it: room to stand on them, and nowhere more than a jump and a catch', () => {
    const edges = places.map((D) => {
      const H = D.house, m = D.group === 2 ? P.doors.guardian.shoulder.wide + 0.5 : D.group === 4 ? H.z0 - Q.wing + 0.5 : 0.5;
      return L.solids.filter(({ tag, box: { min, max } }) => tag === E.tag && min.x > H.x0 - (D.into === '+z' ? m : 1.5) && max.x < H.x1 + (D.into === '+z' ? m : 1.5) && min.z > H.z0 - (D.into === '+z' ? 1.5 : m) && max.z < H.z1 + (D.into === '+z' ? 1.5 : m));
    });
    expect(edges.map((q) => q.length)).toEqual([2, 2, 2, 2]);
    const bad = places.flatMap((D, i) => edges[i].flatMap(({ box: { min, max } }) => {
      const c = { x: (min.x + max.x) / 2, y: max.y, z: (min.z + max.z) / 2 }, back = D.into === '+z' ? { x: c.x, z: min.z - 0.4 } : { x: D.into === '+x' ? min.x - 0.4 : max.x + 0.4, z: c.z };
      const up = max.y - ph.groundHeight(c.x, c.z, max.y - 0.35).y, on = ph.groundHeight(back.x, back.z, F + 9).y - max.y;
      return up <= E.up + 0.3 && on > 0.5 && on <= E.most && ph.isFree(body(c, PLAYER.r, max.y + 0.02, max.y + PLAYER.h)) ? [] : [`gate ${D.group} at (${f2(c.x)}, ${f2(c.z)}): up ${f2(up)}, on ${f2(on)}`];
    }));
    expect(bad).toEqual([]);
  });
});
