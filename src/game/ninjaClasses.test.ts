// Every ninja class id in the contract has its own creator in the game: a missing one must fail here, never spawn a red
// ninja unseen (`byClass` falls back to the blade).
import { describe, expect, it } from 'vitest';
import { NINJA_FACTORIES } from './registry';

describe("the game's ninja classes", () => {
  it('every class id of the contract but the runtime-only wisp has a creator of its own', () => {
    const src = Object.values(import.meta.glob('../core/contract.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    const union = /export type NinjaClass = ([^;]+);/.exec(src)![1];
    const ids = [...union.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).filter((c) => c !== 'wisp');
    expect(ids).toContain('sorcerer');
    expect(Object.keys(NINJA_FACTORIES).sort()).toEqual([...ids].sort());
    const makers = Object.values(NINJA_FACTORIES);
    expect(new Set(makers).size).toBe(makers.length);
  });
});
