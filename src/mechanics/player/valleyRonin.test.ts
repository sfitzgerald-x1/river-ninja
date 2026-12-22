// (2) CAN HE GET ROUND THE RONIN? Up the lower river past the old fall (z 538), now the east wall is gone. The Ronin's gates are
// shut (`valley`), so any way from the river's lower reach onto ground north of z 545 that is joined to the valley's low side is a way
// round him. First WALKING (the shut gates stand in it); then the MOVES: from every 3 m of ground just south of the old fall,
// east bank and west, heading north; and swimming up the river at it. He is ROUND when he rests 1 s on the valley's own ground.
// CONTROL: the same judge must say "round" of a body put on the valley's side of the shoulder.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { inp } from './testkit';
import { at, ground, MAP, put, rig, RUNS, SEEDS, stands, swims, valley } from './valleyKit';

describe('the way round the Ronin', () => {
  for (const seed of SEEDS) it(`seed ${seed}: from the lower river nobody reaches the valley past the old fall`, () => {
    const L = valley(seed), G = ground(L, 380, 720), { hf } = G, F = MAP.oldFallZ, t0 = performance.now(), hp = (L.paths ?? []).find((q) => q.id === 'hairpin-1'); expect(hp, 'the level\'s hairpin-1 path').toBeTruthy();
    const h0 = hp!.points[Math.floor(hp!.points.length / 2)], lower = G.flood([[h0.x, h0.z]]), val = G.flood([[MAP.start.x, MAP.start.z]], (_x, z) => z < 545);
    expect(val.n, 'the valley\'s own ground').toBeGreaterThan(2000); expect(lower.n, 'the ground of leg 3').toBeGreaterThan(300);
    const joined = lower.has(MAP.start.x, MAP.start.z); console.log(`RONIN WALK seed ${seed}: leg 3's ground ${lower.n} cells, the valley's ${val.n}; joined with his gates shut: ${joined ? `YES — ${lower.path(MAP.start.x, MAP.start.z)}` : 'no'}`);
    const round = (x: number, z: number) => z > 545 && val.has(x, z), places: [number, number][] = [];
    // launches: on every 3 m of x east of the great stair, the leg-3 ground (or water) nearest the old fall from the south
    for (let x = MAP.start.x + 16; x <= MAP.x1; x += 3) for (let z = F + 6, n = 0; z > F - 36 && n < 2; z--) if (lower.has(x, z)) { places.push([x, z]); n++; z -= 7; }
    // (and the hillside WEST of the river, which no walk from the hairpin reaches but a hop may: every 4 m he can stand on, x 38 … 80)
    for (let x = MAP.start.x + 16; x <= 80; x += 4) for (let z = F - 38; z <= F - 2; z += 4) if (G.ok(x, z) && !val.has(x, z) && !places.some(([a, b]) => Math.hypot(a - x, b - z) < 3)) places.push([x, z]);
    console.log(`RONIN LAUNCHES seed ${seed}: ${places.map(([x, z]) => `(${x}, ${hf.height(x, z).toFixed(0)}, ${z})`).join(' ')}`); expect(places.length, 'ground to try from').toBeGreaterThan(3);
    const got: string[] = [];
    for (const all of [false, true]) {
      const { sim, p } = rig(L, all), tally: Tally = new Map(); let sd = all ? 41 : 23, ran = 0, best = 0, north = -Infinity; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
      { let c: [number, number] | null = null; for (let x = MAP.x1; x > 40 && !c; x--) for (let z = 548; z < 580 && !c; z++) if (val.has(x, z)) c = [x, z]; expect(c, 'valley ground beyond the old fall').toBeTruthy(); expect(put(sim, p, hf, ...c!) && stands(p) && round(p.pos.x, p.pos.z), 'CONTROL: a body on the valley\'s side is judged round').toBe(true); }
      for (const [x, z] of places) for (const turn of [0, 0.5, -0.5]) for (let r = 0; r < RUNS; r++) { if (!put(sim, p, hf, x, z, turn)) break; if (swims(p)) break; ran++; const was = new Map(tally); let end = false;
        best = Math.max(best, climbRun(sim, p, () => turn, () => plan(rnd, r + ran, all), tally, () => { north = Math.max(north, p.pos.z); if (!stands(p) || !round(p.pos.x, p.pos.z)) return false; for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); end = stands(p) && round(p.pos.x, p.pos.z); return true; }));
        if (end) got.push(`${at(p.pos)} from (${x}, ${z}) heading ${turn}, ${all ? 'every ability' : 'base kit'}, by ${[...tally].filter(([m, c]) => c > (was.get(m) ?? 0)).map(([m]) => m).join(' + ')}`); }
      // the river: 60 s seekers from the lower reach, up the water and out on either bank north of the old fall
      const wx = (z: number, lo = 60): number | null => { for (let d = 0; d < 40; d++) for (const x of [80 - d, 80 + d]) if (x > lo) { const w = sim.physics.waterAt(x, z); if (w && w.depth > 0.5) return x; } return null; }; let swam = 0, swamNorth = -Infinity; const dry = new Set<string>();
      for (const zs of [F - 30, F - 16, F - 8, F - 3]) for (const dx of [-5, 0, 5]) for (const per of [10, 24, 90]) for (const out of [-12, 0, 14]) { const x = wx(zs); if (x === null || !put(sim, p, hf, x + dx, zs)) continue; if (!swims(p)) { dry.add(`(${x + dx}, ${p.pos.y.toFixed(1)}, ${zs})`); continue; } swam++; // (a swim starts IN the water: the shelf at (75, 522) once passed for the river)
        const way: [number, number][] = [[(wx(F) ?? x) + dx, F], [(wx(F + 12) ?? x) + dx, F + 12], [(wx(F + 22) ?? x) + out, F + 24], [(wx(F + 40) ?? x) + out, F + 40]]; let wi = 0;
        for (let k = 0; k < 2400; k++) { const w = way[wi]; if (wi < way.length - 1 && p.pos.z > w[1] - 1.5) wi++; const pr: Action[] = k % per === 0 ? ['jump'] : k % 75 === 40 ? ['dodge'] : all && k % 60 === 30 ? ['ability3'] : []; sim.step(inp({ yaw: Math.atan2(way[wi][0] - p.pos.x, way[wi][1] - p.pos.z) + (rnd() - 0.5) * 0.3, down: ['forward', 'sprint', ...(p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT); swamNorth = Math.max(swamNorth, p.pos.z); if (stands(p) && round(p.pos.x, p.pos.z)) { got.push(`${at(p.pos)} up the river from (${(x + dx).toFixed(0)}, ${zs}), a jump every ${per} ticks + dash${all ? ' + Phase' : ''}, ${all ? 'every ability' : 'base kit'}, ${(k * FIXED_DT).toFixed(0)} s`); break; } } }
      console.log(`RONIN MOVES seed ${seed} ${all ? 'every ability' : 'base kit'}: ${ran} runs from ${places.length} places (highest rise ${best.toFixed(1)} m, farthest north z ${north.toFixed(0)}), ${swam} swims (starts refused because he stood on dry ground: ${[...dry].join(' ') || 'none'}; farthest north z ${swamNorth.toFixed(0)}); so far ROUND ${got.length}; stages that pressed each move: ${sayTally(tally)}`);
      expect(ran + swam).toBeGreaterThan(60); expect(swam, 'swims up the river').toBeGreaterThan(10);
    }
    console.log(`ANSWER 2 seed ${seed}: on foot ${joined ? 'YES' : 'no'}, ROUND ${got.length}; ${((performance.now() - t0) / 1000).toFixed(0)} s${got.slice(0, 25).map((s) => `\n  ROUND ${s}`).join('')}`);
    expect(joined, 'joined on foot past his shut gates').toBe(false); expect(got).toEqual([]);
  }, 2_400_000);
});
