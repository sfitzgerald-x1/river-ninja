// The four groups on the real level: each place is a place to stand on, each way is free, and everybody fights on his own group's ground.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Battle, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { BERSERKER } from '../../../mechanics/berserker';
import { SORCERER } from '../../../mechanics/sorcerer/spells';
import { inShrineQuiet } from '../../../mechanics/shared/shrineQuiet';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { barredGateProblems } from '../../../core/barredGates';
import { isOpenRail, PhysicsWorld } from '../../../core/physics';
import { gardenProblems, type GardenAct, type Member } from '../../../mechanics/enemies/battle';
import { battleProblems, onGround } from '../../../mechanics/shared/battle';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { COURT_GATE, COURT_POSTS } from './courtKeepers';
import { PAGODA } from './courtPagoda';
import { DOOR_PARTS, doorPlaces, doorTag } from './gardenDoors';
import { GARDEN_PLAN } from './gardenPlan';
import { classOfGroups, GARDEN_COMPANY as C, GARDEN_GROUP, GARDEN_GROUPS_ON, GARDEN_IDS, groupStage, placeGardenGroups, seasonOfGroups, type GardenCome, type GardenGroups } from './gardenGroups';
import { AUTUMN_GHOST_AREAS, AUTUMN_IDS, SIEGE_IDS, SPRING_IDS, springCrowd, tideForm, type CrowdMember } from './gardenWaves';
import { HALL_FIRST_ON } from './hallIsFirst';
import { palaceLift } from './courtData';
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
const leaves = new Set([...GROUPS.map(doorTag), DOOR_PARTS.shutter, PAGODA.door.tag, PAGODA.shutter.tag]);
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
  it('are switched on, every season has its people, and only their keepers are there from the start', () => {
    // (the game brings the groups in on the finished level when this is on, as `beforeAll` does here)
    expect(GARDEN_GROUPS_ON.on).toBe(true);
    expect(GROUPS.filter((g) => !all(g).length), 'a season without anybody').toEqual([]);
    const mine = L.spawns.enemies.filter((e) => e.groupId === GARDEN_GROUP);
    expect(mine.map((e) => [e.id, e.class])).toEqual([[3081, 'berserker'], [3110, 'heavy'], [3084, 'sorceress'], [3080, 'wanderer']]);
    const posted = COURT_POSTS.map((p) => p.id), others = before.filter((id) => !posted.includes(id));
    expect(L.spawns.enemies.filter((e) => e.groupId !== GARDEN_GROUP).map((e) => e.id)).toEqual(others);
    expect(L.barredGates!.find((g) => g.id === COURT_GATE.id)!.only).toEqual([3081, 3110, 3084, 3080]);
  });

  it('the temple\u2019s gate: its line stands on every season\u2019s ground, its keepers are all within it, and whoever fights by its court finds the old one', () => {
    const g = L.barredGates!.find((q) => q.id === COURT_GATE.id)!, on = (x: number, z: number) => [g.court, ...g.ground!].some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
    expect(barredGateProblems(L).filter((m) => m.includes(`gate ${COURT_GATE.id}]`))).toEqual([]);
    for (const e of L.spawns.enemies) if (g.only!.includes(e.id)) expect(on(e.pos.x, e.pos.z), `leader ${e.id}`).toBe(true);
    for (const [i, a] of B.acts!.entries()) for (const b of a.ground!) {
      const z1 = Math.min(b.max.z, g.court.max.z);
      if (b.min.z < z1) expect(on((b.min.x + b.max.x) / 2, (b.min.z + z1) / 2), `season ${i + 1} at ${((b.min.x + b.max.x) / 2).toFixed(1)}, ${((b.min.z + z1) / 2).toFixed(1)}`).toBe(true);
    }
    expect(on(0, g.bar[0].max.z + 1), 'behind the shut bar he is not in the garden').toBe(false);
    expect([g.court.min.x, g.court.max.x], 'the court itself is the old one').toEqual([COURT_GATE.court.min.x, COURT_GATE.court.max.x]);
  });

  it('are the people the user named, each once', () => {
    const count = (g: 1 | 2 | 3 | 4) => {
      const a = B.acts![g - 1], ids = [...(a.keeper === undefined ? [] : [a.keeper]), ...a.company!, ...B.waves![g - 1].ids, ...(g === 1 ? [...a.later!.flatMap((q) => q.ids), ...a.tides!.of.flat()] : [])], by: Record<string, number> = {};
      for (const id of ids) by[classOfGroups(id)!] = (by[classOfGroups(id)!] ?? 0) + 1;
      return by;
    };
    // (the crowd: nine bandits and, since the captain left out every second one on 26 Dec, five bows; the user on 24 Dec: "a ton of enemies"; and "more red ninjas should come in as reinforcements")
    // (and "include 3 ninjas with the 3 bandits", the user on 25 Dec; and seven tides of four, each with "a white ninja or an archer": of the 28 reds there were, four are whites now and three archers)
    expect(count(1)).toEqual({ berserker: 1, bandit: 9, lieutenant: 1, archer: 5 + 3, blade: 21, phantom: 4 });
    // (two of the ten reds stand guard on the tower's top, EIGHT run out of the gate: "Even more of them", "have it be 8 ninjas out the gate", the user, 25 Dec; the sorcerer comes with the siege)
    expect(count(2)).toEqual({ heavy: 1, blade: 10, archer: 3 });
    const eight = S.arrivals[2].filter((c) => c.class === 'blade' && c.id !== 3222 && c.id !== 3223), after = eight.map((c) => c.after).sort((a, b) => a - b);
    expect([eight.length, after.every((t, i) => !i || t - after[i - 1] >= 0.09), after[7] - after[0] <= 1.01], 'in a stream, not in a clump').toEqual([8, true, true]);
    const siege: Record<string, number> = {};
    for (const id of [...B.acts![1].tides!.of.flat(), ...B.acts![1].later!.flatMap((l) => l.ids)]) siege[classOfGroups(id)!] = (siege[classOfGroups(id)!] ?? 0) + 1;
    // (the user, 25 Dec: "recurring tides of ninja enemies", each three with "a fourth member that is either a white ninja or an archer": the same people who came in the wood's threes and in their return)
    expect(siege, 'eight tides of four, and the sorcerer').toEqual({ blade: 24, archer: 4, phantom: 4, sorcerer: 1 });
    expect(B.acts![1].later!.every((l) => l.when.kind === 'engagedOn' && l.when.id === 3110), 'he comes as the knight is engaged').toBe(true);
    // (she and the pagoda's four; everybody else comes in tides, the first two with the entrance: the user, 25 Dec)
    expect(count(3)).toEqual({ sorceress: 1, archer: 4 });
    const tides: Record<string, number> = {};
    for (const id of B.acts![2].tides!.of.flat()) tides[classOfGroups(id)!] = (tides[classOfGroups(id)!] ?? 0) + 1;
    expect(tides, 'seven tides of four').toEqual({ blade: 21, phantom: 4, archer: 3 });
    expect(count(4), 'the two blades alone; the wraith and all the others come later (winterWaves.test.ts)').toEqual({ wanderer: 2 });
    const ids = B.acts!.flatMap((a, i) => [...(a.keeper === undefined ? [] : [a.keeper]), ...a.company!, ...B.waves![i].ids, ...(a.tides?.of ?? []).flat(), ...(a.later ?? []).flatMap((q) => q.ids)]);
    expect(new Set(ids).size).toBe(ids.length);
    // whoever is in an act's company and neither casts nor rises has a way in
    for (const g of GROUPS) expect(all(g).map((c) => c.id).sort()).toEqual([...C[g].keepers, ...C[g].door, ...C[g].posted].sort());
  });

  it('wear each the colours of one season, their own, and nobody else wears any', () => {
    expect(GARDEN_IDS.filter((id) => !seasonOfGroups(id)), 'without a season').toEqual([]);
    const of = (list: readonly number[]): (string | undefined)[] => [...new Set(list.map(seasonOfGroups))];
    for (const [g, season] of [[1, 'spring'], [2, 'summer'], [3, 'autumn'], [4, 'winter']] as const) {
      const c = C[g];
      expect(of([...c.keepers, ...c.door, ...c.wall, ...c.posted]), season).toEqual([season]);
    }
    expect(of([...SPRING_IDS.reds, ...SPRING_IDS.whites, ...SPRING_IDS.bows, 3132, 3149])).toEqual(['spring']);
    expect(of([...SIEGE_IDS.back.reds, ...SIEGE_IDS.back.whites, ...SIEGE_IDS.back.bows, 3105])).toEqual(['summer']);
    expect(of([...AUTUMN_IDS.reds, ...AUTUMN_IDS.whites, ...AUTUMN_IDS.bows])).toEqual(['autumn']);
    expect([1, 60, 3020, 3044].map(seasonOfGroups)).toEqual([undefined, undefined, undefined, undefined]);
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
      if (c.leap || c.id === 3081 || c.id === 3084 || c.id === 3110) continue; // (they leap or float; the knight goes up his tower over its leaps: gardenSiege.test.ts)
      if (c.by?.length && c.from.y - c.by[0].y > 3) { expect(c.class, 'only bows drop from the north wall').toBe('archer'); continue; } // (and leap up onto the walk, as the ones who return do)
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

  it('the pagoda is shut before autumn, and THE SORCERESS waits on her balcony behind its shutters, where nobody sees her: not from the ground, the walk or the tower’s top', () => {
    const P = GARDEN_PLAN, q = S.pagoda, her = L.spawns.enemies.find((e) => e.id === 3084)!, up = S.mark.min.y + 0.5 - P.floor;
    expect([q.tag, q.leaves.length, q.shutters.tag, q.shutters.boxes.length]).toEqual([PAGODA.door.tag, 2, PAGODA.shutter.tag, 8]);
    expect(her.pos, 'where her entrance begins').toEqual(S.entrances[3][0].from);
    for (const p of [her.pos, q.inside]) expect(q.places.some((b) => p.x > b.min.x && p.x < b.max.x && p.y >= b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z), 'in one of its places').toBe(true);
    expect(q.places.some((b) => q.out.x > b.min.x && q.out.x < b.max.x && q.out.y >= b.min.y && q.out.y < b.max.y && q.out.z > b.min.z && q.out.z < b.max.z), 'before the door: outside').toBe(false);
    // (his eye and the lens behind him, everywhere he can stand while the pagoda is shut; and her whole height, for she hangs in the air)
    const shutIn = (e: Vec3) => q.places.some((b) => e.x > b.min.x && e.x < b.max.x && e.y > b.min.y && e.y < b.max.y && e.z > b.min.z && e.z < b.max.z);
    const eyes: Vec3[] = [], top = P.tower.platforms[2];
    for (let x = P.bounds.x0 + 1; x < P.bounds.x1; x += 3) for (let z = P.bounds.z0 + 1; z < P.bounds.z1; z += 3) for (const h of [1.6, 3.2]) eyes.push({ x, y: P.floor + up + h, z });
    for (let a = 0; a < 24; a++) for (const h of [1.6, 3.5]) eyes.push({ x: top.at[0] + 5.5 * Math.cos(a * Math.PI / 12), y: top.top + up + h, z: top.at[1] + 5.5 * Math.sin(a * Math.PI / 12) });
    for (const { rect: r, on: deck } of P.tiers.decks) for (const x of [r.x0 + 0.5, (r.x0 + r.x1) / 2, r.x1 - 0.5]) for (const z of [r.z0 + 0.5, (r.z0 + r.z1) / 2, r.z1 - 0.5]) for (const h of [1.6, 3.5]) eyes.push({ x, y: P.tiers[deck] + up + h, z });
    const free = eyes.filter((e) => !shutIn(e) && ph.isFree(box3(e.x - 0.05, e.y - 0.05, e.z - 0.05, e.x + 0.05, e.y + 0.05, e.z + 0.05)));
    const seen = (world: PhysicsWorld, at: Vec3) => free.filter((e) => [-0.4, 0, 0.4].some((d) => [0.2, 1, 1.9, 3, 4].some((h) => world.lineOfSight(e, { x: at.x + d, y: at.y + h, z: at.z + d })))).length;
    expect(free.length).toBeGreaterThan(1000);
    expect(seen(ph, her.pos)).toBe(0);
    const open = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s.tag !== PAGODA.shutter.tag) });
    expect(seen(open, her.pos), 'THE CONTROL: with the shutters open she is seen').toBeGreaterThan(20);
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

  it('two ways down the walls in every season, in winter three', () => {
    expect(GROUPS.map((g) => S.descents[g].length)).toEqual([2, 2, 2, 3]);
    for (const g of GROUPS) for (const d of S.descents[g]) { expect(on(S.grounds[g], d.foot), d.name).toBe(true); expect(inside(d.foot, 0.35, 1.75), d.name).toEqual([]); }
  });

  it('every leader carries his colour and his health, the second ronin too, who is only brought in', () => {
    const e = (id: number) => L.spawns.enemies.find((q) => q.id === id), ash = S.entrances[4].find((c) => c.id === 3115)!;
    expect([3081, 3110, 3080].map((id) => [e(id)?.gardenLeader, e(id)?.hpMul])).toEqual([['spring', 2], ['summer', 1.5], ['winter', 1.5]]);
    expect(e(3084)?.hpMul).toBe(1.5);
    expect([ash.gardenLeader, ash.hpMul]).toEqual(['winterAsh', 1.5]);
    // (and nobody else)
    expect(L.spawns.enemies.filter((q) => q.gardenLeader).map((q) => q.id).sort()).toEqual([3080, 3081, 3110]);
  });

  it('spring’s act: the Butcher from the first second, for the opening ends with his leap (the user), then the lieutenant; seven tides of four; never more than 16 alive, and a replacement for each of the walk who falls', () => {
    const A = B.acts![0], cls = (id: number) => S.classOf(id);
    expect([A.keeper, A.mains, A.maxAlive, A.swell]).toEqual([3081, [3081, 3098], 16, undefined]);
    // FOURTEEN ARE UP AT ONCE: he, four bows, the walk's three bandits, and SIX OUT OF THE GATE, three bandits and three reds ("but include 3 ninjas with the 3 bandits", the user, 25 Dec). As there is room: three bandits, then the last bow
    const tally = (ids: readonly number[]) => ids.reduce<Record<string, number>>((n, id) => ({ ...n, [cls(id)!]: (n[cls(id)!] ?? 0) + 1 }), {});
    const D = A.tides!, storm = D.of[0].slice(0, 3);
    expect([tally(A.company!.slice(0, 10)), tally(storm), tally(A.company!.slice(10, 13)), tally(A.company!.slice(13))]).toEqual([{ archer: 4, bandit: 6 }, { blade: 3 }, { bandit: 3 }, { archer: 1 }]);
    const inTheRoom = [...A.company!.slice(0, 10), ...storm].map((id) => S.arrivals[1].find((c) => c.id === id)!).filter((c) => c.from.x > S.doors[1].leaves[0].max.x);
    expect([inTheRoom.map((c) => c.class).sort(), inTheRoom.every((c) => c.after === 0)], 'all six set out as it bursts').toEqual([['bandit', 'bandit', 'bandit', 'blade', 'blade', 'blade'], true]);
    // THE LIEUTENANT comes for himself as the Butcher falls, by the gate's own sign; without `after`, or the walk's fourteen would not come back
    expect([A.ends, A.later], 'nobody else comes by a wave of his own').toEqual(['all', [{ ids: [3098], from: ['spring-door'], when: { kind: 'allFallen', ids: [3081] } }]]);
    // THE TIDES (the user, 25 Dec, "recurring tides of ninja enemies"): three reds and a fourth, a white and an archer in turn; the first is the gate's storm of the entrance, the last three once the Butcher has fallen
    expect(D.of.map((t) => t.map(cls))).toEqual(Array.from({ length: 7 }, (_, i) => ['blade', 'blade', 'blade', i % 2 ? 'archer' : 'phantom']));
    expect([D.opening, D.entrance, D.lastManSec, D.half]).toEqual([1, true, 3, { from: 4, allFallen: [3081] }]);
    const all = D.of.flat(), others = [...A.company!, ...A.mains!, ...A.refill!.ids];
    expect([new Set(all).size, all.filter((id) => others.includes(id))], 'twenty-eight, each once, and in no other list').toEqual([28, []]);
    expect(L.spawns.enemies.filter((q) => all.includes(q.id)).map((q) => q.id), 'nobody else has one of these').toEqual([]);
    // out of the gate and over the north wall in turn, each out of another place than the one before; for the wall's tides the other place on it, for the gate's none
    const at = (id: string) => B.hides!.find((h) => h.id === id)!;
    expect([D.from, D.or]).toEqual([['spring-door', 'spring-wall-2', 'spring-door', 'spring-wall-1', 'spring-door', 'spring-wall-2', 'spring-door'], [null, 'spring-wall-1', null, 'spring-wall-2', null, 'spring-wall-1', null]]);
    for (const id of ['spring-door', 'spring-wall-1', 'spring-wall-2']) expect(at(id).maxAtOnce, id).toBeGreaterThanOrEqual(4);
    const R = A.refill!;
    expect(R.ids.map(cls)).toEqual(R.for!.map(cls));
    expect(R.for!.every((id) => A.company!.includes(id)) && R.ids.every((id) => !A.company!.includes(id))).toBe(true);
    expect(S.returns[1]!.map((c) => c.id)).toEqual(R.ids);
    // whoever is of the crowd says so, and no main does
    expect([...S.arrivals[1], ...S.returns[1]!].filter((c) => !c.fodder).map((c) => c.id)).toEqual([3098]);
    // (spring's small archers, and nobody else, ask for friends along the arrow's own arc: the Mechanics Lead, after six starts with it and without)
    expect([...S.arrivals[1], ...S.returns[1]!].filter((c) => !!c.tightFriendArc !== (c.class === 'archer')).map((c) => c.id)).toEqual([]);
    expect([R.from, B.hides!.map((h) => h.id).filter((id) => id.startsWith('spring'))]).toEqual([['spring-door'], ['spring-door', 'spring-wall-1', 'spring-wall-2']]);
    expect(B.hides!.map((h) => h.id).filter((id) => id.startsWith('summer')).sort(), 'summer’s are its tides’').toEqual([...new Set(B.acts![1].tides!.from)].sort());
  });

  it('spring’s two ways over the north wall: four crouch on the coping, drop beside each other onto spring’s own lawn, and have a clear run before them', () => {
    const ph = new PhysicsWorld(L), r = 0.4, bad: string[] = [];
    for (const h of B.hides!.filter((q) => q.sign === 'wall' && q.id.startsWith('spring-'))) {
      const foot = h.by![0], out = { x: h.exit.x - foot.x, z: h.exit.z - foot.z }, m = Math.hypot(out.x, out.z), f = { x: out.x / m, z: out.z / m };
      expect([h.at.y - foot.y, h.exit.y - foot.y, m].map((q) => Math.round(q * 10) / 10), `${h.id}: the coping's height, level lawn, 4 m out`).toEqual([15.4, 0, 4]);
      for (const [u] of tideForm(h as never)) for (let d = 0; d <= m + 2; d += 0.5) {
        const p = { x: foot.x + f.x * d - f.z * u, y: foot.y, z: foot.z + f.z * d + f.x * u }, g = ph.groundHeight(p.x, p.z, p.y + 1.2).y;
        if (!S.grounds[1].some((q) => p.x >= q.min.x && p.x <= q.max.x && p.z >= q.min.z && p.z <= q.max.z)) bad.push(`${h.id} ${u} at ${d} off spring's ground`);
        if (Math.abs(g - p.y) > 0.6 || !ph.isFree(box3(p.x - r, g + 0.45, p.z - r, p.x + r, g + 1.75, p.z + r))) bad.push(`${h.id} ${u} at ${d} has no room`);
        if (!d && !ph.isFree(box3(p.x - r, p.y + 0.45, p.z - r, p.x + r, h.at.y + 1.5, p.z + r))) bad.push(`${h.id} ${u}: something in the way down`);
      }
    }
    expect([B.hides!.filter((q) => q.sign === 'wall' && q.id.startsWith('spring-')).length, bad]).toEqual([2, []]);
  });

  it('summer’s act: eight tides of four, one after the other, each out of another hiding place; he holds his two platforms with his guards, and the sorcerer is silent while he lives', () => {
    const X = B.acts![1], [caster, ...more] = X.later!, D = X.tides!, W = SIEGE_IDS, at = (id: string) => B.hides!.find((h) => h.id === id)!;
    expect([caster.ids, more.length, X.refill], 'only the sorcerer comes apart from them').toEqual([[3105], 0, undefined]);
    // THE TIDES (the user, 25 Dec: "recurring tides of ninja enemies", "add a fourth member that is either a white ninja or an archer"): three reds and a fourth, a white and an archer in turn; the second four of them once the knight has fallen
    expect(D.of.map((t) => t.map(classOfGroups))).toEqual(Array.from({ length: 8 }, (_, i) => ['blade', 'blade', 'blade', i % 2 ? 'archer' : 'phantom']));
    expect(D.half).toEqual({ from: 4, allFallen: [3110] });
    // (nobody new: exactly the wood's people as they were, each once)
    expect(D.of.flat().sort()).toEqual([...W.reds, ...W.whites, ...W.bows, ...W.back.reds, ...W.back.whites, ...W.back.bows].sort());
    expect([D.opening, D.lastManSec], 'a last man who presses nobody holds nothing up: under the 4 s in which he may be left alone').toEqual([undefined, 3]);
    expect(B.acts!.map((a) => (a as GardenAct & { laneSep?: number }).laneSep)).toEqual([undefined, 1.5, undefined, undefined]);
    // EACH OUT OF ANOTHER PLACE than the one before (with one list for all he stood at the only door: 28 of 60 threes fell before one of them could begin anything), all four at once
    expect(D.from.length).toBe(D.of.length);
    for (const [k, id] of D.from.entries()) {
      expect(at(id).maxAtOnce, id).toBeGreaterThanOrEqual(D.of[k].length);
      if (k) expect(Math.hypot(at(id).exit.x - at(D.from[k - 1]).exit.x, at(id).exit.z - at(D.from[k - 1]).exit.z), `${D.from[k - 1]} to ${id}`).toBeGreaterThan(9);
    }
    expect(new Set(D.from).size, 'all six places').toBe(6);
    // THE OTHER PLACE, if he stands where they would come out: a real one, no neighbour's own and no neighbour's other, at least 19 m from her own, and for the archers' tides one with a line to the tower's top
    expect(D.or!.length).toBe(D.of.length);
    for (const [k, id] of D.or!.entries()) {
      expect([D.from[k], D.from[k - 1], D.from[k + 1], D.or![k - 1], D.or![k + 1]], `tide ${k + 1}: ${id}`).not.toContain(id);
      expect(at(id!).maxAtOnce).toBeGreaterThanOrEqual(4);
      expect(Math.hypot(at(id!).exit.x - at(D.from[k]).exit.x, at(id!).exit.z - at(D.from[k]).exit.z), `${D.from[k]} or ${id}`).toBeGreaterThan(19);
      if (k % 2) expect(['summer-west', 'summer-north', 'summer-northeast'], `an archer's from ${id}`).toContain(id);
    }
    expect(B.acts![1].casterHold, 'the sorcerer is silent wherever the player is while the knight lives').toMatchObject({ caster: 3105, whileAlive: 3110 });
    // WON as the knight, the sorcerer and every other blade are down but two: only its archers break off (the Mechanics Lead, 25 Dec). Spring: nobody of the walk, nor who comes back for them, nor the tides' archers
    const A = B.acts![1] as GardenAct, F = B.acts![0] as GardenAct, everybody = [...A.company!, ...A.later!.flatMap((l) => l.ids), ...A.tides!.of.flat()];
    expect([A.ends, [...A.mains!].sort(), [...A.leaves!].sort()]).toEqual(['all', [3105, 3110], [...new Set(everybody)].filter((id) => classOfGroups(id) === 'archer').sort()]);
    expect([F.ends, [...F.leaves!].sort()]).toEqual(['all', [...F.refill!.for!, ...F.refill!.ids, ...F.tides!.of.flat().filter((id) => classOfGroups(id) === 'archer')].sort()]);
    const K = B.towerHold!, up = S.mark.min.y + 0.5 - GARDEN_PLAN.floor, [, mid, top] = GARDEN_PLAN.tower.platforms, stands = (b: Box3, y: number) => y > b.min.y && y < b.max.y;
    expect([K.id, K.belowSec, stands(K.top, top.top + up), stands(K.terrace, mid.top + up), stands(K.terrace, top.top + up), stands(K.top, mid.top + up)], 'THE KNIGHT HOLDS HIS TWO PLATFORMS, and sets out after 18 s of a player who stays below: the eight out of the gate have fallen by 22 to 24 s, and nobody was after him until he landed at 31 (the Lead, 25 Dec)').toEqual([3110, 18, true, true, false, false]);
    { const w = caster.when; if (w.kind !== 'engagedOn') throw new Error('not engagedOn'); expect([w.fallbackBox, (w as { anywaySec?: number }).anywaySec], 'five seconds on the top, or 35 s wherever he is (the captain)').toEqual([K.top, 35]); for (const g of S.grounds[2]) expect([w.box.min.x < g.min.x, w.box.max.x > g.max.x, w.box.min.z < g.min.z, w.box.max.z > g.max.z, w.box.min.y < g.min.y, w.box.max.y > g.max.y], 'a blow anywhere').toEqual(Array(6).fill(true)); }
    expect(B.standBy!.map((q) => [q.id, q.on!.length])).toEqual([[3110, 1], [3222, 2], [3223, 2]]);
    const [near] = B.standBy![0].on!;
    expect(S.grounds[2].every((g) => g.min.x >= near.min.x && g.max.x <= near.max.x && g.min.z >= near.min.z && g.max.z <= near.max.z), 'the knight joins wherever on summer’s ground the player is, so that his 18 s run').toBe(true);
    expect(caster.from, 'he alone comes out of no hiding place').toBe(undefined);
  });
  it('autumn’s ghosts rise on its own ground: on the lawn before the pagoda, clear of every trunk and of the pagoda, and never at the pond’s shore', () => {
    const pagoda = S.pagoda.places, trunks = GARDEN_PLAN.trees.autumn;
    expect(S.wisps.length).toBeGreaterThanOrEqual(3);
    const seasons = GARDEN_PLAN.seasons, lake = GARDEN_PLAN.lake, [px, pz] = GARDEN_PLAN.pagoda, far = (x: number, z: number, [u, v]: readonly [number, number]) => Math.hypot(x - u, z - v);
    // (an area may reach past the ground, as at the landing of the way in: a ghost needs both, GardenWisps asks the ground too)
    for (const r of AUTUMN_GHOST_AREAS) expect(onGround(B.acts![2].ground!, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2), `the middle of ${JSON.stringify(r)} on autumn's ground`).toBe(true);
    for (const r of AUTUMN_GHOST_AREAS) for (const x of [r.x0, (r.x0 + r.x1) / 2, r.x1]) for (const z of [r.z0, (r.z0 + r.z1) / 2, r.z1]) {
      expect(Math.max(Math.abs(x - px) - PAGODA.balcony.x1, Math.abs(z - pz) - PAGODA.balcony.z1), `${x},${z} from the balcony`).toBeGreaterThanOrEqual(1);
      expect(Math.hypot((x - lake.x) / (lake.rx + 3), (z - lake.z) / (lake.rz + 3)), `${x},${z} from the lake`).toBeGreaterThan(1);
      for (const other of [seasons.summer, seasons.spring, seasons.winter]) expect(far(x, z, other), `${x},${z} is autumn's more than another's`).toBeGreaterThan(far(x, z, seasons.autumn));
    }
    for (const q of S.wisps) {
      const at = `${q.x},${q.z}`;
      expect(AUTUMN_GHOST_AREAS.some((r) => q.x >= r.x0 && q.x <= r.x1 && q.z >= r.z0 && q.z <= r.z1), `${at} in one of the areas`).toBe(true);
      expect(onGround(B.acts![2].ground!, q.x, q.z), `${at} on autumn's ground`).toBe(true);
      expect(q.z, `${at} on the lawn, not at the pond`).toBeLessThan(858);
      expect(Math.abs(ph.groundHeight(q.x, q.z, q.y + 0.6).y - q.y), `${at} on the lawn's floor`).toBeLessThan(0.12);
      expect(pagoda.some((b) => q.x > b.min.x - 1 && q.x < b.max.x + 1 && q.z > b.min.z - 1 && q.z < b.max.z + 1), `${at} in the pagoda`).toBe(false);
      expect(Math.min(...trunks.map(([x, z]) => Math.hypot(x - q.x, z - q.z))), `${at} from a trunk`).toBeGreaterThan(2);
      for (const [x, z] of GARDEN_PLAN.wispsRise) expect(Math.hypot(x - q.x, z - q.z), `${at} from the pond's places`).toBeGreaterThan(6);
    }
  });
  it('autumn’s four archers stand where the entrance shows them, and each has her own piece of the balcony: apart from the others’, with a shot at the lawn from it, and two of them at the west', () => {
    // GUARDS palace/gardenGroups.ts `stands` (the approved picture) and `pieces`
    const bows: readonly number[] = C[3].posted, four = S.arrivals[3].filter((c) => bows.includes(c.id)), [ax, az] = GARDEN_PLAN.pagoda;
    expect(four.map((c) => [c.id, c.to.x - ax, c.to.z - az].map((v) => Math.round(v * 10) / 10))).toEqual([[3085, 4, 7.3], [3086, 6.4, 7.3], [3087, 8.7, 5], [3114, 8.7, 1.6]]);
    expect(GROUPS.flatMap((g) => all(g).filter((c) => c.guardBox).map((c) => c.id)), 'nobody else has one').toEqual(four.map((c) => c.id));
    const R = 0.35, box = four.map((c) => c.guardBox!), gap = (a: Box3, b: Box3): number => Math.hypot(Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x) + 2 * R * +(a.min.x > b.max.x || b.min.x > a.max.x), Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z) + 2 * R * +(a.min.z > b.max.z || b.min.z > a.max.z));
    for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) expect(gap(box[i], box[k]), `${four[i].id} and ${four[k].id}, m between their middles at the nearest`).toBeGreaterThan(3);
    /** from anywhere in her piece: is her arrow's straight line to his chest there free? (the door and the shutters are open in autumn; she shoots through railings) */
    const shot = (b: Box3, x: number, z: number): boolean => {
      const deck = four[0].to.y, chest = { x, y: ph.groundHeight(x, z, deck - 3.8).y + 1, z };
      for (let q = b.min.x + R; q <= b.max.x - R + 1e-6; q += 0.5) for (let w = b.min.z + R; w <= b.max.z - R + 1e-6; w += 0.5) if (ph.lineOfSight({ x: q, y: deck + 1.35, z: w }, chest, (o) => isOpenRail(o) || (!!o.tag && leaves.has(o.tag)))) return true;
      return false;
    };
    const { x0, z0, x1, z1 } = AUTUMN_GHOST_AREAS[0], lawn: [number, number][] = [];
    for (let x = x0; x <= x1; x += 2.5) for (let z = z0; z <= z1; z += 2.5) lawn.push([x, z]);
    for (const c of four) expect(lawn.filter(([x, z]) => shot(c.guardBox!, x, z)).length / lawn.length, `${c.id}, the share of the lawn she commands`).toBeGreaterThan(0.08);
    expect(four.filter((c) => shot(c.guardBox!, -17, 844)).map((c) => c.id), 'at the maple wood').toEqual([3085, 3114]);
  });

  it('autumn’s act: seven tides of three reds and a fourth, a white and an archer in turn, the first two with the entrance from two sides, each out of another place than the one before; she stands by until nine reds are down; it ends when she and every blade are down; and the pagoda is ordinary ground', () => {
    const A = B.acts![2], D = A.tides!, cls = (id: number) => S.classOf(id), bows: number[] = [...C[3].posted], reds = D.of.flatMap((ids) => ids.slice(0, 3)), at = (id: string) => B.hides!.find((h) => h.id === id)!;
    expect([A.keeper, A.mains, A.maxAlive, A.refill, B.waves![2].ids]).toEqual([3084, [3084], 13, undefined, []]);
    // (one white of no tide, a second after the red whose fall frees the Lady: he never comes in the same breath as she)
    expect(A.later).toEqual([{ ids: [3268], from: ['autumn-door'], after: 1, when: { kind: 'fallenCount', ids: reds, count: AUTUMN_IDS.ladyAt } }]);
    expect([cls(3268), D.of.flat().includes(3268), A.whitesUp]).toEqual(['phantom', false, 5]);
    expect([A.ends, A.leaves], 'every blade counts, the archers break off').toEqual(['all', [...bows, ...AUTUMN_IDS.bows]]);
    // (nobody of a tide stands in the company too: the chain would wait for people it never brought)
    expect(A.company!.filter((id) => D.of.flat().includes(id))).toEqual([]);
    expect(D.of.map((ids) => ids.map(cls))).toEqual([0, 1, 2, 3, 4, 5, 6].map((k) => ['blade', 'blade', 'blade', k % 2 ? 'archer' : 'phantom']));
    expect([new Set(D.of.flat()).size, reds.length, D.opening, D.entrance, D.lastManSec, (D as { afterMains?: boolean }).afterMains]).toEqual([28, 21, 2, true, 3, true]);
    // (each tide's own place and its other: never the one before's, and nobody's two are the same)
    expect(D.from).toEqual(['autumn-door', 'autumn-shore', 'autumn-door', 'autumn-shore', 'autumn-bridge', 'autumn-shore', 'autumn-bridge']);
    expect(D.or).toEqual([null, null, 'autumn-bridge', 'autumn-door', 'autumn-door', 'autumn-door', 'autumn-door']);
    D.of.forEach((ids, k) => cls(ids[3]) === 'archer' && expect(D.from[k], `the archer of tide ${k + 1}`).toBe('autumn-shore'));
    expect([at('autumn-door').sign, at('autumn-shore').sign, at('autumn-bridge').sign]).toEqual(['door', 'wood', 'bridge']);
    // (whoever comes into being behind a trunk needs the trunk: each of them stands on the built level, two for four people; and every exit is on autumn's ground)
    for (const id of ['autumn-shore', 'autumn-bridge']) {
      const { trunks } = at(id).cover!;
      expect(trunks.length).toBe(2);
      for (const q of trunks) expect(L.solids.some(({ box: b, tag }) => !!tag?.startsWith('garden-tree') && b.min.x < q.x && b.max.x > q.x && b.min.z < q.z && b.max.z > q.z), `${id}: a trunk at ${q.x}, ${q.z}`).toBe(true);
    }
    // (they are led in straight lines, four abreast by 0.85 m: from behind the pines, as he sees them from three places on the lawn, round the trunks to the bridge, and over it, nobody runs into one. A square body, 0.35 m from its middle to its corners, as he is round)
    const pines = at('autumn-bridge');
    for (const [cx, cz] of [[15, 839], [-6, 840], [27, 850]]) pines.cover!.trunks.forEach((q, i) => pines.cover!.behind.forEach((m, j) => {
      const d = Math.hypot(q.x - cx, q.z - cz), lane = (2 * i + j - 1.5) * 0.85, way = [{ x: q.x + ((q.x - cx) / d) * m, y: pines.at.y, z: q.z + ((q.z - cz) / d) * m }, ...[...pines.by!, pines.exit].map((p) => ({ ...p, x: p.x + lane }))];
      for (let k = 1; k < way.length; k++) for (let s = 0; s <= 1; s += 0.01) {
        const [a, b] = [way[k - 1], way[k]], p = { x: a.x + (b.x - a.x) * s, y: Math.max(a.y, b.y), z: a.z + (b.z - a.z) * s };
        expect(inside(p, 0.25, 1.75, (q) => !q.tag?.startsWith('garden-tree')), `from (${cx}, ${cz}): the ${2 * i + j + 1}. of the four, leg ${k}`).toEqual([]);
      }
    }));
    for (const id of new Set(D.from)) expect([at(id).maxAtOnce, onGround(A.ground!, at(id).exit.x, at(id).exit.z)], id).toEqual([4, true]);
    // (from the third on, whoever comes out of the gate does so four abreast, 1.6 m apart as the game sets them: the room, the opening and the ground before it have space for all four)
    const gate = at('autumn-door');
    for (const s of [0, 0.25, 0.5, 0.75, 1]) for (const u of [-2.4, -0.8, 0.8, 2.4]) {
      const q = { x: gate.at.x + (gate.exit.x - gate.at.x) * s + u, y: gate.at.y, z: gate.at.z + (gate.exit.z - gate.at.z) * s };
      expect(inside(q, 0.35, 1.75, (b) => S.doors[3].leaves.some((l) => l.min.x === b.box.min.x && l.min.z === b.box.min.z)), `out of the gate at ${s}, ${u} m beside its middle`).toEqual([]);
    }
    // (SHE STANDS BY until nine reds are down; no other act has a leader who does)
    expect(B.acts!.map((a) => (a as { leaderHold?: unknown }).leaderHold)).toEqual([undefined, undefined, { id: 3084, fallen: reds, count: 9 }, undefined]);
    // the first tide waits in the room behind the gate's leaves, a body's width apart, the two in the middle first
    const row = S.returns[3]!;
    expect(row.map((c) => [c.id, c.fodder])).toEqual(D.of[0].map((id) => [id, true]));
    for (const a of row) for (const b of row) if (a.id < b.id) expect(Math.hypot(a.from.x - b.from.x, a.from.z - b.from.z), `${a.id} and ${b.id}`).toBeGreaterThan(0.95);
    expect(row.filter((c) => c.after === 0).map((c) => Math.abs(c.from.x - S.doors[3].out.x) < 0.6)).toEqual([true, true]);
    // THE PAGODA: no passage and no closed part any more; inside and on its balcony he is on autumn's ground
    expect([B.passage, B.groundWhileAlive, B.indoors, B.sorceressCastsUp]).toEqual([undefined, undefined, true, true]);
    // (its two rooms: each tread of the stair lies in exactly one of them, the balcony and the ground under it in none)
    const inRooms = (x: number, y: number, z: number) => B.indoorRooms!.filter(({ min: a, max: b }) => x >= a.x && x <= b.x && y >= a.y && y < b.y && z >= a.z && z <= b.z).length;
    const treads = L.solids.filter((s) => s.tag === 'pagoda-stair').map((s) => s.box).sort((p, q) => p.max.y - q.max.y), ground = treads[0].min.y + 0.6, upper = treads[treads.length - 1].max.y;
    expect(treads.length).toBe(17);
    expect(treads.map((b) => inRooms(b.max.x - 0.2, b.max.y, (b.min.z + b.max.z) / 2)).filter((n) => n !== 1)).toEqual([]);
    expect([[1.5, ground, 850.5], [1, upper, 851], [-4, upper, 848]].map(([x, y, z]) => inRooms(x, y, z))).toEqual([1, 1, 1]);
    expect([[8.2, upper, 852], [0, upper, 857], [-8, upper, 850], [8, ground, 852], [0, ground, 857]].map(([x, y, z]) => inRooms(x, y, z))).toEqual([0, 0, 0, 0, 0]);
    for (const { min, max } of S.pagoda.places) for (const x of [min.x + 0.1, (min.x + max.x) / 2, max.x - 0.1]) for (const z of [min.z + 0.1, (min.z + max.z) / 2, max.z - 0.1]) expect(on(S.grounds[3], { x, y: (min.y + max.y) / 2, z }), `(${x.toFixed(1)}, ${z.toFixed(1)}) in the pagoda`).toBe(true);
  });
  it('the runner takes the battle as it stands: its own check of the level finds nothing', () => {
    expect(gardenProblems(B)).toEqual([]);
    // ACCEPTED BY NAME (the Mechanics Lead, 24 Dec): the closed ground beside the room behind spring's gate. The check measures the strip over the room's roof, 5 m up, and finds a zone that would give him back; but room and roof lie behind the garden's
    // east wall. Flown on a16256b1, the gate in its final shape (the niche shut by its shutter, no ledges, the trunks' tops shedding), from the lawn before it and from both trunks: 0 of 6,000 over that wall alone, 0 of 5,989 beside a launched archer,
    // nobody behind the shutter, his feet 11.98 m and 12.78 m under its top (98.00 with the lift), and nowhere at the gate he stays standing; with the wall 10 m lower 5 over in 27. IF THE SHUTTER, THE WALL OVER THE GATE OR ANYTHING HE CAN STAND ON
    // BESIDE THEM CHANGES, THIS FALLS, and it is flown again
    const accepted = /reaches into a zone that gives him back, at \(115\.1, 874\.5\)/, told = battleProblems(L).filter((p) => p.includes(String(GARDEN_GROUP)));
    expect(told.filter((p) => !accepted.test(p))).toEqual([]);
    expect(told.filter((p) => accepted.test(p)).length, 'the check still tells it').toBe(1);
  });

  it("the entrance shrine's peace is the passage he comes in through and the landing, his jumps with it, and neither the steps down nor anywhere else in the garden", () => {
    const P = GARDEN_PLAN, up = palaceLift(L), c = L.checkpoints.find((q) => q.id === 23)!, H = P.terrace, D = H.down, top = H.top + up, foot = P.floor + up;
    const quiet = (x: number, y: number, z: number) => inShrineQuiet(L, { x, y, z }, 0.001);
    expect(c.quiet?.length).toBe(2);
    expect([quiet(c.pos.x, c.pos.y, c.pos.z), quiet(c.pos.x, c.pos.y + 4.5, c.pos.z)], 'at the shrine, and jumping there').toEqual([true, true]);
    for (const dx of [-2, 0, 2]) for (const dz of [-2, 0, 2]) expect(quiet(c.pos.x + dx, c.pos.y, c.pos.z + dz), `${dx}, ${dz} m from the shrine`).toBe(true);
    for (const q of [{ ...H.passage, z0: P.bounds.z0 }, H.quiet]) for (const x of [q.x0 + 0.2, q.x1 - 0.2]) for (const z of [q.z0 + 0.2, q.z1 - 0.2]) for (const y of [top, top + 4.5]) expect(quiet(x, y, z), `(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`).toBe(true);
    for (const x of [D.x0 + 0.2, (D.x0 + D.x1) / 2, D.x1 - 0.2]) for (const z of [D.z0 + 0.3, D.z1 - 0.2]) for (const y of [foot, top]) expect(quiet(x, y, z), `on the steps (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`).toBe(false);
    for (const [x, z] of [[(D.x0 + D.x1) / 2, D.z1 + 0.3], [H.quiet.x1 + 0.3, H.floor.z1 - 1], [H.floor.x0 - 0.3, H.floor.z1 - 1], [(H.up.x0 + H.up.x1) / 2, P.bounds.z0 - 0.3], [(P.open.x0 + P.open.x1) / 2, (P.open.z0 + P.open.z1) / 2]]) expect(quiet(x, foot, z), `outside at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(false);
    expect(L.checkpoints.filter((q) => q.quiet).map((q) => q.id).sort()).toEqual([22, 23]); // (22: the sanmon's, drillYardBattle.test.ts)
    const F = H.floor;
    const intrudes = (q: Level) => battleProblems(q).filter((m) => m.includes('quiet of shrine 23')).length;
    expect(intrudes({ ...L, battles: [{ ...B, ground: [...B.ground!, box3(F.x0, foot, F.z0, F.x1, top + 3, F.z1)] }] })).toBeGreaterThan(0);
  });

  const looking = (p: Vec3, yaw: number): InputState => {
    const i = emptyInput(), pitch = 0.1;
    i.cameraYaw = yaw; i.cameraPitch = pitch;
    i.cameraPos = { x: p.x - 4 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 4 * Math.cos(yaw) };
    i.aimDir = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    i.fovY = Math.PI / 3; i.aspect = 16 / 9;
    return i;
  };
  const body = (p: Vec3, r = 0.3, h = 1.7): Box3 => box3(p.x - r, p.y, p.z - r, p.x + r, p.y + h, p.z + r);
  const show = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

  it('the berserker leaps out of his niche over the gate, through nothing, and stands on the ground before it at the end', () => {
    const P = GARDEN_PLAN, up = palaceLift(L), N = P.berserkerGate, E = S.entrances[1].find((e) => e.id === C[1].keepers[0])!;
    const mid: Vec3 = { x: (P.open.x0 + P.open.x1) / 2, y: P.floor + up, z: (P.open.z0 + P.open.z1) / 2 };
    const leap = (more: Level['solids']) => {
      const M: Level = { ...L, solids: [...L.solids.filter((q) => q.tag !== DOOR_PARTS.shutter), ...more], spawns: { ...L.spawns, player: mid, enemies: [L.spawns.enemies.find((e) => e.id === E.id) ?? { ...L.spawns.enemies.find((e) => e.id === C[4].keepers[0])!, id: E.id, pos: E.from }] } };
      const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: 1, y: 0, z: 0 }));
      components.spawnSome(sim, M, M.spawns.enemies);
      const him = sim.actors.find((a) => a.id === E.id) as Member, secs = him.enter!(sim.context(i, FIXED_DT), E.from, E.to), hit: string[] = [];
      let top = -Infinity;
      for (let n = 0; n < secs / FIXED_DT; n++) {
        sim.step(i, FIXED_DT);
        top = Math.max(top, him.pos.y);
        if (!sim.physics.isFree(body({ ...him.pos, y: him.pos.y + 0.05 }, BERSERKER.radius, BERSERKER.height - 0.1))) hit.push(show(him.pos));
      }
      return { secs, hit, top, end: { ...him.pos }, off: Math.hypot(him.pos.x - E.to.x, him.pos.y - E.to.y, him.pos.z - E.to.z) };
    };
    const got = leap([]);
    expect(got.secs).toBeGreaterThan(1);
    expect(got.hit).toEqual([]);
    expect(got.top, 'he leaps from the niche').toBeGreaterThan(E.from.y);
    expect(got.off, show(got.end)).toBeLessThan(0.6);
    const x = (E.from.x + E.to.x) / 2, stopped = leap([{ id: 990_001, box: box3(x - 0.5, P.floor + up, N.z - 6, x + 0.5, E.from.y + 12, N.z + 6), material: 'stone', tag: 'control' }]);
    expect(stopped.hit.length > 0 || stopped.off > 0.6, 'a wall across his way').toBe(true);
  }, T);

  it('winter\'s two ronins walk out cleanly over solid ground to their stands and draw there', () => {
    const P = GARDEN_PLAN, up = palaceLift(L);
    const mid: Vec3 = { x: (P.open.x0 + P.open.x1) / 2, y: P.floor + up, z: (P.open.z0 + P.open.z1) / 2 };
    for (const id of C[4].keepers) {
      const E = S.entrances[4].find((e) => e.id === id)!;
      const M: Level = { ...L, solids: L.solids.filter((q) => q.tag !== doorTag(4)), spawns: { ...L.spawns, player: mid, enemies: [L.spawns.enemies.find((e) => e.id === E.id) ?? { ...L.spawns.enemies.find((e) => e.id === C[4].keepers[0])!, id: E.id, pos: E.from }] } };
      const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: -1, y: 0, z: 0 }));
      components.spawnSome(sim, M, M.spawns.enemies);
      const him = sim.actors.find((a) => a.id === E.id) as Member, secs = him.enter!(sim.context(i, FIXED_DT), E.from, E.to), off: string[] = [];
      expect(secs, `ronin ${id}`).toBeGreaterThan(0.5);
      expect(Math.hypot(him.pos.x - E.from.x, him.pos.y - E.from.y, him.pos.z - E.from.z), `ronin ${id} begins at ${show(him.pos)}`).toBeLessThan(0.1);
      for (let n = 0; n < secs / FIXED_DT; n++) {
        sim.step(i, FIXED_DT);
        const g = sim.physics.groundHeight(him.pos.x, him.pos.z, him.pos.y + 0.3);
        if (Math.abs(him.pos.y - g.y) > 0.35 || him.pos.y < E.from.y - 0.3) off.push(show(him.pos));
      }
      expect(off, `ronin ${id}`).toEqual([]);
      expect(Math.hypot(him.pos.x - E.to.x, him.pos.y - E.to.y, him.pos.z - E.to.z), `ronin ${id} at ${show(him.pos)}`).toBeLessThan(0.5);
    }
  }, T);

  it('the Sorceress comes down from the balcony to the open ground before the pagoda, through nothing, and stands there', () => {
    const P = GARDEN_PLAN, up = palaceLift(L), E = S.entrances[3].find((e) => e.id === C[3].keepers[0])!;
    const mid: Vec3 = { x: (P.open.x0 + P.open.x1) / 2, y: P.floor + up, z: (P.open.z0 + P.open.z1) / 2 };
    const M: Level = { ...L, solids: L.solids.filter((q) => q.tag !== PAGODA.shutter.tag), spawns: { ...L.spawns, player: mid, enemies: [L.spawns.enemies.find((e) => e.id === E.id) ?? { ...L.spawns.enemies.find((e) => e.id === C[4].keepers[0])!, id: E.id, pos: E.from }] } };
    const sim = new Sim(M), p = components.createPlayer(sim, M), i = looking(p.pos, yawOf({ x: -1, y: 0, z: 0 }));
    components.spawnSome(sim, M, M.spawns.enemies);
    const her = sim.actors.find((a) => a.id === E.id) as Member, hit: string[] = [];
    expect([M.spawns.enemies[0].class, E.from.y - E.to.y > 4]).toEqual(['sorceress', true]);
    const secs = her.enter!(sim.context(i, FIXED_DT), E.from, E.to);
    expect(secs).toBeGreaterThan(1);
    for (let n = 0; n < secs / FIXED_DT; n++) {
      sim.step(i, FIXED_DT);
      if (!sim.physics.isFree(body(her.pos, 0.25, 1.4))) hit.push(show(her.pos));
    }
    expect(hit).toEqual([]);
    expect(Math.hypot(her.pos.x - E.to.x, her.pos.z - E.to.z), show(her.pos)).toBeLessThan(0.6);
    expect(Math.abs(her.pos.y - E.to.y - SORCERER.height), show(her.pos)).toBeLessThan(0.1);
  }, T);
});
