// THE VALLEY's EAST WALL, with the real player: its top is standable (about 75 m on seed 1) and runs up to the cliff, and no walk
// reaches it. (1) From that top: does he get onto the high side? (2) Does he get onto that top: from the low ground below it, and
// from the high places round the old fall that he does reach by hopping? Every resting place is counted by where it is.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { inp } from './testkit';
import { at, ground, MAP, put, rig, RUNS, SEEDS, stands, valley } from './valleyKit';

describe('the valley\'s east wall', () => {
  for (const seed of SEEDS) it(`seed ${seed}: its top`, () => {
    const L = valley(seed), G = ground(L), { hf } = G, K = G.climb, block = (x: number, z: number) => z === MAP.cliffZ && x >= K.x0 - 1 && x <= K.x1 + 1;
    const low = G.flood([[MAP.start.x, MAP.start.z]], block), high = G.flood([[MAP.climb.x, MAP.climb.z1 + 2]], block); expect(low.n).toBeGreaterThan(2000); expect(high.n).toBeGreaterThan(500);
    // the top: all standable ground east of x 108 and south of the cliff that is on neither side
    const top: [number, number][] = []; for (let x = 108; x <= MAP.x1; x++) for (let z = 544; z < MAP.cliffZ + 2; z++) if (G.ok(x, z) && !low.has(x, z) && !high.has(x, z)) top.push([x, z]);
    if (!top.length) console.log(`EAST seed ${seed}: no standable ground on the east wall (the shelf is gone)`);
    const T = G.flood(top, block), xs = top.map((q) => q[0]), hs = top.map(([x, z]) => hf.height(x, z));
    if (top.length) console.log(`EAST seed ${seed}: the top: ${top.length} m², x ${Math.min(...xs)}…${Math.max(...xs)}, z ${Math.min(...top.map((q) => q[1]))}…${Math.max(...top.map((q) => q[1]))}, y ${Math.min(...hs).toFixed(1)}…${Math.max(...hs).toFixed(1)}; joined to the high side on foot: ${T.has(MAP.climb.x, MAP.climb.z1 + 2) ? 'YES' : 'no'}, to the low side: ${T.has(MAP.start.x, MAP.start.z) ? 'YES' : 'no'}`);
    const rows: string[] = []; for (let z = 548; z < 658; z += 6) { let e = 200, inner = NaN; for (const [x, q] of top) if (q === z && x < e) { e = x; inner = hf.height(x, z); } if (e === 200) { let x = MAP.x1; while (x > 84 && !low.has(x, z)) x--; const y = hf.height(x, z), o: string[] = []; for (let q = 2; q <= 30; q += 4) o.push(`+${q} m: ${(hf.height(x + q, z) - y).toFixed(1)} up, ${hf.slopeDeg(x + q, z).toFixed(0)}°`); rows.push(`z ${z}: foot x ${x} y ${y.toFixed(1)}; ${o.join('; ')}`); continue; } let x = e; while (x > 84 && !low.has(x, z)) x--; rows.push(`z ${z}: edge x ${e} y ${inner.toFixed(1)}, low ground x ${x} y ${hf.height(x, z).toFixed(1)}: ${(inner - hf.height(x, z)).toFixed(1)} m over ${e - x} m`); } console.log(`EAST seed ${seed} the wall in section:\n  ${rows.join('\n  ')}`);
    const from = (cells: [number, number][], step: number, yaws: number[], name: string) => cells.filter(([x, z]) => (x + z * 3) % step === 0).flatMap(([x, z]) => yaws.map((yaw) => ({ x, z, yaw, name })));
    const under: [number, number][] = [], south: [number, number][] = []; for (let x = 84; x <= MAP.x1; x++) for (let z = 540; z < MAP.cliffZ; z++) if (low.has(x, z) && !low.has(x + 7, z)) under.push([x, z]); for (let x = 50; x <= 130; x++) for (let z = 534; z <= 548; z++) if (G.ok(x, z) && !low.has(x, z) && !T.has(x, z)) south.push([x, z]);
    const sets = [from(top, 7, [0, -0.6, -1.2], 'the top'), from(under, 4, [Math.PI / 2, 0.8, 2.3], 'under the wall'), from(south, 5, [Math.PI / 2, 0.8, 0], 'the south end\'s high places')];
    for (const s of sets) console.log(`EAST seed ${seed}: ${s.length} launches from ${s[0]?.name}`); if (top.length > 50) expect(sets[0].length).toBeGreaterThan(20); expect(sets[1].length).toBeGreaterThan(20);
    const crossed: string[] = [], upTop: string[] = [];
    for (const all of [false, true]) for (const set of sets) { if (!set.length) continue; const { sim, p } = rig(L, all), tally: Tally = new Map(), rest = new Map<string, number>(); let best = 0, bestAt = '', slope = 0, slopeAt = ''; let sd = all ? 83 : 29, ran = 0, held = 0, up = 0, tops = 0; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647), isTop = set[0].name === 'the top';
      for (const q of set) for (let r = 0; r < RUNS; r++) { if (!put(sim, p, hf, q.x, q.z, q.yaw)) break; if (r === 0) held++; ran++; let end = ''; const y0 = p.pos.y; let on = 0; const see = () => { if (p.pos.x > 104 && p.pos.y - y0 > best) { best = p.pos.y - y0; bestAt = `${at(p.pos)} from (${q.x}, ${q.z})`; } on = p.motor.grounded && hf.slopeDeg(p.pos.x, p.pos.z) > 45 && p.pos.y - y0 > 5 ? on + 1 : 0; if (on > slope) { slope = on; slopeAt = at(p.pos); } if (!stands(p)) return false; if (high.has(p.pos.x, p.pos.z)) end = 'HIGH'; else if (!isTop && T.has(p.pos.x, p.pos.z) && p.pos.x >= 108) end = 'TOP'; return !!end; };
        climbRun(sim, p, () => q.yaw, () => plan(rnd, r, all), tally, see);
        // THE SCRAMBLE: wherever he is now, four seconds of forward + sprint, a jump every 12 ticks (every other try: none), into the face
        for (let k = 0; k < 240 && !end; k++) { const j = r % 2 === 0 && k % 12 === 0; sim.step(inp({ yaw: q.yaw, down: ['forward', 'sprint', ...(j || p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: j ? ['jump'] : [] }), FIXED_DT); see(); }
        const say = `${at(p.pos)} from ${q.name} (${q.x}, ${q.z}) yaw ${q.yaw.toFixed(1)}, ${all ? 'every ability' : 'base kit'}`; if (end === 'HIGH') { up++; crossed.push(say); } else if (end === 'TOP') { tops++; upTop.push(say); } else if (stands(p) && !low.has(p.pos.x, p.pos.z)) { const k = `(${Math.round(p.pos.x / 8) * 8}, ${Math.round(p.pos.y / 4) * 4}, ${Math.round(p.pos.z / 8) * 8})`; rest.set(k, (rest.get(k) ?? 0) + 1); } }
      console.log(`EAST seed ${seed} ${all ? 'every ability' : 'base kit'}, from ${set[0].name}: ${held} of ${set.length} launches held, ${ran} runs: onto the HIGH side ${up}${isTop ? '' : `, onto the east wall's TOP ${tops}`}; highest feet over his start ${best.toFixed(1)} m (${bestAt}); longest on ground over 45°, 5 m or more up: ${(slope / 60).toFixed(1)} s ${slopeAt}; other resting places off the low ground: ${[...rest].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}; moves: ${sayTally(tally)}`); expect(held).toBeGreaterThan(set.length / 3); }
    console.log(`EAST ANSWER seed ${seed}: onto the high side ${crossed.length}, onto the wall's top ${upTop.length}${[...crossed.slice(0, 10).map((q) => `\n  HIGH ${q}`), ...upTop.slice(0, 16).map((q) => `\n  TOP ${q}`)].join('')}`);
  }, 3_000_000);
});
