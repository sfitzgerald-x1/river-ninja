// The Mechanics Lead's f9395278: the long-jump audit's candidates (the world coder's flood on main), each checked with the
// REAL Player. These rows pin the verdicts on the journey layout; the full tables (60 tries a start, both kits, seeds
// 1–3, both layouts) were taken with the probes this file condenses.
//  (A) The Shogun's hall roof: reached only from OUTSIDE his fight (forecourt → court wall top → roof: jump, double jump,
//      air dash); from inside the hall with the door shut nothing gets out. The roof leads nowhere new.
//  (B) The Ronin's gatehouse: the flood's launches (the east high ground) are not reached from the path; nothing gets out
//      of his sealed court.
//  (D) The map's south edge behind the spawn: the spawn's back gate line (12 m) stops everyone.
//  (E3) Rock #30 (seed 3), the flood's launch onto the fortress run-rocks: its top is not reached from the ground.
//  STRANDING (the Empress follow-up): the west low ground walks back to checkpoint 9; the basin below the fall walks
//      back to her approach.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { createPlayer, type Player } from './index';
import { phaseKit } from './jumpkit';
import { inp } from './testkit';

const cache = new Map<number, Level>();
/** The journey with every fort's gate and seals shut and no enemies (+ the named fort's wards up). */
function shut(seed: number, wardsOf?: RegExp): Level {
  if (!cache.has(seed)) cache.set(seed, buildJourney(seed));
  const L: Level = structuredClone(cache.get(seed)!);
  L.spawns.enemies = [];
  const boxes = L.forts.flatMap((f) => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
  L.solids.push(...boxes.map((box, i) => ({ id: 97000 + i, box, material: 'wood', tag: 'seal' }) as Solid));
  if (wardsOf) for (const f of L.forts) if (wardsOf.test(String((f as unknown as { name?: string }).name))) L.solids.push(...(f.wards ?? []).map((box, i) => ({ id: 98000 + i, box, material: 'stone', tag: 'ward' }) as Solid));
  return L;
}
function rig(L: Level, full: boolean): { sim: Sim; p: Player } {
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0, combat: full ? phaseKit() : undefined });
  (p as unknown as { unstuck: () => boolean }).unstuck = () => false;
  sim.add(p);
  return { sim, p };
}
function place(sim: Sim, p: Player, x: number, z: number, from: number, yaw = 0) {
  p.respawn({ x, y: sim.physics.groundHeight(x, z, from).y, z }, sim.context(emptyInput(), FIXED_DT));
  (p.body as unknown as { yaw: number }).yaw = yaw;
  for (let k = 0; k < 6; k++) sim.step(inp({ yaw }), FIXED_DT);
}
/** The audit's kit tries: a run-up of `back` m, jump, then the chain's presses (double jump, dash, a kick on a wall, Phase). */
const CHAINS: [number | null, number | null, boolean, number[]][] = [
  [14, 30, false, [24, 52]], [30, 18, true, [24, 52]], [null, 22, true, [20, 44]], [40, null, false, [30, 60]], [10, 40, true, []],
  [20, 10, true, [40]], [null, null, true, []], [8, null, true, [16, 36]], [24, 48, false, [8, 60]], [50, 26, true, [12, 70]],
];
function tries(sim: Sim, p: Player, x: number, z: number, from: number, yaw: number, full: boolean, n: number, hit: (x: number, y: number, z: number, g: boolean) => boolean): number {
  let count = 0;
  for (let i = 0; i < n; i++) {
    const [dj, dash, kick, steps] = CHAINS[i % CHAINS.length];
    const y = yaw + (Math.floor(i / CHAINS.length) % 3 - 1) * 0.3, back = [4, 1.5, 7][i % 3];
    const x0 = x - Math.sin(y) * back, z0 = z - Math.cos(y) * back;
    if (sim.physics.groundHeight(x0, z0, from).y > from - 0.5) continue;
    place(sim, p, x0, z0, from, y);
    let jt = -1, wallAt = -1, got = false;
    for (let k = 0; k < 480 && !got; k++) {
      const pr: Action[] = [];
      if (jt < 0 && Math.hypot(p.pos.x - x0, p.pos.z - z0) >= back) { jt = k; pr.push('jump'); }
      const wall = p.motor.mode === 'wallRun' || p.motor.mode === 'wallSlide'; if (wall && wallAt < 0) wallAt = k;
      if (jt >= 0 && dj !== null && k === jt + dj) pr.push('jump');
      if (jt >= 0 && dash !== null && k === jt + dash) pr.push('dodge');
      if (kick && wall && k === wallAt + 8) pr.push('jump');
      if (full) for (const s of steps) if (jt >= 0 && k === jt + s) pr.push('ability3');
      if (p.motor.mode === 'ledgeHang') pr.push('jump');
      sim.step(inp({ yaw: y, down: ['forward', 'sprint', ...(pr.includes('jump') || (!p.motor.grounded && p.vel.y > 0) ? ['jump'] as Action[] : [])], pressed: pr }), FIXED_DT);
      got = hit(p.pos.x, p.pos.y, p.pos.z, p.motor.grounded);
    }
    if (got) count++;
  }
  return count;
}
/** Walk (sprint) through the points in turn; true if he reaches the last within 2 m. */
function walk(sim: Sim, p: Player, pts: { x: number; z: number }[]): boolean {
  for (const q of pts) {
    let ok = false;
    for (let k = 0; k < 1800 && !ok; k++) {
      const yaw = Math.atan2(q.x - p.pos.x, q.z - p.pos.z);
      sim.step(inp({ yaw, down: ['forward', 'sprint', ...(k % 90 === 45 ? ['jump'] as Action[] : [])], pressed: k % 90 === 45 ? ['jump'] : [] }), FIXED_DT);
      ok = Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 2;
    }
    if (!ok) return false;
  }
  return true;
}

describe('the long-jump audit (journey seed 1 unless named)', () => {
  it('(A) his hall with the door shut: nothing gets onto the roof or out, with or without Phase', () => {
    for (const full of [false, true]) {
      const { sim, p } = rig(shut(1), full);
      const out = (x: number, y: number, z: number, g: boolean) => g && y > 78.5 && (z < 835 || z > 861 || Math.abs(x) > 19 || y > 87);
      expect(tries(sim, p, -16, 838, 79, -Math.PI / 2, full, 20, out) + tries(sim, p, 0, 858, 79, 0, full, 20, out)).toBe(0);
    }
  }, 120_000);
  it('(A) from the court wall top by his corner post, jump + double jump + dash lands on the hall roof (outside his fight)', () => {
    const { sim, p } = rig(shut(1), false);
    const yaw = 0.59; let ok = 0;
    for (let t = 0; t < 10; t++) {
      place(sim, p, -21.7, 831, 82, yaw + (t - 4.5) * 0.008);
      let jumped = false, dj = false, dash = false;
      for (let k = 0; k < 360; k++) {
        const ahead = sim.physics.groundHeight(p.pos.x + Math.sin(yaw) * 0.66, p.pos.z + Math.cos(yaw) * 0.66, p.pos.y + 1).y;
        let pr: Action[] = []; let dn: Action[] = ['forward', 'sprint'];
        if (!jumped && p.motor.grounded && (ahead < p.pos.y - 0.4 || k > 90)) { pr = ['jump']; dn = [...dn, 'jump']; jumped = true; }
        else if (jumped && p.motor.mode === 'ledgeHang') pr = ['jump'];
        else if (jumped && !dj && p.motor.mode === 'air' && p.vel.y < 0.5) { pr = ['jump']; dj = true; }
        else if (jumped && dj && !dash && p.motor.mode === 'air' && p.vel.y < 0.8) { pr = ['dodge']; dash = true; }
        else if (jumped && p.motor.mode === 'air' && p.vel.y > 0) dn = [...dn, 'jump'];
        sim.step(inp({ yaw, down: dn, pressed: pr }), FIXED_DT);
        if (p.motor.grounded && p.pos.y > 87 && Math.abs(p.pos.x) < 19.1 && p.pos.z > 834.9) { ok++; break; }
      }
    }
    expect(ok).toBeGreaterThanOrEqual(8);
  }, 120_000);
  it('(B) the east high ground by the Ronin’s gatehouse is not reached from switchback 3, with or without Phase', () => {
    for (const full of [false, true]) {
      const { sim, p } = rig(shut(1), full);
      expect(tries(sim, p, 40, 427, 53, 0, full, 30, (x, y, z, g) => g && x > 19 && x < 72 && z > 436 && z < 471 && y > 62.5)).toBe(0);
    }
  }, 120_000);
  it('(B) his sealed court (gate shut, wards up): nothing onto the gatehouse or out', () => {
    for (const full of [false, true]) {
      const { sim, p } = rig(shut(1, /ronin/i), full);
      const out = (x: number, y: number, z: number, g: boolean) => g && ((x > 36.9 && x < 45.1 && z > 488.4 && z < 489.8 && y > 63.7) || x < 30.6 || x > 61.4 || z < 489.6 || z > 521.4);
      expect(tries(sim, p, 41, 492, 54, Math.PI, full, 20, out) + tries(sim, p, 59, 505, 54, Math.PI / 2, full, 20, out)).toBe(0);
    }
  }, 120_000);
  it('(D) the spawn’s back gate line stops everyone heading south (the map’s south edge is out of play)', () => {
    const { sim, p } = rig(shut(1), false);
    expect(tries(sim, p, 62, -428, 12, Math.PI, false, 30, (_x, _y, z) => z < -437)).toBe(0);
  }, 120_000);
  it('(E3) seed 3: rock #30’s top IS reached (a 4.4 m mantle); the fortress run-rock tops it leads to give none of his roof, his court wall, the knife ridge or the east ward', () => {
    const L = shut(3); const r = L.solids.find((s) => s.id === 30)!;
    expect(r.box.max.y).toBeCloseTo(81.8, 0);
    const { sim, p } = rig(L, true); let n = 0;
    for (let h = 0; h < 4; h++) {
      const a = (h * Math.PI) / 2, sx = 40.9 + Math.sin(a) * 7, sz = 828.7 + Math.cos(a) * 7;
      n += tries(sim, p, sx, sz, 80, Math.atan2(40.9 - sx, 828.7 - sz), true, 10, (x, y, z, g) => g && y > r.box.max.y - 0.3 && x > r.box.min.x - 0.3 && x < r.box.max.x + 0.3 && z > r.box.min.z - 0.3 && z < r.box.max.z + 0.3);
    }
    expect(n).toBeGreaterThanOrEqual(15);
    const named = (x: number, y: number, z: number, g: boolean) => g && ((Math.abs(x) < 19.2 && z > 834.8 && z < 861.2 && y > 87) || (y > 80.7 && y < 81.4 && Math.abs(Math.abs(x) - 21.7) < 0.6 && z > 806 && z < 835.3) || (x > 64 && x < 74 && z > 738 && z < 780 && y > 85) || (x > 72 && z > 738 && z < 800 && y < 72));
    let bad = 0;
    for (const [px, pz] of [[52.4, 812], [57.6, 812], [52.4, 790], [57.6, 790]] as [number, number][]) for (let h = 0; h < 4; h++) bad += tries(sim, p, px, pz, 88, (h * Math.PI) / 2, true, 10, named);
    expect(bad).toBe(0);
  }, 240_000);
  it('STRANDING: the west low ground walks back to checkpoint 9; seed 3’s basin below the fall walks back to her approach', () => {
    { const { sim, p } = rig(shut(1), false);
      for (const [x, z] of [[-48.6, 174.6], [-49.6, 160.8]] as [number, number][]) { place(sim, p, x, z, 40); expect(walk(sim, p, [{ x: -36, z: 150 }, { x: -28, z: 153 }])).toBe(true); } }
    { const { sim, p } = rig(structuredClone(cache.get(3) ?? buildJourney(3)), false);
      place(sim, p, 39.8, 279.6, 36); expect(p.pos.y).toBeLessThan(31);
      expect(walk(sim, p, [{ x: 40, z: 266 }, { x: 34, z: 256 }, { x: 28, z: 244 }, { x: 24, z: 236 }, { x: 18, z: 230 }, { x: 6, z: 222 }, { x: 5, z: 208 }, { x: -10, z: 204 }, { x: -20, z: 198 }])).toBe(true); }
  }, 180_000);
});
