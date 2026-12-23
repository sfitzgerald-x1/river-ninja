// What the tests over the map's editions share: the recorded files in mapRosters/, and what an edition's `changed` names.
// (mapRoster.test.ts: the enemies; mapThings.test.ts: everything else a save names by number; mapEditionPalace.test.ts.)
import type { EnemySpawn } from '../core/contract';
import type { MapEdition } from './mapEdition';

// (no Node types in this project: the few file calls it needs)
type FS = { existsSync(p: URL): boolean; readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { existsSync, readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;

/** MAP_ROSTER=1: this run records what the built map has. */
export const RECORDING = !!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MAP_ROSTER;

/** [id, class or boss, group, x, y, z] */
export type Row = [number, string, number, number, number, number];
/** An edition's enemies, as recorded. */
export interface Roster { edition: number; rows: readonly Row[] }

/** Everything that stood at z ≥ `fromZ` on editions up to `upTo` has since moved by (x, y, z), in metres. */
export interface Moved { upTo: number; fromZ: number; by: [number, number, number] }
/** The parts of the map that were moved as a whole: for enemies and for things alike. */
export const MOVED: Moved[] = [
  { upTo: 3, fromZ: 658, by: [0, 12, 0] }, // the valley lifts everything north of it, the whole palace included
];
/** The same enemy or thing, put a little differently (m). Anything more is a move to be named, or another one. */
export const NEAR = 3;

export const r1 = (v: number): number => Math.round(v * 10) / 10;
export const rowOf = (e: EnemySpawn): Row => [e.id, e.boss ?? (e.kind === 'shogun' ? 'shogun' : (e.class ?? 'blade')), e.groupId, r1(e.pos.x), r1(e.pos.y), r1(e.pos.z)];

/** Where a place recorded on `edition` lies today, after the named moves. */
export function placeToday([x, y, z]: readonly [number, number, number], edition: number, moved: readonly Moved[]): [number, number, number] {
  const at: [number, number, number] = [x, y, z];
  for (const m of moved) if (edition <= m.upTo && z >= m.fromZ) m.by.forEach((d, i) => (at[i] += d));
  return at;
}
export const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Does this `changed` name the enemy, by his group or by an id range? (The group is the one he has TODAY, as in `carryOver`.) */
export const names = (changed: MapEdition['changed'], id: number, group: number): boolean =>
  !!changed.groups?.includes(group) || !!changed.ids?.some(([a, b]) => id >= a && id <= b);

const file = (name: string): URL => new URL(`./mapRosters/${name}.json`, import.meta.url);
/** A recorded file's rows, or null where there is none. */
export const readRows = <R>(name: string): R[] | null => (existsSync(file(name)) ? (JSON.parse(readFileSync(file(name), 'utf8')) as R[]) : null);
export const writeRows = (name: string, rows: readonly unknown[]): void => writeFileSync(file(name), `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);

/** The recorded enemies of each edition, in the editions' order. */
export const rostersOf = (editions: readonly MapEdition[]): Roster[] =>
  editions.map(({ edition }) => {
    const rows = readRows<Row>(`edition${edition}`);
    if (!rows) throw new Error(`edition ${edition} has no roster: see mapEdition.ts`);
    return { edition, rows };
  });
