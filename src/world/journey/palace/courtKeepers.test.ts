// THE FORMER KEEPERS OF THE TEMPLE's GARDEN (`courtKeepers.ts`), seed 1, the garden, its ground and the hall before the lane on for this file's one build. THE GAME
// STILL READS THIS LIST, so its posts have to have a floor, its numbers have to be nobody else's, and nobody may wait unseen in the pagoda; what the first look shows,
// the sorceress's duelling ground, her doorstep and the lines down the pagoda's stair hold for the new battle too. WHAT ONLY THE OLD ORDER OF THE FIGHT NEEDS IS
// SKIPPED (three keepers at once on one ground, the ways to them, the gate that waits for their fall): the four groups that fight now are `gardenGroups.ts`, and
// `gardenGroups.test.ts` asks for theirs. THE BERSERKER IS SHUT IN: where somebody goes for him his leaves are taken out by hand (`Stage.openYard`).
// Heights are written as the palace is built; `UP` (`palaceLift`) carries them to the finished level.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level, Solid } from '../../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { BERSERKER as HIS_SIZE } from '../../../mechanics/berserker';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARROW_WALK } from './arrowWalk';
import { sorceressFightsAt } from './courtBattle';
import { ARCHERS_KEEP_TO, COURT_GATE, COURT_GROUNDS, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE, GARDEN_GROUND, SORCERESS_CALLED, SORCERESS_DUEL } from './courtKeepers';
import { Flood } from './flood.testkit';
import { GARDEN_PLAN as P, type Rect } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { COURT, TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
const RONIN = 3080, BERSERKER = 3081, SORCERESS = 3084, KEEPERS = [RONIN, BERSERKER, SORCERESS];
/** her three on the balcony, and the two on the walk over the berserker's gate */
const ARCHERS = [3085, 3086, 3087], WALK = [3088, 3089];
const BODY = BODY_SIZE.ninja, BALCONY = 72.765;
const F: number = P.floor, [MX, MZ] = P.pagoda, [SX, SZ] = P.shrines.entrance;
/** the terrace: its floor's height, and the highest place a way to a keeper starts from */
const TOP: number = P.terrace.top;
/** the pagoda's two rooms, out to their walls' outer faces */
const ROOMS = [box3(MX - 5.92, F, MZ - 4.85, MX + 5.92, 72.27, MZ + 4.85), box3(MX - 5.18, BALCONY, MZ - 4.24, MX + 5.18, 75.765, MZ + 4.24)];

type P2 = readonly [number, number];
const show = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const inside = (b: Box3, p: Vec3) => p.x >= b.min.x - EPS && p.x <= b.max.x + EPS && p.y >= b.min.y - EPS && p.y <= b.max.y + EPS && p.z >= b.min.z - EPS && p.z <= b.max.z + EPS;
/** the shortest way between two boxes, seen from above */
const apart = (a: Box3, b: Box3) => Math.hypot(Math.max(b.min.x - a.max.x, a.min.x - b.max.x, 0), Math.max(b.min.z - a.max.z, a.min.z - b.max.z, 0));
const fromPoint = (b: Box3, x: number, z: number) => apart(b, box3(x, 0, z, x, 0, z));
/** a post as the palace is built */
const at = (id: number): Vec3 => { const [x, y, z] = COURT_POSTS.find((p) => p.id === id)!.at; return { x, y, z }; };
const onGround = (x: number, z: number) => GARDEN_GROUND.some((b) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
/** the places `step` apart over a box seen from above, its edges too */
const grid = (b: Box3, step: number): [number, number][] => {
  const n = Math.ceil((b.max.x - b.min.x) / step), m = Math.ceil((b.max.z - b.min.z) / step), out: [number, number][] = [];
  for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) out.push([b.min.x + ((b.max.x - b.min.x) * i) / n, b.min.z + ((b.max.z - b.min.z) * k) / m]);
  return out;
};

/** THE WAY ON FOOT from the terrace over the garden's open floor, found on the built level, so that a rock or a tree that moves in the plan moves the way too: from
 *  cell to cell over dry places with room for a body, clear of whoever stands at a post, then drawn tight. Terrace, floor, ice and bridge only: the pagoda's inside
 *  is not its business. */
class Ways {
  private static readonly CELL = 0.5;
  private readonly known = new Map<string, number | null>();
  /** `body`: who walks there */
  constructor(private readonly ph: PhysicsWorld, private readonly up: number, private readonly body: { radius: number; height: number } = BODY) {}
  /** the floor's height at a place he can walk over, or null */
  private floor(x: number, z: number): number | null {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`, had = this.known.get(key);
    if (had !== undefined) return had;
    const B = P.bounds, r = this.body.radius + 0.2;
    let y: number | null = null;
    if (x > B.x0 + r && x < B.x1 - r && z > B.z0 + r && z < B.z1 - r) {
      const g = this.ph.groundHeight(x, z, TOP + this.up + 0.5), w = this.ph.waterAt(x, z);
      const free = this.ph.isFree(box3(x - r, g.y + 0.45, z - r, x + r, g.y + this.body.height, z + r));
      const manned = COURT_POSTS.some((p) => Math.abs(p.at[1] + this.up - g.y) < 2 && Math.hypot(p.at[0] - x, p.at[2] - z) < 1.1);
      if (!g.solid?.slideTop && g.y > P.lake.ice + this.up - 0.3 && !(w && w.surfaceY > g.y) && free && !manned) y = g.y;
    }
    this.known.set(key, y);
    return y;
  }
  /** may he walk straight from one to the other? */
  private straight(a: P2, b: P2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
    let was: number | null = null;
    for (let i = 0; i <= n; i++) {
      const y = this.floor(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n);
      if (y === null || (was !== null && Math.abs(y - was) > 0.45)) return false;
      was = y;
    }
    return true;
  }
  find(from: P2, to: P2): P2[] {
    const C = Ways.CELL, place = (i: number, k: number): P2 => [P.bounds.x0 + i * C, P.bounds.z0 + k * C], name = (i: number, k: number) => `${i},${k}`;
    /** the nearest cell he can stand on, 1.5 m off at most */
    const cell = ([x, z]: P2): [number, number] => {
      const i0 = Math.round((x - P.bounds.x0) / C), k0 = Math.round((z - P.bounds.z0) / C);
      let best: [number, number] | null = null, d = 1.5;
      for (let i = i0 - 3; i <= i0 + 3; i++) for (let k = k0 - 3; k <= k0 + 3; k++) {
        const [px, pz] = place(i, k), q = Math.hypot(px - x, pz - z);
        if (q < d && this.floor(px, pz) !== null) { best = [i, k]; d = q; }
      }
      if (!best) throw new Error(`no footing within 1.5 m of (${x}, ${z})`);
      return best;
    };
    const start = cell(from), end = cell(to), came = new Map<string, [number, number] | null>([[name(...start), null]]);
    let edge = [start];
    while (edge.length && !came.has(name(...end))) {
      const next: [number, number][] = [];
      for (const [i, k] of edge) {
        const y = this.floor(...place(i, k))!;
        for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const n = name(i + di, k + dk);
          if (came.has(n)) continue;
          const h = this.floor(...place(i + di, k + dk));
          if (h === null || Math.abs(h - y) > 0.45) continue;
          came.set(n, [i, k]);
          next.push([i + di, k + dk]);
        }
      }
      edge = next;
    }
    if (!came.has(name(...end))) throw new Error(`no way on foot from (${from.join(', ')}) to (${to.join(', ')})`);
    const cells: P2[] = [];
    for (let c: [number, number] | null = end; c; c = came.get(name(...c))!) cells.unshift(place(...c));
    const way: P2[] = [from];
    for (let i = 0; i < cells.length - 1; ) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.straight(cells[i], cells[j])) j--;
      way.push(cells[j]);
      i = j;
    }
    return [...way, to];
  }
}

describe("the keepers of the temple's garden (seed 1)", () => {
  let L: Level, ph: PhysicsWorld, UP: number, ways: Ways;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    // (her battle is not placed here: its floor for her is, or her class puts her down under the balcony at once)
    L.spawns.enemies.find((e) => e.id === SORCERESS)!.fightAt = sorceressFightsAt(L);
    ph = new PhysicsWorld(L);
    UP = palaceLift(L);
    ways = new Ways(ph, UP);
  }, T);
  const roomFor = (x: number, y: number, z: number) => ph.isFree(box3(x - BODY.radius, y + 0.02, z - BODY.radius, x + BODY.radius, y + BODY.height, z + BODY.radius));

  describe('every post has its floor, room for a body, and lies in the garden and on the one ground', () => {
    for (const { id, class: cls } of COURT_POSTS) it(`${id}, ${cls} (needs the lake, the yard, the walk over its gate, and the pagoda's balcony)`, () => {
      const p = at(id), floor = ph.groundHeight(p.x, p.z, p.y + UP + 0.1).y;
      expect(Math.abs(floor - UP - p.y), `the floor under him, ${(floor - UP).toFixed(3)}`).toBeLessThanOrEqual(0.1);
      expect(roomFor(p.x, floor, p.z), 'room for a body').toBe(true);
      // (the space begins half a metre under the floor, and the ice lies lower: whoever stands on it is held to the ice's own height)
      const S = COURT_SPACE, onIce = id === RONIN;
      expect(inside(box3(S.x0, onIce ? P.lake.ice : S.y0, S.z0, S.x1, onIce ? P.lake.ice : S.y1, S.z1), p), "in the garden's space").toBe(true);
      expect(GARDEN_GROUND.some((b) => inside(b, p)), 'on the ground').toBe(true);
    });
    it('they are the plan’s eight in one group, one company, and three of them the gate’s keepers', () => {
      expect(COURT_POSTS.map((p) => [p.id, p.group])).toEqual([...KEEPERS, ...ARCHERS, ...WALK].map((id) => [id, 530]));
      expect(COURT_GROUNDS.map((c) => c.ids)).toEqual([[...KEEPERS, ...ARCHERS, ...WALK]]);
      expect([COURT_GATE.groups, COURT_GATE.keepers, COURT_GATE.only]).toEqual([[530], true, KEEPERS]);
      expect(at(SORCERESS).y + 1, 'the sorceress a metre over the balcony').toBeLessThan(COURT_SPACE.y1);
      const K = P.lake, G = P.berserkerGate, r = at(RONIN), b = at(BERSERKER), yaw = (id: number) => COURT_POSTS.find((p) => p.id === id)!.yaw;
      expect(r, 'the ronin on the ice').toEqual({ x: P.ronin[0], y: K.ice, z: P.ronin[1] });
      expect(((r.x - K.x) / K.rx) ** 2 + ((r.z - K.z) / K.rz) ** 2, 'well within its edge').toBeLessThan(0.5);
      expect([b.x - G.x, b.y, b.z], 'the berserker in his yard, 3 m behind the leaves').toEqual([3, F, G.z]);
      expect(b.x, 'within its back wall').toBeLessThan(G.yard.x1 - 1);
      expect(Math.sin(yaw(BERSERKER)), 'he faces the leaves').toBeCloseTo(-1, 3);
      WALK.forEach((id, i) => {
        const a = at(id), O = P.open, mid = { x: (O.x0 + O.x1) / 2, z: (O.z0 + O.z1) / 2 }, d = Math.hypot(mid.x - a.x, mid.z - a.z);
        expect([a.x, a.y, a.z], `${id} on the walk`).toEqual([G.walk.archers[i][0], G.walk.top, G.walk.archers[i][1]]);
        expect((Math.sin(yaw(id)) * (mid.x - a.x) + Math.cos(yaw(id)) * (mid.z - a.z)) / d, `${id} faces the open ground`).toBeCloseTo(1, 3);
      });
    });
    it('nobody else in the level has one of their numbers', () => {
      for (const { id } of COURT_POSTS) expect(L.spawns.enemies.filter((e) => e.id === id).length, `${id}`).toBe(1);
      expect(L.spawns.enemies.filter((e) => e.groupId === 530).map((e) => e.id).sort((a, b) => a - b)).toEqual(COURT_POSTS.map((p) => p.id));
    });
    it('the archers’ posts lie where they may stand, and that is the balcony’s floor everywhere (needs the pagoda)', () => {
      for (const id of ARCHERS) expect(ARCHERS_KEEP_TO.some((b) => inside(b, at(id))), `${id}`).toBe(true);
      const bad: string[] = [];
      for (const b of ARCHERS_KEEP_TO) for (const [x, z] of grid(b, 0.5)) { const y = ph.groundHeight(x, z, 73 + UP).y - UP; if (Math.abs(y - BALCONY) > 0.05) bad.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) at ${y.toFixed(3)}`); }
      expect(bad.slice(0, 5)).toEqual([]);
    });
  });

  // SKIPPED, THE OLD ORDER OF THE FIGHT: the eight are no longer posted to come together from where they stand. The new groups' ways are in `gardenGroups.test.ts`
  describe.skip("every one of the eight gets from his post to the open ground's middle on foot, through the trees (needs the trees, the yard with its stair, and the pagoda)", () => {
    const O = P.open, MIDDLE: P2 = [(O.x0 + O.x1) / 2, (O.z0 + O.z1) / 2];
    /** the level in the act in which they come: the leaves of the berserker's gate are open */
    let open: Level, flood: Flood;
    beforeAll(() => {
      open = { ...L, solids: L.solids.filter((s) => s.tag !== COURT.berserker.tag) };
      flood = new Flood(open);
    }, T);
    const there = (n: number) => { const q = flood.at[n]; return Math.hypot(q.x - MIDDLE[0], q.z - MIDDLE[1]) < 1 && Math.abs(q.y - UP - F) < 0.3; };
    // (walking and dropping, nobody jumps: the balcony's four have to come by the inner stair)
    for (const { id, class: cls } of COURT_POSTS) it(`${id}, ${cls}`, () => {
      const p = at(id), start = flood.start(p.x, p.z, p.y + UP), way = flood.walk(start, () => true, there, []);
      console.log(`FROM ${id}'s POST to the open ground's middle: ${way ? `${(way.cells / 2).toFixed(0)} m` : 'no way'}`);
      expect(way, 'a way').not.toBeNull();
      // THE CONTROL: a shut ring round his post holds him
      const { x, z } = flood.at[start], a = 2, b = 2.5, wall = (x0: number, z0: number, x1: number, z1: number) => box3(x + x0, p.y + UP - 3, z + z0, x + x1, p.y + UP + 3, z + z1);
      const ring = [wall(-b, -b, b, -a), wall(-b, a, b, b), wall(-b, -b, -a, b), wall(a, -b, b, b)];
      expect(ring.some((w) => inside(w, flood.at[start])), 'he stands inside it').toBe(false);
      expect(flood.walk(start, () => true, there, ring), 'shut in').toBeNull();
    }, T);
    it('and the berserker with his own, wider body; with his leaves shut he does not get out', () => {
      const b = at(BERSERKER), body = { radius: HIS_SIZE.radius, height: HIS_SIZE.height };
      expect(body.radius, 'he is wider than the others').toBeGreaterThan(BODY.radius);
      expect(new Ways(new PhysicsWorld(open), UP, body).find([b.x, b.z], MIDDLE).length).toBeGreaterThan(1);
      expect(() => new Ways(ph, UP, body).find([b.x, b.z], MIDDLE), 'THE CONTROL').toThrow('no way on foot');
    }, T);
  });

  describe("the first look, from the plan's `view` with the camera 2.5 m over the landing: nothing stands before what he is to see", () => {
    const Q = P.shallow, V = P.bridge, M = P.seal;
    /** each a hand's width before its face, so that the thing itself does not count; the bridge's middle: somebody's chest on its crown, for the rail hides the planks */
    const TO: Readonly<Record<string, readonly Vec3[]>> = {
      'the gate': [0.1, 2, 4].map((y) => ({ x: (P.gate.x0 + P.gate.x1) / 2, y: F + y, z: P.gate.z - 0.1 })),
      "the bridge's middle": [{ x: (V.x0 + V.x1) / 2, y: F + V.crown + 1.02, z: (V.z0 + V.z1) / 2 }],
      // (not the balcony: the pagoda is shut behind its shutters until autumn, so there is nobody on it to be seen)
      // (the stone he has to walk to: its middle and the point of its ring farthest from him)
      'the seal': [0, M.r].map((d) => ({ x: M.at[0], y: F + M.up + 0.05, z: M.at[1] + d })),
    };
    const eye = (): Vec3 => ({ x: P.terrace.view[0], y: TOP + UP + 2.5, z: P.terrace.view[1] });
    const hidden = (w: PhysicsWorld, points: readonly Vec3[]) => points.flatMap((q) => {
      const hit = w.raycast(eye(), { ...q, y: q.y + UP });
      return hit ? [`${show(q)}: ${hit.solid ? `#${hit.solid.id} ${hit.solid.tag} at ${show(hit.solid.box.min)}` : 'the ground'}`] : [];
    });
    for (const [what, points] of Object.entries(TO)) it(what, () => expect(hidden(ph, points)).toEqual([]));
    it('THE CONTROL: a trunk half-way to it hides each of them', () => {
      const e = eye(), trunks = Object.values(TO).flat().map((q, i): Solid => {
        const m = { x: (e.x + q.x) / 2, y: (e.y + q.y + UP) / 2, z: (e.z + q.z) / 2 };
        return { id: 990_100 + i, box: box3(m.x - 0.3, m.y - 1, m.z - 0.3, m.x + 0.3, m.y + 1, m.z + 0.3), material: 'wood', tag: 'control' };
      });
      const w = new PhysicsWorld({ ...L, solids: [...L.solids, ...trunks] });
      for (const [what, points] of Object.entries(TO)) expect(hidden(w, points).length, what).toBe(points.length);
    });
    // (it lies behind the raised path now, whose piers cross it: he is to see that there is water, not every part of it)
    it('some of the spring lake, a quarter of it at least', () => {
      const water = grid(box3(Q.x - Q.rx, F, Q.z - Q.rz, Q.x + Q.rx, F, Q.z + Q.rz), 0.5).filter(([x, z]) => ((x - Q.x) / Q.rx) ** 2 + ((z - Q.z) / Q.rz) ** 2 < 0.9).map(([x, z]): Vec3 => ({ x, y: Q.surface + 0.01, z }));
      const share = (w: PhysicsWorld) => 1 - hidden(w, water).length / water.length;
      console.log(`FIRST LOOK: ${(100 * share(ph)).toFixed(0)} % of the spring lake`);
      expect(share(ph)).toBeGreaterThan(0.25);
      // THE CONTROL: a wall as long as the lake before it hides it whole
      const wall: Solid = { id: 990_150, box: box3(Q.x - 2 * Q.rx, F + UP, Q.z - Q.rz - 1.2, Q.x + 2 * Q.rx, F + UP + 6, Q.z - Q.rz - 1), material: 'stone', tag: 'control' };
      expect(share(new PhysicsWorld({ ...L, solids: [...L.solids, wall] }))).toBe(0);
    });
  });

  // SKIPPED, THE OLD ORDER OF THE FIGHT: nobody stands on the ice or on the balcony any more when he comes in; each keeper comes with his group (`gardenGroups.test.ts`).
  // (chest and head: the bridge's and the balcony's railings may hide their feet)
  it.skip('the first look: from the terrace he sees the ronin and the sorceress, and nothing of the berserker behind his leaves (needs the terrace, the pagoda, the bridge and the yard)', () => {
    const [a, b, c] = P.path, V = P.terrace.view, spots: P2[] = [V];
    for (const [p, q] of [[a, b], [b, c]]) for (let i = 0, n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])); i <= n; i++) spots.push([p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n]);
    const eyes = spots.map(([x, z]): Vec3 => ({ x, y: ph.groundHeight(x, z, TOP + UP + 0.5).y + 1.6, z }));
    const seen = (id: number, ups: number[], all: boolean) => { const p = at(id); return eyes.find((e) => { const s = (u: number) => ph.lineOfSight(e, { x: p.x, y: p.y + UP + u, z: p.z }); return all ? ups.every(s) : ups.some(s); }); };
    for (const id of [RONIN, SORCERESS]) {
      const from = seen(id, [1.2, BODY.height], true);
      console.log(`FIRST LOOK: he sees ${id} ${from ? `from ${show(from)}` : 'from nowhere'}`);
      expect(from, `${id}`).toBeDefined();
    }
    expect(seen(BERSERKER, [0.3, 1.2, BODY.height], false), 'the berserker, shut in').toBeUndefined();
  });

  // SKIPPED, THE OLD ORDER OF THE FIGHT: one ground for all, with the avenue and the berserker's house, which are gone. Each group has its own now: `gardenGroups.test.ts`
  // holds them to it, and `gardenBattle.test.ts` holds the entrance shrine's peace
  describe.skip('the one ground (needs the lakes, the terrace, the bridge, the pagoda, the yard and the walk over its gate)', () => {
    const B = P.ground, A = P.avenue, { up: STEPS_UP, floor: DECK, down: STEPS_DOWN } = P.terrace, Y = P.berserkerGate.yard, W = P.berserkerGate.walk, G3 = ARROW_WALK.g3;
    /** the berserker's house, from his gate's face to the yard's back wall: the walk's archers and he himself are posted in it */
    const HOUSE: Rect = { x0: A.x1, z0: Y.z0, x1: Y.x1, z1: Y.z1 };
    const covers = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
    /** what is not of it: the terrace, its two flights, and the passage of gate 3 */
    const LEFT_OUT: readonly Rect[] = [DECK, STEPS_UP, STEPS_DOWN, { x0: G3.passage[0], z0: B.z0, x1: G3.passage[1], z1: G3.z1 }];
    /** every height he can stand at over (x, z), as the palace is built: room for his body from a step over his feet, on nothing that sheds him. Gate 3's tower and
     *  the walls' tops lie over the garden's space: nobody gets up there */
    const footings = (x: number, z: number): number[] => {
      const out: number[] = [], earth = ph.terrainHeight(x, z), r = BODY.radius;
      for (let from = COURT_SPACE.y1 + UP; ; ) {
        const g = ph.groundHeight(x, z, from);
        if (g.y <= from && !g.solid?.slideTop && ph.isFree(box3(x - r, g.y + 0.45, z - r, x + r, g.y + BODY.height, z + r))) out.push(g.y - UP);
        if (g.y <= earth + 0.05) return out;
        from = g.y - 0.05;
      }
    };
    it('every place he can stand on inside the edge, in the avenue and in the berserker’s house is on it, at every height; none on the terrace, its flights or in gate 3’s passage, and none outside the edge', () => {
      const bad: string[] = [], left = LEFT_OUT.map(() => 0);
      /** places of which he has to find some, or the walk has seen nothing of them */
      const parts: Record<string, (x: number, y: number, z: number) => boolean> = {
        'the floor': (_x, y) => Math.abs(y - F) < 0.02,
        'the ice': (x, y, z) => Math.abs(y - P.lake.ice) < 0.02 && Math.hypot((x - P.lake.x) / P.lake.rx, (z - P.lake.z) / P.lake.rz) < 1,
        'the spring lake': (x, y, z) => y < P.shallow.surface - 0.1 && Math.hypot((x - P.shallow.x) / P.shallow.rx, (z - P.shallow.z) / P.shallow.rz) < 1,
        'the bridge': (x, y, z) => covers(P.bridge, x, z) && y > F + 1,
        'the ice under the bridge': (x, y, z) => covers(P.bridge, x, z) && y < F - 0.5,
        "the pagoda's ground floor": (x, y, z) => inside(ROOMS[0], { x, y, z }) && y < F + 1,
        "the pagoda's upper room": (x, y, z) => inside(ROOMS[1], { x, y: y + 0.05, z }),
        'the balcony': (x, y, z) => Math.abs(y - BALCONY) < 0.05 && ARCHERS_KEEP_TO.some((b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z),
        'the avenue': (x, y, z) => covers(A, x, z) && Math.abs(y - F) < 0.02,
        "the berserker's yard": (x, y, z) => covers(Y, x, z) && y < F + 1,
        'the walk over his gate': (x, y, z) => covers({ ...W, x0: A.x1 }, x, z) && Math.abs(y - W.top) < 0.05,
        'its stair': (x, y, z) => covers(P.berserkerGate.stair, x, z) && y > F + 1,
      }, found = Object.fromEntries(Object.keys(parts).map((k) => [k, 0]));
      let places = 0, outside = 0;
      // (half a metre apart and a quarter off the plan's own lines: on a line he is on both sides at once. `round`: so far past the edge the garden's other half is looked at)
      const round = 8;
      for (let x = B.x0 - round + 0.25; x < Y.x1 + round; x += 0.5) for (let z = B.z0 + 0.25; z < B.z1; z += 0.5) {
        const out = LEFT_OUT.findIndex((r) => covers(r, x, z)), on = onGround(x, z), within = [B, A, HOUSE].some((r) => covers(r, x, z));
        for (const y of footings(x, z)) {
          places++;
          if (out >= 0) left[out]++;
          if (!within) outside++;
          for (const k of Object.keys(parts)) if (parts[k](x, y, z)) found[k]++;
          if (on !== (within && out < 0)) bad.push(`(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}) is ${on ? 'on it' : 'left out'}`);
        }
      }
      expect(outside, 'places outside the edge').toBeGreaterThan(1000);
      console.log(`THE ONE GROUND: ${places} places, ${outside} of them outside the edge; left out: the terrace ${left[0]}, its flights ${left[1]} and ${left[2]}, the passage ${left[3]}; ${Object.entries(found).map(([k, n]) => `${k} ${n}`).join(', ')}`);
      expect(bad.slice(0, 5)).toEqual([]);
      expect(Object.keys(found).filter((k) => !found[k]), 'not one place found there').toEqual([]);
      expect(left.every((n) => n > 0), 'and some on each part that is left out').toBe(true);
    }, T);
    it('its boxes stay inside the edge, the avenue and the berserker’s house, touch and never overlap, and leave no hole', () => {
      const area = (r: Rect) => (r.x1 - r.x0) * (r.z1 - r.z0), flat = (b: Box3): Rect => ({ x0: b.min.x, z0: b.min.z, x1: b.max.x, z1: b.max.z });
      const within = (a: Rect, b: Rect) => a.x0 >= b.x0 && a.x1 <= b.x1 && a.z0 >= b.z0 && a.z1 <= b.z1;
      for (const b of GARDEN_GROUND) expect([B, A, HOUSE].some((r) => within(flat(b), r)), `the box from (${b.min.x}, ${b.min.z})`).toBe(true);
      const laps = GARDEN_GROUND.flatMap((a, i) => GARDEN_GROUND.slice(i + 1).filter((b) => Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > EPS && Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > EPS));
      expect(laps).toEqual([]);
      // (no overlap and the whole area: no hole. With gate 3's passage go the two halves of its gatehouse, in which nobody stands)
      const gatehouse: Rect = { x0: STEPS_UP.x0, z0: B.z0, x1: STEPS_UP.x1, z1: STEPS_UP.z0 };
      expect(GARDEN_GROUND.reduce((n, b) => n + area(flat(b)), 0)).toBeCloseTo(area(B) + area(A) + area(HOUSE) - area(gatehouse) - area(STEPS_UP) - area(DECK) - area(STEPS_DOWN), 6);
      expect([GARDEN_GROUND.every((b) => b.min.y < Math.min(P.lake.ice, P.shallow.bed)), GARDEN_GROUND.every((b) => b.max.y > BALCONY + 1 + BODY.height)]).toEqual([true, true]);
    });
    it('the shrine he rests at lies outside it', () => expect(onGround(SX, SZ)).toBe(false));
  });

  it('the sorceress’s duelling ground lies on it, clear of the entrance shrine’s peace, level, dry, and free but for what the plan puts there (needs the lakes)', () => {
    const D = SORCERESS_DUEL, bad: string[] = [], T0 = P.terrace.floor;
    // (the shrine names its own quiet, the passage and the landing: nobody attacks him in there, and 15 m round it means nothing any more)
    const quiet = L.checkpoints.find((c) => c.id === ENTRANCE_SHRINE.id)!.quiet!, clear = (g: Box3) => Math.min(...quiet.map((q) => apart(g, q)));
    expect(quiet.length, 'the shrine’s quiet').toBeGreaterThan(0);
    expect(clear(D), 'the entrance shrine’s quiet').toBeGreaterThan(0);
    expect(clear(box3(T0.x0 - 1, F, T0.z1 - 1, T0.x1 + 1, F, T0.z1 + 5)), 'THE CONTROL: a ground that begins on the landing').toBe(0);
    for (const [x, z] of grid(D, 0.5)) {
      if (!onGround(x, z)) bad.push(`(${x}, ${z}) is not on the ground`);
      const y = ph.terrainHeight(x, z) - UP;
      if (Math.abs(y - F) > 0.02) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`);
      const w = ph.waterAt(x, z);
      if ((w && w.surfaceY > F + UP) || ph.inZone(box3(x - BODY.radius, F + UP, z - BODY.radius, x + BODY.radius, F + UP + 1.7, z + BODY.radius), 'deepWater')) bad.push(`(${x}, ${z}) is wet`);
    }
    const planned: [readonly P2[], number][] = [[P.rocks, 2], [P.lanterns, 0.8], [P.stones, 1.5], [Object.values(P.trees).flat().map(([x, z]): P2 => [x, z]), 0.1]];
    const strangers = (w: PhysicsWorld) => w.querySolids(box3(D.min.x, F + UP + 0.05, D.min.z, D.max.x, D.max.y + UP, D.max.z)).flatMap((s) => {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2;
      return planned.some(([list, r]) => list.some((q) => Math.hypot(q[0] - x, q[1] - z) <= r)) ? [] : [`#${s.id} ${s.tag} stands in it at (${x.toFixed(1)}, ${z.toFixed(1)})`];
    });
    // THE CONTROL: a post in its middle is found
    const mx = (D.min.x + D.max.x) / 2, mz = (D.min.z + D.max.z) / 2, post: Solid = { id: 990_160, box: box3(mx - 0.2, F + UP, mz - 0.2, mx + 0.2, F + UP + 3, mz + 0.2), material: 'wood', tag: 'control' };
    expect(strangers(new PhysicsWorld({ ...L, solids: [...L.solids, post] })).filter((q) => q.includes('control')).length).toBe(1);
    expect([...bad, ...strangers(ph)].slice(0, 8)).toEqual([]);
  });

  // THE LEAD's THREE CONDITIONS on the doorstep that calls her
  it('the doorstep that calls her lies on the ground, more than 15 m from both shrines, and nobody is called by walking past', () => {
    const C = SORCERESS_CALLED;
    expect(grid(C, 0.25).filter(([x, z]) => !onGround(x, z))).toEqual([]);
    for (const S of [ENTRANCE_SHRINE, COURT_HEAD_SHRINE]) expect(fromPoint(C, S.x, S.z), `shrine ${S.id}`).toBeGreaterThan(15);
    // (no path of the plan comes within 2 m of it, its own width counted)
    for (const path of [P.path, ...P.sidePaths] as readonly (readonly P2[])[]) for (let i = 1; i < path.length; i++) for (let k = 0; k <= 50; k++) {
      const x = path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * k) / 50, z = path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * k) / 50;
      expect(fromPoint(C, x, z) - P.pathWide / 2, `the path at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThanOrEqual(2);
    }
  });

  describe('on the stair inside no archer has a line to him (needs the pagoda)', () => {
    const BOW = 1.35, CHEST = 1.02;
    const sees = (e: Vec3, p: Vec3) => ph.lineOfSight(e, { x: p.x, y: p.y + CHEST, z: p.z });
    const lines = (bows: Vec3[]): string[] => {
      const his: Vec3[] = [], bad: string[] = [];
      for (let dx = -3.1; dx <= 3.3; dx += 0.4) for (const dz of [1.8, 2.67, 3.5]) his.push({ x: MX + dx, y: ph.groundHeight(MX + dx, MZ + dz, 72.9 + UP).y, z: MZ + dz });
      // (they are the stair's treads, not a floor over or under it)
      expect([Math.min(...his.map((p) => p.y)) < 68.6 + UP, Math.max(...his.map((p) => p.y)) > 72.3 + UP]).toEqual([true, true]);
      for (const e of bows) for (const q of his) if (sees(e, q)) bad.push(`${show(e)} sees ${show(q)}`);
      console.log(`FIRE INTO THE PAGODA: ${bad.length} lines of ${bows.length * his.length}`);
      return bad;
    };
    const posts = () => ARCHERS.map((id) => ({ ...at(id), y: at(id).y + UP + BOW }));
    const everywhere = () => ARCHERS_KEEP_TO.flatMap((b) => grid(b, 0.5).map(([x, z]) => ({ x, y: BALCONY + UP + BOW, z })));
    it('from their posts', () => expect(lines(posts())).toEqual([]), T);
    it('from wherever on the balcony they may stand', () => {
      expect(lines(everywhere()).slice(0, 8)).toEqual([]);
      // THE CONTROL: in the upper doorway he is seen
      expect(everywhere().some((e) => sees(e, { x: MX + 5.6, y: BALCONY + UP, z: MZ - 2.3 }))).toBe(true);
    }, T);
    it('and that is why the balcony’s south-east part is left out: from its corner and from beside the door they see him', () => {
      for (const [dx, dz] of [[8.5, -6], [7, -4], [7, -2]]) {
        const p = { x: MX + dx, y: BALCONY, z: MZ + dz };
        expect(ARCHERS_KEEP_TO.some((b) => inside(b, p)), `${show(p)} is left out`).toBe(false);
        expect(lines([{ ...p, y: p.y + UP + BOW }]).length, `${show(p)} sees him`).toBeGreaterThan(0);
      }
    }, T);
  });
  it('nobody waits inside the pagoda unseen: no post in its two rooms, no patrol through them, and none of the eight is hidden', () => {
    const bad: string[] = [], rooms = ROOMS.map((r) => box3(r.min.x, r.min.y + UP, r.min.z, r.max.x, r.max.y + UP, r.max.z));
    for (const e of L.spawns.enemies) {
      const pts = [e.pos, ...(e.patrol ?? [])], ends = e.patrol?.length ? [...pts, e.patrol[0]] : pts;
      for (let i = 0; i < ends.length; i++) {
        const a = ends[i], b = ends[Math.min(i + 1, ends.length - 1)], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
        for (let k = 0; k <= n; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n + 0.05, z: a.z + ((b.z - a.z) * k) / n };
          if (rooms.some((r) => inside(r, p))) { bad.push(`${e.id} at ${show(p)}`); break; }
        }
      }
    }
    expect(bad).toEqual([]);
    for (const p of COURT_POSTS) expect(L.spawns.enemies.find((e) => e.id === p.id)!.ambush, `${p.id}`).toBeUndefined();
  });

  // ------------------------------------------------------------------------------------------------ the real player
  const HOME: P2 = [SX, SZ];
  /** From the entrance shrine, down the terrace's steps, to within a blow of each keeper. The ronin: onto the ice and behind him, for his guard is in front. The
   *  berserker: across the open ground, through his open gate and round him in his yard. The sorceress: by the pagoda's door, up the inner stair, round the
   *  stairwell, out by the upper door and along the wall to where she stands at 45 degrees before him: her nearest archers stand to his right and his left there, out of
   *  his sword's way, for a blow at her must not fell them */
  const TO: Readonly<Record<number, () => P2[]>> = {
    [RONIN]: () => {
      const r = at(RONIN), { yaw } = COURT_POSTS.find((p) => p.id === RONIN)!;
      return ways.find(HOME, [r.x - 1.5 * Math.sin(yaw), r.z - 1.5 * Math.cos(yaw)]);
    },
    [BERSERKER]: () => {
      const b = at(BERSERKER), G = P.berserkerGate;
      return [...ways.find(HOME, [G.x - 3, G.z]), [G.x + 0.8, b.z + 1.5], [b.x + 1, b.z + 1.2]];
    },
    [SORCERESS]: () => [...ways.find(HOME, [MX + 12.5, MZ + 2.67]), [MX - 4.2, MZ + 2.67], [MX - 4.2, MZ - 2.3], [MX + 6.3, MZ - 2.3], [MX + 7, MZ + 5.6]],
  };
  /** the real player at the entrance shrine; `people`: the garden's eight stand at their posts and do nothing */
  const stage = (people: boolean) => {
    // (the leaves of the berserker's gate stand among the moving solids, as the gates' bars do, so that they can be taken out while the player is under way)
    const isLeaf = (s: Solid) => s.tag === COURT.berserker.tag;
    let leaves = L.solids.filter(isLeaf);
    expect(leaves.length, "the leaves of the berserker's gate").toBeGreaterThan(0);
    const M: Level = { ...L, solids: L.solids.filter((s) => !isLeaf(s)), spawns: { ...L.spawns, player: { x: SX, y: TOP + UP, z: SZ }, playerYaw: 0, enemies: people ? L.spawns.enemies : [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), faults: string[] = [], lifts: { released?: number[] }[] = [];
    // (a level without its enemies has gates that wait for nobody: there the gates are left out)
    const gates = people ? new BarredGates(sim, { warn: (m) => void faults.push(m), error: (m) => void faults.push(m) }) : null;
    const moving = () => sim.physics.setDynamicSolids([...(gates?.solids() ?? []), ...leaves]);
    gates?.composeWith(moving);
    moving();
    /** his act, done by hand: the leaves go */
    const openYard = () => { leaves = []; moving(); };
    if (people) {
      components.spawnSome(sim, M, M.spawns.enemies.filter((e) => COURT_POSTS.some((q) => q.id === e.id)));
      for (const a of sim.actors) if (a !== (p as Actor)) a.update = () => {};
    }
    sim.events.on('barredGate', (e) => { if (e.gateId === COURT_GATE.id) lifts.push(e); });
    const step = (yaw: number, forward: boolean, strike = false) => {
      const i = emptyInput();
      if (forward) { i.move = { x: 0, y: 1 }; i.down.forward = true; }
      if (strike) i.pressed.attack = i.down.attack = true;
      i.cameraYaw = yaw;
      i.cameraPos = { x: p.pos.x - 4 * Math.sin(yaw), y: p.pos.y + 2.4, z: p.pos.z - 4 * Math.cos(yaw) };
      i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      sim.step(i, FIXED_DT);
      gates?.step();
    };
    const toward = (x: number, z: number) => yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
    const walk = (way: readonly P2[]) => {
      for (const [x, z] of way) {
        let n = 0;
        for (; n < 1500 && Math.hypot(p.pos.x - x, p.pos.z - z) > 0.4; n++) step(toward(x, z), true);
        expect(n, `held at ${show(p.pos)} before (${x}, ${z})`).toBeLessThan(1500);
      }
    };
    const push = (s: number, yaw: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(yaw, true); };
    const wait = (s: number) => { for (let n = Math.round(s / FIXED_DT); n > 0; n--) step(0, false); };
    const foe = (id: number) => { const a = sim.actors.find((q) => q.id === id); expect(a, `${id} is there`).toBeDefined(); return a!; };
    /** at once, wherever he is */
    const slay = (id: number) => { const a = foe(id); deliverHit(sim.context(emptyInput(), FIXED_DT), a, makeHit(p, a, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true })); };
    /** by his sword: he walks from the entrance to him, strikes until he falls (25 s at most), and walks back to the entrance */
    const fell = (id: number) => {
      if (id === BERSERKER) openYard();
      const way = TO[id]();
      walk(way);
      const a = foe(id);
      const whole = a.hp();
      for (let n = 0; n < 25 / FIXED_DT && a.hp() > 0 && !(id === SORCERESS && a.hp() < whole); n++) step(toward(a.pos.x, a.pos.z), Math.hypot(a.pos.x - p.pos.x, a.pos.z - p.pos.z) >= 1.5, n % 24 === 0);
      // (the sorceress's stand-in, held still for this test, takes one blow and no second: that his sword reaches her is shown, the rest is done for him)
      if (id === SORCERESS && a.hp() > 0) { expect(a.hp(), `${id} under his sword; he stands at ${show(p.pos)}`).toBeLessThan(whole); slay(id); }
      expect(a.hp(), `${id} under his sword; he stands at ${show(p.pos)}`).toBeLessThanOrEqual(0);
      walk([...way].reverse());
    };
    const bar = COURT_GATE.bar[0], mid = { x: (bar.min.x + bar.max.x) / 2, z: (bar.min.z + bar.max.z) / 2 };
    const solid = () => !sim.physics.isFree(box3(mid.x - 0.1, F + UP + 1, mid.z - 0.1, mid.x + 0.1, F + UP + 2, mid.z + 0.1));
    const gate = () => { expect(gates!.isOpen(COURT_GATE.id), 'its bars and its word agree').toBe(!solid()); return gates!.isOpen(COURT_GATE.id) ? 'open' : 'shut'; };
    return { p, time: () => sim.time, walk, push, wait, foe, fell, slay, gate, openYard, lifts, faults };
  };
  /** from the entrance to the middle of the grille, 2 m before the gatehouse */
  const toGate = () => ways.find(HOME, [(P.gate.x0 + P.gate.x1) / 2, P.gate.z - 2]);

  // SKIPPED, THE OLD ORDER OF THE FIGHT: no keeper waits at a post any more until he walks there; the new groups come to him (`gardenGroups.test.ts`)
  describe.skip('on foot from the terrace to each keeper in 40 s at a run, the garden empty (needs the terrace, the lakes, the yard and the pagoda)', () => {
    for (const id of KEEPERS) it(`${id}`, () => {
      const s = stage(false), post = at(id), t0 = s.time();
      expect(Math.abs(s.p.pos.y - UP - TOP), `he starts on the terrace: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
      if (id === BERSERKER) s.openYard();
      // (the last point is where he strikes from: here he goes on to the post itself)
      s.walk(TO[id]());
      s.walk([[post.x, post.z]]);
      console.log(`THE WAY TO ${id}: ${(s.time() - t0).toFixed(1)} s at a run`);
      expect(Math.abs(s.p.pos.y - UP - post.y), `on his floor: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
      expect(s.time() - t0).toBeLessThanOrEqual(40);
    }, T);
    it('THE CONTROL: with the leaves shut nobody gets to the berserker', () => {
      const s = stage(false), G = P.berserkerGate;
      s.walk(ways.find(HOME, [G.x - 3, G.z]));
      s.push(3, Math.PI / 2);
      expect(s.p.pos.x, `he stands before the leaves: he is at ${show(s.p.pos)}`).toBeLessThan(G.x);
    }, T);
    it('and his way to the sorceress leads over the doorstep that calls her', () => {
      const way = TO[SORCERESS](), C = SORCERESS_CALLED, crossed = way.slice(1).some(([x1, z1], i) => {
        const [x0, z0] = way[i];
        for (let k = 0; k <= 100; k++) if (inside(C, { x: x0 + ((x1 - x0) * k) / 100, y: F, z: z0 + ((z1 - z0) * k) / 100 })) return true;
        return false;
      });
      expect(crossed).toBe(true);
    });
  });

  // SKIPPED, THE OLD ORDER OF THE FIGHT: the temple's gate waits for the new battle, not for these three in any order (`gardenGroups.test.ts`)
  describe.skip('the gate: the real player, the eight standing still (needs the terrace, the lakes, the yard and the pagoda)', () => {
    const [a, b, c] = KEEPERS;
    for (const order of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) it(`${order.join(', ')}: shut after two, open after the third, and he walks through to the great stair's head`, () => {
      const s = stage(true);
      expect(s.gate()).toBe('shut');
      s.fell(order[0]);
      s.fell(order[1]);
      s.wait(4);
      expect(s.gate(), `${order[2]} lives`).toBe('shut');
      expect(s.foe(order[2]).hp()).toBeGreaterThan(0);
      s.fell(order[2]);
      s.wait(4);
      expect(s.gate()).toBe('open');
      for (const id of [...ARCHERS, ...WALK]) expect(s.foe(id).hp(), `${id} lives, and it opens all the same`).toBeGreaterThan(0);
      // (opened by their fall: no keeper was let go as lost, and the gate reported nothing)
      expect([s.lifts.length, s.lifts[0]?.released ?? []]).toEqual([1, []]);
      expect(s.faults.filter((m) => m.includes(`barred gate ${COURT_GATE.id}]`))).toEqual([]);
      const S = COURT_HEAD_SHRINE;
      s.walk([...toGate(), [0, P.gate.z + 4], [S.x, S.z]]);
      expect(Math.abs(s.p.pos.y - UP - S.y), `at the shrine: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
    }, T);
    it('THE CONTROL: the five archers fall, no keeper does, and it stays shut', () => {
      const s = stage(true);
      for (const id of [...ARCHERS, ...WALK]) s.slay(id);
      s.wait(4);
      for (const id of [...ARCHERS, ...WALK]) expect(s.foe(id).hp(), `${id}`).toBeLessThanOrEqual(0);
      for (const id of KEEPERS) expect(s.foe(id).hp(), `${id}`).toBeGreaterThan(0);
      expect(s.gate()).toBe('shut');
      s.walk(toGate());
      s.push(3, 0);
      expect(s.p.pos.z, 'he stands before the bars').toBeLessThan(COURT_GATE.bar[0].min.z);
      expect(s.lifts).toEqual([]);
    }, T);
  });
});
