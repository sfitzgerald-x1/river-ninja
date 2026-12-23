// The maple den (40 fights), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('denrows') || env.ROWS === '1') Object.assign(env, { DEN_BENCH: '1', DEN_BASE: '9b7f5700 (rn/journey-den-on, main 672d07e9)' });
await import('../den.bench.test');
export {};
