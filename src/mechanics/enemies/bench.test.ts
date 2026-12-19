// Pursuit cost (opt-in: RN_BENCH=1 npx vitest run src/mechanics/enemies/bench.test.ts). The frozen Heron Gate piece of
// the former river valley (fixtures/heronGate) with its squad G4 plus 24 bench blades (six squads of four around and
// inside the fort: 28 ninjas), all alerted on a player on the wall-walk; per-step cost WITH pursuit vs WITHOUT (PURSUIT.enabled = false: the v2.1
// behaviour) measured alternately in the same process, so both see the same machine state. The only wall-time
// assertion (paired: the median of the per-round p99 ratios ≤ PURSUIT_COST_RATIO + BENCH_TOLERANCE) runs under
// RN_BENCH only — never in the always-on suite.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import type { EnemySpawn, Level } from '../../core/contract';
import { spawnEnemies } from '../shared/enemy';
import { thawLevel } from '../shared/testing/frozenLevel';
import { HERON_GATE } from './fixtures/heronGate';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { createNinja } from './index';
import { navFor, PURSUIT } from './nav';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

const PURSUIT_COST_RATIO = 1.3;
const BENCH_TOLERANCE = 0.1; // shared-machine noise between paired rounds

/** The bench level: the Heron Gate piece + six squads of four (outside S, SW, SE, the gate road, inside, the east side). */
function benchLevel(): Level {
  const level = thawLevel(HERON_GATE);
  const centres: [number, number][] = [[108, 78], [100, 79], [116, 79], [122, 72], [108, 100], [140, 100]];
  let id = 3000;
  centres.forEach(([x, z], g) => {
    for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]])
      level.spawns.enemies.push({ id: id++, kind: 'ninja', pos: { x: x + dx, y: 20, z: z + dz }, yaw: 0, groupId: 300 + g } as EnemySpawn);
  });
  return level;
}

function run(pursuit: boolean, seconds = 30): { mean: number; p50: number; p95: number; p99: number; max: number } {
  PURSUIT.enabled = pursuit;
  const level = benchLevel();
  const sim = new Sim(level);
  const player = new StubPlayer({ spawn: { x: 108, y: 28, z: 88.75 }, yaw: 0 }); // on the wall-walk: pursuit matters
  sim.add(player);
  const ninjas = spawnEnemies(level, { ninja: createNinja }, { shuriken: stubShuriken }, (a) => sim.add(a));
  sim.step(emptyInput(), FIXED_DT);
  if (pursuit) navFor(sim.physics); // the one-off build is reported separately
  const ctx = sim.context(emptyInput(), FIXED_DT);
  for (const n of ninjas) n.notice(ctx, player.pos, 'group');
  const ts: number[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    player.health.invuln = 5;
    const t0 = performance.now();
    sim.step(emptyInput(), FIXED_DT);
    if (i >= 60) ts.push(performance.now() - t0);
  }
  ts.sort((a, b) => a - b);
  const q = (p: number) => ts[Math.min(ts.length - 1, Math.floor(p * ts.length))];
  return { mean: ts.reduce((a, b) => a + b, 0) / ts.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: ts[ts.length - 1] };
}

describe.skipIf(env.RN_BENCH !== '1')('pursuit cost (RN_BENCH=1)', () => {
  it('28 alerted ninjas at the frozen Heron Gate: per-step p50 / p99 with vs without pursuit, alternated ×3; nav build', () => {
    const t0 = performance.now();
    const g = navFor(new (Sim)(benchLevel()).physics);
    const build = performance.now() - t0;
    const proto = Object.getPrototypeOf(g) as { route: (...a: unknown[]) => unknown };
    const orig = proto.route;
    let rN = 0;
    let rT = 0;
    let rMax = 0;
    let rRelax = 0;
    proto.route = function (this: unknown, ...a: unknown[]) {
      const r0 = (this as { relaxed: number }).relaxed;
      const t1 = performance.now();
      const r = orig.apply(this, a);
      const d = performance.now() - t1;
      rRelax += (this as { relaxed: number }).relaxed - r0;
      rN++;
      rT += d;
      rMax = Math.max(rMax, d);
      return r;
    };
    const off: number[] = [];
    const on: number[] = [];
    const ratios: number[] = [];
    const rows: string[] = [];
    for (let k = 0; k < 3; k++) {
      const a = run(false);
      const b = run(true);
      off.push(a.p99);
      on.push(b.p99);
      ratios.push(b.p99 / a.p99);
      const f = (x: typeof a) => `mean ${x.mean.toFixed(3)} p50 ${x.p50.toFixed(3)} p95 ${x.p95.toFixed(3)} p99 ${x.p99.toFixed(3)} max ${x.max.toFixed(2)}`;
      rows.push(`round ${k + 1}: without ${f(a)} · with ${f(b)} ms · p99 ratio ${(b.p99 / a.p99).toFixed(2)}`);
    }
    PURSUIT.enabled = true;
    proto.route = orig;
    rows.push(`routes: ${rN} queries, ${(rT / Math.max(1, rN)).toFixed(2)} ms mean, ${rMax.toFixed(1)} ms max, ${(rRelax / Math.max(1, rN)).toFixed(0)} links relaxed per query (3 rounds)`);
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[1];
    console.log(`[bench] nav: ${g.links.length} links, build ${build.toFixed(0)} ms (graph ${g.buildMs.toFixed(0)} ms)\n[bench] ${rows.join('\n[bench] ')}\n[bench] p99 median: without ${med(off).toFixed(3)} · with ${med(on).toFixed(3)} ms · ratio ${(med(on) / med(off)).toFixed(2)} · median paired ratio ${med(ratios).toFixed(2)}`);
    expect(on.length).toBe(3);
    expect(med(ratios)).toBeLessThanOrEqual(PURSUIT_COST_RATIO + BENCH_TOLERANCE);
  }, 600_000);
});
