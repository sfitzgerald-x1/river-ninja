// THE TEMPLE's COURT (`templeCourt.ts`), seed 1, on World Terrain's ground: both switches on for this file's builds only. With the switch off nothing has
// changed; its pieces neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a perch but the way in and the pagoda; its closing walls
// have no hole and are all of one kind; its west side sheds him from the floor to the top, with the audience hall in either place. The pagoda has its own
// tests, and so have the people (their posts, the way to the keepers).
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
import { SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { LEG4 } from '../leg4';
import { COPING } from './copings';
import { HALL_FIRST_ON, hallIsFirst } from './hallIsFirst';
import { LADDER } from './kit';
import { WEST } from './westWing';
import { COURT, COURT_GATE, COURT_HEAD_SHRINE, COURT_SPACE, courtStands, ENTRANCE_SHRINE, MAINS, TEMPLE_COURT_OF, TEMPLE_COURT_ON, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000;
const EPS = 1e-6;
type Axis = 'x' | 'z';
const show = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;
/** the shortest way between a rect seen from above and any of these solids */
const apart = (r: { x0: number; z0: number; x1: number; z1: number }, of: readonly Solid[]) => Math.min(...of.map((s) => Math.hypot(Math.max(s.box.min.x - r.x1, r.x0 - s.box.max.x, 0), Math.max(s.box.min.z - r.z1, r.z0 - s.box.max.z, 0))));
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS;

describe("the temple's court (seed 1)", () => {
  let L: Level, off: Level, C: TempleCourtBuilt, ph: PhysicsWorld;
  /** the court with the audience hall in its other place (`HALL_FIRST_ON` turned over) */
  let other: Level;
  /** everything in and round the court, the great stair and the forecourt's south end */
  let near: Solid[];
  const around = (l: Level) => l.solids.filter((s) => s.box.max.x > -34 && s.box.min.x < 48 && s.box.max.z > 830 && s.box.min.z < 922);
  beforeAll(() => {
    // (whatever the switches ship as: the levels are built here, and the switches go back to what they were)
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    expect(shipped[0], 'the court and its ground go on together').toBe(shipped[1]);
    try {
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
      L = buildJourney(1);
      HALL_FIRST_ON.on = !shipped[2];
      other = buildJourney(1);
      HALL_FIRST_ON.on = shipped[2];
      TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = false;
      off = buildJourney(1);
    } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
    C = TEMPLE_COURT_OF.get(L)!;
    ph = new PhysicsWorld(L);
    near = around(L);
  }, T);
  /** both places of the hall, each with its name */
  const both = () => [L, other].map((l) => ({ l, name: hallIsFirst(l) ? 'the hall first' : 'the hall where it was' }));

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

  it('no gap of 0.5 to 1 m between any two pieces, with the hall in either place', () => {
    // (a gap counts where its middle is open, over the ground, with both sides more than a step over the floor there)
    const bad: string[] = [];
    // (the slot gorge's remains north of z 912, x 50 … 61, are no part of the court; two pieces of the palace it never touched are the palace's own matter)
    for (const { l, name } of both()) {
      const C = TEMPLE_COURT_OF.get(l)!, ph = new PhysicsWorld(l), near = around(l);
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
            if (open()) bad.push(`${name}: ${gap.toFixed(2)} m along ${n}: ${show(a)} — ${show(b)}`);
          }
        }
    }
    expect(bad).toEqual([]);
  });

  it('every stair: risers of at most 0.3 m, and 2 m clear over every tread', () => {
    expect(C.stairs.map((f) => f.name)).toEqual(['covered way stair', 'entrance stair', 'step down', 'great stair', 'pagoda stair']);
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

  it('nothing to stand on in the court over 68.3 but the way in, the wall walk, and in the pagoda and on its balcony', () => {
    // (the covered way's own floor and flight lead to the platform: they are part of "the platform and its stairs")
    const MAY = new Set(['platform', 'covered way stair', 'entrance stair', 'step down', 'pagoda', 'pagoda stair']);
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

  it('the barracks: their ridge at 73.5, a shut door flush in the south face, and 1 m free before the foot of the rock', () => {
    const B = COURT.barracks, D = B.door, own = C.added.filter((s) => C.partOf.get(s.id) === 'barracks'), bad: string[] = [];
    expect(Math.max(...own.map((s) => s.box.max.y))).toBe(73.5);
    expect([Math.min(...own.map((s) => s.box.min.x)), Math.max(...own.map((s) => s.box.max.x)), Math.min(...own.map((s) => s.box.min.z)), Math.max(...own.map((s) => s.box.max.z))]).toEqual([17, 41, 877, 885]);
    const leaves = own.filter((s) => s.tag === 'court-door').sort((p, q) => p.box.min.x - q.box.min.x);
    expect(leaves.map((s) => [s.box.min.x, s.box.max.x, s.box.min.z, s.box.max.z, s.box.max.y])).toEqual([[27, 29, 877, 877.3, 71], [29, 31, 877, 877.3, 71]]);
    // (the body behind the leaves, and the whole front filled: no ledge, no niche)
    for (let x = B.x0 + 0.1; x < B.x1; x += 0.2) for (let y = 68.1; y < 72.4; y += 0.2) for (const z of [B.z0 + 0.05, B.z0 + D.deep + 0.05]) if (!own.some((s) => holds(s, x, y, z))) bad.push(`open at (${x.toFixed(1)}, ${y.toFixed(1)}, ${z})`);
    for (let z: number = B.z0; z <= B.z1; z += 0.25) for (const x of [41.05, 41.5, 41.95]) {
      const g = ph.terrainHeight(x, z);
      if (Math.abs(g - 68) > 0.02) bad.push(`the ground beside it at (${x}, ${z}): ${g.toFixed(2)}`);
      for (let y = 68.1; y < 74; y += 0.5) { const s = near.find((q) => holds(q, x, y, z)); if (s) bad.push(`in the way at (${x}, ${y.toFixed(1)}, ${z}): ${show(s)}`); }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it("the stone lantern: 1 by 1 m, 3 m high, it sheds, main's lantern in its middle, and nothing else within 3 m", () => {
    const Q = COURT.lantern, own = L.solids.filter((s) => s.tag === 'court-lantern'), x = 8.5, z = 860;
    expect(own.length).toBe(1);
    const { box: B, material, slideTop } = own[0];
    expect([B.min.x, B.max.x, B.min.z, B.max.z, B.max.y, material, slideTop]).toEqual([8, 9, 859.5, 860.5, 71, 'stone', true]);
    expect(Math.abs(ph.terrainHeight(x, z) - 68), 'the floor it stands on').toBeLessThan(0.02);
    expect(B.min.y, 'from under the floor').toBeLessThan(68);
    expect(L.solids.filter((s) => s !== own[0] && apart(Q, [s]) < 3).map(show)).toEqual([]);
    const M = MAINS.lantern, at = (l: Level, px: number, pz: number) => l.decor.filter((d) => d.kind === M.kind && Math.hypot(d.pos.x - px, d.pos.z - pz) < 0.05);
    expect(at(off, M.pos.x, M.pos.z).map((d) => [d.yaw, d.scale, d.seed])).toEqual([[M.yaw, M.scale, M.seed]]);
    expect(at(L, M.pos.x, M.pos.z)).toEqual([]);
    expect(at(L, x, z).map((d) => [d.yaw, d.scale, d.seed, d.tag])).toEqual([[M.yaw, M.scale, M.seed, M.tag]]);
    // (one of it: another with its seed would be the same record set up twice)
    expect(L.decor.filter((d) => d.kind === M.kind && d.seed === M.seed && d.tag === M.tag).length).toBe(1);
  });

  describe('the west side gives no hold', () => {
    const I = COURT.ice, S3 = WEST.s3, back = I.x - I.deep;
    const west = (l: Level) => l.solids.filter((s) => s.box.max.x > -43 && s.box.min.x < -27 && s.box.max.z > 832 && s.box.min.z < 904);
    const S3_TOP = WEST.top;
    /** how high the west side is at z: the hall's wall, the same raised, the stair tower, the court's own wall */
    const topAt = (z: number) => (z < COURT.west.raised[0] ? 82 : z < S3.z0 ? COURT.west.top : z < S3.z1 ? S3_TOP : COURT.west.top);
    /** the wall walk's deck lies before the wall's south end */
    const floorAt = (z: number) => (z < COURT.stepDown.z1 ? LADDER.deck : COURT.floor);
    /** every metre from the floor to the top, and just under the top */
    const heights = (from: number, top: number) => [...Array.from({ length: Math.ceil(top - from - 0.1) }, (_, k) => from + 0.1 + k), top - 0.05];
    it('its outer half metre is filled and sheds him, every 0.25 m and at every metre of height, and nothing is hollow behind it', () => {
      const bad: string[] = [];
      let n = 0;
      for (const { l, name } of both()) {
        const all = west(l);
        for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) for (const y of heights(floorAt(z), topAt(z))) {
          for (const x of [I.x - 0.02, I.x - I.deep / 2, back + 0.02]) {
            const at = all.filter((s) => holds(s, x, y, z));
            n++;
            if (at.length !== 1 || at[0].tag !== I.tag || !at[0].slideTop) bad.push(`${name}, (${x.toFixed(2)}, ${y.toFixed(2)}, ${z}): ${at.map(show).join(' and ') || 'open'}`);
          }
          if (!all.some((s) => holds(s, back - 0.02, y, z))) bad.push(`${name}, hollow at (${back - 0.02}, ${y.toFixed(2)}, ${z})`);
        }
      }
      expect(n).toBeGreaterThan(20_000);
      expect(bad.slice(0, 10)).toEqual([]);
    });
    it('the ice is drawn on what sheds and on nothing else: each layer half a metre deep', () => {
      for (const { l, name } of both()) {
        const ice = l.solids.filter((s) => s.tag === I.tag);
        expect(ice.length, name).toBe(I.pieces + 3);
        expect(ice.filter((s) => !s.slideTop || Math.abs(Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) - I.deep) > EPS).map(show), name).toEqual([]);
      }
    });
    it('coping and layer end at the same height', () => {
      const bad: string[] = [];
      for (const { l, name } of both()) {
        const all = west(l), top = (of: string, x: number, z: number) => Math.max(...all.filter((s) => s.tag === of && x > s.box.min.x && x < s.box.max.x && z > s.box.min.z && z < s.box.max.z).map((s) => s.box.max.y));
        for (let z = I.z[0] + 0.125; z < I.z[1]; z += 0.25) {
          if (z > S3.z0 && z < S3.z1) continue; // (the tower has no coping: its flat top)
          const a = top(COPING.tag, back - 0.02, z), b = top(I.tag, back + 0.02, z);
          if (Math.abs(a - topAt(z)) > EPS || Math.abs(b - topAt(z)) > EPS) bad.push(`${name}, z ${z}: the coping at ${a}, the ice at ${b}, not ${topAt(z)}`);
        }
      }
      expect(bad.slice(0, 10)).toEqual([]);
    });
    it("the stair tower's south edge sheds him, its passage is open, and its flat top is as it was", () => {
      const bad: string[] = [], [p0, p1] = S3.pass;
      for (const { l, name } of both()) {
        const all = west(l), at = (x: number, y: number, z: number) => all.filter((s) => holds(s, x, y, z));
        for (let x = S3.x0 + 0.1; x < S3.x1; x += 0.25) {
          const passage = x > p0 && x < p1;
          for (const z of [S3.z0 + 0.02, S3.z0 + I.deep - 0.02]) for (const y of heights(passage ? S3.ceiling : COURT.floor, S3_TOP)) {
            const here = at(x, y, z);
            // (the hall's west wall, x −42 … −41, has always run 3 m into the tower: it lies inside the layer there)
            if (!here.some((s) => s.tag === I.tag && s.slideTop) || (x > -41 + EPS && here.some((s) => !s.slideTop))) bad.push(`${name}, (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}): ${here.map(show).join(' and ') || 'open'}`);
          }
          // (over its flight's treads there, 70 at most)
          if (passage) for (let y = 70.1; y < S3.ceiling; y += 0.5) if (at(x, y, S3.z0 + 0.25).length) bad.push(`${name}, the passage is shut at (${x.toFixed(2)}, ${y.toFixed(2)})`);
        }
        for (let x = S3.x0 + 0.1; x < back; x += 0.5) for (let z = S3.z0 + I.deep + 0.1; z < S3.z1; z += 0.5) {
          const here = at(x, S3_TOP, z);
          if (here.length !== 1 || here[0].tag !== 'stair-tower' || here[0].slideTop) bad.push(`${name}, its top at (${x.toFixed(2)}, ${z.toFixed(2)}): ${here.map(show).join(' and ') || 'open'}`);
        }
      }
      expect(bad.slice(0, 10)).toEqual([]);
    });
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

  it('the shrine at the entrance has a floor and room for a body', () => {
    const { x, y, z } = ENTRANCE_SHRINE;
    expect(Math.abs(ph.groundHeight(x, z, y + 0.1).y - y)).toBeLessThanOrEqual(0.05);
    expect(ph.isFree(box3(x - 0.5, y + 0.01, z - 0.5, x + 0.5, y + 2, z + 0.5))).toBe(true);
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
    // (the west side sheds him now; the east wall holds: from the entrance platform the Movement Audit's flights along it left 6.49 m)
    expect(faces.map((q) => [q.x, q.side, q.parts])).toEqual([[COURT.east.x0, 'west', 'east wall']]);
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
    const ON: Record<string, { x0: number; z0: number; x1: number; z1: number }> = { barracks: COURT.barracks, 'covered way': { ...COURT.way, x0: COURT.way.stair[0] }, 'its crossing': { x0: COURT.way.x0, z0: COURT.corridor.z0, x1: COURT.way.stair[0], z1: COURT.way.z1 }, 'its corridor': { ...COURT.corridor, z1: COURT.corridor.z1 + COURT.way.wall } };
    it('no course is wider than was tried, and each is at least 0.3 m from the next', () => {
      const bad: string[] = [];
      for (const [name, r] of Object.entries(ON)) {
        // (every one of them runs along x: its courses lie side by side across z)
        const mid = (r.x0 + r.x1) / 2, runs: { top: number; wide: number }[] = [];
        for (let u = r.z0 + 0.005; u < r.z1; u += 0.01) { const top = topAt(mid, u), last = runs[runs.length - 1]; if (last && Math.abs(last.top - top) < EPS) last.wide += 0.01; else runs.push({ top, wide: 0.01 }); }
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
    it('dropped on the west side, along the line where coping and ice meet, with the hall in either place', () => {
      // (not beside a higher piece, where his start would lie in it: the wall steps up at z 853, the stair tower stands from z 866 to 876)
      const I = COURT.ice, W = COURT.west, starts: { x: number; y: number; z: number }[] = [], x = I.x - I.deep;
      for (let z = I.z[0] + 0.6; z < W.raised[0] - 0.4; z += 1.5) starts.push({ x, y: 82 + 2, z });
      for (let z = W.raised[0] + 0.5; z < W.raised[1] - 0.4; z += 1.5) starts.push({ x, y: W.top + 2, z });
      for (let z = W.own.z0 + 0.5; z < I.z[1]; z += 1.5) starts.push({ x, y: W.top + 2, z });
      for (const { l, name } of both()) {
        const got = drops(l, starts);
        console.log('DROPS', `the west side, ${name}`, JSON.stringify(got));
        expect(got.tries, name).toBeGreaterThan(150);
        expect(got, name).toMatchObject({ back: 0, stays: 0, moved: 0, first: '' });
        // (the two together are 1 m wide: steering straight off it he is past it before he is down, so only a part of them touch)
        expect(got.touched / got.tries, `${name}: he was on it`).toBeGreaterThan(0.3);
      }
    }, T);
    it('THE CONTROL: on a level roof as wide as the barracks the same drops are put back', () => {
      const B = COURT.barracks, ids = new Set(roofs().filter((s) => s.box.min.x >= B.x0 - EPS && s.box.max.x <= B.x1 + EPS && s.box.min.z >= B.z0 - EPS && s.box.max.z <= B.z1 + EPS).map((s) => s.id));
      expect(ids.size).toBe(6);
      const level: Level = { ...L, solids: L.solids.map((s) => (ids.has(s.id) ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, B.top, s.box.max.z) } : s)) };
      const starts = [21, 25, 29, 33, 37].flatMap((x) => [879, 881, 883].map((z) => ({ x, y: B.top + 2, z }))), got = drops(level, starts);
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
