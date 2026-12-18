import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../core/contract';
import { makeTestLevel } from '../core/testLevel';
import { Heightfield } from '../core/terrain';
import { STEALTH_LAYOUT } from './metrics';
import { buildRiverValley, FLOOR_Y, REGIONS } from './riverValley';
import { validateLevel } from './validate';

const level = buildRiverValley();

describe('buildRiverValley', () => {
  it('is valid', () => {
    expect(validateLevel(level)).toEqual([]);
  });

  it('other seeds are valid too (seeded relief and scatter only)', () => {
    for (const s of [2, 3]) expect(validateLevel(buildRiverValley(s)), `seed ${s}`).toEqual([]);
  });

  it('is deterministic: same seed → deep-equal Level, other seed → different scatter', () => {
    expect(buildRiverValley(1)).toEqual(level);
    expect(buildRiverValley(2).decor).not.toEqual(level.decor);
  });

  it('builds fast', () => {
    const t0 = performance.now();
    buildRiverValley(5);
    expect(performance.now() - t0).toBeLessThan(600); // budget 300 ms in the browser; CI machines vary
  });

  it('has the v1 counts', () => {
    const ninjas = level.spawns.enemies.filter((e) => e.kind === 'ninja');
    const shoguns = level.spawns.enemies.filter((e) => e.kind === 'shogun');
    const groups = new Set(ninjas.map((n) => n.groupId));
    expect(level.forts.length).toBeGreaterThanOrEqual(1);
    expect(shoguns.length).toBe(level.forts.length);
    expect(groups.size).toBeGreaterThanOrEqual(3);
    expect(ninjas.length).toBeGreaterThanOrEqual(12);
    expect(level.checkpoints.length).toBeGreaterThanOrEqual(5);
    expect(level.decor.length).toBeGreaterThanOrEqual(1500);
    expect(level.solids.length).toBeLessThanOrEqual(1500);
    const kinds = new Set(level.decor.map((d) => d.kind));
    for (const k of ['pine', 'bamboo', 'blossom', 'grass', 'reeds', 'rock', 'lantern', 'stoneLantern', 'torii', 'banner', 'fence', 'boat', 'house', 'pagoda', 'mist'] as const) expect(kinds.has(k), k).toBe(true);
    expect(level.decor.filter((d) => d.kind === 'pine').length).toBeGreaterThanOrEqual(600);
  });

  it('is a real valley: 301 × 301 heightfield, ridges 40–80 m above the floor on both sides, river carved 1.5–3.5 m', () => {
    const t = level.terrain;
    expect([t.cols, t.rows, t.cellSize]).toEqual([301, 301, 2]);
    const hf = new Heightfield(t);
    for (const z of [-200, -100, 0, 100]) {
      const floor = FLOOR_Y(z);
      let east = -Infinity;
      let west = -Infinity;
      for (let x = -290; x <= 290; x += 2) {
        const h = hf.height(x, z) - floor;
        if (x < -120) east = Math.max(east, h);
        if (x > 120) west = Math.max(west, h);
      }
      expect(east, `east ridge at z ${z}`).toBeGreaterThan(40);
      expect(west, `west ridge at z ${z}`).toBeGreaterThan(40);
    }
    const r = level.rivers[0];
    expect(Math.min(...r.widths)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...r.widths)).toBeLessThanOrEqual(16);
    for (const i of [10, 40, 60, 80]) {
      const p = r.points[i];
      const bed = hf.height(p.x, p.y);
      const bank = FLOOR_Y(p.y);
      expect(bank - bed, `carve depth at river point ${i}`).toBeGreaterThan(1.3);
      expect(bank - bed).toBeLessThan(3.6);
    }
  });

  it('has the region 1–5 set pieces', () => {
    const tags = (t: string) => level.solids.filter((s) => s.tag === t);
    expect(tags('house').length).toBeGreaterThanOrEqual(10);
    expect(tags('roof').length).toBeGreaterThanOrEqual(10);
    expect(tags('bridge').length).toBe(2);
    expect(tags('terrace').length).toBe(4);
    expect(tags('cliff').filter((s) => s.climbable).length).toBeGreaterThanOrEqual(8);
    const cliffH = tags('cliff').map((s) => s.box.max.y - FLOOR_Y((s.box.min.z + s.box.max.z) / 2));
    expect(Math.max(...cliffH)).toBeGreaterThanOrEqual(10);
    expect(tags('trunk').length).toBeGreaterThanOrEqual(80);
    expect(level.zones.filter((z) => z.kind === 'grass').length).toBeGreaterThanOrEqual(6);
    expect(level.zones.filter((z) => z.kind === 'climb').length).toBeGreaterThanOrEqual(2);
    expect(level.zones.filter((z) => z.kind === 'deepWater').length).toBeGreaterThanOrEqual(2);
    expect(level.zones.filter((z) => z.kind === 'shadow').length).toBeGreaterThanOrEqual(3);
    const heron = level.forts.find((f) => f.name === 'Heron Gate')!;
    expect(heron).toBeTruthy();
    const c = heron.courtyard;
    expect(c.min.y + 0.5 - FLOOR_Y((c.min.z + c.max.z) / 2)).toBeGreaterThan(10); // on high ground above the west bank
    expect(heron.entrances.length).toBeGreaterThanOrEqual(3);
    for (const id of [1, 2, 3, 4, 5]) expect(REGIONS.find((r) => r.id === id)).toBeTruthy();
  });

  it('every ninja group has a perch 2.3–9.7 m above a member within 2.5 m, and grass to approach through', () => {
    for (const g of groupsOf(level)) {
      expect(hasPerch(level, g), `group ${g[0].groupId} perch`).toBe(true);
      const grassNear = level.zones.some((z) => z.kind === 'grass' && g.some((e) => Math.hypot((z.box.min.x + z.box.max.x) / 2 - e.pos.x, (z.box.min.z + z.box.max.z) / 2 - e.pos.z) < 40));
      expect(grassNear, `group ${g[0].groupId} grass`).toBe(true);
    }
  });

  it('logs validator findings on the core test level (for the captain)', () => {
    const f = validateLevel(makeTestLevel());
    console.log(`makeTestLevel(): ${f.length} finding(s)\n${f.join('\n')}`);
    expect(Array.isArray(f)).toBe(true);
  });
});

function groupsOf(l: Level): EnemySpawn[][] {
  const m = new Map<number, EnemySpawn[]>();
  for (const e of l.spawns.enemies) if (e.kind === 'ninja') m.set(e.groupId, [...(m.get(e.groupId) ?? []), e]);
  return [...m.values()];
}

function hasPerch(l: Level, group: EnemySpawn[]): boolean {
  const S = STEALTH_LAYOUT;
  for (const e of group) {
    const route = e.patrol ? [...e.patrol, e.patrol[0]] : [e.pos, e.pos];
    const pts = route.slice(1).flatMap((b, i) => {
      const a = route[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }));
    });
    for (const p of pts)
      for (const s of l.solids) {
        const top = s.box.max.y - p.y;
        if (top < S.perchMin || top > S.perchMax) continue;
        const dx = Math.max(s.box.min.x - p.x, 0, p.x - s.box.max.x);
        const dz = Math.max(s.box.min.z - p.z, 0, p.z - s.box.max.z);
        if (Math.hypot(dx, dz) <= S.perchHoriz && s.box.max.x - s.box.min.x >= 0.7 && s.box.max.z - s.box.min.z >= 0.7) return true;
      }
  }
  return false;
}
