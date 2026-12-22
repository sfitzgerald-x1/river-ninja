// SCRATCH, never for main: runs a bench on GitHub's machines (its settings are in the script: the workflow passes none on)
import { expect, it } from 'vitest';
it('zz-circleguard', { timeout: 20_000_000 }, async () => {
  const name = 'node:child_process', p = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;
  const cp = (await import(/* @vite-ignore */ name)) as { spawn: (c: string, a: string[], o: object) => any };
  const env = Object.fromEntries(Object.entries(p.env).filter(([k]) => !k.startsWith('VITEST') && k !== 'NODE_ENV' && k !== 'TEST'));
  let out = '';
  const code = await new Promise((done) => {
    const c = cp.spawn('bash', ['src/mechanics/combat/zz-circle.sh', 'guard'], { env });
    c.stdout.on('data', (d: unknown) => (out += String(d))); c.stderr.on('data', (d: unknown) => (out += String(d))); c.on('close', done);
  });
  for (let i = 0; i < out.length; i += 60_000) console.log(out.slice(i, i + 60_000));
  expect(code).toBe(0);
});
