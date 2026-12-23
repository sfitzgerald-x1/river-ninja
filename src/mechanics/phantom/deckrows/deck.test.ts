// The footbridge's deck, for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('deckrows') || env.ROWS === '1') Object.assign(env, { DECK: '1', DECK_BASE: '38d38e02, without the tree' });
await import('../deck.bench.test');
export {};
