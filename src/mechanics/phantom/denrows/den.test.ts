// The maple den (40 fights), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('denrows') || env.ROWS === '1') Object.assign(env, { DEN_BENCH: '1', DEN_BASE: '9a9d08ab + dd7098d8 (sorcerer warp + berserk respect)' });
await import('../den.bench.test');
export {};
