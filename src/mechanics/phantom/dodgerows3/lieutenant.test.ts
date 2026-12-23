// Class read from: main (its bandit/lieutenant.ts; no commit was given). VERSION 2 of the players only: one row of the dodge bench for a
// test runner (never merged to main): the bandit lieutenant. Alone: his men only change whose turn it is, and he fights without them.
import type { OutsideClass } from '../dodgerates.bench.test';
import { LIEUTENANT } from '../../bandit';
import { BANDIT } from '../../shared/tuning';

const reap = LIEUTENANT.reap;
const row: OutsideClass = {
  cls: 'lieutenant',
  near: 5,
  far: 14,
  rules: {
    // lieutenant.ts attack, bandit.ts openStrike, runAction 'windup' and 'active', strike (the `swipe` is its first step)
    slash: () => ({ sign: 'swipe', live: BANDIT.swing.telegraph, active: BANDIT.swing.active, hits: ['enemySlash'] }),
    // lieutenant.ts attack, runAction (`reaping`), the same strike
    sweep: () => ({ sign: 'swipe', live: reap.telegraph, active: reap.active, hits: ['enemySlash'] }),
  },
};
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgerows3') || env.ROWS === '1') Object.assign(env, { DODGE: 'lieutenant', DODGE_V: '2', ST_BASE: 'f632549e, summer' });
Object.assign(globalThis, { DODGE_CLASS: row });
await import('../dodgerates.bench.test');
