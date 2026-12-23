// TRIAL of the summer stretch for a test runner (never merged to main): it checks the bench, its figures are no result.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('summertrial') || env.ROWS === '1') Object.assign(env, { SUMMER: '1', SUMMER_ORDER: 'A', ST_PLAYER: 'sordinary', ST_KIT: 'nothing', ST_N: '1', ST_TRACE: '1', ST_BASE: 'f632549e, summer' });
await import('../summer.bench.test');
export {};
