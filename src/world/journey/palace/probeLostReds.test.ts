// @ts-nocheck
// PROBE, never merged: the garden's and the first gate's reds set down outside their courts, on their way home.
import { it } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Sim } from '../../../core/sim';
import { BarredGates } from '../../../core/barredGates';
import { components } from '../../../game/registry';
import { buildJourney } from '../../ascent/journey';
import { surfaceAt } from '../../../mechanics/enemies/nav';
const BUILT = buildJourney(1); const f = (v: number) => v.toFixed(1), show = (p: { x: number; y: number; z: number }) => `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})`;
const name = (id: number) => (id < 0 ? 'ground' : `#${id} ${BUILT.solids.find((s) => s.id === id)?.tag ?? '?'}`);
/** a red set down at `at`, calm and on his way home; the player far off behind walls */
function home(id: number, at: { x: number; y: number; z: number }, seconds: number, log: boolean) {
  const L = structuredClone(BUILT); L.spawns.player = { x: 20, y: 68, z: 800 }; const sim = new Sim(L, { activation: false });
  components.createPlayer(sim, L); const gates = new BarredGates(sim, { opened: [1, 2, 3, 11, 12, 13], warn: () => {} });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e: EnemySpawn) => e.id === id)); gates.restore();
  const a = sim.actors.find((q) => q.id === id) as unknown as Record<string, any>; const post = { ...L.spawns.enemies.find((e) => e.id === id)!.pos };
  for (let k = 0; k < 10; k++) { sim.step(emptyInput(), FIXED_DT); gates.step(); }
  a.pos.x = at.x; a.pos.y = sim.physics.groundHeight(at.x, at.z, at.y + 0.6).y; a.pos.z = at.z; a.vel && (a.vel.x = a.vel.y = a.vel.z = 0); a.aware = 'unaware'; a.returning = true;
  let last = '', lastAt = { ...a.pos }, stuckAt = 0; const lines: string[] = [];
  for (let k = 0; k < seconds * 60; k++) {
    sim.step(emptyInput(), FIXED_DT); gates.step();
    if (Math.hypot(a.pos.x - lastAt.x, a.pos.z - lastAt.z) > 1) (lastAt = { ...a.pos }), (stuckAt = k);
    const r = a.route ?? a.plan ?? a.pursuit; const say = `${a.role} ${a.aware} returning ${a.returning} on ${name(surfaceAt(sim.physics, a.pos as never))} link ${r ? JSON.stringify(r, (key, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : key === 'graph' ? undefined : v)).slice(0, 260) : 'none'}`;
    if (log && (say !== last || k % 300 === 0)) { if (lines.length < 40) lines.push(`LOST    ${(k / 60).toFixed(1)} s ${show(a.pos)} ${say}`); last = say; }
  }
  const d = Math.hypot(a.pos.x - post.x, a.pos.z - post.z);
  return { ok: d < 1.5, line: `${d < 1.5 ? 'home' : `NOT HOME, ${d.toFixed(0)} m off`} at ${show(a.pos)}, role ${a.role}, no progress since ${(stuckAt / 60).toFixed(0)} s`, lines, keys: Object.keys(a).filter((q) => /route|plan|link|surf|post|home|return|stuck/i.test(q)).join(',') };
}
it('lost', () => {
  const spots = [[-27.5, 827.6], [-24, 825], [-15, 826], [0, 826], [12, 826], [20, 826], [28, 826], [34, 826], [-34, 827]] as const;
  let first = true;
  for (const id of [3015, 3016, 3017]) for (const [x, z] of spots) { const r = home(id, { x, y: 68, z }, 75, false); if (first) (first = false), console.log(`LOST fields ${r.keys}`); console.log(`LOST ${id} from (${x}, ${z}): ${r.line}`); }
  // step by step, two of them
  for (const [x, z] of [[0, 826], [-24, 825]] as const) { const r = home(3015, { x, y: 68, z }, 45, true); console.log(`LOST trace 3015 from (${x}, ${z}): ${r.line}`); for (const l of r.lines) console.log(l); }
  // the first gate's four reds, from the road and the gate box's east
  for (const e of BUILT.spawns.enemies.filter((q) => q.groupId === 500)) for (const [x, z] of [[45, 745], [58, 748], [26, 740]] as const) { const r = home(e.id, { x, y: 63, z }, 75, false); console.log(`LOST ${e.id} (group 500) from (${x}, ${z}): ${r.line}`); }
}, 900_000);
