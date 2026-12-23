// The far bank's four lines (80 walks, ordinary player who dodges, 6 hearts), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('autumnrows') || env.ROWS === '1') Object.assign(env, { AUTUMN: '1', AUTUMN_N: '20', AUTUMN_BASE: 'deec5cd52' });
await import('../autumn.bench.test');
export {};
