// COUNTED: one part of a row of the stretch bench for a test runner (never merged to main). HELD for the ordinary player: he is not frozen against a heavy (the Lead, 2026-12-23 03:22).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('countrows') || env.ROWS === '1') Object.assign(env, { STRETCH: 'king2', ST_PLAYER: 'sdecent', ST_KIT: 'nothing', ST_MID: '1', ST_N: '10', ST_FROM: '31', ST_FROZEN: '3ac3e762', ST_BASE: '250045f5d' });
await import('../../../stretches.bench.test');
export {};
