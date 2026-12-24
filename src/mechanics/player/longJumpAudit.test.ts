// The Mechanics Lead's f9395278: the long-jump audit's candidates (the world coder's flood on main), each checked with the
// REAL Player. These rows pin the verdicts on the journey layout; the full tables (60 tries a start, both kits, seeds
// 1–3, both layouts) were taken with the probes this file condenses.
//  (A) The Shogun's hall: from inside it with the door shut nothing reaches the roof or gets out; from his court wall's top
//      (outside his fight) jump + double jump + dash LANDS on the roof (arrival only: where the roof leads is not pinned).
//  (B) The Ronin's gatehouse: the flood's launch (the east high ground) is not reached from switchback 3; nothing gets onto
//      the gatehouse or out of his sealed court.
//  (D) The map's south edge behind the spawn: no body passes the spawn's back gate line or is moved away from it.
//  (E3) Rock #30 (seed 3): its top IS reached (a 4.4 m mantle); from the fortress run-rock tops it leads to, neither his
//      hall's roof nor his court wall's top is reached.
//  (E3) The hillside above the gorge (seed 3): the chain reaches the knife ridge's crest today (the ward is open); nothing
//      reaches a rim, the valley head, the bounds or the shell; the two V creases it reaches are caught by the net.
//  ROUND 2: (A) where the pagoda stands open above roof 1 (main's today): from its first eave a timed jump + double jump lands
//      on the second, and a Phase leap from its 93.2 tier lands on the west rim's plateau (arrival only); where it is CLOSED
//      above its ring (capped, or roofs 2–5 and the finial flagged slideTop: the palace), no standable top above the ring and
//      nothing from the ring reaches the plateau. Either way the plateau is not reached from outside the curtain. (C) today, after
//      the Ronin's bell: from his gatehouse's top a drop lands on his open court's floor, and no try stands on a top above
//      his walls nearby (where else he lands is not asserted). (D) today's hillside launch by his fort is not reached. (E) a body PLACED on the shelf behind the
//      crimson pavilion reaches her court's floor and the pavilion's top and makes no grounded landing above 60 m. (F) the
//      'pocket' is a fin not reached from the ground.
//  STRANDING (the Empress follow-up): the west low ground walks back to checkpoint 9; the basin below the fall walks
//      back to her approach.
// Every negative row asserts how many of its tries actually RAN, and a try launched from a named raised surface counts
// only if the body stands on that surface (its expected height) before it starts.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { NORTH_LIFT } from '../../world/northLift';
import { buildJourney } from '../../world/ascent/journey';
import { buildAscent } from '../../world/ascent/build';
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
/** THE RAISED NORTH (the user's new valley, world/northLift.ts): on the journey everything north of z 658 stands `dy` higher as
 *  one piece, so every HEIGHT a row names up there is the old one + U (0 with the lift off). The pagoda's eaves (R2-A) and
 *  rock #30's top (E3) are asserted at it: a lift that did not happen, or another one, fails there. */
const U = NORTH_LIFT.on ? NORTH_LIFT.dy : 0;
/** ANCHORS FROM THE LEVEL (the stretch moves everything north of old z 632; no row types a z north of it): F = the
 *  Shogun's fort's bounds, its south line (his hall's front, z 835 on today's main); C = the curtain's south face (z 679 on
 *  today's main); P = the pagoda's south face (z 741.7 on today's main). Every position up there is an offset from one. */
function F(L: Level): number { return (L.forts.find((f) => /Shogun/.test(String((f as unknown as { name?: string }).name))) as unknown as { bounds: { min: { z: number } } }).bounds.min.z; }
function C(L: Level): number { return Math.min(...L.solids.filter((s) => s.tag === 'curtain').map((s) => s.box.min.z)); }
function P(L: Level): number { return Math.min(...L.solids.filter((s) => s.tag === 'pagoda').map((s) => s.box.min.z)); }
/** S = the west rim plateau's south face on the line x −50: the first z south of the curtain where the ground falls below
 *  90 m (z 669 on today's main; on the stretched level the new strips carry the plateau south of the curtain). */
function S(L: Level): number { const hf = new Heightfield(L.terrain); let z = C(L); while (z > C(L) - 120 && hf.height(-50, z - 1) > 90 + U) z -= 1; return z; }
/** THE PAGODA's RING (its widest thin layer: the archer's ring, top 72.77) and whether the pagoda is CAPPED above it (the
 *  palace's I-0 (1): every pagoda layer above the ring one sheer shaft on the same footprint — no eave, no setback). */
function ringOf(L: Level): Solid { return L.solids.filter((s) => s.tag === 'pagoda' && s.box.max.y - s.box.min.y < 0.8).reduce((a, b) => ((b.box.max.x - b.box.min.x) * (b.box.max.z - b.box.min.z) > (a.box.max.x - a.box.min.x) * (a.box.max.z - a.box.min.z) ? b : a)); }
function capped(L: Level): boolean {
  const r = ringOf(L); const up = L.solids.filter((s) => s.tag === 'pagoda' && s.box.min.y >= r.box.max.y - 0.01);
  return up.length > 0 && up.every((s) => Math.abs(s.box.min.x - up[0].box.min.x) < 0.05 && Math.abs(s.box.max.x - up[0].box.max.x) < 0.05 && Math.abs(s.box.min.z - up[0].box.min.z) < 0.05 && Math.abs(s.box.max.z - up[0].box.max.z) < 0.05);
}
/** Is the pagoda CLOSED above its ring: capped (one sheer shaft), or main's five tiers with every exposed top above the ring
 *  — its eaves (thin layers) and its finial (the highest layer) — flagged `slideTop` (the palace, c0855b78: the user kept
 *  main's look; the Lead's (a)). Read structurally: it merges before and after the contract field. */
function closedAbove(L: Level): boolean {
  if (capped(L)) return true;
  const r = ringOf(L); const up = L.solids.filter((s) => s.tag === 'pagoda' && s.box.min.y >= r.box.max.y - 0.01);
  if (!up.length) return false;
  const finial = up.reduce((a, b) => (b.box.max.y > a.box.max.y ? b : a));
  const tops = up.filter((s) => s === finial || s.box.max.y - s.box.min.y < 0.8);
  return tops.every((s) => (s as { slideTop?: boolean }).slideTop === true);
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
/** Tries actually executed (a try whose run-up has no valid start is skipped): rows assert a minimum per approach. */
let RAN = 0;
function ran<T>(f: () => T): [T, number] { const r0 = RAN; const v = f(); return [v, RAN - r0]; }
/** A negative row's approach: its hits, after asserting that at least `min` (default 80 %) of its `n` tries actually ran. */
function NEG(min: number | null, sim: Sim, p: Player, x: number, z: number, from: number, yaw: number, full: boolean, n: number, hit: (x: number, y: number, z: number, g: boolean, k: number) => boolean, offs?: number[], backs?: number[], minY?: number): number {
  const [h, r] = ran(() => tries(sim, p, x, z, from, yaw, full, n, hit, offs, backs, minY));
  expect(r, `tries executed from (${x}, ${z}) heading ${yaw.toFixed(2)}`).toBeGreaterThanOrEqual(min ?? Math.ceil(n * 0.8));
  return h;
}
function tries(sim: Sim, p: Player, x: number, z: number, from: number, yaw: number, full: boolean, n: number, hit: (x: number, y: number, z: number, g: boolean, k: number) => boolean, offs = [-0.3, 0, 0.3], backs = [4, 1.5, 7], minY?: number): number {
  let count = 0;
  for (let i = 0; i < n; i++) {
    const [dj, dash, kick, steps] = CHAINS[i % CHAINS.length];
    const y = yaw + offs[Math.floor(i / CHAINS.length) % offs.length];
    // the run-up: the listed length, else halved until its start is open ground level with the launch (else the try is skipped)
    let back = -1, x0 = x, z0 = z; const gl = sim.physics.groundHeight(x, z, from).y;
    for (const b of [backs[i % backs.length], backs[i % backs.length] / 2, backs[i % backs.length] / 4, 0.3]) { const xa = x - Math.sin(y) * b, za = z - Math.cos(y) * b; const ga = sim.physics.groundHeight(xa, za, from).y; if (ga <= from - 0.5 && Math.abs(ga - gl) <= 1.5) { back = b; x0 = xa; z0 = za; break; } }
    if (back < 0) continue;
    place(sim, p, x0, z0, from, y);
    if (minY !== undefined && !(p.motor.grounded && p.pos.y >= minY)) continue; // the named launch surface is not there
    RAN++;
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
      got = hit(p.pos.x, p.pos.y, p.pos.z, p.motor.grounded, k);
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
  // LAYOUTS, read from the level's own data (main's today, or the palace's fortress interior):
  // K8: the Shogun's forecourt walls ('temple-wall' pieces flagged `slideTop`: the palace — no standing on their tops, no
  //  grab; main's has none flagged)
  const K8 = shut(1).solids.filter((s) => s.tag === 'temple-wall' && (s as { slideTop?: boolean }).slideTop === true);
  const K8_FLAGGED = K8.length > 0;
  // rock #30 (seed 3's forecourt tor, the hillside chain's first link): cleared from K9's floor on the palace
  const ROCK30 = shut(3).solids.some((s) => s.id === 30);
  // the palace's fortress interior (its flagged forecourt marks that build): the east ward is shut to a walker from the entry
  //  court there; open on main's today
  const INTERIOR = K8_FLAGGED;
  // the slot gorge's rim RAISED (the palace, `palaceRim.ts`: 88–90 m before, 7 m and more higher now): the hillside rows' starts are out of
  // reach there. The rows of the old rim run where it stands as it did; where it is raised, their own rows say what holds instead
  const RIM_STARTS: [number, number][] = [[45.3, -64], [47.6, -49], [43, -69], [46, -63], [47.6, -45], [48, -27], [62, -46]];
  const RIM_RAISED = ((L: Level) => new Heightfield(L.terrain).height(46, F(L) - 63) > 94 + U)(shut(3));
  it('(A) his hall with the door shut: nothing gets onto the roof or out, with or without Phase', () => {
    for (const full of [false, true]) {
      const L = shut(1); const f = F(L); const { sim, p } = rig(L, full);
      const out = (x: number, y: number, z: number, g: boolean) => g && y > 78.5 + U && (z < f || z > f + 26 || Math.abs(x) > 19 || y > 87 + U);
      expect(NEG(null, sim, p, -16, f + 3, 79 + U, -Math.PI / 2, full, 12, out) + NEG(null, sim, p, 0, f + 23, 79 + U, 0, full, 12, out)).toBe(0);
    }
  }, 120_000);
  it.skipIf(K8_FLAGGED)('(A) TODAY (skipped where his court walls are flagged slideTop): from the court wall top by his corner post, jump + double jump + dash lands on the hall roof (outside his fight; arrival only — where the roof leads is not asserted here)', () => {
    const L = shut(1); const f = F(L); const { sim, p } = rig(L, false);
    const yaw = 0.59; let ok = 0;
    for (let t = 0; t < 10; t++) {
      place(sim, p, -21.7, f - 4, 82 + U, yaw + (t - 4.5) * 0.008);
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
        if (p.motor.grounded && p.pos.y > 87 + U && Math.abs(p.pos.x) < 19.1 && p.pos.z > f - 0.1) { ok++; break; }
      }
    }
    expect(ok).toBeGreaterThanOrEqual(8);
  }, 120_000);
  it.skipIf(!K8_FLAGGED)('(A) WHERE HIS COURT WALLS ARE FLAGGED (the palace): nothing stands on their tops, and the hall roof is not reached, from the forecourt in front of every wall, with or without Phase', () => {
    expect(K8.length).toBeGreaterThan(3);
    const L = shut(1); const f = F(L);
    const cx = (Math.min(...K8.map((s) => s.box.min.x)) + Math.max(...K8.map((s) => s.box.max.x))) / 2;
    const cz = (Math.min(...K8.map((s) => s.box.min.z)) + Math.max(...K8.map((s) => s.box.max.z))) / 2;
    const onWall = (x: number, y: number, z: number) => K8.some((s) => y > s.box.max.y - 0.3 && x > s.box.min.x - 0.3 && x < s.box.max.x + 0.3 && z > s.box.min.z - 0.3 && z < s.box.max.z + 0.3);
    const bad = (x: number, y: number, z: number, g: boolean) => g && (onWall(x, y, z) || (y > 87 + U && Math.abs(x) < 19.2 && z > f - 0.2 && z < f + 26.2));
    let n = 0;
    for (const full of [false, true]) {
      const { sim, p } = rig(L, full);
      for (const w of K8) {
        const mx = (w.box.min.x + w.box.max.x) / 2, mz = (w.box.min.z + w.box.max.z) / 2;
        const thinX = w.box.max.x - w.box.min.x < w.box.max.z - w.box.min.z;
        const sx = thinX ? mx + Math.sign(cx - mx) * 3 : mx, sz = thinX ? mz : mz + Math.sign(cz - mz) * 3;
        n += NEG(null, sim, p, sx, sz, 84 + U, Math.atan2(mx - sx, mz - sz), full, 8, bad);
      }
    }
    expect(n).toBe(0);
  }, 600_000);
  it('(B) the east high ground by the Ronin’s gatehouse is not reached from switchback 3, with or without Phase', () => {
    for (const full of [false, true]) {
      const { sim, p } = rig(shut(1), full);
      expect(NEG(null, sim, p, 40, 427, 53, 0, full, 30, (x, y, z, g) => g && x > 19 && x < 72 && z > 436 && z < 471 && y > 62.5)).toBe(0);
    }
  }, 120_000);
  it('(B) his sealed court (gate shut, wards up): nothing onto the gatehouse or out', () => {
    for (const full of [false, true]) {
      const { sim, p } = rig(shut(1, /ronin/i), full);
      const out = (x: number, y: number, z: number, g: boolean) => g && ((x > 36.9 && x < 45.1 && z > 488.4 && z < 489.8 && y > 63.7) || x < 30.6 || x > 61.4 || z < 489.6 || z > 521.4);
      expect(NEG(null, sim, p, 41, 492, 54, Math.PI, full, 20, out) + NEG(null, sim, p, 59, 505, 54, Math.PI / 2, full, 20, out)).toBe(0);
    }
  }, 120_000);
  it('(D) the spawn’s back gate line stops everyone heading south: no body passes its rear face (z −435.3), and none is moved away (a catch / return would hide a breach)', () => {
    const { sim, p } = rig(shut(1), false); let last: { x: number; z: number } | null = null;
    const breach = (x: number, _y: number, z: number, _g: boolean, k: number) => { if (k === 0) last = null; const jumped = !!last && Math.hypot(x - last.x, z - last.z) > 3; last = { x, z }; return z < -435.4 || jumped; };
    expect(NEG(null, sim, p, 62, -428, 12, Math.PI, false, 30, breach)).toBe(0);
  }, 120_000);
  it.skipIf(!ROCK30)('(E3) seed 3 (skipped where rock #30 is cleared): rock #30’s top IS reached (a 4.4 m mantle); from the fortress run-rock tops it leads to, neither his hall’s roof nor his court wall’s top (the knife ridge and the open ward: the hillside rows)', () => {
    const L = shut(3); const f = F(L); const r = L.solids.find((s) => s.id === 30)!; const rx = (r.box.min.x + r.box.max.x) / 2, rz = (r.box.min.z + r.box.max.z) / 2;
    expect(r.box.max.y).toBeCloseTo(81.8 + U, 0);
    const { sim, p } = rig(L, true); let n = 0;
    for (let h = 0; h < 4; h++) {
      const a = (h * Math.PI) / 2, sx = rx + Math.sin(a) * 7, sz = rz + Math.cos(a) * 7;
      n += tries(sim, p, sx, sz, 80 + U, Math.atan2(rx - sx, rz - sz), true, 10, (x, y, z, g) => g && y > r.box.max.y - 0.3 && x > r.box.min.x - 0.3 && x < r.box.max.x + 0.3 && z > r.box.min.z - 0.3 && z < r.box.max.z + 0.3);
    }
    expect(n).toBeGreaterThanOrEqual(15);
    const named = (x: number, y: number, z: number, g: boolean) => g && ((Math.abs(x) < 19.2 && z > f - 0.2 && z < f + 26.2 && y > 87 + U) || (y > 80.7 + U && y < 81.4 + U && Math.abs(Math.abs(x) - 21.7) < 0.6 && z > f - 29 && z < f + 0.3));
    let bad = 0;
    for (const [px, pz] of [[52.4, f - 23], [57.6, f - 23], [52.4, f - 45], [57.6, f - 45]] as [number, number][]) for (let h = 0; h < 4; h++) bad += NEG(5, sim, p, px, pz, 88 + U, (h * Math.PI) / 2, true, 8, named, undefined, undefined, 86.2 + U);
    expect(bad).toBe(0);
  }, 240_000);
  it.skipIf(ROCK30)('(E3) seed 3, WHERE ROCK #30 IS CLEARED (the palace): the chain fails at its first link — from K9’s floor nothing reaches the fortress run-rock tops (86.5), with Phase', () => {
    const L = shut(3); const f = F(L); const { sim, p } = rig(L, true);
    expect(L.solids.some((s) => s.id === 30 || s.id === 31)).toBe(false);
    const top = (x: number, y: number, z: number, g: boolean) => g && y > 85.5 + U && x > 49 && x < 61 && z > f - 50 && z < f - 18;
    let n = 0;
    for (const [x, z] of [[30, f - 15], [40, f - 15], [50, f - 15], [45, f + 5], [55, f - 5]] as [number, number][]) for (let h = 0; h < 4; h++) n += NEG(null, sim, p, x, z, 82 + U, (h * Math.PI) / 2, true, 8, top);
    expect(n).toBe(0);
  }, 600_000);
  // THE HILLSIDE ABOVE THE GORGE (seed 3): forecourt → rock #30 (a 4.4 m mantle) → with Phase the run-rock tops (86.5) → the
  // east ridge (89–90, 4 m from #1944's top) → the knife ridge's crest (85–86) → the east ward's floor. Real TODAY and harmless:
  // the ward is open to a walker from the entry court. TO BE CLOSED WHEN THE FORTRESS INTERIOR SHUTS THE EAST WARD: the weak
  // spots are forecourt rock #30 / #26 (a scatter rock a body can mantle beside the run-rocks) and the east ridge's plug 4 m
  // from #1944's top.
  it.skipIf(RIM_RAISED)('(E3) seed 3: from the hill above the gorge the knife ridge’s crest IS reached (with Phase); the east ward is open to a walker from the entry court TODAY and shut where the fortress interior is built', () => {
    const f = F(shut(3)); const { sim, p } = rig(shut(3), true); let n = 0;
    for (const [x, z] of [[45.3, f - 64], [47.6, f - 49], [43, f - 69]] as [number, number][]) n += tries(sim, p, x, z, 92 + U, Math.PI / 2, true, 40, (x2, y, z2, g) => g && y > 84 + U && x2 > 64 && x2 < 75 && z2 > f - 97 && z2 < f - 55, [-0.4, 0.4]);
    expect(n).toBeGreaterThan(0);
    const w = rig(shut(3), false); place(w.sim, w.p, 50, f - 95, 70 + U);
    // the east ward: open to a walker from the entry court TODAY; SHUT where the fortress interior is built (the palace)
    expect(walk(w.sim, w.p, [{ x: 60, z: f - 97 }, { x: 70, z: f - 98 }, { x: 80, z: f - 98 }, { x: 80, z: f - 70 }])).toBe(!INTERIOR);
  }, 300_000);
  it.skipIf(RIM_RAISED)('(E3) seed 3: from the hill, the run-rock tops and the east ridge nothing reaches a rim, the valley head’s rock, the bounds, the curtain, a tower, G0 or the water gate', () => {
    const L = shut(3); const { sim, p } = rig(L, true);
    const shell = L.solids.filter((s) => /^(curtain|curtain-tower|g0-gatehouse|g0-gatehouse-lintel|water-gate|gorge-rib)$/.test(s.tag ?? ''));
    for (const t of ['curtain', 'curtain-tower', ...(U ? ['gorge-rib'] : [])]) expect(shell.some((s) => s.tag === t), `the shell has its ${t}`).toBe(true);
    const b = L.bounds;
    const bad = (x: number, y: number, z: number, g: boolean) => g && (y > 98 + U || x < b.min.x + 10 || x > b.max.x - 10 || z > b.max.z - 10 || shell.some((s) => x > s.box.min.x - 0.3 && x < s.box.max.x + 0.3 && z > s.box.min.z - 0.3 && z < s.box.max.z + 0.3 && Math.abs(y - s.box.max.y) < 0.3));
    let n = 0;
    for (const [x, z] of [[46, F(L) - 63], [47.6, F(L) - 45], [48, F(L) - 27], [52.4, F(L) - 40], [57.6, F(L) - 40], [62, F(L) - 46]] as [number, number][]) { const [h0, r] = ran(() => { let m = 0; for (let h = 0; h < 8; h++) m += tries(sim, p, x, z, 92 + U, (h * Math.PI) / 4, true, 6, bad, [-0.4, 0.4], undefined, -Infinity); return m; }); /* a try counts only if he stands (grounded) at its start */ expect(r, `tries executed from (${x}, ${z})`).toBeGreaterThanOrEqual(24); n += h0; }
    expect(n).toBe(0);
  }, 600_000);
  it.runIf(RIM_RAISED)('(E3) seed 3, WHERE THE GORGE’s RIM IS RAISED (the palace): nobody gets to the hillside rows’ starts any more — from the run-rock tops, with Phase, no foothold on the rim, the knife ridge’s crest, the shell or the bounds; the east ward is shut to a walker', () => {
    const L = shut(3), f = F(L), hf = new Heightfield(L.terrain), { sim, p } = rig(L, true);
    // the old starts: the ground there is over anything he reaches from the rocks (his feet at most 90.3 m in 60,000 tries, `palaceRim.test.ts`), or too steep
    for (const [x, dz] of RIM_STARTS) expect(hf.height(x, f + dz) > 91.5 + U || hf.normal(x, f + dz).y < Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180), `(${x}, ${f + dz}): ${hf.height(x, f + dz).toFixed(1)} m`).toBe(true);
    const shell = L.solids.filter((s) => /^(curtain|curtain-tower|g0-gatehouse|g0-gatehouse-lintel|water-gate)$/.test(s.tag ?? '')), b = L.bounds;
    expect(shell.length).toBeGreaterThan(0);
    const bad = (x: number, y: number, z: number, g: boolean) => g && (y > 87.5 + U || (y > 84 + U && x > 64) || x < b.min.x + 10 || x > b.max.x - 10 || z > b.max.z - 10 || shell.some((s) => x > s.box.min.x - 0.3 && x < s.box.max.x + 0.3 && z > s.box.min.z - 0.3 && z < s.box.max.z + 0.3 && Math.abs(y - s.box.max.y) < 0.3));
    let n = 0;
    // (from each run-rock itself, near both its ends and in its middle; it is 1.2 m wide: a long run-up along it, a short one across)
    const rocks = L.solids.filter((q) => q.tag === 'run-rock' && q.box.min.x > 45 && q.box.max.x < 65 && q.box.max.z > f - 80);
    expect(rocks.length).toBe(2);
    for (const { box: q } of rocks) for (const z of [q.min.z + 2, (q.min.z + q.max.z) / 2, q.max.z - 2]) for (let h = 0; h < 8; h++) n += NEG(4, sim, p, (q.min.x + q.max.x) / 2, z, 88 + U, (h * Math.PI) / 4, true, 20, bad, [0, h % 4 ? 0.4 : 0.05], h % 4 ? [0.45, 0.3, 0.4] : [4, 1.5, 1], 86.2 + U);
    expect(n).toBe(0);
    const w = rig(shut(3), false); place(w.sim, w.p, 50, f - 95, 70 + U);
    expect(walk(w.sim, w.p, [{ x: 60, z: f - 97 }, { x: 70, z: f - 98 }, { x: 80, z: f - 98 }, { x: 80, z: f - 70 }])).toBe(!INTERIOR);
  }, 600_000);
  it.runIf(RIM_RAISED)('(E3) seed 3, WHERE THE CRACKS BESIDE THE RUN-ROCKS ARE FILLED (the palace): a body put into the two old V creases is on its feet within 10 s, and stays free', () => {
    const f3 = F(shut(3)); for (const [x, y, z] of [[51.6, 76.3 + U, f3 - 51.9], [58.6, 79.0 + U, f3 - 27.4]] as [number, number, number][]) {
      const sim = new Sim(shut(3)), p = createPlayer({ spawn: { x, y, z }, yaw: 0, combat: phaseKit() }); sim.add(p);
      expect(sim.physics.groundHeight(x, z, 88 + U).y, `(${x}, ${z}) is filled to the rocks’ top`).toBeGreaterThan(86 + U);
      p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT)); let at = -1;
      for (let k = 0; k < 600 && at < 0; k++) { sim.step(inp({}), FIXED_DT); if (p.motor.grounded) at = k * FIXED_DT; }
      expect(at, `(${x}, ${z})`).toBeGreaterThanOrEqual(0);
      const from = { ...p.pos };
      for (let k = 0; k < 60; k++) sim.step(inp({ yaw: 0, down: ['forward'] }), FIXED_DT);
      expect(Math.hypot(p.pos.x - from.x, p.pos.z - from.z), `(${x}, ${z}): he walks on from (${from.x.toFixed(1)}, ${from.y.toFixed(1)}, ${from.z.toFixed(1)})`).toBeGreaterThan(1);
    }
  }, 120_000);
  it.skipIf(RIM_RAISED)('(E3) seed 3: the two V creases beside the run-rocks (reached only by that chain): the stuck-player net returns a body within 10 s', () => {
    const f3 = F(shut(3)); for (const [x, y, z] of [[51.6, 76.3 + U, f3 - 51.9], [58.6, 79.0 + U, f3 - 27.4]] as [number, number, number][]) {
      const sim = new Sim(shut(3)); const p = createPlayer({ spawn: { x, y, z }, yaw: 0, combat: phaseKit() }); sim.add(p);
      p.respawn({ x, y, z }, sim.context(emptyInput(), FIXED_DT)); let at = -1;
      for (let k = 0; k < 600 && at < 0; k++) { sim.step(inp({}), FIXED_DT); if ((p as unknown as { unstuckReturns: number }).unstuckReturns > 0) at = k * FIXED_DT; }
      expect(at, `(${x}, ${z})`).toBeGreaterThan(0);
      expect(at).toBeLessThanOrEqual(10);
      expect(p.pos.y).toBeLessThan(71 + U);
    }
  }, 120_000);
  // ROUND 2 (the world coder's pair search at the shared table's distances; the Lead's c321b512)
  // (R2-A) TRUE TODAY — where the pagoda stands open above roof 1 (main's today); skipped where it is closed above its ring:
  // the measured counts: the tiers 31–44 / 60 each (seeds 1–3); the plateau from the 93.2 tier 21–23 / 1,504 of airReach's scripts.
  const CLOSED = closedAbove(shut(1));
  // (R2-A) ON A PAGODA CLOSED ABOVE ITS RING: capped (the palace's I-0 (1), the Lead's 8fdc9829: measured 0 / 160 onto a top
  // above the ring, 0 / 120 from the ring onto the west rim's plateau), or main's with roofs 2–5 and the finial flagged
  // `slideTop` (c0855b78, the Lead's (a): measured 0 stands and 0 grabs above the ring in 1,728 / 3,456 climbs a seed and
  // kit from the floor and the ring; 0 / 40 from the ring's edges onto the garden's south wall line, its lintel and the
  // west rim's plateau; seeds 1–3, both kits)
  it.runIf(CLOSED)('(R2-A) the pagoda closed above its ring (capped, or its roofs 2–5 and finial flagged slideTop): no standable top above its ring, and nothing from the ring reaches the west rim’s plateau (20 tries an approach, both kits)', () => {
    const L = shut(1); const r = ringOf(L); const ry = r.box.max.y; const pg = L.solids.filter((s) => s.tag === 'pagoda');
    const shaft = pg.reduce((a, b) => (b.box.max.y > a.box.max.y ? b : a)); const shx = (shaft.box.min.x + shaft.box.max.x) / 2, shz = (shaft.box.min.z + shaft.box.max.z) / 2;
    const rx = (r.box.min.x + r.box.max.x) / 2, rz = (r.box.min.z + r.box.max.z) / 2; const c = C(L), s0 = S(L);
    const above = (x: number, y: number, z: number, g: boolean) => g && y > ry + 0.4 && pg.some((q) => x > q.box.min.x - 0.4 && x < q.box.max.x + 0.4 && z > q.box.min.z - 0.4 && z < q.box.max.z + 0.4);
    const plateau = (x: number, y: number, z: number, g: boolean) => g && y > 90 + U && x > -60 && x < -38 && z > s0 - 5 && z < c + 46;
    for (const full of [false, true]) {
      const { sim, p } = rig(L, full); let n = 0;
      for (const [sx, sz] of [[r.box.min.x + 0.6, rz], [r.box.max.x - 0.6, rz], [rx, r.box.min.z + 0.6], [rx, r.box.max.z - 0.6]] as [number, number][]) n += NEG(null, sim, p, sx, sz, ry + 0.7, Math.atan2(shx - sx, shz - sz), full, 20, above, undefined, [0.5, 0.3, 0.8], ry - 0.2);
      for (const [sx, sz] of [[r.box.min.x + 0.6, rz], [rx, r.box.min.z + 0.6], [r.box.min.x + 0.6, r.box.min.z + 0.6]] as [number, number][]) n += NEG(null, sim, p, sx, sz, ry + 0.7, Math.atan2(-45 - sx, c + 36 - sz), full, 20, plateau, [-0.15, 0, 0.15], [0.5, 0.3, 0.8], ry - 0.2);
      expect(n, full ? 'with Phase' : 'no Phase').toBe(0);
    }
  }, 300_000);
  it.skipIf(CLOSED)('(R2-A) TRUE TODAY (skipped where the pagoda is closed above its ring): from its first eave (72.8) a timed jump + double jump from the eave’s edge lands on the second (77.9); the higher eaves are not climbed here, only their heights asserted', () => {
    const L = shut(1); const { sim, p } = rig(L, false);
    const eaves = L.solids.filter((s) => s.tag === 'pagoda' && s.box.max.y - s.box.min.y < 0.8).sort((a, b) => a.box.max.y - b.box.max.y);
    expect(eaves.map((e) => +e.box.max.y.toFixed(1))).toEqual([72.8, 77.9, 83, 88.1, 93.2].map((y) => +(y + U).toFixed(1)));
    let ok = 0; const e = eaves[0], up = eaves[1], cz = (e.box.min.z + e.box.max.z) / 2;
    for (let t = 0; t < 12; t++) { const inset = 0.3 + (t % 4) * 0.07, dj = 12 + (t % 5);
      p.respawn({ x: e.box.min.x + inset, y: e.box.max.y + 0.01, z: cz }, sim.context(emptyInput(), FIXED_DT)); (p.body as unknown as { yaw: number }).yaw = Math.PI / 2; for (let k = 0; k < 4; k++) sim.step(inp({ yaw: Math.PI / 2 }), FIXED_DT);
      let got = false; for (let k = 0; k < 150 && !got; k++) { const pr: Action[] = []; if (k === 0 || k === dj || p.motor.mode === 'ledgeHang') pr.push('jump'); sim.step(inp({ yaw: Math.PI / 2, down: ['forward', ...(p.vel.y > 0 ? ['jump'] as Action[] : [])], pressed: pr }), FIXED_DT); got = p.motor.grounded && p.pos.y > up.box.max.y - 0.3; }
      if (got) ok++; }
    expect(ok).toBeGreaterThanOrEqual(3);
  }, 120_000);
  it.skipIf(CLOSED)('(R2-A) (skipped where the pagoda is closed above its ring: no 93.2 tier to stand on) from the pagoda’s 93.2 tier, with Phase: TODAY a leap lands on the west rim’s plateau (31–40 m away); STRETCHED it cannot (the plateau is 53 m or more away) — arrival only', () => {
    const L = shut(1); const c = C(L); const pz = P(L); const { sim, p } = rig(L, true); const lx = -21.7, lz = pz + 3.0, top = 93.2 + U;
    // WHICH LAYOUT, from the level's own data (the pagoda's south face: z 741.7 on today's main, 841.7 on the stretched level)
    const stretched = Math.abs(pz - 841.7) < 1;
    expect(stretched || Math.abs(pz - 741.7) < 1, `the pagoda's south face ${pz.toFixed(1)} is one of the two known layouts`).toBe(true);
    // THE PLATEAU, found in the level's terrain FIRST (the west rim's strip x −53…−39.5, the ground over 91.5 m, from 20 m south
    // to 60 m north of the curtain's south face): it must exist, and its distance from the tier is the layout's
    const hf = new Heightfield(L.terrain); let cells = 0, near = Infinity, nx = 0, nz = 0, z0 = Infinity, z1 = -Infinity;
    for (let x = -53; x <= -39.5; x += 0.5) for (let z = c - 20; z <= c + 60; z += 0.5) if (hf.height(x, z) > 91.5 + U) {
      cells++; z0 = Math.min(z0, z); z1 = Math.max(z1, z); const d = Math.hypot(x - lx, z - lz); if (d < near) { near = d; nx = x; nz = z; } }
    expect(cells, 'the west rim plateau is in the level where the row looks for it').toBeGreaterThan(20);
    if (stretched) expect(near).toBeGreaterThanOrEqual(53);
    else { expect(near).toBeGreaterThan(29); expect(near).toBeLessThanOrEqual(40); }
    // the leap: aimed as the audit measured it today (at (−42, c + 39)); on the stretched level at the plateau's nearest point
    const yaw = stretched ? Math.atan2(nx - lx, nz - lz) : Math.atan2(-42 - lx, c + 39 - lz);
    const dx = Math.sin(yaw), dz = Math.cos(yaw); let e = 0; for (; e < 6; e += 0.05) if (sim.physics.groundHeight(lx + dx * e, lz + dz * e, top + 1).y < top - 0.5) break;
    place(sim, p, lx + dx * (e - 2.36), lz + dz * (e - 2.36), top + 1, yaw);
    expect(p.pos.y, 'the try starts on the 93.2 tier').toBeGreaterThan(top - 0.3);
    let jt = -1, hit = false;
    for (let i = 0; i < 480 && !hit; i++) { const pr: Action[] = []; const front = (p.pos.x - lx) * dx + (p.pos.z - lz) * dz + 0.36 - e; if (jt < 0 && front >= 0) { pr.push('jump'); jt = i; }
      if (jt >= 0) { if (i === jt + 36) pr.push('jump'); if (i === jt + 40) pr.push('dodge'); if (i === jt + 5 || i === jt + 35) pr.push('ability3'); }
      sim.step(inp({ yaw, down: ['forward', 'sprint', ...(pr.includes('jump') || (!p.motor.grounded && p.vel.y > 0) ? ['jump'] as Action[] : []), ...(pr.includes('dodge') ? ['dodge'] as Action[] : [])], pressed: pr }), FIXED_DT);
      if (p.motor.mode === 'ledgeHang') sim.step(inp({ yaw, down: ['forward'], pressed: ['jump'] }), FIXED_DT);
      hit = p.motor.grounded && p.pos.x < -39.5 && p.pos.x > -53 && p.pos.z >= z0 - 0.5 && p.pos.z <= z1 + 0.5 && p.pos.y > 91.5 + U; }
    expect(jt, 'the leap was taken').toBeGreaterThanOrEqual(0);
    // THE LANDING, its own expectation per layout (not derived from the distance above)
    if (stretched) expect(hit, `stretched: the plateau is ${near.toFixed(1)} m away — no landing`).toBe(false);
    else expect(hit, `today: the plateau is ${near.toFixed(1)} m away — the leap lands`).toBe(true);
  }, 60_000);
  it('(R2-A) the west rim’s plateau over the curtain’s west end is not reached from outside the curtain (the west slopes)', () => {
    const { sim, p } = rig(shut(1), true); let n = 0;
    const c = C(shut(1)), s = S(shut(1));
    // (the plateau's south face is FOUND, not assumed: the ground on the line x −50 is over 90 m at it and under 90 m just south)
    const hf = new Heightfield(shut(1).terrain);
    expect(s, 'the west rim plateau is found south of the curtain').toBeGreaterThan(c - 119);
    expect(hf.height(-50, s)).toBeGreaterThan(90 + U);
    expect(hf.height(-50, s - 1)).toBeLessThanOrEqual(90 + U);
    for (const [x, z, yaw] of [[-46, s - 9, 0], [-56, s - 11, 0], [-62, s - 14, 0]] as [number, number, number][]) n += NEG(null, sim, p, x, z, 100 + U, yaw, true, 20, (_x, y, z2, g) => g && y > 90 + U && z2 > s - 5 && z2 < c + 46);
    expect(n).toBe(0);
  }, 300_000);
  it('(R2-D) today’s layout, seed 1: the hillside launch (−33, 84.1, 177) by the Ronin’s fort is not reached (Phase)', () => {
    const L = structuredClone(buildAscent(1)); L.spawns.enemies = []; const { sim, p } = rig(L, true); let n = 0;
    for (const [x, z, yaw] of [[-33, 155, 0], [-25, 159, -0.4], [-41, 159, 0.4]] as [number, number, number][]) n += NEG(null, sim, p, x, z, 70, yaw, true, 20, (x2, y, z2, g) => g && Math.hypot(x2 + 33, z2 - 177) < 3 && y > 82.5);
    expect(n).toBe(0);
  }, 300_000);
  it('(R2-E) a body PLACED on the shelf behind the crimson pavilion (52–54) reaches her court’s floor and the pavilion’s top, and makes no grounded landing above 60 m (every try starts standing on the shelf; movement from the shelf only; its reachability is not tested here)', () => {
    const L = shut(1); const { sim, p } = rig(L, false); let court = 0, high = 0, pav = 0; const pv = L.solids.find((s) => s.tag === 'crimson-pavilion')!;
    for (let h = 0; h < 8; h++) { court += tries(sim, p, -40, 259, 56, (h * Math.PI) / 4, false, 6, (x, y, z, g) => g && x > -37 && x < -3 && z > 216 && z < 247 && y < 31, undefined, undefined, 51.5); high += NEG(4, sim, p, -40, 259, 56, (h * Math.PI) / 4, false, 6, (_x, y, _z, g) => g && y > 60, undefined, undefined, 51.5); pav += tries(sim, p, -40, 259, 56, (h * Math.PI) / 4, false, 6, (x, y, z, g) => g && x > pv.box.min.x && x < pv.box.max.x && z > pv.box.min.z && z < pv.box.max.z && Math.abs(y - pv.box.max.y) < 0.3, undefined, undefined, 51.5); }
    expect(court).toBeGreaterThan(0); expect(pav).toBeGreaterThan(0); expect(high).toBe(0);
  }, 300_000);
  it('(R2-F) the fin at (48, 535) (not a pocket): not reached from the ground round it', () => {
    const { sim, p } = rig(shut(1), true); let n = 0;
    for (const [x, z, yaw] of [[42, 535, Math.PI / 2], [54, 535, -Math.PI / 2], [48, 528, 0]] as [number, number, number][]) n += NEG(null, sim, p, x, z, 60, yaw, true, 20, (x2, y, z2, g) => g && Math.abs(x2 - 48) < 1.3 && z2 > 533 && z2 < 538.5 && y > 60);
    expect(n).toBe(0);
  }, 300_000);
  it('(R2-C) today’s layout, after the Ronin’s bell: from his gatehouse’s top (58) a drop lands on his open court’s floor, and no try stands on any top above his walls (50.5) within x 0…110, z 60…200 (where else he lands is not asserted)', () => {
    const L = structuredClone(buildAscent(1)); L.spawns.enemies = []; const { sim, p } = rig(L, true);
    const tall = L.solids.filter((s) => s.box.max.y > 50.5 && !/gatehouse/.test(s.tag ?? '') && s.box.max.x > 0 && s.box.min.x < 110 && s.box.max.z > 60 && s.box.min.z < 200);
    const onTall = (x: number, y: number, z: number) => tall.some((s) => x > s.box.min.x - 0.3 && x < s.box.max.x + 0.3 && z > s.box.min.z - 0.3 && z < s.box.max.z + 0.3 && Math.abs(y - s.box.max.y) < 0.3);
    let court = 0, bad = 0;
    for (const x of [38, 44]) for (let h = 0; h < 8; h++) {
      court += tries(sim, p, x, 117.1, 59.5, (h * Math.PI) / 4, true, 6, (x2, y, z2, g) => g && x2 > 32 && x2 < 60 && z2 > 118 && z2 < 148 && y < 47, [-0.4, 0.4], [0.3], 57.7);
      bad += NEG(4, sim, p, x, 117.1, 59.5, (h * Math.PI) / 4, true, 6, (x2, y, z2, g) => g && onTall(x2, y, z2), [-0.4, 0.4], [0.3], 57.7);
    }
    expect(court).toBeGreaterThan(0); expect(bad).toBe(0);
  }, 600_000);
  it('STRANDING: the west low ground walks back to checkpoint 9; seed 3’s basin below the fall walks back to her approach', () => {
    { const { sim, p } = rig(shut(1), false);
      for (const [x, z] of [[-48.6, 174.6], [-49.6, 160.8]] as [number, number][]) { place(sim, p, x, z, 40); expect(walk(sim, p, [{ x: -36, z: 150 }, { x: -28, z: 153 }])).toBe(true); } }
    { const { sim, p } = rig(structuredClone(cache.get(3) ?? buildJourney(3)), false);
      place(sim, p, 39.8, 279.6, 36); expect(p.pos.y).toBeLessThan(31);
      // (#776 replaced the bridge at x −20, z 198..210 with an arched red bridge: enter via its south bank (−16, 194) → (−20, 195) rather than sideways into its east rail)
      expect(walk(sim, p, [{ x: 40, z: 266 }, { x: 34, z: 256 }, { x: 28, z: 244 }, { x: 24, z: 236 }, { x: 18, z: 230 }, { x: 6, z: 222 }, { x: 5, z: 208 }, { x: -10, z: 204 }, { x: -16, z: 194 }, { x: -20, z: 195 }, { x: -20, z: 198 }])).toBe(true); }
  }, 180_000);
});
