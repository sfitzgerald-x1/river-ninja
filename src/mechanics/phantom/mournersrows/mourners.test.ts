// The Mourners' graveyard (40 fights), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('mournersrows') || env.ROWS === '1') Object.assign(env, { MOURNERS_BENCH: '1', MOURNERS_BASE: '17bc7440' });
await import('../mourners.bench.test');
export {};
