// THE HARD LINE AGAINST THE REAL MOTOR (always on, cut 1A-2b). The reach closure says nothing past each arena's seal is
// reached; these runs keep the closure honest where it matters most — the real Player, jittered, with every move
// (sprint, jump, double jump, held jump, dash), steering at the target:
//  1. A1, seed 1: the two edges the real motor failed on when the old closure's chain was driven edge by edge (relief
//     19c5437): the river jump north of the camp and the 5.5 m terrain rise beside the gate stairs. If the ground at
//     either start moves (a relief change), the test FAILS asking for the chain to be re-derived (MEASURE=1 a1Verify).
//  2. Every arena, seed 1: from the closure's reached node nearest to the way on (seals closed) onto the way on.
// A motor change that opens any of them is caught here.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';
import { arenasOf } from '../../world/ascent/arenas';
import { beyondSeal, reachClosure } from '../../world/ascent/closure';
import { stop } from '../../world/ascent/layout';
import { ascentOf } from '../../world/ascent/memo';

type P3 = { x: number; y: number; z: number };

/** The level the motor runs on: no enemies, the closed gates and seals as solids. */
function closedLevel(L: Level): Level {
  const lv: Level = structuredClone(L);
  lv.spawns.enemies = [];
  const boxes = lv.forts.flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
  lv.solids.push(...boxes.map((box, i) => ({ id: 97000 + i, box, material: 'wood' as const, tag: 'seal' })));
  return lv;
}

/** n jittered real-motor attempts from a → b; the count that ends standing within 1.3 m of b at its height or above. */
function attempts(lv: Level, a: P3, b: P3, n: number, seed: number): { ok: number; peak: number } {
  const rng = new Rng(seed);
  let ok = 0;
  let peak = -99;
  for (let t = 0; t < n; t++) {
    const sim = new Sim(lv);
    const yawT = Math.atan2(b.x - a.x, b.z - a.z);
    const yaw0 = yawT + rng.range(-0.3, 0.3);
    const back = rng.range(0, 1.5);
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
    for (let i = 0; i < 260; i++) {
      const yaw = i > 10 ? Math.atan2(b.x - p.pos.x, b.z - p.pos.z) : yaw0;
      const pressed: Action[] = [];
      if (i === j0 || i === dj || i === dj + kick) pressed.push('jump');
      if (i === dash) pressed.push('dodge');
      const down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : []), ...pressed];
      if ((i >= j0 && i - j0 < hold) || (i >= dj && i - dj < hold)) down.push('jump');
      sim.step(inp({ down, pressed, yaw }), FIXED_DT);
      peak = Math.max(peak, p.pos.y);
      if (p.motor.grounded && Math.hypot(p.pos.x - b.x, p.pos.z - b.z) < 1.3 && p.pos.y >= b.y - 0.4) {
        ok++;
        break;
      }
    }
  }
  return { ok, peak };
}

const T = { timeout: 600_000 };

describe('the hard line against the real motor (seed 1)', () => {
  const L = ascentOf(1);
  const lv = closedLevel(L);

  // (the old closure's A1 chain, relief 19c5437: the edges the real motor could not do, 0 / 30 and 0 / 200)
  const A1_EDGES: { name: string; a: P3; b: P3 }[] = [
    { name: 'the river jump north of the camp (14.6 m, + 0.8 m)', a: { x: -7.7, y: 7.7, z: -64.5 }, b: { x: -11.7, y: 8.5, z: -78.5 } },
    { name: 'the 5.5 m terrain rise beside the gate stairs', a: { x: -35.7, y: 10.4, z: -105.5 }, b: { x: -22.7, y: 15.9, z: -100.5 } },
  ];
  for (const e of A1_EDGES)
    it(`A1: ${e.name} stays impossible (30 jittered attempts)`, T, () => {
      const sim = new Sim(lv);
      const g = sim.physics.groundHeight(e.a.x, e.a.z, e.a.y + 0.6).y;
      expect(Math.abs(g - e.a.y), `the start's ground moved (${g.toFixed(2)} vs ${e.a.y}): re-derive the chain (MEASURE=1 a1Verify)`).toBeLessThan(0.8);
      const r = attempts(lv, e.a, e.b, 30, 4101);
      console.log(`hard line A1 — ${e.name}: ${r.ok}/30 (peak ${r.peak.toFixed(1)})`);
      expect(r.ok).toBe(0);
    });

  for (const A of arenasOf(L)) {
    const f = L.forts.find((ff) => ff.id === A.fortId);
    if (!f || A.roofed || !f.seal?.length) continue;
    it(`${A.stop}: from the closure's nearest reached node, the way on past the seal stays out of reach (30 attempts)`, T, () => {
      const seal = f.seal![f.seal!.length - 1];
      const pad = stop(A.stop).pad!;
      const probes = beyondSeal(seal);
      const xs = [pad.x0, pad.x1, seal.min.x, seal.max.x, ...probes.map((p) => p.x)];
      const zs = [pad.z0, pad.z1, seal.min.z, seal.max.z, ...probes.map((p) => p.z)];
      const dom = { x0: Math.min(...xs) - 22, z0: Math.min(...zs) - 22, x1: Math.max(...xs) + 22, z1: Math.max(...zs) + 22 };
      const c = f.courtyard;
      const cl = reachClosure(L, dom, [
        { x: (c.min.x + c.max.x) / 2 + 3, z: (c.min.z + c.max.z) / 2 + 3, y: A.floorY },
        { x: A.entry[0], z: A.entry[1], y: A.floorY },
      ], [...(f.gate ? [f.gate] : []), ...f.seal!]);
      // the nearest reached node to any way-on probe (by distance and height still to climb)
      let best: { a: P3; b: P3; cost: number } | null = null;
      for (const n of cl.reachedIn(dom))
        for (const p of probes) {
          const cost = Math.hypot(n.x - p.x, n.z - p.z) + 3 * Math.max(0, p.y - n.y);
          if (!best || cost < best.cost) best = { a: { x: n.x, y: n.y, z: n.z }, b: p, cost };
        }
      expect(best).not.toBeNull();
      const r = attempts(lv, best!.a, best!.b, 30, 4200 + A.fortId);
      console.log(`hard line ${A.stop}: from (${best!.a.x.toFixed(1)}, ${best!.a.y.toFixed(1)}, ${best!.a.z.toFixed(1)}) to the way on (${best!.b.x.toFixed(1)}, ${best!.b.y.toFixed(1)}, ${best!.b.z.toFixed(1)}): ${r.ok}/30 (peak ${r.peak.toFixed(1)})`);
      expect(r.ok).toBe(0);
    });
  }
});
