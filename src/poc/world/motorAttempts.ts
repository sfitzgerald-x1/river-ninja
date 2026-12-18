// Real-motor attempt helpers for the hard-line tests (cut 1A-2b): jittered runs of the real Player from a stood surface
// toward a target, with every move (sprint, jump, double jump, held jump, dash) and steering at the target.
import { FIXED_DT, type Action, type Level } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp } from '../../mechanics/player/testkit';

export type P3 = { x: number; y: number; z: number };

/** The level the motor runs on: no enemies, every fort's gate and seals closed (as solids). */
export function closedLevel(L: Level): Level {
  const lv: Level = structuredClone(L);
  lv.spawns.enemies = [];
  const boxes = lv.forts.flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
  lv.solids.push(...boxes.map((box, i) => ({ id: 97000 + i, box, material: 'wood' as const, tag: 'seal' })));
  return lv;
}

/**
 * A start standing on the stood surface at `a` (its height ± `dy` m), `back` m behind it along `yaw`, with the body free
 * of every solid (never spawned into one — depenetration would lift it onto the solid's top): the nearest such spot within
 * `reach` m on a 0.1 m grid, or null.
 */
export function placeStart(sim: Sim, a: P3, yaw: number, back: number, reach = 0.6, dy = 0.3): P3 | null {
  const cx = a.x - Math.sin(yaw) * back;
  const cz = a.z - Math.cos(yaw) * back;
  let best: P3 | null = null;
  let bestD = Infinity;
  const n = Math.ceil(reach / 0.1);
  for (let i = -n; i <= n; i++)
    for (let j = -n; j <= n; j++) {
      const x = cx + i * 0.1;
      const z = cz + j * 0.1;
      const d = Math.hypot(x - cx, z - cz);
      if (d > reach || d >= bestD) continue;
      const y = sim.physics.groundHeight(x, z, a.y + dy + 0.3).y;
      if (Math.abs(y - a.y) > dy) continue;
      if (!sim.physics.isFree(box3(x - 0.37, y + 0.04, z - 0.37, x + 0.37, y + 1.72, z + 0.37))) continue;
      best = { x, y, z };
      bestD = d;
    }
  return best;
}

/** n jittered attempts a → b: how many end standing within 1.3 m of b at its height or above; starts that cannot be
 *  placed are counted separately (noStart). */
export function attempts(lv: Level, a: P3, b: P3, n: number, seed: number): { ok: number; noStart: number; peak: number } {
  const rng = new Rng(seed);
  let ok = 0;
  let noStart = 0;
  let peak = -99;
  for (let t = 0; t < n; t++) {
    const sim = new Sim(lv);
    const yaw0 = Math.atan2(b.x - a.x, b.z - a.z) + rng.range(-0.3, 0.3);
    const back = rng.range(0, 1.5);
    const sprint = rng.next() < 0.75;
    const j0 = rng.int(0, 25);
    const dj = j0 + rng.int(6, 40);
    const dash = rng.next() < 0.6 ? j0 + rng.int(3, 50) : -1;
    const kick = rng.int(3, 30);
    const hold = rng.int(4, 22);
    const s = placeStart(sim, a, yaw0, back);
    if (!s) {
      noStart++;
      continue;
    }
    const p = createPlayer({ spawn: { x: s.x, y: s.y + 0.02, z: s.z }, yaw: yaw0 });
    sim.add(p);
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
  return { ok, noStart, peak };
}
