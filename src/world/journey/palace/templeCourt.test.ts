// THE TEMPLE's COURT (`templeCourt.ts`), seed 1, on World Terrain's ground: both switches on for this file's one build only. With the switch off nothing
// has changed; its pieces neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a perch but the way in and the terrace; the
// terrace is level with the pagoda's upper room, open to the sky and 40 m from the gatehouse and the drum tower; its closing walls have no hole and
// are all of one kind; its posts have room.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { pagodaRoofs, SLIDE_TOP_MAX_WIDTH } from '../../slideTop';
import { COPING } from './copings';
import { COURT, COURT_GATE, COURT_POSTS, COURT_SPACE, courtStands, ENTRANCE_SHRINE, TEMPLE_COURT_OF, TEMPLE_COURT_ON, type TempleCourtBuilt } from './templeCourt';

const T = 3_600_000;
const EPS = 1e-6;
type Axis = 'x' | 'z';
const show = (s: Solid) => `#${s.id} ${s.tag} (${s.box.min.x}, ${s.box.min.y.toFixed(2)}, ${s.box.min.z}) … (${s.box.max.x}, ${s.box.max.y.toFixed(2)}, ${s.box.max.z})`;
const holds = (s: Solid, x: number, y: number, z: number) => x >= s.box.min.x - EPS && x <= s.box.max.x + EPS && y >= s.box.min.y - EPS && y <= s.box.max.y + EPS && z >= s.box.min.z - EPS && z <= s.box.max.z + EPS;

describe("the temple's court (seed 1)", () => {
  let L: Level, C: TempleCourtBuilt, ph: PhysicsWorld;
  /** everything in and round the court, the great stair and the forecourt's south end */
  let near: Solid[];
  beforeAll(() => {
    expect([TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on], 'the switches are off by default').toEqual([false, false]);
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    try { L = buildJourney(1); } finally { TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = false; }
    C = TEMPLE_COURT_OF.get(L)!;
    ph = new PhysicsWorld(L);
    near = L.solids.filter((s) => s.box.max.x > -34 && s.box.min.x < 48 && s.box.max.z > 830 && s.box.min.z < 922);
  }, T);

  it('with the switch off the level is the one built without the call', async () => {
    const off = buildJourney(1);
    expect(TEMPLE_COURT_OF.has(off)).toBe(false);
    expect([courtStands(off), courtStands(L)]).toEqual([false, true]);
    // THE CONTROL: the same sources, the switch ON, the call itself doing nothing
    vi.resetModules();
    vi.doMock('./templeCourt', async (original) => ({ ...(await original<typeof import('./templeCourt')>()), buildTempleCourt: () => null }));
    try {
      const court = await import('./templeCourt'), journey = await import('../../ascent/journey');
      court.TEMPLE_COURT_ON.on = true;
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
    expect(C.stairs.map((f) => f.name)).toEqual(['covered way stair', 'entrance stair', 'step down', 'great stair', 'pagoda stair']);
    expect(C.stairs.find((f) => f.name === 'pagoda stair')!.steps.length).toBe(COURT.pagoda.stair.steps);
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

  it('nothing to stand on in the court over 68.3 but the way in, the wall walk, the pagoda and its terrace', () => {
    // (the covered way's own floor and flight lead to the platform: they are part of "the platform and its stairs")
    const MAY = new Set(['platform', 'covered way stair', 'entrance stair', 'step down', 'pagoda', 'pagoda stair', 'terrace']);
    const may = (s: Solid) => MAY.has(C.partOf.get(s.id) ?? '') || s.tag === 'court-platform' || s.tag?.startsWith('pagoda');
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

  describe('the terrace', () => {
    const T = COURT.terrace;
    it('is level with the ring and the floor of the upper door: from the room to its middle without a step over 0.05 m', () => {
      const top = pagodaRoofs(L)[0].box.max.y, body = { pos: { x: -16, y: top, z: 849.6 }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 }, bad: string[] = [];
      const to = { x: (T.x0 + T.x1) / 2, z: (T.z0 + T.z1) / 2 }, dt = 1 / 60;
      for (let i = 0; i < 1200 && Math.hypot(to.x - body.pos.x, to.z - body.pos.z) > 0.06; i++) {
        // (straight out through the door, then to the middle)
        const d = body.pos.x < T.x0 ? { x: 1, z: 0 } : { x: to.x - body.pos.x, z: to.z - body.pos.z }, l = Math.hypot(d.x, d.z), y = body.pos.y;
        Object.assign(body.vel, { x: (3 * d.x) / l, y: -1, z: (3 * d.z) / l });
        const c = ph.moveAndCollide(body, dt, { wasGrounded: true, stepHeight: 0.05, snapDown: 0.05 });
        if (!c.grounded || Math.abs(body.pos.y - y) > 0.05 || Math.abs(body.pos.y - top) > 0.05) { bad.push(`at (${body.pos.x.toFixed(2)}, ${body.pos.y.toFixed(3)}, ${body.pos.z.toFixed(2)})${c.grounded ? '' : ', no floor'}`); break; }
      }
      expect(bad).toEqual([]);
      expect(Math.hypot(to.x - body.pos.x, to.z - body.pos.z), 'he got there').toBeLessThanOrEqual(0.06);
    });
    it('has nothing over it for 4.5 m but its own railing', () => {
      const top = pagodaRoofs(L)[0].box.max.y;
      const over = L.solids.filter((s) => s.tag !== 'court-rail' && s.box.max.x > T.x0 + EPS && s.box.min.x < T.x1 - EPS && s.box.max.z > T.z0 + EPS && s.box.min.z < T.z1 - EPS && s.box.max.y > top + EPS && s.box.min.y < top + 4.5 - EPS);
      expect(over.map(show)).toEqual([]);
    });
    it('is at least 40 m from the gatehouse and from the drum tower, at every point', () => {
      for (const name of ['gatehouse', 'drum tower']) {
        const own = C.added.filter((s) => C.partOf.get(s.id) === name);
        expect(own.length, name).toBeGreaterThan(0);
        const d = Math.min(...own.map((s) => Math.hypot(Math.max(s.box.min.x - T.x1, T.x0 - s.box.max.x, 0), Math.max(s.box.min.z - T.z1, T.z0 - s.box.max.z, 0))));
        expect(d, name).toBeGreaterThanOrEqual(40 - EPS);
      }
    });
    it('lies in the court’s space, whoever stands on it', () => {
      const top = pagodaRoofs(L)[0].box.max.y;
      expect(T.x0 >= COURT_SPACE.x0 && T.x1 <= COURT_SPACE.x1 && T.z0 >= COURT_SPACE.z0 && T.z1 <= COURT_SPACE.z1 && top > COURT_SPACE.y0 && top < COURT_SPACE.y1).toBe(true);
    });
  });

  it('the barracks, the storehouse and the stable end at 73.5', () => {
    for (const name of ['barracks', 'storehouse', 'stable']) expect(Math.max(...C.added.filter((s) => C.partOf.get(s.id) === name).map((s) => s.box.max.y)), name).toBe(73.5);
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
    floor('the platform', COURT.platform.x0, COURT.platform.z0, COURT.platform.x1, COURT.platform.z1, 73);
    floor('the covered way', COURT.way.x0, COURT.way.z0 + COURT.way.wall, COURT.way.x1, COURT.way.z1 - COURT.way.wall, 70);
    expect(bad).toEqual([]);
    for (const [x, y, z] of [[-24, 68, 900], [-16, 68, 902], [16, 68, 902], [34, 68, 902], [34, 68, 911], [22, 70.5, 834.5]]) expect(touched(x, y, z), `(${x}, ${z})`).toBe(true);
  });

  describe('every post has a floor and room for a body', () => {
    for (const p of COURT_POSTS) {
      const [x, y, z] = p.at;
      it(`${p.id}, ${p.class}, at (${x}, ${y}, ${z})`, () => {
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

  it('no ground in the court over 68.3, and the gatehouse’s passage is level', () => {
    const bad: string[] = [];
    for (let x = COURT_SPACE.x0; x <= COURT_SPACE.x1; x += 0.5) for (let z = COURT_SPACE.z0; z <= COURT_SPACE.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (y > 68.3) bad.push(`(${x}, ${z}) at ${y.toFixed(2)}`); }
    const G = COURT.gatehouse;
    for (let x = G.open[0]; x <= G.open[1]; x += 0.5) for (let z: number = G.z0; z <= G.z1; z += 0.5) { const y = ph.terrainHeight(x, z); if (Math.abs(y - 68) > 0.02) bad.push(`the passage (${x}, ${z}) at ${y.toFixed(2)}`); }
    expect(bad.slice(0, 20)).toEqual([]);
  });
});
