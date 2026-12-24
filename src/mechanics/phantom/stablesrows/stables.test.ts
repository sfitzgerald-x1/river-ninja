// The stables' yard (40 fights with frozen players v4b), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('stablesrows') || env.ROWS === '1') Object.assign(env, { STABLES_BENCH: '1', STABLES_BASE: '9cfa791e' });
await import('../stables.bench.test');
export {};
