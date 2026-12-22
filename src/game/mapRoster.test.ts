// Spawn ids are never used again for another enemy: a save names its dead by id. For every edition of the map
// (mapEdition.ts) mapRosters/edition<N>.json lists the enemies it had; today's map may drop one, but an id it still uses
// must be the same class of enemy in the same place.
//   A part of the map that was moved as a whole: name it in MOVED. A deliberate swap that keeps its id: name it in SWAPS.
//   A new edition: `MAP_ROSTER=1 npx vitest run src/game/mapRoster.test.ts` records it.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../core/contract';
import { buildJourney } from '../world';
import { MAP_EDITIONS } from './mapEdition';

// (no Node types in this project: the few file calls it needs)
type FS = { existsSync(p: URL): boolean; readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { existsSync, readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;

/** [id, class or boss, x, y, z] */
type Row = [number, string, number, number, number];
/** Everything that stood at z ≥ `fromZ` on editions up to `upTo` has since moved by (x, y, z), in metres. */
interface Moved { upTo: number; fromZ: number; by: [number, number, number] }
const MOVED: Moved[] = [];
/** Ids given to another enemy on purpose, and why. */
const SWAPS: Record<number, string> = {};
/** The same enemy, posted a little differently (m). */
const NEAR = 25;

const row = (e: EnemySpawn): Row => [e.id, e.boss ?? (e.kind === 'shogun' ? 'shogun' : (e.class ?? 'blade')), Math.round(e.pos.x), Math.round(e.pos.y), Math.round(e.pos.z)];

export function reusedIds(old: readonly Row[], now: readonly Row[], edition: number, moved: readonly Moved[], swaps: Record<number, string>): string[] {
  const today = new Map(now.map((r) => [r[0], r]));
  const out: string[] = [];
  for (const [id, kind, x, y, z] of old) {
    const t = today.get(id);
    if (!t || swaps[id]) continue;
    const at = [x, y, z];
    for (const m of moved) if (edition <= m.upTo && z >= m.fromZ) m.by.forEach((d, i) => (at[i] += d));
    const off = Math.hypot(t[2] - at[0], t[3] - at[1], t[4] - at[2]);
    if (t[1] !== kind) out.push(`enemy ${id} was a ${kind} on edition ${edition}, now a ${t[1]}: give the new one its own id`);
    else if (off > NEAR) out.push(`enemy ${id} (${kind}) is ${Math.round(off)} m from its place on edition ${edition}: give the new one its own id, or name the move`);
  }
  return out;
}

const file = (edition: number) => new URL(`./mapRosters/edition${edition}.json`, import.meta.url);

describe('spawn ids across the map’s editions', () => {
  it('no enemy of today’s journey has the id of a different one from an earlier edition', () => {
    const now = buildJourney(1).spawns.enemies.map(row).sort((a, b) => a[0] - b[0]);
    const latest = MAP_EDITIONS[MAP_EDITIONS.length - 1].edition;
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MAP_ROSTER) writeFileSync(file(latest), `[\n${now.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
    for (const { edition } of MAP_EDITIONS) {
      expect(existsSync(file(edition)), `edition ${edition} has no roster: see mapEdition.ts`).toBe(true);
      expect(reusedIds(JSON.parse(readFileSync(file(edition), 'utf8')) as Row[], now, edition, MOVED, SWAPS)).toEqual([]);
    }
  }, 120_000);

  it('finds an id given to another class or another place; allows a dropped enemy, a named move and a named swap', () => {
    const old: Row[] = [[1, 'blade', 0, 0, 0], [2, 'blade', 0, 0, 100], [3, 'heavy', 0, 0, 200], [4, 'blade', 0, 0, 0]];
    expect(reusedIds(old, [[1, 'blade', 10, 0, 0], [2, 'blade', 0, 12, 100], [3, 'heavy', 0, 0, 200]], 1, [], {})).toEqual([]);
    expect(reusedIds(old, [[1, 'phantom', 0, 0, 0]], 1, [], {})[0]).toContain('enemy 1 was a blade');
    const moved: Row[] = [[2, 'blade', 0, 12, 400], [3, 'heavy', 0, 12, 500]];
    expect(reusedIds(old, moved, 1, [], {})).toHaveLength(2);
    expect(reusedIds(old, moved, 1, [{ upTo: 1, fromZ: 50, by: [0, 12, 300] }], {})).toEqual([]);
    expect(reusedIds(old, [[1, 'phantom', 0, 0, 0]], 1, [], { 1: 'the village red became a phantom' })).toEqual([]);
  });
});
