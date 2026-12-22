// THE OTHER WAYS ROUND THE VALLEY, for the forest owner's list (458fcf08), with the real player:
//  RIMS   from the outermost ground he can walk to, every 4 m round both sides of the valley, heading out: does he rest on ground
//         that no walk from the start or the climb's top reaches? Each such place, and whether he can walk on from it.
//  WATER  every place on the banks: running (sprint + a jump at the edge) onto and over the river at every 4 m, both ways: does he
//         come out on the OTHER bank dry-footed (the 1.6 s water run), does he swim out, where; and does any of it cross the cliff.
//  THIN   every solid in the valley under 3.5 m in its narrower side and over 1.5 m high (Phase's step is 3.3 m): listed, and Phase
//         pressed at each from both sides: did he end up beyond it? (what it bars, if anything, is for the reader: names and places)
// Printed as lists; asserted: that each part ran, and that nothing took him from the low side to the high side.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { inp } from './testkit';
import { at, env, ground, MAP, put, rig, RUNS, SEEDS, stands, swims, valley } from './valleyKit';

/** where the trail coder's map v3 puts them (paper, not built): blue 2, blue 3, camp 3 */
const POSTS: [string, number, number][] = [['blue 2', 66, 630], ['blue 3', 66, 691], ['camp 3', 95, 612.5]];
const want = (n: string) => !env.ONLY || env.ONLY.split(',').includes(n);
describe('the other ways round the valley', () => {
  for (const seed of SEEDS) {
    const setup = () => { const L = valley(seed), G = ground(L), K = G.climb, block = (x: number, z: number) => z === MAP.cliffZ && x >= K.x0 - 1 && x <= K.x1 + 1, low = G.flood([[MAP.start.x, MAP.start.z]], block), high = G.flood([[MAP.climb.x, MAP.climb.z1 + 2]], block); return { L, G, K, low, high, hf: G.hf }; };
    it.runIf(want('RIMS'))(`seed ${seed}: RIMS`, () => {
      const { L, G, low, high, hf } = setup(), all = (x: number, z: number) => low.has(x, z) || high.has(x, z), found = new Map<string, string>(); let launches = 0, ran = 0; const tally: Tally = new Map(), crossed: string[] = [];
      expect(low.n + high.n, 'the valley\'s ground').toBeGreaterThan(5000); const hunt = L.hunts?.[0]; console.log(`RIMS seed ${seed}: the level's hunt bounds ${hunt ? `z ${Math.min(...hunt.bounds.map((q) => q.z))}…${Math.max(...hunt.bounds.map((q) => q.z))}, x ${Math.min(...hunt.bounds.map((q) => q.x))}…${Math.max(...hunt.bounds.map((q) => q.x))}` : 'none on this level'}`);
      for (const kit of [false, true]) { const { sim, p } = rig(L, kit); let sd = kit ? 61 : 19; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
        for (const side of [-1, 1]) for (let z = 548; z <= 712; z += 4) { let x: number = side < 0 ? MAP.x0 : MAP.x1; while (Math.abs(x) <= 200 && x !== 30 && !all(x, z)) x -= side; if (!all(x, z)) continue; launches++; const wasLow = low.has(x, z);
          for (const turn of [0, 0.7, -0.7]) for (let r = 0; r < Math.ceil(RUNS / 3); r++) { const yaw = (side * Math.PI) / 2 + turn; if (!put(sim, p, hf, x, z, yaw)) break; ran++; let end = ''; climbRun(sim, p, () => yaw, () => plan(rnd, 0, kit), tally, () => { if (!stands(p)) return false; if (wasLow && high.has(p.pos.x, p.pos.z)) { end = 'cross'; return true; } if (all(p.pos.x, p.pos.z) || G.ok(p.pos.x, p.pos.z) === false || p.pos.y < hf.height(x, z) - 12) return false; if (Math.abs(p.pos.x) < Math.abs(x) - 1 && Math.sign(p.pos.x) === side) return false; for (let k = 0; k < 60; k++) sim.step(emptyInput(), FIXED_DT); if (stands(p) && !all(p.pos.x, p.pos.z)) end = 'out'; return true; }, 5);
            if (end === 'cross') crossed.push(`${at(p.pos)} from (${x}, ${z}) ${kit ? 'every ability' : 'base kit'}`); if (end === 'out') { const key = `${side < 0 ? 'west' : 'east'} rim, z ${Math.round(p.pos.z / 6) * 6}`, on = G.flood([[Math.round(p.pos.x), Math.round(p.pos.z)]]); if (!found.has(key)) found.set(key, `${at(p.pos)} from (${x}, ${hf.height(x, z).toFixed(1)}, ${z}), ${kit ? 'every ability' : 'base kit'}; ${on.n} cells of ground go on from there${on.has(MAP.climb.x, MAP.climb.z1 + 2) ? ', JOINED TO THE HIGH SIDE' : ''}`); } } } }
      console.log(`RIMS seed ${seed}: ${launches} launches, ${ran} runs; rested off the valley's ground at ${found.size} places; low side to high side ${crossed.length}; moves: ${sayTally(tally)}${[...found].slice(0, 40).map(([k, v]) => `\n  OFF ${k}: ${v}`).join('')}${crossed.slice(0, 10).map((q) => `\n  CROSS ${q}`).join('')}`);
      expect(launches).toBeGreaterThan(60); expect(crossed).toEqual([]);
    }, 2_400_000);
    it.runIf(want('WATER'))(`seed ${seed}: WATER`, () => {
      const { L, low, high, hf } = setup(), rows: string[] = [], crossed: string[] = []; let tries = 0, dry = 0;
      for (const kit of [false, true]) { const { sim, p } = rig(L, kit), wet = (x: number, z: number) => { const w = sim.physics.waterAt(x, z); return !!w && w.depth > 0.3; };
        for (let z = 546; z <= 712; z += 4) { let a = 80; for (let d = 0; d < 30 && !wet(a, z); d++) a = 80 + (d % 2 ? 1 : -1) * Math.ceil(d / 2); if (!wet(a, z)) { if (!kit) rows.push(`z ${z}: no river here`); continue; } let w0 = a, w1 = a; while (wet(w0 - 1, z)) w0--; while (wet(w1 + 1, z)) w1++;
          const o: string[] = []; for (const dir of [1, -1]) { let x = dir > 0 ? w0 - 1 : w1 + 1; for (let k = 0; k < 14 && !(low.has(x, z) || high.has(x, z)); k++) x -= dir; if (!(low.has(x, z) || high.has(x, z))) { o.push(`${dir > 0 ? 'from the west' : 'from the east'}: no ground at the water`); continue; }
            // three ways, each with its own result: 'plain' = forward + sprint and nothing else; 'jump' = a jump at the edge; 'moves' = jump,
            // dash (and Phase with every ability), a jump rhythm once swimming. Each: how he went over, the seconds from bank to bank, where
            // he came out, and the nearest he was on the way to the posts on the trail coder's map v3 (pointers of a paper map: printed only)
            const res: string[] = []; for (const way of ['plain', 'jump', 'moves']) { let best = '', bestT = Infinity, n = 0, ok = 0; const how = new Map<string, number>(); for (const back of [7, 3]) for (const turn of [0, 0.6, -0.6]) {
              const yaw = (dir * Math.PI) / 2 + turn; if (!put(sim, p, hf, x - dir * back, z, yaw)) continue; const from = low.has(p.pos.x, p.pos.z); tries++; n++; let swam = 0, wade = 0, skim = 0, k = 0, t0 = -1, got = '', near = Infinity, who = '';
              for (; k < 900 && !got; k++) { const edge = dir > 0 ? p.pos.x > w0 - 1.2 : p.pos.x < w1 + 1.2; if (edge && t0 < 0) t0 = k;
                const pr: Action[] = way === 'plain' ? [] : edge && p.motor.grounded && k % 8 === 0 && !swam ? ['jump'] : way === 'jump' ? [] : kit && k % 70 === 60 ? ['ability3'] : k % 90 === 80 ? ['dodge'] : swam && k % 25 === 0 ? ['jump'] : [];
                sim.step(inp({ yaw, down: ['forward', 'sprint', ...(way !== 'plain' && p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: pr }), FIXED_DT);
                if (swims(p)) swam++; else if ((p.motor as unknown as { skimming?: boolean }).skimming) skim++; else if (p.motor.grounded && wet(p.pos.x, p.pos.z)) wade++;
                for (const [name, px, pz] of POSTS) { const d = Math.hypot(p.pos.x - px, p.pos.z - pz); if (d < near) { near = d; who = name; } }
                const over = dir > 0 ? p.pos.x > w1 + 0.5 : p.pos.x < w0 - 0.5; if (stands(p) && (low.has(p.pos.x, p.pos.z) || high.has(p.pos.x, p.pos.z))) { if (from && high.has(p.pos.x, p.pos.z)) { crossed.push(`${at(p.pos)} from the bank (${x}, ${z})`); got = 'CLIFF'; } else if (over) got = swam ? 'swimming' : wade ? 'wading' : skim ? 'running on the water' : 'in the air'; } }
              if (got) { ok++; how.set(got, (how.get(got) ?? 0) + 1); if (got === 'in the air' || got === 'running on the water') dry++; const t = (k - Math.max(0, t0)) * FIXED_DT; if (t < bestT) { bestT = t; best = `${t.toFixed(1)} s to ${at(p.pos)}, nearest ${near.toFixed(0)} m to ${who}`; } } }
              res.push(`${way} ${ok} of ${n}${ok ? ` (${[...how].map(([a, b]) => `${a} ${b}`).join(', ')}; best ${best})` : ''}`); }
            o.push(`${dir > 0 ? 'west → east' : 'east → west'}: ${res.join(' | ')}`); }
          rows.push(`z ${z}${kit ? ' (every ability)' : ''}: river x ${w0}…${w1} (${w1 - w0 + 1} m); ${o.join('; ')}`); } }
      console.log(`WATER seed ${seed}: ${tries} crossings tried (plain; a jump at the edge; jump, dash, a jump rhythm once swimming, Phase; no spin, no air swipe); over dry-footed ${dry}; low side to high side ${crossed.length}\n  ${rows.join('\n  ')}${crossed.map((q) => `\n  CROSS ${q}`).join('')}`); expect(tries).toBeGreaterThan(100); expect(crossed).toEqual([]);
    }, 2_400_000);
    it.runIf(want('THIN'))(`seed ${seed}: THIN`, () => {
      const { L, G, hf, low, high } = setup(), { sim, p } = rig(L, true), rows: string[] = [], crossed: string[] = []; let through = 0;
      const S = L.solids.filter((s) => { const b = s.box, w = Math.min(b.max.x - b.min.x, b.max.z - b.min.z), cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2; return w < 3.5 && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) >= 1.5 && cx > MAP.x0 && cx < MAP.x1 && cz > 545 && cz < 712 && b.max.y - hf.height(cx, cz) > 1.5 && s.tag !== 'trunk'; });
      for (const s of S) { const b = s.box, alongX = b.max.x - b.min.x >= b.max.z - b.min.z, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2; let got = 0, n = 0; for (const dir of [1, -1]) for (const off of [-0.25, 0, 0.25]) { const x = alongX ? cx + off * (b.max.x - b.min.x) : dir > 0 ? b.min.x - 0.6 : b.max.x + 0.6, z = alongX ? (dir > 0 ? b.min.z - 0.6 : b.max.z + 0.6) : cz + off * (b.max.z - b.min.z), yaw = alongX ? (dir > 0 ? 0 : Math.PI) : (dir * Math.PI) / 2; if (!put(sim, p, hf, x, z, yaw)) continue; n++; const wasLow = low.has(p.pos.x, p.pos.z); for (let k = 0; k < 30; k++) sim.step(inp({ yaw, down: ['forward'], pressed: k === 2 || k === 20 ? ['ability3'] : [] }), FIXED_DT); const d = alongX ? (p.pos.z - cz) * dir : (p.pos.x - cx) * dir; if (d > 0.3) { got++; if (wasLow && high.has(p.pos.x, p.pos.z)) crossed.push(`${at(p.pos)} through #${s.id}`); } }
        if (got) through++; rows.push(`#${s.id} ${s.tag ?? s.material} (${cx.toFixed(1)}, ${cz.toFixed(1)}), ${(b.max.x - b.min.x).toFixed(1)} × ${(b.max.z - b.min.z).toFixed(1)} m, top ${b.max.y.toFixed(1)}: ${n ? `Phase carries him past in ${got} of ${n}` : 'no standing place beside it'}`); }
      void G; console.log(`THIN seed ${seed}: ${S.length} solids under 3.5 m thick and over 1.5 m high; Phase passes ${through}; low side to high side ${crossed.length}\n  ${rows.slice(0, 90).join('\n  ')}`); expect(crossed).toEqual([]);
    }, 1_200_000);
  }
});
