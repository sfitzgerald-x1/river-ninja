// W-ENTRY (user: "You cant run over the river from the far bank near the waterfall edge"): a sprint that walks off DRY
// ground into water starts a water run with the feet up to LOCAL.waterRunEntryDepth (0.8 m) under the surface — a level
// bank that meets half a metre of water at once is run onto, not waded into (on seeds 2 / 3 / 7 / 42 of the ascent the
// river below the falls stands 0.47–0.71 m deep at its bank's edge: skimSurfaceTol 0.3 refused the run, the wading
// brake took him under skimMinSpeed in two ticks and he swam). Airborne landings, swimmers and waders are unchanged.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from 'vitest';
import type { Level, River, Solid } from '../../core/contract';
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
