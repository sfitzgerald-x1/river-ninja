// THE MISSING ROLLS against the heavy, version 2 of the players: one row of the dodge bench for a test runner (never merged to main): the heavy.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgeheavy') || env.ROWS === '1') Object.assign(env, { DODGE: 'heavy', DODGE_V: '2', ST_BASE: 'c2d06c3ee' });
await import('../dodgerates.bench.test');
export {};
