// One counted attempt again, with a trace, for a test runner (never merged to main): Empress's exit -> Gorge without the shrine, half; in the count he got through.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('tracerows') || env.ROWS === '1') Object.assign(env, { STRETCH: 'empress', ST_PLAYER: 'sordinary', ST_KIT: 'half', ST_MID: '0', ST_N: '1', ST_FROM: '2', ST_TRACE: '1', ST_FROZEN: '3ac3e762', ST_BASE: '250045f5d' });
await import('../stretches.bench.test');
export {};
