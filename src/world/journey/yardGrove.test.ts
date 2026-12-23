// THE GROVE WEST OF THE STABLES' YARD (yardGrove.ts), on the finished journey against the same build without it, seeds 1-3: the same play
// to the last record; nothing in a place kept free; no rows; gaps between the stems at eye height and leaves above it; the sight from the
// road; how much is drawn near any path; and two builds alike. One line per seed: GROVE.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Decor, Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { trunkHalfWidth, trunkRise } from '../metrics';
import { STRETCH_OF } from '../stretch';
import { GATEKEEPERS, gateLeaves } from './gatekeepers';
import { STABLES } from './stables';
import { crownHeight, inYardGrove, leafOverFoot, riseUnderCrown, YARD_GROVE, YARD_GROVE_BY, YARD_GROVE_OF, YARD_GROVE_ON, type YardGroveRecord } from './yardGrove';

const T = 1_800_000;
const G = GATEKEEPERS;
const F = YARD_GROVE.free;
const make = (seed: number, on: boolean): Level => {
  const was = YARD_GROVE_ON.on;
  YARD_GROVE_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    YARD_GROVE_ON.on = was;
  }
};
type P2 = { x: number; z: number };
type Rect = { x0: number; x1: number; z0: number; z1: number };
const toRect = (p: P2, r: Rect) => Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1));
const toLine = (p: P2, a: P2, b: P2) => {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
};
const spot = (d: Decor) => `#${d.id} ${d.kind} (${d.pos.x}, ${d.pos.z})`;
const pieces = (L: Level): Decor[] => {
  const ids = YARD_GROVE_OF.get(L)?.ids;
  return ids ? L.decor.filter((d) => d.id >= ids[0] && d.id <= ids[1]) : [];
};
/** the most of these points within `off` m of ONE straight line, any line: the best one can always be moved until two of the points lie
 *  exactly `off` from it, on the same side or on either, so those lines are all there is to try */
function mostOnALine(p: readonly P2[], off: number): number {
  let most = Math.min(p.length, 2);
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
    const r = Math.hypot(p[j].x - p[i].x, p[j].z - p[i].z);
    if (r === 0) continue;
    const ux = (p[j].x - p[i].x) / r, uz = (p[j].z - p[i].z) / r;
    for (const [a, b] of [[off, off], [-off, -off], [off, -off], [-off, off]]) {
      const k = (b - a) / r;
      if (Math.abs(k) > 1) continue;
      const m = Math.sqrt(1 - k * k);
      const nx = k * ux - m * uz, nz = k * uz + m * ux;
      let n = 0;
      for (const q of p) if (Math.abs((q.x - p[i].x) * nx + (q.z - p[i].z) * nz + a) <= off + 1e-9) n++;
      most = Math.max(most, n);
    }
  }
  return most;
}

it('the measure of a row finds one: a planted grid, and a line turned 20 degrees', () => {
  const grid: P2[] = [];
  for (let x = 0; x <= 8; x += 1.3) for (let z = 0; z <= 8; z += 1.3) grid.push({ x, z });
  expect(mostOnALine(grid, 0.15)).toBeGreaterThan(5);
  const line = [0, 1.3, 2.6, 3.9, 5.2, 6.5].map((t, i) => ({ x: t * Math.cos(0.35) + (i % 2 ? 0.1 : -0.1) * Math.sin(0.35), z: t * Math.sin(0.35) - (i % 2 ? 0.1 : -0.1) * Math.cos(0.35) }));
  expect(mostOnALine(line, 0.15)).toBe(6);
});

for (const seed of [1, 2, 3])
  describe(`the grove west of the yard, seed ${seed}`, () => {
    let off: Level;
    let on: Level;
    let R: YardGroveRecord;
    let mine: Decor[];
    let canes: Decor[];
    let hf: Heightfield;
    const ground = (x: number, z: number) => hf.height(x, z);
    const notes: string[] = [];
    const constants = JSON.stringify(YARD_GROVE);
    beforeAll(() => {
      off = make(seed, false);
      on = make(seed, true);
      R = YARD_GROVE_OF.get(on)!;
      mine = pieces(on);
      canes = mine.filter((d) => d.kind === 'bamboo');
      hf = new Heightfield(on.terrain);
      notes.push(`${R.canes} canes, ${R.under} low plants, ${R.rocks} rocks, ids ${R.ids?.join(' ... ')}; ${R.removed.length} old canes gone; not planted: ${R.left.near} too near, ${R.left.row} in a row, ${R.left.bank} under a bank, ${R.left.thinned} thinned; the lowest leaf ${R.lowestLeaf.toFixed(2)} m up`);
    }, T);
    afterAll(() => console.log(`GROVE seed ${seed}: ${notes.join('; ')}`));

    it('a. the same play: nothing but decor differs, and of that exactly the recorded pieces', () => {
      for (const k of new Set([...Object.keys(off), ...Object.keys(on)]) as Set<keyof Level>) if (k !== 'decor') expect(on[k], `Level.${k}`).toEqual(off[k]);
      expect(YARD_GROVE_OF.get(off)).toBeUndefined();
      const listed = (L: Level, by: string) => (STRETCH_OF.get(L)!.replaced ?? []).filter((q) => q.kind === 'decor' && q.by === by);
      expect(listed(off, YARD_GROVE_BY)).toEqual([]);
      const rec = listed(on, YARD_GROVE_BY);
      expect(rec.filter((q) => q.removed).map((q) => q.id)).toEqual(R.removed);
      expect(rec.filter((q) => q.added).map((q) => q.id)).toEqual(mine.map((d) => d.id));
      expect([R.canes, R.under, R.rocks], 'none of it cleared by the hunt').toEqual(['bamboo', 'grass', 'rock'].map((k) => mine.filter((d) => d.kind === k).length));
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.length).toBeLessThanOrEqual(YARD_GROVE.most);
      expect(new Set(on.decor.map((d) => d.id)).size, 'every id once').toBe(on.decor.length);
      // the old canes: bamboo inside the outline, all of it 
      const gone = new Set(R.removed);
      expect(off.decor.filter((d) => gone.has(d.id) && (d.kind !== 'bamboo' || !inYardGrove(d.pos.x, d.pos.z))).map(spot)).toEqual([]);
      expect(off.decor.filter((d) => d.kind === 'bamboo' && inYardGrove(d.pos.x, d.pos.z) && !gone.has(d.id)).map(spot)).toEqual([]);
      expect(on.decor.filter((d) => gone.has(d.id)).map(spot)).toEqual([]);
      // ALL OTHER DECOR, in its order, ids and all
      const own = new Set(mine.map((d) => d.id));
      const a = off.decor.filter((d) => !gone.has(d.id)), b = on.decor.filter((d) => !own.has(d.id));
      expect(b.length).toBe(a.length);
      expect(a.flatMap((d, i) => (JSON.stringify(b[i]) === JSON.stringify(d) ? [] : [`${spot(d)} is ${spot(b[i])}`])).slice(0, 6)).toEqual([]);
    });

    it('b. nothing stands in a place kept free', () => {
      const none = (rule: string, inIt: (d: Decor) => boolean) => expect(mine.filter(inIt).slice(0, 6).map(spot), rule).toEqual([]);
      const E = 1e-6;
      none('outside the outline', (d) => !inYardGrove(d.pos.x, d.pos.z));
      none('the paddock', (d) => toRect(d.pos, STABLES.paddock) < F.paddock - E);
      none("the four's floor", (d) => toRect(d.pos, G.floor) < F.floor - E);
      for (const r of G.roninGround) none("the ronin's ground", (d) => toRect(d.pos, r) < F.floor - E);
      for (const [who, { at: [x, z] }] of Object.entries(G.posts)) none(`the post of ${who}`, (d) => Math.hypot(d.pos.x - x, d.pos.z - z) < F.post - E);
      const shrine = on.checkpoints.find((c) => c.name === STABLES.names.shrine[1])!;
      none('the shrine', (d) => Math.hypot(d.pos.x - shrine.pos.x, d.pos.z - shrine.pos.z) < F.shrine - E);
      for (const p of on.paths ?? []) none(`the path ${p.id}`, (d) => p.points.some((q, i) => i > 0 && toLine(d.pos, p.points[i - 1], q) < F.path + p.width / 2 - E));
      const ph = new PhysicsWorld(on);
      none('the water', (d) => [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]].some(([x, z]) => !!ph.waterAt(d.pos.x + x, d.pos.z + z)));
      const solids = on.solids.map((s) => ({ top: s.box.max.y, x0: s.box.min.x, x1: s.box.max.x, z0: s.box.min.z, z1: s.box.max.z }));
      none('a solid', (d) => solids.some((s) => toRect(d.pos, s) < F.solid.off - E && s.top - ground(Math.max(s.x0, Math.min(s.x1, d.pos.x)), Math.max(s.z0, Math.min(s.z1, d.pos.z))) > F.solid.over));
      none('the bare face', (d) => hf.slopeDeg(d.pos.x, d.pos.z) >= YARD_GROVE.cane.slope);
      none("the cliff's edge", (d) => {
        for (let x = -3.5; x <= 3.5; x += 0.5) for (let z = -3.5; z <= 3.5; z += 0.5) if (Math.hypot(x, z) <= 3.5 && ground(d.pos.x + x, d.pos.z + z) < d.pos.y - F.cliff.drop - 0.01) return true;
        return false;
      });
      none('off the ground', (d) => Math.abs(d.pos.y - ground(d.pos.x, d.pos.z)) > 0.001);
      // (and each is what its leg and the drawing allow)
      none('leg 4', (d) => d.leg !== 4);
      none('low growth of 0.4 m and more', (d) => (d.kind === 'grass' && YARD_GROVE.drawn.sasa * d.scale >= 0.4) || (d.kind === 'rock' && YARD_GROVE.drawn.rock >= 0.4));
    });

    it('c. no rows, and the spacing varies', () => {
      const xs = canes.map((d) => d.pos.x), zs = canes.map((d) => d.pos.z);
      let worst = 0, windows = 0, fullest = 0, where = '';
      for (let x = Math.min(...xs) - 2; x < Math.max(...xs); x += 2) for (let z = Math.min(...zs) - 2; z < Math.max(...zs); z += 2) {
        const p = canes.filter((d) => d.pos.x >= x && d.pos.x <= x + 8 && d.pos.z >= z && d.pos.z <= z + 8).map((d) => d.pos);
        if (p.length < 12) continue;
        windows++;
        fullest = Math.max(fullest, p.length);
        const n = mostOnALine(p, 0.15);
        if (n > worst) (worst = n), (where = `(${x.toFixed(0)}, ${z.toFixed(0)})`);
      }
      const nearest = canes.map((d) => ({ x: d.pos.x, m: Math.min(...canes.filter((q) => q !== d).map((q) => Math.hypot(q.pos.x - d.pos.x, q.pos.z - d.pos.z))) }));
      const mean = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length;
      const all = nearest.map((q) => q.m);
      const spread = Math.sqrt(mean(all.map((m) => (m - mean(all)) ** 2))) / mean(all);
      const byX = [...nearest].sort((a, b) => b.x - a.x);
      const third = Math.floor(byX.length / 3);
      const [east, west] = [mean(byX.slice(0, third).map((q) => q.m)), mean(byX.slice(-third).map((q) => q.m))];
      notes.push(`${windows} windows of 12 canes and more (up to ${fullest}), at most ${worst} in a line${where ? ` at ${where}` : ''}; the nearest stem ${east.toFixed(2)} m off in the eastern third, ${west.toFixed(2)} m in the western, spread ${(spread * 100).toFixed(0)} %`);
      expect(windows, 'dense enough to measure').toBeGreaterThan(0);
      expect(worst).toBeLessThanOrEqual(5);
      expect(Math.min(...all)).toBeGreaterThanOrEqual(YARD_GROVE.cane.apart - 1e-9);
      expect(spread).toBeGreaterThan(0.25);
      expect(east, 'open toward the yard, closer at the cliff').toBeGreaterThan(west);
    }, T);

    it('c2. its southern edge is no line: bays and tongues, and single stems before it', () => {
      // every 3 m of its width: where the closed wood begins (four stems within 3 m of a stem), and the stems south of that
      const near = (d: Decor) => canes.filter((q) => q !== d && Math.hypot(q.pos.x - d.pos.x, q.pos.z - d.pos.z) < 3).length;
      const closed = canes.filter((d) => near(d) >= 4);
      const begins: number[] = [];
      let before = 0;
      for (let x = -46; x < -23; x += 3) {
        const at = (d: Decor) => d.pos.x >= x && d.pos.x < x + 3;
        const z = Math.min(...closed.filter(at).map((d) => d.pos.z));
        begins.push(z);
        before += canes.filter((d) => at(d) && d.pos.z < z - 1).length;
      }
      const steps = begins.slice(1).map((z, i) => Math.abs(z - begins[i]));
      notes.push(`the closed wood begins, west to east every 3 m, at z ${begins.map((z) => z.toFixed(0)).join(' ')}; ${before} stems before it, the southernmost at z ${Math.min(...canes.map((d) => d.pos.z)).toFixed(1)}`);
      expect(Math.max(...begins) - Math.min(...begins), 'from the deepest bay to the longest tongue').toBeGreaterThan(4);
      expect(steps.filter((q) => q > 1.5).length, 'places where it steps back or forth').toBeGreaterThanOrEqual(3);
      expect(before).toBeGreaterThanOrEqual(8);
      // (the user at (-21.5, 662) has the paddock and the fortress wall in view on his left)
      expect(canes.filter((d) => d.pos.z < 682 && d.pos.x > -22).map(spot)).toEqual([]);
    });

    it('d. at eye height he sees between the stems toward the yard; the leaves hang above him', () => {
      // 32 places through the grove, from its westernmost stems to its yard side, and 8 along that side
      const zs = canes.map((d) => d.pos.z), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const places: P2[] = [];
      const row = (z: number) => {
        const near = canes.filter((d) => Math.abs(d.pos.z - z) < 8).map((d) => d.pos.x);
        return near.length ? { west: Math.min(...near), east: Math.max(...near) } : { west: Math.min(...canes.map((d) => d.pos.x)), east: Math.max(...canes.map((d) => d.pos.x)) };
      };
      for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) { const z = z0 + ((j + 0.5) / 4) * (z1 - z0), r = row(z); places.push({ x: r.west + ((i + 0.5) / 8) * (r.east - r.west), z }); }
      for (let j = 0; j < 8; j++) { const z = z0 + ((j + 0.5) / 8) * (z1 - z0); places.push({ x: row(z).east + 0.5, z }); }
      expect(places.length).toBe(40);
      const Fl = G.floor, to = { x: (Fl.x0 + Fl.x1) / 2, z: (Fl.z0 + Fl.z1) / 2 };
      // (every cane of the level, not only the grove's)
      const stems = on.decor.filter((d) => d.kind === 'bamboo' && Math.hypot(d.pos.x - to.x, d.pos.z - to.z) < 110).map((d) => ({ ...d.pos, r: trunkHalfWidth('bamboo', d.scale), top: d.pos.y + trunkRise('bamboo', d.scale) }));
      const passes = (p: P2): number => {
        const at = [[Fl.x0, Fl.z0], [Fl.x0, Fl.z1], [Fl.x1, Fl.z0], [Fl.x1, Fl.z1]].map(([x, z]) => Math.atan2(z - p.z, x - p.x));
        const lo = Math.min(...at), hi = Math.max(...at), far = Math.hypot(to.x - p.x, to.z - p.z);
        const y0 = ground(p.x, p.z) + 1.6, y1 = ground(to.x, to.z) + 1.6;
        let free = 0;
        for (let k = 0; k <= 60; k++) {
          const a = lo + ((hi - lo) * k) / 60, c = Math.cos(a), s = Math.sin(a);
          // (a stem nearer than 0.3 m is where his head is)
          if (!stems.some((q) => { const t = (q.x - p.x) * c + (q.z - p.z) * s; return t > 0.3 && t < far && Math.abs((q.x - p.x) * s - (q.z - p.z) * c) < q.r && y0 + ((y1 - y0) * t) / far < q.top; })) free++;
        }
        return free / 61;
      };
      const share = places.map(passes);
      const mean = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length;
      // (one stem close before his face covers the whole floor, 40 m away: a step of 1 m to a side has to open it)
      const step = places.map((p, i) => Math.max(share[i], ...[-1, -0.5, 0.5, 1].map((d) => passes({ x: p.x, z: p.z + d }))));
      notes.push(`at eye height ${(mean(share) * 100).toFixed(0)} % of the rays from 40 places pass (through the grove ${(mean(share.slice(0, 32)) * 100).toFixed(0)} %, its yard side ${(mean(share.slice(32)) * 100).toFixed(0)} %; ${share.filter((q) => q >= 0.6).length} places of 60 % and more; the worst ${(Math.min(...share) * 100).toFixed(0)} %, after a step ${(Math.min(...step) * 100).toFixed(0)} %)`);
      expect(mean(share), 'of all rays').toBeGreaterThanOrEqual(0.6);
      expect(Math.min(...step), 'a wall from nowhere').toBeGreaterThanOrEqual(0.1);
      const leaf = canes.map((d) => leafOverFoot(d.scale) - riseUnderCrown(ground, d.pos.x, d.pos.z));
      expect(Math.min(...leaf)).toBeGreaterThanOrEqual(2.3);
      expect(R.lowestLeaf).toBeCloseTo(Math.min(...leaf), 9);
      expect(canes.filter((d) => trunkRise('bamboo', d.scale) > crownHeight(d.scale)).map(spot), 'no bare stem out of its own crown').toEqual([]);
    }, T);

    it('e. the sight from the road: no stem within 2 m of the lines to the four, the lock and the leaves', () => {
      const leaves = gateLeaves(on, ground);
      const marks: [string, P2][] = [
        ...Object.entries(G.posts).map(([who, p]) => [who, { x: p.at[0], z: p.at[1] }] as [string, P2]),
        ['the lock', { x: leaves[0].max.x, z: G.gate.z0 }],
        ...leaves.map((b, i) => [i ? 'the east leaf' : 'the west leaf', { x: (b.min.x + b.max.x) / 2, z: G.gate.z0 }] as [string, P2]),
      ];
      let least = Infinity;
      for (const [x, z] of G.comesIn) for (const [who, m] of marks) {
        const d = Math.min(...canes.map((c) => toLine(c.pos, { x, z }, m)));
        least = Math.min(least, d);
        expect(d, `from (${x}, ${z}) to ${who}`).toBeGreaterThanOrEqual(2);
      }
      notes.push(`the nearest stem ${least.toFixed(1)} m off the sight from the road`);
    });

    it("e2. from the user's spot west of the paddock no hay stands in the bamboo or before it, and three stacks stand at the stables", () => {
      // (the user: "move the hay back towards the stables and out of the bamboo")
      const eye = { x: -21.5, z: 662 };
      const hay = on.solids.filter((s) => s.tag === 'stable-hay').map((s) => ({ x0: s.box.min.x, x1: s.box.max.x, z0: s.box.min.z, z1: s.box.max.z }));
      const yard = { x0: Math.min(STABLES.paddock.x0, STABLES.yard.x0), x1: STABLES.yard.x1, z0: STABLES.yard.z0, z1: STABLES.yard.z1 };
      expect(hay).toHaveLength(3);
      const bearing = (p: P2) => (Math.atan2(p.x - eye.x, p.z - eye.z) * 180) / Math.PI;
      const bad: string[] = [];
      let near = Infinity, beside = Infinity;
      for (const h of hay) {
        const name = `the hay at (${h.x0}, ${h.z0})`, turns = [h.x0, h.x1].flatMap((x) => [h.z0, h.z1].map((z) => bearing({ x, z })));
        if (h.x0 < yard.x0 || h.x1 > yard.x1 || h.z0 < yard.z0 || h.z1 > yard.z1) bad.push(`${name} is not at the stables`);
        for (const c of canes) {
          const d = toRect(c.pos, h), turn = bearing(c.pos), gap = Math.max(Math.min(...turns) - turn, turn - Math.max(...turns));
          near = Math.min(near, d);
          beside = Math.min(beside, gap);
          if (d < 8) bad.push(`${name}: ${spot(c)} stands ${d.toFixed(1)} m from it`);
          if (gap < 1) bad.push(`${name}: ${spot(c)} is in line with it`);
        }
      }
      console.log(`GROVE seed ${seed}: hay ${hay.length} stacks, the nearest cane ${near.toFixed(1)} m from one; from his spot the nearest in line is ${beside.toFixed(1)} degrees beside one`);
      expect(canes.length).toBeGreaterThan(0);
      expect(bad).toEqual([]);
    });

    // (ONLY WHERE THE GROVE CAN ADD ANYTHING: at the points of a path with a piece of it within 140 m. The journey's densest place is the autumn at the
    //  stream bridge, 350 m south; the grove draws nothing there, and what stands there is not this row's to judge)
    it('f. what is drawn near any path the grove can be seen from stays within bounds', () => {
      const own = pieces(on);
      let judged = 0;
      const densest = (L: Level) => {
        const best = [60, 140].map((r) => ({ r, n: 0, at: '' }));
        for (const p of L.paths ?? []) {
          let next = 0, gone = 0;
          for (let i = 1; i < p.points.length; i++) {
            const a = p.points[i - 1], b = p.points[i], l = Math.hypot(b.x - a.x, b.z - a.z);
            for (; next <= gone + l; next += 10) {
              const t = l ? (next - gone) / l : 0, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
              if (!own.some((d) => (d.pos.x - x) ** 2 + (d.pos.z - z) ** 2 <= 19600)) continue;
              judged++;
              const n = [0, 0];
              for (const d of L.decor) { const q = (d.pos.x - x) ** 2 + (d.pos.z - z) ** 2; if (q <= 3600) n[0]++; if (q <= 19600) n[1]++; }
              best.forEach((m, k) => { if (n[k] > m.n) (m.n = n[k]), (m.at = `${p.id} (${x.toFixed(0)}, ${z.toFixed(0)})`); });
            }
            gone += l;
          }
        }
        return best;
      };
      const [now, was] = [densest(on), densest(off)];
      notes.push(`decor ${off.decor.length} -> ${on.decor.length}; ${now.map((m, k) => `densest within ${m.r} m: ${m.n} at ${m.at} (without the grove ${was[k].n} at ${was[k].at})`).join(', ')}`);
      // (it judged something, and the grove is in what it counted)
      expect(judged).toBeGreaterThan(20);
      expect(now[1].n).toBeGreaterThan(was[1].n);
      expect(now[0].n).toBeLessThanOrEqual(4000);
      expect(now[1].n).toBeLessThanOrEqual(10_000);
    }, T);

    it('g. two builds in one process give the same pieces, and share nothing', () => {
      const again = make(seed, true);
      const other = pieces(again);
      expect(other).toEqual(mine);
      expect(YARD_GROVE_OF.get(again)).toEqual(R);
      if (mine.length) expect(other[0].pos).not.toBe(mine[0].pos);
      expect(JSON.stringify(YARD_GROVE), 'the constants').toBe(constants);
    }, T);
  });
