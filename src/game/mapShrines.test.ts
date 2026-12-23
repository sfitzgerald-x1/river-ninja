// No resume point disappears from the journey without an entry in Level.retiredShrines, and no entry sends an old save across a
// gate or a seal. mapRosters/shrines.json lists every resume point the journey has ever had, where it first stood.
//   A new one: `MAP_SHRINES=1 npx vitest run src/game/mapShrines.test.ts` adds it; nothing is ever taken off the list.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level } from '../core/contract';
import { box3 } from '../core/math';
import { buildJourney } from '../world';
import { resumePointsOf } from './resume';
import { bossExitProblems, retiredShrineProblems, type FormerPoint } from './shrineBarriers';

type FS = { existsSync(p: URL): boolean; readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { existsSync, readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
/** [id, name, x, y, z] */
type Row = [number, string, number, number, number];
const FILE = new URL('./mapRosters/shrines.json', import.meta.url);
const r1 = (v: number): number => Math.round(v * 10) / 10;

describe('the journey’s resume points across its updates', () => {
  it('each one it ever had is still there, or has an entry that keeps him in his compartment; every exit is sound', () => {
    const l = buildJourney(1);
    const old: Row[] = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as Row[]) : [];
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MAP_SHRINES) {
      for (const c of resumePointsOf(l)) if (!old.some((r) => r[0] === c.id)) old.push([c.id, c.name ?? '', r1(c.pos.x), r1(c.pos.y), r1(c.pos.z)]);
      writeFileSync(FILE, `[\n${old.sort((a, b) => a[0] - b[0]).map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
    }
    expect(old.length).toBeGreaterThan(0);
    expect(resumePointsOf(l).filter((c) => !old.some((r) => r[0] === c.id)).map((c) => c.name), 'record the new ones: see the top of this file').toEqual([]);
    expect(retiredShrineProblems(l, old.map(([id, , x, y, z]) => ({ id, pos: { x, y, z } })))).toEqual([]);
    expect(bossExitProblems(l)).toEqual([]);
  }, 120_000);

  it('every mini-boss’s exit is sound on the other two seeds as well', () => {
    for (const seed of [2, 3]) expect(bossExitProblems(buildJourney(seed)), `seed ${seed}`).toEqual([]);
  }, 300_000);

  it('finds a missing entry, one across an arena or a gate, one that leads ahead or to the start; allows an earlier one where none is left', () => {
    const p = (id: number, z: number): Checkpoint => ({ id, pos: { x: 0, y: 0, z }, shrine: true });
    const was: FormerPoint[] = [{ id: 9, pos: { x: 0, y: 0, z: 60 } }];
    // an arena at z 0 and a barred gate at z 100
    const faults = (points: Checkpoint[], retiredShrines?: Level['retiredShrines']) =>
      retiredShrineProblems({ checkpoints: points, retiredShrines, forts: [{ id: 1, courtyard: box3(-9, 0, -9, 9, 5, 9) }], barredGates: [{ id: 3, bar: [box3(-3, 0, 100, 3, 4, 100.5)] }] } as unknown as Level, was).join();
    expect(faults([p(1, -50)])).toContain('gone without an entry');
    expect(faults([p(1, -50), p(2, 80)], [{ id: 9, to: 1 }])).toContain("leads to 1, across fort 1's arena, though 2 stands");
    expect(faults([p(1, -50), p(2, 80)], [{ id: 9, to: 2 }])).toBe(''); // a later one in the same compartment
    expect(faults([p(1, -50), p(4, 130)], [{ id: 9, to: 4 }])).toContain('leads ahead to 4, across barred gate 3');
    expect(faults([p(1, -50), p(4, 130)], [{ id: 9, to: 1 }])).toBe(''); // none is left in it: the earlier one
    expect(faults([p(1, -50)], [{ id: 9, to: null }])).toContain('though earlier points remain');
    expect(faults([p(9, 60)])).toBe('');
    // to an exit: only from beyond that boss's arena, where nobody stands who has not beaten him
    const exit: Checkpoint = { id: 5, pos: { x: 0, y: 0, z: 30 }, bossExit: 1 };
    expect(faults([exit], [{ id: 9, to: 5 }])).toBe('');
    was[0].pos.z = 5;
    expect(faults([exit], [{ id: 9, to: 5 }])).toContain('need not have earned');
  });
});
