// Blue knight Berserk Respect count (60 fights: before, after, noBerserk), for a test runner (never merged to main).
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
if ((env.PATHS ?? '').includes('heavyberserkrows') || env.ROWS === '1') Object.assign(env, { HBERSERK: '1', HBERSERK_BASE: 'cc42a200' });
await import('../heavyBerserk.bench.test');
export {};
