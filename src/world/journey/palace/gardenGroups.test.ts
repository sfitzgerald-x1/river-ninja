// The four groups on the real level: each place is a place to stand on, each way is free, and everybody fights on his own group's ground.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Battle, Level, Solid } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { gardenProblems } from '../../../mechanics/enemies/battle';
import { battleProblems } from '../../../mechanics/shared/battle';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { COURT_GATE, COURT_POSTS } from './courtKeepers';
import { DOOR_PARTS, doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PLAN } from './gardenPlan';
import { classOfGroups, GARDEN_COMPANY as C, GARDEN_GROUP, GARDEN_GROUPS_ON, groupStage, placeGardenGroups, type GardenCome, type GardenGroups } from './gardenGroups';
import { springCrowd, type CrowdMember } from './gardenWaves';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 600_000, GROUPS = [1, 2, 3, 4] as const;
let L: Level, S: GardenGroups, B: Battle, ph: PhysicsWorld, before: number[];
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  before = L.spawns.enemies.map((e) => e.id);
  B = placeGardenGroups(L);
  S = groupStage(L)!;
  ph = new PhysicsWorld(L);
}, T);

const on = (g: readonly Box3[], p: Vec3) => g.some((q) => p.x >= q.min.x && p.x <= q.max.x && p.z >= q.min.z && p.z <= q.max.z);
const leaves = new Set([...GROUPS.map(doorTag), DOOR_PARTS.shutter]);
/** does a body's square reach into this solid from above? A round one fills only the circle in its box (the summer tower's platforms) */
const reaches = ({ shape, box: { min, max } }: Solid, p: Vec3, r: number) => {
  if (!(p.x + r > min.x && p.x - r < max.x && p.z + r > min.z && p.z - r < max.z)) return false;
  if (shape !== 'cylinder') return true;
  const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
  return Math.hypot(Math.max(0, Math.abs(p.x - x) - r), Math.max(0, Math.abs(p.z - z) - r)) < Math.min(max.x - min.x, max.z - min.z) / 2;
};
/** what a body of this half width and height would stand in, a step's height over its feet */
const inside = (p: Vec3, r: number, h: number, but: (s: Solid) => boolean = () => false) =>
  L.solids.filter((s) => !but(s) && s.box.max.y > p.y + 0.45 && s.box.min.y < p.y + h && reaches(s, p, r)).map((s) => `${s.tag} ${s.id}`);
const size = (c: GardenCome): [number, number] => (c.class === 'heavy' ? [0.5, 2.05] : c.class === 'berserker' ? [0.45, 1.9] : [0.35, 1.75]);
const name = (g: number, c: GardenCome) => `group ${g}, ${c.id} (${c.class})`;
const all = (g: 1 | 2 | 3 | 4) => [...S.entrances[g], ...S.arrivals[g]];

describe('the four groups of the garden', () => {
  it('are switched off, and only their keepers are there from the start', () => {
    expect(GARDEN_GROUPS_ON.on).toBe(false);
    const mine = L.spawns.enemies.filter((e) => e.groupId === GARDEN_GROUP);
    expect(mine.map((e) => [e.id, e.class])).toEqual([[3081, 'berserker'], [3110, 'heavy'], [3084, 'sorceress'], [3080, 'wanderer']]);
    const posted = COURT_POSTS.map((p) => p.id), others = before.filter((id) => !posted.includes(id));
    expect(L.spawns.enemies.filter((e) => e.groupId !== GARDEN_GROUP).map((e) => e.id)).toEqual(others);
    expect(L.barredGates!.find((g) => g.id === COURT_GATE.id)!.only).toEqual([3081, 3110, 3084, 3080]);
  });

  it('are the people the user named, each once', () => {
    const count = (g: 1 | 2 | 3 | 4) => {
      const a = B.acts![g - 1], ids = [...(a.keeper === undefined ? [] : [a.keeper]), ...a.company!, ...B.waves![g - 1].ids, ...(g === 1 ? a.later!.flatMap((q) => q.ids) : [])], by: Record<string, number> = {};
      for (const id of ids) by[classOfGroups(id)!] = (by[classOfGroups(id)!] ?? 0) + 1;
      return by;
    };
    // (the crowd, half bandits and half bows, the user on 24 Dec: "a ton of enemies"; and "more red ninjas should come in as reinforcements")
    expect(count(1)).toEqual({ berserker: 1, bandit: 9, lieutenant: 1, archer: 9, blade: 16 });
    expect(count(2)).toEqual({ heavy: 1, blade: 4, archer: 3, sorcerer: 1 });
    expect(count(3)).toEqual({ sorceress: 1, phantom: 2, blade: 2, archer: 4 });
    expect(count(4)).toEqual({ wanderer: 2, phantom: 4, wisp: 1 });
    const ids = B.acts!.flatMap((a, i) => [...(a.keeper === undefined ? [] : [a.keeper]), ...a.company!, ...B.waves![i].ids, ...(a.later ?? []).flatMap((q) => q.ids)]);
    expect(new Set(ids).size).toBe(ids.length);
    // whoever is in an act's company and neither casts nor rises has a way in
    for (const g of GROUPS) expect(all(g).map((c) => c.id).sort()).toEqual([...C[g].keepers, ...C[g].door, ...C[g].posted].sort());
  });

  it('stand on firm ground at both ends of their ways, in nothing, and on their own group’s ground', () => {
    const wrong: string[] = [];
    for (const g of GROUPS) for (const c of all(g)) {
      const [r, h] = size(c);
      for (const [what, p] of [['from', c.from], ['to', c.to], ...(c.by ?? []).map((q): [string, Vec3] => ['by', q])] as [string, Vec3][]) {
        const y = ph.groundHeight(p.x, p.z, p.y + 0.6).y;
        if (Math.abs(y - p.y) > 0.12 && !(c.class === 'sorceress')) wrong.push(`${name(g, c)} ${what}: his feet at ${p.y.toFixed(2)}, the ground at ${y.toFixed(2)}`);
        const hit = inside(p, r, h, (s) => leaves.has(s.tag ?? '') && what !== 'to');
        if (hit.length) wrong.push(`${name(g, c)} ${what}: in ${hit.join(', ')}`);
      }
      if (!on(S.grounds[g], c.to) && !(g === 3 && c.class === 'archer')) wrong.push(`${name(g, c)}: his place is not on his ground`);
    }
    expect(wrong).toEqual([]);
  });

  it('walk their ways without a wall in them', () => {
    const wrong: string[] = [];
    let ways = 0;
    for (const g of GROUPS) for (const c of all(g)) {
      if (c.leap || c.id === 3081 || c.id === 3084) continue; // (they leap or float)
      ways++;
      const [r, h] = size(c), pts = [c.from, ...(c.by ?? []), c.to];
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2);
        // (over a flight the straight line cuts through the treads' edges: he steps up them)
        const step = Math.abs(b.y - a.y) > 0.5 ? 0.3 : 0;
        for (let k = 0; k <= n; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n + step, z: a.z + ((b.z - a.z) * k) / n }, hit = inside(p, r - 0.05, h, (s) => leaves.has(s.tag ?? ''));
          if (hit.length) { wrong.push(`${name(g, c)} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}): ${hit.join(', ')}`); break; }
        }
      }
    }
    expect(ways).toBeGreaterThan(18);
    expect(wrong).toEqual([]);
  });

  it('spring\'s door carries the shutter of the niche: one movable piece, and the berserker stands behind it, inside its `room`', () => {
    const q = S.doors[1].shutter!, him = S.entrances[1][0].from;
    expect([q.tag, q.leaves.length]).toEqual([DOOR_PARTS.shutter, 1]);
    for (const k of ['x', 'y', 'z'] as const) { expect(him[k]).toBeGreaterThanOrEqual(q.room.min[k]); expect(him[k]).toBeLessThanOrEqual(q.room.max[k]); }
    expect(him.x - q.leaves[0].max.x, 'behind it').toBeGreaterThan(0);
    for (const g of [2, 3, 4] as const) expect(S.doors[g].shutter).toBeUndefined();
  });

  it('the doors are shut, each by two leaves or by the round stone, and the keepers stand behind them on their own ground', () => {
    for (const g of GROUPS) {
      // (winter's is one round stone, laid in courses)
      if (g === 4) expect(S.doors[g].leaves.length, 'the stone').toBeGreaterThan(8);
      else expect(S.doors[g].leaves.length, `door ${g}`).toBe(2);
      expect(on(S.grounds[g], S.doors[g].inside), `inside ${g}`).toBe(true);
    }
    for (const g of [1, 2, 4] as const) {
      const k = L.spawns.enemies.find((e) => e.id === C[g].keepers[0])!;
      expect(on(S.grounds[g], k.pos)).toBe(true);
      expect(inside(k.pos, 0.5, 2.05), `keeper ${g}`).toEqual([]);
    }
  });

  it('the sorcerer’s places, the wisps’ and the wraith’s are free, on their ground and far enough apart', () => {
    for (const p of S.warps) { expect(inside(p, 0.4, 1.9)).toEqual([]); expect(on(S.grounds[2], p)).toBe(true); expect(Math.abs(ph.groundHeight(p.x, p.z, p.y + 0.6).y - p.y)).toBeLessThan(0.12); }
    const apart = (v: readonly Vec3[]) => Math.min(...v.flatMap((a, i) => v.slice(0, i).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
    expect(apart(S.wisps)).toBeGreaterThanOrEqual(5);
    expect(apart(S.graves)).toBeGreaterThanOrEqual(8);
    for (const p of S.graves) { expect(inside(p, 0.4, 1.75), `${p.x},${p.z}`).toEqual([]); expect(on(S.grounds[4], p), `${p.x},${p.z}`).toBe(true); }
    for (const p of S.wisps) expect(inside(p, 0.4, 1.75), `${p.x},${p.z}`).toEqual([]);
  });

  it('WINTER’s STONE lies where it is drawn when the gate stands open: beside the mouth, in nothing else, and the mouth is free', () => {
    const D = S.doors[4], M = doorPlaces().find((d) => d.group === 4)!, Q = GARDEN_PLAN.doors.stone, z = (b: readonly Box3[]) => (Math.min(...b.map((q) => q.min.z)) + Math.max(...b.map((q) => q.max.z))) / 2;
    expect(D.open.length).toBe(D.leaves.length);
    expect(z(D.leaves)).toBeCloseTo(M.mid, 2);
    expect(z(D.open)).toBeCloseTo(Q.to, 2);
    const cuts = (a: Box3, b: Box3) => (['x', 'y', 'z'] as const).every((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > 0.02), others = L.solids.filter((s) => s.tag !== D.tag);
    expect(D.open.flatMap((b) => others.filter((s) => b.min.y > S.mark.min.y + 0.5 - 0.1 && cuts(b, s.box)).map((s) => s.tag))).toEqual([]);
    expect(D.open.every((b) => Math.min(Math.abs(b.min.z - M.mid), Math.abs(b.max.z - M.mid)) >= Q.mouth - 0.02), 'nothing of it before the mouth').toBe(true);
    expect([1, 2, 3].map((g) => S.doors[g as 1].open.length), 'the others go into the walls').toEqual([0, 0, 0]);
  });

  it('SOMEBODY STANDS IN SPRING’s GAP as its gate bursts: the first of every four on the middle line, and no leaf swings through anybody who waits', () => {
    const D = doorPlaces().find((d) => d.group === 1)!, half = GARDEN_PLAN.doors.half, C1 = springCrowd(L)!, r = 0.35;
    const waits = (list: readonly CrowdMember[]) => list.flatMap((m) => (m.from && Math.abs(m.from.z - D.mid) < half && m.from.x > D.face ? [{ id: m.id, u: m.from.z - D.mid, w: m.from.x - D.face }] : []));
    /** does a leaf, hinged at the side of the opening and swinging inward, touch him on its way? */
    const swept = ({ u, w }: { u: number; w: number }) => [-1, 1].some((s) => Math.hypot(u - s * half, w) - r < half && Math.abs(u) < half);
    const first = waits(C1.crowd), later = waits(C1.refill.members);
    expect(first.length).toBeGreaterThanOrEqual(4);
    expect([...first, ...later].filter(swept)).toEqual([]);
    const four = first.slice(0, 4);
    expect(four.some(({ u, w }) => Math.abs(u) < 0.1 && w < 1.6), 'one in the gap').toBe(true);
    for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) expect(Math.hypot(four[i].u - four[k].u, four[i].w - four[k].w), `${four[i].id} and ${four[k].id}`).toBeGreaterThan(1.2);
    for (let i = 0; i < 4; i++) expect(later.some(({ u, w }) => Math.abs(u - four[i].u) < 0.01 && Math.abs(w - four[i].w) < 0.01), 'the refill uses the same four places').toBe(true);
    expect(swept({ u: 1.6, w: 1.6 }), 'the control: where the first two stood before').toBe(true);
  });

  it('THE OPENING begins 3 m or more from the steps, on open ground, on his whole way to the battle’s mark, and its second shot shows him there', () => {
    const { trigger: t, shots } = GARDEN_PLAN.opening, D = GARDEN_PLAN.terrace.down, M = GARDEN_PLAN.mark, y = S.mark.min.y + 0.5, x = (t.x0 + t.x1) / 2, z = (t.z0 + t.z1) / 2;
    // (right at the foot, where it began before, the first blow threw a player who stood still onto the steps, out of the fight; the practice start is its middle)
    expect(t.z0 - D.z1).toBeGreaterThanOrEqual(3);
    expect([t.x0 <= Math.min(D.x0, M.x0), t.x1 >= Math.max(D.x1, M.x1), t.z1 >= M.z0], 'nobody comes from the steps to the mark beside it').toEqual([true, true, true]);
    expect(ph.groundHeight(x, z, y + 0.4).y).toBeCloseTo(y, 1);
    expect(ph.isFree({ min: { x: x - 1, y: y + 0.1, z: z - 1 }, max: { x: x + 1, y: y + 2, z: z + 1 } }), 'a metre of air on every side of its middle').toBe(true);
    /** degrees from the middle of the second shot to a point, seen from above */
    const { camPos: [c], lookAt: [l], fov } = shots[1], off = (px: number, pz: number) => { const d = Math.atan2(px - c[0], pz - c[2]) - Math.atan2(l[0] - c[0], l[2] - c[2]); return (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI; };
    const half = (Math.atan(Math.tan(((fov ?? 60) * Math.PI) / 360) * (16 / 9)) * 180) / Math.PI;
    for (let px = t.x0; px <= t.x1; px += 1) expect(off(px, t.z0), `he comes in at x ${px}`).toBeLessThan(half);
    expect(off(t.x0 - 8, t.z0), 'the control: 8 m farther west').toBeGreaterThan(half);
  });

  it('two ways down the walls in every season', () => {
    expect(GROUPS.map((g) => S.descents[g].length)).toEqual([2, 2, 2, 2]);
    for (const g of GROUPS) for (const d of S.descents[g]) { expect(on(S.grounds[g], d.foot), d.name).toBe(true); expect(inside(d.foot, 0.35, 1.75), d.name).toEqual([]); }
  });

  it('spring’s act, in the user’s order: the walk first, then the Butcher, then the lieutenant; red ninjas with each; never more than 16 alive, and a replacement for each of the walk who falls', () => {
    const A = B.acts![0], cls = (id: number) => S.classOf(id), called = A.later![0].when;
    expect([A.keeper, A.mains, A.maxAlive, A.swell]).toEqual([undefined, [3081, 3098], 16, undefined]);
    expect(B.standBy?.some((q) => q.id === 3081) ?? false, 'no entry of his own: the runner holds whoever is placed and not yet called').toBe(false);
    // (THE BUTCHER: twelve of the eighteen, or 40 s after the ninth bandit, or a blow at him. The first two groups of reds are due with him)
    expect(called).toEqual({ kind: 'fallenCount', ids: A.company, count: 12, orAll: { ids: A.company!.filter((id) => cls(id) === 'bandit'), afterSec: 40 }, orStruck: 3081 });
    expect(A.later!.map((q) => [q.ids.length === 1 ? q.ids[0] : q.ids.length, q.from?.[0] ?? '-', q.when.kind])).toEqual([
      [3081, '-', 'fallenCount'], [3, 'spring-door', 'fallenCount'], [3, '-', 'fallenCount'], [4, '-', 'healthAt'], [3098, '-', 'allFallen'], [3, 'spring-door', 'allFallen'], [3, 'spring-door', 'allFallen'],
    ]);
    expect(A.later!.slice(1, 3).every((q) => JSON.stringify(q.when) === JSON.stringify(called))).toBe(true);
    expect(A.later![3].when).toEqual({ kind: 'healthAt', id: 3081, fraction: 0.5 });
    for (const q of A.later!.slice(4)) expect(q.when).toEqual({ kind: 'allFallen', ids: [3081] });
    const reds = A.later!.flatMap((q) => q.ids).filter((id) => cls(id) === 'blade');
    expect([reds.length, new Set(reds).size, reds.some((id) => A.company!.includes(id) || A.refill!.ids.includes(id) || A.refill!.for!.includes(id))], 'sixteen, whom nobody replaces').toEqual([16, 16, false]);
    for (const q of A.later!) if (q.from) expect(B.hides!.find((h) => h.id === q.from![0])!.maxAtOnce, 'a whole group through one door').toBeGreaterThanOrEqual(q.ids.length);
    const R = A.refill!;
    expect(R.ids.map(cls)).toEqual(R.for!.map(cls));
    expect(R.for!.every((id) => A.company!.includes(id)) && R.ids.every((id) => !A.company!.includes(id))).toBe(true);
    expect(S.returns[1]!.map((c) => c.id)).toEqual(R.ids);
    // whoever is of the crowd says so, and no main does
    expect([...S.arrivals[1], ...S.returns[1]!].filter((c) => !c.fodder).map((c) => c.id)).toEqual([3098]);
    // (spring's small archers, and nobody else, ask for friends along the arrow's own arc: the Mechanics Lead, after six starts with it and without)
    expect([...S.arrivals[1], ...S.returns[1]!].filter((c) => !!c.tightFriendArc !== (c.class === 'archer')).map((c) => c.id)).toEqual([]);
    expect(B.hides!.map((h) => h.id)).toEqual(R.from);
  });
  it('the runner takes the battle as it stands: its own check of the level finds nothing', () => {
    expect(gardenProblems(B)).toEqual([]);
    // ACCEPTED BY NAME (the Mechanics Lead, 24 Dec): the closed ground beside the room behind spring's gate. The check measures the strip over the room's roof, 5 m up, and finds a zone that would give him back; but room and roof lie behind the garden's
    // east wall. Flown on f0384bd3 from the berserker's niche, the ledges and the trunks beside it: 0 of 6,000 over that wall alone, 0 of 5,835 beside a launched archer, none through the niche's back, his feet 7.23 m and 8.50 m under its top (98.00 with
    // the lift); with the wall 10 m lower 5 over and 42 through in 73. IF THE NICHE, THE WALL OVER THE GATE OR ANYTHING HE CAN STAND ON BESIDE THEM CHANGES, THIS FALLS, and it is flown again
    const accepted = /reaches into a zone that gives him back, at \(115\.1, 874\.5\)/, told = battleProblems(L).filter((p) => p.includes(String(GARDEN_GROUP)));
    expect(told.filter((p) => !accepted.test(p))).toEqual([]);
    expect(told.filter((p) => accepted.test(p)).length, 'the check still tells it').toBe(1);
  });
});
