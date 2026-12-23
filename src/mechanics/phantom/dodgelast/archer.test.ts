// THE LAST METRES OF HER 40 m BOW (he starts beyond it and runs in), version 2 of the players: one row of the dodge bench for a test runner (never merged to main): the archer.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgelast') || env.ROWS === '1') Object.assign(env, { DODGE: 'archer', DODGE_V: '2', DODGE_FROM: '42-46', DODGE_RUNS: '48', ST_BASE: '4e47257a2 with the 40 m bow af1d5661' });
await import('../dodgerates.bench.test');
export {};
