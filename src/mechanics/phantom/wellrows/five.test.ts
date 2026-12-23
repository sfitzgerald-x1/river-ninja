// The first well, ten runs for a test runner (never merged to main): with the answer to the wisps' charge.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('wellrows') || env.ROWS === '1') Object.assign(env, { WELL: '1', WELL_WISP: '1', WELL_N: '10', WELL_BUILD: 'd7f1a524' });
await import('../well.bench.test');
export {};
