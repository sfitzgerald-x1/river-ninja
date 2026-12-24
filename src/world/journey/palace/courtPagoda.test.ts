// THE PAGODA IN THE MIDDLE OF THE TEMPLE's GARDEN (`courtPagoda.ts`), seed 1, garden, ground and the hall before the lane switched on for this file's one build only. Main's shape with a
// way up inside: eight pieces are main's as they were; door, stair, stairwell and balcony are open enough for him, his camera and whoever follows him; the
// railing is closed all round; nothing up there holds him; nothing stands near it, and he walks all the way round it. ITS DOOR is shut in the level as it is
// built (spring, summer, winter): the rows inside it take the two leaves and the balcony's shutters out, as autumn does, and one row holds that nobody gets in while they stand.
// EVERY PLACE is counted from the pagoda's middle or read from `GARDEN_PLAN`; heights are the ones it was built at, plus `palaceLift`. Written for the JOINED
// garden: where the old court's platform and stairs still stand in its place, most of this is red.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type EnemySpawn, type InputState, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { enclosed } from '../../../mechanics/player/enclosure';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { pagodaRoofs } from '../../slideTop';
import { ARROW_WALK } from './arrowWalk';
import { COURT_POSTS } from './courtKeepers';
import { PAGODA, pagodaAt } from './courtPagoda';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { LADDER } from './kit';
import { TEMPLE_COURT_OF, TEMPLE_COURT_ON, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000, EPS = 1e-6;
/** the garden's floor, the underside of the balcony's floor, and its top, as built: `beforeAll` adds the finished level's lift */
let lift = 0, LOW = 68, UNDER = 72.272, TOP = 72.765;
const A = pagodaAt(), B = A.balcony, S = A.stair, D = A.upperDoor, Q = PAGODA.rail;
/** outer faces of the two rooms (main's storeys, moved), and the stair's north side: the upper room's north wall */
const G = { x0: A.x - 5.92, x1: A.x + 5.92, z0: A.z - 4.854, z1: A.z + 4.854 }, U = { x0: A.x - 5.176, x1: A.x + 5.176, z0: A.z - 4.244, z1: A.z + 4.244 }, NORTH = A.z + 3.944;
type P2 = [number, number];
type P3 = [number, number, number];
/** a place counted from the pagoda's middle */
const rel = (x: number, z: number): P2 => [A.x + x, A.z + z];
/** the posts on the balcony, from its middle: three archers, and the sorceress */
const posted = (id: number): P2 => { const [x, , z] = COURT_POSTS.find((p) => p.id === id)!.at; return [x, z]; };
const ARCHERS: readonly P2[] = [3085, 3086, 3087].map(posted), SHE: P2 = posted(3084);
/** the main path every half metre; `WAY`: from z 852 to the gate, what the balcony commands */
const PATH: P2[] = GARDEN_PLAN.path.flatMap(([x, z], i, all): P2[] => {
  if (i === all.length - 1) return [[x, z]];
  const [x1, z1] = all[i + 1], n = Math.max(1, Math.round(Math.hypot(x1 - x, z1 - z) / 0.5));
  return Array.from({ length: n }, (_, k): P2 => [x + ((x1 - x) * k) / n, z + ((z1 - z) * k) / n]);
});
const WAY = PATH.slice(PATH.findIndex(([, z]) => z >= 852));
/** where the path passes `d` m before the lower door's face */
const before = (d: number): P2 => WAY.reduce((a, b) => (Math.abs(b[0] - G.x1 - d) < Math.abs(a[0] - G.x1 - d) ? b : a));
type Pace = 'sneak' | 'run' | 'sprint';
type Foe = Actor & { groupId: number; notice(ctx: unknown, at: Vec3, reason: string): void };

const f2 = (v: number) => v.toFixed(2), at3 = (p: Vec3) => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;
const show = (s: Solid) => `#${s.id} ${s.tag} (${f2(s.box.min.x)}, ${f2(s.box.min.y)}, ${f2(s.box.min.z)}) … (${f2(s.box.max.x)}, ${f2(s.box.max.y)}, ${f2(s.box.max.z)})`;
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS;
const onBalcony = (p: Vec3) => p.y > TOP - 0.1 && p.x > B.x0 && p.x < B.x1 && p.z > B.z0 && p.z < B.z1 && !(p.x > U.x0 && p.x < U.x1 && p.z > U.z0 && p.z < U.z1);

describe("the pagoda in the temple's garden (seed 1)", () => {
  let L: Level, shut: Level, off: Level, C: TempleCourtBuilt, ph: PhysicsWorld, near: Solid[], mine: Solid[];
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    try {
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
      shut = buildJourney(1);
      L = { ...shut, solids: shut.solids.filter((s) => s.tag !== PAGODA.door.tag && s.tag !== PAGODA.shutter.tag) };
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = false;
      off = buildJourney(1);
    } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    C = TEMPLE_COURT_OF.get(shut)!;
    lift = palaceLift(L);
    [LOW, UNDER, TOP] = [LOW + lift, UNDER + lift, TOP + lift];
    ph = new PhysicsWorld(L);
    near = L.solids.filter((s) => s.box.max.x > A.x - 20 && s.box.min.x < A.x + 20 && s.box.max.z > A.z - 20 && s.box.min.z < A.z + 20);
    mine = L.solids.filter((s) => s.tag === 'pagoda' || s.tag?.startsWith('pagoda-'));
  }, T);
  const tagged = (tag: string) => mine.filter((s) => s.tag === tag);
  /** the lowest underside over a place, from just over `y` */
  const ceiling = (x: number, y: number, z: number) => Math.min(Infinity, ...near.filter((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.max.y > y + 0.01).map((s) => s.box.min.y));

  // ------------------------------------------------------------------------------------------------ the building
  it("eight pieces are main's, moved, and only the storey on the second roof has a collar; the outer faces of both rooms are main's too", () => {
    const was = off.solids.filter((s) => s.tag === 'pagoda').sort((p, q) => p.box.min.y - q.box.min.y), now = tagged('pagoda').sort((p, q) => p.box.min.y - q.box.min.y), O = pagodaRoofs(off)[0].box;
    expect([was.length, now.length]).toEqual([11, 8]);
    expect(now.map((s) => [s.id, s.material])).toEqual(was.slice(3).map((s) => [s.id, s.material]));
    const d = { x: A.x - (O.min.x + O.max.x) / 2, y: 0, z: A.z - (O.min.z + O.max.z) / 2 }, bad: string[] = [];
    const same = (what: string, a: Solid['box'], m: Solid['box'], collar: number) => {
      for (const e of ['min', 'max'] as const) for (const k of ['x', 'y', 'z'] as const) if (Math.abs(a[e][k] - m[e][k] - d[k] - (k === 'y' ? 0 : e === 'min' ? -collar : collar)) > 0.002) bad.push(`${what}: its ${e}.${k}`);
    };
    // (was: storey, roof, storey, second roof, the storey that stands on it)
    now.forEach((s, i) => same(show(s), s.box, was[i + 3].box, i === 1 ? PAGODA.collar : 0));
    const round = (from: number, to: number) => {
      const w = tagged('pagoda-wall').filter((s) => s.box.max.y > from + 0.1 && s.box.min.y < to - 0.1), of = (k: 'x' | 'y' | 'z', e: 'min' | 'max') => Math[e](...w.map((s) => s.box[e][k]));
      // (two walls run through both rooms or through the floor: each room up to its own ceiling, or from its own floor)
      return box3(of('x', 'min'), from === TOP ? Math.max(TOP, of('y', 'min')) : of('y', 'min'), of('z', 'min'), of('x', 'max'), from === LOW ? Math.min(UNDER, of('y', 'max')) : of('y', 'max'), of('z', 'max'));
    };
    same('the lower room', round(LOW, UNDER), was[0].box, 0);
    same('the upper room', round(TOP, 77.3 + lift), was[2].box, 0);
    // (the biggest piece of each of the three keeps its id)
    for (const [i, tag] of [[0, 'pagoda-wall'], [1, 'pagoda-floor'], [2, 'pagoda-wall']] as const) expect(L.solids.find((s) => s.id === was[i].id)?.tag, `main's piece ${i}`).toBe(tag);
    expect(bad).toEqual([]);
  });

  it('the balcony, out to its outline, and both floors shed nobody and are level; every roof above and every rail sheds', () => {
    expect(tagged('pagoda-floor').filter((s) => s.slideTop || Math.abs(s.box.max.y - TOP) > 0.002).map(show)).toEqual([]);
    expect(tagged('pagoda').filter((s) => s.material === 'roof').map((s) => s.slideTop)).toEqual([true, true, true, true, true]);
    expect(tagged('pagoda-rail').filter((s) => !s.slideTop).map(show)).toEqual([]);
    const bad: string[] = [];
    for (let x = G.x0 + 0.35; x < S.x0; x += 0.25) for (let z = G.z0 + 0.35; z < S.z0; z += 0.25) { const g = ph.groundHeight(x, z, LOW + 1); if (Math.abs(g.y - LOW) > 0.02 || g.solid?.slideTop) bad.push(`the lower room's floor at (${f2(x)}, ${f2(z)}): ${f2(g.y)}`); }
    for (let x = B.x0 + 0.05; x < B.x1; x += 0.25) for (let z = B.z0 + 0.05; z < B.z1; z += 0.25) {
      if (x > S.x0 - 0.01 && x < U.x1 && z > S.z0 - 0.2 && z < U.z1) continue; // (the stairwell and its rail)
      if (x > U.x0 && x < U.x1 && z > NORTH && z < U.z1) continue; // (the wall north of it runs through both storeys: no floor under it)
      const g = ph.groundHeight(x, z, TOP + 0.05);
      if (Math.abs(g.y - TOP) > 0.002 || g.solid?.slideTop) bad.push(`the upper floor at (${f2(x)}, ${f2(z)}): ${f2(g.y)}`);
    }
    expect(bad).toEqual([]);
  });

  it('room for the camera: 3.5 m between the upper room and the railing on every side, 4.5 m of height over the balcony', () => {
    const clear = { west: U.x0 - (B.x0 + Q.thick), east: B.x1 - Q.thick - U.x1, south: U.z0 - (B.z0 + Q.thick), north: B.z1 - Q.thick - U.z1 }, bad: string[] = [];
    for (const [side, m] of Object.entries(clear)) if (m < 3.5) bad.push(`${side}: ${f2(m)} m`);
    for (let x = B.x0 + Q.thick + 0.1; x < B.x1 - Q.thick; x += 0.25) for (let z = B.z0 + Q.thick + 0.1; z < B.z1 - Q.thick; z += 0.25) {
      if (x > U.x0 && x < U.x1 && z > U.z0 && z < U.z1) continue;
      const y = ceiling(x, TOP, z);
      if (y < TOP + 4.5) bad.push(`(${f2(x)}, ${f2(z)}): ${f2(y - TOP)} m high`);
    }
    expect(bad).toEqual([]);
  });

  it('the stair: 17 risers of at most 0.3 m, 3.4 m clear over every tread; both doors 2.5 m wide and 3 m high', () => {
    const f = C.stairs.find((q) => q.name === 'pagoda stair')!, bad: string[] = [];
    expect([f.steps.length, f.steps.every((s) => s.tag === 'pagoda-stair' && !s.slideTop)]).toEqual([17, true]);
    const tops = f.steps.map((s) => s.box.max.y).sort((p, q) => p - q);
    [LOW, ...tops].forEach((y, i, all) => { if (i && y - all[i - 1] > 0.3 + EPS) bad.push(`a riser of ${(y - all[i - 1]).toFixed(3)} m to ${f2(y)}`); });
    expect(tops[tops.length - 1]).toBeCloseTo(TOP, 3);
    for (let x = S.x0 + 0.05; x < S.x1; x += 0.1) for (let z = S.z0 + 0.05; z < NORTH; z += 0.2) {
      const tread = ph.groundHeight(x, z, TOP + 0.05).y, y = ceiling(x, tread, z);
      if (y < tread + 3.4) bad.push(`over the tread at (${f2(x)}, ${f2(tread)}, ${f2(z)}): ${f2(y - tread)} m`);
    }
    for (const [what, x0, x1, y, z0, z1] of [['lower door', G.x1 - PAGODA.wall, G.x1, LOW, S.z0, NORTH], ['upper door', U.x1 - PAGODA.wall, U.x1, TOP, D.z0, D.z1]] as const) {
      if (z1 - z0 < 2.5) bad.push(`the ${what} is ${f2(z1 - z0)} m wide`);
      if (!ph.isFree(box3(x0, y + 0.01, z0 + 0.01, x1, y + 2.99, z1 - 0.01))) bad.push(`the ${what} is not free`);
    }
    expect(bad).toEqual([]);
  });

  it('no gap of 0.5 to 1 m anywhere, and no two pieces overlap but the steps of the stair', () => {
    const bad: string[] = [], steps = new Set(tagged('pagoda-stair'));
    // (a gap counts where its middle is open and both sides stand more than a step over the floor there, as in `templeCourt.test.ts`)
    for (const a of mine) for (const b of near) {
      if (a === b) continue;
      const over = (k: 'x' | 'y' | 'z') => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]);
      if (!(steps.has(a) && steps.has(b)) && over('x') > 0.002 && over('y') > 0.002 && over('z') > 0.002) bad.push(`overlap: ${show(a)} — ${show(b)}`);
      for (const [n, w] of [['x', 'z'], ['z', 'x']] as const) {
        const gap = -over(n);
        if (gap < 0.5 - EPS || gap >= 1 - EPS || over(w) <= 0.02 || over('y') <= 0.02) continue;
        const m = (Math.min(a.box.max[n], b.box.max[n]) + Math.max(a.box.min[n], b.box.min[n])) / 2, y0 = Math.max(a.box.min.y, b.box.min.y), y1 = Math.min(a.box.max.y, b.box.max.y);
        let open = false;
        for (let o = Math.max(a.box.min[w], b.box.min[w]) + 0.01; o < Math.min(a.box.max[w], b.box.max[w]) && !open; o += 0.25) for (let y = y0 + 0.01; y < y1 && !open; y += 0.25) {
          const x = n === 'x' ? m : o, z = n === 'x' ? o : m;
          open = ph.terrainHeight(x, z) < y && !near.some((s) => holds(s, x, y, z)) && y1 - ph.groundHeight(x, z, y).y > 0.3 + EPS;
        }
        if (open) bad.push(`${f2(gap)} m along ${n}: ${show(a)} — ${show(b)}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('the railing is closed all round, and between sill and handrail nothing is solid but the posts', () => {
    const q = Q.thick / 2, bad: string[] = [], solid = (x: number, h: number, z: number) => near.some((s) => holds(s, x, TOP + h, z));
    const posts = [B.x0, B.x1 - Q.thick].flatMap((x) => [B.z0, B.z1 - Q.thick].map((z) => [x, z]));
    const edge = (x: number, z: number) => {
      const post = posts.some(([a, c]) => x >= a && x <= a + Q.thick && z >= c && z <= c + Q.thick), want = [true, post, true];
      [Q.sill / 2, (Q.sill + Q.hand[0]) / 2, (Q.hand[0] + Q.hand[1]) / 2].forEach((h, i) => { if (solid(x, h, z) !== want[i]) bad.push(`(${f2(x)}, ${f2(z)}), ${f2(h)} m up: ${want[i] ? 'open' : 'closed'}`); });
      // (to the sky: nothing over the railing)
      if (ceiling(x, TOP + 1.7, z) < Infinity) bad.push(`(${f2(x)}, ${f2(z)}): roofed over`);
    };
    for (let x = B.x0 + 0.05; x < B.x1; x += 0.1) { edge(x, B.z0 + q); edge(x, B.z1 - q); }
    for (let z = B.z0 + 0.05; z < B.z1; z += 0.1) { edge(B.x0 + q, z); edge(B.x1 - q, z); }
    expect(bad).toEqual([]);
  });

  it('every place on the balcony is at least 39 m from the inner wall', () => expect(GARDEN_PLAN.bounds.z1 - Math.max(...tagged('pagoda-floor').map((s) => s.box.max.z))).toBeGreaterThanOrEqual(39 - EPS));

  it('free on every side: nothing within 3 m of the balcony’s outline, nothing but its own walls on the ground under it, and that ground level', () => {
    const f = PAGODA.free, bad: string[] = [], own = new Set(mine);
    expect(f).toBeGreaterThanOrEqual(3);
    const close = (list: readonly Solid[]) => list.filter((s) => !own.has(s) && s.box.max.y > LOW + 0.05 && s.box.max.x > B.x0 - f + EPS && s.box.min.x < B.x1 + f - EPS && s.box.max.z > B.z0 - f + EPS && s.box.min.z < B.z1 + f - EPS);
    bad.push(...close(L.solids).map(show));
    // THE CONTROL: one of the two blocks he could leap up by (gone since 24 Dec) is found
    expect(close([{ id: 990_010, box: box3(B.x0 - 1.2, LOW, B.z0 + 11, B.x0, LOW + 2.6, B.z0 + 12.4), material: 'stone', tag: 'control' }]).length, 'the control').toBe(1);
    for (const s of mine) if (s.box.min.y < UNDER - 0.01 && (s.box.min.x < G.x0 - 0.002 || s.box.max.x > G.x1 + 0.002 || s.box.min.z < G.z0 - 0.002 || s.box.max.z > G.z1 + 0.002)) bad.push(`outside its walls: ${show(s)}`);
    // (what is only drawn stands in his picture all the same)
    for (const d of L.decor) if (d.kind !== 'pagoda' && d.kind !== 'mist' && d.pos.x > B.x0 - f + EPS && d.pos.x < B.x1 + f - EPS && d.pos.z > B.z0 - f + EPS && d.pos.z < B.z1 + f - EPS) bad.push(`drawn: #${d.id} ${d.kind} ${at3(d.pos)}`);
    for (let x = B.x0 - f; x <= B.x1 + f; x += 0.5) for (let z = B.z0 - f; z <= B.z1 + f; z += 0.5) if (Math.abs(ph.terrainHeight(x, z) - LOW) > 0.02) bad.push(`the ground at (${f2(x)}, ${f2(z)}): ${f2(ph.terrainHeight(x, z))}`);
    expect(bad).toEqual([]);
  });

  // ------------------------------------------------------------------------------------------------ what is seen
  // SKIPPED, THE OLD ORDER OF THE FIGHT: the four stood up there from the start and shot at whoever came along the path to the gate. Now they come with autumn's group and
  // fight on autumn's ground (`GARDEN_PLAN.grounds`), and the way to the gate is walked when all have fallen. Their places are in `gardenGroups.test.ts`
  it.skip('what the three archers and the sorceress see of the path from z 852 to the gate, and of the open ground, at most 40 m off', () => {
    const blind: string[] = [];
    /** `up`: she floats a metre over the balcony. The bow is half an arm before the body */
    const sees = (who: string, [x, z]: P2, to: P2, up: number): boolean => {
      const l = Math.hypot(to[0] - x, to[1] - z), bow = { x: x + ((to[0] - x) / l) * 0.6, y: TOP + 1.35 + up, z: z + ((to[1] - z) / l) * 0.6 };
      // (from over the bridge's crown: on the bridge he stands on it, not on the lake's bed)
      const chest = { x: to[0], y: ph.groundHeight(to[0], to[1], LOW + GARDEN_PLAN.bridge.crown + 0.3).y + 1.02, z: to[1] };
      const far = Math.hypot(chest.x - bow.x, chest.y - bow.y, chest.z - bow.z) > 40, hit = far ? null : ph.raycast(bow, chest);
      if (who && (far || hit)) blind.push(`${who} to (${f2(to[0])}, ${f2(to[1])}): ${far ? 'too far' : hit!.solid ? show(hit!.solid) : 'the ground'}`);
      return !far && !hit;
    };
    /** `one` … `four`: of the four together, she among them; `archer`: at least one of the three; `dark`: the longest row of places one after the other that none of the
     *  four sees */
    const shares = (places: readonly P2[], tell: boolean, archers: readonly P2[] = ARCHERS, she: P2 = SHE) => {
      const bows = places.map((p) => archers.filter((a, i) => sees(tell ? `archer ${i + 1}` : '', a, p, 0)).length), hers = places.map((p) => sees(tell ? 'she' : '', she, p, 1));
      const all = bows.map((k, i) => k + (hers[i] ? 1 : 0)), of = (hit: readonly unknown[]) => (100 * hit.length) / places.length, least = (k: number) => of(all.filter((v) => v >= k));
      let dark = 0, run = 0;
      for (const v of all) { run = v ? 0 : run + 1; dark = Math.max(dark, run); }
      return { one: least(1), two: least(2), three: least(3), four: least(4), archer: of(bows.filter((k) => k >= 1)), she: of(hers.filter(Boolean)), dark };
    };
    const O = GARDEN_PLAN.open, open: P2[] = [];
    // (where a cover rock or anything else stands he cannot be)
    for (let x = O.x0 + 0.5; x < O.x1; x++) for (let z = O.z0 + 0.5; z < O.z1; z++) if (ph.isFree(box3(x - 0.35, LOW + 0.35, z - 0.35, x + 0.35, LOW + 1.7, z + 0.35))) open.push([x, z]);
    const path = shares(WAY, true), ground = shares(open, false);
    const say = (s: typeof path) => `one of the four ${f2(s.one)}, two ${f2(s.two)}, three ${f2(s.three)}, all ${f2(s.four)}, an archer ${f2(s.archer)}, the sorceress ${f2(s.she)} %; at most ${s.dark} places on end seen by none`;
    console.log(`SEEN of the path (${WAY.length} places): ${say(path)}\nSEEN of the open ground (${open.length} places): ${say(ground)}\n  not, on the path: ${blind.join('\n  ')}`);
    expect(open.length).toBeGreaterThan(500);
    // (THE LEAD: at least three of the four on most of the path, and nowhere all of them blind for long. Calculated for these posts: one of the four 100 %, two 94.3,
    // three 70.7, an archer 95.1, the sorceress 99.2, no place unseen. Each bar lies just under its number; the places are half a metre apart)
    expect.soft(path.three, 'three of the four').toBeGreaterThanOrEqual(70);
    expect.soft(path.two, 'two of the four').toBeGreaterThanOrEqual(94);
    expect.soft(path.archer, 'an archer').toBeGreaterThanOrEqual(95);
    expect.soft(path.she, 'the sorceress').toBeGreaterThanOrEqual(98);
    expect.soft(path.dark, 'places on end, a metre at most').toBeLessThanOrEqual(2);
    // THE CONTROL: the same four on the balcony's other side
    const mirrored = ([x, z]: P2): P2 => [2 * A.x - x, z], behind = shares(WAY, false, ARCHERS.map(mirrored), mirrored(SHE));
    expect([behind.three < 70, behind.dark > 2], `from the west side: ${say(behind)}`).toEqual([true, true]);
  });

  it('from every half metre of the path before the door, from z 852 on, he sees at least 90 % of the lower door’s opening', () => {
    // (to 2 m before its face: from there on the path runs past the pagoda's corner, behind the door's plane)
    const from = WAY.slice(0, WAY.findIndex(([x]) => x < G.x1 + 2));
    expect(from.length).toBeGreaterThan(20);
    const hidden = (w: PhysicsWorld): string[] => from.flatMap(([x, z]) => {
      const eye = { x, y: w.groundHeight(x, z, LOW + 1).y + 1.55, z }, by = new Set<string>();
      let free = 0, n = 0;
      for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
        const hit = w.raycast(eye, { x: G.x1 + 0.01, y: LOW + 0.05 + ((PAGODA.door.head + lift - LOW - 0.1) * (i + 0.5)) / 12, z: S.z0 + ((NORTH - S.z0) * (j + 0.5)) / 12 });
        n++;
        if (hit) by.add(hit.solid ? show(hit.solid) : 'the ground'); else free++;
      }
      return free / n < 0.9 ? [`from (${f2(x)}, ${f2(z)}): ${f2((100 * free) / n)} %, behind ${[...by].join(' and ')}`] : [];
    });
    // THE CONTROL: a screen right before the door, a metre wider on either side, hides it from every one of these places
    const screen: Solid = { id: 990_011, box: box3(G.x1 + 0.05, LOW, S.z0 - 1, G.x1 + 0.1, LOW + 6, NORTH + 1), material: 'wood', tag: 'control' };
    expect(hidden(new PhysicsWorld({ ...L, solids: [...L.solids, screen] })).length, 'the control').toBe(from.length);
    expect(hidden(ph)).toEqual([]);
  });

  // ------------------------------------------------------------------------------------------------ the real player
  /** THE TWO WHO FOLLOW HIM, posted here and not by the garrison's lists: an archer on the balcony, a red on the ground before the pagoda */
  const FOES: Record<number, () => EnemySpawn> = {
    3082: () => ({ id: 3082, leg: 4, kind: 'ninja', class: 'blade', groupId: 531, pos: { x: A.x + 16.5, y: LOW, z: A.z + 12 }, yaw: -Math.PI / 2 }),
    3085: () => ({ id: 3085, leg: 4, kind: 'ninja', class: 'archer', groupId: 530, pos: { x: ARCHERS[0][0], y: TOP, z: ARCHERS[0][1] }, yaw: Math.PI / 2 }),
  };
  const world = (from: P3, yaw: number, foes: number[] = []) => {
    const M: Level = { ...L, spawns: { ...L.spawns, player: { x: from[0], y: ph.groundHeight(from[0], from[2], from[1] + 0.3).y, z: from[2] }, playerYaw: yaw, enemies: [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M);
    components.spawnSome(sim, M, foes.map((id) => FOES[id]()));
    return { sim, p, foes: sim.actors.filter((a) => foes.includes(a.id)) as Foe[] };
  };
  type World = ReturnType<typeof world>;
  const toward = (p: Vec3, x: number, z: number, pace: Pace): InputState => {
    const i = emptyInput(), y = yawOf({ x: x - p.x, y: 0, z: z - p.z });
    i.move = { x: 0, y: 1 };
    i.down.forward = true;
    if (pace !== 'run') i.down[pace] = true;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 4 * Math.sin(y), y: p.y + 2.4, z: p.z - 4 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  /** the stick toward one point after the other, never a jump; what held him, or '' */
  const walks = (w: World, pts: readonly P2[], pace: Pace, each?: () => void): string => {
    for (const [x, z] of pts) {
      let n = 0;
      for (; n < 1200 && Math.hypot(w.p.pos.x - x, w.p.pos.z - z) > 0.4; n++) { w.sim.step(toward(w.p.pos, x, z, pace), FIXED_DT); each?.(); }
      if (n >= 1200) return `held at ${at3(w.p.pos)} before (${x}, ${z})`;
    }
    return '';
  };
  const goes = (from: P3, pts: readonly P2[], pace: Pace, each?: (w: World) => void) => {
    const w = world(from, yawOf({ x: pts[0][0] - from[0], y: 0, z: pts[0][1] - from[2] }));
    let returned = 0;
    w.sim.events.on('playerReturned', () => void returned++);
    const held = walks(w, pts, pace, () => each?.(w));
    return { w, why: held || (returned ? `put back ${returned} times` : '') };
  };
  /** through the door, up, round the stairwell's rail and out by the upper door; `o`: to one side of the stair */
  const UP = (o: number): P2[] => [rel(7.1, 2.67 + o), rel(-4, 2.67 + o * 0.5), rel(-4, 0), rel(3.9, -2.3), rel(7.3, -2.3)];
  const DOWN = (o: number): P2[] => [rel(3.9, -2.3), rel(-4, 0), rel(-4, 2.67 + o * 0.5), rel(7.1, 2.67 + o), before(9)];

  it('THE SHUTTERS SHUT, as the level is built: a box round the balcony from under its floor to main’s eave, without a hole or a sill, its top higher than anybody gets', () => {
    const q = shut.solids.filter((s) => s.tag === PAGODA.shutter.tag).map((s) => s.box), t = PAGODA.shutter.thick, eave = shut.solids.filter((s) => s.tag === 'pagoda').map((s) => s.box).sort((a, b) => a.min.y - b.min.y)[0];
    expect(q.length).toBe(8);
    const holes = (boxes: readonly Solid['box'][]): string[] => {
      const covered = (x: number, y: number, z: number) => boxes.some((b) => x > b.min.x - EPS && x < b.max.x + EPS && y > b.min.y - EPS && y < b.max.y + EPS && z > b.min.z - EPS && z < b.max.z + EPS), out: string[] = [];
      const ask = (x: number, y: number, z: number) => { if (!covered(x, y, z)) out.push(`(${f2(x)}, ${f2(y)}, ${f2(z)})`); };
      for (let y = UNDER + 0.05; y < eave.min.y; y += 0.25) {
        for (let x = B.x0 - t / 2; x < B.x1 + t; x += 0.1) for (const z of [B.z0 - t / 2, B.z1 + t / 2]) ask(x, y, z);
        for (let z = B.z0 - t / 2; z < B.z1 + t; z += 0.1) for (const x of [B.x0 - t / 2, B.x1 + t / 2]) ask(x, y, z);
      }
      for (let x = B.x0; x <= B.x1; x += 0.1) for (let z = B.z0; z <= B.z1; z += 0.1) if (x < eave.min.x || x > eave.max.x || z < eave.min.z || z > eave.max.z) ask(x, eave.min.y - t / 2, z);
      return out;
    };
    expect(holes(q)).toEqual([]);
    for (let i = 0; i < q.length; i++) expect(holes(q.filter((_, k) => k !== i)).length, `the control: without piece ${i} it is open`).toBeGreaterThan(0);
    for (const b of q) expect(Math.abs(b.max.y - eave.min.y), 'as high as the eave’s underside').toBeLessThan(0.002);
    for (const b of q.slice(0, 4)) expect(Math.abs(b.min.y - UNDER), 'from the floor’s underside').toBeLessThan(0.002);
    // (flown on 02ee480d, 24 Dec, every summer ability, 5,000 tries: the highest was 6.80 m over the garden)
    expect(eave.min.y - LOW).toBeGreaterThan(6.8 + 2.5);
  });

  it('THE DOOR SHUT, as the level is built: two leaves that fill it, flush with the wall outside, and in 10 s of pressing at it nobody is inside', () => {
    const q = shut.solids.filter((s) => s.tag === PAGODA.door.tag).map((s) => s.box).sort((a, b) => a.min.z - b.min.z), head = PAGODA.door.head + lift;
    expect(q.length).toBe(2);
    for (const b of q) expect([b.min.x, b.max.x, b.max.y].map((v) => +v.toFixed(3))).toEqual([G.x1 - PAGODA.wall, G.x1, head].map((v) => +v.toFixed(3)));
    for (const [v, w] of [[q[0].min.z, S.z0], [q[0].max.z, q[1].min.z], [q[1].max.z, NORTH]]) expect(Math.abs(v - w)).toBeLessThan(0.002);
    expect(Math.max(...q.map((b) => b.min.y))).toBeLessThanOrEqual(LOW);
    /** how deep he came behind the wall's outer face, running at the door and leaping all the while */
    const presses = (level: Level, z: number, pace: Pace): number => {
      const M: Level = { ...level, spawns: { ...level.spawns, player: { x: G.x1 + 3, y: LOW, z }, playerYaw: -Math.PI / 2, enemies: [] } }, sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M);
      let deep = -Infinity;
      for (let k = 0; k < 600; k++) { const i = toward(p.pos, A.x, z, pace); if (k % 45 === 20) i.pressed.jump = i.down.jump = true; sim.step(i, FIXED_DT); if (p.pos.y < UNDER) deep = Math.max(deep, G.x1 - p.pos.x); }
      return deep;
    };
    const zs = [S.z0 + 0.4, (S.z0 + NORTH) / 2, NORTH - 0.4], bad: string[] = [];
    for (const z of zs) for (const pace of ['sneak', 'run', 'sprint'] as Pace[]) { const d = presses(shut, z, pace); if (d > 0) bad.push(`z ${f2(z)}, ${pace}: ${f2(d)} m inside`); }
    expect(bad).toEqual([]);
    expect(presses(L, zs[1], 'run'), 'THE CONTROL: with the leaves out he is in').toBeGreaterThan(2);
  }, T);

  describe('on his own feet', () => {
    for (const pace of ['sneak', 'run', 'sprint'] as Pace[]) it(`20 of 20 up from the path onto the balcony, and 20 of 20 back, at a ${pace}`, () => {
      const bad: string[] = [];
      for (let n = 0; n < 20; n++) {
        const o = ((n % 5) - 2) * 0.3, [sx, sz] = before(8 + n * 0.45), [bx, bz] = rel(7.3, -4 + (n % 7) * 0.5), up = goes([sx, LOW, sz], UP(o), pace), down = goes([bx, TOP, bz], DOWN(o), pace);
        if (up.why || !onBalcony(up.w.p.pos)) bad.push(`up ${n}: ${up.why || `ends at ${at3(up.w.p.pos)}`}`);
        if (down.why || down.w.p.pos.y > LOW + 0.3) bad.push(`down ${n}: ${down.why || `ends at ${at3(down.w.p.pos)}`}`);
      }
      expect(bad).toEqual([]);
    }, T);
    it('once round the balcony, either way, at a run and at a sprint', () => {
      const [sx, sz] = rel(7.3, -2.3), ring: P2[] = [rel(7.3, 6), rel(-7.3, 6), rel(-7.3, -6.1), rel(7.3, -6.1), rel(7.3, -2.3)], bad: string[] = [];
      for (const pace of ['run', 'sprint'] as Pace[]) for (const pts of [ring, [...ring.slice(0, 4).reverse(), ring[4]]]) {
        const g = goes([sx, TOP, sz], pts, pace);
        if (g.why || !onBalcony(g.w.p.pos)) bad.push(`${pace}: ${g.why || `ends at ${at3(g.w.p.pos)}`}`);
      }
      expect(bad).toEqual([]);
    }, T);
    it('on the ground once all the way round the pagoda, underneath the balcony and outside it, either way, at a run and at a sprint', () => {
      const bad: string[] = [];
      // (underneath: midway between the lower room's walls and the balcony's outline; outside: 1.5 m off it)
      const round = B.x1 + 1.5 - A.x;
      for (const [where, hx, hz] of [['underneath', (B.x1 + G.x1) / 2 - A.x, (B.z1 + G.z1) / 2 - A.z], ['outside', round, B.z1 + 1.5 - A.z]] as const) {
        const ring: P2[] = [rel(hx, hz), rel(-hx, hz), rel(-hx, -hz), rel(hx, -hz)], [sx, sz] = ring[0];
        for (const pace of ['run', 'sprint'] as Pace[]) for (const pts of [[...ring.slice(1), ring[0]], [...ring.slice(1).reverse(), ring[0]]]) {
          let off = '';
          const g = goes([sx, LOW, sz], pts, pace, (w) => { if (!off && Math.abs(w.p.pos.y - LOW) > 0.3) off = `off the ground at ${at3(w.p.pos)}`; });
          if (g.why || off) bad.push(`${where}, ${pace}: ${g.why || off}`);
        }
      }
      expect(bad).toEqual([]);
    }, T);
    it('how long he takes from the doorstep to the balcony (it decides when the sorceress has to come down)', () => {
      // (THE DOORSTEP that calls her reaches 5 m out from the door's face)
      const doorstep = G.x1 + 5, mz = A.z + 2.67;
      const best: Record<string, { s: number; how: string }> = { stair: { s: Infinity, how: '' }, jump: { s: Infinity, how: '' } };
      /** seconds from the doorstep until he is out of the upper door, on his feet or in the air */
      const time = (o: number, steer: (w: World, k: number) => InputState | null): number => {
        const w = world([A.x + 16.5, LOW, mz + o], -Math.PI / 2);
        let t0 = -1;
        for (let k = 0; k < 600; k++) {
          const i = steer(w, k);
          if (!i) return Infinity;
          w.sim.step(i, FIXED_DT);
          if (t0 < 0 && w.p.pos.x <= doorstep) t0 = w.sim.time;
          if (t0 >= 0 && w.p.pos.x > U.x1 && onBalcony(w.p.pos)) return w.sim.time - t0;
        }
        return Infinity;
      };
      const note = (kind: string, s: number, how: string) => { if (s < best[kind].s) best[kind] = { s, how }; };
      for (const o of [-0.8, -0.5, 0, 0.5]) for (const turn of [-3.1, -3.4, -3.8]) for (const cut of [0.4, 0.8]) {
        const pts: P2[] = [rel(turn, 2.67 + o), rel(turn, cut), rel(4.3, -1.6), rel(7.5, -2.3)];
        let i = 0;
        note('stair', time(o, (w) => { while (i < pts.length - 1 && Math.hypot(w.p.pos.x - pts[i][0], w.p.pos.z - pts[i][1]) < 0.6) i++; return toward(w.p.pos, pts[i][0], pts[i][1], 'sprint'); }), `turns ${turn} m from the middle, line ${o}`);
      }
      // THE JUMP: off the floor or a tread at x `from`, a second one `gap` steps later, over the stairwell's south edge and out by the door
      for (const o of [-0.8, 0]) for (let from = A.x + 5.3; from >= A.x - 1.5; from -= 0.4) for (const gap of [10, 14, 18, 22]) for (const over of [0, 0.5]) {
        let first = -1, left = false;
        note('jump', time(o, (w, k) => {
          const p = w.p.pos, high = p.y > TOP + over;
          left ||= high && p.z < S.z0 - 0.4;
          const i = left ? toward(p, ...rel(7, -2.1), 'sprint') : high ? toward(p, Math.max(p.x, A.x + 3.9), S.z0 - 1.2, 'sprint') : toward(p, Math.min(p.x, from) - 0.5, mz + o, 'sprint');
          const press = (first < 0 && p.x <= from) || (first >= 0 && k === first + gap);
          if (press && first < 0) first = k;
          i.pressed.jump = press;
          i.down.jump = first >= 0 && k !== first + gap - 1;
          return i;
        }), `off at x ${f2(from)}, again after ${gap} steps`);
      }
      console.log(`DOORSTEP TO BALCONY: by the stair ${f2(best.stair.s)} s (${best.stair.how}), with a jump ${f2(best.jump.s)} s (${best.jump.how})`);
      expect(best.stair.s).toBeLessThan(10);
      // (her two seconds: she is off the balcony and on her ground before he steps out up there. Sooner than that = a deeper doorstep, not a faster fall: the lead)
      expect(Math.min(best.stair.s, best.jump.s)).toBeGreaterThanOrEqual(2);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ dropped
  type Drop = Vec3;
  /** THE REAL PLAYER LET GO at each place in nine directions, held for 6 s (as `drops` in `templeCourt.test.ts`). Put back by the game? Held: after that time 2 s without
   *  a floor under him, or, where he last had one, shut in by the game's own measure (`enclosed`) AND unable to get 2 m away in any of eight directions. (That
   *  measure alone calls a heading shut that drops him over 2 m: beside a stairwell, or at the balcony's edge, he only has to let himself fall) */
  const drops = (l: Level, starts: readonly Drop[]) => {
    const M: Level = { ...l, spawns: { ...l.spawns, enemies: [] } }, sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), out = { tries: 0, back: 0, held: 0, moved: 0, touched: 0, first: '' };
    let back = 0;
    sim.events.on('playerReturned', () => void back++);
    for (const q of starts) for (let d = 0; d <= 8; d++) {
      const yaw = (d * Math.PI) / 4, was = back;
      p.respawn(q, sim.context(emptyInput(), FIXED_DT));
      if (Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) > 0.05) out.moved++;
      let on = false, last = { ...q }, rest: Vec3 | null = null, since = 0;
      // (once he is well away from the place there is nothing left to see)
      for (let k = 0; k < 360 && back === was && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 10; k++) {
        const i = emptyInput();
        if (d < 8) { i.cameraYaw = yaw; i.move = { x: 0, y: 1 }; i.down.forward = i.down.sprint = true; }
        sim.step(i, FIXED_DT);
        if (back === was) last = { ...p.pos };
        // (sprinting at a wall he runs up it and drops again: what counts is where he last had a floor, and how long ago)
        if (p.view().grounded) (rest = { ...p.pos }), (since = 0); else since++;
        on ||= l.solids.some((s) => s.slideTop && Math.abs(p.pos.y - s.box.max.y) < 0.06 && p.pos.x > s.box.min.x - 0.35 && p.pos.x < s.box.max.x + 0.35 && p.pos.z > s.box.min.z - 0.35 && p.pos.z < s.box.max.z + 0.35);
      }
      out.tries++;
      if (on) out.touched++;
      const away = Math.hypot(p.pos.x - q.x, p.pos.z - q.z) >= 10;
      const leaves = (from: Vec3) => Array.from({ length: 8 }, (_, h) => (h * Math.PI) / 4).some((to) => {
        p.respawn(from, sim.context(emptyInput(), FIXED_DT));
        const had = back;
        for (let k = 0; k < 90; k++) { const i = emptyInput(); i.cameraYaw = to; i.move = { x: 0, y: 1 }; i.down.forward = true; sim.step(i, FIXED_DT); }
        return back === had && Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) >= 2;
      });
      const at = { ...p.pos }, held = back === was && !away && (!rest || since > 120 || (enclosed(sim.physics, rest) && !leaves(rest)));
      if (back > was) out.back++; else if (held) out.held++;
      if ((back > was || held) && !out.first) out.first = `from ${at3(q)} toward ${d < 8 ? d * 45 : 'nothing'}: ${held ? `held at ${at3(at)}` : `put back from ${at3(last)}`}`;
    }
    return out;
  };
  const line = (a: P3, b: P3, n: number): Drop[] => Array.from({ length: n }, (_, i) => { const t = n === 1 ? 0.5 : i / (n - 1); return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t }; });
  describe('dropped, never put back by the game, never held', () => {
    // (read inside the tests only: the lift is known once the level is built)
    const r = Q.thick / 2, over = () => TOP + Q.hand[1] + 2, in0 = 0.45;
    const corners = (x0: number, z0: number, x1: number, z1: number, y: number): Drop[] => [x0 + in0, x1 - in0].flatMap((x) => [z0 + in0, z1 - in0].map((z) => ({ x, y, z })));
    const t = PAGODA.wall;
    // [the places, the least share of tries in which he must have touched something that sheds]
    const WHERE: Record<string, [() => Drop[], number]> = {
      'the second roof': [() => {
        const R = pagodaRoofs(L).find((s) => s.box.max.y > TOP + 2)!.box, y = R.max.y + 2, out: Drop[] = [];
        for (let x = R.min.x + 0.4; x < R.max.x; x += 1.2) for (let z = R.min.z + 0.4; z < R.max.z; z += 1.2) if (ph.isFree(box3(x - 0.45, y, z - 0.45, x + 0.45, y + 1.9, z + 0.45))) out.push({ x, y, z });
        return out;
      }, 0.9],
      'the railing in the south': [() => line([B.x0 + r, over(), B.z0 + r], [B.x1 - r, over(), B.z0 + r], 19), 0.1],
      'the railing in the north': [() => line([B.x0 + r, over(), B.z1 - r], [B.x1 - r, over(), B.z1 - r], 19), 0.1],
      'the railing in the west': [() => line([B.x0 + r, over(), B.z0 + 1], [B.x0 + r, over(), B.z1 - 1], 15), 0.1],
      'the railing in the east': [() => line([B.x1 - r, over(), B.z0 + 1], [B.x1 - r, over(), B.z1 - 1], 15), 0.1],
      "the stairwell's rail": [() => line([S.x0, TOP + PAGODA.wellRail.high + 1.5, S.z0 - 0.075], [S.x1, TOP + PAGODA.wellRail.high + 1.5, S.z0 - 0.075], 12), 0.1],
      'both doorways': [() => [...line([G.x1 - 0.15, PAGODA.door.head + lift - 1.8, S.z0 + in0], [G.x1 - 0.15, PAGODA.door.head + lift - 1.8, NORTH - in0], 5), ...line([U.x1 - 0.15, PAGODA.upperDoor.head + lift - 1.8, D.z0 + in0], [U.x1 - 0.15, PAGODA.upperDoor.head + lift - 1.8, D.z1 - in0], 5)], 0],
      'the stair': [() => [S.z0 + in0, (S.z0 + NORTH) / 2, NORTH - in0].flatMap((z) => line([S.x1 + 0.6, LOW + 2, z], [S.x0 - 0.3, TOP + 2, z], 10)), 0],
      'every corner of the lower room': [() => [...corners(G.x0 + t, G.z0 + t, G.x1 - t, S.z0, LOW + 2), { x: S.x1 + in0, y: LOW + 2, z: NORTH - in0 }, { x: G.x1 - t - in0, y: LOW + 2, z: NORTH - in0 }, { x: S.x1 + in0, y: LOW + 2, z: S.z0 - in0 }], 0],
      'every corner of the upper room': [() => [...corners(U.x0 + t, U.z0 + t, U.x1 - t, U.z1 - t, TOP + 2).filter((q) => q.x < S.x0 || q.z < S.z0), { x: S.x0 + in0, y: TOP + 2, z: S.z0 - 0.15 - in0 }, { x: U.x1 - t - in0, y: TOP + 2, z: NORTH - in0 }], 0],
      'under the balcony': [() => [...corners(B.x0, B.z0, B.x1, B.z1, LOW + 2), ...[-7.7, 7.7].flatMap((x) => line([A.x + x, LOW + 2, A.z - 6.4], [A.x + x, LOW + 2, A.z + 6.4], 6)), ...[-6.4, 6.4].flatMap((z) => line([A.x - 4.5, LOW + 2, A.z + z], [A.x + 5.5, LOW + 2, A.z + z], 5))], 0],
    };
    // (not the pagoda's, but the same question, and here is the same drop: the house he comes in through, `wayInRoof`. All along its roof, 3 m over its walls' top)
    const HOUSE = ARROW_WALK.g3, at = (v0: number, v1: number, n: number) => Array.from({ length: n }, (_, i) => v0 + 0.5 + ((v1 - v0 - 1) * i) / (n - 1));
    WHERE["the roof of gate 3's house"] = [() => at(HOUSE.z0, HOUSE.z1, 5).flatMap((z) => line([HOUSE.x0 + 0.5, LADDER.thickG3 + lift + 3, z], [HOUSE.x1 - 0.5, LADDER.thickG3 + lift + 3, z], 8)), 0.8];
    for (const [name, [places, least]] of Object.entries(WHERE)) it(`on ${name}`, () => {
      const got = drops(L, places());
      console.log(`DROPS ${name}: ${JSON.stringify(got)}`);
      expect(got.tries).toBeGreaterThan(40);
      expect(got).toMatchObject({ back: 0, held: 0, moved: 0, first: '' });
      expect(got.touched / got.tries, 'he was on what sheds').toBeGreaterThanOrEqual(least);
    }, T);
    it('THE CONTROL: a level roof as wide as the old barracks puts him back', () => {
      // (8 m wide, six strips of one height, on the level ground along the garden's west side, 1 m from its wall)
      const x0 = GARDEN_PLAN.bounds.x0 + 1, x1 = x0 + 8, z0 = 860, z1 = 882, y = LOW + 5.2;
      let x = x0;
      const strips = [1.5, 1.5, 1, 1, 1.5, 1.5].map((w, i): Solid => { const s: Solid = { id: 990_001 + i, box: box3(x, y, z0, x + w, y + 0.3, z1), material: 'roof', tag: 'control', slideTop: true }; x += w; return s; });
      const level: Level = { ...L, solids: [...L.solids.filter((s) => !(s.box.min.x < x1 + 0.5 && s.box.max.x > x0 - 0.5 && s.box.min.z < z1 && s.box.max.z > z0 && s.box.max.y > LOW + 0.1)), { id: 990_000, box: box3(x0, LOW - 1, z0, x1, y, z1), material: 'plaster', tag: 'control' }, ...strips] };
      const got = drops(level, [2, 4, 6].flatMap((dx) => [4, 7.5, 11, 14.5, 18].map((dz) => ({ x: x0 + dx, y: y + 2.3, z: z0 + dz }))));
      expect(got.moved).toBe(0);
      expect(got.back).toBeGreaterThan(20);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ whoever follows him in
  describe('an enemy who has followed him finds his way out within 20 s of his being back on the terrace', () => {
    // [where the player stands, where the enemy is put if he does not come by himself, the player's way out to the path]
    const FROM_ROOM: P2[] = [rel(4.5, 0.2), rel(4.4, 2.6), rel(7.1, 2.6), before(9)];
    /** back up the path to the middle of the terrace, off the battle's ground: while he waits below in their sight they stay and shoot at him from where they are */
    const { floor: DECK } = GARDEN_PLAN.terrace;
    const HOME: P2[] = [...GARDEN_PLAN.path.filter(([x, z]) => x > before(9)[0] && z >= DECK.z1).map(([x, z]): P2 => [x, z]).reverse(), [GARDEN_PLAN.wayIn[0], (DECK.z0 + DECK.z1) / 2]];
    const DOWNSTAIRS: P2[] = [rel(3.9, -2.3), rel(-4, 0), rel(-4, 2.67), rel(7.1, 2.67), before(9)];
    const TRIES: Record<string, [P2, P2, P2[]][]> = {
      'the lower room': [[rel(4.5, -3), rel(2.5, -2.5), FROM_ROOM], [rel(-0.5, -1.5), rel(-2.5, -2.5), FROM_ROOM], [rel(-5, 0.8), rel(-3.5, -1), FROM_ROOM]],
      'the balcony': [[rel(-8.1, 0), rel(-7.1, 2), [rel(-7.3, -6.1), rel(7.3, -6.1), rel(7.3, -2.3), ...DOWNSTAIRS]], [rel(0, 6.8), rel(-2, 6.2), [rel(7.3, 6), rel(7.3, -2.3), ...DOWNSTAIRS]], [rel(8.3, -6), rel(6, -6.5), [rel(7.3, -2.3), ...DOWNSTAIRS]]],
    };
    for (const [who, id] of [['the red', 3082], ['the archer', 3085]] as const) for (const [place, tries] of Object.entries(TRIES)) it(`${who}, out of ${place}`, () => {
      const bad: string[] = [], up = place === 'the balcony', y = up ? TOP : LOW;
      tries.forEach(([stand, by, way], n) => {
        const w = world([stand[0], y, stand[1]], 0, [id]), foe = w.foes[0], post = FOES[id]().pos;
        expect(foe, `${id} is there`).toBeTruthy();
        // (he must live to leave, whatever they do to him)
        Object.assign((w.p as unknown as { health: { hp: number; max: number } }).health, { hp: 99_999, max: 99_999 });
        const stir = () => foe.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
        const here = () => Math.hypot(foe.pos.x - w.p.pos.x, foe.pos.z - w.p.pos.z) < 3 && Math.abs(foe.pos.y - y) < 0.5;
        let came = false;
        for (let k = 0; k < 20 * 60 && !came; k++) { if (k % 60 === 0) stir(); w.sim.step(emptyInput(), FIXED_DT); came = here(); }
        // (A RED WHO IS ONLY PUT UP THERE CANNOT SHOW IT: he goes home by the way he came, and he has none. In 20 s of seeing him up there he does not come up by
        //  himself, and whoever never comes up is never shut in; if that changes, he has to find his way out like everybody else)
        if (!came && up && who === 'the red') { console.log(`FOLLOWED ${who}, ${place}, try ${n}: never came up`); return; }
        // (an archer does not run after him: she is put where she would have to find her way out from)
        if (!came) { Object.assign(foe.pos, { x: by[0], y: y + 0.01, z: by[1] }); Object.assign(foe.vel, { x: 0, y: 0, z: 0 }); stir(); for (let k = 0; k < 30; k++) w.sim.step(emptyInput(), FIXED_DT); }
        const held = walks(w, [...way, ...HOME], 'sprint');
        if (held) { bad.push(`try ${n}: the player himself, ${held}`); return; }
        // (out: off the balcony or down from it; from the lower room: through its door)
        const inside = () => (up ? foe.pos.y > TOP - 0.5 && foe.pos.x > B.x0 && foe.pos.x < B.x1 && foe.pos.z > B.z0 && foe.pos.z < B.z1 : foe.pos.x > G.x0 && foe.pos.x < G.x1 && foe.pos.z > G.z0 && foe.pos.z < G.z1), home = () => id === 3085 && Math.hypot(foe.pos.x - post.x, foe.pos.y - post.y, foe.pos.z - post.z) < 1;
        const t0 = w.sim.time, track: string[] = [];
        let out = !inside() || home();
        expect(w.p.pos.y, 'he is on the terrace').toBeGreaterThan(GARDEN_PLAN.terrace.top + lift - 0.1);
        // (there he stands and waits)
        for (let k = 0; k < 20 * 60 && !out; k++) {
          if (k % 120 === 0) track.push(at3(foe.pos));
          w.sim.step(emptyInput(), FIXED_DT);
          out = !inside() || home();
        }
        console.log(`FOLLOWED ${who}, ${place}, try ${n}: ${came ? 'came by himself' : `put at (${by.join(', ')})`}, ${out ? `out after ${f2(w.sim.time - t0)} s at ${at3(foe.pos)}` : `STILL IN at ${at3(foe.pos)}, ${foe.awareness()}`}${track.length ? `; every 2 s: ${track.join(' ')}` : ''}`);
        if (!out) bad.push(`try ${n}: still at ${at3(foe.pos)}`);
      });
      expect(bad).toEqual([]);
    }, T);
  });
});
