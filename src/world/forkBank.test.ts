// THE EARTH BENCHES UNDER THE AUTUMN PATHS (`forkBank.ts`), on the built journey, seed 1 (long form: 1 – 3): the carved lines are the paths' own, point for
// point; each carved stretch is level across and no steeper than its grade, but for five named places where it meets ground that stays; no cliff, no blade, nothing built
// on an edited cell, no river bed moved; the banks are dressed; off, the level is what it was, also when it is built after one with the benches.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { FORK_BANK as B, FORK_BANK_DRAWN as D, FORK_BANK_LAST as LAST, FORK_BANK_ON, forkBankLine, forkBankStretch } from './forkBank';
import { FAR_BANK, farBankTrail } from './journey/farBank';
import { GATES_FORK } from './journey/gatesFork';
import { longForm } from './journey/mode';
import { smoothWay } from './journey/smoothWay';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const build = (seed: number, on: boolean): Level => {
  const was = FORK_BANK_ON.on;
  FORK_BANK_ON.on = on;
  try { return buildJourney(seed); } finally { FORK_BANK_ON.on = was; }
};
/** degrees across, % along */
const MAX_CROSS = 6, MAX_GRADE = 23;
/** WHERE A BENCH MEETS GROUND THAT STAYS, each with limits of its own (measured on seeds 1 – 3, 2026-12-24, and a little more): nothing else is let off */
const FIXED: { id: string; what: string; at: (x: number, z: number) => boolean; cross: number; grade: number }[] = [
  { id: 'left', what: 'the bank at the crossing', at: (x) => x > 55, cross: 8, grade: 23 },
  { id: 'link', what: "the river's bank (within 2 m of water)", at: (x) => x > 54.5, cross: 9.5, grade: 45 },
  { id: 'link', what: 'the shoulder of the waystation road', at: (x) => x < 47.2, cross: 7, grade: 26 },
  { id: 'top', what: "the ground the footbridge's end rests on", at: (_x, z) => z < 420, cross: 12, grade: 28 },
  { id: 'top', what: "the outer edge of the main road's hairpin", at: (x) => x > 70.8 && x < 71.6, cross: 7.5, grade: 23 },
];

describe('the earth benches under the autumn paths', () => {
  it('is on by default', () => expect(FORK_BANK_ON.on).toBe(true));

  it("the lines are the paths' own, point for point", () => {
    expect(D.left).toEqual(GATES_FORK.left.line);
    expect(D.link).toEqual(GATES_FORK.link.line);
    expect(D.top).toEqual(GATES_FORK.top.line);
    expect(D.main).toEqual(FAR_BANK.trail.main);
    expect(D.end2).toEqual(FAR_BANK.trail.ends[1]);
    expect(D.straight).toEqual(FAR_BANK.trail.straight);
    for (const id of ['left', 'link', 'top'] as const) {
      expect(forkBankLine(id), id).toEqual(smoothWay(GATES_FORK[id].line));
      expect(B.stretches.find((s) => s.id === id)!.width, id).toBe(GATES_FORK[id].width);
    }
    const trail = farBankTrail();
    expect(forkBankLine('mid')).toEqual(trail[0]);
    expect(forkBankLine('end2')).toEqual(trail[2]);
    for (const id of ['mid', 'end2']) expect(B.stretches.find((s) => s.id === id)!.width, id).toBe(FAR_BANK.trail.width);
    // (and only their dry parts)
    const part = (id: string) => forkBankStretch(B.stretches.find((s) => s.id === id)!);
    expect(Math.max(...part('left').map((q) => q[0]))).toBeLessThanOrEqual(56);
    // (the wet crossing begins at x 56, z 350.7)
    for (const [x, z] of part('link')) expect(x < 56 && z > 350.7, `(${x}, ${z})`).toBe(true);
    for (const s of B.stretches) expect(part(s.id).length, s.id).toBeGreaterThan(10);
  });

  it.each(SEEDS)('seed %i', (seed) => {
    const off = build(seed, false), on = build(seed, true);
    // (the record is the last build's: taken before the next. South of the stretch's first cut the level keeps the plan's coordinates)
    const { moved, cleared, bankDecor, cells, trees } = { ...LAST };
    const again = build(seed, false);
    expect(LAST.terrain, 'built without the benches: no record').toBeNull();
    // (field by field: a difference names its field, and no list of 26,000 pieces is printed)
    for (const k of Object.keys(off) as (keyof Level)[]) expect(JSON.stringify(again[k]) === JSON.stringify(off[k]), `off again after on: ${k}`).toBe(true);

    const t = on.terrain, [a, b] = [new Heightfield(off.terrain), new Heightfield(t)], [pa, pb] = [new PhysicsWorld(off), new PhysicsWorld(on)];
    const bad: string[] = [];
    // ------------------------------------------------------------------ the ground that moved
    const mine = new Set(moved.map((m) => m.i));
    t.heights.forEach((h, i) => { if (Math.abs(h - off.terrain.heights[i]) > 1e-9 && !mine.has(i)) bad.push(`vertex ${i} moved, not on record`); });
    expect(cells, 'vertices moved').toBeGreaterThan(160);
    for (const { x, z } of moved) {
      if (x <= 22.5) bad.push(`(${x}, ${z}) at the tunnel's red gates`);
      if (x >= 56 && x <= 74 && z >= 292 && z <= 300) bad.push(`(${x}, ${z}) in the left way's crossing`);
      if (x >= 55 && x <= 76 && z >= 342 && z <= 352) bad.push(`(${x}, ${z}) in the link's crossing`);
      if (x >= 74 && z >= 414 && z <= 419) bad.push(`(${x}, ${z}) under the footbridge's end`);
    }
    for (let x = 0; x <= 140; x += 0.5) for (let z = 260; z <= 440; z += 0.5) {
      const [u, v] = [pa.waterAt(x, z), pb.waterAt(x, z)];
      if (!!u !== !!v) bad.push(`(${x}, ${z}) ${v ? 'is under water now' : 'has fallen dry'}`);
      else if (u && Math.abs(a.height(x, z) - b.height(x, z)) > 1e-9) bad.push(`(${x}, ${z}): the river's bed moved`);
    }
    // ------------------------------------------------------------------ the footbridge: its deck as it was, no step off it
    const F = GATES_FORK.bridge, decks = [off, on].map((l) => l.paths!.find((p) => p.id === 'fork-footbridge')!.points.map((p) => p.y));
    expect(decks[1], "the footbridge's deck").toEqual(decks[0]);
    expect(b.height(F.x0, F.z), "the ground at the footbridge's west end").toBe(a.height(F.x0, F.z));
    expect(Math.abs(decks[1][0] - b.height(F.x0, F.z)), 'the step off the footbridge, m').toBeLessThan(0.2);
    // ------------------------------------------------------------------ the stretches
    for (const s of B.stretches) {
      const l = forkBankStretch(s), most = { crossWas: 0, cross: 0, gradeWas: 0, grade: 0 };
      l.forEach(([x, z], i) => {
        const p = l[Math.max(0, i - 1)], q = l[Math.min(l.length - 1, i + 1)], L = Math.hypot(q[0] - p[0], q[1] - p[1]), [ex, ez] = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
        const u = [x + ez * 1.3, z - ex * 1.3] as const, v = [x - ez * 1.3, z + ex * 1.3] as const;
        const cross = (h: Heightfield) => (Math.atan(Math.abs(h.height(...u) - h.height(...v)) / 2.6) * 180) / Math.PI, grade = (h: Heightfield) => (Math.abs(h.height(q[0], q[1]) - h.height(p[0], p[1])) / L) * 100;
        [most.crossWas, most.gradeWas] = [Math.max(most.crossWas, cross(a)), Math.max(most.gradeWas, grade(a))];
        const lim = FIXED.find((f) => f.id === s.id && f.at(x, z)) ?? { what: '', cross: MAX_CROSS, grade: MAX_GRADE };
        [most.cross, most.grade] = [Math.max(most.cross, cross(b)), Math.max(most.grade, grade(b))];
        if (cross(b) > lim.cross) bad.push(`${s.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${cross(b).toFixed(2)}° across ${lim.what}`);
        if (grade(b) > lim.grade) bad.push(`${s.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${grade(b).toFixed(1)} % along ${lim.what}`);
      });
      console.log(`FORK BANK seed ${seed}, ${s.id}: across ${most.crossWas.toFixed(1)}° → ${most.cross.toFixed(2)}°, along ${most.gradeWas.toFixed(0)} % → ${most.grade.toFixed(1)} %`);
    }
    // ------------------------------------------------------------------ rock: no cliff, no blade
    const faces = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`);
    const ribs = (l: Level) => terrainRibs(l, () => false).map((q) => `(${q.x}, ${q.z})`), oldRibs = new Set(ribs(off));
    expect(faces(on), 'undeclared sheer faces').toEqual([]);
    expect(ribs(on).filter((q) => !oldRibs.has(q)), 'new blades').toEqual([]);
    // ------------------------------------------------------------------ what stands on it
    expect(cleared!.structures, 'built pieces on edited cells').toEqual([]);
    const there = bankDecor.filter((d) => on.decor.some((e) => e.kind === d.kind && Math.hypot(e.pos.x - d.x, e.pos.z - d.z) < 0.002 && Math.abs(e.pos.y - b.height(e.pos.x, e.pos.z)) < 0.12));
    const down = moved.reduce((m, q) => Math.max(m, q.was - q.now), 0), up = moved.reduce((m, q) => Math.max(m, q.now - q.was), 0);
    console.log(`FORK BANK seed ${seed}: ${cells} vertices, down ≤ ${down.toFixed(1)}, up ≤ ${up.toFixed(1)}; ${cleared!.solids.length} trunks and rocks and ${cleared!.decor} plants gone, ${trees} trees off a face or a lip; ${there.length} of ${bankDecor.length} bank plants and stones stand`);
    expect(there.length, 'plants and stones on the banks').toBeGreaterThan(20);
    // Mechanics Lead's standing condition: no enemy post or patrol waypoint within 3 m of an edited cell + exact removed-trunk count
    const nearEnemies: string[] = [];
    for (const e of on.spawns.enemies) {
      const pts = [e.pos, ...(e.patrol ?? [])];
      for (const p of pts) {
        const hit = moved.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3.0);
        if (hit) {
          nearEnemies.push(`enemy ${e.id} (${e.kind ?? 'ninja'}) at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) near edited (${hit.x}, ${hit.z})`);
          break;
        }
      }
    }
    const droppedTrunks = cleared!.solids.filter((s) => s.tag === 'trunk').length + trees;
    console.log(`FORK BANK LEAD seed ${seed}: enemies within 3 m of edited cells = ${nearEnemies.length}; droppedTrunks = ${droppedTrunks}`);
    expect(nearEnemies, 'enemies within 3 m of edited cells').toEqual([]);
    expect(bad.slice(0, 20)).toEqual([]);
  }, 600_000);
});
