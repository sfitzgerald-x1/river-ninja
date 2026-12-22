// (3) CAN HE GET STUCK in the river, at the foot of the cliff or under the waterfall? Bodies are put down every 2 m over the river
// (z 545 … 712), the cliff's foot (10 m deep, rim to rim) and its face, left alone 1.5 s, then PLAYED OUT: toward the nearest walkable
// ground of that side with ordinary keys (W + sprint, Space when he stalls, then a jump rhythm, then random headings with dash), 12 s
// each, base kit. FREE = he stands on ground joined to the low or the high side. STUCK = none of the four got him there. HELD = in
// the air, not falling, 1.5 s with no key. The rescue (`unstuck`) is off; a jump of over 3 m in a tick is a hazard's return: counted.
// CONTROL: a body in a pit walled 9 m high is found stuck.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { inp } from './testkit';
import { at, box, ground, MAP, rig, SEEDS, stands, valley, type Ground } from './valleyKit';

function playOut(L: Level, G: Ground, pts: { x: number; z: number; y: number; where: string }[], free: (x: number, z: number) => boolean) {
  const { sim, p } = rig(L, false), out = { put: 0, stuck: [] as string[], held: [] as string[], returned: 0, slow: 0, slowAt: '' }; let sd = 9; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
  for (const q of pts) {
    p.respawn({ x: q.x, y: q.y, z: q.z }, sim.context(emptyInput(), FIXED_DT)); if (!sim.physics.isFree(box(p))) continue; out.put++;
    let air = 0; const a: Vec3 = { ...p.pos }; for (let k = 0; k < 90; k++) { sim.step(emptyInput(), FIXED_DT); air = p.motor.grounded || p.motor.mode === 'swim' ? 0 : air + 1; if (k === 60) Object.assign(a, p.pos); }
    if (air >= 90 && Math.hypot(p.pos.x - a.x, p.pos.y - a.y, p.pos.z - a.z) < 0.2) out.held.push(`${at(p.pos)} ${p.motor.mode} (${q.where})`);
    const s: Vec3 = { ...p.pos }; let t: [number, number] | null = null; for (let r = 1; r < 40 && !t; r++) for (let i = 0; i < r * 8 && !t; i++) { const b = (i / (r * 8)) * Math.PI * 2, x = s.x + Math.sin(b) * r, z = s.z + Math.cos(b) * r; if (free(x, z) && free(x + 1, z) && free(x - 1, z)) t = [x, z]; }
    let ticks = 0, ok = stands(p) && free(p.pos.x, p.pos.z);
    for (let mode = 0; mode < 4 && !ok; mode++) { let stall = 0, last = { ...p.pos }, yaw = 0; for (let k = 0; k < 720 && !ok; k++, ticks++) {
      const d = Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z); if (d > 3) out.returned++; last = { ...p.pos }; stall = d < 0.02 ? stall + 1 : 0; const pr: Action[] = [];
      if (mode < 2 && t) yaw = Math.atan2(t[0] - p.pos.x, t[1] - p.pos.z); else if (k % 60 === 0) yaw = rnd() * Math.PI * 2;
      if (mode === 0 ? stall > 12 : k % (mode === 1 ? 20 : 28) === 0) { pr.push('jump'); stall = 0; } if (mode === 3 && k % 50 === 25) pr.push('dodge');
      sim.step(inp({ yaw, down: ['forward', 'sprint', ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT); ok = stands(p) && free(p.pos.x, p.pos.z); } }
    if (!ok) out.stuck.push(`${q.where} (${q.x}, ${q.z}): rested at ${at(s)}, after ${(ticks * FIXED_DT).toFixed(0)} s at ${at(p.pos)} ${p.motor.mode}`); else if (ticks > out.slow) { out.slow = ticks; out.slowAt = `${at(s)} (${q.where})`; }
  }
  return out;
}
describe('nowhere in the valley\'s water or under its cliff is he stuck', () => {
  for (const seed of SEEDS) it(`seed ${seed}: the river, the fall and the cliff's foot`, () => {
    const L = valley(seed), G = ground(L), { hf } = G, Z = MAP.cliffZ, t0 = performance.now(), low = G.flood([[MAP.start.x, MAP.start.z], [MAP.climb.x, MAP.climb.z0 - 2]]), high = G.flood([[MAP.climb.x, MAP.climb.z1 + 2]]), free = (x: number, z: number) => low.has(x, z) || high.has(x, z);
    expect(low.n + high.n).toBeGreaterThan(2500); const { sim } = rig(L, false), pts: { x: number; z: number; y: number; where: string }[] = [], n = { river: 0, foot: 0 };
    for (let x = MAP.x0; x <= MAP.x1; x += 2) for (let z = 545; z <= 712; z += 2) { const w = sim.physics.waterAt(x, z), g = sim.physics.groundHeight(x, z, hf.height(x, z) + 3).y, wet = !!w && w.surfaceY > g - 0.2, foot = z >= Z - 10 && z <= Z + 8; if (!wet && !foot) continue; if (wet) n.river++; else n.foot++; pts.push({ x, z, y: Math.max(g, w ? w.surfaceY - 0.5 : -Infinity) + (foot ? 1.2 : 0.1), where: wet ? (Math.abs(z - Z) <= 8 ? 'the waterfall' : 'the river') : 'the cliff' }); }
    expect(n.river, 'places in the river').toBeGreaterThan(100); expect(n.foot, 'places at the cliff').toBeGreaterThan(200);
    { const x = MAP.climb.x, z = MAP.climb.z0 - 10, y = hf.height(x, z), W = (id: number, a: number, b: number, c: number, d: number): Solid => ({ id, box: box3(x + a, y - 3, z + b, x + c, y + 9, z + d), material: 'rock', tag: 'audit-block', climbable: false } as Solid), c = playOut({ ...L, solids: [...L.solids, W(990031, -2, -2, -1, 2), W(990032, 1, -2, 2, 2), W(990033, -1, -2, 1, -1), W(990034, -1, 1, 1, 2)] }, G, [{ x, z, y: y + 0.1, where: 'the control pit' }], (a, b) => free(a, b) && Math.hypot(a - x, b - z) > 3); expect(c.stuck.length, 'CONTROL: a walled pit is found').toBe(1); }
    const r = playOut(L, G, pts, free);
    console.log(`ANSWER 3 seed ${seed}: ${r.put} bodies (${n.river} places in the river, ${n.foot} at the cliff); STUCK ${r.stuck.length}, HELD in the air ${r.held.length}, hazard returns ${r.returned}; the slowest way out ${(r.slow * FIXED_DT).toFixed(1)} s from ${r.slowAt}; keys: W + sprint, Space on a stall, a jump every 20 or 28 ticks, dash; ${((performance.now() - t0) / 1000).toFixed(0)} s${[...r.stuck.slice(0, 40).map((s) => `\n  STUCK ${s}`), ...r.held.slice(0, 20).map((s) => `\n  HELD ${s}`)].join('')}`);
    expect(r.held).toEqual([]); expect(r.stuck).toEqual([]);
  }, 2_400_000);
});
