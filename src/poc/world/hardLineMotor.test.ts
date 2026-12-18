// THE HARD LINES AGAINST THE REAL MOTOR (always on, cut 1A-2b): the closure (MOTOR_REACH.air) and the line rule (the
// lip reach) say nothing past an arena's seal is reached; these runs hold them to the real Player with movement's
// long-jump driver (`longJump`: sprint at the target, coyote take-off over the edge, late double jump and dash, ledge
// grab + mantle), 30 jittered tries each, seed 1:
//  1. every arena: the closure's tightest air edge onto the far side, and the tightest surface below the line's top;
//  2. A3: the nine launch spots on the standing wall pair's top toward the seal (where the old seal was landed on).
// None may end standing on the line's solids or beyond the line. A motor change that opens any of them is caught here.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { highJump, longJump } from '../../mechanics/player/jumpkit';
import { inp } from '../../mechanics/player/testkit';
import { arenasOf } from '../../world/ascent/arenas';
import { ascentOf } from '../../world/ascent/memo';
import { ascentClosure } from '../../world/ascent/validate';
import { closedLevel, placeStart, type P3 } from './motorAttempts';

const T = { timeout: 900_000 };
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

/** The line's solids round a seal (the gate's posts, lintel, leaves; a cut wall beside it). */
const lineSolids = (L: Level, seal: Box3) => [seal, ...L.solids.filter((s) => s.tag !== 'temple-step' && Math.max(seal.min.x - s.box.max.x, 0, s.box.min.x - seal.max.x) <= 1 && Math.max(seal.min.z - s.box.max.z, 0, s.box.min.z - seal.max.z) <= 1 && s.box.max.y > seal.min.y + 1).map((s) => s.box)];

/** 30 jittered long jumps a → b; how many end standing on a line solid's top or past the line (the seal's far side). */
function tries(lv: Level, a: P3, b: P3, onto: 'solid' | 'terrain', line: Box3[], seal: Box3, n = 30, standing = false): { bad: number; best: number; noStart: boolean } {
  // the far side: past the seal's mid-plane, along the line from the arena's side through the seal
  const sx = (seal.min.x + seal.max.x) / 2;
  const sz = (seal.min.z + seal.max.z) / 2;
  const wide = seal.max.x - seal.min.x >= seal.max.z - seal.min.z;
  const side = (x: number, z: number) => (wide ? Math.sign(z - sz) : Math.sign(x - sx));
  const lowSide = side(a.x, a.z) || -1;
  let bad = 0;
  let best = -Infinity;
  for (let k = 0; k < n; k++) {
    const sim = new Sim(lv);
    // (a start with the body free of every solid: never spawned into the gate — depenetration would lift it on top)
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    // (the closure's footing node: the motor stands within 1.5 m and 0.6 m of it, or the edge has no launch at all)
    const st = placeStart(sim, a, yaw, 0, 1.5, 0.6);
    if (!st) return { bad: 0, best: -Infinity, noStart: true };
    const p = createPlayer({ spawn: { x: st.x, y: st.y + 0.02, z: st.z }, yaw });
    sim.add(p);
    sim.step(inp({}), 1 / 60);
    const r = longJump(sim, p, { target: { x: b.x, z: b.z }, rise: Math.min(4, b.y - a.y), onto, standing, jitter: k === 0 ? undefined : { ticks: 2, yaw: 0.05, seed: 500 + k } });
    best = Math.max(best, r.landed.y);
    const onLine = line.some((bx) => r.landed.x >= bx.min.x - 0.1 && r.landed.x <= bx.max.x + 0.1 && r.landed.z >= bx.min.z - 0.1 && r.landed.z <= bx.max.z + 0.1 && r.landed.y >= bx.max.y - 0.2);
    const beyond = side(r.landed.x, r.landed.z) === -lowSide && Math.hypot(r.landed.x - sx, r.landed.z - sz) < 40 && r.landed.y > seal.min.y - 1;
    if (r.standing && (onLine || beyond)) bad++;
  }
  return { bad, best, noStart: false };
}

/** A3's nine wall-pair launch spots × running / standing × 30 jittered long jumps toward the seal. */
function wallPairRun(L: Level, lv: Level): { bad: number; best: number; top: number } {
  const A = arenasOf(L).find((a) => a.stop === 'A3')!;
  const f = L.forts.find((ff) => ff.id === A.fortId)!;
  const seal = f.seal![0];
  const line = lineSolids(L, seal);
  const w = L.solids.find((s) => s.tag === 'temple-wall' && 53.5 >= s.box.min.x - 0.01 && 53.5 <= s.box.max.x + 0.01 && 135.5 >= s.box.min.z - 0.01 && 135.5 <= s.box.max.z + 0.01)!;
  expect(w, 'the standing wall pair').toBeTruthy();
  const target = { x: (seal.min.x + seal.max.x) / 2, y: Math.max(...line.map((b) => b.max.y)), z: (seal.min.z + seal.max.z) / 2 };
  let bad = 0;
  let best = -Infinity;
  for (const x of [w.box.min.x + 0.4, (w.box.min.x + w.box.max.x) / 2, w.box.max.x - 0.4])
    for (const z of [w.box.min.z + 0.4, (w.box.min.z + w.box.max.z) / 2, w.box.max.z - 0.4])
      for (const standing of [false, true]) {
        const r = tries(lv, { x, y: w.box.max.y, z }, target, 'solid', line, seal, 30, standing);
        bad += r.bad;
        best = Math.max(best, r.best);
      }
  return { bad, best, top: target.y };
}

describe.skipIf(!env.MEASURE)('MEASURE=1: A3\'s 540 wall-pair long jumps on seeds 1, 2, 7, 42', () => {
  for (const seed of [1, 2, 7, 42])
    it(`seed ${seed}`, T, () => {
      const L = ascentOf(seed);
      const r = wallPairRun(L, closedLevel(L));
      console.log(`MEASURE hard line A3 (seed ${seed}): 540 long jumps, ${r.bad} on or past the line; best landing ${r.best.toFixed(2)} (gate top ${r.top.toFixed(2)})`);
      expect(r.bad).toBe(0);
    });
});

describe('the hard lines against the real motor (seed 1, longJump)', () => {
  const L = ascentOf(1);
  const lv = closedLevel(L);
  const table = ascentClosure(L).table;
  for (const A of arenasOf(L)) {
    const f = L.forts.find((ff) => ff.id === A.fortId);
    if (!f || A.roofed || !f.seal?.length) continue;
    const seal = f.seal[0];
    const row = table.find((r) => r.arena === A.stop);
    it(`${A.stop}: the closure's tightest air edge onto the far side and the tightest surface under the line's top — 30 tries each, none on or past the line`, T, () => {
      const line = lineSolids(L, seal);
      expect(row).toBeTruthy();
      const out: string[] = [];
      if (row!.slack) {
        const r = tries(lv, row!.slack.a, row!.slack.b, row!.slack.onto, line, seal);
        out.push(`far side ${row!.slack.from} → ${row!.slack.to}: ${r.noStart ? 'no start (the motor cannot stand there)' : `${r.bad}/30 on or past the line (best landing ${r.best.toFixed(2)})`}`);
        expect(r.bad).toBe(0);
      }
      if (row!.line) {
        const bx = row!.line.box;
        const t = { x: (bx.min.x + bx.max.x) / 2, y: bx.max.y, z: (bx.min.z + bx.max.z) / 2 };
        const r = tries(lv, row!.line.from, t, 'solid', line, seal);
        out.push(`line top ${row!.line.solid} (${row!.line.top.toFixed(2)}) from ${row!.line.surface}: ${r.noStart ? 'no start (the motor cannot stand there)' : `${r.bad}/30 on or past the line (best landing ${r.best.toFixed(2)})`}`);
        expect(r.bad).toBe(0);
      }
      console.log(`hard line ${A.stop}: ${out.join('; ')}`);
    });
  }

  it('A3: nine launch spots on the standing wall pair\'s top toward the seal (running and standing) — 30 tries each, none on or past the line', T, () => {
    const r = wallPairRun(L, lv);
    console.log(`hard line A3 (the wall pair → the gate): 540 long jumps, ${r.bad} on or past the line; best landing ${r.best.toFixed(2)} (gate top ${r.top.toFixed(2)})`);
    expect(r.bad).toBe(0);
  });
});

// THE RIMS BESIDE THE GATE POSTS (containment re-review, `a3rim`): from the cut floor in the inside corner of each post and
// the cut wall, standing long jumps and high jumps (12 jittered each) at the rim beside the post never end standing up
// there (≥ the leaves' foot + 5.5 m): the rim holds only while it is out of a body's reach (terrain is never grabbed).
describe('the rims beside the gate posts (seed 1, standing longJump / highJump)', () => {
  const L = ascentOf(1);
  const lv = closedLevel(L);
  const sealed = L.forts.filter((f) => f.seal?.length);
  const rimRuns = (name: string, launch: P3, targets: [number, number][], high: number) => {
    let stands = 0;
    let best = -Infinity;
    let tried = 0;
    for (const [tx, tz] of targets)
      for (let k = 0; k < 12; k++)
        for (const mode of ['long', 'high'] as const) {
          const sim = new Sim(lv);
          // set down on the ground at the launch and settled (the motor's own stand there)
          const gy = sim.physics.groundHeight(launch.x, launch.z, launch.y + 3).y;
          const p = createPlayer({ spawn: { x: launch.x, y: gy + 0.3, z: launch.z }, yaw: Math.atan2(tx - launch.x, tz - launch.z) });
          sim.add(p);
          for (let i = 0; i < 40; i++) sim.step(inp({}), 1 / 60);
          if (!p.motor.grounded) continue;
          tried++;
          const jit = { ticks: k ? 3 : 0, yaw: k ? 0.08 : 0, seed: k };
          if (mode === 'long') longJump(sim, p, { target: { x: tx, z: tz }, rise: 4, onto: 'solid', standing: true, jitter: jit });
          else highJump(sim, p, { toward: { x: tx, z: tz }, jitter: jit });
          for (let i = 0; i < 60 && !p.motor.grounded; i++) sim.step(inp({ down: ['forward'] }), 1 / 60);
          best = Math.max(best, p.pos.y);
          if (p.motor.grounded && p.pos.y >= high) stands++;
        }
    console.log(`rim ${name}: ${tried} of ${targets.length * 24} jumps launched, ${stands} standing ≥ ${high.toFixed(2)}; highest ${best.toFixed(2)}`);
    expect(tried, `rim ${name}: the launch is standable`).toBeGreaterThan(targets.length * 12);
    return stands;
  };
  it("A3: the review's launch (41.0, 46.40, 152.0) at the west post's inside corner, at its five targets", T, () => {
    const seal = sealed[2].seal![0];
    expect(rimRuns('A3 (the review)', { x: 41, y: 46.4, z: 152 }, [[37.25, 160.25], [43.25, 159.75], [38.5, 155], [37, 153.5], [36, 152]], seal.min.y + 5.5)).toBe(0);
  });
  for (let k = 0; k < sealed.length; k++)
    it(`gate ${k + 1}: both posts' inside corners at the rim beside them`, T, () => {
      const seal = sealed[k].seal![0];
      const wide = seal.max.x - seal.min.x >= seal.max.z - seal.min.z;
      const posts = L.solids.filter((s) => s.tag === 'seal-post' && Math.max(seal.min.x - s.box.max.x, 0, s.box.min.x - seal.max.x) <= 0.01 && Math.max(seal.min.z - s.box.max.z, 0, s.box.min.z - seal.max.z) <= 0.01);
      expect(posts.length).toBe(2);
      // the arena's side of the gate: toward the fort's courtyard
      const c = sealed[k].courtyard;
      const mid = wide ? (seal.min.z + seal.max.z) / 2 : (seal.min.x + seal.max.x) / 2;
      const side = Math.sign((wide ? (c.min.z + c.max.z) / 2 : (c.min.x + c.max.x) / 2) - mid) || -1;
      let stands = 0;
      for (const post of posts) {
        const pc = { x: (post.box.min.x + post.box.max.x) / 2, z: (post.box.min.z + post.box.max.z) / 2 };
        const half = wide ? (seal.max.z - seal.min.z) / 2 : (seal.max.x - seal.min.x) / 2;
        const out = Math.sign(wide ? pc.x - (seal.min.x + seal.max.x) / 2 : pc.z - (seal.min.z + seal.max.z) / 2);
        // the launch: 0.8 m in front of the gate on the arena side, just inside the post's inner face — or, where the
        // terrain coder carried the cut's rim up to the lintel beside the post (no inside corner left), the first
        // standable spot toward the door's middle
        const lsim = new Sim(lv);
        let launch: P3 | null = null;
        for (let k = 0; k <= 6 && !launch; k++) {
          const inset = 1.0 + k * 0.5;
          const q = wide ? { x: pc.x - out * inset, y: seal.min.y, z: mid + side * (half + 0.8) } : { x: mid + side * (half + 0.8), y: seal.min.y, z: pc.z - out * inset };
          const gy = lsim.physics.groundHeight(q.x, q.z, q.y + 3).y;
          if (Math.abs(gy - seal.min.y) < 0.6) launch = { x: q.x, y: gy, z: q.z };
        }
        if (!launch) {
          console.log(`rim gate ${k + 1} post (${pc.x.toFixed(1)}, ${pc.z.toFixed(1)}): no standable floor beside it (the rim stands at the lintel)`);
          continue;
        }
        const targets: [number, number][] = [1, 2.5].flatMap((d) => (wide ? [[pc.x + out * d, mid], [pc.x + out * d, mid - side * 1.5]] : [[mid, pc.z + out * d], [mid - side * 1.5, pc.z + out * d]]) as [number, number][]);
        stands += rimRuns(`gate ${k + 1} post (${pc.x.toFixed(1)}, ${pc.z.toFixed(1)})`, launch, targets, seal.min.y + 5.5);
      }
      expect(stands).toBe(0);
    });
});
