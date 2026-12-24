// THE CRAGS BY THE WATCH AND THE WATERFALL (`watchCrags.ts`) on the finished journey, on against off; seed 1, the long form seeds 1 to 3:
//  - off again after on, the level is what it was;
//  - THE KEEP-OUTS: every vertex of the bamboo valley (z 542 and north), the waterfall's cleft, the basin's floor with the tower's, the Ronin's yard;
//  - THE CRESTS, both sides: 94 to 106 m, at least 4 m between the lowest and the highest;
//  - NO LEDGE on the tower's side between 56 and 93.5 m;
//  - THE GROUND's RULES: no undeclared sheer face, no new blade, nothing built on the cells it moved; 10 to 16 firs, no trunks, all at 95 m and over.
// THE WEST PART needs its line in `buildJourney` (ascent/journey.ts), right after `closeRoninLedge(level)`: `raiseWatchWestCrags(level, clearEditedCells)`.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';
import { RONIN_LEDGE } from './roninLedge';
import { WATCH_CRAGS, WATCH_CRAGS_FACES, WATCH_CRAGS_LAST, WATCH_CRAGS_ON } from './watchCrags';

const SEEDS = longForm() ? [1, 2, 3] : [1];
type Rect = { x0: number; x1: number; z0: number; z1: number };
const KEEP: Record<string, Rect> = {
  'the bamboo valley': { x0: -Infinity, x1: Infinity, z0: 542, z1: Infinity },
  "the waterfall's cleft": { x0: 78, x1: 84, z0: 526, z1: 540 },
  "the basin's floor": { x0: 86, x1: 122, z0: 474, z1: 526 },
  "the tower's floor": { x0: 96, x1: 120, z0: 502, z1: 526 },
  "the Ronin's yard": { x0: -Infinity, x1: 62, z0: -Infinity, z1: Infinity },
};
const CRESTS: Record<string, Rect> = { west: { x0: 68, x1: 74, z0: 490, z1: 538 }, east: { x0: 88, x1: 124, z0: 534, z1: 538 } };
const SHEER: Record<string, Rect> = { west: { x0: 72, x1: 76, z0: 486, z1: 536 }, east: { x0: 86, x1: 124, z0: 528, z1: 536 } };
/** the steepest ground he stands on, degrees */
const WALK = 50.7;
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

const build = (seed: number, on: boolean): Level => {
  const was = WATCH_CRAGS_ON.on;
  WATCH_CRAGS_ON.on = on;
  try { return buildJourney(seed); } finally { WATCH_CRAGS_ON.on = was; }
};

describe('the crags by the Watch and the waterfall', () => {
  it('are off by default until the Watch switches on', () => expect(WATCH_CRAGS_ON.on).toBe(false));

  it.each(SEEDS)('seed %i', (seed) => {
    const off = build(seed, false);
    const on = build(seed, true);
    const { east, west } = WATCH_CRAGS_LAST; // (of the last build: read before the next)
    const again = build(seed, false);
    expect(WATCH_CRAGS_LAST, 'nothing on record with the switch off').toEqual({ east: null, west: null });
    for (const k of ['terrain', 'solids', 'decor', 'zones', 'spawns'] as const) expect(JSON.stringify(again[k]) === JSON.stringify(off[k]), `off again: ${k}`).toBe(true);

    const t = on.terrain, a = new Heightfield(off.terrain), b = new Heightfield(t);
    const at = (i: number) => [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize] as const;
    const bad: string[] = [];
    const note = (s: string) => void (bad.length < 40 && bad.push(s));

    // THE KEEP-OUTS, and nothing beyond its own declared rock
    expect(t.heights.length).toBe(off.terrain.heights.length);
    const moved = new Set<number>();
    t.heights.forEach((h, i) => {
      if (h === off.terrain.heights[i]) return;
      moved.add(i);
      const [x, z] = at(i);
      if (!inside(WATCH_CRAGS_FACES.rect, x, z)) note(`(${x}, ${z}) lies outside its declared rock`);
      for (const [name, r] of Object.entries(KEEP)) if (inside(r, x, z)) note(`(${x}, ${z}) in ${name} moved by ${(h - off.terrain.heights[i]).toFixed(2)}`);
      if (t.paint && x <= 120 && t.paint[i] !== 2) note(`(${x}, ${z}) is painted ${t.paint[i]}, not rock`);
    });
    expect(moved.size, 'vertices moved').toBeGreaterThan(80);

    // THE CRESTS
    for (const [side, r] of Object.entries(CRESTS)) {
      let [lo, hi] = [Infinity, -Infinity];
      for (let z = r.z0; z <= r.z1; z += t.cellSize) for (let x = r.x0; x <= r.x1; x += t.cellSize) {
        const y = b.height(x, z);
        [lo, hi] = [Math.min(lo, y), Math.max(hi, y)];
        if (y < 94 || y > 106) note(`the ${side} crest stands at ${y.toFixed(1)} at (${x}, ${z})`);
      }
      console.log(`WATCH CRAGS seed ${seed}: the ${side} crest ${lo.toFixed(2)} to ${hi.toFixed(2)} m`);
      if (hi - lo < 4) note(`the ${side} crest varies by ${(hi - lo).toFixed(1)} m only`);
    }

    // NO LEDGE on the tower's side
    for (const [side, r] of Object.entries(SHEER))
      for (let z = r.z0; z <= r.z1; z += 0.5) for (let x = r.x0; x <= r.x1; x += 0.5) {
        const y = b.height(x, z);
        if (y > 56 && y < 93.5 && b.slopeDeg(x, z) <= WALK) note(`a ledge on the ${side} side at (${x}, ${y.toFixed(1)}, ${z}), ${b.slopeDeg(x, z).toFixed(0)}°, before ${a.height(x, z).toFixed(1)}`);
      }

    // THE GROUND's RULES
    const [fOff, fOn] = [off, on].map((l) => reliefFeatures(RELIEF_OF.get(l)!));
    for (const f of sheerFaces(on, fOn.inFeature)) note(`an undeclared face at (${f.x}, ${f.z}), ${f.h.toFixed(1)} m`);
    const old = new Set(terrainRibs(off, fOff.ribExempt).map((q) => `${q.x},${q.z}`));
    for (const q of terrainRibs(on, fOn.ribExempt)) if (!old.has(`${q.x},${q.z}`)) note(`a new blade at (${q.x}, ${q.z}), ${q.drop.toFixed(1)} m`);
    expect((RELIEF_OF.get(off)!.declared ?? []).includes(WATCH_CRAGS_FACES), 'declared with the crags off').toBe(false);
    // (the ridge's own slide-off stones lie deep in the west crags: they may stay)
    const caps = new Set(on.solids.filter((s) => s.tag === RONIN_LEDGE.stone.tag).map((s) => s.id));
    for (const [side, part] of [['east', east], ['west', west]] as const) for (const id of part?.cleared.structures ?? []) if (!caps.has(id)) note(`a built piece on the ${side} crags: #${id} ${on.solids.find((s) => s.id === id)?.tag ?? ''}`);

    // THE FIRS
    const pines = on.decor.filter((d) => d.tag === WATCH_CRAGS.pine.tag);
    for (const d of pines) {
      if (d.kind !== 'pine' || d.pos.y < 94.99) note(`a ${d.kind} at (${d.pos.x.toFixed(1)}, ${d.pos.y.toFixed(1)}, ${d.pos.z.toFixed(1)})`);
      if (on.solids.some((s) => s.tag === 'trunk' && Math.hypot((s.box.min.x + s.box.max.x) / 2 - d.pos.x, (s.box.min.z + s.box.max.z) / 2 - d.pos.z) < 1)) note(`a trunk body under the fir at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})`);
    }
    expect(new Set(on.decor.map((d) => d.id)).size, 'every plant has a number of its own').toBe(on.decor.length);
    console.log(`WATCH CRAGS seed ${seed}: ${moved.size} vertices moved (east ${east?.points.length ?? 0}, west ${west?.points.length ?? 0}); ${pines.length} firs`);
    if (pines.length < 10 || pines.length > 16) note(`${pines.length} firs`);
    expect(west, 'the west part ran (its line in buildJourney, right after closeRoninLedge)').not.toBeNull();
    expect(bad).toEqual([]);
  }, 1_200_000);
});
