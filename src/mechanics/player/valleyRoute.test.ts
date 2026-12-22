// A GIVEN ROUTE, LEG BY LEG, with the real player: World Terrain's calculation (60fac2dd, seed 1) goes round the cliff's west end by
// the hillside at the stair's south-west corner and the flat top of the west wall. Each leg starts from where he really stood at the
// end of the last one; it is walked first (W, Space where he stalls), then tried with the moves (half improving the nearest tries).
// Printed: each leg, how, tries, or how near he came. ROUTE='x,y,z;…' for another; TRIES a leg (default 1,500).
// CONTROL: the same driver takes him up the climb, foot to top, as a route of its own.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import type { Level } from '../../core/contract';
import { climbRun, mutate, plan, sayTally, type Plan, type Tally } from './forestMoves';
import { inp } from './testkit';
import { at, env, ground, MAP, put, rig, SEEDS, stands, valley, type Ground } from './valleyKit';

const TRIES = env.TRIES ? Number(env.TRIES) : 1500;
const ROUTE: Vec3[] = (env.ROUTE ?? '20,68,564;-12,63.8,550;-34,70.4,554;-50,76.6,560;-64,80.4,592;-64,80.7,626;-60,80.7,628;-46,78.5,660').split(';').map((q) => { const [x, y, z] = q.split(',').map(Number); return { x, y, z }; });
function follow(L: Level, G: Ground, all: boolean, way: Vec3[]): { legs: string[]; end: number } {
  const { sim, p } = rig(L, all), legs: string[] = [], hf = G.hf; let from: Vec3 = { ...way[0] }, sd = all ? 27 : 13; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
  if (!put(sim, p, hf, from.x, from.z)) return { legs: [`he does not stand at ${at(from)} (he is at ${at(p.pos)})`], end: 0 }; from = { ...p.pos };
  for (let i = 1; i < way.length; i++) {
    const w = way[i], there = () => stands(p) && Math.hypot(p.pos.x - w.x, p.pos.z - w.z) < 3.5 && Math.abs(p.pos.y - w.y) < 2.5, rest = () => { for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); return there(); }, turn = () => Math.atan2(w.x - p.pos.x, w.z - p.pos.z), again = () => { // (back to the very pose he rested in: on a slope his feet are on the uphill edge of his footprint, above the ground at his middle)
        const yaw = Math.atan2(w.x - from.x, w.z - from.z); p.respawn({ ...from, y: from.y + 0.02 }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw; for (let k = 0; k < 6; k++) sim.step(inp({ yaw }), FIXED_DT); return stands(p) && Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) < 0.4; };
    let how = '', near = Infinity, nearAt = from; const see = () => { const d = Math.hypot(p.pos.x - w.x, Math.max(0, w.y - p.pos.y), p.pos.z - w.z); if (d < near) { near = d; nearAt = { ...p.pos }; } };
    for (const run of [false, true]) { if (how || !again()) continue; let stall = 0, last = { ...p.pos }, hops = 0, k = 0; for (; k < 1200 && !there(); k++) { const d = Math.hypot(p.pos.x - last.x, p.pos.z - last.z); last = { ...p.pos }; stall = d < 0.02 ? stall + 1 : 0; const hop = stall > 12; if (hop) { stall = 0; hops++; } sim.step(inp({ yaw: turn(), down: ['forward', ...(run ? (['sprint'] as Action[]) : []), ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: hop ? ['jump'] : [] }), FIXED_DT); see(); } if (there() && rest()) how = `${run ? 'sprinting' : 'walking'}${hops ? `, ${hops} jump(s)` : ''}, ${(k * FIXED_DT).toFixed(1)} s`; }
    const tally: Tally = new Map(), top: { q: number; g: Plan }[] = []; let n = 0; for (; !how && n < TRIES; n++) { if (!again()) break; const g = top.length && n % 2 ? mutate(top[Math.floor(rnd() * top.length)].g, rnd, all) : plan(rnd, 0, all), a = near; near = Infinity; let got = false; climbRun(sim, p, turn, (s) => (s ? plan(rnd, 0, all) : g), tally, () => { see(); if (!there()) return false; got = rest(); return true; }, 4); const q = near; near = Math.min(a, q); if (got) how = `by ${[...new Set(tally.keys())].length ? 'the moves' : ''} on try ${n + 1}: ${JSON.stringify({ ...g, dyaw: +g.dyaw.toFixed(3) })}`; if (top.length < 10 || q < top[top.length - 1].q) { top.push({ q, g }); top.sort((x, y) => x.q - y.q); top.length = Math.min(10, top.length); } }
    if (!how) { legs.push(`leg ${i} ${at(from)} → ${at(w)}: ${n ? `NOT DONE in ${n} tries` : 'NOT TRIED (he cannot be put back where he stood)'}; nearest ${near.toFixed(1)} m, at ${at(nearAt)}; stages by move: ${sayTally(tally)}`); return { legs, end: i - 1 }; }
    legs.push(`leg ${i} ${at(from)} → ${at(p.pos)}: ${how}`); from = { ...p.pos };
  }
  return { legs, end: way.length - 1 };
}
describe('a given route with the real player', () => {
  for (const seed of SEEDS) it(`seed ${seed}: round the cliff's west end`, () => {
    const L = valley(seed), G = ground(L), c = follow(L, G, false, [{ x: MAP.climb.x, y: G.hf.height(MAP.climb.x, MAP.climb.z0 - 2), z: MAP.climb.z0 - 2 }, { x: MAP.climb.x, y: G.hf.height(MAP.climb.x, 668), z: 668 }, { x: MAP.climb.x, y: G.hf.height(MAP.climb.x, MAP.climb.z1 + 2), z: MAP.climb.z1 + 2 }]); console.log(`ROUTE CONTROL seed ${seed}: the climb: ${c.legs.join(' | ')}`); expect(c.end, 'CONTROL: the driver takes him up the climb').toBe(2);
    let whole = 0; const stuckLegs: string[] = []; for (const all of [true, false]) { const r = follow(L, G, all, ROUTE); if (r.end === ROUTE.length - 1) whole++; stuckLegs.push(...r.legs.filter((q) => q.includes('NOT TRIED'))); console.log(`ROUTE seed ${seed} ${all ? 'with Phase' : 'without Phase'}: ${r.end === ROUTE.length - 1 ? 'THE WHOLE WAY' : `as far as point ${r.end + 1} of ${ROUTE.length}`}\n  ${r.legs.join('\n  ')}`); }
    expect(stuckLegs, 'legs that were never tried').toEqual([]);
    expect(whole, 'kits that go round the cliff by this route').toBe(0);
  }, 2_400_000);
});
