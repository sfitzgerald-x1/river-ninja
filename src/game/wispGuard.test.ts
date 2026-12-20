import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../core/contract';
import type { EnemyFactory } from '../mechanics/shared/enemy';
import { rejectWispSpawns } from './wispGuard';

describe('authored wisp spawns are rejected (wisps are runtime actors of the Ronin fight)', () => {
  const made: number[] = [];
  const inner = ((spawn: EnemySpawn) => {
    made.push(spawn.id);
    return null as never;
  }) as unknown as EnemyFactory;
  const guarded = rejectWispSpawns(inner);
  const level = {} as Level;
  const deps = {} as Parameters<EnemyFactory>[2];

  it('passes every other class through unchanged', () => {
    for (const c of [undefined, 'blade', 'archer', 'phantom', 'heavy', 'bandit'] as const) {
      guarded({ id: 7, kind: 'ninja', class: c } as EnemySpawn, level, deps);
    }
    expect(made).toEqual([7, 7, 7, 7, 7, 7]);
  });

  it("throws on class 'wisp' instead of spawning a blade", () => {
    expect(() => guarded({ id: 42, kind: 'ninja', class: 'wisp' } as EnemySpawn, level, deps)).toThrow(/runtime actor/);
    expect(made).not.toContain(42);
  });
});
