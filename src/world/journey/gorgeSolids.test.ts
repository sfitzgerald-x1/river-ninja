// THE SLOT GORGES' SOLIDS ON THE FINISHED LEVEL (the lead: a gorge proof runs on the finished level — one clean-up pass
// once dropped a face every composed-leg test still saw). For legs 3 and 4, seeds 1–3: every solid within REACH of either
// gorge (its faces, decks, lips, stubs, spans, abutments, the pit's walls — and anything else: a landform rock or a tree's
// trunk is a launch surface) on the real `buildJourney`, compared by tag, material and box (to 1 mm) with the same region
// of the composed leg (the terrain coder's preview + our structures, before the assembly's passes).
// STRICT: every solid of the leg's own structures is on the finished level (tag + box to 1 mm), and the terrain over the
// gorge (decks, lips, pit) is identical. SCENERY (trunks, rocks, outcrops) the assembly's planting and rock passes place
// differently per seed: each difference is LISTED with its top against the gorge's deck height and its distance to the
// gorge's boxes; whether any of it matters (a launch surface, a block on the way back) is the real player's to say, in the
// gorge proofs that run on the finished level on seeds 1, 2 and 3 (`*.finished*.test.ts`), and in `journeyProblems`'
// perch and containment rules on the finished level.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { buildJourney, GORGE_OUTER, JOURNEY_PARTS } from '../ascent/journey';
import { courtStands } from './palace/templeCourt';
import { slotFaces } from '../relief';
import { composeLeg4 } from './compose';
import { longForm } from './mode';
import { liftAt, ozDeep, solidsOn, zOld } from './stretch.testkit';

const T = { timeout: 600_000 };
const REACH = 10; // m round each gorge's boxes (beyond the base kit's grab-and-jump reach from a lip)
const k = (s: Solid): string => `${s.tag ?? '-'}|${s.material}|${[s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z].map((v) => v.toFixed(3)).join(',')}`;

interface Region {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}
const inRegion = (s: Solid, r: Region): boolean => s.box.max.x >= r.x0 && s.box.min.x <= r.x1 && s.box.max.z >= r.z0 && s.box.min.z <= r.z1 && s.box.max.y >= r.y0 && s.box.min.y <= r.y1;
const keys = (l: Level, r: Region): Map<string, number> => {
  const m = new Map<string, number>();
  for (const s of l.solids) if (inRegion(s, r)) m.set(k(s), (m.get(k(s)) ?? 0) + 1);
  return m;
};

describe('the slot gorges: every solid within reach, finished level against composed leg', () => {
  // (by default seed 1, the seed the game ships; seeds 2 and 3 in the long form, `JOURNEY_LONG=1`)
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}`, T, () => {
      const finished = buildJourney(seed);
      const P = JOURNEY_PARTS.get(finished)!;
      const composed = composeLeg4(seed).level;
      // With the Garden of the Four Seasons on, leg 4's old slot gorge (z 840..912) is replaced by templeCourt.ts; leg 3's slot gorge stays checked.
      for (const [leg, s] of (courtStands(finished) ? [[3, P.legs[1]]] : [[3, P.legs[1]], [4, P.legs[2]]]) as readonly (readonly [3 | 4, (typeof P.legs)[number]])[]) {
        // (THE STRETCH: the composed leg is unstretched — its boxes and ground read on the finished level through its cuts;
        // the gorge's deck and pit extents stay in OLD coordinates in the record, its faces' boxes moved with the level)
        const g0 = s.checks.gorge!;
        const g = { ...g0, entry: ozDeep(g0.entry, finished), far: ozDeep(g0.far, finished), pit: ozDeep(g0.pit, finished) };
        const r: Region = {
          x0: Math.min(g.west.min.x, g.east.min.x) - REACH,
          x1: Math.max(g.west.max.x, g.east.max.x) + REACH,
          z0: g.entry.z0 - REACH,
          z1: g.far.z1 + REACH,
          y0: g.pit.floor - 2,
          y1: Math.max(g.west.max.y, g.east.max.y) + 4,
        };
        // (the finished level widens leg 3's two run-rocks' OUTER sides by GORGE_OUTER — the crease fix, in `buildJourney`
        // after the legs are applied, ids kept: the composed leg's two are compared as widened; everything else as built)
        let matched = 0;
        const widened = (c: Level): Level => (leg !== 3 ? c : { ...c, solids: c.solids.map((q) => {
          const f = q.tag === 'run-rock' ? slotFaces().find((f) => k({ ...q, box: f.box }) === k(q)) : undefined;
          if (f) matched++;
          return !f ? q : { ...q, box: f.side === 'west' ? { min: { ...q.box.min, x: q.box.min.x - GORGE_OUTER }, max: q.box.max } : { min: q.box.min, max: { ...q.box.max, x: q.box.max.x + GORGE_OUTER } } };
        }) });
        const w = widened(composed);
        const a = keys({ ...w, solids: solidsOn(w.solids, finished) }, r);
        if (leg === 3) expect(matched).toBe(2); // (if slotFaces() moves, fail — never compare unwidened boxes quietly)
        const b = keys(finished, r);
        const dropped = [...a].filter(([q, n]) => (b.get(q) ?? 0) < n).map(([q]) => q);
        const added = [...b].filter(([q, n]) => (a.get(q) ?? 0) < n).map(([q]) => q);
        // the terrain under the gorge: decks, lips, the pit
        let cells = 0,
          maxD = 0;
        for (let x = r.x0 + REACH; x <= r.x1 - REACH; x += 0.5)
          for (let z = r.z0 + REACH - 6; z <= r.z1 - REACH + 2; z += 0.5) {
            const d = Math.abs(finished.terrain.heights.length ? hAt(finished, x, z) - hAt(composed, x, zOld(z, finished)) - liftAt(z, finished) : 0);
            if (d > 1e-6) cells++;
            maxD = Math.max(maxD, d);
          }
        // the leg's own structures, every one, by tag and box
        const have = new Set(finished.solids.map(k));
        const ownSpecs = s.solids.filter((q) => inRegion({ ...q, id: 0 } as Solid, r));
        const missing = ownSpecs.filter((q) => !have.has(k({ ...q, id: 0 } as Solid))).map((q) => `${q.tag ?? '-'} ${q.key ?? ''}`);
        // the scenery differences, each with its top over the deck and its distance to the gorge's boxes
        const gBoxes = [g.west, g.east];
        const near = (q: string): string => {
          const [, , bx] = q.split('|');
          const [x0, , z0, x1, y1, z1] = bx.split(',').map(Number);
          // to the gorge's footprint: between its faces' outer sides, from the entry deck's start to the far deck's end
          const gx0 = Math.min(...gBoxes.map((b) => b.min.x)),
            gx1 = Math.max(...gBoxes.map((b) => b.max.x));
          const d = Math.hypot(Math.max(0, gx0 - x1, x0 - gx1), Math.max(0, g.entry.z0 - z1, z0 - g.far.z1));
          return `${q.split('|')[0]} top ${(y1 - g.entry.y >= 0 ? '+' : '') + (y1 - g.entry.y).toFixed(2)} over the deck, ${d.toFixed(1)} m from the gorge, box x ${x0.toFixed(1)}…${x1.toFixed(1)} z ${z0.toFixed(1)}…${z1.toFixed(1)}`;
        };
        const ownTags = new Set(s.solids.map((q) => q.tag));
        const scenery = (q: string) => !ownTags.has(q.split('|')[0] === '-' ? undefined : q.split('|')[0]) || ['trunk', 'rock', 'outcrop'].includes(q.split('|')[0]);
        const sceneryDiff = [...dropped.filter(scenery).map((q) => `dropped ${near(q)}`), ...added.filter(scenery).map((q) => `added ${near(q)}`)];
        const otherDiff = [...dropped, ...added].filter((q) => !scenery(q));
        console.log(`GORGE SOLIDS leg ${leg} seed ${seed}: the leg's own ${ownSpecs.length - missing.length} / ${ownSpecs.length} present; terrain samples differing ${cells} (max ${maxD.toFixed(3)} m); scenery within ${REACH} m placed differently: ${sceneryDiff.length}${sceneryDiff.length ? '\n  ' + sceneryDiff.join('\n  ') : ''}${otherDiff.length ? '\n  OTHER ' + otherDiff.join('\n  OTHER ') : ''}`);
        expect(missing).toEqual([]);
        expect(otherDiff).toEqual([]);
        expect(cells).toBe(0);
      }
    });
});

function hAt(l: Level, x: number, z: number): number {
  const t = l.terrain;
  const fx = (x - t.originX) / t.cellSize,
    fz = (z - t.originZ) / t.cellSize;
  const i = Math.max(0, Math.min(t.cols - 2, Math.floor(fx))),
    j = Math.max(0, Math.min(t.rows - 2, Math.floor(fz)));
  const u = fx - i,
    v = fz - j;
  const H = (a: number, b: number) => t.heights[b * t.cols + a];
  return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
}
