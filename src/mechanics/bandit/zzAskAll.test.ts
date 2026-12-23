// @ts-nocheck
// PROOF ONLY, never to be merged: runs the six zzAsk files ONE AFTER ANOTHER, each in a vitest of its own with one worker: they measure times. Run only this file.
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
it('one after another, twice', () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST')));
  let bad = 0;
  for (const round of [1, 2]) for (const n of ['Cost', 'Stair', 'High']) for (const u of round === 1 ? [100, 40] : [40, 100]) {
    const f = `src/mechanics/bandit/zzAsk${n}${u}.test.ts`, r = spawnSync('npx', ['vitest', 'run', f, '--maxWorkers=1', '--testTimeout=0'], { env, encoding: 'utf8', maxBuffer: 1 << 28 });
    const out = `${r.stdout}\n${r.stderr}`.replace(/\x1b\[[0-9;]*m/g, '').split('\n');
    for (const l of out) if (/^\[(askwork|ask)\]/.test(l)) console.log(`${l.replace(/^\[ask(work)?\]/, `[askwork] round ${round},`)}`);
    const tests = out.find((l) => /^\s+Tests\s/.test(l))?.trim() ?? 'no count';
    console.log(`[askwork] round ${round}, ${f}: ${tests}`);
    if (r.status !== 0) { bad++; for (const l of out.filter((x) => /×|AssertionError|Error:/.test(x)).slice(0, 12)) console.log(`[askwork] ${l.trim()}`); }
  }
  expect(bad).toBe(0);
}, 0);
