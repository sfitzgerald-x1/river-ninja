// ROUND THE HOLLOW RONIN's FORT ON THE OUTSIDE, journey seed 100, with the real player (the Lead and World Construction, 2026-12-22):
// the reach model gets past his shut seal without passing him. Kit: Berserk and Fire, no Phase (he gives it), the air spin and swipe
// without their lift (rn/combat-air-float). CHAIN: the route as a whole, each leg from where he really stood. HOPS: every hop on its own, from the
// model's own footing, so that a hop that stops the chain does not hide the ones after it. ROUTE='x,y,z;…' FS=seed for another.
// Printed; asserted: the seal is there and shut, he stands at the start, no hop goes untried, and he does not end past the seal.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { closedLevel } from '../../poc/world/motorAttempts';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat';
import { climbRun, mutate, plan, sayTally, type Plan, type Tally } from './forestMoves';
import { createPlayer, type Player } from './index';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const SEED = Number(env.FS ?? 100), TRIES = Number(env.TRIES ?? 1500);
const ROUTE: Vec3[] = (env.ROUTE ?? '9.5,46.9,408.5;0.5,48.5,420.5;-2.5,75.5,420.5;17.5,63,450.5;8.5,64.5,472.5;32.5,65.1,469.5;44,64,489.1;66.5,65.5,497.5;66.5,65.5,523.5;70.5,62.7,552.5').split(';').map((q) => { const [x, y, z] = q.split(',').map(Number); return { x, y, z }; });
const at = (q: Vec3): string => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const stands = (p: Player): boolean => p.motor.grounded && (p.motor.mode as string) !== 'swim' && !(p.motor as unknown as { skimming?: boolean }).skimming;
interface Leg { ok: boolean; say: string; to: Vec3; north: Vec3 }
function rig(L: Level): { sim: Sim; p: Player } { const k = createCombatKit(); for (const a of ['berserk', 'fire'] as const) k.combat.ab.grant(a); const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 200, z: 0 }, yaw: 0, combat: k.combat }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p }; }
function pose(sim: Sim, p: Player, q: Vec3, yaw: number): boolean { p.respawn({ ...q, y: q.y + 0.02 }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw; for (let k = 0; k < 6; k++) sim.step(inp({ yaw }), FIXED_DT); return stands(p) && Math.hypot(p.pos.x - q.x, p.pos.y - q.y, p.pos.z - q.z) < 0.6; }
/** the nearest place within 2 m of the model's point where he really stands, or null */
function footing(sim: Sim, p: Player, q: Vec3): Vec3 | null { for (let r = 0; r <= 2; r += 0.5) for (let a = 0; a < (r ? 8 : 1); a++) { const x = q.x + Math.sin((a * Math.PI) / 4) * r, z = q.z + Math.cos((a * Math.PI) / 4) * r, y = sim.physics.groundHeight(x, z, q.y + 1.2).y; if (Math.abs(y - q.y) < 2 && pose(sim, p, { x, y, z }, 0)) return { ...p.pos }; } return null; }
function leg(sim: Sim, p: Player, from: Vec3, w: Vec3, sd0: number): Leg {
  let sd = sd0; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647), yaw0 = Math.atan2(w.x - from.x, w.z - from.z), turn = () => Math.atan2(w.x - p.pos.x, w.z - p.pos.z);
  const there = () => stands(p) && Math.hypot(p.pos.x - w.x, p.pos.z - w.z) < 3.5 && Math.abs(p.pos.y - w.y) < 2.5, rest = () => { for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); return there(); };
  let how = '', near = Infinity, nearAt = from, north = { ...from }; const see = () => { const d = Math.hypot(p.pos.x - w.x, Math.max(0, w.y - p.pos.y), p.pos.z - w.z); if (d < near) { near = d; nearAt = { ...p.pos }; } if (stands(p) && p.pos.z > north.z) north = { ...p.pos }; };
  for (const run of [false, true]) { if (how || !pose(sim, p, from, yaw0)) continue; let stall = 0, hops = 0, k = 0, last = { ...p.pos }; for (; k < 2400 && !there(); k++) { const d = Math.hypot(p.pos.x - last.x, p.pos.y - last.y, p.pos.z - last.z); last = { ...p.pos }; stall = d < 0.02 ? stall + 1 : 0; const hop = stall > 12; if (hop) { stall = 0; hops++; } sim.step(inp({ yaw: turn(), down: ['forward', ...(run ? (['sprint'] as Action[]) : []), ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: hop ? ['jump'] : [] }), FIXED_DT); see(); } if (there() && rest()) how = `${run ? 'sprinting' : 'walking'}${hops ? `, ${hops} jump(s)` : ''}, ${(k * FIXED_DT).toFixed(1)} s`; }
  let landed: Vec3 = { ...p.pos }; // (where he really came to rest: the spots below are tried on the same body, and lose it)
  // SPREAD=m: each try starts from another place he can stand on at this height within so many metres (a whole roof, not one spot)
  const spots: Vec3[] = [from]; if (env.SPREAD) { const R = Number(env.SPREAD); for (let dx = -R; dx <= R; dx += 0.5) for (let dz = -R; dz <= R; dz += 0.5) { const x = from.x + dx, z = from.z + dz, y = sim.physics.groundHeight(x, z, from.y + 1.6).y; if (Math.hypot(dx, dz) <= R && Math.abs(y - from.y) < 1.5 && pose(sim, p, { x, y, z }, yaw0)) spots.push({ ...p.pos }); } console.log(`SPREAD ${at(from)}: ${spots.length} places to start from, x ${Math.min(...spots.map((q) => q.x)).toFixed(1)}…${Math.max(...spots.map((q) => q.x)).toFixed(1)}, z ${Math.min(...spots.map((q) => q.z)).toFixed(1)}…${Math.max(...spots.map((q) => q.z)).toFixed(1)}, y ${Math.min(...spots.map((q) => q.y)).toFixed(1)}…${Math.max(...spots.map((q) => q.y)).toFixed(1)}`); }
  const tally: Tally = new Map(), top: { q: number; g: Plan; at: Vec3 }[] = []; let n = 0;
  for (; !how && n < TRIES; n++) { const t0 = top.length && n % 2 ? top[Math.floor(rnd() * top.length)] : null, s0 = t0 && rnd() < 0.7 ? t0.at : spots[Math.floor(rnd() * spots.length)]; if (!pose(sim, p, s0, Math.atan2(w.x - s0.x, w.z - s0.z))) { if (spots.length === 1) break; continue; } const g = t0 ? mutate(t0.g, rnd, false) : plan(rnd, 0, false), a = near; near = Infinity; let got = false; const via: string[] = []; let was = ''; climbRun(sim, p, turn, (s) => (s ? plan(rnd, 0, false) : g), tally, () => { see(); const m = `${p.motor.mode}${p.motor.grounded ? ' on his feet' : ''}`; if (m !== was) { was = m; if (via.length < 24) via.push(`${m} ${at(p.pos)}`); } if (!there()) return false; got = rest(); landed = { ...p.pos }; return true; }, 4); const q = near; near = Math.min(a, q); if (got) how = `with moves on try ${n + 1} from ${at(s0)}, at rest at ${at(landed)} on ${p.body.groundSolid ? `#${p.body.groundSolid.id} ${p.body.groundSolid.tag ?? p.body.groundSolid.material}` : 'the ground'}, by way of ${via.join(' > ')}: ${JSON.stringify({ ...g, dyaw: +g.dyaw.toFixed(3) })}`; if (top.length < 10 || q < top[top.length - 1].q) { top.push({ q, g, at: s0 }); top.sort((x, y) => x.q - y.q); top.length = Math.min(10, top.length); } }
  const head = `${at(from)} → ${at(w)} (${Math.hypot(w.x - from.x, w.z - from.z).toFixed(1)} m, ${(w.y - from.y).toFixed(1)} up)`;
  return how ? { ok: true, say: `${head}: DONE, ${how}`, to: landed, north } : { ok: false, say: `${head}: ${n ? `not done in ${n} tries` : 'NOT TRIED'}; nearest ${near.toFixed(1)} m at ${at(nearAt)}${top[0] ? ` from ${at(top[0].at)} by ${JSON.stringify(top[0].g)}` : ''}; furthest north he stood ${at(north)}; stages by move: ${sayTally(tally)}`, to: { ...p.pos }, north };
}
describe('round the outside of the Ronin\'s fort', () => {
  it(`seed ${SEED}: the reach model's way past his seal`, () => {
    const L = closedLevel(buildJourney(SEED)), end = ROUTE[ROUTE.length - 1], seals = L.solids.filter((s) => s.tag === 'seal'), seal = seals.reduce((a, b) => { const d = (s: typeof a) => Math.hypot((s.box.min.x + s.box.max.x) / 2 - end.x, (s.box.min.z + s.box.max.z) / 2 - end.z); return d(b) < d(a) ? b : a; });
    console.log(`ROUND seed ${SEED}: the nearest shut seal x ${seal.box.min.x.toFixed(1)}…${seal.box.max.x.toFixed(1)} y ${seal.box.min.y.toFixed(1)}…${seal.box.max.y.toFixed(1)} z ${seal.box.min.z.toFixed(1)}…${seal.box.max.z.toFixed(1)}; forts: ${L.forts.map((f) => f.name).join(', ')}`); expect(seals.length, 'the seals are shut').toBeGreaterThan(0);
    const { sim, p } = rig(L), feet = ROUTE.map((q) => footing(sim, p, q));
    console.log(`ROUND footings:\n  ${ROUTE.map((q, i) => { const f = feet[i]; const g = f ? sim.physics.groundHeight(f.x, f.z, f.y + 0.3) : null; return `${i + 1} ${at(q)}: ${f ? `stands at ${at(f)} on ${g?.solid ? `#${g.solid.id} ${g.solid.tag ?? g.solid.material}${g.solid.climbable ? ' (climbable)' : ''}` : 'the ground'}` : 'HE DOES NOT STAND THERE'}`; }).join('\n  ')}`); expect(feet[0], 'he stands at the start').not.toBeNull();
    // the ground under each link, metre by metre (what he could stand on there: terrain or a solid's top), and the widest gap in it: ground more
    // than 3 m under the lower of the two ends
    console.log(`ROUND PROFILE:\n  ${ROUTE.slice(1).map((b, k) => { const a = ROUTE[k], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)), ys: number[] = []; for (let j = 0; j <= n; j++) ys.push(sim.physics.groundHeight(a.x + ((b.x - a.x) * j) / n, a.z + ((b.z - a.z) * j) / n, Math.max(a.y, b.y) + 1.2).y); let gap = 0, run = 0, at0 = 0, g0 = 0; const low = Math.min(a.y, b.y) - 3; ys.forEach((y, j) => { if (y < low) { if (!run) g0 = j; run++; if (run > gap) { gap = run; at0 = g0; } } else run = 0; }); return `link ${k + 1}: ${ys.map((y) => y.toFixed(0)).join(' ')}; ${gap ? `widest gap about ${gap} m, starting ${at0} m from the take-off` : 'no gap: ground all the way'}`; }).join('\n  ')}`);
    let from = feet[0]!, i = 1; const chain: string[] = []; for (; i < ROUTE.length; i++) { const r = leg(sim, p, from, ROUTE[i], 13 + i); chain.push(`leg ${i} ${r.say}`); if (!r.ok) break; from = r.to; }
    console.log(`ROUND CHAIN seed ${SEED}: ${i === ROUTE.length ? 'THE WHOLE WAY' : `as far as point ${i} of ${ROUTE.length}`}\n  ${chain.join('\n  ')}`);
    const hops: string[] = []; let untried = 0; for (let k = 1; k < ROUTE.length; k++) { const f = feet[k - 1]; if (!f) { hops.push(`hop ${k}: no footing at the model's point ${k}`); continue; } const r = leg(sim, p, f, ROUTE[k], 71 + k); if (r.say.includes('NOT TRIED')) untried++; hops.push(`hop ${k} ${r.say}`); }
    console.log(`ROUND HOPS seed ${SEED}, each from the model's own footing:\n  ${hops.join('\n  ')}`); expect(untried, 'hops that were never tried').toBe(0);
    expect(i, 'the chain does not go the whole way').toBeLessThan(ROUTE.length);
  }, 3_000_000);
});
