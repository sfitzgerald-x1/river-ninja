// Class read from: rn/wanderer 7dff076a. VERSION 2 of the players only: one row of the dodge bench for a test runner (never merged to
// main): the ronin of the road. Alone, on the 30 m round his post that he has when a level draws him no ground: he needs nothing more.
import type { OutsideClass } from '../dodgerates.bench.test';
import { BODY_SIZE } from '../../../core/contract';
import { COMBAT } from '../../shared/tuning';
import { WANDERER } from '../../wanderer/tuning';

const { draw, cut, flee, view } = WANDERER, HIM = BODY_SIZE.player.radius;
const row: OutsideClass = {
  cls: 'wanderer',
  near: 5,
  far: 14,
  rules: {
    // wanderer.ts start, runAction 'drawTell' (strikesNow may hold it up to view.hold longer), lockLane (the longest run), runLunge.
    // 'spent' too: a run stopped on its first step
    rush: () => ({ sign: 'active', acts: ['lunge', 'spent'], live: draw.tell, hold: view.hold, active: 0, hits: ['enemyRush'], travel: { speed: draw.speed, longest: (draw.maxRange + 2 + draw.past) / draw.speed, reach: draw.lead + HIM } }),
    // … runAction 'cutTell' (the same hold) and 'cut', swing (the `swipe` is its first step)
    slash: () => ({ sign: 'swipe', live: cut.tell, hold: view.hold, active: cut.active, hits: ['enemySlash'] }),
    // … startThrow, runAction 'throwTell' (never held: throwHolds drops it), release; combat/shuriken.ts (its life and radius)
    throw: () => ({ sign: 'throw', live: flee.tell, active: 0, hits: ['enemyShuriken'], travel: { speed: flee.speedOf, longest: COMBAT.shurikenLife, reach: HIM + COMBAT.shurikenRadius } }),
  },
};
const env = (globalThis as unknown as { process: { env: Record<string, string> } }).process.env;
// (only when a test runner has asked for this folder by name, or ROWS=1: in an ordinary test run it is skipped)
if ((env.PATHS ?? '').includes('dodgerows3') || env.ROWS === '1') Object.assign(env, { DODGE: 'wanderer', DODGE_V: '2', ST_BASE: 'f632549e, summer' });
Object.assign(globalThis, { DODGE_CLASS: row });
await import('../dodgerates.bench.test');
