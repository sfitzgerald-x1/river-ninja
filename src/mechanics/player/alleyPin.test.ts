// THE SHRINE ALLEY's WAY UP with the real player (the Mechanics Lead's 76775eb1 (3)): the movement coder's alley pin, its places
// read from the level's own solids (`alley-step`, the alley's `shrine-wall`s, group 1101) instead of typed. On both layouts:
//  (2) from the stair head with W simply HELD and ordinary jitter (±0.4 m along z, yaw ±0.05, the jump 0–3 ticks late), at every
//      offset within ±0.4 m of a step's middle he ends on the wall's top or standing on the step ≥ 9 of 10; at ±0.5 m ≥ 6 of 10,
//      and every miss there walks back to the stair head;
//  (3) stair head → step → wall top with a second jump: ≥ 9 of 10, within 2 s;
//  (4) with the alley's real roster (the game's factories) alerted: each wall's top ≥ 18 of 20, alive;
//  (5) no body dropped round the steps is held in the air; W + Space at every step face holds him under 2 s;
//  (H) THE HANG (a fact, printed): from each wall's south end and inner face into a ledge hang, then no key for 30 s with the
//      roster alerted: how long he hangs and when he is first hit. Asserted: the hang is reached, and he is where it says.
// Default: seed 1; LONG=1: seeds 1 and 7.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { ALLEY_IDS, gameNinja } from '../../world/ascent/alleyRoster.testkit';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.LONG === '1' ? [1, 7] : [1];
type Side = 'W' | 'E';
interface Alley { step: Record<Side, Box3>; wall: Record<Side, Box3>; head: number; mid: Record<Side, number>; axis: number }
const midX = (b: Box3) => (b.min.x + b.max.x) / 2;
/** the two steps and the wall end behind each; `head`: the stair head's z, 1.2 m south of the steps' south face */
function alley(L: Level): Alley {
  const two = (q: Solid[]) => [...q].sort((a, b) => midX(a.box) - midX(b.box)), steps = two(L.solids.filter((s) => s.tag === 'alley-step'));
  expect(steps.length, 'the alley\'s two mouth steps').toBe(2);
  const walls = L.solids.filter((s) => s.tag === 'shrine-wall' && s.group === 1101), end = (st: Solid) => {
    const w = walls.filter((q) => q.box.min.x < st.box.max.x && q.box.max.x > st.box.min.x && q.box.max.y > st.box.max.y + 2).sort((a, b) => a.box.min.z - b.box.min.z)[0];
    expect(w, `the wall behind step #${st.id}`).toBeTruthy(); return w.box;
  };
  const step = { W: steps[0].box, E: steps[1].box }, wall = { W: end(steps[0]), E: end(steps[1]) };
  return { step, wall, head: step.W.min.z - 1.2, mid: { W: midX(step.W), E: midX(step.E) }, axis: (midX(step.W) + midX(step.E)) / 2 };
}
const levels = new Map<string, Level>();
const level = (lay: string, seed: number): Level => { const k = `${lay}:${seed}`; if (!levels.has(k)) levels.set(k, lay === 'journey' ? buildJourney(seed) : buildAscent(seed)); return levels.get(k)!; };
const rng = (seed: number) => { let s = seed; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); };
const on = (p: Player, b: Box3, pad = 0.3) => p.motor.grounded && Math.abs(p.pos.y - b.max.y) < 0.2 && p.pos.x > b.min.x - pad && p.pos.x < b.max.x + pad && p.pos.z > b.min.z - pad && p.pos.z < b.max.z + pad;
function rig(L: Level, full: boolean): { sim: Sim; p: Player } {
  const M = structuredClone(L); M.spawns.enemies = []; const sim = new Sim(M);
  const p = createPlayer({ spawn: { x: 0, y: 30, z: 0 }, yaw: 0, combat: full ? phaseKit() : undefined }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p };
}
/** stand him at (x, z) under `under`; throws unless he stands there */
function place(sim: Sim, p: Player, x: number, z: number, under: number): void {
  const y = sim.physics.groundHeight(x, z, under).y; p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT)); for (let k = 0; k < 5; k++) sim.step(emptyInput(), FIXED_DT);
  if (!p.motor.grounded || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.3) throw new Error(`no standing start at (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}): he is at (${p.pos.x.toFixed(2)}, ${p.pos.y.toFixed(2)}, ${p.pos.z.toFixed(2)}) ${p.motor.mode}`);
}
/** W held heading `yaw` (0 = north), the jump at tick `jj`; `second`: a jump 2 ticks after he lands on the step. */
function climb(sim: Sim, p: Player, A: Alley, s: Side, yaw: () => number, jj: number, second: boolean): { wall: number; onStep: boolean } {
  let landed = -1;
  for (let k = 0; k < 240; k++) {
    const pr: Action[] = []; if (k === jj || p.motor.mode === 'ledgeHang' || (second && landed >= 0 && k === landed + 2)) pr.push('jump');
    sim.step(inp({ yaw: yaw(), down: ['forward', ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT);
    if (landed < 0 && on(p, A.step[s])) landed = k;
    if (on(p, A.wall[s], 0.1)) return { wall: k, onStep: landed >= 0 };
  }
  return { wall: -1, onStep: on(p, A.step[s]) };
}
function walksBack(sim: Sim, p: Player, A: Alley, s: Side): boolean {
  for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT);
  if (!p.motor.grounded || Math.hypot(p.vel.x, p.vel.y, p.vel.z) > 0.5) return false;
  for (const [x, z, tol] of [[p.pos.x, A.head - 0.5, 0.6], [A.mid[s], A.head, 0.8]]) {
    for (let k = 0; k < 360 && Math.hypot(p.pos.x - x, p.pos.z - z) > tol; k++) sim.step(inp({ yaw: Math.atan2(x - p.pos.x, z - p.pos.z), down: ['forward'] }), FIXED_DT);
    if (Math.hypot(p.pos.x - x, p.pos.z - z) > tol) return false;
  }
  return p.motor.grounded && p.pos.y < A.step[s].max.y - 0.7;
}
/** the level's own roster alerted to him at (x, z) */
function fight(L0: Level, x: number, z: number, under: number, maxHp?: number) {
  const L = structuredClone(L0), roster = L.spawns.enemies.filter((e) => ALLEY_IDS.includes(e.id)); expect(roster.length, 'the alley\'s roster').toBe(5); L.spawns.enemies = [];
  const sim = new Sim(L), kit = createCombatKit(), p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z, under).y, z }, yaw: 0, combat: kit.combat, autoRespawn: false, ...(maxHp ? { maxHp } : {}) }); sim.add(p);
  const foes = roster.map((q) => gameNinja(q, L, { shuriken: kit.shuriken })); for (const e of foes) sim.add(e);
  for (let i = 0; i < 6; i++) sim.step(emptyInput(), FIXED_DT);
  expect(p.motor.grounded && Math.hypot(p.pos.x - x, p.pos.z - z) < 0.3, `he stands at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBe(true);
  const ctx = sim.context(emptyInput(), FIXED_DT); for (const e of foes) (e as unknown as { notice: (c: typeof ctx, at: Vec3, r: string) => void }).notice(ctx, { ...p.pos }, 'group');
  return { sim, p };
}

describe('the shrine alley\'s way up, with the real player', () => {
  for (const lay of ['journey', 'today']) for (const seed of SEEDS) {
    it(`${lay} seed ${seed}: (2) W held from the stair head ends on the wall or the step; (3) the chain within 2 s`, () => {
      const L = level(lay, seed), A = alley(L), rows: string[] = [];
      for (const full of [false, true]) { const { sim, p } = rig(L, full), rnd = rng(11 + seed), kit = full ? 'Phase' : 'base';
        for (const s of ['W', 'E'] as const) { const under = A.wall[s].max.y + 2;
          for (const off of [-0.5, -0.4, -0.25, 0, 0.25, 0.4, 0.5]) { let ok = 0; const edge = Math.abs(off) > 0.45;
            for (let i = 0; i < 10; i++) { place(sim, p, A.mid[s] + off, A.head + (rnd() - 0.5) * 0.8, under); const y = (rnd() - 0.5) * 0.1, r = climb(sim, p, A, s, () => y, Math.round(rnd() * 3), false);
              if (r.wall >= 0 || r.onStep) ok++; else if (edge) expect(walksBack(sim, p, A, s), `${kit} ${s} offset ${off} try ${i}: the miss walks back`).toBe(true); }
            rows.push(`${kit} ${s} ${off}: ${ok}/10`); expect(ok, `${kit} ${s} offset ${off}`).toBeGreaterThanOrEqual(edge ? 6 : 9); }
          let ok = 0, slow = 0; for (let i = 0; i < 10; i++) { place(sim, p, A.mid[s] + (rnd() - 0.5) * 0.8, A.head + (rnd() - 0.5) * 0.6, under); const y = (rnd() - 0.5) * 0.1, r = climb(sim, p, A, s, () => y, Math.round(rnd() * 3), true); if (r.wall >= 0) { ok++; slow = Math.max(slow, r.wall * FIXED_DT); } }
          rows.push(`${kit} ${s} chain: ${ok}/10, slowest ${slow.toFixed(2)} s`); expect(ok, `${kit} chain ${s}`).toBeGreaterThanOrEqual(9); expect(slow).toBeLessThanOrEqual(2.0); } }
      console.log(`ALLEY ${lay} ${seed}: ${rows.join('; ')}`);
    }, 600_000);
    it(`${lay} seed ${seed}: (4) under the real roster, alerted: each wall's top ≥ 18 of 20`, () => {
      const L = level(lay, seed), A = alley(L), got: Record<Side, number> = { W: 0, E: 0 };
      for (const s of ['W', 'E'] as const) { const rnd = rng(7 + seed + (s === 'E' ? 100 : 0));
        for (let run = 0; run < 20; run++) { const { sim, p } = fight(L, A.mid[s] + (rnd() - 0.5) * 0.8, A.head + (rnd() - 0.5) * 0.6, A.wall[s].max.y + 2); if (climb(sim, p, A, s, () => (rnd() - 0.5) * 0.06, Math.round(rnd() * 3), true).wall >= 0 && p.alive()) got[s]++; } }
      console.log(`ALLEY ${lay} ${seed} (4): west ${got.W}/20, east ${got.E}/20`);
      expect(got.W, 'the west wall\'s top').toBeGreaterThanOrEqual(18); expect(got.E, 'the east wall\'s top').toBeGreaterThanOrEqual(18);
    }, 600_000);
    it(`${lay} seed ${seed}: (5) no body dropped round the steps is held; W + Space at every step face holds under 2 s`, () => {
      const L = level(lay, seed), A = alley(L), { sim, p } = rig(L, false); let drops = 0; const held: string[] = [];
      for (let x = A.step.W.min.x - 3.4; x <= A.step.E.max.x + 3.4; x += 0.5) for (let z = A.step.W.min.z - 2.2; z <= A.step.W.max.z + 1.8; z += 0.5) {
        p.respawn({ x, y: sim.physics.groundHeight(x, z, A.wall.W.max.y + 6).y + 1.5, z }, sim.context(emptyInput(), FIXED_DT)); if (!sim.physics.isFree((p.body as unknown as { bounds(): Box3 }).bounds())) continue; drops++;
        let air = 0, a = { ...p.pos }; for (let k = 0; k < 240; k++) { sim.step(emptyInput(), FIXED_DT); air = p.motor.grounded ? 0 : air + 1; if (k === 120) a = { ...p.pos }; }
        if (air >= 180 && Math.hypot(p.pos.x - a.x, p.pos.y - a.y, p.pos.z - a.z) < 0.3) held.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`); }
      expect(drops).toBeGreaterThan(300); expect(held).toEqual([]);
      for (const s of ['W', 'E'] as const) { const b = A.step[s], z = b.min.z + 0.8, faces: [number, number, number][] = [[A.mid[s], b.min.z - 0.8, 0], [b.min.x - 0.75, z, Math.PI / 2], [b.max.x + 0.75, z, -Math.PI / 2]];
        for (const [x, zz, yaw] of faces) { place(sim, p, x, zz, b.max.y + 5); let h = 0, most = 0, a = { ...p.pos };
          for (let k = 0; k < 300; k++) { sim.step(inp({ yaw, down: ['forward', 'jump'], pressed: k % 30 === 0 ? ['dodge'] : k % 10 === 0 ? ['jump'] : [] }), FIXED_DT); if (!p.motor.grounded && Math.hypot(p.pos.x - a.x, p.pos.z - a.z) < 0.6) most = Math.max(most, ++h); else { h = 0; a = { ...p.pos }; } }
          expect(most * FIXED_DT, `${s} step's face from (${x.toFixed(1)}, ${zz.toFixed(1)})`).toBeLessThan(2); } }
    }, 600_000);
    it(`${lay} seed ${seed}: (H) the ledge hangs with the roster alerted (30 s, no keys)`, () => {
      const L = level(lay, seed), A = alley(L), rows: string[] = [], inner = A.wall.W.min.z + 3.5;
      for (const [name, x, z, yaw, wall] of [['west wall, south end', A.mid.W, A.step.W.min.z + 0.4, 0, A.wall.W], ['east wall, south end', A.mid.E, A.step.E.min.z + 0.4, 0, A.wall.E], ['west wall, inner face', A.axis, inner, -Math.PI / 2, A.wall.W], ['east wall, inner face', A.axis, inner, Math.PI / 2, A.wall.E]] as [string, number, number, number, Box3][]) {
        let hung = 0, full = 0; const first: number[] = [], let_go: number[] = [];
        for (let run = 0; run < 5; run++) { const { sim, p } = fight(L, x + (run - 2) * 0.1, z, wall.max.y + 2, 999); let t = -1; const hits: number[] = [];
          sim.events.on('hit', (h) => { if (h.targetId === p.id && t >= 0) hits.push(t); });
          let dj = false; for (let k = 0; k < 120 && p.motor.mode !== 'ledgeHang'; k++) { const pr: Action[] = []; if (k === 0) pr.push('jump'); else if (!dj && p.motor.mode === 'air' && p.vel.y < 0.5) { pr.push('jump'); dj = true; } sim.step(inp({ yaw, down: ['forward', ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT); }
          if (p.motor.mode !== 'ledgeHang') continue;
          expect(p.pos.y < wall.max.y && p.pos.x > wall.min.x - 1 && p.pos.x < wall.max.x + 1, `${name}: he hangs on that wall`).toBe(true);
          hung++; let k = 0; for (; k < 1800; k++) { t = k * FIXED_DT; sim.step(emptyInput(), FIXED_DT); if (p.motor.mode !== 'ledgeHang') break; }
          if (k === 1800) full++; else let_go.push(k * FIXED_DT); if (hits.length) first.push(hits[0]); }
        rows.push(`${name}: hung ${hung}/5, the full 30 s ${full}${let_go.length ? `, off at ${let_go.map((q) => q.toFixed(1)).join(' / ')} s` : ''}, hit in ${first.length}${first.length ? ` (first at ${Math.min(...first).toFixed(2)}–${Math.max(...first).toFixed(2)} s)` : ''}`);
        expect(hung, `${name}: hangs reached`).toBeGreaterThanOrEqual(4);
      }
      console.log(`ALLEY HANGS ${lay} ${seed}:\n  ${rows.join('\n  ')}`);
    }, 900_000);
  }
});
