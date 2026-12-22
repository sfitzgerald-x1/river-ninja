// TEST HELPER for ground whose rock is exempt from the no-blade rule by name (the Mechanics Lead's conditions, 2026-12-22): a blade must
// not be somewhere a body can be held. `bladesNear` counts them; `wedged` sets the REAL player into every notch, inner corner and
// corner's foot of an edit (placed starts), still and pressed in eight directions for 2 s. Then he lets go of everything: held is who
// stays a whole second within 0.3 m without ground under his feet, who comes to rest on ground he cannot walk, or whom no direction takes
// 3 m away. A long slide is no trap; nor is a ledge or a climb (the Lead): he lets go of it, and is judged by where he ends.
import { emptyInput } from '../core/input';
import { FIXED_DT, type Level } from '../core/contract';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { createPlayer } from '../mechanics/player';

const STEEP = Math.tan(Math.PI / 3);
type Place = { x: number; z: number };
/** the edited vertices, and those beside them: their blades (steeper than 60° on both sides) and the places a body could be held */
export function scanRock(before: Level, after: Level): { blades: Place[]; places: Place[] } {
  const t = after.terrain;
  const { cols: C, rows: R, cellSize: cs } = t;
  const H = t.heights;
  const W = before.terrain.heights;
  const lim = STEEP * cs;
  const blades: Place[] = [];
  const places = new Map<string, Place>();
  const put = (x: number, z: number) => void places.set(`${x.toFixed(1)},${z.toFixed(1)}`, { x, z });
  for (let r = 1; r < R - 1; r++)
    for (let c = 1; c < C - 1; c++) {
      const i = r * C + c;
      let near = false;
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) near = Math.abs(H[i + a * C + b] - W[i + a * C + b]) > 0.05;
      if (!near) continue;
      const [x, z] = [t.originX + c * cs, t.originZ + r * cs];
      const axes = [[1, 1], [C, 1], [C + 1, Math.SQRT2], [C - 1, Math.SQRT2]] as const;
      if (axes.some(([o, l]) => Math.min(H[i] - H[i - o], H[i] - H[i + o]) / l > lim)) {
        blades.push({ x, z });
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (H[i] - H[i + a * C + b] > lim) put(x + b * cs, z + a * cs);
      }
      const up = (o: number) => H[i + o] - H[i] > lim;
      if (axes.some(([o, l]) => Math.min(H[i - o] - H[i], H[i + o] - H[i]) / l > lim) || ((up(1) || up(-1)) && (up(C) || up(-C)))) for (const a of [-0.6, 0, 0.6]) for (const b of [-0.6, 0, 0.6]) if (!a === !b) put(x + a, z + b);
    }
  return { blades, places: [...places.values()] };
}
/** where the real player stands (the movement coder's rule, `motor.ts`): within the walk limit, or on a rounded lip */
export function standsAt(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (0.35 * n.x) / l, z - (0.35 * n.z) / l];
  if (hf.slopeDeg(qx, qz) > 50) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
/** the places that hold him, and how many tries it took to know */
export function wedged(level: Level, places: readonly Place[]): { tries: number; held: string[] } {
  const sim = new Sim(level);
  const hf = new Heightfield(level.terrain);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
  sim.add(p);
  const held: string[] = [];
  let tries = 0;
  for (const { x, z } of places) {
    const y = hf.height(x, z) + 0.05;
    let far = 0;
    let bad = '';
    for (let d = -1; d < 8; d++) {
      tries++;
      p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT));
      const push = { ...emptyInput(), move: { x: 0, y: d < 0 ? 0 : 1 }, cameraYaw: (Math.max(0, d) * Math.PI) / 4 } as ReturnType<typeof emptyInput>;
      for (let k = 0; k < 120; k++) sim.step(push, FIXED_DT);
      let mark = { ...p.pos };
      let since = 0;
      let stuck = false;
      for (let k = 0; k < 900 && !p.body.grounded && p.body.mode !== 'swim' && !stuck; k++) {
        // (the let-go key: a press every half second while he has hold of something)
        const free = emptyInput();
        if (/ledge|climb/i.test(p.body.mode) && k % 30 === 0) free.pressed = { ...free.pressed, sneak: true };
        sim.step(free, FIXED_DT);
        if (Math.hypot(p.pos.x - mark.x, p.pos.y - mark.y, p.pos.z - mark.z) > 0.3) (mark = { ...p.pos }), (since = k);
        else stuck = k - since > 60;
      }
      const q = p.pos;
      const at = `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
      const how = d < 0 ? 'still' : `pressed ${d * 45}°`;
      if (p.body.mode !== 'swim' && !p.body.grounded) bad ||= `${how}: held at ${at}, ${p.body.mode}`;
      else if (p.body.mode !== 'swim' && Math.abs(q.y - hf.height(q.x, q.z)) < 0.2 && !standsAt(hf, q.x, q.z) && hf.slopeDeg(q.x, q.z) > 53) bad ||= `${how}: at rest on ${hf.slopeDeg(q.x, q.z).toFixed(0)}° at ${at}`;
      far = Math.max(far, Math.hypot(q.x - x, q.z - z));
    }
    if (far < 3) bad ||= `no direction takes him further than ${far.toFixed(1)} m`;
    if (bad) held.push(`from (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}), ${bad}`);
  }
  return { tries, held };
}
