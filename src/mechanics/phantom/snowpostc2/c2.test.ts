// Snow Ascent 60 m archer outpost — Count 2 only (20 quiet walks), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('snowpostc2') || env.ROWS === '1') Object.assign(env, { SNOWPOST: '1', SNOWPOST_ONLY: '2', SNOWPOST_BASE: '91cfab6b' });
await import('../snowpost.bench.test');
export {};
