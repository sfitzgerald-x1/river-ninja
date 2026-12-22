import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { gateBridge } from '../../render/world/forms';
import { CLOSURE_OPTS, reachClosure } from '../ascent/closure';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { GATES_FORK, GATES_FORK_ON, journeyGatesFork } from './gatesFork';
import { GATE_TOPS_ON } from './gateTops';
import { WATCH_ON } from './watchTower';

type XZ = readonly [number, number];
/** the real player holds forward (and sprint, unless `gait` is 'run') along `pts`, no enemies, from `off` m beside the first point: why he
 *  did not arrive (null: he did), the longest he stood still (s), the hearts he lost */
function follow(L: Level, pts: readonly XZ[], gait: 'run' | 'sprint' = 'sprint', off = 0): { t: number; failed: string | null; still: number; lost: number } {
  const sim = new Sim(L);
  const [ex, ez] = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
  const [x, z] = [pts[0][0] + (ez / Math.hypot(ex, ez)) * off, pts[0][1] - (ex / Math.hypot(ex, ez)) * off];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
  const hp = p.health.hp;
  let [halt, still] = [0, 0];
  let failed: string | null = null;
  let i = 1;
  let leg = 0;
  let n = 0;
  const at = () => `at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}), before point ${i} of ${pts.length - 1}`;
  sim.events.on('playerDied', () => { failed ??= `died ${at()}`; });
  sim.events.on('playerReturned', (e) => { failed ??= `put back (${e.reason}) ${at()}`; });
  for (; i < pts.length && !failed; n++) {
    const [dx, dz] = [pts[i][0] - p.pos.x, pts[i][1] - p.pos.z];
    if (Math.hypot(dx, dz) < 1.6) { i++; leg = 0; continue; }
    if (++leg > 60 * 8) { failed = `stuck 8 s ${at()}`; break; }
    const inp = emptyInput();
    inp.cameraYaw = Math.atan2(dx, dz);
    inp.move = { x: 0, y: 1 };
    inp.down.forward = true;
    if (gait === 'sprint') {
      inp.down.sprint = true;
      inp.held.sprint = n * FIXED_DT;
    }
    sim.step(inp, FIXED_DT);
    still = Math.max(still, (halt = Math.hypot(p.vel.x, p.vel.z) < 0.2 ? halt + 1 : 0));
  }
  return { t: n * FIXED_DT, failed, still: still * FIXED_DT, lost: hp - p.health.hp };
}
const long = (p: readonly XZ[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

describe('the fork in the thousand gates', () => {
  // (without the run on the gate tops, which is built after it: gateTops.test.ts; and without the Watch, which moves the left path's
  // crossing and the start of the far bank's trail: watchTower.test.ts runs that line)
  const build = (on: boolean) => { GATES_FORK_ON.on = on; GATE_TOPS_ON.on = WATCH_ON.on = false; try { return buildJourney(1); } finally { GATES_FORK_ON.on = GATE_TOPS_ON.on = WATCH_ON.on = true; } };
  const [on, off] = [build(true), build(false)];
  const missing = <Q extends { id: number }>(a: readonly Q[], b: readonly Q[]) => { const ids = new Set(b.map((q) => q.id)); return a.filter((q) => !ids.has(q.id)); };
  it('takes exactly three gates out of the tunnel, each with its two posts; whatever else stays is as it was, ids included', () => {
    const [solids, decor] = [missing(off.solids, on.solids), missing(off.decor, on.decor)];
    console.log('FORK gone: solids', JSON.stringify(solids.map((q) => q.tag).reduce((m, t) => ({ ...m, [t!]: (m[t!] ?? 0) + 1 }), {} as Record<string, number>)), 'decor', JSON.stringify(decor.map((q) => `${q.kind}/${q.tag}`).reduce((m, t) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {} as Record<string, number>)));
    expect(decor.filter((d) => d.kind === 'torii').length).toBe(3);
    expect(solids.filter((q) => q.tag === 'torii-post').length).toBe(6);
    expect(solids.filter((q) => q.tag !== 'torii-post' && q.tag !== 'trunk')).toEqual([]);
    for (const k of ['solids', 'decor', 'zones'] as const) {
      const was = new Map((off[k] as { id: number }[]).map((q) => [q.id, q]));
      for (const q of on[k] as { id: number }[]) if (was.has(q.id)) expect(q).toEqual(was.get(q.id));
    }
    expect(on.spawns.enemies).toEqual(off.spawns.enemies);
  });
  it("the river's stones: each a plain hop from the last", () => {
    const s = missing(on.solids, off.solids).filter((q) => q.tag === 'stepping-stone').map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, y: q.box.max.y })).sort((a, b) => a.x - b.x);
    console.log('FORK stones', JSON.stringify(s));
    expect(s.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < s.length; i++) expect(s[i].x - s[i - 1].x).toBeLessThanOrEqual(GATES_FORK.stones.every + 0.01);
  });

  const F = GATES_FORK;
  WATCH_ON.on = false;
  const trail = farBankTrail()[0];
  WATCH_ON.on = true;
  const near = ([x, z]: XZ) => trail.reduce((b, q, i) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), 0);
  // (the left path whole: in from the road, the far bank's own trail, the footbridge, up to where both paths meet)
  const whole: XZ[] = [...F.left.line.slice(0, -1), ...trail.slice(near([82, 286]), near([95, 419]) + 1).filter((_, i) => i % 3 === 0), [F.bridge.x1, F.bridge.z], ...F.top.line];
  const ways: [string, readonly XZ[]][] = [['the left path', whole], ['the link', F.link.line]];

  it('both new ways run free: no slow ground within 0.5 m of the line', () => {
    const slow: string[] = [];
    for (const [name, pts] of ways)
      for (let i = 1; i < pts.length; i++)
        for (let t = 0; t <= 1; t += 0.1) {
          const [x, z] = [0, 1].map((k) => pts[i - 1][k] + (pts[i][k] - pts[i - 1][k]) * t);
          for (const q of on.zones) if (q.dense && x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5) slow.push(`${name} (${x.toFixed(1)}, ${z.toFixed(1)}): zone ${q.id}`);
        }
    expect(slow.slice(0, 12)).toEqual([]);
  });

  // (keys held, no jump: also over the stones and the footbridge)
  it('THE REAL PLAYER sprints each new way from end to end, there and back, never stuck, never put back', () => {
    const failed: string[] = [];
    for (const [name, pts] of ways)
      for (const [dir, p] of [['there', pts], ['back', [...pts].reverse()]] as const) {
        const r = follow(on, p);
        console.log(`FORK ${name}, ${dir}: ${long(p).toFixed(0)} m in ${r.t.toFixed(1)} s${r.failed ? ' FAILED ' + r.failed : ''}`);
        if (r.failed) failed.push(`${name}, ${dir}: ${r.failed}`);
      }
    expect(failed).toEqual([]);
  });

  describe('on the level as shipped, every switch on', () => {
    const L = buildJourney(1);
    const pathOf = (id: string): XZ[] => L.paths!.find((q) => q.id === id)!.points.map((q) => [q.x, q.z] as const);

    it("THE FOOTBRIDGE's RAILS ARE DRAWN: the stream bridge's drawing (`gateBridge`) leaves out no solid of the fork's", () => {
      const drawn = new Set(gateBridge(L)!.solids);
      const leftOut = new Set(L.solids.filter((q) => !drawn.has(q)).map((q) => q.tag));
      expect(leftOut.has('bridge-rail'), 'the stream bridge has its own rails').toBe(true);
      const built = journeyGatesFork(JOURNEY_PARTS.get(L)!.ctx).solids;
      expect(built.length).toBeGreaterThan(0);
      expect(built.filter((q) => leftOut.has(q.tag)).map((q) => q.tag)).toEqual([]);
      const B = GATES_FORK.bridge;
      const rails = [...drawn].filter((q) => q.tag === 'fork-rail');
      expect(rails.map((q) => Math.sign((q.box.min.z + q.box.max.z) / 2 - B.z)).sort()).toEqual([-1, 1]);
      for (const q of rails) expect([q.leg, q.slideTop, q.climbable, q.box.min.x > B.x0, q.box.max.x < B.x1]).toEqual([3, true, false, true, true]);
    });

    it('THE WAYS ARE FREE: nothing within 1.1 m of their middle lines but what he walks on; the real player runs and sprints the link into the tunnel and back', () => {
      const ph = new PhysicsWorld(L);
      const WALKED = new Set(['stepping-stone', 'bridge']);
      const near: string[] = [];
      const least: string[] = [];
      for (const id of ['gates-fork-link', 'gates-fork-left', 'fork-footbridge', 'gates-fork-paving']) {
        const pts = L.paths!.find((q) => q.id === id)!.points;
        const [xs, zs] = [pts.map((q) => q.x), pts.map((q) => q.z)];
        const round = L.solids.filter((q) => !WALKED.has(q.tag ?? '') && q.box.max.x > Math.min(...xs) - 4 && q.box.min.x < Math.max(...xs) + 4 && q.box.max.z > Math.min(...zs) - 4 && q.box.min.z < Math.max(...zs) + 4);
        // (the stone lanterns have no solid of their own: 0.74 m across as drawn)
        const lamps = L.decor.filter((d) => d.kind === 'stoneLantern');
        let best = { d: Infinity, at: '' };
        const see = (d: number, what: string, x: number, z: number) => {
          const at = `${what}, ${d.toFixed(2)} m from (${x.toFixed(1)}, ${z.toFixed(1)})`;
          if (d < best.d) best = { d, at };
          if (d < 1.1) near.push(`${id}: ${at}`);
        };
        for (let i = 1; i < pts.length; i++) {
          const [a, b] = [pts[i - 1], pts[i]];
          const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
          for (let k = 0; k <= n; k++) {
            const [x, y, z] = [a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n, a.z + ((b.z - a.z) * k) / n];
            const floor = Math.max(y, ph.terrainHeight(x, z));
            for (const q of round) {
              // (not what lies lower than the way, nor the gates' beams 5 m over his head)
              if (q.box.max.y < floor || q.box.min.y > floor + 2.5) continue;
              const c = q.box;
              const d = q.shape === 'cylinder'
                ? Math.hypot(x - (c.min.x + c.max.x) / 2, z - (c.min.z + c.max.z) / 2) - Math.min(c.max.x - c.min.x, c.max.z - c.min.z) / 2
                : Math.hypot(Math.max(c.min.x - x, 0, x - c.max.x), Math.max(c.min.z - z, 0, z - c.max.z));
              see(d, `${q.tag ?? q.material} #${q.id}`, x, z);
            }
            if (id === 'gates-fork-link') for (const d of lamps) see(Math.hypot(x - d.pos.x, z - d.pos.z) - 0.37, 'a stone lantern', x, z);
          }
        }
        least.push(`${id} ${best.at}`);
      }
      const rng = new Rng(11);
      const link = pathOf('gates-fork-link');
      const bad: string[] = [];
      const runs: string[] = [];
      for (const gait of ['run', 'sprint'] as const)
        for (const [dir, p] of [['in', link], ['back', [...link].reverse()]] as const) {
          let [ok, still, slowest] = [0, 0, 0];
          for (let k = 0; k < 10; k++) {
            const off = rng.range(-0.8, 0.8);
            const r = follow(L, p, gait, off);
            still = Math.max(still, r.still);
            slowest = Math.max(slowest, r.t);
            if (!r.failed && r.still <= 0.5 && r.lost === 0) ok++;
            else bad.push(`${gait} ${dir} from ${off.toFixed(2)} m off: ${r.failed ?? 'arrived'}, still ${r.still.toFixed(2)} s, lost ${r.lost}`);
          }
          runs.push(`${gait} ${dir} ${ok} of 10 (${slowest.toFixed(1)} s at most, still ${still.toFixed(2)} s)`);
        }
      console.log(`FORK LINK nearest: ${least.join('; ')}; ${runs.join(', ')}`);
      expect([link[0], link.at(-1)]).toEqual([[90, 343.5], [44.3, 360.55]]);
      expect([...new Set(near)].slice(0, 12)).toEqual([]);
      expect(bad).toEqual([]);
    });
  });

  it('the reach round fort 2 (the reach model, Phase off): what is new lies where a gate or a tree went, none of it inside her fort', () => {
    const f = on.forts.find((q) => q.id === 2)!;
    const dom = { x0: f.bounds.min.x - 60, z0: f.bounds.min.z - 60, x1: f.bounds.max.x + 60, z1: f.bounds.max.z + 60 };
    const cells = (L: Level) => {
      const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ x: p.x, y: p.y, z: p.z }));
      const cl = reachClosure(L, dom, starts, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
      return new Set(cl.nodes.filter((_, i) => cl.reached[i]).map((n) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(2)},${n.solid?.id ?? -1}`));
    };
    const was = { ...CLOSURE_OPTS };
    CLOSURE_OPTS.phase = 'never';
    try {
      const [a, b] = [cells(off), cells(on)];
      const spots = [...missing(off.solids, on.solids), ...missing(on.solids, off.solids)].map((q) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2]);
      const fresh = [...b].filter((k) => !a.has(k)).map((k) => k.split(',').map(Number));
      const stray = fresh.filter(([x, z]) => !spots.some(([p, q]) => Math.hypot(x + 0.5 - p, z + 0.5 - q) < 2.6));
      console.log(`FORK reach round fort 2: ${a.size} → ${b.size}; new ${fresh.length}: ${fresh.slice(0, 12).map((q) => q.join('/')).join('  ')}; away from any change ${stray.length}`);
      expect(stray).toEqual([]);
      expect(fresh.filter(([x, z]) => x > f.bounds.min.x && x < f.bounds.max.x && z > f.bounds.min.z && z < f.bounds.max.z)).toEqual([]);
    } finally {
      Object.assign(CLOSURE_OPTS, was);
    }
  });
}, 300_000);
