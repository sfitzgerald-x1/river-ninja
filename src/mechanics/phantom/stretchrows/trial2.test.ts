// One row of the stretch bench for a test runner (never merged to main). TRIAL: it checks the bench, its figures are no result.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('stretchrows') || env.ROWS === '1') Object.assign(env, { STRETCH: 'empress', ST_PLAYER: 'decent', ST_KIT: 'nothing', ST_MID: '0', ST_N: '1', ST_TRACE: '1', ST_BASE: 'c2d06c3ee' });
await import('../stretches.bench.test');
export {};
