// Snow Ascent 60 m archer outpost (3 counts), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('snowpostrows') || env.ROWS === '1') Object.assign(env, { SNOWPOST: '1', SNOWPOST_BASE: '3f7383d5' });
await import('../snowpost.bench.test');
export {};
