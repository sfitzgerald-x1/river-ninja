// One archer of the probe archerposts.bench for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('postrows') || env.ROWS === '1') Object.assign(env, { POST: '2101' });
await import('../archerposts.bench.test');
export {};
