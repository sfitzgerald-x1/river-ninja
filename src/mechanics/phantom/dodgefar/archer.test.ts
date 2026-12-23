// HER 40 m BOW, version 2 of the players: one row of the dodge bench for a test runner (never merged to main): the archer.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgefar') || env.ROWS === '1') Object.assign(env, { DODGE: 'archer', DODGE_V: '2', DODGE_FROM: '26-40', ST_BASE: 'c2d06c3ee' });
await import('../dodgerates.bench.test');
export {};
