// The archer against version 3 of the players, who RUN PAST HER at 35 m, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('passrows') || env.ROWS === '1') Object.assign(env, { DODGE: 'archer', DODGE_V: '2', DODGE_PASS: '35', DODGE_RUNS: '32', ST_BASE: 'main e3fa52fe, before the roll cure' });
await import('../dodgerates.bench.test');
export {};
