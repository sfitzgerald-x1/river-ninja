// CAN HE LIFT HIMSELF PAST A BOSS's SEAL? The real player and the real combat kit on the journey as it is played, seed 1 (the
// Mechanics Lead's 704e12a7, from the Arena Audit's reach model with a wall-free lift, rn/world-ronin-shrine-arena b9bae816). The
// seals are shut, the gates open, no fight, no enemy. Three jumps the model could not rule out:
//  KING    his fort's parapet (−17.5, 13.0, −118.5) → the ground shelf at (−24.5, 18.6, −103.5), from where the road past the seal is a
//          drop; from every standing place within 6 m of the parapet's, and every higher one within 12 m;
//  POSTS   the tops of the King's door and its posts (y 18.0) from the standing places round (−23.5, 12.0, −118.5);
//  RONIN   (−1.5, 55.6, 535.5) → the ground at (11.5, 63.1, 535.5), outside his court.
// Tries: half at random over `forestMoves`' moves, half improving the ten best so far. Printed: past or not; per kit the closest try's
// shortfall in height and distance; tries that pressed each move; every start's height. A try that gets there is replayed from its
// exact inputs, which are printed. CONTROL: with the target lowered to 1 m under the take-off the same search gets there.
//  And WALLS: the highest feet and the highest top he stands on, on flat ground: no wall, one wall, two facing walls 3 m apart.
// TRIES=n (a kit and a jump; default 600, for CI), ONLY=KING|POSTS|RONIN|WALLS.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { buildJourney } from '../../world/ascent/journey';
import { climbRun, mutate, plan, realKit, type MoveName, type Plan, type Tally } from './forestMoves';
import { createPlayer, type Player } from './index';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const KITS = env.KITS === 'base' ? [false] : env.KITS === 'all' ? [true] : [false, true], RESTARTS = env.RESTARTS ? Number(env.RESTARTS) : 1;
const TRIES = env.TRIES ? Number(env.TRIES) : 600, want = (n: string) => !env.ONLY || env.ONLY.split(',').includes(n);
const midX = (b: Box3) => (b.min.x + b.max.x) / 2;
const at = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
function level(): Level { const L = buildJourney(1); L.spawns.enemies = []; const S = L.forts.flatMap((f) => f.seal ?? []); L.solids = [...L.solids, ...S.map((box, i) => ({ id: 98000 + i, box, material: 'stone' as const, tag: 'seal' }) as Solid)]; return L; }
function rig(L: Level, all: boolean): { sim: Sim; p: Player } { const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, combat: realKit(all) }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p }; }
const bounds = (p: Player): Box3 => (p.body as unknown as { bounds(): Box3 }).bounds();
/** on his feet at `q`, the camera heading `yaw`, 4 ticks with no key: false when he does not stand there */
function put(sim: Sim, p: Player, q: Vec3, yaw: number): boolean { p.respawn({ ...q }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw; const i = inp({ yaw }); if (Math.abs(i.cameraYaw - yaw) > 1e-9) throw new Error('camera'); if (!sim.physics.isFree(bounds(p))) return false; for (let k = 0; k < 4; k++) sim.step(i, FIXED_DT); return p.motor.grounded && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.25 && Math.abs(p.pos.y - q.y) < 0.3; }
/** every place he stands within `r` m of (x, z): each solid's top and the ground, 0.5 m apart */
function places(L: Level, hf: Heightfield, x0: number, z0: number, r: number, y0: number, y1: number): Vec3[] {
  const { sim, p } = rig(L, false), out: Vec3[] = [], near = L.solids.filter((s) => s.box.min.x < x0 + r && s.box.max.x > x0 - r && s.box.min.z < z0 + r && s.box.max.z > z0 - r);
  for (let x = x0 - r; x <= x0 + r + 1e-9; x += 0.5) for (let z = z0 - r; z <= z0 + r + 1e-9; z += 0.5) { if (Math.hypot(x - x0, z - z0) > r) continue; const ys = new Set<number>([hf.height(x, z), ...near.filter((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z).map((s) => s.box.max.y)]); for (const y of ys) if (y >= y0 && y <= y1 && put(sim, p, { x, y, z }, 0)) out.push({ x, y, z }); }
  return out;
}
interface Res { ran: number; tally: Tally; won: { s: Vec3; yaw: number; g: Plan; end: Vec3; all: boolean }[]; best: { d: number; h: number; q: number; s: Vec3; g: Plan; at: Vec3 }; peak: number; high: { h: number; s: Vec3 } }
/** the search: from `starts` onto `goal` cells. `q` (what it improves) = the straight gap left to the nearest goal cell's edge */
function lift(L: Level, all: boolean, starts: Vec3[], goal: Vec3[], tries: number, onGoal: (p: Player) => boolean, seed = 0): Res {
  const { sim, p } = rig(L, all); let sd = (all ? 7331 : 1337) + seed * 104729; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647), pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const out: Res = { ran: 0, tally: new Map(), won: [], best: { d: Infinity, h: Infinity, q: Infinity, s: starts[0], g: plan(rnd, 0, all), at: starts[0] }, peak: 0, high: { h: Infinity, s: starts[0] } }, top: { q: number; s: Vec3; aim: Vec3; g: Plan }[] = [];
  // (FROM='x,y,z' PLAN='{…}': improve one known try — nine tries in ten a step from the best, the rest at random)
  const known = env.PLAN && env.FROM ? { s: (([x, y, z]) => ({ x, y, z }))(env.FROM.split(',').map(Number)), g: JSON.parse(env.PLAN) as Plan } : null; if (known) for (const aim of goal) top.push({ q: 1e6, aim, ...known });
  for (let i = 0, guard = 0; i < tries && guard < tries * 4; guard++) {
    const m = top.length && (known ? i % 10 > 0 : i % 2 === 1) ? pick(top) : null, s = m && rnd() < 0.85 ? m.s : pick(starts), aim = m && rnd() < 0.9 ? m.aim : pick(goal), g = m ? mutate(m.g, rnd, all) : plan(rnd, i, all), yaw = Math.atan2(aim.x - s.x, aim.z - s.z);
    if (!put(sim, p, s, yaw)) continue; i++; out.ran++;
    let q = Infinity, d = 0, h = 0, w = s, won = false;
    out.peak = Math.max(out.peak, climbRun(sim, p, () => yaw, () => g, out.tally, () => {
      const P = p.pos; for (const c of goal) { const dd = Math.max(0, Math.hypot(P.x - c.x, P.z - c.z) - 0.6), hh = Math.max(0, c.y - P.y), v = Math.hypot(dd, hh); if (v < q) { q = v; d = dd; h = hh; w = { ...P }; } if (dd < 1 && hh < out.high.h) out.high = { h: hh, s }; }
      if (!onGoal(p)) return false; for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); won = onGoal(p); return true; }, 1));
    if (won) { out.won.push({ s, yaw, g, end: { ...p.pos }, all }); q = 0; if (out.won.length >= 40) break; }
    if (q < out.best.q) out.best = { q, d, h, s, g, at: w };
    if (top.length < 10 || q < top[top.length - 1].q) { top.push({ q, s, aim, g }); top.sort((a, b) => a.q - b.q); top.length = Math.min(10, top.length); }
  }
  return out;
}
const sayPlan = (g: Plan) => JSON.stringify({ ...g, run: +g.run.toFixed(2), dyaw: +g.dyaw.toFixed(3), turnBy: +g.turnBy.toFixed(2), ...(g.runTurn ? { runTurn: +g.runTurn.toFixed(2) } : {}) });
const counts = (t: Tally) => [...t].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(', ');
const span = (v: Vec3[]) => `${v.length} places, x ${Math.min(...v.map((q) => q.x)).toFixed(1)}…${Math.max(...v.map((q) => q.x)).toFixed(1)}, z ${Math.min(...v.map((q) => q.z)).toFixed(1)}…${Math.max(...v.map((q) => q.z)).toFixed(1)}, y ${[...new Set(v.map((q) => q.y.toFixed(1)))].sort((a, b) => +a - +b).join(' / ').slice(0, 160)}`;
function report(name: string, L: Level, starts: Vec3[], goal: Vec3[], onGoal: (p: Player) => boolean, extra?: (sim: Sim, p: Player) => string): Res[] {
  const t0 = performance.now(), low = goal.map((c) => ({ ...c, y: Math.min(...starts.map((s) => s.y)) - 1 })), mean = { x: goal.reduce((a, c) => a + c.x, 0) / goal.length, z: goal.reduce((a, c) => a + c.z, 0) / goal.length };
  // the control: a deck 1 m under the lowest take-off reaching to half way: the same search must stand on it
  const s0 = starts.reduce((a, b) => (Math.hypot(b.x - mean.x, b.z - mean.z) < Math.hypot(a.x - mean.x, a.z - mean.z) ? b : a)), hx = s0.x + (mean.x - s0.x) * 0.45, hz = s0.z + (mean.z - s0.z) * 0.45, deck: Solid = { id: 98999, box: box3(hx - 2, low[0].y - 0.5, hz - 2, hx + 2, s0.y - 1, hz + 2), material: 'stone', tag: 'audit-block' };
  const c = lift({ ...L, solids: [...L.solids, deck] }, false, [s0], [{ x: hx, y: s0.y - 1, z: hz }], 60, (p) => p.motor.grounded && p.body.groundSolid?.id === 98999); console.log(`${name} CONTROL: a deck 1 m down and ${Math.hypot(hx - s0.x, hz - s0.z).toFixed(1)} m out: stood on in ${c.won.length} of ${c.ran}`); expect(c.won.length, `${name}: the control`).toBeGreaterThan(0);
  const rs = KITS.map((all) => {
    // (RESTARTS=n: n searches from scratch with their own draws — ten best tries can all crowd one way of doing it)
    const r = lift(L, all, starts, goal, TRIES, onGoal), each = [r.best.q]; for (let k = 1; k < RESTARTS && r.won.length < 40; k++) { const o = lift(L, all, starts, goal, TRIES, onGoal, k); each.push(o.best.q); r.ran += o.ran; r.won.push(...o.won); if (o.best.q < r.best.q) r.best = o.best; if (o.high.h < r.high.h) r.high = o.high; r.peak = Math.max(r.peak, o.peak); for (const [m, n] of o.tally) r.tally.set(m, (r.tally.get(m) ?? 0) + n); }
    const b = r.best; if (RESTARTS > 1) console.log(`${name} ${all ? 'every ability' : 'base kit'}: the gap left by each of ${each.length} searches: ${each.map((q) => q.toFixed(2)).join(', ')} m`);
    console.log(`${name} ${all ? 'every ability (Berserk, Fire, Phase)' : 'base kit'}: ${r.won.length ? `GETS THERE, ${r.won.length} of ${r.ran}` : `not once in ${r.ran} tries`}; from ${span(starts)}; highest feet over a take-off ${r.peak.toFixed(2)} m; closest try: ${b.h.toFixed(2)} m short in height and ${b.d.toFixed(2)} m in distance, at ${at(b.at)} from ${at(b.s)}; at the target's edge the best was ${Number.isFinite(r.high.h) ? `${r.high.h.toFixed(2)} m too low` : 'never within 1 m of it'}; closest inputs ${sayPlan(b.g)}; stages that pressed each move: ${counts(r.tally)}; ${((performance.now() - t0) / 1000).toFixed(0)} s`);
    for (const w of r.won.slice(0, 3)) { const { sim, p } = rig(L, all); let again = false; put(sim, p, w.s, w.yaw); climbRun(sim, p, () => w.yaw, () => w.g, new Map(), () => { if (!onGoal(p)) return false; for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); again = onGoal(p); return true; }, 1); console.log(`${name} WAY (${all ? 'every ability' : 'base kit'}): from ${at(w.s)} heading ${w.yaw.toFixed(3)} rad, ${sayPlan(w.g)} → rests at ${at(w.end)}; replayed on a fresh level: ${again ? `the same, at ${at(p.pos)}` : 'NOT repeated'}${again && extra ? `; ${extra(sim, p)}` : ''}`); }
    return r; });
  for (const m of ['charged spin', 'second swing', 'repeated jump', 'slide jump', 'mid-air turn', 'dash', 'double jump', 'run-up along the edge'] as MoveName[]) expect(rs.reduce((a, r) => a + (r.tally.get(m) ?? 0), 0), `${name}: pressed ${m}`).toBeGreaterThan(20);
  return rs;
}

describe('a lift past a boss\'s seal, with the real player', () => {
  it.runIf(want('KING'))('KING: from his fort\'s parapet nobody reaches the shelf past his seal', () => {
    const L = level(), hf = new Heightfield(L.terrain), from = { x: -17.5, z: -118.5 }, seal = L.forts.flatMap((f) => f.seal ?? []).reduce((a, b) => (Math.hypot(b.min.x + 38, b.min.z + 101) < Math.hypot(a.min.x + 38, a.min.z + 101) ? b : a));
    const starts = [...places(L, hf, from.x, from.z, 6, 12.5, 30), ...places(L, hf, from.x, from.z, 12, 13.2, 30).filter((q) => Math.hypot(q.x - from.x, q.z - from.z) > 6)];
    expect(starts.some((q) => Math.abs(q.y - 13) < 0.3 && Math.hypot(q.x - from.x, q.z - from.z) < 1), 'he stands on the parapet the audit named').toBe(true);
    const goal: Vec3[] = []; { const { sim, p } = rig(L, false); for (let x = -30; x <= -14; x += 1) for (let z = -108; z <= -96; z += 1) { const y = hf.height(x, z); if (y > 16.5 && hf.slopeDeg(x, z) <= 50 && put(sim, p, { x, y, z }, 0)) goal.push({ x, y, z }); } }
    expect(goal.some((c) => Math.hypot(c.x + 24.5, c.z + 103.5) < 1.5), 'the shelf the audit named is there and he can stand on it').toBe(true); console.log(`KING shelf: ${span(goal)}; the seal's door x ${seal.min.x.toFixed(1)}…${seal.max.x.toFixed(1)} z ${seal.min.z.toFixed(1)}…${seal.max.z.toFixed(1)} top ${seal.max.y.toFixed(1)}`);
    const on = (p: Player) => p.motor.grounded && p.pos.y > 16.3 && goal.some((c) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 1 && Math.abs(c.y - p.pos.y) < 1);
    const rs = report('KING', L, starts, goal, on, (sim, p) => { let k = 0; const t = { x: -39.1, z: -97 }; for (; k < 900 && !(p.pos.z > seal.max.z + 1 && Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < 3); k++) sim.step(inp({ yaw: Math.atan2(t.x - p.pos.x, t.z - p.pos.z), down: ['forward'] }), FIXED_DT); return k < 900 ? `then walks to the road PAST THE SEAL, at ${at(p.pos)} in ${(k * FIXED_DT).toFixed(1)} s` : `then W toward the road ends at ${at(p.pos)}`; });
    expect(rs.flatMap((r) => r.won).length, 'ways onto the shelf').toBe(0);
  }, 3_000_000);
  it.runIf(want('SHELF'))('SHELF: from the shelf past the King\'s seal, does he get down to the road beyond it', () => {
    const L = level(), hf = new Heightfield(L.terrain), seal = L.forts.flatMap((f) => f.seal ?? []).reduce((a, b) => (Math.hypot(b.min.x + 38, b.min.z + 101) < Math.hypot(a.min.x + 38, a.min.z + 101) ? b : a)), rows: string[] = [];
    // (round the landing place: the ground's heights and slopes, and what stands there)
    for (let z = -108; z <= -84; z += 2) rows.push(`z ${z}: ${Array.from({ length: 16 }, (_, i) => -46 + i * 2).map((x) => `${hf.height(x, z).toFixed(1)}${hf.slopeDeg(x, z) > 50 ? '^' : ''}`).join(' ')}`); console.log(`SHELF ground, x −46…−16 by 2 (^ too steep to stand):\n  ${rows.join('\n  ')}`);
    console.log(`SHELF solids: ${L.solids.filter((s) => s.box.max.x > -44 && s.box.min.x < -18 && s.box.max.z > -106 && s.box.min.z < -86 && s.box.max.y > 14).map((s) => `#${s.id} ${s.tag ?? s.material} x ${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} z ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)} top ${s.box.max.y.toFixed(1)}`).join(' | ')}`);
    // THE WHOLE WAY in one run: the parapet, the lift with Phase (the inputs the KING row found, commit 41bd1ad7's level), then W along
    // the shelf's own ground, north and round the mound, and off its west step onto the road beyond the seal
    const past = (p: Player) => p.motor.grounded && p.pos.z > seal.max.z + 7 && p.pos.y < 15 && p.pos.x > -46 && p.pos.x < -29.5;
    { const { sim, p } = rig(L, false), q = { x: midX(seal), y: 0, z: seal.max.z + 11 }; q.y = sim.physics.groundHeight(q.x, q.z, 18).y; expect(put(sim, p, q, 0) && past(p), `CONTROL: a body on the road beyond, at ${at(p.pos)}, is judged past`).toBe(true); const f = { x: midX(seal), y: 0, z: seal.min.z - 3 }; f.y = sim.physics.groundHeight(f.x, f.z, 14).y; put(sim, p, f, 0); expect(past(p), 'CONTROL: a body before the seal is not').toBe(false);
      put(sim, p, f, 0); for (let k = 0; k < 600; k++) sim.step(inp({ yaw: 0, down: ['forward', 'sprint'] }), FIXED_DT); console.log(`SHELF CONTROL: W + sprint at the shut seal from ${at(f)} ends at ${at(p.pos)}`); expect(past(p), 'CONTROL: the shut seal stops him on the road').toBe(false); }
    const g: Plan = { run: 2.17, sprint: true, dj: 27, dash: null, atk: [[4, 14], [15, 53]], kick: true, rhythm: 0, slide: false, turnAt: 36, turnBy: -0.01, phase: [4, 44], hangBack: true, dyaw: 0.03 }, way = [{ x: -23.6, z: -99 }, { x: -24, z: -95 }, { x: -26, z: -91 }, { x: -33, z: -89.5 }], got: string[] = []; let onto = 0; const N = 20;
    for (let r = 0; r < N; r++) { const { sim, p } = rig(L, true), j = r ? 1 : 0, dx = j * ((r % 5) - 2) * 0.05, dt = j * ((r % 3) - 1), h = { ...g, dj: g.dj! + dt, dyaw: g.dyaw + j * ((r % 4) - 1.5) * 0.01 }; if (!put(sim, p, { x: -24 + dx, y: 13.8, z: -127 }, 0)) continue; climbRun(sim, p, () => 0, () => h, new Map(), () => p.motor.grounded && p.pos.y > 16.3 && p.pos.z > -104, 1); const on = { ...p.pos }; if (!(p.motor.grounded && p.pos.y > 16.3 && p.pos.z > -104)) continue; onto++;
      let wi = 0, k = 0, jumps = 0, stall = 0, last = { ...p.pos }; const tr: string[] = []; for (; k < 1200 && !past(p); k++) { if (wi < way.length - 1 && Math.hypot(p.pos.x - way[wi].x, p.pos.z - way[wi].z) < 1) wi++; const d = Math.hypot(p.pos.x - last.x, p.pos.z - last.z); last = { ...p.pos }; stall = d < 0.02 ? stall + 1 : 0; const hop = stall > 15; if (hop) { stall = 0; jumps++; } if (k % 30 === 0) tr.push(at(p.pos)); sim.step(inp({ yaw: Math.atan2(way[wi].x - p.pos.x, way[wi].z - p.pos.z), down: ['forward', ...(p.vel.y > 0 ? (['jump'] as const) : [])], pressed: hop ? ['jump'] : [] }), FIXED_DT); }
      for (let q = 0; q < 60; q++) sim.step(emptyInput(), FIXED_DT); if (past(p)) got.push(`run ${r}${j ? ` (double jump ${h.dj}, start x ${(-24 + dx).toFixed(2)}, heading ${h.dyaw.toFixed(3)})` : ' (the exact inputs)'}: on the shelf at ${at(on)}, then W for ${(k * FIXED_DT).toFixed(1)} s with ${jumps} jumps → rests on the road beyond at ${at(p.pos)}`); if (r === 0) console.log(`SHELF PATH: ${tr.join(' ')} → ${at(p.pos)}`); }
    console.log(`SHELF WAY, Phase kit: of ${N} runs (the exact inputs, then small errors: ±1 tick, ±0.1 m, ±0.015 rad) ${onto} got onto the shelf, PAST THE SEAL ${got.length}${got.slice(0, 8).map((q) => `\n  PAST ${q}`).join('')}`);
    expect(got.length, 'runs past the King\'s shut seal').toBe(0);
  }, 3_000_000);
  it.runIf(want('POSTS'))('POSTS: nobody stands on the King\'s door or its posts', () => {
    const L = level(), hf = new Heightfield(L.terrain), S = L.solids.filter((s) => Math.abs(s.box.max.y - 18) < 0.15 && Math.hypot((s.box.min.x + s.box.max.x) / 2 + 38, (s.box.min.z + s.box.max.z) / 2 + 101) < 12); expect(S.length, 'the door and its posts, tops at 18.0').toBeGreaterThan(0); console.log(`POSTS targets: ${S.map((s) => `#${s.id} ${s.tag} x ${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} z ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)}`).join(' | ')}`);
    const goal = S.flatMap((s) => { const o: Vec3[] = []; for (let x = s.box.min.x; x <= s.box.max.x + 1e-9; x += 0.5) for (let z = s.box.min.z; z <= s.box.max.z + 1e-9; z += 0.5) o.push({ x, y: s.box.max.y, z }); return o; }), ids = new Set(S.map((s) => s.id)), starts = places(L, hf, -23.5, -118.5, 8, 11.5, 16); expect(starts.length).toBeGreaterThan(10);
    expect(report('POSTS', L, starts, goal, (p) => p.motor.grounded && ids.has(p.body.groundSolid?.id ?? -1)).flatMap((r) => r.won).length).toBe(0);
  }, 3_000_000);
  it.runIf(want('RONIN'))('RONIN: from beside his court nobody reaches the ground past his seal', () => {
    const L = level(), hf = new Heightfield(L.terrain); { const F = L.forts.map((f) => `${f.name}: seal ${(f.seal ?? []).map((b) => `(${b.min.x.toFixed(0)}…${b.max.x.toFixed(0)}, ${b.min.y.toFixed(0)}…${b.max.y.toFixed(0)}, ${b.min.z.toFixed(0)}…${b.max.z.toFixed(0)})`).join(' ')}`); console.log(`RONIN forts: ${F.join(' | ')}`); for (let z = 525; z <= 547; z += 2) console.log(`RONIN ground z ${z}, x -8…18 by 2: ${Array.from({ length: 14 }, (_, i) => -8 + 2 * i).map((x) => `${hf.height(x, z).toFixed(1)}${hf.slopeDeg(x, z) > 50 ? '^' : ''}`).join(' ')}`); console.log(`RONIN solids: ${L.solids.filter((q) => q.box.max.x > -8 && q.box.min.x < 18 && q.box.max.z > 527 && q.box.min.z < 545).slice(0, 40).map((q) => `#${q.id} ${q.tag ?? q.material} x ${q.box.min.x.toFixed(1)}…${q.box.max.x.toFixed(1)} z ${q.box.min.z.toFixed(1)}…${q.box.max.z.toFixed(1)} top ${q.box.max.y.toFixed(1)}`).join(' | ')}`); }
    const starts = places(L, hf, -1.5, 535.5, 6, 52, 60), goal: Vec3[] = []; expect(starts.some((q) => Math.abs(q.y - 55.6) < 0.7), 'he stands where the audit takes off').toBe(true);
    { const { sim, p } = rig(L, false); for (let x = 8; x <= 18; x += 1) for (let z = 529; z <= 542; z += 1) { const y = hf.height(x, z); if (y > 62 && hf.slopeDeg(x, z) <= 50 && put(sim, p, { x, y, z }, 0)) goal.push({ x, y, z }); } } expect(goal.some((c) => Math.hypot(c.x - 11.5, c.z - 535.5) < 2), 'the ground the audit named').toBe(true); console.log(`RONIN ground: ${span(goal)}`);
    expect(report('RONIN', L, starts, goal, (p) => p.motor.grounded && p.pos.y > 61.5 && goal.some((c) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < 1 && Math.abs(c.y - p.pos.y) < 1)).flatMap((r) => r.won).length).toBe(0);
  }, 3_000_000);
  it.runIf(want('WALLS'))('WALLS: the spin after a wall run or a wall kick, and the grab cap', () => {
    const flat = (walls: Box3[]): Level => { const L = makeTestLevel(); L.solids = walls.map((box, i) => ({ id: 1 + i, box, material: 'stone' }) as Solid); L.spawns.enemies = []; L.zones = []; L.rivers = []; L.forts = []; return L; };
    const hf = new Heightfield(flat([]).terrain); let o = { x: 0, z: 0 }, bd = Infinity; for (let x = -60; x <= 60; x += 6) for (let z = -60; z <= 60; z += 6) { let v = 0; for (let a = -16; a <= 16; a += 4) for (let b = -16; b <= 16; b += 4) v = Math.max(v, Math.abs(hf.height(x + a, z + b) - hf.height(x, z))); if (v < bd) { bd = v; o = { x, z }; } }
    const y = hf.height(o.x, o.z), W = (h: number) => box3(o.x - 10, y - 3, o.z + 2, o.x + 10, y + h, o.z + 9), W2 = (h: number) => box3(o.x - 10, y - 3, o.z - 8, o.x + 10, y + h, o.z - 1); expect(bd, 'the ground is flat').toBeLessThan(0.05);
    for (const [name, walls] of [['no wall', []], ['one wall 20 m high', [W(20)]], ['two facing walls 3 m apart, 20 m high', [W(20), W2(20)]]] as [string, Box3[]][]) for (const all of [false, true]) {
      const { sim, p } = rig(flat(walls), all); let sd = 99; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647), tops: { h: number; g: Plan; moves: string }[] = [], tally: Tally = new Map(), by = { swing: 0, wall: 0, both: 0 };
      for (let i = 0; i < TRIES * 2; i++) { const m = tops.length && i % 2 ? tops[Math.floor(rnd() * tops.length)] : null, g = m ? mutate(m.g, rnd, all) : plan(rnd, i, all); if (!put(sim, p, { x: o.x, y, z: o.z + (walls.length > 1 ? 0.5 : 0) }, 0)) throw new Error('no start'); const t: Tally = new Map(); let ran = false; const h = climbRun(sim, p, () => 0, () => g, t, () => { if ((p.motor.mode as string) === 'wallRun') ran = true; return false; }, 1); for (const [k, n] of t) tally.set(k, (tally.get(k) ?? 0) + n);
        const s = t.has('charged spin') || t.has('second swing'), w = ran || t.has('wall kick'); if (s && w) by.both = Math.max(by.both, h); else if (s) by.swing = Math.max(by.swing, h); else if (w) by.wall = Math.max(by.wall, h); if (tops.length < 10 || h > tops[tops.length - 1].h) { tops.push({ h, g, moves: `${[...t.keys()].join(' + ')}${ran ? ' + wall run' : ''}` }); tops.sort((a, b) => b.h - a.h); tops.length = Math.min(10, tops.length); } }
      console.log(`WALLS peak, ${name}, ${all ? 'every ability' : 'base kit'}: feet ${tops[0].h.toFixed(2)} m by ${tops[0].moves} ${sayPlan(tops[0].g)}; best with a swing and no wall move ${by.swing.toFixed(2)}, a wall move and no swing ${by.wall.toFixed(2)}, both ${by.both.toFixed(2)}; ${TRIES * 2} tries; ${counts(tally)}`); expect(tops[0].h).toBeGreaterThan(5.5); }
    for (const two of [false, true]) { const row: string[] = []; for (const h of [6, 6.5, 6.7, 6.8, 7, 7.5, 8, 8.5, 9, 10]) { const L = flat(two ? [W(h), W2(20)] : [W(h)]), goal = [-4, -2, 0, 2, 4].map((x) => ({ x: o.x + x, y: y + h, z: o.z + 2.4 })), r = lift(L, false, [{ x: o.x, y, z: o.z + 0.5 }, { x: o.x, y, z: o.z + 1.2 }, { x: o.x - 5, y, z: o.z }], goal, TRIES, (p) => p.motor.grounded && p.body.groundSolid?.id === 1 && p.pos.y > y + h - 0.1); row.push(`${h} m ${r.won.length}/${r.ran}${r.won.length ? '' : ` (${r.high.h.toFixed(2)} short)`}`); if (!r.won.length && h > 7) break; } console.log(`WALLS top stood on, ${two ? 'a second wall 3 m behind him' : 'one wall'}, base kit: ${row.join('; ')}`); }
  }, 3_000_000);
});
