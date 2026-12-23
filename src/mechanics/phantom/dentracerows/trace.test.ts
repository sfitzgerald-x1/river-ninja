// Trace of decent player's 3 resets in the maple den (seeds 9, 11, 15), for the Mechanics Lead (2026-12-23), never merged.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('dentracerows') || env.ROWS === '1') Object.assign(env, { DEN_BENCH: '1', DEN_SEEDS: '9,11,15', DEN_TRACE: '1', DEN_BASE: 'dd7098d8' });
await import('../den.bench.test');
export {};
