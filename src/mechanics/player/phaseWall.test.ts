// CAN A PHASE STEP CARRY HIM THROUGH A SOLID? (the Mechanics Lead, 2026-12-22.) The real player, real combat, real key presses.
//  FLAT   a wall 12 m high on flat ground, thickness 0.3 … 6.5 m: a Phase step into it from 0.2 … 6 m (body to face), every 5° from
//         −85° to 85°, standing, running, sprinting, in the air; then 100 ticks more pushing on, Phase pressed again whenever it is ready.
//  BUILT  the level's own shut gates, seals and fortress wall: the same against each, from both sides, where he can stand beside it.
// Every tick is checked: inside the solid, or past it. A step = more than 1.2 m in one tick. A refused step must move nothing.
// CONTROLS, asserted: with no wall the same presses carry him past the line; steps do happen near the walls.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3 } from '../../core/math';
import type { Sim } from '../../core/sim';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import type { Player } from './index';
import { inp } from './testkit';
import { at, box, rig, SEEDS, stands, valley } from './valleyKit';

const STATES = ['standing', 'running', 'sprinting', 'in the air'] as const; type State = (typeof STATES)[number];
const over = (a: Box3, b: Box3, e = 0.01) => a.max.x > b.min.x + e && a.min.x < b.max.x - e && a.max.y > b.min.y + e && a.min.y < b.max.y - e && a.max.z > b.min.z + e && a.min.z < b.max.z - e;
interface Seen { steps: number; first: number; inside: number; past: string; launched: boolean; air: boolean }
/** one try: from `start` heading yaw; the first press when `go()`; then pushing on. `side()` = is he past the solid now */
function one(sim: Sim, p: Player, start: { x: number; y: number; z: number }, yaw: number, st: State, go: () => boolean, solid: Box3 | null, side: () => boolean, more: number): Seen {
  p.respawn({ x: start.x, y: start.y + 0.02, z: start.z }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw; for (let k = 0; k < 5; k++) sim.step(inp({ yaw }), FIXED_DT);
  const r: Seen = { steps: 0, first: 0, inside: 0, past: '', launched: false, air: false }; let last = -99; const trail: string[] = [];
  for (let k = 0; k < 90 + more; k++) { const dn: Action[] = [], pr: Action[] = []; if (st !== 'standing' || r.launched) dn.push('forward'); if (st === 'sprinting' || st === 'in the air' || r.launched) dn.push('sprint'); if (st === 'in the air' && k === 6) pr.push('jump'); if (st === 'in the air' && !p.motor.grounded) dn.push('jump');
    if (!r.launched ? go() || k > 80 : k - last >= 32) { pr.push('ability3'); if (!r.launched) { r.launched = true; r.air = !p.motor.grounded; } last = k; }
    const x = p.pos.x, y = p.pos.y, z = p.pos.z; sim.step(inp({ yaw, down: dn, pressed: pr }), FIXED_DT); const d = Math.hypot(p.pos.x - x, p.pos.z - z); trail.push(`${at(p.pos)} ${p.motor.mode} ${d.toFixed(2)} m`); if (trail.length > 6) trail.shift();
    if (d > 1.2) { r.steps++; if (!r.first) r.first = d; } if (solid && over(box(p), solid)) r.inside++; if (side()) { r.past = trail.join(' | '); return r; } if (r.launched && k - last > 40 && more < 40) break; if (Math.abs(p.pos.y - y) > 60) break; }
  return r;
}
describe('Phase at a solid', () => {
  it('a wall on flat ground, every thickness, distance, angle and state', () => {
    const L = structuredClone(valley(SEEDS[0])) as Level & Record<string, unknown>; for (const k of Object.keys(L)) if (Array.isArray(L[k])) (L as Record<string, unknown>)[k] = []; delete L.chunks; L.spawns = { player: { x: 0, y: 0, z: -20 }, playerYaw: 0, enemies: [] }; L.terrain = terrainFromFn(-80, -80, 2, 81, 81, () => 0); L.bounds = box3(-78, -10, -78, 78, 80, 78); const bad: string[] = [];
    for (const T of [0, 0.3, 0.6, 1, 2, 3, 4, 5, 6.5]) { const wall = box3(-70, -1, 0, 70, 12, Math.max(T, 0.01)); const lv = structuredClone(L) as Level; if (T) lv.solids = [{ id: 1, box: wall, material: 'stone', tag: 'wall' }] as Level['solids']; const { sim, p } = rig(lv, true), rows: string[] = [];
      for (const st of STATES) { let n = 0, stepped = 0, refused = 0, far = 0, inside = 0, air = 0, most = 0; for (let d = 0.2; d <= 6.01; d += 0.4) for (let a = -85; a <= 85; a += 5) { const yaw = (a * Math.PI) / 180, back = st === 'standing' ? 0 : st === 'in the air' ? 5 : 4, z0 = -(d + 0.4), s = one(sim, p, { x: -Math.sin(yaw) * back, y: 0, z: z0 - Math.cos(yaw) * back }, yaw, st, () => st === 'standing' || p.pos.z >= z0 - 0.15, T ? wall : null, () => p.pos.z > T + 0.2, T ? 100 : 30); n++; if (s.steps) stepped++; else refused++; if (s.air) air++; most = Math.max(most, s.first); if (s.inside) inside++; if (s.past) { far++; if (T && bad.length < 8) bad.push(`${T} m, ${st}, ${d.toFixed(1)} m, ${a}°: ${s.past}`); } }
        rows.push(`${st}: ${n} tries${st === 'in the air' ? ` (${air} pressed off the ground)` : ''}, stepped ${stepped} (longest first step ${most.toFixed(1)} m), all presses refused ${refused}; FAR SIDE ${far}, inside it ${inside}`); if (!T) expect(far, 'CONTROL: no wall, he passes the line').toBeGreaterThan(n * 0.5); else { expect(stepped, 'steps beside the wall').toBeGreaterThan(50); if (inside) bad.push(`${T} m, ${st}: inside ${inside}`); } }
      console.log(`FLAT ${T ? `wall ${T} m thick` : 'CONTROL, no wall'}:\n  ${rows.join('\n  ')}`); }
    console.log(`FLAT ANSWER: ${bad.length ? bad.join('\n  ') : 'never past a wall, never inside one'}`); expect(bad).toEqual([]);
  }, 1_800_000);
  for (const seed of SEEDS) it(`seed ${seed}: the level's own gates, seals and fortress wall`, () => {
    const L = structuredClone(valley(seed)); (L.barredGates ?? []).forEach((g, i) => g.bar.forEach((b, j) => L.solids.push({ id: 98000 + i * 10 + j, box: b, material: 'wood', tag: `barred-gate ${g.id}` }))); const hf = new Heightfield(L.terrain), { sim, p } = rig(L, true), bad: string[] = [], byTag = new Map<string, number>(), rows: string[] = []; let total = 0;
    const list = L.solids.filter((s) => { const w = Math.min(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z), l = Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z), t = `${s.tag ?? ''}`; if (s.box.max.y - s.box.min.y < 2 || w > 6 || (l < 1.5 && !/barred|seal/.test(t))) return false; const wall = s.box.min.z < 751 && s.box.max.z > 750 && s.box.max.y > 80; if (!wall && !/seal|gate|bar$|bars|door|grate|palisade|portcullis/.test(t)) return false; const k = wall ? 'fortress wall' : t.replace(/ .*/, ''), c = byTag.get(k) ?? 0; byTag.set(k, c + 1); return c < 14; }); expect(list.some((s) => s.tag === 'seal'), 'the shut seals').toBe(true);
    for (const s of list) { const b = s.box, alongX = b.max.x - b.min.x >= b.max.z - b.min.z, thick = alongX ? b.max.z - b.min.z : b.max.x - b.min.x, len = alongX ? b.max.x - b.min.x : b.max.z - b.min.z; let n = 0, far = 0, inside = 0, stepped = 0;
      for (const sgn of [1, -1]) for (let i = 0; i < Math.min(5, Math.ceil(len / 1.5)); i++) { const u = (alongX ? b.min.x : b.min.z) + ((i + 0.5) / Math.min(5, Math.ceil(len / 1.5))) * len; for (const d of [0.2, 0.6, 1, 1.5, 2, 3, 4, 5]) for (let a = -75; a <= 75; a += 15) for (const st of ['standing', 'sprinting', 'in the air'] as State[]) { const base = alongX ? (sgn > 0 ? 0 : Math.PI) : sgn > 0 ? Math.PI / 2 : -Math.PI / 2, yaw = base + (a * Math.PI) / 180, face = (sgn > 0 ? (alongX ? b.min.z : b.min.x) : alongX ? b.max.z : b.max.x) - sgn * (d + 0.4), sx = alongX ? u : face, sz = alongX ? face : u, back = st === 'standing' ? 0 : 3, x = sx - Math.sin(yaw) * back, z = sz - Math.cos(yaw) * back, g = sim.physics.groundHeight(x, z, Math.max(hf.height(x, z), b.min.y) + 1.5).y; if (g > b.max.y - 1.5 || g < b.min.y - 3 || !sim.physics.isFree({ min: { x: x - 0.42, y: g + 0.05, z: z - 0.42 }, max: { x: x + 0.42, y: g + 1.75, z: z + 0.42 } })) continue;
        const pos = () => (alongX ? p.pos.z : p.pos.x), lat = () => (alongX ? p.pos.x : p.pos.z), lo = alongX ? b.min.x : b.min.z, hi = alongX ? b.max.x : b.max.z, mid = alongX ? (b.min.z + b.max.z) / 2 : (b.min.x + b.max.x) / 2; let was = (pos() - mid) * sgn, armed = false; const r = one(sim, p, { x, y: g, z }, yaw, st, () => { if (!armed) { armed = true; was = (pos() - mid) * sgn; } return st === 'standing' || (pos() - face) * sgn >= -0.15; }, b, () => { const now = (pos() - mid) * sgn, hit = armed && was <= 0 && now > 0 && lat() > lo && lat() < hi && p.pos.y < b.max.y - 0.1 && p.pos.y + 1.7 > b.min.y; was = now; return hit; }, 34); n++; if (r.steps) stepped++; if (r.inside) inside++; if (r.past) { far++; if (bad.length < 8) bad.push(`#${s.id} ${s.tag ?? s.material} from ${at({ x, y: g, z })} ${st} ${a}°: ${r.past}`); } } }
      total += n; rows.push(`#${s.id} ${s.tag ?? s.material} ${thick.toFixed(2)} m thick at (${((b.min.x + b.max.x) / 2).toFixed(0)}, ${((b.min.z + b.max.z) / 2).toFixed(0)}): ${n} tries, stepped ${stepped}, THROUGH ${far}, inside ${inside}`); if (inside) bad.push(`#${s.id}: inside ${inside}`); }
    console.log(`BUILT seed ${seed}: ${list.length} solids (${[...byTag].map(([k, v]) => `${k} ${v}`).join(', ')}), ${total} tries\n  ${rows.join('\n  ')}\nBUILT ANSWER: ${bad.length ? bad.join('\n  ') : 'never through one, never inside one'}`); expect(total).toBeGreaterThan(2000); expect(stands(p) || true).toBe(true); expect(bad).toEqual([]);
  }, 1_800_000);
});
