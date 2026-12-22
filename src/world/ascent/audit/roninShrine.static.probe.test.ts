// PROBE (arena audit, fact-finding; not a gate): the Hollow Ronin's shrine on the journey — the two arena rules it fails,
// re-run here with their REASONS (validate.ts `arenaProblems` is not exported; these are copies of its two rows), per seed.
// Run: SEEDS=1,2,3 npx vitest run --maxWorkers=1 src/world/ascent/audit/roninShrine.static.probe.test.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { box3, boxContainsXZ } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { arenasOf } from '../arenas';
import { buildJourney } from '../journey';

const SEEDS = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const OUT = process.env.AUDIT_OUT ?? '/tmp';
const T = { timeout: 1_200_000 };
const r2 = (v: number) => Math.round(v * 100) / 100;

export function facts(level: Level) {
  const phys = new PhysicsWorld({ ...level, solids: level.solids.slice() });
  const A = arenasOf(level).find((a) => a.stop === 'A3')!;
  const f = level.forts.find((q) => q.id === A.fortId)!;
  const c = f.courtyard;
  const y = A.floorY;
  const decks = A.decks.map((id) => {
    const s = level.solids.find((q) => q.id === id) as Solid;
    const b = s.box;
    const w = b.max.x - b.min.x, d = b.max.z - b.min.z;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const head = box3(cx - 0.85, b.max.y + 0.02, cz - 0.85, cx + 0.85, b.max.y + 3, cz + 0.85);
    const free = phys.isFree(head);
    const over = phys.querySolids(head).map((q) => `${q.id}:${q.tag}`);
    return { id, tag: s.tag, box: [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(r2), w: r2(w), d: r2(d), top: r2(b.max.y - y), wideOk: w >= 2 - 1e-6 && d >= 2 - 1e-6, headFree: free, over, usable: w >= 2 - 1e-6 && d >= 2 - 1e-6 && free };
  });
  const cells: { x: number; z: number; dirs: number[]; why: string[]; nearest: string[] }[] = [];
  for (let x = c.min.x + 0.5; x <= c.max.x - 0.5; x += 1)
    for (let z = c.min.z + 0.5; z <= c.max.z - 0.5; z += 1) {
      if (!phys.isFree(box3(x - 0.35, y + 0.4, z - 0.35, x + 0.35, y + 1.7, z + 0.35))) continue;
      const dirs: number[] = [];
      const why: string[] = [];
      for (let k = 0; k < 8; k++) {
        const tx = x + Math.sin((k * Math.PI) / 4) * 4, tz = z + Math.cos((k * Math.PI) / 4) * 4;
        const hit = phys.raycast({ x, y: y + 1, z }, { x: tx, y: y + 1, z: tz });
        const h = hit ? `${hit.solid ? `${hit.solid.id}:${hit.solid.tag}` : 'terrain'}@${r2(Math.hypot(hit.point.x - x, hit.point.z - z))}` : 'clear';
        if (!boxContainsXZ(c, tx, tz) && !f.entrances.some((e) => boxContainsXZ(e, tx, tz))) { why.push(`${k * 45}° OUT OF COURT BOX (ray: ${h})`); continue; }
        if (hit) why.push(`${k * 45}° ${h}`);
        else dirs.push(k), why.push(`${k * 45}° open`);
      }
      const pocket = dirs.length === 0 || dirs.length === 1 || (dirs.length === 2 && ((dirs[1] - dirs[0]) % 8 === 1 || (dirs[0] - dirs[1] + 8) % 8 === 1));
      if (!pocket) continue;
      const nearest = phys.querySolids(box3(x - 3, y + 0.1, z - 3, x + 3, y + 3, z + 3)).map((s) => ({ s, d: Math.hypot(Math.max(s.box.min.x - x, 0, x - s.box.max.x), Math.max(s.box.min.z - z, 0, z - s.box.max.z)) })).sort((p, q) => p.d - q.d).slice(0, 6).map((q) => `${q.s.id}:${q.s.tag} top+${r2(q.s.box.max.y - y)} ${r2(q.d)}m`);
      cells.push({ x: r2(x), z: r2(z), dirs: dirs.map((k) => k * 45), why, nearest });
    }
  const B = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map(r2);
  const boss = level.spawns.enemies.find((e) => e.id === f.bossSpawnId)!;
  return {
    floorY: y, courtyard: B(c), sealInside: f.sealInside ? B(f.sealInside) : null, bounds: B(f.bounds), gate: f.gate ? B(f.gate) : null, seal: f.seal?.map(B), entrances: f.entrances.map(B), shrine: f.shrine,
    boss: { id: boss.id, pos: boss.pos }, squad: level.spawns.enemies.filter((e) => e.groupId === boss.groupId && e.id !== boss.id).map((e) => ({ id: e.id, cls: e.class, pos: e.pos })),
    decks, cells,
    court: phys.querySolids(box3(f.bounds.min.x, y + 0.1, f.bounds.min.z, f.bounds.max.x, y + 14, f.bounds.max.z)).map((s) => `${s.id}:${s.tag} [${B(s.box).join(', ')}]`),
  };
}

describe("PROBE: the Ronin's shrine, the two failing rows with reasons", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, T, () => {
      const F = facts(buildJourney(seed));
      mkdirSync(OUT, { recursive: true });
      writeFileSync(`${OUT}/static-s${seed}.json`, JSON.stringify(F, null, 1));
      const bad = F.decks.filter((d) => !d.usable);
      console.log(`AUDIT seed ${seed}: decks listed ${F.decks.length}, not usable ${bad.length} [${bad.map((d) => d.id).join(',')}], dead-end cells ${F.cells.length} [${F.cells.map((q) => `(${q.x},${q.z})`).join(' ')}]`);
      expect(F.decks.length).toBeGreaterThan(0);
    });
});
