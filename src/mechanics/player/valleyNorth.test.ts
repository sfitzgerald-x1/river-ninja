// THE VALLEY's NORTH END, with the real player: the fortress wall is what keeps him from walking off the map's top without the
// village (the trail coder, 2026-12-22: z 749–752, one gate on the village road, a water gate in the river; its weak places by
// reading: the corner with the east bank, the tower that stands out in front). The wall, its height and its gaps are read from the
// level's solids. First the wall is shown to be there; then he tries, from all along it; a 5 m block shows the search can climb.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { climbRun, plan, sayTally, type Tally } from './forestMoves';
import { box3 } from '../../core/math';
import { inp } from './testkit';
import { at, ground, put, rig, RUNS, SEEDS, stands, swims, valley } from './valleyKit';

const NORTH = { from: [105, 692] as [number, number], z0: 744, z1: 756, x0: -60, x1: 128 };
describe('the valley\'s north end', () => {
  for (const seed of SEEDS) it(`seed ${seed}: nobody gets past the fortress wall`, () => {
    const L = valley(seed), G = ground(L, 660, 800), { hf } = G;
    const wall = L.solids.filter((s) => s.box.max.z > NORTH.z0 && s.box.min.z < NORTH.z1 && s.box.max.y - s.box.min.y > 8 && Math.max(s.box.max.x - s.box.min.x, s.box.max.z - s.box.min.z) >= 2);
    expect(wall.length, 'the wall is there').toBeGreaterThan(2); const back = Math.max(...wall.filter((s) => s.box.max.x - s.box.min.x > 10).map((s) => s.box.max.z));
    expect(back, 'its far face').toBeGreaterThan(NORTH.z0); expect(back).toBeLessThan(NORTH.z1 + 4);
    const block = (x: number, z: number) => z > back - 1.5; const near = G.flood([NORTH.from], block), open = G.flood([NORTH.from]);
    expect(near.n, 'the ground before the wall').toBeGreaterThan(3000);
    const over: string[] = []; for (let x = NORTH.x0; x <= NORTH.x1; x++) for (const z of [Math.ceil(back) + 1, Math.ceil(back) + 3]) if (open.has(x, z)) over.push(`(${x}, ${z})`); const gateShut = G.flood([NORTH.from], (x, z) => { const q = L.solids.find((s) => /gatehouse-lintel/.test(s.tag ?? '')); return !!q && x >= q.box.min.x - 1 && x <= q.box.max.x + 1 && z >= q.box.min.z - 1 && z <= q.box.max.z + 1; }); for (let k = over.length - 1; k >= 0; k--) { const [x, z] = over[k].slice(1, -1).split(',').map(Number); if (!gateShut.has(x, z)) over.splice(k, 1); }
    console.log(`NORTH seed ${seed}: ${wall.length} tall solids, far face z ${back.toFixed(1)}; walked past on foot, the gateway taken as shut: ${over.length ? `YES at ${over.slice(0, 12).join(' ')}` : 'no'}\n  ${wall.map((s) => `#${s.id} ${s.tag ?? s.material} x ${s.box.min.x.toFixed(1)}…${s.box.max.x.toFixed(1)} z ${s.box.min.z.toFixed(1)}…${s.box.max.z.toFixed(1)} y ${s.box.min.y.toFixed(1)}…${s.box.max.y.toFixed(1)}`).slice(0, 40).join('\n  ')}`);
    // the barrier's height at every metre: the highest of ground and solids across its thickness, over the highest place he can be within 35 m
    const { sim: s0 } = rig(L, false), thin: string[] = []; let least = Infinity, where = '';
    for (let x = NORTH.x0; x <= NORTH.x1; x++) { let top = -Infinity; for (let z = NORTH.z0; z <= back; z += 0.5) { top = Math.max(top, hf.height(x, z)); for (const s of wall) if (x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z) top = Math.max(top, s.box.max.y); }
      let hi = -Infinity, hx = 0, hz = 0; for (let dx = -35; dx <= 35; dx++) for (let dz = -35; dz <= 0; dz++) { const a = x + dx, b = Math.floor(NORTH.z0 + 4) + dz; if (Math.hypot(dx, dz) > 35 || !near.has(a, b)) continue; const h = s0.physics.groundHeight(a, b, hf.height(a, b) + 6).y; if (h > hi) { hi = h; hx = a; hz = b; } }
      if (hi === -Infinity) continue; const m = top - hi; if (m < least) { least = m; where = `x ${x}: top ${top.toFixed(1)} over (${hx}, ${hi.toFixed(1)}, ${hz})`; } if (m < 8.5) thin.push(`x ${x} +${m.toFixed(1)}`); }
    console.log(`NORTH seed ${seed}: least height ${least.toFixed(1)} m (${where}); under 8.5 m at ${thin.length}: ${thin.slice(0, 40).join(', ')}`); expect(least).toBeLessThan(Infinity);
    const places: { x: number; z: number; yaw: number; name: string }[] = [], add = (x: number, z: number, yaws: number[], name: string) => { if (near.has(x, z)) for (const yaw of yaws) places.push({ x, z, yaw, name }); };
    for (let x = 100; x <= 126; x += 2) for (let z = 716; z <= 749; z += 3) add(x, z, [0, 0.8, Math.PI / 2], 'the east bank');
    for (let x = 88; x <= 104; x += 1.5) for (let z = 738; z <= 750; z += 2) add(x, z, [0, 0.8, -0.8], 'round the tower');
    for (let x = NORTH.x0; x <= 126; x += 5) { let z = Math.floor(back) + 1; while (z > 700 && !near.has(x, z)) z--; if (z > 700) add(x, z, [0, 0.7, -0.7], 'the wall\'s foot'); }
    const east = places.filter((q) => q.name === 'the east bank').length, tower = places.filter((q) => q.name === 'round the tower').length; console.log(`NORTH seed ${seed}: launches: east bank ${east}, tower ${tower}, foot ${places.length - east - tower}`); expect(east).toBeGreaterThan(20); expect(tower).toBeGreaterThan(20);
    { const q = places.find((s) => s.name === 'the wall\'s foot')!, y = hf.height(q.x, q.z - 14), s: Solid = { id: 990021, box: box3(q.x - 2, y - 2, q.z - 12.5, q.x + 2, y + 5, q.z - 9), material: 'stone', tag: 'audit-block' }, { sim, p } = rig({ ...L, solids: [...L.solids, s] }, false); let n = 0, sd = 5; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
      for (let r = 0; r < 60; r++) { if (!put(sim, p, hf, q.x, q.z - 14)) break; let on = false; climbRun(sim, p, () => 0, () => plan(rnd, r, false), new Map(), () => (on = stands(p) && p.body.groundSolid?.id === s.id)); if (on) n++; } console.log(`NORTH CONTROL seed ${seed}: a 5 m block stood on in ${n} of 60 runs`); expect(n).toBeGreaterThan(0); }
    const L0 = L.solids.find((q) => /gatehouse-lintel/.test(q.tag ?? '')); expect(L0, 'the gate the road goes through').toBeTruthy(); const inGate = (x: number) => x > L0!.box.min.x - 0.6 && x < L0!.box.max.x + 0.6; let byGate = 0; const past: string[] = [], tops = new Map<string, string>();
    for (const all of [false, true]) { const { sim, p } = rig(L, all), tally: Tally = new Map(); let sd = all ? 91 : 47, ran = 0, held = 0; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
      for (const q of places) for (let r = 0; r < RUNS; r++) { if (!put(sim, p, hf, q.x, q.z, q.yaw)) break; if (r === 0) held++; ran++; let end = ''; climbRun(sim, p, () => q.yaw, () => plan(rnd, r, all), tally, () => { if (p.pos.z > back + 0.4) end = 'PAST'; else if (stands(p) && (wall.some((s) => s.id === p.body.groundSolid?.id) || (!p.body.groundSolid && !near.has(p.pos.x, p.pos.z)))) end = 'TOP'; return !!end; });
        const say = `${at(p.pos)} from ${q.name} (${q.x}, ${q.z}) yaw ${q.yaw.toFixed(1)}, ${all ? 'every ability' : 'base kit'}`; if (end === 'PAST') { if (inGate(p.pos.x) && p.pos.y < L0!.box.min.y) byGate++; else past.push(say); } else if (end === 'TOP') { const k = `${Math.round(p.pos.x / 3)},${Math.round(p.pos.y / 2)},${Math.round(p.pos.z / 3)}`; if (!tops.has(k)) tops.set(k, say); } }
      // the river under the water gate: he swims and runs at it
      let swam = 0; for (let x = 66; x <= 82; x += 2) for (const yaw of [0, 0.4, -0.4]) { if (!put(sim, p, hf, x, 738, yaw)) continue; if (!swims(p) && !sim.physics.waterAt(x, 738)) continue; swam++; for (let k = 0; k < 600; k++) { sim.step(inp({ yaw, down: ['forward', 'sprint'], pressed: k % 25 === 0 ? ['jump'] : all && k % 70 === 60 ? ['ability3'] : k % 90 === 80 ? ['dodge'] : [] }), FIXED_DT); if (p.pos.z > back + 0.4) { past.push(`${at(p.pos)} through the water gate from x ${x}, ${all ? 'every ability' : 'base kit'}`); break; } } }
      console.log(`NORTH seed ${seed} ${all ? 'every ability' : 'base kit'}: ${held} of ${places.length} launches, ${ran} runs, ${swam} swims at the water gate; past so far ${past.length}; moves: ${sayTally(tally)}`); expect(held).toBeGreaterThan(places.length / 2); expect(swam).toBeGreaterThan(5); }
    console.log(`NORTH ANSWER seed ${seed}: through the open gateway ${byGate} (meant); past anywhere else ${past.length}${past.slice(0, 60).map((q) => `\n  PAST ${q}`).join('')}\n  high places rested on: ${tops.size}${[...tops.values()].slice(0, 30).map((q) => `\n  TOP ${q}`).join('')}`);
    expect(over, 'walked past the wall').toEqual([]); expect(past).toEqual([]);
  }, 3_000_000);
});
