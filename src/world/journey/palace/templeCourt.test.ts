// THE TEMPLE's COURT (`templeCourt.ts`), seed 1, on World Terrain's ground: both switches on for this file's one build only. With the switch off nothing
// has changed; its pieces neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a perch but the way in and the archers' stand;
// the pagoda is main's, closed, moved whole, on its own ground; the stand carries nothing but its railing and its cover, 40 m from the gatehouse and the
// drum tower; its closing walls have no hole and are all of one kind; its posts have room, and he sees all eight from the platform.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { pagodaRoofs, SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { LEG4 } from '../leg4';
import { COPING } from './copings';
import { WEST } from './westWing';
import { COURT, COURT_COVER_ON, COURT_GATE, COURT_HEAD_SHRINE, COURT_POSTS, COURT_SPACE, courtStands, ENTRANCE_SHRINE, MAINS, TEMPLE_COURT_OF, TEMPLE_COURT_ON, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000;
const EPS = 1e-6;
type Axis = 'x' | 'z';
const show = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;
/** the shortest way between a rect seen from above and any of these solids */
const apart = (r: { x0: number; z0: number; x1: number; z1: number }, of: readonly Solid[]) => Math.min(...of.map((s) => Math.hypot(Math.max(s.box.min.x - r.x1, r.x0 - s.box.max.x, 0), Math.max(s.box.min.z - r.z1, r.z0 - s.box.max.z, 0))));
/** THE POND's NEW PLACE. World Terrain moves it (`TEMPLE_COURT_GROUND.pond`); until then the old one's bed (67.7) lies under two of the posts on the
 *  court's floor (68), and the floor (68) where the ronin's post wants the new one's */
const POND = { x: 17, z: 866, r: 12 }, pondNow: { x: number; z: number; r: number } = TEMPLE_COURT_GROUND.pond;
const pondMoved = pondNow.x === POND.x && pondNow.z === POND.z;
const onPond = (q: { x: number; z: number; r: number }, x: number, z: number) => Math.hypot(x - q.x, z - q.z) <= q.r + 2;
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS;

describe("the temple's court (seed 1)", () => {
  let L: Level, off: Level, C: TempleCourtBuilt, ph: PhysicsWorld;
  /** everything in and round the court, the great stair and the forecourt's south end */
  let near: Solid[];
  beforeAll(() => {
    // (whatever the switches ship as: both levels are built here, and the switches go back to what they were)
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, COURT_COVER_ON.on];
    expect(shipped[0], 'the court and its ground go on together').toBe(shipped[1]);
    try {
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = COURT_COVER_ON.on = true;
      L = buildJourney(1);
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = COURT_COVER_ON.on = false;
      off = buildJourney(1);
    } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, COURT_COVER_ON.on] = shipped; }
    C = TEMPLE_COURT_OF.get(L)!;
    ph = new PhysicsWorld(L);
    near = L.solids.filter((s) => s.box.max.x > -34 && s.box.min.x < 48 && s.box.max.z > 830 && s.box.min.z < 922);
  }, T);

  it('with the switch off the level is the one built without the call', async () => {
    expect(TEMPLE_COURT_OF.has(off)).toBe(false);
    expect([courtStands(off), courtStands(L)]).toEqual([false, true]);
    // THE CONTROL: the same sources, the switch ON, the call itself doing nothing
    vi.resetModules();
    vi.doMock('./templeCourt', async (original) => ({ ...(await original<typeof import('./templeCourt')>()), buildTempleCourt: () => null }));
    try {
      const court = await import('./templeCourt'), journey = await import('../../ascent/journey');
      court.TEMPLE_COURT_ON.on = true;
      (await import('../../palaceGround')).TEMPLE_COURT_GROUND_ON.on = false;
      const bare = journey.buildJourney(1);
      expect(off.solids).toEqual(bare.solids);
      expect(off).toEqual(bare);
    } finally {
      vi.doUnmock('./templeCourt');
      vi.resetModules();
    }
  }, T);

  it('no two of its pieces overlap, unless both belong to one stair', () => {
    const mine = [...C.added, ...C.changed], bad: string[] = [];
    const flight = new Map(C.stairs.flatMap((f) => f.steps.map((s) => [s.id, f.name] as const)));
    const over = (a: Solid, b: Solid, k: 'x' | 'y' | 'z') => Math.min(a.box.max[k], b.box.max[k]) - Math.max(a.box.min[k], b.box.min[k]);
    for (let i = 0; i < mine.length; i++)
      for (let j = i + 1; j < mine.length; j++) {
        const [a, b] = [mine[i], mine[j]];
        if (flight.has(a.id) && flight.get(a.id) === flight.get(b.id)) continue;
        if (over(a, b, 'x') > 0.02 && over(a, b, 'y') > 0.02 && over(a, b, 'z') > 0.02) bad.push(`${show(a)} — ${show(b)}`);
      }
    expect(bad).toEqual([]);
  });

  it('no gap of 0.5 to 1 m between one of its pieces and any other', () => {
    // (a gap counts where its middle is open, over the ground, with both sides more than a step over the floor there)
    const bad: string[] = [];
    // (the slot gorge's remains north of z 912, x 50 … 61, are no part of the court)
    for (const a of [...C.added, ...C.changed].filter((s) => s.box.min.x < 48))
      for (const b of near) {
        if (a === b) continue;
        for (const [n, w] of [['x', 'z'], ['z', 'x']] as [Axis, Axis][]) {
          const g0 = Math.min(a.box.max[n], b.box.max[n]), g1 = Math.max(a.box.min[n], b.box.min[n]), gap = g1 - g0;
          if (gap < 0.5 - EPS || gap >= 1 - EPS) continue;
          const o0 = Math.max(a.box.min[w], b.box.min[w]), o1 = Math.min(a.box.max[w], b.box.max[w]);
          const y0 = Math.max(a.box.min.y, b.box.min.y), y1 = Math.min(a.box.max.y, b.box.max.y);
          if (o1 - o0 <= 0.02 || y1 - y0 <= 0.02) continue;
          const open = (): boolean => {
            const m = (g0 + g1) / 2;
            for (let o = o0 + 0.01; o < o1; o += 0.25)
              for (let y = y0 + 0.01; y < y1; y += 0.25) {
                const x = n === 'x' ? m : o, z = n === 'x' ? o : m;
                if (ph.terrainHeight(x, z) >= y || near.some((s) => holds(s, x, y, z))) continue;
                if (y1 - ph.groundHeight(x, z, y).y > 0.3 + EPS) return true;
              }
            return false;
          };
          if (open()) bad.push(`${gap.toFixed(2)} m along ${n}: ${show(a)} — ${show(b)}`);
        }
      }
    expect(bad).toEqual([]);
  });

  it('every stair: risers of at most 0.3 m, and 2 m clear over every tread', () => {
    expect(C.stairs.map((f) => f.name)).toEqual(['covered way stair', 'entrance stair', 'step down', 'great stair', 'stand stair']);
    expect(C.stairs.find((f) => f.name === 'stand stair')!.steps.length).toBe(17);
    expect(C.stairs.find((f) => f.name === 'great stair')!.steps.length).toBe(34);
    const bad: string[] = [];
    for (const f of C.stairs) {
      expect(f.steps.length, f.name).toBeGreaterThan(0);
      const tops = f.steps.map((s) => s.box.max.y).sort((p, q) => p - q);
      expect(tops[tops.length - 1], `${f.name}: its head`).toBeCloseTo(f.top, 6);
      [f.foot, ...tops].forEach((y, i, all) => { if (i && y - all[i - 1] > 0.3 + EPS) bad.push(`${f.name}: a riser of ${(y - all[i - 1]).toFixed(3)} m to ${y.toFixed(2)}`); });
      const x0 = Math.min(...f.steps.map((s) => s.box.min.x)), x1 = Math.max(...f.steps.map((s) => s.box.max.x));
      const z0 = Math.min(...f.steps.map((s) => s.box.min.z)), z1 = Math.max(...f.steps.map((s) => s.box.max.z));
      for (let x = x0 + 0.05; x < x1; x += 0.2)
        for (let z = z0 + 0.05; z < z1; z += 0.2) {
          const tread = Math.max(...f.steps.filter((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z).map((s) => s.box.max.y));
          if (!Number.isFinite(tread)) continue;
          const over = near.find((s) => x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z && s.box.max.y > tread + EPS && s.box.min.y < tread + 2 - EPS);
          if (over) bad.push(`${f.name} at (${x.toFixed(2)}, ${tread.toFixed(2)}, ${z.toFixed(2)}): under or in ${show(over)}`);
        }
    }
    expect(bad).toEqual([]);
  });

  it('nothing to stand on in the court over 68.3 but the way in, the wall walk and the archers\' stand', () => {
    // (the covered way's own floor and flight lead to the platform: they are part of "the platform and its stairs")
    const MAY = new Set(['platform', 'covered way stair', 'entrance stair', 'step down', "archers' stand", 'stand stair']);
    const may = (s: Solid) => MAY.has(C.partOf.get(s.id) ?? '') || s.tag === 'court-platform';
    // (the one flight of the south wall walk that stays; its deck and parapet stand south of z 836.5)
    const K = COURT.keptFlight;
    const walk = (s: Solid) => s.tag === 'walk-stair' && s.box.min.x > K.x0 && s.box.max.x < K.x1 && s.box.max.z < K.z1;
    const bad: string[] = [];
    for (const s of near) {
      const B = s.box;
      if (B.max.x <= -28 + EPS || B.min.x >= 42 - EPS || B.max.z <= 836.5 + EPS || B.min.z >= 895 - EPS) continue;
      if (B.max.y <= 68.3 + EPS || isUnstandableTop(s) || walk(s) || may(s)) continue;
      // open to the air anywhere: no other piece lies on it there
      let open: string | null = null;
      for (let x = B.min.x + 0.05; x < B.max.x && !open; x += 0.25)
        for (let z = B.min.z + 0.05; z < B.max.z && !open; z += 0.25)
          if (!near.some((q) => q !== s && holds(q, x, B.max.y + 0.01, z))) open = `(${x.toFixed(2)}, ${z.toFixed(2)})`;
      if (open) bad.push(`${show(s)} at ${open}`);
    }
    expect(bad).toEqual([]);
  });

  it('the closing walls have no hole from the ground to their tops, but for the gate', () => {
    const holes: string[] = [];
    const column = (what: string, x: number, z: number, top: number, from = -Infinity) => {
      for (let y = Math.max(from, ph.terrainHeight(x, z)) + 0.05; y < top; y += 0.25) if (!near.some((s) => holds(s, x, y, z))) { holes.push(`${what} at (${x}, ${y.toFixed(2)}, ${z})`); return; }
    };
    const { inner, west, east, gatehouse } = COURT, bar = COURT_GATE.bar[0];
    for (let x = inner.west[0]; x <= inner.east[1] + EPS; x += 0.25) {
      const opening = x > bar.min.x && x < bar.max.x;
      column('inner wall', x, (inner.z0 + inner.z1) / 2, inner.top, opening ? gatehouse.head : undefined);
    }
    // (north of the east wall World Terrain's rock closes the court)
    for (let z = TEMPLE_COURT_GROUND.rock.z0; z <= TEMPLE_COURT_GROUND.rock.z1; z += 0.25) { const y = ph.terrainHeight(TEMPLE_COURT_GROUND.rock.x, z); if (y < TEMPLE_COURT_GROUND.rock.least - 0.01) holes.push(`the rock at z ${z}: ${y.toFixed(2)}`); }
    // (the hall's own wall raised, the stair tower S3, then the court's own; at z 903 the last stairwell's south wall takes over)
    for (let z = west.raised[0]; z <= west.own.z1 + EPS; z += 0.25) column('west wall', -28.5, z, west.top);
    for (let z = east.z0; z <= east.z1 + EPS; z += 0.25) column('east wall', (east.x0 + east.x1) / 2, z, east.top);
    expect(holes).toEqual([]);
  });

  it('one kind of closing wall: a plain body, the last 0.3 m a slide-off piece over the whole of it, the foot at 67.4 or lower', () => {
    const tops: Record<string, number> = { 'inner wall': COURT.inner.top, 'west wall': COURT.west.top, 'east wall': COURT.east.top, 'walls beside the great stair': COURT.beside.top, 'end wall': COURT.endWall.top, gatehouse: COURT.gatehouse.top };
    const all = L.solids.filter((s) => C.partOf.has(s.id)), bad: string[] = [];
    for (const [name, top] of Object.entries(tops)) {
      const own = all.filter((s) => C.partOf.get(s.id) === name), caps = own.filter((s) => s.slideTop), bodies = own.filter((s) => !s.slideTop);
      expect([caps.length > 0, bodies.length > 0], name).toEqual([true, true]);
      for (const s of caps) {
        if (Math.abs(s.box.max.y - top) > EPS || Math.abs(s.box.max.y - s.box.min.y - COPING.high) > EPS) bad.push(`${name}: the coping ${show(s)}`);
        if (Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) > SLIDE_TOP_MAX_WIDTH + EPS) bad.push(`${name}: too wide, ${show(s)}`);
      }
      for (const s of bodies) {
        const B = s.box;
        // (what fills the drawbridge's doorway ends under the lintel, and the lintels hang)
        if (B.max.y < top - COPING.high - EPS) { if (!near.some((q) => q !== s && holds(q, (B.min.x + B.max.x) / 2, B.max.y + 0.01, (B.min.z + B.max.z) / 2))) bad.push(`${name}: ends low, ${show(s)}`); continue; }
        if (B.max.y > top - COPING.high + EPS) bad.push(`${name}: no coping, ${show(s)}`);
        const hangs = s.tag === 'lintel' || B.min.y === COURT.gatehouse.head || name === 'end wall';
        if (!hangs && B.min.y > COURT.foot + EPS) bad.push(`${name}: its foot, ${show(s)}`);
        for (let x = B.min.x + 0.05; x < B.max.x; x += 0.25)
          for (let z = B.min.z + 0.05; z < B.max.z; z += 0.25) if (!caps.some((q) => holds(q, x, top - 0.01, z))) { bad.push(`${name}: no coping at (${x.toFixed(2)}, ${z.toFixed(2)})`); x = Infinity; break; }
      }
    }
    expect(bad).toEqual([]);
  });

  describe('the pagoda', () => {
    const pieces = (l: Level) => l.solids.filter((s) => s.tag === 'pagoda').sort((p, q) => p.box.min.y - q.box.min.y);
    it("is main's, moved as one piece to its own ground: ids, sizes and heights as they were, but for the second storey's collar", () => {
      const now = pieces(L), was = pieces(off), R = pagodaRoofs(L)[0].box, O = pagodaRoofs(off)[0].box, bad: string[] = [];
      expect(now.map((s) => [s.id, s.material])).toEqual(was.map((s) => [s.id, s.material]));
      expect((R.min.x + R.max.x) / 2).toBeCloseTo(COURT.pagoda.x, 2);
      expect((R.min.z + R.max.z) / 2).toBeCloseTo(COURT.pagoda.z, 2);
      const d = { x: R.min.x - O.min.x, y: 0, z: R.min.z - O.min.z };
      const collar = (i: number, e: 'min' | 'max', k: 'x' | 'y' | 'z') => (i === 2 && k !== 'y' ? (e === 'min' ? -1 : 1) * COURT.pagoda.collar : 0);
      now.forEach((s, i) => { for (const e of ['min', 'max'] as const) for (const k of ['x', 'y', 'z'] as const) if (Math.abs(s.box[e][k] - was[i].box[e][k] - d[k] - collar(i, e, k)) > 0.002) bad.push(`${show(s)}: its ${e}.${k}`); });
      expect(bad).toEqual([]);
    });
    it('is one closed body: storey on roof on storey without an opening, closed at its foot, and every roof sheds', () => {
      const P = pieces(L), bad: string[] = [];
      expect([P.length, pagodaRoofs(L).length]).toEqual([11, 6]);
      expect(pagodaRoofs(L).filter((s) => !s.slideTop).map(show)).toEqual([]);
      for (let i = 1; i < P.length; i++) {
        const [a, b] = [P[i - 1].box, P[i].box];
        if (Math.abs(b.min.y - a.max.y) > 0.002) bad.push(`${show(P[i - 1])} — ${show(P[i])}`);
        // (the one lies on the other: the smaller of the two wholly over or under the larger)
        const inside = (p: typeof a, q: typeof a) => p.min.x >= q.min.x - EPS && p.max.x <= q.max.x + EPS && p.min.z >= q.min.z - EPS && p.max.z <= q.max.z + EPS;
        if (!inside(a, b) && !inside(b, a)) bad.push(`${show(P[i])} does not cover ${show(P[i - 1])}`);
      }
      const F = P[0].box, foot = near.filter((s) => s.tag === 'pagoda-foot');
      for (let x = F.min.x; x <= F.max.x + EPS; x += 0.25)
        for (let z = F.min.z; z <= F.max.z + EPS; z += 0.25) if (ph.terrainHeight(x, z) < F.min.y - EPS && !foot.some((s) => holds(s, x, F.min.y, z))) bad.push(`open under its foot at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      expect(bad).toEqual([]);
    });
    it('stands on its own ground: no other solid touches it or comes within 1.4 m of it', () => {
      const R = pagodaRoofs(L)[0].box, r = { x0: R.min.x, z0: R.min.z, x1: R.max.x, z1: R.max.z };
      expect(near.filter((s) => s.tag !== 'pagoda' && s.tag !== 'pagoda-foot' && apart(r, [s]) < 1.4).map(show)).toEqual([]);
    });
    it('has its drawn record and its lantern with it, and nobody stands on it any more', () => {
      const [R, O] = [pagodaRoofs(L)[0].box, pagodaRoofs(off)[0].box], dx = R.min.x - O.min.x, dz = R.min.z - O.min.z;
      for (const M of [MAINS.pagoda, MAINS.lantern]) {
        const at = (l: Level, x: number, z: number) => l.decor.filter((d) => d.kind === M.kind && d.tag === M.tag && Math.hypot(d.pos.x - x, d.pos.z - z) < 0.05);
        expect(at(off, M.pos.x, M.pos.z).map((d) => [d.yaw, d.scale, d.seed]), `main's ${M.kind}`).toEqual([[M.yaw, M.scale, M.seed]]);
        expect([at(L, M.pos.x, M.pos.z).length, at(L, M.pos.x + dx, M.pos.z + dz).length], M.kind).toEqual([0, 1]);
      }
      const on = (l: Level, B: Solid['box']) => l.spawns.enemies.filter((e) => e.pos.x > B.min.x && e.pos.x < B.max.x && e.pos.z > B.min.z && e.pos.z < B.max.z && Math.abs(e.pos.y - B.max.y) < 0.1).map((e) => e.id);
      expect(on(off, O).length).toBeGreaterThan(0);
      expect(on(L, R)).toEqual([]);
    });
  });

  it("the snow cherry stands at its new place, main's tree with main's trunk", () => {
    const K = COURT.cherry, S = LEG4.lake.sakura, trees = (l: Level) => l.decor.filter((d) => d.tag === S.tag);
    const trunk = (l: Level) => { const t = trees(l)[0].pos; return l.solids.filter((s) => s.tag === 'trunk' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - t.x, (s.box.min.z + s.box.max.z) / 2 - t.z) < 0.01); };
    expect([trees(L).length, trees(off).length]).toEqual([1, 1]);
    const [a, b] = [trees(L)[0], trees(off)[0]];
    expect([a.kind, a.scale, a.seed, a.yaw]).toEqual([b.kind, b.scale, b.seed, b.yaw]);
    expect([a.pos.x, a.pos.z]).toEqual([K.x, K.z]);
    expect(Math.abs(a.pos.y - ph.terrainHeight(K.x, K.z))).toBeLessThan(0.01);
    const [t, u] = [trunk(L), trunk(off)];
    expect([t.length, u.length]).toEqual([1, 1]);
    expect([t[0].shape, t[0].material]).toEqual([u[0].shape, u[0].material]);
    for (const k of ['x', 'y', 'z'] as const) expect(t[0].box.max[k] - t[0].box.min[k], k).toBeCloseTo(u[0].box.max[k] - u[0].box.min[k], 2);
  });

  describe("the archers' stand", () => {
    const D = COURT.stand, stair = D.stair;
    it('has nothing over its deck but its railing and the three pieces of cover', () => {
      const over = L.solids.filter((s) => s.box.max.x > D.x0 + EPS && s.box.min.x < D.x1 - EPS && s.box.max.z > D.z0 + EPS && s.box.min.z < D.z1 - EPS && s.box.max.y > D.top + EPS);
      expect(over.filter((s) => s.tag !== 'court-rail' && s.tag !== 'court-cover').map(show)).toEqual([]);
      const cover = over.filter((s) => s.tag === 'court-cover');
      expect(cover.length).toBe(3);
      for (const s of cover) expect([s.slideTop, s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z, s.box.max.y - D.top].map((v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)), show(s)).toEqual([true, 1, 1, 2.6]);
    });
    it('is railed all round but for its two openings', () => {
      const bad: string[] = [], rails = C.added.filter((s) => s.tag === 'court-rail'), y = D.top + D.rail - 0.01, q = COURT.railThick / 2;
      const edge = (x: number, z: number, open: boolean) => { if (rails.some((s) => holds(s, x, y, z)) === open) bad.push(`(${x.toFixed(2)}, ${z.toFixed(2)}): ${open ? 'closed' : 'open'}`); };
      for (let x = D.x0 + 0.05; x < D.x1; x += 0.1) { edge(x, D.z0 + q, x > D.leap[0] && x < D.leap[1]); edge(x, D.z1 - q, false); }
      for (let z = D.z0 + 0.05; z < D.z1; z += 0.1) { edge(D.x0 + q, z, false); edge(D.x1 - q, z, z > D.door[0] && z < D.door[1]); }
      expect(bad).toEqual([]);
      expect(rails.filter((s) => !s.slideTop).map(show)).toEqual([]);
    });
    it('is at least 40 m from the gatehouse and from the drum tower, its stair too, and its deck 39.5 m from the pagoda’s roofs', () => {
      for (const name of ['gatehouse', 'drum tower']) {
        const own = C.added.filter((s) => C.partOf.get(s.id) === name);
        expect(own.length, name).toBeGreaterThan(0);
        expect(apart({ x0: D.x0, z0: D.z0, x1: stair.x1, z1: D.z1 }, own), name).toBeGreaterThanOrEqual(40 - EPS);
      }
      // (the deck, where the archers are: the foot of its stair, (−6.5, 855), is 37.6 m from the lowest roof)
      expect(apart(D, pagodaRoofs(L)), 'the pagoda').toBeGreaterThanOrEqual(39.5 - EPS);
    });
    const archers = COURT_POSTS.filter((p) => p.class === 'archer'), head = { x: D.x1, z: 847.5 };
    for (const p of archers) {
      const [x, , z] = p.at;
      it(`${p.id} stands at least 4 m from the stair's head`, () => expect(Math.hypot(x - head.x, z - head.z)).toBeGreaterThanOrEqual(4));
      it(`${p.id} stands at least 3 m from the south opening`, () => expect(Math.hypot(Math.max(D.leap[0] - x, x - D.leap[1], 0), z - D.z0)).toBeGreaterThanOrEqual(3));
    }
    it('lies in the court’s space, whoever stands on it', () => {
      expect(D.x0 >= COURT_SPACE.x0 && D.x1 <= COURT_SPACE.x1 && D.z0 >= COURT_SPACE.z0 && D.z1 <= COURT_SPACE.z1 && D.top > COURT_SPACE.y0 && D.top < COURT_SPACE.y1).toBe(true);
    });
  });

  it('from the platform he sees all eight: the line from the camera to each chest is free of solids', () => {
    const eye = { x: 0, y: 75.5, z: 834 };
    expect(COURT_POSTS.length).toBe(8);
    const bad = COURT_POSTS.flatMap((p) => { const hit = ph.raycast(eye, { x: p.at[0], y: p.at[1] + 1.2, z: p.at[2] }); return hit ? [`${p.id}: ${hit.solid ? show(hit.solid) : 'the ground'}`] : []; });
    expect(bad).toEqual([]);
  });

  it('the barracks and the storehouse end at 73.5', () => {
    for (const name of ['barracks', 'storehouse']) expect(Math.max(...C.added.filter((s) => C.partOf.get(s.id) === name).map((s) => s.box.max.y)), name).toBe(73.5);
  });

  it('the closed pockets give him back, and no zone of theirs touches a floor he may stand on', () => {
    const zones = L.zones.filter((q) => q.returnOnly && COURT.pockets.some((p) => p.min.x === q.box.min.x && p.min.z === q.box.min.z && p.max.x === q.box.max.x));
    expect(zones.length).toBe(COURT.pockets.length);
    // (the game's own test: a body's box, half a metre wider, `Motor.placedSafe`)
    const touched = (x: number, y: number, z: number) => zones.some((q) => x + 0.85 > q.box.min.x && x - 0.85 < q.box.max.x && z + 0.85 > q.box.min.z && z - 0.85 < q.box.max.z && y + 1.7 > q.box.min.y && y < q.box.max.y);
    const bad: string[] = [];
    const floor = (what: string, x0: number, z0: number, x1: number, z1: number, y: number) => {
      for (let x = x0 + 0.35; x <= x1 - 0.35 + EPS; x += 0.25) for (let z = z0 + 0.35; z <= z1 - 0.35 + EPS; z += 0.25) if (touched(x, y, z)) { bad.push(`${what} at (${x.toFixed(2)}, ${z.toFixed(2)})`); return; }
    };
    floor('the court', COURT_SPACE.x0, COURT.inner.z0 - 8, COURT_SPACE.x1, COURT.inner.z0, 68);
    floor('the great stair', COURT.great.x0, COURT.great.z0, COURT.great.x1, COURT.great.head, 70);
    floor('the forecourt and the annex', -21.4, 906.6, 30, 916, 78);
    floor('the forecourt along its west wall', -21.4, 906.6, -10, 934, 78);
    floor('the platform', COURT.platform.x0, COURT.platform.z0, COURT.platform.x1, COURT.platform.z1, 73);
    floor('the covered way', COURT.way.x0, COURT.way.z0 + COURT.way.wall, COURT.way.x1, COURT.way.z1 - COURT.way.wall, 70);
    floor('its corridor', COURT.corridor.x0, COURT.corridor.z0, COURT.way.stair[0], COURT.corridor.z1, 72);
    expect(bad).toEqual([]);
    for (const [x, y, z] of [[-24, 68, 900], [-16, 68, 902], [16, 68, 902], [34, 68, 902], [34, 68, 911], [22, 70.5, 834.5], [26, 70.5, 834.5], [-27, 78, 918], [-23, 78, 910.5], [-31.5, 78, 933]]) expect(touched(x, y, z), `(${x}, ${z})`).toBe(true);
  });

  describe('every post has a floor and room for a body', () => {
    for (const p of COURT_POSTS) {
      const [x, y, z] = p.at;
      if (!pondMoved && (onPond(POND, x, z) || onPond(pondNow, x, z))) it.todo(`${p.id}, ${p.class}, at (${x}, ${y}, ${z}): waits for World Terrain to move the pond to (${POND.x}, ${POND.z})`);
      else it(`${p.id}, ${p.class}, at (${x}, ${y}, ${z})`, () => {
        const floor = ph.groundHeight(x, z, y + 0.1).y;
        expect(Math.abs(floor - y), `the floor under him, ${floor.toFixed(3)}`).toBeLessThanOrEqual(0.1);
        expect(ph.isFree(box3(x - 0.5, floor + 0.01, z - 0.5, x + 0.5, floor + 2, z + 0.5)), 'room for a body 0.5 in radius and 2 high').toBe(true);
      });
      it(`${p.id} is in the court's space`, () => expect(x >= COURT_SPACE.x0 && x <= COURT_SPACE.x1 && z >= COURT_SPACE.z0 && z <= COURT_SPACE.z1 && y >= COURT_SPACE.y0 && y <= COURT_SPACE.y1).toBe(true));
    }
    it('and the shrine at the entrance', () => {
      const { x, y, z } = ENTRANCE_SHRINE;
      expect(Math.abs(ph.groundHeight(x, z, y + 0.1).y - y)).toBeLessThanOrEqual(0.05);
      expect(ph.isFree(box3(x - 0.5, y + 0.01, z - 0.5, x + 0.5, y + 2, z + 0.5))).toBe(true);
    });
  });

  it('the last stairwell, which comes up behind the gate, no longer opens into the forecourt', () => {
    const G = WEST.gap, open: string[] = [], was: string[] = [], shut = (l: Level, x: number, y: number, z: number) => l.solids.some((s) => holds(s, x, y, z));
    for (let y = 78.2; y < 81; y += 0.2) for (let z = G.z0 + 0.1; z < G.z1; z += 0.2) { if (!shut(L, -21.7, y, z)) open.push(`(${y.toFixed(1)}, ${z.toFixed(1)})`); if (!shut(off, -21.7, y, z)) was.push('open'); }
    expect(open).toEqual([]);
    expect(was.length, 'the control: with the court off the gap is a way').toBeGreaterThan(100);
    const [gap] = L.solids.filter((s) => C.partOf.get(s.id) === 'west gap'), beside = L.solids.filter((s) => s !== gap && s.tag === 'temple-wall' && Math.abs(s.box.min.x + 22) < 1e-6 && (Math.abs(s.box.max.z - G.z0) < 1e-6 || Math.abs(s.box.min.z - G.z1) < 1e-6));
    expect(beside.length).toBe(2);
    // (and at its foot, from the alleys: across the whole of gate 6's old opening)
    const { x0, wall: t, g6 } = WEST.s4, foot: string[] = [];
    for (let y = WEST.terrace + 0.1; y < g6.head; y += 0.2) for (let z = g6.z0 + 0.1; z < g6.z1; z += 0.2) if (!shut(L, x0 + t / 2, y, z)) foot.push(`(${y.toFixed(1)}, ${z.toFixed(1)})`);
    expect(foot).toEqual([]);
    // (and between them the well is stone from its floor to over the head of that opening, so each of the two shuts it alone; over it the pocket)
    expect(78).toBeGreaterThan(g6.head);
    const well: string[] = [];
    for (let x = x0 + t + 0.2; x < WEST.s4.x1; x += 0.7) for (let z = WEST.s4.z0 + 0.8; z < WEST.s4.z1 - 0.6; z += 0.7) for (let y = WEST.terrace + 0.1; y < 78; y += 0.6) if (!shut(L, x, y, z)) well.push(`(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
    expect(well.slice(0, 5)).toEqual([]);
    for (const s of beside) expect([gap.box.max.y, gap.slideTop, gap.material], show(s)).toEqual([s.box.max.y, s.slideTop, s.material]);
  });

  // THE CEILING OF HIS JUMPS BESIDE A PLAIN WALL: 6.33 m over where he last stood, 7.21 beside a blade he launches (highest found, no proven limit): the
  // Movement Audit's rows, commit 252299ed on rn/movement-audit-ceiling (ceiling.test.ts WORLD=wall, bounceWall.test.ts ROW=flat FOE=launch); the Lead plans with 7.3
  // and asks 3.5 m of air beside something shut. ONLY FROM A FLOOR HE STANDS ON: what a glide along a shedding roof adds is the audit's to measure
  // EVERY PLAIN FACE THAT RUNS TOWARD THE INNER WALL, from the solids and at every height: along one of 12 m or more he keeps his height over 40 m and more (the
  // Lead's rule, from the Movement Audit's curve). A solid that sheds him (`slideTop`) carries nobody. Open means: a body's width of air before it, in the court
  const plainFaces = (l: Level, least = 12): { x: number; side: string; y: number[]; z: number[]; parts: string }[] => {
    const all = l.solids.filter((q) => q.box.max.x > -31 && q.box.min.x < 45 && q.box.max.z > 832 && q.box.min.z < 899 && q.box.max.y > 68), of = TEMPLE_COURT_OF.get(l)!.partOf;
    const rows = new Map<string, Map<number, string>>();
    for (const q of all) {
      if (q.slideTop) continue;
      for (const side of [-1, 1]) {
        const x = side > 0 ? q.box.max.x : q.box.min.x, out = x + side * 0.35;
        if (out < -28 || out > 42) continue;
        for (let y = 68.5; y < 86; y += 1) {
          if (y <= q.box.min.y || y >= q.box.max.y) continue;
          for (let k = Math.ceil(Math.max(q.box.min.z, 833) * 2); k <= Math.min(q.box.max.z, 897) * 2; k++) {
            // (nothing right before it, not even a thin front, nor a body's width out)
            if (all.some((o) => o !== q && (holds(o, x + side * 0.02, y, k / 2) || holds(o, out, y, k / 2)))) continue;
            const key = `${x.toFixed(2)}|${side}|${y}`, row = rows.get(key) ?? new Map<number, string>();
            rows.set(key, row.set(k, of.get(q.id) ?? q.tag ?? q.material));
          }
        }
      }
    }
    const found = new Map<string, { x: number; side: string; y: number[]; z: number[]; parts: Set<string> }>();
    for (const [key, row] of rows) {
      const [x, side, y] = key.split('|').map(Number), ks = [...row.keys()].sort((p, q) => p - q);
      for (let i = 0; i < ks.length; ) {
        let j = i;
        while (j + 1 < ks.length && ks[j + 1] === ks[j] + 1) j++;
        if ((ks[j] - ks[i]) / 2 >= least) {
          const at = `${x}|${side}`, was = found.get(at) ?? { x, side: side > 0 ? 'east' : 'west', y: [y, y], z: [Infinity, -Infinity], parts: new Set<string>() };
          was.y = [Math.min(was.y[0], y), Math.max(was.y[1], y)];
          was.z = [Math.min(was.z[0], ks[i] / 2), Math.max(was.z[1], ks[j] / 2)];
          for (let k = i; k <= j; k++) was.parts.add(row.get(ks[k])!);
          found.set(at, was);
        }
        i = j + 1;
      }
    }
    return [...found.values()].map((q) => ({ ...q, parts: [...q.parts].join(', ') }));
  };
  it('the plain faces of 12 m or more toward the inner wall', () => {
    const faces = plainFaces(L);
    for (const q of faces) console.log(`PLAIN FACE x ${q.x} ${q.side}, y ${q.y.join(' to ')}, z ${q.z.join(' to ')}: ${q.parts}`);
    // (the six known ones, while the walls still hold him: the west side, the barracks' front and back, the storehouse's front, the east wall, the stand's west side)
    for (const [x, side] of [[-28, 'east'], [-19, 'east'], [-27, 'west'], [37.1, 'west'], [42, 'west'], [-25.5, 'west']] as [number, string][]) expect(faces.some((q) => Math.abs(q.x - x) < 0.01 && q.side === side), `the face at x ${x}`).toBe(true);
  });

  it('no floor within 10 m of the inner wall is high enough to bring him near its top', () => {
    let high = -Infinity, at = '';
    for (let x = COURT.inner.west[0] + 0.5; x < COURT.east.x0; x += 0.5) for (let z = COURT.inner.z0 - 10; z < COURT.gatehouse.z0 - 0.4; z += 0.5) {
      const g = ph.groundHeight(x, z, 78);
      if (g.solid?.slideTop || g.y > 78 || g.y <= high) continue;
      if (!ph.isFree(box3(x - 0.35, g.y + 0.02, z - 0.35, x + 0.35, g.y + 1.8, z + 0.35))) continue;
      high = g.y;
      at = `(${x}, ${g.y.toFixed(2)}, ${z})`;
    }
    expect(Math.min(COURT.inner.top, COURT.gatehouse.top) - (high + 7.3), `from ${at}`).toBeGreaterThanOrEqual(3.5);
  });

  it('no ground in the court over 68.3, and the gatehouse’s passage is level', () => {
    const bad: string[] = [];
    for (let x = COURT_SPACE.x0; x <= COURT_SPACE.x1; x += 0.5) for (let z = COURT_SPACE.z0; z <= COURT_SPACE.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (y > 68.3) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`); }
    const G = COURT.gatehouse;
    for (let x = G.open[0]; x <= G.open[1]; x += 0.5) for (let z: number = G.z0; z <= G.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (Math.abs(y - 68) > 0.02) bad.push(`the passage (${x}, ${z}) at ${y.toFixed(2)}`); }
    expect(bad.slice(0, 20)).toEqual([]);
  });

  describe('the wide roofs step down, so that nobody who lands on one is put back by the game', () => {
    const roofs = () => near.filter((s) => s.tag === 'court-roof');
    const topAt = (x: number, z: number) => Math.max(...roofs().filter((s) => holds(s, x, s.box.max.y, z)).map((s) => s.box.max.y));
    // (the drum tower is out of his reach: its roof is level)
    const ON: Record<string, { x0: number; z0: number; x1: number; z1: number }> = { barracks: COURT.barracks, storehouse: COURT.storehouse, 'covered way': { ...COURT.way, x0: COURT.way.stair[0] }, 'its crossing': { x0: COURT.way.x0, z0: COURT.corridor.z0, x1: COURT.way.stair[0], z1: COURT.way.z1 }, 'its corridor': { ...COURT.corridor, z1: COURT.corridor.z1 + COURT.way.wall } };
    it('no course is wider than was tried, and each is at least 0.3 m from the next', () => {
      const bad: string[] = [];
      for (const [name, r] of Object.entries(ON)) {
        const across = name === 'barracks' || name === 'storehouse' ? 'x' : 'z', [a, b] = across === 'x' ? [r.x0, r.x1] : [r.z0, r.z1], mid = across === 'x' ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
        const runs: { top: number; wide: number }[] = [];
        for (let u = a + 0.005; u < b; u += 0.01) { const top = across === 'x' ? topAt(u, mid) : topAt(mid, u), last = runs[runs.length - 1]; if (last && Math.abs(last.top - top) < EPS) last.wide += 0.01; else runs.push({ top, wide: 0.01 }); }
        expect(runs.length, name).toBeGreaterThan(2);
        runs.forEach((q, i) => {
          // (beside a wall, or the roof's highest course: 2 m; the others 1.55)
          if (q.wide > (q.top === Math.max(...runs.map((o) => o.top)) ? 2.02 : 1.52)) bad.push(`${name}: a course of ${q.wide.toFixed(2)} m at ${q.top.toFixed(2)}`);
          if (i && Math.abs(q.top - runs[i - 1].top) < 0.3) bad.push(`${name}: ${runs[i - 1].top.toFixed(2)} beside ${q.top.toFixed(2)}`);
        });
      }
      expect(bad).toEqual([]);
    });
    /** the real player let go 2 m over the roof, a direction held for 6 s: put back by the game, or still up there? (Not from just over it: whoever is SET DOWN
     *  on a slide-off top is moved off it by the motor's reset, and that try would never see the roof.) */
    const drops = (l: Level, starts: readonly { x: number; y: number; z: number }[]) => {
      const M: Level = { ...l, spawns: { ...l.spawns, enemies: [] } }, sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), out = { tries: 0, back: 0, stays: 0, moved: 0, touched: 0, first: '' };
      let back = 0, closed = 0;
      sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') back++; else closed++; });
      for (const q of starts) for (let d = 0; d <= 8; d++) {
        const yaw = (d * Math.PI) / 4, was = back, shut = closed;
        p.respawn(q, sim.context(emptyInput(), FIXED_DT));
        if (Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) > 0.05) out.moved++;
        let down = false, on = false, last = { ...q }, ticks = 0;
        for (let k = 0; k < 360 && !down && back === was && closed === shut; k++) {
          const i = emptyInput();
          if (d < 8) { i.cameraYaw = yaw; i.move = { x: 0, y: 1 }; i.down.forward = i.down.sprint = true; }
          sim.step(i, FIXED_DT);
          if (back === was) (last = { ...p.pos }), (ticks = k);
          on ||= l.solids.some((s) => s.slideTop && Math.abs(p.pos.y - s.box.max.y) < 0.06 && p.pos.x > s.box.min.x - 0.35 && p.pos.x < s.box.max.x + 0.35 && p.pos.z > s.box.min.z - 0.35 && p.pos.z < s.box.max.z + 0.35);
          down = p.pos.y < q.y - 4;
        }
        out.tries++;
        if (on) out.touched++;
        const stays = !down && back === was && closed === shut;
        if (back > was) out.back++; else if (stays) out.stays++;
        if ((back > was || stays) && !out.first) out.first = `from (${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}) toward ${d < 8 ? d * 45 : 'nothing'}: ${stays ? `still at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)})` : `put back from (${last.x.toFixed(2)}, ${last.y.toFixed(2)}, ${last.z.toFixed(2)}) after ${(ticks / 60).toFixed(1)} s`}`;
      }
      return out;
    };
    for (const name of Object.keys(ON)) it(`dropped on the ${name}`, () => {
      const r = ON[name], starts: { x: number; y: number; z: number }[] = [];
      for (let x = r.x0 + 0.4; x < r.x1; x += Math.max(0.8, (r.x1 - r.x0) / 10)) for (let z = r.z0 + 0.4; z < r.z1; z += Math.max(0.8, (r.z1 - r.z0) / 10)) starts.push({ x, y: topAt(x, z) + 2, z });
      const got = drops(L, starts);
      expect(got.tries).toBeGreaterThan(150);
      expect(got).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
      expect(got.touched / got.tries, 'he was on the roof').toBeGreaterThan(0.9);
      console.log('DROPS', expect.getState().currentTestName?.split(' > ').pop(), JSON.stringify(got));
    }, T);
    it("dropped on the pagoda's lowest eave", () => {
      const R = pagodaRoofs(L)[0].box, starts: { x: number; y: number; z: number }[] = [], y = R.max.y + 2;
      for (let x = R.min.x + 0.4; x < R.max.x; x += 1.2) for (let z = R.min.z + 0.4; z < R.max.z; z += 1.2) if (ph.isFree(box3(x - 0.45, y, z - 0.45, x + 0.45, y + 1.9, z + 0.45))) starts.push({ x, y, z });
      const got = drops(L, starts);
      expect(got.tries).toBeGreaterThan(150);
      expect(got).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
      expect(got.touched / got.tries, 'he was on the roof').toBeGreaterThan(0.9);
      console.log('DROPS', expect.getState().currentTestName?.split(' > ').pop(), JSON.stringify(got));
    }, T);
    it('THE CONTROL: on a level roof as wide as the barracks the same drops are put back', () => {
      const B = COURT.barracks, ids = new Set(roofs().filter((s) => s.box.min.x >= B.x0 - EPS && s.box.max.x <= B.x1 + EPS && s.box.min.z >= B.z0 - EPS && s.box.max.z <= B.z1 + EPS).map((s) => s.id));
      expect(ids.size).toBe(6);
      const level: Level = { ...L, solids: L.solids.map((s) => (ids.has(s.id) ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, B.top, s.box.max.z) } : s)) };
      const starts = [-25, -23, -21].flatMap((x) => [866, 870, 874, 878, 882].map((z) => ({ x, y: B.top + 2, z }))), got = drops(level, starts);
      expect(got.moved).toBe(0);
      expect(got.back).toBeGreaterThan(20);
    }, T);
  });

  // THE REAL PLAYER ON FOOT, no enemies: the stick toward the next point, never a jump
  type Pace = 'walk' | 'run' | 'sprint';
  const goes = (from: [number, number, number], pts: readonly [number, number][], pace: Pace) => {
    const yaw = yawOf({ x: pts[0][0] - from[0], y: 0, z: pts[0][1] - from[2] });
    const M: Level = { ...L, spawns: { ...L.spawns, player: { x: from[0], y: ph.groundHeight(from[0], from[2], from[1] + 0.3).y, z: from[2] }, playerYaw: yaw, enemies: [] } };
    const sim = new Sim(M, { activation: true }), p = components.createPlayer(sim, M), track: { x: number; y: number; z: number }[] = [];
    for (const [x, z] of pts) {
      let n = 0;
      for (; n < 1200 && Math.hypot(p.pos.x - x, p.pos.z - z) > 0.4; n++) {
        const i = emptyInput(), y = yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
        i.move = { x: 0, y: pace === 'walk' ? 0.45 : 1 };
        i.down.forward = true;
        if (pace === 'sprint') i.down.sprint = true;
        i.cameraYaw = y;
        i.cameraPos = { x: p.pos.x - 4 * Math.sin(y), y: p.pos.y + 2.4, z: p.pos.z - 4 * Math.cos(y) };
        i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
        sim.step(i, FIXED_DT);
        track.push({ ...p.pos });
      }
      if (n >= 1200) return { there: false, at: `held at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) before (${x}, ${z})`, pos: { ...p.pos }, track };
    }
    return { there: true, at: '', pos: { ...p.pos }, track };
  };
  // (the grille has no watchdog: its gate waits for three keepers by name, so it stays shut for good if one of them cannot be reached)
  describe('he reaches each of the three keepers on foot from the entrance', () => {
    const WAYS: Record<number, [number, number][]> = {
      3080: [[0, 851], [6, 858], [12, 867]],
      3081: [[0, 851], [-1, 862], [-13, 872]],
      3084: [[0, 851], [-4, 857], [-7.75, 857], [-7.75, 847.5], [-11, 847.5], [-12.9, 848.8]],
    };
    it('they are the gate\'s keepers', () => expect([COURT_GATE.keepers, COURT_GATE.only]).toEqual([true, Object.keys(WAYS).map(Number)]));
    for (const [id, way] of Object.entries(WAYS)) for (const pace of ['run', 'sprint'] as Pace[]) it(`${id}, at a ${pace}`, () => {
      const g = goes([0, 73, 838], way, pace), post = COURT_POSTS.find((q) => q.id === Number(id))!;
      expect(g.at).toBe('');
      expect(Math.hypot(g.pos.x - post.at[0], g.pos.z - post.at[2])).toBeLessThan(0.6);
      expect(Math.abs(g.pos.y - post.at[1]), 'on his floor').toBeLessThan(0.2);
    }, T);
  });
  it('up the great stair every line passes the shrine at its head within its reach, 20 of 20', () => {
    const S = COURT_HEAD_SHRINE, bad: string[] = [];
    let n = 0;
    for (const x0 of [-7.4, -4, 0, 4, 7.4]) for (const [x1, pace] of [[-3, 'walk'], [3, 'run'], [0, 'sprint'], [x0 > 0 ? 3 : -3, 'sprint']] as [number, Pace][]) {
      const g = goes([x0, 69.6, 902.3], [[x1, 914.3], [x1 * 0.6, 916.4]], pace), near4 = Math.min(...g.track.map((q) => Math.hypot(q.x - S.x, q.z - S.z)));
      n++;
      if (!g.there || near4 >= 4) bad.push(`from x ${x0} to ${x1}, ${pace}: ${g.at || 'arrives'}, nearest ${near4.toFixed(2)} m`);
    }
    expect(n).toBe(20);
    expect(bad).toEqual([]);
  }, T);
  it('the landing is level, and the shrine has its floor and room there', () => {
    const G = COURT.great, bad: string[] = [];
    for (let x = G.x0 + 0.4; x < G.x1; x += 0.4) for (let z = G.z1 + 0.1; z < G.head + 1; z += 0.4) { if (z > COURT.headScreens.z0 - 0.1 && z < COURT.headScreens.z1 + 0.1 && Math.abs(x) > 3.4) continue; if (z > 915.9 && Math.abs(x) > 2.9) continue; const y = ph.groundHeight(x, z, G.top + 0.3).y; if (Math.abs(y - G.top) > 0.05) bad.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) at ${y.toFixed(2)}`); }
    expect(bad).toEqual([]);
    const S = COURT_HEAD_SHRINE;
    expect(ph.isFree(box3(S.x - 0.5, S.y + 0.02, S.z - 0.5, S.x + 0.5, S.y + 2, S.z + 0.5))).toBe(true);
    expect(L.solids.filter((q) => q.tag === 'walk-deck' && q.box.max.x > COURT_SPACE.x0 && q.box.min.x < COURT_SPACE.x1 && q.box.max.z > COURT_SPACE.z0 && q.box.min.z < COURT_SPACE.z1).map(show), 'no wall walk over the court (it would cut the gate\'s box)').toEqual([]);
  });
});
