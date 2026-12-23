// THE KEEPERS OF THE TEMPLE's GARDEN, THEIR GROUND AND THEIR GATE (`courtKeepers.ts`), seed 1, the garden and its ground both on for this file's one
// build. Every post has its floor and lies on the one ground; as he comes in he sees all three keepers; the ground keeps clear of the entrance shrine; the real
// player reaches each keeper on foot from there in 40 s, and the grille opens when all three have fallen, in any order, and not before.
// Heights are written as the palace is built; `UP` (`palaceLift`) carries them to the finished level.
// WRITTEN FOR THE JOINED GARDEN: it needs World Terrain's ponds, the bridge, and the pagoda with its door, stair and balcony at the plan's place. Without
// them the tests that say so in brackets are red.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../../core/contract';
import { BarredGates } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { ARCHERS_KEEP_TO, COURT_GATE, COURT_GROUNDS, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, ENTRANCE_SHRINE, GARDEN_GROUND, SORCERESS_CALLED, SORCERESS_DUEL } from './courtKeepers';
import { GARDEN_PLAN as P } from './gardenPlan';
import { palaceLift } from './graph';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
const RONIN = 3080, BERSERKER = 3081, SORCERESS = 3084, KEEPERS = [RONIN, BERSERKER, SORCERESS], ARCHERS = [3085, 3086, 3087];
const BODY = BODY_SIZE.ninja, BALCONY = 72.765;
const F: number = P.floor, [MX, MZ] = P.pagoda, [SX, SZ] = P.shrines.entrance;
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

/** THE WAY ON FOOT over the garden's open floor, found on the built level, so that a rock or a tree that moves in the plan moves the way too: from cell to cell over
 *  dry places with room for a body, clear of whoever stands at a post, then drawn tight. Bridge and floor only: the pagoda's inside is not its business. */
class Ways {
  private static readonly CELL = 0.5;
  private readonly known = new Map<string, number | null>();
  constructor(private readonly ph: PhysicsWorld, private readonly up: number) {}
  /** the floor's height at a place he can walk over, or null */
  private floor(x: number, z: number): number | null {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`, had = this.known.get(key);
    if (had !== undefined) return had;
    const B = P.bounds, r = BODY.radius + 0.2, low = F + this.up;
    let y: number | null = null;
    if (x > B.x0 + r && x < B.x1 - r && z > B.z0 + r && z < B.z1 - r) {
      const g = this.ph.groundHeight(x, z, low + P.bridge.crown + 0.5), w = this.ph.waterAt(x, z);
      const free = this.ph.isFree(box3(x - r, g.y + 0.45, z - r, x + r, g.y + BODY.height, z + r));
      const manned = COURT_POSTS.some((p) => Math.abs(p.at[1] + this.up - g.y) < 2 && Math.hypot(p.at[0] - x, p.at[2] - z) < 1.1);
      if (!g.solid?.slideTop && g.y > low - 0.3 && !(w && w.surfaceY > g.y) && free && !manned) y = g.y;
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
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
    ph = new PhysicsWorld(L);
    UP = palaceLift(L);
    ways = new Ways(ph, UP);
  }, T);
  const roomFor = (x: number, y: number, z: number) => ph.isFree(box3(x - BODY.radius, y + 0.02, z - BODY.radius, x + BODY.radius, y + BODY.height, z + BODY.radius));

  describe('every post has its floor, room for a body, and lies in the garden and on the one ground', () => {
    for (const { id, class: cls } of COURT_POSTS) it(`${id}, ${cls} (needs the bridge, and the pagoda's balcony)`, () => {
      const p = at(id), floor = ph.groundHeight(p.x, p.z, p.y + UP + 0.1).y;
      expect(Math.abs(floor - UP - p.y), `the floor under him, ${(floor - UP).toFixed(3)}`).toBeLessThanOrEqual(0.1);
      expect(roomFor(p.x, floor, p.z), 'room for a body').toBe(true);
      const S = COURT_SPACE;
      expect(inside(box3(S.x0, S.y0, S.z0, S.x1, S.y1, S.z1), p), "in the garden's space").toBe(true);
      expect(GARDEN_GROUND.some((b) => inside(b, p)), 'on the ground').toBe(true);
    });
    it('they are the plan’s six in one group, one company, and three of them the gate’s keepers', () => {
      expect(COURT_POSTS.map((p) => [p.id, p.group])).toEqual([...KEEPERS, ...ARCHERS].map((id) => [id, 530]));
      expect(COURT_GROUNDS.map((c) => c.ids)).toEqual([[...KEEPERS, ...ARCHERS]]);
      expect([COURT_GATE.groups, COURT_GATE.keepers, COURT_GATE.only]).toEqual([[530], true, KEEPERS]);
      expect(at(SORCERESS).y + 1, 'the sorceress a metre over the balcony').toBeLessThan(COURT_SPACE.y1);
      const B = P.bridge, G = P.berserkerGate, r = at(RONIN), b = at(BERSERKER);
      expect([Math.abs(r.x - (B.x0 + B.x1) / 2) < EPS, Math.abs(r.z - (B.z0 + B.z1) / 2) <= 0.5], "the ronin on the bridge's crown").toEqual([true, true]);
      expect([G.x - b.x, b.z], 'the berserker before his gate').toEqual([2.5, G.z]);
    });
    it('the archers’ posts lie where they may stand, and that is the balcony’s floor everywhere (needs the pagoda)', () => {
      for (const id of ARCHERS) expect(ARCHERS_KEEP_TO.some((b) => inside(b, at(id))), `${id}`).toBe(true);
      const bad: string[] = [];
      for (const b of ARCHERS_KEEP_TO) for (const [x, z] of grid(b, 0.5)) { const y = ph.groundHeight(x, z, 73 + UP).y - UP; if (Math.abs(y - BALCONY) > 0.05) bad.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) at ${y.toFixed(3)}`); }
      expect(bad.slice(0, 5)).toEqual([]);
    });
  });

  // (chest and head: the bridge's and the balcony's railings may hide their feet)
  it('the first look: on the first stretch of his way he sees each of the three keepers (needs the pagoda and the bridge)', () => {
    const [a, b, c] = P.path, eyes: Vec3[] = [];
    for (const [p, q] of [[a, b], [b, c]]) for (let i = 0, n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])); i <= n; i++) {
      const x = p[0] + ((q[0] - p[0]) * i) / n, z = p[1] + ((q[1] - p[1]) * i) / n;
      eyes.push({ x, y: ph.groundHeight(x, z, F + UP + 1).y + 1.6, z });
    }
    for (const id of KEEPERS) {
      const p = at(id), from = eyes.find((e) => [1.2, BODY.height].every((u) => ph.lineOfSight(e, { x: p.x, y: p.y + UP + u, z: p.z })));
      console.log(`FIRST LOOK: he sees ${id} ${from ? `from ${show(from)}` : 'from nowhere'}`);
      expect(from, `${id}`).toBeDefined();
    }
  });

  it('the one ground is the whole garden but for the 15 m round the entrance shrine: no hole, no overlap, water, bridge and balcony in it', () => {
    const B = P.bounds, bad: string[] = [];
    // (a strip ends where the circle is widest in it: up to half a metre beyond the circle may be left out, nothing within it is in)
    for (const [x, z] of grid(box3(B.x0, 0, B.z0, B.x1, 0, B.z1), 0.25)) {
      const r = Math.hypot(x - SX, z - SZ), on = onGround(x, z);
      if (r < 15 - 0.001 ? on : r > 15.5 && !on) bad.push(`(${x.toFixed(2)}, ${z.toFixed(2)}), ${r.toFixed(2)} m off, is ${on ? 'on it' : 'left out'}`);
    }
    expect(bad.slice(0, 5)).toEqual([]);
    for (const b of GARDEN_GROUND) expect([b.min.x >= B.x0, b.max.x <= B.x1, b.min.z >= B.z0, b.max.z <= B.z1], `the box from (${b.min.x}, ${b.min.z})`).toEqual([true, true, true, true]);
    const laps = GARDEN_GROUND.flatMap((a, i) => GARDEN_GROUND.slice(i + 1).filter((b) => Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x) > EPS && Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z) > EPS));
    expect(laps).toEqual([]);
    expect([GARDEN_GROUND.every((b) => b.min.y < P.lake.bed), GARDEN_GROUND.every((b) => b.max.y > BALCONY + 1 + BODY.height)]).toEqual([true, true]);
  });

  it('the sorceress’s duelling ground lies on it, 15 m from the entrance shrine, level, dry, and free but for what the plan puts there (needs the ponds)', () => {
    const D = SORCERESS_DUEL, bad: string[] = [];
    expect(fromPoint(D, SX, SZ), 'the entrance shrine').toBeGreaterThanOrEqual(15);
    for (const [x, z] of grid(D, 0.5)) {
      if (!onGround(x, z)) bad.push(`(${x}, ${z}) is not on the ground`);
      const y = ph.terrainHeight(x, z) - UP;
      if (Math.abs(y - F) > 0.02) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`);
      const w = ph.waterAt(x, z);
      if ((w && w.surfaceY > F + UP) || ph.inZone(box3(x - BODY.radius, F + UP, z - BODY.radius, x + BODY.radius, F + UP + 1.7, z + BODY.radius), 'deepWater')) bad.push(`(${x}, ${z}) is wet`);
    }
    const planned: [readonly P2[], number][] = [[P.rocks, 2], [P.lanterns, 0.8], [P.stones, 1.5]];
    for (const s of ph.querySolids(box3(D.min.x, F + UP + 0.05, D.min.z, D.max.x, D.max.y + UP, D.max.z))) {
      const x = (s.box.min.x + s.box.max.x) / 2, z = (s.box.min.z + s.box.max.z) / 2;
      if (!planned.some(([list, r]) => list.some((q) => Math.hypot(q[0] - x, q[1] - z) <= r))) bad.push(`#${s.id} ${s.tag} stands in it at (${x.toFixed(1)}, ${z.toFixed(1)})`);
    }
    expect(bad.slice(0, 8)).toEqual([]);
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
  });
  it('nobody waits inside the pagoda unseen: no post in its two rooms, no patrol through them, and none of the six is hidden', () => {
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
  /** From the entrance shrine to within a blow of each keeper. The ronin: over the bridge and past him, for his guard is in front. The berserker: across the open
   *  ground and round him, between him and his gate. The sorceress: by the pagoda's door, up the inner stair, round the stairwell, out by the upper door and
   *  along the wall, clear of her archers */
  const TO: Readonly<Record<number, () => P2[]>> = {
    [RONIN]: () => {
      const B = P.bridge, r = at(RONIN), side = B.x0 + 0.9;
      return [...ways.find(HOME, [(B.x0 + B.x1) / 2, B.z0 - 1]), [side, r.z - 3], [side, r.z + 1.4]];
    },
    [BERSERKER]: () => {
      const b = at(BERSERKER);
      return [...ways.find(HOME, [b.x - 2.5, b.z]), [b.x - 1.5, b.z + 2], [b.x + 1, b.z + 1.2]];
    },
    [SORCERESS]: () => [...ways.find(HOME, [MX + 12.5, MZ + 2.67]), [MX - 4.2, MZ + 2.67], [MX - 4.2, MZ - 2.3], [MX + 6.3, MZ - 2.3], [MX + 6.4, MZ + 6.2]],
  };
  /** the real player at the entrance shrine; `six`: the garden's people stand at their posts and do nothing */
  const stage = (six: boolean) => {
    const M: Level = { ...L, spawns: { ...L.spawns, player: { x: SX, y: F + UP, z: SZ }, playerYaw: 0, enemies: six ? L.spawns.enemies : [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), faults: string[] = [], lifts: { released?: number[] }[] = [];
    // (a level without its enemies has gates that wait for nobody: there the gates are left out)
    const gates = six ? new BarredGates(sim, { warn: (m) => void faults.push(m), error: (m) => void faults.push(m) }) : null;
    if (six) {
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
    return { p, time: () => sim.time, walk, push, wait, foe, fell, slay, gate, lifts, faults };
  };
  /** from the entrance to the middle of the grille, 2 m before the gatehouse */
  const toGate = () => ways.find(HOME, [(P.gate.x0 + P.gate.x1) / 2, P.gate.z - 2]);

  describe('on foot from the entrance to each keeper in 40 s at a run, the garden empty (needs the ponds, the bridge and the pagoda)', () => {
    for (const id of KEEPERS) it(`${id}`, () => {
      const s = stage(false), post = at(id), t0 = s.time();
      // (the last point is where he strikes from: here he goes on to the post itself)
      s.walk(TO[id]());
      s.walk([[post.x, post.z]]);
      console.log(`THE WAY TO ${id}: ${(s.time() - t0).toFixed(1)} s at a run`);
      expect(Math.abs(s.p.pos.y - UP - post.y), `on his floor: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
      expect(s.time() - t0).toBeLessThanOrEqual(40);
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

  describe('the gate: the real player, the six standing still (needs the ponds, the bridge and the pagoda)', () => {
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
      for (const id of ARCHERS) expect(s.foe(id).hp(), `${id} need not fall`).toBeGreaterThan(0);
      // (opened by their fall: no keeper was let go as lost, and the gate reported nothing)
      expect([s.lifts.length, s.lifts[0]?.released ?? []]).toEqual([1, []]);
      expect(s.faults.filter((m) => m.includes(`barred gate ${COURT_GATE.id}]`))).toEqual([]);
      const S = COURT_HEAD_SHRINE;
      s.walk([...toGate(), [0, P.gate.z + 4], [S.x, S.z]]);
      expect(Math.abs(s.p.pos.y - UP - S.y), `at the shrine: he is at ${show(s.p.pos)}`).toBeLessThan(0.2);
    }, T);
    it('THE CONTROL: the three archers fall, no keeper does, and it stays shut', () => {
      const s = stage(true);
      for (const id of ARCHERS) s.slay(id);
      s.wait(4);
      for (const id of ARCHERS) expect(s.foe(id).hp(), `${id}`).toBeLessThanOrEqual(0);
      for (const id of KEEPERS) expect(s.foe(id).hp(), `${id}`).toBeGreaterThan(0);
      expect(s.gate()).toBe('shut');
      s.walk(toGate());
      s.push(3, 0);
      expect(s.p.pos.z, 'he stands before the bars').toBeLessThan(COURT_GATE.bar[0].min.z);
      expect(s.lifts).toEqual([]);
    }, T);
  });
});
