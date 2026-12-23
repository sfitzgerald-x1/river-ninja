// VERSION 2 of the players: one row of the dodge bench for a test runner (never merged to main): the berserker.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgerows2') || env.ROWS === '1') Object.assign(env, { DODGE: 'berserker', DODGE_V: '2', ST_BASE: 'f632549e, summer' });
await import('../dodgerates.bench.test');
export {};
