// The two keepers of the autumn fork, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('autumnkeepersrows') || env.ROWS === '1') Object.assign(env, { AKEEP: '1', AKEEP_BASE: 'ede15153 + 0.6 s shove (00fecec4)' });
await import('../autumnKeepers.bench.test');
export {};
