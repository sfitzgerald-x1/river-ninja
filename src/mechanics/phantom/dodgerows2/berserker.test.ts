// VERSION 2 of the players: one row of the dodge bench for a test runner (never merged to main): the berserker.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
Object.assign(env, { DODGE: 'berserker', DODGE_V: '2', ST_BASE: '4b78ea7e6' });
await import('../dodgerates.bench.test');
export {};
