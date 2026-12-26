import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { gateBridge } from '../../render/world/forms';
import { CLOSURE_OPTS } from '../ascent/closure';
import { buildJourney, JOURNEY_PARTS } from '../ascent/journey';
import { reachFrom } from '../ascent/reachPins.testkit';
import { AUTUMN_PATCHES_ON } from './autumnPatches';
import { farBankTrail } from './farBank';
import { GATES_FORK, GATES_FORK_ON, journeyGatesFork } from './gatesFork';
import { GATE_TOPS_ON } from './gateTops';
import { LANTERN_BODIES_ON } from './lanternBodies';

type XZ = readonly [number, number];
/** the real player holds forward (and sprint, unless `gait` is 'run') along `pts`, no enemies, from `off` m beside the first point: why he
 *  did not arrive (null: he did), the longest he stood still (s), the hearts he lost, where his feet first met water (null: never) */
function follow(L: Level, pts: readonly XZ[], gait: 'run' | 'sprint' = 'sprint', off = 0): { t: number; failed: string | null; still: number; lost: number; wet: string | null } {
  const sim = new Sim(L);
  const [ex, ez] = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
  const [x, z] = [pts[0][0] + (ez / Math.hypot(ex, ez)) * off, pts[0][1] - (ex / Math.hypot(ex, ez)) * off];
  const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z).y, z }, yaw: Math.atan2(pts[1][0] - x, pts[1][1] - z), autoRespawn: false });
  sim.add(p);
  const hp = p.health.hp;
  let [halt, still] = [0, 0];
  let failed: string | null = null;
  let wet: string | null = null;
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
    // (2 cm: where the player's own rules begin to count him as in the water)
    const w = sim.physics.waterAt(p.pos.x, p.pos.z);
    if (w && p.pos.y <= w.surfaceY + 0.02) wet ??= at();
    still = Math.max(still, (halt = Math.hypot(p.vel.x, p.vel.z) < 0.2 ? halt + 1 : 0));
  }
  return { t: n * FIXED_DT, failed, still: still * FIXED_DT, lost: hp - p.health.hp, wet };
}
const long = (p: readonly XZ[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0);

describe('the fork in the thousand gates', () => {
  // (without the run on the gate tops and the two patches of wood, which are built after it: gateTops.test.ts, autumnPatches.test.ts)
  // (the lanterns' bodies come after everything and take their lanterns' numbers, which differ without the fork: held off on both sides)
  const build = (on: boolean, seed = 1) => { GATES_FORK_ON.on = on; LANTERN_BODIES_ON.on = false; GATE_TOPS_ON.on = AUTUMN_PATCHES_ON.on = false; try { return buildJourney(seed); } finally { LANTERN_BODIES_ON.on = true; GATES_FORK_ON.on = GATE_TOPS_ON.on = AUTUMN_PATCHES_ON.on = true; } };
  const [on, off] = [build(true), build(false)];
  const SEEDS = [1, 2, 3];
  /** each level is built once, when a row first asks for it: `forked` as `on`; `shipped` with every switch on */
  const once = (make: (seed: number) => Level) => { const made = new Map<number, Level>(); return (seed: number) => { const L = made.get(seed) ?? make(seed); made.set(seed, L); return L; }; };
  const forked = once((seed) => (seed === 1 ? on : build(true, seed)));
  const shipped = once((seed) => buildJourney(seed));
  /** compared by all but the id: what is built after our pieces (the palace, the pond's bridge) takes the next free numbers, so the same number may be
   *  another piece in the other level (leg3Parts.only.test.ts holds every id) */
  const plain = (q: { id: number }) => JSON.stringify({ ...q, id: 0 });
  const missing = <Q extends { id: number }>(a: readonly Q[], b: readonly Q[]) => { const there = new Set(b.map(plain)); return a.filter((q) => !there.has(plain(q))); };
  it('takes exactly three gates out of the tunnel, each with its two posts; what is built before it keeps its number', () => {
    const [solids, decor] = [missing(off.solids, on.solids), missing(off.decor, on.decor)];
    console.log('FORK gone: solids', JSON.stringify(solids.map((q) => q.tag).reduce((m, t) => ({ ...m, [t!]: (m[t!] ?? 0) + 1 }), {} as Record<string, number>)), 'decor', JSON.stringify(decor.map((q) => `${q.kind}/${q.tag}`).reduce((m, t) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {} as Record<string, number>)));
    expect(decor.filter((d) => d.kind === 'torii').length).toBe(3);
    expect(solids.filter((q) => q.tag === 'torii-post').length).toBe(6);
    expect(solids.filter((q) => q.tag !== 'torii-post' && q.tag !== 'trunk' && q.tag !== 'rock')).toEqual([]);
    for (const k of ['solids', 'decor', 'zones'] as const) {
      const was = new Map((off[k] as { id: number }[]).map((q) => [q.id, q]));
      const first = Math.min(...missing(on[k] as { id: number }[], off[k] as { id: number }[]).map((q) => q.id), Infinity);
      for (const q of on[k] as { id: number }[]) if (q.id < first && was.has(q.id)) expect(q).toEqual(was.get(q.id));
    }
    expect(on.spawns.enemies).toEqual(off.spawns.enemies);
  });
  it("the river's stones: each a plain hop from the last", () => {
    const s = missing(on.solids, off.solids).filter((q) => q.tag === 'stepping-stone' && Math.abs((q.box.min.z + q.box.max.z) / 2 - GATES_FORK.stones.z) < 1).map((q) => ({ x: (q.box.min.x + q.box.max.x) / 2, y: q.box.max.y })).sort((a, b) => a.x - b.x);
    console.log('FORK stones', JSON.stringify(s));
    expect(s.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < s.length; i++) expect(s[i].x - s[i - 1].x).toBeLessThanOrEqual(GATES_FORK.stones.every + 0.01);
  });

  const F = GATES_FORK;
  const trail = farBankTrail()[0];
  const near = ([x, z]: XZ) => trail.reduce((b, q, i) => (Math.hypot(q[0] - x, q[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), 0);
  // (the left path whole: in from the road, the far bank's own trail, the footbridge, up to where both paths meet)
  const whole: XZ[] = [...F.left.line.slice(0, -1), ...trail.slice(near([82, 286]), near([95, 419]) + 1).filter((_, i) => i % 3 === 0), [F.bridge.x1, F.bridge.z], ...F.top.line];
  const ways: [string, readonly XZ[]][] = [['the left path', whole], ['the link', F.link.line]];

  it.each(SEEDS)('both new ways run free: no slow ground within 0.5 m of the line (seed %i)', (seed) => {
    const on = forked(seed);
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
  it.each(SEEDS)('THE REAL PLAYER sprints each new way from end to end, there and back, never stuck, never put back (seed %i)', (seed) => {
    const on = forked(seed);
    const failed: string[] = [];
    for (const [name, pts] of ways)
      for (const [dir, p] of [['there', pts], ['back', [...pts].reverse()]] as const) {
        const r = follow(on, p);
        console.log(`FORK seed ${seed}, ${name}, ${dir}: ${long(p).toFixed(0)} m in ${r.t.toFixed(1)} s${r.failed ? ' FAILED ' + r.failed : ''}`);
        if (r.failed) failed.push(`${name}, ${dir}: ${r.failed}`);
      }
    expect(failed).toEqual([]);
  });

  describe('on the level as shipped, every switch on', () => {
    const pathOf = (L: Level, id: string): XZ[] => L.paths!.find((q) => q.id === id)!.points.map((q) => [q.x, q.z] as const);

    it("THE FOOTBRIDGE's RAILS ARE DRAWN: the stream bridge's drawing (`gateBridge`) leaves out no solid of the fork's", () => {
      const L = shipped(1);
      const drawn = new Set(gateBridge(L)!.solids);
      const leftOut = new Set(L.solids.filter((q) => !drawn.has(q)).map((q) => q.tag));
      expect(leftOut.has('bridge-rail'), 'the stream bridge has its own rails').toBe(true);
      const built = journeyGatesFork(JOURNEY_PARTS.get(L)!.ctx).solids;
      expect(built.length).toBeGreaterThan(0);
      expect(built.filter((q) => leftOut.has(q.tag)).map((q) => q.tag)).toEqual([]);
      const B = GATES_FORK.bridge;
      const rails = [...drawn].filter((q) => q.tag === 'fork-rail');
      expect(rails.map((q) => Math.sign((q.box.min.z + q.box.max.z) / 2 - B.z)).sort()).toEqual([-1, 1]);
      for (const q of rails) expect([q.leg, q.slideTop ?? false, q.climbable ?? true, q.box.min.x > B.x0, q.box.max.x < B.x1]).toEqual([3, false, true, true, true]);
    });

    it.each(SEEDS)('THE WAYS ARE FREE: nothing within 1.1 m of their middle lines but what he walks on; the real player runs and sprints the link into the tunnel and back (seed %i)', (seed) => {
      const L = shipped(seed);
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
      const link = pathOf(L, 'gates-fork-link');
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
      console.log(`FORK LINK seed ${seed}, nearest: ${least.join('; ')}; ${runs.join(', ')}`);
      expect([link[0], link.at(-1)]).toEqual([[90, 343.5], [44.3, 360.55]]);
      expect([...new Set(near)].slice(0, 12)).toEqual([]);
      expect(bad).toEqual([]);
    });

    it.each(SEEDS)("THE LINK's CROSSING: stones from bank to bank; the real player runs and sprints over them without a jump, never in the water (seed %i)", (seed) => {
      const L = shipped(seed);
      const ph = new PhysicsWorld(L);
      const K = GATES_FORK.linkStones;
      const link = pathOf(L, 'gates-fork-link');
      // the line every 5 cm, and which of its points lie over water
      const fine: XZ[] = link.slice(1).flatMap((q, i) => Array.from({ length: 20 }, (_, k) => [link[i][0] + ((q[0] - link[i][0]) * k) / 20, link[i][1] + ((q[1] - link[i][1]) * k) / 20] as const));
      const over = fine.map(([x, z]) => !!ph.waterAt(x, z));
      expect(over.includes(true), 'the link crosses the river').toBe(true);

      const news = new Set(journeyGatesFork(JOURNEY_PARTS.get(L)!.ctx).solids.filter((q) => q.key?.startsWith('link-stone-')).map((q) => `${q.box.min.x},${q.box.min.z}`));
      const stones = L.solids.filter((q) => q.tag === 'stepping-stone').map((q) => {
        const [x, z] = [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2];
        const far = fine.map((p) => Math.hypot(p[0] - x, p[1] - z));
        const off = Math.min(...far);
        return { q, x, z, r: (q.box.max.x - q.box.min.x) / 2, top: q.box.max.y, off, s: far.indexOf(off), fresh: news.has(`${q.box.min.x},${q.box.min.z}`) };
      }).filter((c) => c.off < 3).sort((a, b) => a.s - b.s);
      const row = stones.filter((c) => c.off <= K.side + 0.01);
      const fresh = stones.filter((c) => c.fresh);
      const apart = row.slice(1).map((c, i) => Math.hypot(c.x - row[i].x, c.z - row[i].z));
      console.log(`FORK LINK STONES seed ${seed}: ${fresh.length} new, ${stones.length - fresh.length} old; ${row.map((c) => `${c.fresh ? 'new' : 'old'} (${c.x.toFixed(2)}, ${c.top.toFixed(2)}, ${c.z.toFixed(2)})`).join(' ')}; apart ${apart.map((d) => d.toFixed(2)).join(' ')}`);
      expect(fresh.length).toBe(news.size);
      expect(fresh.length).toBeGreaterThan(0);

      const wrong: string[] = [];
      const say = (c: { x: number; z: number }) => `(${c.x.toFixed(2)}, ${c.z.toFixed(2)})`;
      // every point over water: on a stone, or at most 0.5 m from one's edge
      fine.forEach(([x, z], i) => {
        const d = Math.min(...stones.map((c) => Math.hypot(c.x - x, c.z - z) - c.r));
        if (over[i] && d > 0.5) wrong.push(`(${x.toFixed(2)}, ${z.toFixed(2)}): ${d.toFixed(2)} m from the nearest stone`);
      });
      // from one to the next (2 mm: boxes are rounded to 1 mm)
      apart.forEach((d, i) => {
        if (d > 1.6 + 0.002) wrong.push(`${say(row[i])} to ${say(row[i + 1])}: ${d.toFixed(2)} m`);
        const step = Math.abs(row[i + 1].top - row[i].top);
        if (step > 0.35) wrong.push(`${say(row[i])} to ${say(row[i + 1])}: a step of ${step.toFixed(2)} m`);
      });
      // each new one: its measure, its height over the water, clear of every other
      for (const c of fresh) {
        expect([c.q.leg, c.q.material, c.q.shape]).toEqual([3, 'rock', 'cylinder']);
        expect(c.r).toBeCloseTo(0.6, 2);
        const ys = [[0, 0], [c.r, 0], [-c.r, 0], [0, c.r], [0, -c.r]].flatMap(([dx, dz]) => { const w = ph.waterAt(c.x + dx, c.z + dz); return w ? [w.surfaceY] : []; });
        if (ys.length && Math.abs(c.top - Math.max(...ys) - 0.25) > 0.03) wrong.push(`${say(c)}: its top ${(c.top - Math.max(...ys)).toFixed(2)} m over the water`);
        for (const o of stones) {
          if (o === c) continue;
          const gap = Math.hypot(o.x - c.x, o.z - c.z) - o.r - c.r;
          if (gap < (o.fresh ? 0 : 0.1 - 0.002)) wrong.push(`${say(c)}: ${gap.toFixed(2)} m from ${say(o)}`);
        }
      }
      // both ends: dry ground within 0.5 m of the last stone's edge, no more than a step under its top (an old one may stand half a metre over the bank, as
      // the terrain laid it: he takes that in stride, and the runs below go over it)
      for (const [c, dir] of [[row[0], -1], [row[row.length - 1], 1]] as const) {
        let i = c.s;
        while (i > 0 && i < fine.length - 1 && (over[i] || Math.hypot(fine[i][0] - c.x, fine[i][1] - c.z) < c.r + 0.02)) i += dir;
        const past = Math.hypot(fine[i][0] - c.x, fine[i][1] - c.z) - c.r;
        const step = c.top - ph.terrainHeight(fine[i][0], fine[i][1]);
        if (past > 0.5) wrong.push(`the end stone ${say(c)}: ${past.toFixed(2)} m from dry ground`);
        if (step > (c.fresh ? 0.35 : 0.5)) wrong.push(`the end stone ${say(c)}: ${step.toFixed(2)} m over the bank`);
      }
      expect(wrong).toEqual([]);

      // 6 m of run-up on each bank (the path's points are 1 m apart)
      const wetAt = link.map(([x, z]) => !!ph.waterAt(x, z));
      const across = link.slice(Math.max(0, wetAt.indexOf(true) - 6), wetAt.lastIndexOf(true) + 7);
      const rng = new Rng(23);
      const bad: string[] = [];
      for (const gait of ['run', 'sprint'] as const)
        for (const [dir, p] of [['in', across], ['back', [...across].reverse()]] as const)
          for (let k = 0; k < 10; k++) {
            const off = rng.range(-0.4, 0.4);
            const r = follow(L, p, gait, off);
            if (r.failed || r.wet || r.still > 0.5 || r.lost !== 0) bad.push(`${gait} ${dir} from ${off.toFixed(2)} m off: ${r.failed ?? 'arrived'}, in the water ${r.wet ?? 'never'}, still ${r.still.toFixed(2)} s, lost ${r.lost}`);
          }
      expect(bad).toEqual([]);
    });
  });

  it('the reach round fort 2 (the reach model, Phase off): what is new lies where a gate or a tree went, none of it inside her fort', () => {
    const f = on.forts.find((q) => q.id === 2)!;
    const dom = { x0: f.bounds.min.x - 60, z0: f.bounds.min.z - 60, x1: f.bounds.max.x + 60, z1: f.bounds.max.z + 60 };
    const cells = (L: Level) => {
      // (from outside only: never from her exit behind the seal, and red if it begins nowhere — reachPins.testkit.ts, `reachFrom`)
      const cl = reachFrom(L, dom, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
      // (a place by where it is and what it is on, by the KIND of that piece: without the fork the pieces built after it have other numbers, and the summer village's back wall,
      //  the same on both, came out as 54 new places)
      return new Set(cl.nodes.filter((_, i) => cl.reached[i]).map((n) => `${Math.floor(n.x)},${Math.floor(n.z)},${n.y.toFixed(2)},${n.solid?.tag ?? 'ground'}`));
    };
    const was = { ...CLOSURE_OPTS };
    CLOSURE_OPTS.phase = 'never';
    try {
      const [a, b] = [cells(off), cells(on)];
      const spots = [...missing(off.solids, on.solids), ...missing(on.solids, off.solids)].map((q) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2]);
      const news = (now: Set<string>) => [...now].filter((k) => !a.has(k)).map((k) => k.split(',')).map(([x, z, y, on]): [number, number, number, string] => [Number(x), Number(z), Number(y), on]);
      const away = (of: [number, number, number, string][]) => of.filter(([x, z]) => !spots.some(([p, q]) => Math.hypot(x + 0.5 - p, z + 0.5 - q) < 2.6));
      const fresh = news(b), stray = away(fresh);
      console.log(`FORK reach round fort 2: ${a.size} → ${b.size}; new ${fresh.length}: ${fresh.slice(0, 12).map((q) => q.join('/')).join('  ')}; away from any change ${stray.length}`);
      expect(stray).toEqual([]);
      expect(fresh.filter(([x, z]) => x > f.bounds.min.x && x < f.bounds.max.x && z > f.bounds.min.z && z < f.bounds.max.z)).toEqual([]);
      // the control: one block more on the road past the village, far from the fork: its top is a new place, and the row must say so
      const block: Solid = { id: 990_001, box: box3(-28, 20, 180, -26, new PhysicsWorld(on).groundHeight(-27, 181).y + 2, 182), material: 'stone', tag: 'control-block' };
      const told = away(news(cells({ ...on, solids: [...on.solids, block] })));
      console.log(`FORK reach, the control: ${told.length} new places away from any change, on ${[...new Set(told.map((q) => q[3]))].join(', ')}`);
      expect(told.some(([x, z, , kind]) => kind === 'control-block' && x >= -29 && x <= -26 && z >= 179 && z <= 182), 'a place that is really new is told').toBe(true);
    } finally {
      Object.assign(CLOSURE_OPTS, was);
    }
  });
}, 300_000);
