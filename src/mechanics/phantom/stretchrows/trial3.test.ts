// One row of the stretch bench for a test runner (never merged to main). TRIAL: it checks the bench, its figures are no result.
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
Object.assign(env, { STRETCH: 'opening', ST_PLAYER: 'sordinary', ST_KIT: 'nothing', ST_MID: '1', ST_N: '2', ST_TRACE: '1', ST_BASE: '4b78ea7e6' });
await import('../stretches.bench.test');
export {};
