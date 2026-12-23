// The archer's draws from 26 to 40 m on main with the 40 m bow, version 3 of the players, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgefar') || env.ROWS === '1') Object.assign(env, { DODGE: 'archer', DODGE_V: '2', DODGE_FROM: '26-40', ST_BASE: '06063303' });
await import('../dodgerates.bench.test');
export {};
