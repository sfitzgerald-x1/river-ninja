// SUMMER's CROWD on the finished level (seed 1): the siege's people, its hiding places round the tower, the knight's two guards, and the box that sets it off.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { buildJourney } from '../../ascent/journey';
import { groupStage, type GardenGroups } from './gardenGroups';
import { GARDEN_PLAN as P } from './gardenPlan';
import { springCrowd, summerCrowd, tideForm, type SiegeCrowd } from './gardenWaves';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 600000;
let L: Level, S: GardenGroups, C: SiegeCrowd, ph: PhysicsWorld, up: number;
beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
  S = groupStage(L)!; C = summerCrowd(L)!; ph = new PhysicsWorld(L); up = palaceLift(L);
}, T);
const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${(p.y - up).toFixed(1)}, ${p.z.toFixed(1)})`;
const room = (p: Vec3) => ph.isFree(box3(p.x - 0.35, p.y + 0.45, p.z - 0.35, p.x + 0.35, p.y + 1.75, p.z + 0.35));
const firm = (p: Vec3) => Math.abs(ph.groundHeight(p.x, p.z, p.y + 0.6).y - p.y) < 0.15 && !ph.waterAt(p.x, p.z);
const ours = (p: Vec3) => S.grounds[2].some((g) => p.x >= g.min.x && p.x <= g.max.x && p.z >= g.min.z && p.z <= g.max.z);

describe("summer's siege", () => {
  it('twenty-four reds, four whites and four archers in eight tides; and nobody has an id of theirs', () => {
    const tides = C.tides.of.flat(), of = (c: string) => tides.filter((id) => S.classOf(id) === c), all = [...C.mains, ...C.guards.map((g) => g.id), ...tides];
    expect([of('blade').length, of('phantom').length, of('archer').length, C.guards.length, new Set(all).size]).toEqual([24, 4, 4, 2, all.length]);
    expect([...C.bows].sort()).toEqual(of('archer').sort());
    const spring = springCrowd(L)!, taken = new Set([...spring.crowd, ...spring.refill.members].map((m) => m.id));
    expect(all.filter((id) => taken.has(id) || (id !== 3110 && id !== 3105 && L.spawns.enemies.some((e) => e.id === id)))).toEqual([]);
    // (there as it opens: the knight, his guards, four reds and the tower's three archers)
    expect(1 + 2 + 4 + 3).toBeLessThanOrEqual(C.maxAlive);
  });
  it('the hiding places: on summer’s ground, level and dry, room for the four of a tide as they stand there, the way out toward the tower free, trees or bamboo round each, and on every side of the tower but the south', () => {
    const bad: string[] = [], [tx, tz] = P.tower.at;
    for (const h of C.hides) {
      const dx = h.exit.x - h.at.x, dz = h.exit.z - h.at.z, d = Math.hypot(dx, dz), side = { x: dz / d, z: -dx / d };
      for (const [u, back] of tideForm(h)) for (let k = -back; k <= d + 1; k += 0.25) {
        const p = { x: h.at.x + (dx / d) * k + side.x * u, y: h.at.y, z: h.at.z + (dz / d) * k + side.z * u };
        if (!ours(p) || !firm(p) || !room(p)) bad.push(`${h.id} at ${show(p)}`);
      }
      const near = [...P.trees.summer.filter(([x, z]) => Math.hypot(x - h.at.x, z - h.at.z) < 4), ...P.thinBamboo.filter(([x, z]) => Math.hypot(x - h.at.x, z - h.at.z) < 4)].length;
      if (near < 3) bad.push(`${h.id}: only ${near} trees and canes`);
      if (Math.hypot(h.exit.x - tx, h.exit.z - tz) < P.tower.ring + 0.5) bad.push(`${h.id} comes out in the tower`);
    }
    expect(bad).toEqual([]);
    const side = C.hides.map((h) => Math.floor((((Math.atan2(h.at.z - tz, h.at.x - tx) * 180) / Math.PI + 405) % 360) / 90)); // 0 east, 1 north, 2 west, 3 south
    expect([0, 1, 2].map((q) => side.includes(q))).toEqual([true, true, true]);
    C.hides.forEach((a, i) => C.hides.slice(i + 1).forEach((b) => expect(Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z), `${a.id}, ${b.id}`).toBeGreaterThan(7)));
  });
  it('the guards stand on the tower’s top, inside its clear circle, with room; and the siege’s box takes the whole top and nothing of the terrace under it', () => {
    const { at: [cx, cz], r, top } = P.tower.platforms[2], y = top + up;
    for (const g of C.guards) for (const p of [g.from, g.post]) {
      expect(p.y).toBeCloseTo(y, 3);
      expect([firm(p), room(p), Math.hypot(p.x - cx, p.z - cz) < r - 0.4], `${g.id} at ${show(p)}`).toEqual([true, true, true]);
    }
    const B = C.top, holds = (x: number, h: number, z: number) => x >= B.min.x && x <= B.max.x && z >= B.min.z && z <= B.max.z && h >= B.min.y - 0.3 && h <= B.max.y;
    for (let a = 0; a < 360; a += 15) expect(holds(cx + (r - 0.3) * Math.cos((a * Math.PI) / 180), y, cz + (r - 0.3) * Math.sin((a * Math.PI) / 180)), `${a}`).toBe(true);
    expect(holds(cx, P.tower.platforms[1].top + up, cz)).toBe(false);
  });
  it('the knight’s three leaps: each from firm ground at the foot of a step to firm ground on its top, 3.5 m higher, with room for him at both ends; and he stands on the top, clear of his guards', () => {
    const body = (p: Vec3) => ph.isFree(box3(p.x - 0.6, p.y + 0.45, p.z - 0.6, p.x + 0.6, p.y + 2.3, p.z + 0.6));
    expect(C.leaps.length).toBe(3);
    C.leaps.forEach((l, i) => {
      for (const [w, p] of [['low', l.low], ['high', l.high]] as const) expect([firm(p), body(p), ours(p)], `${w} of leap ${i + 1} at ${show(p)}`).toEqual([true, true, true]);
      expect(l.high.y - l.low.y).toBeCloseTo(3.5, 1);
    });
    expect([firm(C.stand), body(C.stand), S.entrances[2][0].to]).toEqual([true, true, C.stand]);
    for (const g of C.guards) expect(Math.hypot(g.post.x - C.stand.x, g.post.z - C.stand.z), `${g.id}`).toBeGreaterThan(1.4);
  });
  it('each foothold lies within the knight’s blow: its top no more than 1.3 m over the floor below it, 1.2 m deep, and the rim over it no more than 2.2 m away', () => {
    P.tower.footholds.forEach(({ rect: r, top }, i) => {
      const x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2, below = i ? P.tower.platforms[i - 1].top : P.floor, on = ph.groundHeight(x, z, top + up + 0.3).y - up;
      expect(on, `foothold ${i + 1}`).toBeCloseTo(top, 3);
      expect(top - below).toBeLessThanOrEqual(1.3 + 1e-6);
      expect(P.tower.platforms[i].top - top).toBeLessThanOrEqual(2.2 + 1e-6);
      expect(Math.max(r.x1 - r.x0, r.z1 - r.z0), 'wide along the rim').toBeGreaterThanOrEqual(2.5 - 1e-6);
      // (deep before the drum's face, wherever along it he comes on: the drum is round, the stone is not)
      const { at: [cx, cz], r: R } = P.tower.platforms[i], alongZ = r.z1 - r.z0 > r.x1 - r.x0;
      for (let k = 0; k <= 1; k += 0.25) { const face = alongZ ? cx - Math.sqrt(R * R - (r.z0 + (r.z1 - r.z0) * k - cz) ** 2) - r.x0 : r.z1 - (cz + Math.sqrt(R * R - (r.x0 + (r.x1 - r.x0) * k - cx) ** 2)); expect(face, `foothold ${i + 1}, at ${k} of its width`).toBeGreaterThanOrEqual(0.9); }
      const near = (p: Vec3) => Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1));
      for (const a of S.arrivals[2].filter((q) => q.class === 'archer')) if (Math.abs(a.to.y - up - below) < 0.3) expect(near(a.to), `archer ${a.id}`).toBeGreaterThan(0.5);
      for (const l of C.leaps) for (const p of [l.low, l.high]) if (Math.abs(p.y - up - below) < 0.3) expect(near(p), 'the knight’s marks').toBeGreaterThan(1.2);
    });
  });
  it('the two shots of the entrance: nothing stands between the camera and what it looks at, nor right before the lens; the first sees the door, the second the knight at both ends of his climb', () => {
    const sees = (shots: readonly { camPos: readonly (readonly number[])[]; lookAt: readonly (readonly number[])[] }[]) => {
      const bad: string[] = [], leaf = S.doors[2].tag, open = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s.tag !== leaf) });
      const along = (P3: readonly (readonly number[])[], t: number): Vec3 => { const k = t * (P3.length - 1), i = Math.min(P3.length - 2, Math.floor(k)), f = k - i, q = (n: number) => P3[i][n] + (P3[i + 1][n] - P3[i][n]) * f; return { x: q(0), y: q(1) + up, z: q(2) }; };
      shots.forEach((s, i) => { for (let t = 0; t <= 1.0001; t += 0.05) {
        const cam = along(s.camPos, Math.min(1, t)), at = along(s.lookAt, Math.min(1, t)), what = `shot ${i + 1} at ${t.toFixed(2)}, ${show(cam)}`;
        if (!open.lineOfSight(at, cam)) bad.push(`${what}: something between it and ${show(at)}`);
        if (!open.isFree(box3(cam.x - 0.3, cam.y - 0.3, cam.z - 0.3, cam.x + 0.3, cam.y + 0.3, cam.z + 0.3))) bad.push(`${what}: in a solid`);
        const near = [...P.trees.summer, ...P.thinBamboo].filter(([x, z]) => Math.hypot(x - cam.x, z - cam.z) < 1.8 && (x - cam.x) * (at.x - cam.x) + (z - cam.z) * (at.z - cam.z) > 0.6 * Math.hypot(x - cam.x, z - cam.z) * Math.hypot(at.x - cam.x, at.z - cam.z)); // (inside 53 degrees of its axis: what lies farther to the side or behind it is not in the picture)
        if (near.length) bad.push(`${what}: ${near.map(([x, z]) => `(${x}, ${z})`).join(' ')} right before the lens`);
      } });
      return bad;
    };
    const shots = P.tower.climb.shots, [door, climb] = shots, eye = (p: readonly number[]): Vec3 => ({ x: p[0], y: p[1] + up, z: p[2] });
    expect(sees(shots)).toEqual([]);
    expect(ph.lineOfSight(eye(climb.camPos[0]), { ...C.leaps[0].low, y: C.leaps[0].low.y + 1.2 }), 'him at the foot').toBe(true);
    expect(ph.lineOfSight(eye(climb.camPos[2]), { ...C.stand, y: C.stand.y + 1.6 }), 'him on the top').toBe(true);
    expect(sees([door, { ...climb, lookAt: [[82.5, 70.5, 848.9], [85.5, 74, 850.4], [89.5, 79.5, 849.2]] }]).length, 'the control: points in the stone, as they were').toBeGreaterThan(5);
  });
  it('the tides’ archers come from the sides with a line to the tower’s top, the whites from the others; one after the other never from the same side', () => {
    const { at: [cx, cz], r, top } = P.tower.platforms[2], spots: Vec3[] = [];
    for (let x = cx - r + 0.6; x < cx + r; x += 1.2) for (let z = cz - r + 0.6; z < cz + r; z += 1.2) if (Math.hypot(x - cx, z - cz) < r - 0.5) spots.push({ x, y: top + up + 1.2, z });
    // (what the best of the places within 12 m of a hiding place sees of it, 12 m and more from its middle: there her bow may stand)
    const best = (h: { at: Vec3 }): number => { let m = 0; for (let x = h.at.x - 12; x <= h.at.x + 12; x += 1.5) for (let z = h.at.z - 12; z <= h.at.z + 12; z += 1.5) { const q = { x, y: h.at.y, z }; if (Math.hypot(x - cx, z - cz) >= 12 && ours(q) && firm(q) && room(q)) m = Math.max(m, spots.filter((p) => ph.lineOfSight({ ...q, y: q.y + 1.45 }, p)).length / spots.length); } return m; };
    const seen = new Map(C.hides.map((h) => [h.id, best(h)])), sides = (c: string) => C.tides.from.filter((_, k) => S.classOf(C.tides.of[k][3]) === c);
    console.log(`TOP ${spots.length} places; at best seen from ${[...seen].map(([id, q]) => `${id} ${(100 * q).toFixed(0)} %`).join(', ')}`);
    expect(Math.min(...sides('archer').map((id) => seen.get(id)!))).toBeGreaterThan(0.08);
    expect(Math.min(...sides('archer').map((id) => seen.get(id)!))).toBeGreaterThanOrEqual(Math.max(...sides('phantom').map((id) => seen.get(id)!)));
    C.tides.from.slice(1).forEach((id, k) => expect(id).not.toBe(C.tides.from[k]));
  });
  it('the hold’s box: the whole tower lies in it, the ground before summer’s door and the garden’s middle do not', () => {
    const { min, max } = C.hold, inside = (x: number, z: number) => x >= min.x && x <= max.x && z >= min.z && z <= max.z, [tx, tz] = P.tower.at, D = S.doors[2];
    for (let a = 0; a < 360; a += 30) expect(inside(tx + (P.tower.ring + 3) * Math.cos(a), tz + (P.tower.ring + 3) * Math.sin(a))).toBe(true);
    expect([inside(D.out.x, D.out.z), inside(D.out.x + 5, D.out.z), inside((P.mark.x0 + P.mark.x1) / 2, (P.mark.z0 + P.mark.z1) / 2)]).toEqual([false, false, false]);
    expect(inside(61, 845)).toBe(true);
  });
});
