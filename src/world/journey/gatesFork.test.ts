import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { CLOSURE_OPTS, reachClosure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { farBankTrail } from './farBank';
import { GATES_FORK, GATES_FORK_ON } from './gatesFork';
import { GATE_TOPS_ON } from './gateTops';
import { WATCH_ON } from './watchTower';

type XZ = readonly [number, number];
/** the real player holds forward and sprint along `pts`, no enemies; why he did not arrive (null: he did) */
function sprint(L: Level, pts: readonly XZ[]): { t: number; failed: string | null } {
  const sim = new Sim(L);
  const [x, z] = pts[0];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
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
    inp.down.forward = inp.down.sprint = true;
    inp.held.sprint = n * FIXED_DT;
    sim.step(inp, FIXED_DT);
  }
  return { t: n * FIXED_DT, failed };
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
        const r = sprint(on, p);
        console.log(`FORK ${name}, ${dir}: ${long(p).toFixed(0)} m in ${r.t.toFixed(1)} s${r.failed ? ' FAILED ' + r.failed : ''}`);
        if (r.failed) failed.push(`${name}, ${dir}: ${r.failed}`);
      }
    expect(failed).toEqual([]);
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
