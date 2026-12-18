import { describe, expect, it, vi } from 'vitest';
import type { EnemySpawn, Level } from '../core/contract';
import { makeTestLevel } from '../core/testLevel';
import { box3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { DECOR_SIZE, STEALTH_LAYOUT } from './metrics';
import { buildRiverValley, CHECKPOINTS, FLOOR_Y, MAIN_ROUTE, polyDist, REGIONS, routeLine, valleySites } from './riverValley';
import { checkMainRoute, checkRoute, walkableReach } from './route';
import { bambooGroves, GROVES, isThicketGrove, RIVER_HAZARD, ROOF_ROWS, TREE_MAX_SLOPE } from './riverValley';
import { roofGraph, roofProblems } from './roofs';
import { terrainRangeExact } from './terrain';
import { SITES, siteAt, siteTouching, type LandformHook } from './sites';
import { landformsRespectSites } from './validate';
import { BENCH } from './bench';
/** The multi-seed sweeps: a small always-on subset; all 50 seeds with RN_BENCH=1 (the heaviest tests in the repo). */
const SWEEP = BENCH ? Array.from({ length: 50 }, (_, i) => i + 1) : [1, 4, 9, 15, 28, 35, 49];
import { walksOutOfFort } from './testkit';
import { TREE, TREE_KINDS, treeHeight } from './metrics';
import { bambooDensityProblems, bodyInWater, validateLevel } from './validate';
import { RiverIndex } from './water';

// these suites build the valley and step real physics: a loaded machine must not trip vitest's 5 s default
vi.setConfig({ testTimeout: 60_000 });

const level = buildRiverValley();

/** Whole towers (a tower is partitioned into a core + face pieces around its vine strand): the union box of each. */
function towerBoxes(l: Level, group: number) {
  const pieces = l.solids.filter((s) => s.group === group && s.tag === 'tower');
  const cores = pieces.filter((s) => s.box.max.x - s.box.min.x > 4 && s.box.max.z - s.box.min.z > 4);
  return cores.map((c) => {
    const mine = pieces.filter((p) => p.box.min.x >= c.box.min.x - 0.2 && p.box.max.x <= c.box.max.x + 0.2 && p.box.min.z >= c.box.min.z - 0.2 && p.box.max.z <= c.box.max.z + 0.2);
    return { box: box3(Math.min(...mine.map((p) => p.box.min.x)), c.box.min.y, Math.min(...mine.map((p) => p.box.min.z)), Math.max(...mine.map((p) => p.box.max.x)), c.box.max.y, Math.max(...mine.map((p) => p.box.max.z))), group };
  });
}

/** The nearest water of any reach (the river is split at its falls), as the physics samples it. */
function riverSampler(level: Level): { sample(x: number, z: number): ReturnType<RiverIndex['sample']> } {
  const idx = level.rivers.map((r) => new RiverIndex(r));
  return {
    sample(x: number, z: number) {
      let best: ReturnType<RiverIndex['sample']> = null;
      for (const i of idx) {
        const s = i.sample(x, z);
        if (s && (!best || s.dist < best.dist)) best = s;
      }
      return best;
    },
  };
}

describe('buildRiverValley', () => {
  it('is valid (fast default pass and the full body-scale water pass)', () => {
    expect(validateLevel(level)).toEqual([]);
    expect(validateLevel(level, { fine: true, hazardStretch: RIVER_HAZARD })).toEqual([]);
  });

  it('other seeds are valid too (seeded relief and scatter only)', () => {
    for (const s of [2, 3, 4]) {
      const l = buildRiverValley(s);
      expect(validateLevel(l, { fine: true, hazardStretch: RIVER_HAZARD }), `seed ${s}`).toEqual([]);
      expect(checkMainRoute(l), `seed ${s} route`).toEqual([]);
    }
  }, 60000);

  it('is deterministic: same seed → deep-equal Level, other seed → different scatter', () => {
    expect(buildRiverValley(1)).toEqual(level);
    expect(buildRiverValley(2).decor).not.toEqual(level.decor);
  }, 60000);

  it('budgets: structural limits always; timings printed (best-of-N ceilings build ≤ 200 / validate ≤ 60 / fine ≤ 400 ms only with RN_BENCH=1)', { timeout: 60_000 }, () => {
    // The wall-clock ceilings are opt-in (RN_BENCH=1, see bench.ts); the strict MEDIAN budgets (build ≤ 200, validate ≤ 20,
    // fine ≤ 300 ms) are the benchmark src/world/budget.measure.test.ts:
    //   RN_BENCH=1 npx vitest run src/world/budget.measure.test.ts --no-file-parallelism
    // always: ONE build + ONE default validate + ONE fine pass (timings printed); with RN_BENCH=1 best-of-N
    const N = BENCH ? 7 : 1;
    if (BENCH) buildRiverValley(5);
    const ts: number[] = [];
    for (let i = 0; i < N; i++) {
      const t0 = performance.now();
      buildRiverValley(1 + i);
      ts.push(performance.now() - t0);
    }
    ts.sort((a, b) => a - b);
    const tv: number[] = [];
    for (let i = 0; i < N; i++) {
      const t0 = performance.now();
      validateLevel(level);
      tv.push(performance.now() - t0);
    }
    tv.sort((a, b) => a - b);
    const tf: number[] = [];
    for (let i = 0; i < (BENCH ? 3 : 1); i++) {
      const t0 = performance.now();
      validateLevel(level, { fine: true, hazardStretch: RIVER_HAZARD });
      tf.push(performance.now() - t0);
    }
    tf.sort((a, b) => a - b);
    const med = (xs: number[]) => xs[Math.floor(xs.length / 2)];
    console.log(`buildRiverValley: median ${med(ts).toFixed(0)} ms (best ${ts[0].toFixed(0)}, max ${ts[ts.length - 1].toFixed(0)}, ${N} run(s)); validateLevel: default median ${med(tv).toFixed(1)} ms (best ${tv[0].toFixed(1)}), fine median ${med(tf).toFixed(0)} ms (best ${tf[0].toFixed(0)})`);
    if (BENCH) {
      expect(ts[0]).toBeLessThanOrEqual(200);
      expect(tv[0]).toBeLessThanOrEqual(60);
      expect(tf[0]).toBeLessThanOrEqual(400);
    }
    expect(level.terrain.cols * level.terrain.rows).toBeLessThanOrEqual(301 * 301);
    expect(level.solids.length).toBeLessThanOrEqual(2500);
    expect(level.decor.length).toBeGreaterThanOrEqual(3000);
  });

  it('B2: shallow wading never touches deep water; deep water always does (reviewer coordinates)', () => {
    const phys = new PhysicsWorld(level);
    const idx = riverSampler(level);
    const deep = level.zones.filter((z) => z.kind === 'deepWater');
    for (const [x, z] of [
      [9.47, -123],
      [0.65, 20],
      [7.47, 182],
    ]) {
      const r = bodyInWater(phys, deep, x, z, idx.sample(x, z)!.surfaceY)!;
      expect(r.depth, `(${x}, ${z})`).toBeLessThan(0.8);
      expect(r.zone, `(${x}, ${z}) shallow`).toBeNull();
    }
    const r = bodyInWater(phys, deep, 0, 201, idx.sample(0, 201)!.surfaceY)!;
    expect(r.depth).toBeGreaterThan(1.1);
    expect(r.zone, '(0, 201) deep').not.toBeNull();
  });

  it('B2: waterfall — historical repro coordinates, explicit shallow and deep anchors', () => {
    const phys = new PhysicsWorld(level);
    const idx = riverSampler(level);
    const deep = level.zones.filter((z) => z.kind === 'deepWater');
    const at = (x: number, z: number) => {
      const s = idx.sample(x, z);
      return s && s.dist <= s.halfWidth ? bodyInWater(phys, deep, x, z, s.surfaceY) : null;
    };
    // the reviewer's original coordinates: whatever their depth now, the rule holds
    for (const [x, z] of [
      [-4.387, 212.66],
      [-4.245, 212.72],
    ]) {
      const r = at(x, z);
      if (!r) continue;
      if (r.depth < 0.8) expect(r.zone, `(${x}, ${z}) wading ${r.depth.toFixed(3)} m`).toBeNull();
      if (r.depth >= 1.5) expect(r.zone, `(${x}, ${z}) standing ${r.depth.toFixed(3)} m deep`).not.toBeNull();
    }
    // explicit shallow anchors at the pool's edge
    for (const [x, z] of [
      [-5.5, 212.66],
      [-5.5, 212.72],
    ]) {
      const r = at(x, z);
      expect(r, `(${x}, ${z}) standable`).not.toBeNull();
      expect(r!.depth, `(${x}, ${z})`).toBeLessThan(0.8);
      expect(r!.zone, `(${x}, ${z}) shallow`).toBeNull();
    }
    // deep anchors in the plunge pool: standable, ≥ 1.5 m deep and hazardous
    for (const [x, z] of [
      [1.5, 212.625],
      [2.625, 212.25],
    ]) {
      const r = at(x, z);
      expect(r, `(${x}, ${z}) standable`).not.toBeNull();
      expect(r!.depth, `(${x}, ${z})`).toBeGreaterThanOrEqual(1.5);
      expect(r!.zone, `(${x}, ${z}) deep`).not.toBeNull();
    }
  });

  it('B2: waterfall — 0.125 m sweep of z 211–224 bank to bank with standing-footprint depths', () => {
    const phys = new PhysicsWorld(level);
    const idx = riverSampler(level);
    const deep = level.zones.filter((z) => z.kind === 'deepWater');
    let n = 0;
    const bad: string[] = [];
    for (let z = 211; z <= 224; z += 0.125)
      for (let x = -16; x <= 16; x += 0.125) {
        const s = idx.sample(x, z);
        if (!s || s.dist > s.halfWidth) continue;
        const r = bodyInWater(phys, deep, x, z, s.surfaceY);
        if (!r) continue;
        n++;
        if (r.depth < 0.8 && r.zone !== null) bad.push(`shallow ${r.depth.toFixed(3)} at (${x}, ${z}) touches ${r.zone}`);
        if (r.depth >= 1.5 && r.zone === null) bad.push(`deep ${r.depth.toFixed(3)} at (${x}, ${z}) touches nothing`);
      }
    expect(n).toBeGreaterThan(1500); // (fewer since the reach above the falls ends at its lip: no water down the face)
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it('S2: the walkable ground from the start and from EVERY checkpoint never comes within 4 m of the level bounds', () => {
    const r = walkableReach(level, [level.spawns.player, ...level.checkpoints.map((c) => c.pos)]);
    expect(r.reached).toBeGreaterThan(10000);
    expect(r.minEdgeDist, `closest at (${r.at.x}, ${r.at.z})`).toBeGreaterThanOrEqual(4);
  });

  it('S3 / S4: the main route, gallery, shafts and checkpoints check out', () => {
    expect(checkMainRoute(level)).toEqual([]);
    for (const c of level.checkpoints) expect(polyDist(routeLine(MAIN_ROUTE), c.pos.x, c.pos.z), `checkpoint ${c.id}`).toBeLessThanOrEqual(2.5);
  });

  it('S3: route mutations are caught — no bridge 2, non-climbable cliff, 0.8 m slide gap, a roof on the route', () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return checkMainRoute(l);
    };
    const noBridge = mut((l) => (l.solids = l.solids.filter((s) => !(s.tag === 'bridge' && s.box.min.z < 0 && s.box.max.z > -10))));
    expect(noBridge.some((p) => /bridge 2/.test(p)), noBridge.join('\n')).toBe(true);
    const cliff = mut((l) => {
      for (const s of l.solids) if (s.tag === 'cliff' && s.box.min.z <= -8 && s.box.max.z >= -8) s.climbable = false;
    });
    expect(cliff.some((p) => /not climbable/.test(p)), cliff.join('\n')).toBe(true);
    const slide = mut((l) => {
      const trunk = l.solids.find((s) => s.tag === 'log')!;
      trunk.box.min.y -= 0.4;
    });
    expect(slide.some((p) => /headroom .*needs 1\.15/.test(p)), slide.join('\n')).toBe(true);
    // N2: the side chasm lands on a climbable lip: without its planned jump-climb (lipClimb) the leg is rejected
    const noLip = MAIN_ROUTE.map((p) => ({ ...p }));
    expect(noLip[39].lipClimb).toBe(true);
    delete noLip[39].lipClimb;
    const lipProblems = checkRoute(level, noLip, 'main route');
    expect(lipProblems.some((p) => /leg 39 .*lipClimb/.test(p)), lipProblems.join('\n')).toBe(true);
    // a 40° terrain ramp under a walking leg (village street, z −240 … −230) is flagged by its footprint-wide grade
    const steep = mut((l) => {
      const t = l.terrain;
      for (let r = 0; r < t.rows; r++) {
        const z = t.originZ + r * t.cellSize;
        if (z < -240 || z > -224) continue;
        for (let c = 0; c < t.cols; c++) t.heights[r * t.cols + c] = 1 + Math.min(Math.max(0, z + 240), 8) * Math.tan((40 * Math.PI) / 180);
      }
    });
    expect(steep.some((p) => /\d+° grade/.test(p)), steep.join('\n')).toBe(true);
    const roof = mut((l) => l.solids.push({ id: 99999, box: { min: { x: 120, y: 19.9, z: 82 }, max: { x: 124, y: 20.3, z: 84 } }, material: 'roof', tag: 'roof' }));
    expect(roof.some((p) => /walks on a roof/.test(p)), roof.join('\n')).toBe(true);
  });

  it('N3: every tree trunk ≥ 6 m is climbable (bamboo clumps never) and shorter ones are not (scale rounded before the threshold)', () => {
    for (const seed of [1, 26]) {
      const l = seed === 1 ? level : buildRiverValley(seed);
      const mm = (v: number) => Math.round(v * 1000);
      const trees = new Map(l.decor.filter((d) => TREE_KINDS.has(d.kind)).map((d) => [`${mm(d.pos.x)}|${mm(d.pos.z)}`, d]));
      for (const s of l.solids.filter((ss) => ss.tag === 'trunk')) {
        const d = trees.get(`${mm((s.box.min.x + s.box.max.x) / 2)}|${mm((s.box.min.z + s.box.max.z) / 2)}`);
        expect(d, `seed ${seed} trunk ${s.id} has its tree`).toBeTruthy();
        const h = DECOR_SIZE[d!.kind].h * d!.scale!;
        expect(!!s.climbable, `seed ${seed} ${d!.kind} ${h.toFixed(3)} m`).toBe(h >= 6 && d!.kind !== 'bamboo');
      }
    }
  }, 60000);

  it('S1 / S2: trunks are sunk ≥ 0.5 m under the exact terrain minimum; every tree stands on a slope its kind tolerates', () => {
    const l5 = buildRiverValley(5);
    for (const l of [level, l5]) {
      const hf = new PhysicsWorld(l).terrain;
      for (const s of l.solids.filter((ss) => ss.tag === 'trunk')) {
        const m = terrainRangeExact(hf, l.terrain, { x0: s.box.min.x, z0: s.box.min.z, x1: s.box.max.x, z1: s.box.max.z }).min;
        expect(s.box.min.y, `trunk ${s.id}`).toBeLessThanOrEqual(m - 0.5 + 1e-6);
      }
      for (const d of l.decor.filter((dd) => TREE_KINDS.has(dd.kind))) expect(hf.slopeDeg(d.pos.x, d.pos.z), `${d.kind} ${d.id}`).toBeLessThanOrEqual(TREE_MAX_SLOPE[d.kind as keyof typeof TREE_MAX_SLOPE] + 1e-9);
    }
    // the reviewer's case: seed 5's tree at (−77.195, 216.245) — whichever trunk stands there now is sunk
    expect(validateLevel(l5)).toEqual([]);
  }, 60000);


  it('has the v2 counts', () => {
    const ninjas = level.spawns.enemies.filter((e) => e.kind === 'ninja');
    const shoguns = level.spawns.enemies.filter((e) => e.kind === 'shogun');
    const groups = new Set(ninjas.map((n) => n.groupId));
    expect(level.forts.length).toBe(2);
    expect(shoguns.length).toBe(2);
    expect(groups.size).toBeGreaterThanOrEqual(6);
    expect(ninjas.length).toBeGreaterThanOrEqual(20);
    expect(level.checkpoints.length).toBeGreaterThanOrEqual(7);
    expect(level.decor.length).toBeGreaterThanOrEqual(3000);
    expect(level.solids.length).toBeLessThanOrEqual(2500);
    const kinds = new Set(level.decor.map((d) => d.kind));
    for (const k of ['pine', 'bamboo', 'blossom', 'grass', 'reeds', 'rock', 'lantern', 'stoneLantern', 'torii', 'banner', 'fence', 'boat', 'house', 'pagoda', 'mist'] as const) expect(kinds.has(k), k).toBe(true);
    expect(level.decor.filter((d) => d.kind === 'pine').length).toBeGreaterThanOrEqual(600);
  });

  it('is a real valley: 301 × 301 heightfield, ridges 40–80 m above the floor on both sides, river carved 1.5–3.5 m', () => {
    const t = level.terrain;
    expect([t.cols, t.rows, t.cellSize]).toEqual([301, 301, 2]);
    const hf = new Heightfield(t);
    for (const z of [-200, -100, 0, 100]) {
      const floor = FLOOR_Y(z);
      let east = -Infinity;
      let west = -Infinity;
      for (let x = -290; x <= 290; x += 2) {
        const h = hf.height(x, z) - floor;
        if (x < -120) east = Math.max(east, h);
        if (x > 120) west = Math.max(west, h);
      }
      expect(east, `east ridge at z ${z}`).toBeGreaterThan(40);
      expect(west, `west ridge at z ${z}`).toBeGreaterThan(40);
    }
    // (the river is split at its falls: the long reach below the gorge's falls)
    const r = level.rivers.reduce((a, b) => (b.points.length > a.points.length ? b : a));
    expect(Math.min(...r.widths)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...r.widths)).toBeLessThanOrEqual(16);
    for (const i of [10, 40, 60, 80]) {
      const p = r.points[i];
      const bed = hf.height(p.x, p.y);
      const bank = FLOOR_Y(p.y);
      expect(bank - bed, `carve depth at river point ${i}`).toBeGreaterThan(1.3);
      expect(bank - bed).toBeLessThan(3.6);
    }
  });

  it('has the region 1–8 set pieces', () => {
    const tags = (t: string) => level.solids.filter((s) => s.tag === t);
    expect(tags('house').length).toBeGreaterThanOrEqual(10);
    expect(tags('roof').length).toBeGreaterThanOrEqual(10);
    expect(tags('bridge').length).toBe(4);
    expect(tags('terrace').length).toBe(4);
    expect(tags('cliff').filter((s) => s.climbable).length).toBeGreaterThanOrEqual(8);
    const cliffH = tags('cliff').map((s) => s.box.max.y - FLOOR_Y((s.box.min.z + s.box.max.z) / 2));
    expect(Math.max(...cliffH)).toBeGreaterThanOrEqual(10);
    expect(tags('trunk').length).toBeGreaterThanOrEqual(80);
    expect(level.zones.filter((z) => z.kind === 'grass').length).toBeGreaterThanOrEqual(6);
    expect(level.solids.filter((s) => s.tag === 'vine' && s.climbable && s.material === 'vine').length).toBe(3 + 4); // cliff / pit strands + 2 designed routes per fort
    expect(level.zones.filter((z) => z.kind === 'deepWater').length).toBeGreaterThanOrEqual(2);
    expect(level.zones.filter((z) => z.kind === 'shadow').length).toBeGreaterThanOrEqual(3);
    const heron = level.forts.find((f) => f.name === 'Heron Gate')!;
    expect(heron).toBeTruthy();
    const c = heron.courtyard;
    expect(c.min.y + 0.5 - FLOOR_Y((c.min.z + c.max.z) / 2)).toBeGreaterThan(10); // on high ground above the west bank
    expect(heron.entrances.length).toBeGreaterThanOrEqual(3);
    // Kurokawa Keep: ≥ 55 × 55 m courtyard, 8–10 m climbable walls, reachable (walkable) tower tops, dais ≤ 0.4 m steps
    const keep = level.forts.find((f) => f.name === 'Kurokawa')!;
    const kc = keep.courtyard;
    expect(kc.max.x - kc.min.x).toBeGreaterThanOrEqual(55);
    expect(kc.max.z - kc.min.z).toBeGreaterThanOrEqual(55);
    const kg = kc.min.y + 0.5;
    const walls = level.solids.filter((s) => s.group === keep.id && s.tag === 'fort-wall');
    for (const w of walls) {
      expect(w.climbable).toBe(true);
      expect(w.box.max.y - kg).toBeGreaterThanOrEqual(8);
      expect(w.box.max.y - kg).toBeLessThanOrEqual(10);
    }
    const towers = towerBoxes(level, keep.id);
    expect(towers.length).toBe(4);
    for (const t of towers) {
      const roof = level.solids.find((s) => s.tag === 'roof' && s.group === keep.id && Math.abs(s.box.min.y - t.box.max.y) < 0.01 && s.box.min.x >= t.box.min.x && s.box.max.x <= t.box.max.x)!;
      expect(roof, 'walkable tower roof (inset, no eaves)').toBeTruthy();
      expect(roof.box.max.y - t.box.max.y).toBeLessThanOrEqual(0.4);
      expect(roof.box.min.x - t.box.min.x).toBeGreaterThanOrEqual(0.9); // ≥ 0.9 m walkway round it
    }
    const dais = level.solids.filter((s) => s.group === keep.id && s.tag === 'ledge' && s.material === 'stone').map((s) => s.box.max.y - kg).sort();
    expect(dais.map((h) => Math.round(h * 100) / 100)).toEqual([0.35, 0.7]);
    // both forts: the gate box plugs the opening (also checked by validateLevel)
    for (const f of level.forts) expect(f.gate).toEqual(f.entrances[0]);
    // region 6–8 landmarks: the climb beside the falls, the shrine torii, both upper bridges
    expect(level.solids.some((s) => s.tag === 'cliff' && s.climbable && s.box.max.y - s.box.min.y > 20)).toBe(true);
    expect(level.decor.some((d) => d.kind === 'torii' && d.pos.z > 240 && d.pos.x < 0)).toBe(true);
    for (const id of [1, 2, 3, 4, 5]) expect(REGIONS.find((r) => r.id === id)).toBeTruthy();
  });

  it('every ninja group has a stealth approach: a perch 2.3–9.7 m above a member within 2.5 m, or tall grass among them', () => {
    for (const g of groupsOf(level)) {
      const grassNear = level.zones.some((z) => z.kind === 'grass' && g.some((e) => Math.hypot((z.box.min.x + z.box.max.x) / 2 - e.pos.x, (z.box.min.z + z.box.max.z) / 2 - e.pos.z) < 25));
      expect(hasPerch(level, g) || grassNear, `group ${g[0].groupId}`).toBe(true);
    }
  });

  it('trees: every pine / blossom / maple carries its trunk collider, bamboo none (soft); the fallen trunk is a log; budgets hold', () => {
    const trees = level.decor.filter((d) => TREE_KINDS.has(d.kind) && d.kind !== 'bamboo');
    const saplings = trees.filter((d) => treeHeight(d.kind, d.scale ?? 1) < TREE.saplingH);
    const trunks = level.solids.filter((s) => s.tag === 'trunk');
    console.log(`trees ${trees.length} (saplings ${saplings.length}), trunks ${trunks.length} (climbable ${trunks.filter((t) => t.climbable).length}), bamboo canes ${level.decor.filter((d) => d.kind === 'bamboo').length} (no solids), solids ${level.solids.length}, decor ${level.decor.length}`);
    expect(level.solids.some((s) => s.material === 'bamboo')).toBe(false);
    expect(trunks.length).toBe(trees.length - saplings.length);
    expect(level.solids.filter((s) => s.tag === 'log').length).toBe(1);
    // autumn maples in groves: ≥ 120, each with ≥ 4 other maples within 12 m
    const maples = level.decor.filter((d) => d.kind === 'maple');
    console.log(`maples: ${maples.length}`);
    expect(maples.length).toBeGreaterThanOrEqual(120);
    const lone = maples.filter((m) => maples.filter((o) => o !== m && Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z) <= 12).length < 4);
    expect(lone.length, 'maples stand in groves').toBeLessThanOrEqual(Math.floor(maples.length * 0.05));
    expect(level.decor.length).toBeGreaterThanOrEqual(3000);
    expect(level.solids.length).toBeLessThanOrEqual(2500);
    for (const t of trunks) expect((t.box.max.x - t.box.min.x) <= 1.4 + 1e-9, `trunk ${t.id} width`).toBe(true);
    for (const t of trunks.filter((tt) => tt.material === 'wood')) expect(t.box.max.x - t.box.min.x).toBeLessThanOrEqual(0.8 + 1e-9);
  });

  it('Heron Gate: Fort.gate plugs the gate; closed it seals the courtyard, open the main route passes through it', () => {
    const f = level.forts[0];
    expect(f.gate).toEqual(f.entrances[0]);
    console.log(`Heron Gate gate box: ${JSON.stringify(f.gate)}`);
    const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
    expect(walksOutOfFort(level, f, boss.pos, true)).toBe(false);
    expect(walksOutOfFort(level, f, boss.pos, false)).toBe(true);
    const through = MAIN_ROUTE.find((p) => p.note?.includes('Heron Gate (under the lintel)'))!;
    expect(through.x >= f.gate!.min.x && through.x <= f.gate!.max.x).toBe(true);
    expect(checkMainRoute(level)).toEqual([]);
  });

  it('rooftops: the village rows chain by leaps, the storehouses are reached from the breezeways, forts form upper circuits (seeds 1, 4, 9, 15, 28, 35, 49; all 50 with RN_BENCH=1)', () => {
    for (const seed of SWEEP) {
      const l = seed === 1 ? level : buildRiverValley(seed);
      expect(roofProblems(l, undefined, undefined, ROOF_ROWS), `seed ${seed}`).toEqual([]);
    }
    const g = roofGraph(level);
    const roofs = [...g.surfaces.values()].filter((s) => s.houseRoof && s.solid.group! >= 1000 && s.solid.group! < 1010);
    expect(roofs.length).toBe(10);
    const linkTo = (from: number, kinds: string[]) => g.links.filter((l) => l.from === from && kinds.includes(l.kind)).map((l) => g.surfaces.get(l.to)!);
    for (const r of roofs) {
      expect(g.reachable.has(r.id), `roof ${r.id}`).toBe(true);
      // every row roof leaps to another house roof
      expect(linkTo(r.id, ['leap', 'step', 'drop']).some((s) => s.houseRoof), `roof ${r.id} chains`).toBe(true);
    }
    // the two storehouses (groups 1004 / 1005): no ground access, a ledge grab up from the breezeway roof below
    for (const grp of [1004, 1005]) {
      const tall = roofs.find((r) => r.solid.group === grp)!;
      expect(tall.top - FLOOR_Y(-221)).toBeGreaterThan(5);
      expect(g.ground.has(tall.id)).toBe(false);
      expect(g.links.some((l) => l.to === tall.id && l.kind === 'grab' && g.surfaces.get(l.from)!.solid.group === grp - 2)).toBe(true);
    }
    // ≥ 2 ways up per row: direct eave grabs from the street and a crate hop-up
    for (const x of [-71, -37.5]) {
      const row = roofs.filter((r) => Math.abs((r.solid.box.min.x + r.solid.box.max.x) / 2 - x) < 6);
      expect(row.filter((r) => g.ground.get(r.id)?.kind === 'grab').length).toBeGreaterThanOrEqual(2);
      expect(g.links.some((l) => g.surfaces.get(l.from)!.solid.tag === 'crate' && row.some((r) => r.id === l.to))).toBe(true);
    }
  }, 120000);

  it('S3: declared roof rows — a missing middle house or a widened gap breaks the chain (roofProblems and validateLevel)', () => {
    const rowProblems = (l: Level) => roofProblems(l, undefined, undefined, ROOF_ROWS).filter((p) => p.startsWith('roof row'));
    expect(rowProblems(level)).toEqual([]);
    for (const grp of [1000, 1004, 1006, 1008]) {
      const l = structuredClone(level);
      l.solids = l.solids.filter((s) => s.group !== grp);
      const p = rowProblems(l);
      expect(p.some((m) => m.includes(`group ${grp} is missing`)), `remove ${grp}: ${p.join(' | ')}`).toBe(true);
      expect(validateLevel(l).some((m) => m.includes(`group ${grp} is missing`)), `validateLevel, remove ${grp}`).toBe(true);
    }
    // widen the last gap of the west row (1006 → 1008) from 4 m to 6 m: move house 1008 2 m north
    const l = structuredClone(level);
    for (const s of l.solids) if (s.group === 1008) (s.box.min.z += 2), (s.box.max.z += 2);
    const p = rowProblems(l);
    expect(p.some((m) => /no direct link from group 1006 to 1008 \(gap 6\.00 m/.test(m)), p.join(' | ')).toBe(true);
    expect(p.some((m) => /no direct link from group 1008 back to 1006/.test(m)), p.join(' | ')).toBe(true);
    // a one-way drop is not a two-way link: declaring the storehouse → next roof link 'both' is rejected
    const both = ROOF_ROWS.map((r) => ({ ...r, links: r.links.map(() => 'both' as const) }));
    expect(roofProblems(level, undefined, undefined, both).some((m) => /no direct link from group 1006 back to 1004/.test(m))).toBe(true);
  }, 120000);

  it('S2 (review): fort upper circuits are DIRECTED — an ambush beam with no way off breaks its fort circuit', () => {
    const g = roofGraph(level);
    expect(roofProblems(level, undefined, g).filter((m) => m.startsWith('fort'))).toEqual([]);
    for (const f of level.forts) {
      const beam = [...g.surfaces.values()].find((sf) => sf.fortId === f.id && sf.solid.tag === 'beam')!;
      expect(beam, `fort ${f.id} beam`).toBeTruthy();
      const cut = { ...g, links: g.links.filter((l) => l.from !== beam.id) };
      const p = roofProblems(level, undefined, cut).filter((m) => m.startsWith(`fort ${f.id}`));
      expect(p.some((m) => /not mutually reachable .*no way back to/.test(m)), p.join(' | ')).toBe(true);
    }
  }, 60000);

  it('bamboo (seeds 1, 4, 9, 15, 28, 35, 49; all 50 with RN_BENCH=1): ≥ 4 thicket groves of 1–3-cane clumps, no bamboo solids, the density rules hold; seeds 9, 15, 28 and 35 (old thicket regressions) validate clean', () => {
    for (const seed of SWEEP) {
      const l = seed === 1 ? level : buildRiverValley(seed);
      const groves = bambooGroves(l.decor).filter(isThicketGrove);
      expect(groves.length, `seed ${seed} thicket groves`).toBeGreaterThanOrEqual(4);
      expect(l.zones.filter((z) => z.kind === 'thicket').length, `seed ${seed} thicket zones`).toBeGreaterThanOrEqual(4);
      expect(l.solids.some((s) => s.material === 'bamboo'), `seed ${seed} bamboo solids`).toBe(false);
      const sizes = (GROVES.get(l) ?? []).flatMap((g) => g.clumps.map((c) => c.canes.length));
      expect(sizes.length > 0 && sizes.every((n) => n >= 1 && n <= 3), `seed ${seed} clump sizes`).toBe(true);
      expect(bambooDensityProblems(l), `seed ${seed} bamboo density`).toEqual([]);
      expect(l.decor.filter((d) => d.kind === 'rock').every((d) => DECOR_SIZE.rock.h * (d.scale ?? 1) <= 0.5 + 1e-9), `seed ${seed} decor rocks`).toBe(true);
    }
    for (const seed of [9, 15, 28, 35]) expect(validateLevel(buildRiverValley(seed)), `seed ${seed}`).toEqual([]);
  }, 300000);

  it('bamboo density at ANY position (seed 1): the reviewer window at (143.353, 33.204) holds ≤ 11 canes, and a 0.1 m sweep of every 4 × 4 m window over each grove finds none over 11', () => {
    const canes = level.decor.filter((d) => d.kind === 'bamboo').map((d) => d.pos);
    const inWin = (x: number, z: number) => canes.filter((c) => c.x >= x && c.x <= x + 4 && c.z >= z && c.z <= z + 4).length;
    expect(inWin(143.353, 33.204)).toBeLessThanOrEqual(11);
    let worst = 0;
    for (const g of GROVES.get(level)!) {
      const { cx, cz, rx, rz } = g.spec;
      const local = canes.filter((c) => Math.abs(c.x - cx) <= rx + 5 && Math.abs(c.z - cz) <= rz + 5);
      for (let x = cx - rx - 4; x <= cx + rx; x += 0.1)
        for (let z = cz - rz - 4; z <= cz + rz; z += 0.1) {
          let n = 0;
          for (const c of local) if (c.x >= x && c.x <= x + 4 && c.z >= z && c.z <= z + 4) n++;
          worst = Math.max(worst, n);
        }
    }
    console.log(`bamboo: densest 4 × 4 m window (0.1 m sweep) ${worst} canes; ${canes.length} canes`);
    expect(worst).toBeLessThanOrEqual(11);
  }, 300000);

  it('thickets, vines and enemy classes: bamboo hides, forts are climbed by vines, every squad has an archer, three phantoms', () => {
    const th = level.zones.filter((z) => z.kind === 'thicket');
    console.log(`thickets: ${th.length} — ${th.map((z) => `${(z.box.max.x - z.box.min.x).toFixed(1)} × ${(z.box.max.z - z.box.min.z).toFixed(1)} m at (${((z.box.min.x + z.box.max.x) / 2).toFixed(0)}, ${((z.box.min.z + z.box.max.z) / 2).toFixed(0)})`).join('; ')}`);
    expect(th.length).toBeGreaterThanOrEqual(3);
    expect(level.zones.some((z) => z.kind === 'climb')).toBe(false); // no ladder volumes anywhere
    const towers = level.solids.filter((s) => s.tag === 'tower');
    expect(towers.every((t) => !t.climbable)).toBe(true);
    const vines = level.solids.filter((s) => s.tag === 'vine');
    // ONE strand per designed route on a sheer tower face: two per fort, 0.4 m wide, and vines nowhere else on a fort
    for (const f of level.forts) expect(vines.filter((v) => v.group === f.id).length, `fort ${f.id} vines`).toBe(2);
    for (const v of vines) expect(Math.max(v.box.max.x - v.box.min.x, v.box.max.z - v.box.min.z), `vine ${v.id} width`).toBeCloseTo(0.4, 6);
    expect(vines.length).toBe(7); // + two on the sheer shaft flanks of the cliff band and one out of the gallery pit
    const ninjas = level.spawns.enemies.filter((e) => e.kind === 'ninja');
    expect(ninjas.length).toBe(27);
    expect(ninjas.every((e) => e.class)).toBe(true);
    expect(ninjas.filter((e) => e.class === 'phantom').map((e) => e.id).sort()).toEqual([101, 109, 125]);
    const p109 = ninjas.find((e) => e.id === 109)!.pos;
    expect(th.some((z) => p109.x >= z.box.min.x && p109.x <= z.box.max.x && p109.z >= z.box.min.z && p109.z <= z.box.max.z), 'phantom 109 stands in a thicket').toBe(true);
    const phys = new PhysicsWorld(level);
    const sees = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) => phys.lineOfSight({ ...from, y: from.y + 1.6 }, to);
    for (const g of new Set(ninjas.map((e) => e.groupId))) {
      const squad = ninjas.filter((e) => e.groupId === g);
      const archers = squad.filter((e) => e.class === 'archer');
      expect(archers.length, `squad ${g}`).toBe(squad.length >= 5 ? 2 : 1);
      // the archer stands at least as high as the rest of its squad (bar phantoms) and sees most of it
      const a = archers[0];
      expect(a.pos.y).toBeGreaterThanOrEqual(Math.max(...squad.filter((e) => e.class !== 'phantom').map((e) => e.pos.y)) - 1e-6);
      const seen = squad.filter((e) => e !== a && sees(a.pos, { ...e.pos, y: e.pos.y + 1 })).length;
      expect(seen, `archer ${a.id} sees its squad`).toBeGreaterThanOrEqual(Math.ceil((squad.length - 1) / 2));
    }
    // every fort: at least two vine routes up its outer wall (their archer cover is checked with the real climbing
    // body and arrow paths in src/poc/world/vines.test.ts)
    for (const f of level.forts) expect(vines.filter((v) => v.group === f.id).length, `fort ${f.id}`).toBeGreaterThanOrEqual(2);
  });

  it('landform seam: no hook = the v2.2 valley bit for bit; a hook drawing from its own rng changes nothing else', () => {
    expect(buildRiverValley(1, {})).toEqual(level);
    let drawn = 0;
    const idle: LandformHook = {
      shapeTerrain: (_tc, ctx) => void (drawn += ctx.rng.next() > -1 ? 1 : 0),
      placeRocks: (_b, ctx) => void (drawn += ctx.rng.next() > -1 ? 1 : 0),
    };
    expect(buildRiverValley(1, { landforms: idle })).toEqual(level);
    expect(drawn).toBe(2);
    const sites = valleySites();
    expect(SITES.length).toBe(sites.length);
    for (const k of ['pad', 'route', 'lane', 'post', 'vine', 'roof-access', 'crossing']) expect(sites.some((st) => st.kind === k), k).toBe(true);
  }, 60000);

  it('landform seam: landformsRespectSites accepts a hook that keeps out of the sites and rejects one that does not', () => {
    const outside = (x: number, z: number) => !siteAt(valleySites(), x, z);
    const good: LandformHook = {
      // an outcrop on the far west slope, outside every site
      shapeTerrain: (tc) => tc.apply((x, z, h) => (x < -150 && z > -150 && z < 150 && outside(x, z) ? h + 2 * Math.exp(-(((x + 200) / 12) ** 2 + (z / 12) ** 2)) : h)),
      placeRocks: (b) => void b.solid(box3(-201, b.th(-200, 0) - 0.5, -1, -199, b.th(-200, 0) + 1.5, 1), 'rock', { tag: 'rock' }),
    };
    expect(outside(-200, 0)).toBe(true);
    expect(landformsRespectSites(1, good)).toEqual([]);
    const bad: LandformHook = {
      shapeTerrain: (tc) => tc.apply((_x, _z, h) => h - 1),
      placeRocks: (b) => {
        const cp = CHECKPOINTS[0];
        b.solid(box3(cp[0] - 1, b.th(cp[0], cp[1]) - 0.5, cp[1] - 1, cp[0] + 1, b.th(cp[0], cp[1]) + 1, cp[1] + 1), 'rock', { tag: 'rock' });
      },
    };
    // a rock whose edge crosses a patrol line between its corners (ninja 107's leg along z 30) — exact segment–rectangle test
    const crossing: LandformHook = { placeRocks: (b) => void b.solid(box3(41.8, 0, 20.1, 43.8, 9, 32.1), 'rock', { tag: 'rock' }) };
    const pc = landformsRespectSites(1, crossing);
    expect(pc.some((m) => /placed inside site 'patrol of 107'/.test(m)), pc.join('\n')).toBe(true);
    expect(siteTouching(valleySites(), box3(41.8, 0, 20.1, 43.8, 9, 32.1))?.kind).toBe('lane');
    const p = landformsRespectSites(1, bad);
    expect(p.some((m) => /terrain moved 1\.00 m .* inside site/.test(m)), p.join('\n')).toBe(true);
    expect(p.some((m) => /solid \d+ \(rock\) placed inside site 'checkpoint'/.test(m)), p.join('\n')).toBe(true);
  }, 120000);

  it('logs validator findings on the core test level (for the captain)', () => {
    const f = validateLevel(makeTestLevel());
    console.log(`makeTestLevel(): ${f.length} finding(s)\n${f.join('\n')}`);
    expect(Array.isArray(f)).toBe(true);
  });
});

function groupsOf(l: Level): EnemySpawn[][] {
  const m = new Map<number, EnemySpawn[]>();
  for (const e of l.spawns.enemies) if (e.kind === 'ninja') m.set(e.groupId, [...(m.get(e.groupId) ?? []), e]);
  return [...m.values()];
}

function hasPerch(l: Level, group: EnemySpawn[]): boolean {
  const S = STEALTH_LAYOUT;
  for (const e of group) {
    const route = e.patrol ? [...e.patrol, e.patrol[0]] : [e.pos, e.pos];
    const pts = route.slice(1).flatMap((b, i) => {
      const a = route[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
    });
    for (const p of pts)
      for (const s of l.solids) {
        const top = s.box.max.y - p.y;
        if (top < S.perchMin || top > S.perchMax) continue;
        const dx = Math.max(s.box.min.x - p.x, 0, p.x - s.box.max.x);
        const dz = Math.max(s.box.min.z - p.z, 0, p.z - s.box.max.z);
        if (Math.hypot(dx, dz) <= S.perchHoriz && s.box.max.x - s.box.min.x >= 0.7 && s.box.max.z - s.box.min.z >= 0.7) return true;
      }
  }
  return false;
}
