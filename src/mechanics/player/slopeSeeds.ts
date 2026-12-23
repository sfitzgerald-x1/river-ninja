// @ts-nocheck
// MEASURING ONLY, NEVER MERGED: the slope cure on another seed: every spot newly his (SLOPE SPOTCSV seed,x,y,z,drop within 3 m,higher ground within 1.5 m,within 3 m), and from those with higher ground
// within 3 m the second look: 192 tries each with a jump, a double jump, wall kicks, a dash and Phase, against the places beside it with today's rule.
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Sim } from '../../core/sim';
import { shutGates } from '../../game/shrineBarriers';
import { buildJourney } from '../../world/ascent/journey';
import { createCombatKit } from '../combat';
import { createPlayer } from './index';
import { inp } from './testkit';
type V = { x: number; y: number; z: number };
export function newGround(seed: number): string[] {
    const L = structuredClone(buildJourney(seed)) as Level; L.spawns.enemies = []; const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0 }); sim.add(p); sim.step(inp({}), FIXED_DT);
    const t = sim.physics.terrain, d = t.data, m = p.body as unknown as { steepTerrain(x: number, z: number, n: { x: number; y: number; z: number }, lim?: number): boolean; behindEdge(...a: unknown[]): boolean; footprintTerrain(x: number, z: number): number }, rule = m.behindEdge.bind(m);
    const LIM = Math.cos((50 * Math.PI) / 180); let all = 0, steep = 0, now = 0; const found: { x: number; z: number; y: number; up: number; near: number; drop: number }[] = [];
    for (let x = d.originX + 1; x < t.maxX - 1; x += 0.5) for (let z = d.originZ + 1; z < t.maxZ - 1; z += 0.5) {
      all++; const n = t.normal(x, z); if (n.y >= LIM) continue; steep++;
      m.behindEdge = () => false; const before = m.steepTerrain(x, z, n); m.behindEdge = rule; if (!before || m.steepTerrain(x, z, n)) continue; now++;
      const y = m.footprintTerrain(x, z); let near = 0, up = 0, drop = 0;
      for (let k = 0; k < 16; k++) for (const r of [0.75, 1.5, 3]) { const h = t.height(x + Math.sin((k * Math.PI) / 8) * r, z + Math.cos((k * Math.PI) / 8) * r) - y; if (r <= 1.5) near = Math.max(near, h); up = Math.max(up, h); drop = Math.max(drop, -h); }
      found.push({ x, z, y, near, up, drop });
    }
    for (const f of found) console.log(`SLOPE SPOTCSV ${[seed, f.x, f.y.toFixed(3), f.z, f.drop.toFixed(2), f.near.toFixed(2), f.up.toFixed(2)].join(',')}`);
    const lines: string[] = [], say = (q: string) => { console.log('SLOPE ' + q.trim()); lines.push(q); };
    say(`GROUND seed ${seed}: cell ${d.cellSize} m, ${all} spots, ${steep} steep by the average, ${now} newly his; with ground over 1.2 m higher within 1.5 m ${found.filter((f) => f.near > 1.2).length}, over 1.2 m higher within 3 m ${found.filter((f) => f.up > 1.2).length}, over 3 m higher within 3 m ${found.filter((f) => f.up > 3).length}; drop beside them under 2 m ${found.filter((f) => f.drop < 2).length}; higher ground within 1.5 m, by drop: ${["none under 1", "1 to 3", "over 3"].map((k, i) => `${k} ${found.filter((f) => f.near > 1.2 && (i === 0 ? f.drop < 1 : i === 1 ? f.drop >= 1 && f.drop <= 3 : f.drop > 3)).length}`).join(", ")}`);
    for (const f of found.filter((q) => q.up > 1.2).sort((a, b) => b.up - a.up).slice(0, 400)) say(`  SPOT seed ${seed} (${f.x.toFixed(1)}, ${f.y.toFixed(2)}, ${f.z.toFixed(1)}): higher ground ${f.near.toFixed(2)} m within 1.5, ${f.up.toFixed(2)} within 3; drop ${f.drop.toFixed(1)}`);
    return lines;
}
export function secondLook(seed: number, list: string[]): void {
  console.warn = () => {};
  const L = structuredClone(buildJourney(seed)) as Level; L.spawns.enemies = []; const kit = createCombatKit(); kit.combat.ab.grant('phase' as never);
  const sim = new Sim(L), p = createPlayer({ spawn: { ...L.spawns.player }, yaw: 0, combat: kit.combat }); sim.add(p); sim.step(inp({}), FIXED_DT); sim.physics.setDynamicSolids(shutGates(L));
  const t = sim.physics.terrain, LIM = Math.cos((50 * Math.PI) / 180), m = p.body as unknown as { grounded: boolean; wallNormal: V | null; steepTerrain(x: number, z: number, n: V, l?: number): boolean; behindEdge(...a: unknown[]): boolean; footprintTerrain(x: number, z: number): number };
  const rule = m.behindEdge.bind(m), off = () => false, say = (q: string) => { console.log(`SLOPE seed ${seed} ${q}`); };
  const stands = (x: number, z: number): boolean => { const n = t.normal(x, z); return n.y >= LIM || !m.steepTerrain(x, z, n); };
  const spots = list.filter((l) => l.includes(`SPOT seed ${seed}`)).map((l) => l.match(/\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/)!.slice(1).map(Number)).map(([x, y, z]) => ({ x, y, z }));
  /** Every try from `at`; the highest place he comes to stand on, and how many tries got him over 1.2 m up. */
  const reach = (at: V, on: boolean) => {
    m.behindEdge = on ? (rule as never) : (off as never); let best = -Infinity, where: V = at, up = 0, tries = 0, stood = false; const how = { yaw: 0, name: '' };
    for (let h = 0; h < 16; h++) for (const run of [0, 12]) for (const dash of [null, 30]) for (const ph of [null, 12, 36]) {
      const yaw = (h * Math.PI) / 8; p.respawn({ x: at.x, y: at.y + 0.02, z: at.z }, sim.context(inp({ yaw }), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = yaw;
      for (let k = 0; k < 32; k++) sim.step(inp({ yaw }), FIXED_DT); if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 0.3 || !m.grounded) continue; stood = true; tries++; let feet = 0, left = false;
      for (let k = 0; k < 120; k++) { const a = k - run, pr: Action[] = []; if (a === 0 || a === 16 || (a > 6 && a % 9 === 0 && m.wallNormal) || (p.body.mode === 'ledgeHang' && k % 6 === 0)) pr.push('jump'); if (a === dash) pr.push('dodge'); if (a === ph) pr.push('ability3');
        sim.step(inp({ yaw, down: ['forward', 'sprint', ...(a >= 0 && a < 60 ? ['jump'] as Action[] : []), ...(a === ph ? ['ability3'] as Action[] : [])], pressed: pr }), FIXED_DT);
        if (!m.grounded) { left = true; feet = 0; } else if (left && ++feet >= 6) { if (p.pos.y > best) { best = p.pos.y; where = { ...p.pos }; how.yaw = h * 22.5; how.name = `run ${run}, dash ${dash}, phase ${ph}`; } if (p.pos.y > at.y + 1.2) { up++; break; } } }
    }
    return { best, where, up, tries, stood, how: { ...how } };
  };
  let worse = 0, looked = 0, none = 0;
  for (const s of spots) {
    m.behindEdge = off as never; const near: V[] = [];
    for (let dx = -2; dx <= 2; dx += 0.25) for (let dz = -2; dz <= 2; dz += 0.25) { const x = s.x + dx, z = s.z + dz; if (Math.hypot(dx, dz) > 2 || !stands(x, z)) continue; const y = m.footprintTerrain(x, z); if (Math.abs(y - s.y) < 1.2) near.push({ x, y, z }); }
    near.sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)); const from = [near[0], near[Math.floor(near.length / 3)], near[Math.floor((2 * near.length) / 3)]].filter(Boolean);
    const now = reach(s, true); if (!now.stood) { none++; say(`SECOND (${s.x}, ${s.y}, ${s.z}): he does not stay there`); continue; } looked++;
    const old = from.map((o) => reach(o, false)), high = Math.max(-Infinity, ...old.map((o) => o.best)), upOld = old.reduce((a, o) => a + o.up, 0), gain = now.best - high, bad = !from.length || gain > 0.3; if (bad) worse++;
    if (bad || now.up) say(`SECOND (${s.x}, ${s.y}, ${s.z}): ${bad ? 'HIGHER THAN BEFORE' : 'as before'}: highest ${now.best.toFixed(2)} at (${now.where.x.toFixed(1)}, ${now.where.z.toFixed(1)}) (${now.how.yaw} deg, ${now.how.name}), over 1.2 m up in ${now.up} of ${now.tries}; from ${from.length} old places beside it ${high.toFixed(2)}, ${upOld}`);
  }
  say(`SECOND SUM: ${spots.length} spots, ${looked} looked at, ${none} where he does not stay, ${worse} from which he gets more than 0.3 m higher than from beside them today`);
}
