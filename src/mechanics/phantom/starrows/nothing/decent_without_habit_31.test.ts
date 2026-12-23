// COUNTED: from the Empress's exit to the Gorge shrine WITHOUT the shrine on the way, on a head with the archers' shuriken rule, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('starrows') || env.ROWS === '1') Object.assign(env, { STRETCH: 'empress', ST_PLAYER: 'sdecent', ST_KIT: 'nothing', ST_MID: '0', ST_N: '30', ST_FROM: '31', ST_FROZEN: '3ac3e762', ST_BASE: '1aaa4907', ST_HABIT: '0' });
await import('../../stretches.bench.test');
export {};
