// The blue knight alone, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('knightrows') || env.ROWS === '1') Object.assign(env, { KNIGHT_ROW: '1', KNIGHT_BASE: 'f632549e + 8b5dd1e9, the 0.6 s shove' });
await import('../knight.bench.test');
export {};
