// HOW FAR DOES HE REALLY GET? A search that grows with the real player: from START he owns all the ground he can walk to; from places
// all along its edge he tries the moves outward; wherever he comes to rest on new ground, that ground (and all he can walk to from it)
// is his too, and is launched from in the next round — until a round finds nothing new, or the rounds run out. Then: which GOALS does
// he own, and by which chain. First use: the autumn far bank (2026-12-22, for its owner): northwards past the Hollow Ronin?
//   START='x,z'  GOALS='name:x,z;…'  AREA='z0,z1'  FS=seed  ROUNDS  RUNS (tries a launch)  STEP (m between launches)  WALLX='x0,x1'
// Gates and seals shut, no enemies; kit: Berserk and Fire granted, no Phase; NOSPIN=1 leaves out the spin and air swipe.
// CONTROL: he must own ground that no walk from START reaches (else the search shows nothing), unless the first round truly finds none
// on a level with a 4 m block put beside him: that block must be stood on.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { createCombatKit } from '../combat';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { createPlayer, type Player } from './index';
import { at, env, ground, MAP, put, stands, swims, valley } from './valleyKit';
import type { Level } from '../../core/contract';

const num = (s: string) => s.split(',').map(Number), SEED = Number(env.FS ?? 1), START = num(env.START ?? '100,424') as [number, number], AREA = num(env.AREA ?? '250,600') as [number, number];
const GOALS = (env.GOALS ?? 'the terrace:46,478;behind the fort:46,535;the snow road:22,562;the high shelves:131,276').split(';').map((g) => { const [name, q] = g.split(':'), [x, z] = num(q); return { name, x, z }; });
/** PHASE=1: Phase too. HIGHSIDE=E: the high ground is x > the first number of HIGH, not x < it. */
const PH = env.PHASE === '1', EAST_SIDE = env.HIGHSIDE === 'E';
/** HIGH='xmax,ymin,z0,z1': also a goal — any footing beyond x < xmax above ymin between z0 and z1 */
const HIGH = env.HIGH ? num(env.HIGH) : null;
/** BAND='xmax,y0,y1': every rest on a face in this band is counted, however small the footing (a break half-way up a cliff) */
const BAND = env.BAND ? num(env.BAND) : null;
const ROUNDS = Number(env.ROUNDS ?? 6), TRY = Number(env.RUNS ?? 6), STEP = Number(env.STEP ?? 4);
function rigAt(L: Level): { sim: Sim; p: Player } { const k = createCombatKit(); for (const a of ['berserk', 'fire', ...(PH ? ['phase'] : [])] as ('berserk' | 'fire' | 'phase')[]) k.combat.ab.grant(a); const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 0, y: 300, z: 0 }, yaw: 0, combat: k.combat }); (p as unknown as { unstuck: () => boolean }).unstuck = () => false; sim.add(p); return { sim, p }; }
describe('how far the real player gets', () => {
  it(`seed ${SEED}: from (${START.join(', ')})`, () => {
    const L = valley(SEED), G = ground(L, ...AREA), { hf } = G, own = new Map<string, number>(), key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`, from = new Map<number, string>(), tally: Tally = new Map(); let sd = 101; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
    let start = START; if (!G.ok(...start)) { let d = Infinity, c = start; for (let x = START[0] - 6; x <= START[0] + 6; x++) for (let z = START[1] - 6; z <= START[1] + 6; z++) if (G.ok(x, z) && Math.hypot(x - START[0], z - START[1]) < d) { d = Math.hypot(x - START[0], z - START[1]); c = [x, z]; } start = c; } expect(G.ok(...start), 'he can stand at the start').toBe(true);
    const add = (x: number, z: number, id: number): number => { const F = G.flood([[Math.round(x), Math.round(z)]], (a, b) => own.has(key(a, b))); let n = 0; for (let a = MAP.x0; a <= MAP.x1; a++) for (let b = AREA[0]; b <= AREA[1]; b++) if (F.has(a, b) && !own.has(key(a, b))) { own.set(key(a, b), id); n++; } return n; };
    const n0 = add(...start, 0); from.set(0, 'walking'); console.log(`GROW seed ${SEED}: from (${start.join(', ')}) y ${hf.height(...start).toFixed(1)}: ${n0} m² by walking; goals: ${GOALS.map((g) => `${g.name} (${g.x}, ${hf.height(g.x, g.z).toFixed(1)}, ${g.z})${G.ok(g.x, g.z) ? '' : ' [no standing cell there: judged within 3 m]'}`).join('; ')}`); expect(n0).toBeGreaterThan(20);
    const has = (g: { x: number; z: number }): number | null => { for (let r = 0; r <= 3; r++) for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const v = own.get(key(g.x + a, g.z + b)); if (v !== undefined && G.ok(g.x + a, g.z + b)) return v; } return null; }; for (const g of GOALS) if (has(g) !== null) console.log(`  ${g.name}: WALKED TO`);
    { const s: Solid = { id: 990031, box: box3(start[0] - 2, hf.height(...start) - 2, start[1] + 2, start[0] + 2, hf.height(...start) + 4, start[1] + 5), material: 'stone', tag: 'audit-block' }, { sim, p } = rigAt({ ...L, solids: [...L.solids, s] }); let n = 0; for (let r = 0; r < 40; r++) { if (!put(sim, p, hf, ...start)) break; let on = false; climbRun(sim, p, () => 0, () => plan(rnd, r, PH), new Map(), () => (on = stands(p) && p.body.groundSolid?.id === s.id)); if (on) n++; } console.log(`GROW CONTROL: a 4 m block beside the start stood on in ${n} of 40`); expect(n, 'CONTROL').toBeGreaterThan(0); }
    const { sim, p } = rigAt(L); let id = 0, ran = 0, launched = new Set<string>(), swam = 0; const log: string[] = [], highs: number[] = [], bandAt: string[] = []; let inBand = 0, onBand = 0;
    for (let round = 1; round <= ROUNDS; round++) { let fresh = 0, m2 = 0; const edge: [number, number, number][] = [];
      for (const k of own.keys()) { const [x, z] = num(k); if (launched.has(k) || (x + z * 2) % STEP) continue; for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) if (!own.has(key(x + dx, z + dz))) { edge.push([x, z, Math.atan2(dx, dz)]); } }
      for (const [x, z, yaw] of edge) { launched.add(key(x, z)); for (let r = 0; r < TRY; r++) { const yw = yaw + (rnd() - 0.5) * 1.6, back = r % 3 === 0 ? 0 : 3 + rnd() * 7, sx = Math.round(x - Math.sin(yw) * back), sz = Math.round(z - Math.cos(yw) * back), use = own.has(key(sx, sz)) ? [sx, sz] : [x, z]; if (!put(sim, p, hf, use[0], use[1], yw)) continue; ran++; let hit = ''; climbRun(sim, p, () => yw, () => plan(rnd, r, PH), tally, () => { if (swims(p)) { swam++; return false; } if (BAND && p.pos.x < BAND[0] && p.pos.y > BAND[1] && p.pos.y < BAND[2]) { inBand++; if (stands(p)) { onBand++; if (onBand % 20 === 1 && bandAt.length < 12) bandAt.push(`${at(p.pos)} from (${use[0]}, ${use[1]})`); } } if (!stands(p) || !G.ok(p.pos.x, p.pos.z) || own.has(key(p.pos.x, p.pos.z))) return false; hit = key(p.pos.x, p.pos.z); return true; });
          if (hit) { const y = p.pos.y, q = { ...p.pos }; if (Math.abs(sim.physics.groundHeight(q.x, q.z, y + 0.3).y - y) > 0.6) continue; const n = add(q.x, q.z, ++id); from.set(id, `${at(q)} [${n} m²] from (${use[0]}, ${hf.height(use[0], use[1]).toFixed(1)}, ${use[1]}) on ${own.get(key(use[0], use[1]))}`); if (HIGH && (EAST_SIDE ? q.x > HIGH[0] : q.x < HIGH[0]) && q.y > HIGH[1] && q.z > HIGH[2] && q.z < HIGH[3]) highs.push(id); fresh++; m2 += n; if (n > 25) log.push(`#${id} ${from.get(id)}`); } } }
      const zs = [...own.keys()].map((k) => num(k)[1]); console.log(`GROW round ${round}: ${edge.length} launches, ${ran} tries so far; new places ${fresh}, ${m2} m²; he owns ${own.size} m², z ${Math.min(...zs)}…${Math.max(...zs)}; goals owned: ${GOALS.filter((g) => has(g) !== null).map((g) => g.name).join(', ') || 'none'}`); if (HIGH) console.log(`  footings on the HIGH ground: ${highs.length}`); if (!fresh || highs.length > 5 || (!HIGH && GOALS.every((g) => has(g) !== null))) break; }
    const chain = (v: number): string => { const o: string[] = []; for (let k = v, n = 0; k > 0 && n < 40; n++) { o.push(`#${k} ${from.get(k)}`); k = Number(/on (\d+)$/.exec(from.get(k)!)![1]); } return o.reverse().join('\n     '); };
    console.log(`GROW ANSWER seed ${SEED}, ${PH ? 'every ability' : 'no Phase'}: his highest ground ${Math.max(...[...own.keys()].map((k) => { const [x, z] = num(k); return hf.height(x, z); })).toFixed(1)} m; ${ran} tries, swimming in ${swam} ticks; moves: ${sayTally(tally)}\n  ${GOALS.map((g) => { const v = has(g); return v === null ? `${g.name}: NOT REACHED` : v === 0 ? `${g.name}: walked to` : `${g.name}: REACHED by\n     ${chain(v)}`; }).join('\n  ')}${BAND ? `\n  THE BAND (x < ${BAND[0]}, y ${BAND[1]}…${BAND[2]}): ${inBand} ticks passing through it, ${onBand} of them on his feet${bandAt.length ? `: ${bandAt.join('; ')}` : ''}` : ''}${HIGH ? `\n  THE HIGH GROUND (x < ${HIGH[0]}, y > ${HIGH[1]}): ${highs.length ? `REACHED ${highs.length} times, by\n     ${highs.slice(0, 4).map(chain).join('\n   and by\n     ')}` : 'NOT REACHED'}` : ''}\n  larger new grounds:\n  ${log.slice(0, 40).join('\n  ')}`); expect(ran).toBeGreaterThan(200);
  }, 3_400_000);
});
