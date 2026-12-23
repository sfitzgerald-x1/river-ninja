// COUNTED: one part of the summer stretch, red gate to the shrine inside the village gate, for a test runner (never merged to main). HELD for the ordinary player: he is not frozen against the blue knight (a heavy).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('summercount') || env.ROWS === '1') Object.assign(env, { SUMMER: '1', SUMMER_ORDER: 'B', ST_PLAYER: 'sordinary', ST_KIT: 'nothing', ST_N: '20', ST_FROM: '21', ST_FROZEN: '3ac3e762', ST_BASE: 'f632549e, summer' });
await import('../../summer.bench.test');
export {};
