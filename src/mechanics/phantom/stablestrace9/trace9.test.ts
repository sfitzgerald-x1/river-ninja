// 1-fight passive trace of stables' yard decent seed 9 on 9cfa791e (Mechanics Lead, 2026-12-24), never merged.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('stablestrace9') || env.ROWS === '1') Object.assign(env, { STABLES_BENCH: '1', STABLES_TRACE_SEED: '9', STABLES_BASE: '9cfa791e' });
await import('../stables.bench.test');
export {};
