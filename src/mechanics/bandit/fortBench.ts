// BENCH: the King's REAL arena-1 fort (buildAscent: the game's own setup, post archers as the game places them) moved
// so its court sits where the bench fixture's court does (court centre at the origin, floor at y 0): the bench bots'
// court-relative coordinates then apply unchanged. Only the King's group and the fort's allies (EnemySpawn.fortId) are
// kept. fight(kind, seed, { camp: 'fort' }). World coordinates = bench coordinates − FORT_BENCH_SHIFT.
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { buildAscent } from '../../world/ascent';
/** The shift applied to the world's fort (bench = world + shift). */
export const FORT_BENCH_SHIFT = { x: 0, y: -6, z: 140 };
const D = FORT_BENCH_SHIFT;
/** Direction vectors (not positions): never shifted. */
const SKIP = new Set(['dir', 'normal', 'wallNormal', 'vel', 'facing']);
function shift(o: unknown): void {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) {
    for (const e of o) shift(e);
    return;
  }
  const r = o as Record<string, unknown>;
  if (typeof r.x === 'number' && typeof r.z === 'number') {
    r.x = (r.x as number) + D.x;
    r.z = (r.z as number) + D.z;
    if (typeof r.y === 'number') r.y = (r.y as number) + D.y;
  }
  for (const [k, v] of Object.entries(r)) if (v && typeof v === 'object' && !SKIP.has(k)) shift(v);
}
/** PROOF ONLY: another level to take his fort from (the journey's), and which of its versions. */
export const BENCH_OF: { build: (() => Level) | null; key: string } = { build: null, key: '' };
const kept = new Map<string, Level>();
/** The fort bench level (a fresh copy each call; `extra` solids added). */
export function fortBenchLevel(extra: Solid[] = []): Level {
  let cached = kept.get(BENCH_OF.key);
  if (!cached) {
    const lv = (BENCH_OF.build ?? (() => buildAscent(1)))();
    const king = lv.spawns.enemies.find((e) => e.boss === 'banditKing')!;
    const fortId = (king as EnemySpawn & { fortId?: number }).fortId;
    // his fight: his own group and his fort's archers. Others may carry the fort's id only to leave when he falls (the two
    // bandits at the foot of the stairs, group 13, 39 m from his court): never part of the measured fight
    lv.spawns.enemies = lv.spawns.enemies.filter((e) => e.groupId === king.groupId || ((e as EnemySpawn & { fortId?: number }).fortId === fortId && e.class === 'archer'));
    const rivers = lv.rivers;
    lv.rivers = [];
    const terrain = lv.terrain;
    (lv as unknown as { terrain: unknown }).terrain = null;
    shift(lv);
    terrain.originX += D.x;
    terrain.originZ += D.z;
    terrain.heights = terrain.heights.map((h) => h + D.y);
    lv.terrain = terrain;
    for (const r of rivers) {
      for (const p of r.points) {
        p.x += D.x;
        p.y += D.z;
      }
      r.surfaceY = r.surfaceY.map((y) => y + D.y);
    }
    lv.rivers = rivers;
    kept.set(BENCH_OF.key, (cached = lv));
  }
  const lv = structuredClone(cached);
  lv.solids.push(...extra);
  return lv;
}
