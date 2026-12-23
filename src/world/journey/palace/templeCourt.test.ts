// THE TEMPLE's COURT (`templeCourt.ts`), seed 1, its switch on for this file's one build only: with the switch off nothing has changed; its pieces
// neither overlap nor leave a slot; its stairs can be climbed; nothing in it is a perch; its closing walls have no hole; its posts have room.
// What needs World Terrain's new ground (the level court, the pond, the great stair's cut) waits as `it.todo`.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { buildJourney } from '../../ascent/journey';
import { PALACE_STAGES } from './palace';
import { COURT_GATE, COURT_POSTS, TEMPLE_COURT, TEMPLE_COURT_OF, type TempleCourtBuilt } from './templeCourt';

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
    expect(PALACE_STAGES.templeCourt, 'the switch is off by default').toBe(false);
    PALACE_STAGES.templeCourt = true;
    try { L = buildJourney(1); } finally { PALACE_STAGES.templeCourt = false; }
    C = TEMPLE_COURT_OF.get(L)!;
    ph = new PhysicsWorld(L);
    near = L.solids.filter((s) => s.box.max.x > -34 && s.box.min.x < 48 && s.box.max.z > 830 && s.box.min.z < 922);
  }, T);

  it('with the switch off the level is the one built without the call', async () => {
    const off = buildJourney(1);
    expect(TEMPLE_COURT_OF.has(off)).toBe(false);
    // THE CONTROL: the same sources, the switch ON, the call itself doing nothing
    vi.resetModules();
    vi.doMock('./templeCourt', async (original) => ({ ...(await original<typeof import('./templeCourt')>()), buildTempleCourt: () => null }));
    try {
      const palace = await import('./palace'), journey = await import('../../ascent/journey');
      palace.PALACE_STAGES.templeCourt = true;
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
    expect(C.stairs.find((f) => f.name === 'pagoda stair')!.steps.length).toBe(TEMPLE_COURT.tower.stair.steps);
    const bad: string[] = [];
    for (const f of C.stairs) {
      expect(f.steps.length, f.name).toBeGreaterThan(0);
      const tops = f.steps.map((s) => s.box.max.y).sort((p, q) => p - q);
      if (f.name !== 'great stair') { // (its upper steps are left out where today's hill stands higher: the todo below)
        expect(tops[tops.length - 1], `${f.name}: its head`).toBeCloseTo(f.top, 6);
        [f.foot, ...tops].forEach((y, i, all) => { if (i && y - all[i - 1] > 0.3 + EPS) bad.push(`${f.name}: a riser of ${(y - all[i - 1]).toFixed(3)} m to ${y.toFixed(2)}`); });
      }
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

  it('nothing to stand on in the court over 68.3 but the way in, the wall walk and the pagoda', () => {
    // (the covered way's own floor and flight lead to the platform: they are part of "the platform and its stairs")
    const WAY_IN = new Set(['platform', 'covered way floor', 'covered way stair', 'entrance stair', 'step down']);
    // (the one flight of the south wall walk that stays; its deck and parapet stand south of z 836.5)
    const K = TEMPLE_COURT.keptFlight;
    const walk = (s: Solid) => s.tag === 'walk-stair' && s.box.min.x > K.x0 && s.box.max.x < K.x1 && s.box.max.z < K.z1;
    const bad: string[] = [];
    for (const s of near) {
      const B = s.box;
      if (B.max.x <= -28 + EPS || B.min.x >= 43 - EPS || B.max.z <= 836.5 + EPS || B.min.z >= 895 - EPS) continue;
      if (B.max.y <= 68.3 + EPS || isUnstandableTop(s) || walk(s) || WAY_IN.has(C.partOf.get(s.id) ?? '') || C.partOf.get(s.id) === 'pagoda stair' || s.tag?.startsWith('pagoda')) continue;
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
    const { inner, west, east, gatehouse } = TEMPLE_COURT, bar = COURT_GATE.bar[0];
    for (let x = inner.west[0]; x <= inner.east[1] + EPS; x += 0.25) {
      const opening = x > bar.min.x && x < bar.max.x;
      column('inner wall', x, (inner.z0 + inner.z1) / 2, inner.top, opening ? gatehouse.head : undefined);
    }
    // (the hall's own wall raised, the stair tower S3, then the court's own; at z 903 the last stairwell's south wall takes over)
    for (let z = west.raised[0]; z <= west.own.z1 + EPS; z += 0.25) column('west wall', -28.5, z, west.top);
    for (let z = east.z0; z <= east.z1 + EPS; z += 0.25) column('east wall', (east.x0 + east.x1) / 2, z, east.top);
    expect(holes).toEqual([]);
  });

  describe('every post has a floor and room for a body', () => {
    for (const p of COURT_POSTS) {
      const [x, y, z] = p.at, what = `${p.id}, ${p.class}, at (${x}, ${y}, ${z})`;
      if (p.id === 3080) {
        it.todo(`${what}: he stands on the pond, whose basin (67.7) is World Terrain's; today the garden's island is there`);
        continue;
      }
      it(what, () => {
        const floor = ph.groundHeight(x, z, y + 0.1).y;
        expect(Math.abs(floor - y), `the floor under him, ${floor.toFixed(3)}`).toBeLessThanOrEqual(0.1);
        expect(ph.isFree(box3(x - 0.5, floor + 0.01, z - 0.5, x + 0.5, floor + 2, z + 0.5)), 'room for a body 0.5 in radius and 2 high').toBe(true);
      });
    }
  });

  it.todo("the great stair's 34 risers from 68 to 78: its upper steps are inside today's hill until World Terrain cuts x −9 … 9, z 897 … 915");
  it.todo('no ground in the court over 68.3 (the island, the banks and the terrace face): the level court at 68 is World Terrain’s');
});
