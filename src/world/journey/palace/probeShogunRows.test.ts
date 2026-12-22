// PROBE, never merged: `shogunFight.test.ts` with its rows on, fights 1 to 20 of each player, for a machine that takes no settings from outside.
/* eslint-disable @typescript-eslint/no-explicit-any */
const env = ((globalThis as any).process?.env ?? {}) as Record<string, string | undefined>;
Object.assign(env, { SHOGUN_ROWS: '1', FIGHTS: '20', FIGHT_FROM: '1' });
await import('./shogunFight.test');
export {};
