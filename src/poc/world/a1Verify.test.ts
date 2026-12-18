// OPT-IN (MEASURE=1): does the REAL motor follow the reach closure's A1 hard-line chain? Edge by edge from the chain's
// own nodes: 30 jittered attempts with every move (sprint, jump, double jump, dash, held jump), then a local random-
// parkour search (200 tries) where an edge fails. (Cut 1A-2b: on 19c5437 the old closure's chains failed at the river
// jump and at 5.5–6.9 m terrain rises — the closure was recalibrated; with it A1's chain no longer exists.)
import { it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { buildAscent } from '../../world/ascent/build';
import { reachClosure, type CNode } from '../../world/ascent/closure';
import { arenasOf as arenas } from '../../world/ascent/arenas';
import { stop } from '../../world/ascent/layout';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};

it.skipIf(!env.MEASURE)('A1 hard line: the closure chain vs the real motor (MEASURE=1)', { timeout: 3_600_000 }, () => {
  for (const seed of (env.SEEDS ?? '1,2').split(',').map(Number)) {
    const L: Level = buildAscent(seed);
    const A = arenas(L).find((a) => a.stop === 'A1')!;
    const f = L.forts.find((ff) => ff.id === A.fortId)!;
    const seal = f.seal![f.seal!.length - 1];
    const pad = stop('A1').pad!;
    const c = f.courtyard;
    const starts = [
      { x: (c.min.x + c.max.x) / 2 + 3, z: (c.min.z + c.max.z) / 2 + 3, y: A.floorY },
      { x: A.entry[0], z: A.entry[1], y: A.floorY },
    ];
    const dom = { x0: Math.min(pad.x0, seal.min.x) - 60, z0: Math.min(pad.z0, seal.min.z) - 40, x1: Math.max(pad.x1, seal.max.x) + 60, z1: Math.max(pad.z1, seal.max.z) + 60 };
    const closed = [...(f.gate ? [f.gate] : []), ...f.seal!];
    const cl = reachClosure(L, dom, starts, closed);
    // the way on: the stair top beyond the seal (the validator's probe region round (−38, −99))
    const hitIdx = cl.nodes.findIndex((n, i) => cl.reached[i] && Math.hypot(n.x + 38, n.z + 99) < 2.5 && n.y > 10.5);
    if (hitIdx < 0) {
      console.log(`A1V seed ${seed}: the closure (this domain) reaches nothing at the way on`);
      continue;
    }
    const chain: CNode[] = [];
    for (let k = hitIdx; k >= 0; k = cl.parent[k]) chain.unshift(cl.nodes[k]);
    console.log(`A1V seed ${seed}: chain of ${chain.length}: ${chain.map((n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})${n.solid ? ' ' + (n.solid.tag ?? 'solid') : ''}`).join(' → ')}`);
    // the level for the motor: no enemies, the closed gate and seal as solids
    const lv: Level = structuredClone(L);
    lv.spawns.enemies = [];
    lv.solids.push(...closed.map((box, i) => ({ id: 97000 + i, box, material: 'wood' as const, tag: 'seal' })));
    const rng = new Rng(seed * 991 + 7);
    const attempt = (a: CNode, b: CNode, wide: boolean): { ok: boolean; end: { x: number; y: number; z: number }; peak: number; grounded: boolean } => {
      const sim = new Sim(lv);
      const back = rng.range(0, wide ? 3 : 1.5);
      const yawT = Math.atan2(b.x - a.x, b.z - a.z);
      const yaw0 = yawT + rng.range(wide ? -1 : -0.3, wide ? 1 : 0.3);
      const px = a.x - Math.sin(yaw0) * back;
      const pz = a.z - Math.cos(yaw0) * back;
      const py = sim.physics.groundHeight(px, pz, a.y + 0.6).y;
      const p = createPlayer({ spawn: { x: px, y: py + 0.02, z: pz }, yaw: yaw0 });
      sim.add(p);
      const sprint = rng.next() < 0.75;
      const j0 = rng.int(0, 25);
      const dj = j0 + rng.int(6, 40);
      const dash = rng.next() < 0.6 ? j0 + rng.int(3, 50) : -1;
      const kick = rng.int(3, 30);
      const hold = rng.int(4, 22);
      let peak = -99;
      let yaw = yaw0;
      for (let i = 0; i < 260; i++) {
        // steer toward the target while airborne or after the first second (the closure assumes aimed moves)
        if (i > 10) yaw = Math.atan2(b.x - p.pos.x, b.z - p.pos.z);
        const pressed: Action[] = [];
        if (i === j0 || i === dj || i === dj + kick) pressed.push('jump');
        if (i === dash) pressed.push('dodge');
        const down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : []), ...pressed];
        if ((i >= j0 && i - j0 < hold) || (i >= dj && i - dj < hold)) down.push('jump');
        sim.step(inp({ down, pressed, yaw }), FIXED_DT);
        peak = Math.max(peak, p.pos.y);
        if (p.motor.grounded && Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < 1.3 && p.pos.y >= b.y - 0.4) return { ok: true, end: { ...p.pos }, peak, grounded: true };
      }
      return { ok: false, end: { ...p.pos }, peak, grounded: p.motor.grounded };
    };
    let firstFail = -1;
    const report: string[] = [];
    for (let k = 1; k < chain.length; k++) {
      const a = chain[k - 1];
      const b = chain[k];
      let ok = 0;
      let best = { d: Infinity, y: -99, txt: '' };
      for (let t = 0; t < 30; t++) {
        const r = attempt(a, b, false);
        if (r.ok) ok++;
        const d = Math.hypot(r.end.x - b.x, r.end.z - b.z);
        if (!r.ok && (r.peak > best.y || d < best.d)) best = { d: Math.min(d, best.d), y: Math.max(r.peak, best.y), txt: `end (${r.end.x.toFixed(1)}, ${r.end.y.toFixed(1)}, ${r.end.z.toFixed(1)}) grounded ${r.grounded}` };
      }
      let wide = 0;
      if (ok === 0) for (let t = 0; t < 200; t++) if (attempt(a, b, true).ok) wide++;
      const rise = b.y - a.y;
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      report.push(`  edge ${k}: (${a.x.toFixed(1)}, ${a.y.toFixed(1)}, ${a.z.toFixed(1)}) → (${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})${b.solid ? ' ' + (b.solid.tag ?? '') : ''} rise ${rise.toFixed(1)} m over ${dist.toFixed(1)} m: ${ok}/30${ok === 0 ? `, search ${wide}/200; best peak ${best.y.toFixed(1)}, ${best.txt}` : ''}`);
      if (ok === 0 && wide === 0 && firstFail < 0) firstFail = k;
    }
    console.log(`A1V seed ${seed}: ${firstFail < 0 ? 'EVERY EDGE DONE by the real motor — a real crossing' : `the real motor fails at edge ${firstFail}`}\n${report.join('\n')}`);
  }
});
