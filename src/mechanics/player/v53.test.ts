// W-ENTRY (user: "You cant run over the river from the far bank near the waterfall edge"): a sprint that walks off DRY
// ground into water starts a water run with the feet up to LOCAL.waterRunEntryDepth (0.8 m) under the surface — a level
// bank that meets half a metre of water at once is run onto, not waded into (on seeds 2 / 3 / 7 / 42 of the ascent the
// river below the falls stands 0.47–0.71 m deep at its bank's edge: skimSurfaceTol 0.3 refused the run, the wading
// brake took him under skimMinSpeed in two ticks and he swam). Airborne landings, swimmers and waders are unchanged.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from 'vitest';
import type { Actor, Level, River, Solid } from '../../core/contract';
import { TrainingDummy } from '../shared/testing/stubs';
import { terrainFromFn } from '../../core/terrain';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildAscent } from '../../world/ascent';
import { createPlayer } from './index';
import { LOCAL } from './motor';
import { MOVE } from '../shared/tuning';
import { inp, rig } from './testkit';
import { a2Trials, waterTrial, type WaterTrial } from './waterRuns';

/** A band of water over z0…z1 (a river along x), surface s. */
const band = (z0: number, z1: number, s: number): River => ({ points: [{ x: -40, y: (z0 + z1) / 2 }, { x: 40, y: (z0 + z1) / 2 }], widths: [z1 - z0, z1 - z0], surfaceY: [s, s], flow: 0 });
/** Terrain from fn; the rivers given; nothing else. */
const lvl = (fn: (x: number, z: number) => number, rivers: River[]) => (l: Level) => {
  l.terrain = terrainFromFn(-40, -40, 0.25, 321, 401, fn);
  l.rivers = rivers;
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** The seam head's shape: the bank (z < 0) is LEVEL with the bed under the first metres of water; the surface stands
 *  `d` above both; deeper from z 3. */
const standing = (d: number) => lvl((_x, z) => (z < 0 ? -d : z < 3 ? -d : z < 40 ? -2 : -d), [band(0, 40, 0)]);

function sprint(level: (l: Level) => void, o: { y: number; down?: ('forward' | 'sprint')[]; ticks?: number }) {
  const r = rig({ x: 0, y: o.y, z: -6 }, { yaw: 0, level });
  const modes: string[] = [];
  let firstWet = -1;
  let skimAt = -1;
  let wadedBeforeRun = 0;
  let entrySpeed = 0;
  for (let t = 0; t < (o.ticks ?? 90); t++) {
    r.step({ yaw: 0, down: o.down ?? ['forward', 'sprint'] });
    const m = r.p.body;
    const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
    if (firstWet < 0 && w && r.p.pos.y <= w.surfaceY + 0.02) firstWet = t;
    if (skimAt < 0 && m.skimming) {
      skimAt = t;
      entrySpeed = Math.hypot(r.p.vel.x, r.p.vel.z);
    }
    if (skimAt < 0 && m.wading) wadedBeforeRun++;
    modes.push(m.mode);
  }
  return { r, firstWet, skimAt, wadedBeforeRun, entrySpeed, swam: modes.includes('swim'), z: r.p.pos.z };
}

describe('W-ENTRY: a sprint off a level bank into standing water runs onto it', () => {
  for (const d of [0.3, 0.5, 0.7, 0.79])
    it(`${d} m of water at the bank's edge: the run starts on the first wet tick, at sprint speed, no wading`, () => {
      const s = sprint(standing(d), { y: -d, ticks: 180 });
      expect(s.firstWet).toBeGreaterThan(0);
      expect(s.skimAt).toBe(s.firstWet);
      expect(s.wadedBeforeRun).toBe(0);
      expect(s.entrySpeed).toBeGreaterThan(MOVE.skimMinSpeed);
      expect(s.r.p.pos.z).toBeGreaterThan(15); // the run carried him out over the deep water
    });
  it('0.81 m (deeper than the entry depth): no run — he swims, as before', () => {
    const s = sprint(standing(0.81), { y: -0.81 });
    expect(s.skimAt).toBe(-1);
    expect(s.swam).toBe(true);
  });
  it('at a walk (under skimMinSpeed): no run — he wades, then swims where it is deep', () => {
    const s = sprint(standing(0.5), { y: -0.5, down: ['forward'], ticks: 240 });
    expect(s.skimAt).toBe(-1);
    expect(s.wadedBeforeRun).toBeGreaterThan(0);
    expect(s.swam).toBe(true);
  });
  it('a wader on a 0.5 m bed cannot start a run from the bed (sprint is capped by the wading brake)', () => {
    const level = standing(0.5);
    const r = rig({ x: 0, y: -0.5, z: 1 }, { yaw: 0, level });
    let skim = false;
    for (let t = 0; t < 60; t++) {
      r.step({ yaw: 0, down: ['forward', 'sprint'] });
      skim ||= r.p.body.skimming;
    }
    expect(skim).toBe(false);
  });
  it('a bank with a drop to the water (bank 0, bed −0.5, surface 0): the run as before (airborne crossing)', () => {
    const s = sprint(lvl((_x, z) => (z < 0 ? 0 : z < 3 ? -0.5 : z < 40 ? -2 : 0), [band(0, 40, 0)]), { y: 0 });
    expect(s.skimAt).toBeGreaterThan(0);
    expect(s.wadedBeforeRun).toBe(0);
  });
  it('the ford (0.25 m over a paved bed, 8 m wide): a sprint runs over it, as before (inside skimSurfaceTol), to the far bank', () => {
    const s = sprint(lvl((_x, z) => (z < 0 || z > 8 ? 0 : -0.25), [band(0, 8, 0)]), { y: 0, ticks: 150 });
    expect(s.skimAt).toBeGreaterThan(0);
    expect(s.swam).toBe(false);
    expect(s.z).toBeGreaterThan(10);
  });
});

describe('W-ENTRY: the entry variants', () => {
  it('a wet-footed bank: a sprint through 0.1 m of water into 0.6 m runs (already running from the shallows)', () => {
    // bank 0, 0.1 m over the bed for z 0…3 (surface 0.1), then a bed 0.6 m under the same surface, deep from z 6
    const s = sprint(lvl((_x, z) => (z < 0 ? 0 : z < 3 ? 0 : z < 6 ? -0.5 : z < 40 ? -2 : 0.1), [band(0, 40, 0.1)]), { y: 0, ticks: 180 });
    expect(s.skimAt).toBeGreaterThan(0);
    expect(s.wadedBeforeRun).toBe(0);
    expect(s.z).toBeGreaterThan(15);
  });
  it('a shallow angle (15° to the bank) into 0.5 m of standing water: the run starts on the first wet tick', () => {
    const yaw = Math.PI / 2 - (15 * Math.PI) / 180;
    const r = rig({ x: -30, y: -0.5, z: -3 }, { yaw, level: standing(0.5) });
    let firstWet = -1;
    let skimAt = -1;
    for (let t = 0; t < 120 && skimAt < 0; t++) {
      r.step({ yaw, down: ['forward', 'sprint'] });
      const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
      if (firstWet < 0 && w && r.p.pos.y <= w.surfaceY + 0.02) firstWet = t;
      if (r.p.body.skimming) skimAt = t;
    }
    expect(firstWet).toBeGreaterThan(0);
    expect(skimAt).toBe(firstWet);
  });
  it('a low deck over the water (underside 1.3 m above the bed): the free-space check refuses the run — he wades under it, no clip', () => {
    const deck = { id: 900, material: 'stone', box: box3(-40, 0.8, 0, 40, 1.0, 12) } as Solid;
    const level = (l: Level) => {
      standing(0.5)(l);
      l.solids = [deck];
    };
    const r = rig({ x: 0, y: -0.5, z: -6 }, { yaw: 0, level });
    let skim = false;
    let topHead = -Infinity;
    for (let t = 0; t < 90; t++) {
      r.step({ yaw: 0, down: ['forward', 'sprint'] });
      skim ||= r.p.body.skimming;
      if (r.p.pos.z > 0.5 && r.p.pos.z < 11) topHead = Math.max(topHead, r.p.pos.y + 1.7);
    }
    expect(skim).toBe(false);
    expect(topHead).toBeLessThanOrEqual(0.8 + 1e-6);
  });
});

/** Sprint a crossing from 5 m behind its dry side; the largest per-tick change of the published y from the first wet tick
 *  to the end of the run, and the airborne ticks over the water in that window (leaving the water's edge onto a far
 *  bank that lies below the surface is the LEVEL's drop, not the entry's: on seeds 2 / 3 the far bank is ≈ 0.7 m down). */
function riseProfile(L: Level, t: WaterTrial) {
  const sim = new Sim(L);
  const ph = sim.physics;
  const len = Math.hypot(t.to.x - t.from.x, t.to.z - t.from.z);
  const u = { x: (t.to.x - t.from.x) / len, z: (t.to.z - t.from.z) / len };
  let p0 = { ...t.from };
  for (let q = 0; q < 200 && ph.waterAt(p0.x, p0.z); q++) p0 = { x: p0.x - u.x * 0.25, z: p0.z - u.z * 0.25 };
  const s = { x: p0.x - u.x * 5, z: p0.z - u.z * 5 };
  const yaw = Math.atan2(u.x, u.z);
  const p = createPlayer({ spawn: { x: s.x, y: ph.groundHeight(s.x, s.z, 400).y + 0.02, z: s.z }, yaw });
  sim.add(p);
  let wet = false;
  let ran = false;
  let maxDy = 0;
  let air = 0;
  let prevY = p.pos.y;
  for (let i = 0; i < 200; i++) {
    sim.step(inp({ yaw, down: ['forward', 'sprint'] }), 1 / 60);
    const m = p.body;
    const w = ph.waterAt(p.pos.x, p.pos.z);
    if (!wet && w && p.pos.y <= w.surfaceY + 0.02) wet = true;
    if (wet) {
      maxDy = Math.max(maxDy, Math.abs(p.pos.y - prevY));
      if (!m.grounded && w) air++;
    }
    ran ||= m.skimming;
    if (ran && !m.skimming) break;
    prevY = p.pos.y;
  }
  return { ran, maxDy, air };
}

/** The ten A2 crossings below the falls with the boundary water there removed (as on the world's seam head). */
function a2Seed(seed: number) {
  const L = buildAscent(seed);
  L.spawns.enemies = [];
  L.zones = L.zones.filter((z) => !(z.kind === 'deepWater' && z.box.max.x > 38 && z.box.min.x < 64 && z.box.max.z > 30 && z.box.min.z < 72));
  return a2Trials()
    .slice(0, 10)
    .map((t) => ({ name: t.name, res: waterTrial(L, t) }));
}
describe('W-ENTRY on the ascent: the ten crossings below arena 2\'s falls all run', () => {
  const seeds = process.env.MEASURE ? [1, 2, 3, 7, 42] : [2];
  for (const seed of seeds)
    it(`seed ${seed}: no noEntry, no motor failure`, { timeout: 300_000 }, () => {
      const out = a2Seed(seed);
      const bad = out.filter((o) => o.res.end === 'noEntry' || o.res.end === 'footing' || o.res.end === 'stop');
      expect(bad.map((o) => `${o.name}: ${o.res.end}`)).toEqual([]);
    });
  for (const seed of seeds)
    it(`seed ${seed}: no pop — the published feet rise ≤ ${0.12} m per tick from the first wet tick, no airborne tick`, { timeout: 300_000 }, () => {
      const L = buildAscent(seed);
      L.spawns.enemies = [];
      L.zones = L.zones.filter((z) => !(z.kind === 'deepWater' && z.box.max.x > 38 && z.box.min.x < 64 && z.box.max.z > 30 && z.box.min.z < 72));
      const rows = a2Trials()
        .slice(0, 10)
        .map((t) => ({ name: t.name, ...riseProfile(L, t) }));
      for (const r of rows) {
        expect(r.ran, r.name).toBe(true);
        expect(r.maxDy, r.name).toBeLessThanOrEqual(0.12 + 1e-9);
        expect(r.air, r.name).toBe(0);
      }
    });
});

/** Condition 2 (not a height source): a staircase of pools, each surface 0.7 m above the last, a dry lip (5 cm above the
 *  previous surface, 6 m long) between them; the first 1 m of every pool stands 0.65 m deep over the lip's level. */
const POOLS = 6;
const poolStairs = (l: Level) => {
  const S = (i: number) => 0.65 + 0.7 * i; // surfaces
  const G = (i: number) => (i === 0 ? 0 : S(i - 1) + 0.05); // the dry ground before pool i
  l.terrain = terrainFromFn(-40, -40, 0.25, 321, 561, (_x, z) => {
    if (z < 0) return 0;
    const i = Math.floor(z / 12);
    if (i >= POOLS) return G(POOLS);
    const u = z - 12 * i;
    if (u < 1) return G(i); // the edge: level with the lip before it
    if (u < 6) return S(i) - 2; // deep
    return G(i + 1); // the lip after it
  });
  l.rivers = Array.from({ length: POOLS }, (_, i) => band(12 * i, 12 * i + 6, S(i)));
  l.zones = [];
  l.solids = [];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
function climbStairs(jumpAtLips: boolean) {
  const r = rig({ x: 0, y: 0, z: -8 }, { yaw: 0, level: poolStairs });
  let maxY = -Infinity;
  let jumpedAt = -99;
  for (let t = 0; t < 600; t++) {
    const z = r.p.pos.z;
    const u = z - 12 * Math.floor(z / 12);
    // jump policy: press Space once 0.6 m before each pool's edge (from the lip / the start ground)
    const nearEdge = z > -1 && (z < 0 ? z > -0.8 : u > 11.2) && r.p.body.grounded && !r.p.body.skimming;
    const jump = jumpAtLips && nearEdge && t - jumpedAt > 20;
    if (jump) jumpedAt = t;
    const held = jumpAtLips && t - jumpedAt < 14; // a full (held) jump
    r.step({ yaw: 0, down: held ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: jump ? ['jump'] : [] });
    maxY = Math.max(maxY, r.p.pos.y);
    if (r.p.pos.z > 12 * POOLS + 4) break;
  }
  return { maxY, endZ: r.p.pos.z, endY: r.p.pos.y };
}
describe('W-ENTRY condition 2: a staircase of pools is no height source', () => {
  it('each pool gains its 0.7 m by the entry; a jump at each lip (without the deep entry) reaches the same surfaces', () => {
    const withEntry = climbStairs(false);
    const keep = LOCAL.waterRunEntryDepth;
    (LOCAL as { waterRunEntryDepth: number }).waterRunEntryDepth = MOVE.skimSurfaceTol;
    let walkOld: ReturnType<typeof climbStairs>;
    let jumpOld: ReturnType<typeof climbStairs>;
    try {
      walkOld = climbStairs(false);
      jumpOld = climbStairs(true);
    } finally {
      (LOCAL as { waterRunEntryDepth: number }).waterRunEntryDepth = keep;
    }
    const top = 0.65 + 0.7 * (POOLS - 1) + 0.05; // the last lip
    // with the entry: he runs up the whole staircase
    expect(withEntry.endZ).toBeGreaterThan(12 * POOLS);
    expect(withEntry.endY).toBeCloseTo(top, 1);
    // without it, walking: he wades into the first pool and goes no higher than its surface
    expect(walkOld.maxY).toBeLessThan(0.65 + 0.01);
    // without it, a jump at each lip: the same staircase, the same top — the entry adds no height a jump does not give
    expect(jumpOld.endZ).toBeGreaterThan(12 * POOLS);
    expect(jumpOld.maxY).toBeGreaterThanOrEqual(withEntry.maxY - 1e-6);
  });
});

// W-ENTRY.1 (review of a76a493, B1): the rise has ONE target — the entry surface — and every later change of the
// surface is validated against the run's level with the ordinary per-run join budget (0.15 m) and grade rule. The
// reviewer's b1.cjs: ground at y 0 everywhere, water z 0…0.25 at y d, then contiguous 0.2 m bands each +0.15 m higher
// out to z 14.25, a dry wall from z 14.5 (the pick climbed to 8.881 m and stood on an 8.2 m wall).
const flatBands = (rivers: River[], wallH = 8.2) => (l: Level) => {
  l.terrain = terrainFromFn(-40, -40, 0.25, 321, 401, () => 0);
  l.rivers = rivers;
  l.zones = [];
  l.solids = [{ id: 42, material: 'stone', box: box3(-5, -1, 14.5, 5, wallH, 28) } as Solid];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const stairBands = (d: number, step: number, first = 0.25, n = 70) => [band(0, first, d), ...Array.from({ length: n }, (_, i) => band(first + i * 0.2, first + (i + 1) * 0.2, d + step * (i + 1)))];
function bandRun(level: (l: Level) => void, o: { jumpAt?: number; ticks?: number; hz?: number } = {}) {
  const r = rig({ x: 0, y: 0, z: -6 }, { yaw: 0, level });
  const hz = o.hz ?? 60;
  let peak = -Infinity;
  let skims = 0;
  let wallTop = false;
  let skimEnd = -1;
  for (let t = 0; t < ((o.ticks ?? 150) * hz) / 60; t++) {
    const jump = o.jumpAt === t;
    r.sim.step(inp({ yaw: 0, down: jump ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: jump ? ['jump'] : [] }), 1 / hz);
    if (r.p.body.skimming) {
      skims++;
      peak = Math.max(peak, r.p.pos.y);
    } else if (skims > 0 && skimEnd < 0) skimEnd = t;
    if (r.p.pos.z > 14.5 && r.p.body.grounded && r.p.pos.y > 1) wallTop = true;
  }
  return { peak, skims, wallTop, z: r.p.pos.z };
}
describe('W-ENTRY.1: the rise is bound to the entry surface + the run\u2019s join budget', () => {
  for (const hz of [60, 30])
    it(`the reviewer\u2019s 0.15 m band staircase, entry at 0.7 m (rising), ${hz} Hz: peak ≤ entry + 0.15 m, the run breaks, no wall top`, () => {
      const s = bandRun(flatBands(stairBands(0.7, 0.15)), { hz });
      if (hz === 60) expect(s.skims).toBeGreaterThan(0); // (at 30 Hz the first water he touches can already be the next band)
      expect(s.peak).toBeLessThanOrEqual(0.7 + 0.15 + 1e-6);
      expect(s.wallTop).toBe(false);
    });
  for (const hz of [60, 30])
    it(`a steep continuous river (surface 0.7 → 10.7 m over 14 m), ${hz} Hz: no lift beyond the grade rule, no wall top`, () => {
      const slope: River = { points: [{ x: 0, y: 0 }, { x: 0, y: 14 }], widths: [8, 8], surfaceY: [0.7, 10.7], flow: 0 };
      const s = bandRun(flatBands([slope]), { hz });
      expect(s.peak).toBeLessThan(0.7 + 0.5);
      expect(s.wallTop).toBe(false);
    });
  it('the same staircase entered at 0.25 m (no rise): as the parent — skims to 0.40 m and breaks', () => {
    const s = bandRun(flatBands(stairBands(0.25, 0.15)));
    expect(s.peak).toBeLessThanOrEqual(0.4 + 1e-6);
    expect(s.wallTop).toBe(false);
  });
  for (const d of [0.25, 0.7])
    it(`a single step ${d} → 9 m: no lift (the run ends at the step)`, () => {
      const s = bandRun(flatBands([band(0, 0.25, d), band(0.25, 14.25, 9)]));
      expect(s.peak).toBeLessThanOrEqual(d + 1e-6);
      expect(s.wallTop).toBe(false);
    });
  it('bands met AFTER the rise (2 m of entry water first): at most one join of the budget, then the run ends', () => {
    const s = bandRun(flatBands(stairBands(0.7, 0.15, 2)));
    expect(s.peak).toBeLessThanOrEqual(0.7 + 0.15 + 1e-6);
    expect(s.wallTop).toBe(false);
  });
  it('a band of +0.10 then +0.10 during the rise: the first is taken from the budget, the second ends the run', () => {
    const s = bandRun(flatBands(stairBands(0.7, 0.1, 0.25, 2)));
    expect(s.peak).toBeLessThanOrEqual(0.7 + 0.1 + 1e-6);
  });
  it('a downward chain (each band 0.1 m lower, from 0.7 m): free — the run carries on across all of them', () => {
    const s = bandRun(flatBands([...stairBands(0.7, -0.1, 0.25, 5), band(1.25, 14.25, 0.2)], 0.1), { ticks: 90 });
    expect(s.skims).toBeGreaterThan(30);
    expect(s.peak).toBeLessThanOrEqual(0.7 + 1e-6);
  });
  it('budget: the band staircase (0.15 m steps, entries 0.25 / 0.5 / 0.7 m) under a jump at every tick 0–60 — no 7.5 m / 8.2 m wall topped', () => {
    for (const H of [7.5, 8.2])
      for (const d of [0.25, 0.5, 0.7])
        for (let j = -1; j <= 60; j += 3) {
          const s = bandRun(flatBands(stairBands(d, 0.15), H), { jumpAt: j < 0 ? undefined : j, ticks: 180 });
          expect(s.wallTop, `H ${H} d ${d} jump ${j}`).toBe(false);
        }
  });
});

// W-ENTRY.1 (B2): the deep entry needs the IMMEDIATELY preceding tick grounded and dry — an airborne landing on the bed
// keeps skimSurfaceTol (the reviewer's variants.cjs: a jump at tick 35 / 17 lands on the bed under 0.7 m: the pick ran
// from the bed on the next tick; the parent waded). (B3): a blocked rise never manufactures ground; a living body in
// the rise column refuses the deep entry (support.cjs).
function rateRun(level: (l: Level) => void, hz: number, o: { z?: number; y?: number; jumpAt?: number; ticks?: number; each?: (r: ReturnType<typeof rig>, t: number) => void } = {}) {
  const r = rig({ x: 0, y: o.y ?? 0, z: o.z ?? -6 }, { yaw: 0, level });
  let skimmed = false;
  let fakeGround = 0;
  for (let t = 0; t < ((o.ticks ?? 120) * hz) / 60; t++) {
    o.each?.(r, t);
    const held = o.jumpAt !== undefined && t >= o.jumpAt;
    r.sim.step(inp({ yaw: 0, down: held ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: o.jumpAt === t ? ['jump'] : [] }), 1 / hz);
    skimmed ||= r.p.body.skimming;
    const g = r.sim.physics.groundHeight(r.p.pos.x, r.p.pos.z, r.p.pos.y + 0.01).y;
    if (r.p.body.grounded && !r.p.body.skimming && r.p.pos.y > g + 0.1) fakeGround++;
  }
  return { skimmed, fakeGround, r };
}
describe('W-ENTRY.1 B2: no deep entry after airtime', () => {
  for (const hz of [60, 30])
    it(`a sprint jump (tick ${hz === 60 ? 35 : 17}) landing on the bed under 0.7 m: he wades (no run from the bed), ${hz} Hz`, () => {
      const s = rateRun(lvl(() => 0, [band(0, 50, 0.7)]), hz, { z: -15, jumpAt: hz === 60 ? 35 : 17, ticks: 150 });
      expect(s.skimmed).toBe(false);
    });
  for (const hz of [60, 30])
    it(`a drop off a 0.8 m ledge without a jump, landing in 0.7 m of water: he wades, ${hz} Hz`, () => {
      // (the reviewer's grid: 0.5 m — he falls below the surface over the dry strip and lands on the bed in the water)
      const drop = (l: Level) => {
        lvl(() => 0, [band(0, 50, 0.7)])(l);
        l.terrain = terrainFromFn(-40, -40, 0.5, 161, 241, (_x, z) => (z < -1 ? 0.8 : 0));
      };
      const s = rateRun(drop, hz, { y: 0.8, ticks: 120 });
      expect(s.skimmed).toBe(false);
    });
  for (const hz of [60, 30])
    it(`the control: the same 0.7 m water from a level dry bank still runs, ${hz} Hz`, () => {
      expect(rateRun(standing(0.7), hz, { y: -0.7 }).skimmed).toBe(true);
    });
});
describe('W-ENTRY.1 B3: a blocked rise never manufactures ground; a body in the column refuses the entry', () => {
  for (const hz of [60, 30])
    it(`a deck (underside 2.34 m) from z 1.25 over 0.7 m water on a −2 m bed: never grounded above the ground, ${hz} Hz`, () => {
      const deck = { id: 42, material: 'stone', box: box3(-3, 2.34, 1.25, 3, 2.47, 18) } as Solid;
      const level = (l: Level) => {
        lvl((_x, z) => (z < 0.5 ? 0 : -2), [band(0, 40, 0.7)])(l);
        l.solids = [deck];
      };
      const s = rateRun(level, hz, { ticks: 100 });
      expect(s.fakeGround).toBe(0);
      expect(s.r.sim.physics.isFree(s.r.p.bounds())).toBe(true);
    });
  for (const [name, y] of [['standing in the water ahead', 0], ['overhead, in the rise column', 2.11]] as const)
    for (const hz of [60, 30])
      it(`a living body ${name}: no deep entry (he wades), ${hz} Hz`, () => {
        let dummy: TrainingDummy | null = null;
        const s = rateRun(lvl((_x, z) => (z < 0.5 ? 0 : -2), [band(0, 40, 0.7)]), hz, {
          ticks: 100,
          each: (r, t) => {
            if (t === 0) r.sim.add((dummy = new TrainingDummy({ id: 620, pos: { x: 0, y, z: 1.2 } })) as unknown as Actor);
            if (dummy) {
              dummy.pos.y = y;
              dummy.vel.y = 0;
            }
          },
        });
        expect(s.skimmed).toBe(false);
      });
});

// W-ENTRY.2 (the last review of 13a9d9c; the reviewer's check.cjs): (1) ONE dry grounded tick on a lip authorises the
// next deep entry (a run that ended on the lip came through skimStep → groundTick, which never set it); a jump over the
// lip still wades. (2) The exact limit: a 0.800 m gap runs, 0.801 m does not.
describe('W-ENTRY.2: a one-tick dry lip between two waters; the exact entry depth', () => {
  for (const hz of [60, 30]) {
    // a run on 0.7 m water ends on a terrain lip (rising to 0.72 m) one tick wide; deep water (surface 1.42) beyond it
    const end = hz === 60 ? 4.44 : 4.56;
    const next = hz === 60 ? 4.64 : 4.965;
    const lip = lvl((_x, z) => Math.max(0, Math.min(0.72, 0.4 * (z - 3))), [band(0, end, 0.7), band(next, 40, 1.42)]);
    it(`a run ends on a one-tick dry lip and re-enters 0.7 m deeper water on the very next tick: it runs, ${hz} Hz`, () => {
      const r = rig({ x: 0, y: 0, z: -6 }, { yaw: 0, level: lip });
      let second = false;
      let left = false;
      for (let t = 0; t < Math.round(1.8 * hz); t++) {
        r.sim.step(inp({ yaw: 0, down: ['forward', 'sprint'] }), 1 / hz);
        if (r.p.pos.z > end && !r.p.body.skimming) left = true;
        if (left && r.p.pos.z > next && r.p.body.skimming) second = true;
      }
      expect(second).toBe(true);
    });
    it(`the same, with a jump over the lip into the deep water: he wades (B2 holds), ${hz} Hz`, () => {
      const r = rig({ x: 0, y: 0, z: -6 }, { yaw: 0, level: lip });
      let jumped = -1;
      let deepRun = false;
      for (let t = 0; t < Math.round(1.8 * hz); t++) {
        const press = jumped < 0 && r.p.pos.z > end - 0.3 && r.p.body.grounded;
        if (press) jumped = t;
        const held = jumped >= 0;
        r.sim.step(inp({ yaw: 0, down: held ? ['forward', 'sprint', 'jump'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] }), 1 / hz);
        // (a landing ON the surface within skimSurfaceTol may run — that is the airborne rule; a run started from the bed may not)
        const w = r.sim.physics.waterAt(r.p.pos.x, r.p.pos.z);
        if (jumped >= 0 && r.p.pos.z > next && r.p.body.skimming && w && r.p.pos.y < w.surfaceY - MOVE.skimSurfaceTol - 1e-6) deepRun = true;
      }
      expect(jumped).toBeGreaterThan(0);
      expect(deepRun).toBe(false);
    });
    for (const [gap, runs] of [[0.8, true], [0.801, false]] as const)
      it(`the exact limit: feet 0.001, a ${gap.toFixed(3)} m gap to the surface — ${runs ? 'runs' : 'refused (swims)'}, ${hz} Hz`, () => {
        const r = rig({ x: 0, y: 0, z: -6 }, { yaw: 0, level: lvl(() => 0, [band(0, 40, 0.001 + gap)]) });
        let skim = false;
        for (let t = 0; t < hz; t++) {
          r.sim.step(inp({ yaw: 0, down: ['forward', 'sprint'] }), 1 / hz);
          skim ||= r.p.body.skimming;
        }
        expect(skim).toBe(runs);
      });
  }
});
