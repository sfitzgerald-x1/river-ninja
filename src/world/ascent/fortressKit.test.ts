// THE WORLD CODER's FORTRESS PIECES (fortressKit.ts; arenaKit's `gatehouseSpecs`), before the journey coder's shell calls
// them: the water gate's slab on the fortress ground (≥ 0.6 m under the bed's lowest point on the curtain line, up to 80,
// across the whole water); G0's specs are exactly an entrance gatehouse's boxes; inner gate 2 cuts a 3 m gap into his court's
// west wall in place (its id kept, its south piece handed to the fortress structure) — and nothing at all without one.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { LegStructures } from '../journey/types';
import { gatehouseSpecs } from './arenaKit';
import { buildAscent } from './build';
import { INNER_GATE2, splitInnerGate2, WATER_GATE, waterGateSpec } from './fortressKit';
import { buildJourney } from './journey';
import { JOURNEY_STRETCH } from '../stretch';
import { oz, ozHi, ozLo } from '../journey/stretch.testkit';

const T = { timeout: 600_000 };
const west371 = (L: Level) => L.solids.find((q) => q.tag === 'temple-wall' && q.group === 104 && Math.abs(q.box.min.x - INNER_GATE2.x0) < 1e-6 && Math.abs(q.box.max.x - INNER_GATE2.x1) < 1e-6);

describe("the world coder's fortress pieces", () => {
  it('the water gate: one slab across the whole water on the curtain line, ≥ 0.6 m under the bed, up to 80', T, () => {
    const L = buildJourney(1);
    const hf = new Heightfield(L.terrain);
    // (the stretch: the spec and its line are OLD coordinates; the ground is read through this level's own cuts)
    const s = waterGateSpec((x, z) => hf.height(x, oz(z, L)), 400);
    let lo = Infinity;
    for (let x = WATER_GATE.x0; x <= WATER_GATE.x1; x += 0.25) for (let z = WATER_GATE.z0; z <= WATER_GATE.z1; z += 0.25) lo = Math.min(lo, hf.height(x, oz(z, L)));
    expect(s.box.min.y).toBeLessThanOrEqual(lo - WATER_GATE.under + 1e-9);
    expect(s.box.max.y).toBe(80);
    expect([s.box.min.x, s.box.max.x, s.box.min.z, s.box.max.z]).toEqual([67, 79, 679, 682]);
    // the water on the line lies inside the slab's span; its top far over the surface + lip + 0.8
    const ph = new PhysicsWorld(L);
    let wet = 0, xMin = Infinity, xMax = -Infinity, surf = -Infinity;
    for (let x = 55; x <= 90; x += 0.25) for (const z of [679, 680.5, 682]) {
      const w = ph.waterAt(x, oz(z, L));
      if (w && w.depth > 0.05) { wet++; xMin = Math.min(xMin, x); xMax = Math.max(xMax, x); surf = Math.max(surf, w.surfaceY); }
    }
    console.log(`WATER GATE: slab y ${s.box.min.y} … ${s.box.max.y}, bed's lowest ${lo.toFixed(2)}; water x ${xMin} … ${xMax} at ${surf.toFixed(2)} (${wet} wet samples)`);
    expect(wet).toBeGreaterThan(0);
    expect(xMin).toBeGreaterThanOrEqual(s.box.min.x);
    expect(xMax).toBeLessThanOrEqual(s.box.max.x);
    // THE GATE AS IT STANDS IN THE LEVEL, raised with the north where the new valley raises it (the spec is written in the old heights, the water here is
    // the level's own): over all of the water, its top as far over the surface as he can come up, and SHUT BELOW: along one line right across, somewhere in its
    // depth, the bed stands over its underside. (Not under its front face: in the new valley the fall comes out of a pocket there, less than 0.9 m deep, with the
    // rock behind it: World Terrain. A gate that hangs free all the way through is still found)
    const built = L.solids.filter((q) => q.tag === 'water-gate');
    expect(built.length).toBe(1);
    const g = built[0].box;
    const lowest = (z: number) => { let q = Infinity; for (let x = g.min.x; x <= g.max.x + 1e-9; x += 0.25) q = Math.min(q, hf.height(x, z)); return q; };
    let shut = { z: NaN, bed: -Infinity };
    for (let z = g.min.z; z <= g.max.z + 1e-9; z += 0.25) if (lowest(z) > shut.bed) shut = { z, bed: lowest(z) };
    console.log(`WATER GATE as built: y ${g.min.y} … ${g.max.y}, z ${g.min.z} … ${g.max.z}, the bed under its front ${lowest(g.min.z).toFixed(2)}, at z ${shut.z} at least ${shut.bed.toFixed(2)}, ${(g.max.y - surf).toFixed(2)} m over the water`);
    expect(g.min.y, 'its underside against the bed, along the line where it stands deepest').toBeLessThanOrEqual(shut.bed - WATER_GATE.under + 0.011);
    expect(xMin).toBeGreaterThanOrEqual(g.min.x);
    expect(xMax).toBeLessThanOrEqual(g.max.x);
    expect(g.max.y).toBeGreaterThanOrEqual(surf + 6.7 + 0.8);
  });

  it("G0's specs are exactly an entrance gatehouse's boxes (the Empress's, today's layout)", T, () => {
    const L = buildAscent(1);
    const f = L.forts.find((q) => q.id === 2)!;
    const posts = L.solids.filter((q) => q.tag === 'gatehouse' && Math.abs((q.box.min.z + q.box.max.z) / 2 - (f.gate!.min.z + f.gate!.max.z) / 2) < 3 && q.box.max.x > f.gate!.min.x - 3 && q.box.min.x < f.gate!.max.x + 3);
    const lintel = L.solids.find((q) => q.tag === 'gatehouse-lintel' && q.box.min.x <= f.gate!.min.x + 1e-6 && q.box.max.x >= f.gate!.max.x - 1e-6 && Math.abs(q.box.min.z - f.gate!.min.z) < 1)!;
    expect(posts).toHaveLength(2);
    const hf = new Heightfield(L.terrain);
    const groundMin = (x0: number, z0: number, x1: number, z1: number) => { let m = Infinity; for (let x = x0; x <= x1; x += 0.25) for (let z = z0; z <= z1; z += 0.25) m = Math.min(m, hf.height(x, z)); return m; };
    const specs = gatehouseSpecs(f.gate!, lintel.box.max.y, posts[0].group ?? 0, groundMin, f.courtyard);
    const xz = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => [b.min.x, b.min.z, b.max.x, b.max.z].map((v) => Math.round(v * 1000) / 1000);
    expect(specs.map((q) => q.box).map(xz).sort()).toEqual([...posts.map((q) => q.box), lintel.box].map(xz).sort());
    expect(specs.every((q) => q.box.max.y === lintel.box.max.y)).toBe(true);
  });

  it('inner gate 2: with a fortress structure, his west wall keeps its id, gapped 3 m at z 809 … 812, its south piece handed over; without one, nothing', T, () => {
    // ON THE STRETCHED JOURNEY: the palace (its post-stretch job, I-1 (iv)) cuts the gap there itself — #371 shortened in place to
    // the gap's north side, old 812 … 835 read through the cuts (there is still no fortress structure, so the split below never runs)
    const S = buildJourney(1);
    const ws = west371(S)!;
    expect([ws.box.min.z, ws.box.max.z]).toEqual([ozLo(INNER_GATE2.z1, S), ozHi(835, S)]);
    // THE SPLIT runs before the stretch (`buildJourney` calls it there, in OLD coordinates): judged on the journey built with
    // the stretch off, so the claim is the same as before the stretch
    const was = JOURNEY_STRETCH.on;
    JOURNEY_STRETCH.on = false;
    let L: Level;
    try { L = buildJourney(1); } finally { JOURNEY_STRETCH.on = was; }
    const w = west371(L)!;
    expect(w.id).toBe(ws.id);
    expect([w.box.min.z, w.box.max.z]).toEqual([806.6, 835]); // (no fortress structure yet: untouched)
    expect(splitInnerGate2(L, undefined)).toBeNull();
    const lv: Level = structuredClone(L);
    const fort = { solids: [], checks: { fortress: true } } as unknown as LegStructures;
    const id = splitInnerGate2(lv, fort);
    expect(id).toBe(w.id);
    const after = lv.solids.find((q) => q.id === w.id)!;
    expect([after.box.min.x, after.box.max.x, after.box.min.y, after.box.max.y, after.box.min.z, after.box.max.z]).toEqual([w.box.min.x, w.box.max.x, w.box.min.y, w.box.max.y, INNER_GATE2.z1, 835]);
    expect(fort.solids).toHaveLength(1);
    expect(fort.solids[0].box).toEqual(box3(w.box.min.x, w.box.min.y, 806.6, w.box.max.x, w.box.max.y, INNER_GATE2.z0));
    expect(INNER_GATE2.z1 - INNER_GATE2.z0).toBe(3);
  });
});
