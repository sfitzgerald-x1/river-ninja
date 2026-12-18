// v4.11: the fire check's cost (review of v4.10: 7.09 ms median for one phaseEnd with 30 live patches overlapping
// water — the 5 cm grid per patch, per candidate, per height). Now: the dry lattice points found once per footprint
// position (shared by every patch and height), the water answers memoised for the whole search, the dry-overlap answer
// memoised per plan position and patch. v4.11.1 (review): the lattice is v4.10's own — anchored to the CANDIDATE
// footprint with its exact arithmetic — and there is no axis precheck (it rejected exact tangencies); a paired test
// against a reference copy of v4.10's search pins the equivalence.
import { describe, expect, it } from 'vitest';
import type { FireZoneView, Level, River, SimContext, Solid } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { fireField } from '../shared/fire';
import { FIRE } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { BODY_R } from './motor';
import { inp, rig } from './testkit';

const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const at = (z: number, x = 0): Vec3 => ({ x, y: 0.001, z });
const channel = (lo: number, hi: number, depth = 0.25): River => ({ points: [{ x: -5, y: (lo + hi) / 2 }, { x: 5, y: (lo + hi) / 2 }], widths: [hi - lo, hi - lo], surfaceY: [depth, depth], flow: 0 });

/** The reviewer's cost fixture: a channel z 5.25–6.7, `n` patches of radius 2.4 at z 6.9 (their wet overlap is graded). */
function fixture(n: number) {
  const r = rig(at(0), { combat: createCombatKit().combat, settle: 2, level: (l: Level) => { flatLevel([])(l); l.rivers = [channel(5.25, 6.7)]; } } as never);
  const c: SimContext = r.sim.context(inp({}), 1 / 60);
  for (let i = 0; i < n; i++)
    expect(fireField(r.sim.physics).ignite(c, { ownerId: 910 + i, faction: 'enemy', pos: at(6.9, (i - 14.5) * 0.002), radius: 2.4, duration: 30, hitKind: 'enemyFire' } as never)).not.toBeNull();
  const m = r.p.body as unknown as { phaseEnd: (d: { x: number; z: number }, ph: unknown, ctx: SimContext) => Vec3 | null; fireGridSamples: number };
  const ph = r.sim.physics;
  return { r, m, ph, run: () => m.phaseEnd({ x: 0, z: 1 }, ph, c) };
}

describe('v4.11: the fire check is cheap without weakening the rule', () => {
  it('the cost fixture (30 wet overlapping patches): the end is unchanged (z 6), the grid samples and water queries are pinned', () => {
    const f = fixture(30);
    let calls = 0;
    const orig = f.ph.waterAt;
    f.ph.waterAt = function (...a: Parameters<typeof orig>) {
      calls++;
      return orig.apply(this, a);
    };
    f.m.fireGridSamples = 0;
    const end = f.run();
    f.ph.waterAt = orig;
    expect(end!.z).toBeCloseTo(6, 8);
    // (pinned: one search — the v4.10 grid took 22,680 lattice samples and > 60,000 water queries here)
    expect(f.m.fireGridSamples).toBe(EXPECTED_SAMPLES);
    expect(calls).toBeLessThanOrEqual(EXPECTED_CALLS);
  });
  it.skipIf(!MEASURE)('MEASURE: median phaseEnd cost with 0 and 30 patches', () => {
    for (const n of [0, 30]) {
      const f = fixture(n);
      for (let i = 0; i < 75; i++) f.run();
      const ts: number[] = [];
      for (let i = 0; i < 121; i++) {
        const t = performance.now();
        f.run();
        ts.push(performance.now() - t);
      }
      ts.sort((a, b) => a - b);
      console.log('PHASE_COST', JSON.stringify({ patches: n, medianMs: ts[60], p90Ms: ts[108] }));
      if (n === 30) expect(ts[60]).toBeLessThanOrEqual(1);
    }
  });
});
/** (measured: the candidate footprint's 27 × 27 lattice once — 729 samples; ≤ 790 water queries incl. the named points) */
const EXPECTED_SAMPLES = 729;
const EXPECTED_CALLS = 790;

// ------------------------------------------------------------------------------------------- v4.11.1: equivalence
/** v4.10's patchBurns, verbatim (the reference the memoised search must agree with, decision for decision). */
function patchBurnsV410(ctx: SimContext, v: FireZoneView, q: Vec3, grow: number): boolean {
  if (v.faction === 'player' || q.y < v.pos.y - FIRE.below || q.y > v.pos.y + FIRE.height) return false;
  const r = BODY_R + grow;
  const nx = Math.min(q.x + r, Math.max(q.x - r, v.pos.x));
  const nz = Math.min(q.z + r, Math.max(q.z - r, v.pos.z));
  if (Math.hypot(nx - v.pos.x, nz - v.pos.z) > v.radius) return false;
  const inside = (x: number, z: number) => Math.hypot(x - v.pos.x, z - v.pos.z) <= v.radius;
  const dry = (x: number, z: number) => {
    const w = ctx.physics.waterAt(x, z);
    return !(w && w.depth > FIRE.waterDepth);
  };
  const named: [number, number][] = [[nx, nz], [q.x, q.z]];
  for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) if (sx || sz) named.push([q.x + sx * r, q.z + sz * r]);
  for (const [x, z] of named) if (inside(x, z) && dry(x, z)) return true;
  const n = Math.max(2, Math.ceil((2 * r) / 0.05));
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const x = q.x - r + (2 * r * i) / n;
      const z = q.z - r + (2 * r * j) / n;
      if (inside(x, z) && dry(x, z)) return true;
    }
  return false;
}
type Ground = 'flat' | 'ramp' | 'stair';
interface Case {
  type: Ground;
  x: number;
  z: number;
  yaw: number;
  air: number;
  water: [number, number, number][];
  patches: [number, number, number, 'enemy' | 'player', number][]; // z, radius, x, faction, y
}
const hOf = (type: Ground) => (z: number) => (type === 'ramp' ? Math.max(0, z - 1) * 0.14 : type === 'stair' ? Math.max(0, Math.min(8, Math.floor(z))) * 0.18 : 0);
/** The reviewer's fixture family: flat / ramp / stair ground, water bands, hostile (or own) patches; the real kit. */
function scene(o: Case, reference: boolean) {
  const h = hOf(o.type);
  const kit = createCombatKit();
  const solids: Solid[] = o.type === 'stair' ? Array.from({ length: 8 }, (_, i) => ({ id: 500 + i, material: 'stone', box: box3(-10, -1, 1 + i, 10, (i + 1) * 0.18, i + 2) }) as Solid) : [];
  const r = rig({ x: o.x, y: h(o.z) + 0.001, z: o.z }, {
    yaw: o.yaw,
    combat: kit.combat,
    settle: 2,
    level: (l: Level) => {
      flatLevel(solids)(l);
      if (o.type === 'ramp') l.terrain = terrainFromFn(-12, -12, 0.5, 49, 53, (_x, z) => h(z));
      l.rivers = o.water.map(([a, b, s]) => ({ points: [{ x: -65, y: (a + b) / 2 }, { x: 65, y: (a + b) / 2 }], widths: [b - a, b - a], surfaceY: [s, s], flow: 0 }));
    },
  } as never);
  const p = r.p;
  const m = p.body as unknown as { phaseEnd: (d: { x: number; z: number }, ph: unknown, ctx: SimContext) => Vec3 | null; grounded: boolean; mode: string; patchBurns: unknown };
  if (reference) m.patchBurns = patchBurnsV410;
  p.grantAbility('phase');
  const c = r.sim.context(inp({}), 1 / 60);
  if (o.air) {
    p.pos.y = o.air;
    m.grounded = false;
    m.mode = 'air';
    p.vel.y = 0;
  }
  const ff = fireField(r.sim.physics);
  o.patches.forEach(([z, radius, x, faction, y], i) => ff.ignite(c, { ownerId: 910 + i, faction, pos: { x, y, z }, radius, duration: 30, hitKind: faction === 'enemy' ? 'enemyFire' : 'fire' } as never));
  const charges = () => (p.hud() as unknown as { abilities: { id: string; charges: number }[] }).abilities.find((a) => a.id === 'phase')!.charges;
  return {
    end: () => m.phaseEnd({ x: Math.sin(o.yaw), z: Math.cos(o.yaw) }, r.sim.physics, c),
    /** One real step with forward + F: the snap result, the charge spent, the published pose. */
    press: () => {
      const before = charges();
      r.step({ yaw: o.yaw, down: ['forward', 'ability3'], pressed: ['ability3'] });
      return { result: (p.body as unknown as { snapResult?: string }).snapResult, spent: before - charges(), pos: { ...p.pos } };
    },
  };
}
const base = (o: Partial<Case>): Case => ({ type: 'flat', x: 0, z: 0, yaw: 0, air: 0, water: [], patches: [], ...o });

describe('v4.11.1: the memoised search decides exactly as v4.10', () => {
  it('the burning-strip fixture (a 4.8 cm dry strip between two channels inside a hostile patch): BLOCKED, no charge', () => {
    const o = base({ z: 0.047, water: [[5.25, 6.051, 0.25], [6.099, 6.75, 0.25]], patches: [[6.9, 5.6, 0, 'enemy', 0.001]] });
    const got = scene(o, false).press();
    const ref = scene(o, true).press();
    expect(got.result).toBe('blocked');
    expect(got.spent).toBe(0);
    expect(got).toEqual(ref);
  });
  for (const radius of [1, 2, 2.2, 2.4])
    it(`an exact tangency (patch radius ${radius}): the end is v4.10's`, () => {
      // (the reviewer's: the axis separation equals r + radius to the last bit; the nearest-point test decides)
      const r = BODY_R + 0.3;
      const x = -10;
      const cx = x + r + radius + 0.0;
      const o = base({ x, patches: [[6, radius, cx, 'enemy', 0.001]] });
      const got = scene(o, false).end();
      const ref = scene(o, true).end();
      expect(got).toEqual(ref);
    });
  it("the reviewer's tangency (−10, 0, 0), fire (−7.35, 6) radius 2: ends at z 5.30", () => {
    const o = base({ x: -10, patches: [[6, 2, -7.35, 'enemy', 0.001]] });
    const got = scene(o, false).end();
    expect(got!.z).toBeCloseTo(5.3, 6);
    expect(got).toEqual(scene(o, true).end());
  });
  it('seeded paired comparison against v4.10 (flat / ramp / stair, dry and wet, ground and air): identical decisions', () => {
    const rng = new Rng(0x4601);
    const u = (a: number, b: number) => rng.range(a, b);
    let n = 0;
    for (const type of ['flat', 'ramp', 'stair'] as Ground[])
      for (const wet of [false, true])
        for (let i = 0; i < 50; i++) {
          const h = hOf(type);
          const x = u(-0.65, 0.65);
          const z = u(-0.1, 0.1);
          const yaw = u(-0.34, 0.34);
          const air = rng.next() < 0.18 ? u(1.65, 3.6) : 0;
          const water: [number, number, number][] = [];
          if (wet) {
            const left = u(1.2, 6.4);
            const width = u(0.16, 1.95);
            const surface = (type === 'ramp' ? h(left + width / 2) : 0) + u(0.06, 0.46);
            water.push([left, left + width, surface]);
            if (rng.next() < 0.4) water.push([left + width + u(0.01, 0.35), left + width + u(0.55, 1.6), surface + 0.05]);
          }
          const patches: Case['patches'] = [];
          const count = 1 + Math.floor(rng.next() * 5);
          for (let j = 0; j < count; j++) {
            const pz = u(-0.5, 9.5);
            patches.push([pz, u(0.18, 3.4), x + pz * Math.tan(yaw) + u(-2.5, 2.5), rng.next() < 0.12 ? 'player' : 'enemy', h(pz) + (rng.next() < 0.15 ? u(-0.8, 2.2) : 0.001)]);
          }
          const o: Case = { type, x, z, yaw, air, water, patches };
          const got = scene(o, false).press();
          const ref = scene(o, true).press();
          expect(got, `${type} ${wet ? 'wet' : 'dry'} #${i} ${JSON.stringify(o)}`).toEqual(ref);
          n++;
        }
    // the reviewer's stress strips: a 3–5 cm dry strip between two channels under a hostile patch
    for (let i = 0; i < 60; i++) {
      const gap = u(0.0301, 0.0499);
      const mid = u(6.15, 6.58);
      const o = base({ z: u(0.003, 0.049), x: u(-0.6, 0.6), water: [[5.25, mid - gap / 2, 0.25], [mid + gap / 2, 6.75, 0.25]], patches: [[6.9, u(1, 6.1), u(-0.6, 0.6), 'enemy', 0.001]] });
      expect(scene(o, false).press(), `strip #${i} ${JSON.stringify(o)}`).toEqual(scene(o, true).press());
      n++;
    }
    expect(n).toBe(360);
  }, 300_000);
});
