// One row of the stretch bench for a test runner (never merged to main). TRIAL: it checks the bench, its figures are no result.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
Object.assign(env, { STRETCH: 'empress', ST_PLAYER: 'decent', ST_KIT: 'nothing', ST_MID: '0', ST_N: '1', ST_TRACE: '1', ST_BASE: '4b78ea7e6' });
await import('../stretches.bench.test');
export {};
