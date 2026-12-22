// HE DOES NOT HOLD HIS MATES BACK. His fire takes a place in the squad's schedule, where no mate may land a blow within 0.25 s of
// it. Booked from the soonest to the latest a bolt could meet anybody, it kept two bandits from a quarter of their blows (51 wound
// up a minute, 71 with him silent) and made their camp EASIER with him than without. Only the real arrival is booked now.
import { expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { createBandit } from '../bandit';
import { fight, type BotMaker } from '../combat/bench';
import { createPlayer } from '../player';
import { sorcererBot } from './bots';
import { createSorcerer } from './index';

vi.setConfig({ testTimeout: 300_000 });
const HIM = 960; // (the bench's first id)

it('two bandits beside him wind up at least 55 blows a minute, and a blow and a bolt never land together', () => {
  let [tells, time, closest, casts, rings] = [0, 0, Infinity, 0, 0];
  const play = sorcererBot('decent', { first: 'reds' });
  for (let k = 0; k < 60; k++) {
    let last: { t: number; his: boolean } | null = null;
    const bot: BotMaker = (rng) => {
      const b = play(rng);
      return (s) => {
        if (s.enemies.some((v) => v.id !== HIM)) time += FIXED_DT;
        for (const e of s.events) {
          const p = e.p as { attackerId?: number; targetId?: number; enemyId?: number; ownerId?: number; kind?: string };
          if (e.type === 'enemyTelegraph' && p.enemyId !== HIM) tells++;
          if (e.type === 'throw' && p.ownerId === HIM) casts++;
          if (e.type === 'groundTellLit' && p.ownerId === HIM) rings++;
          if (e.type !== 'hit' || p.targetId !== s.me.id) continue;
          const his = p.attackerId === HIM;
          if (last && last.his !== his) closest = Math.min(closest, e.time - last.t);
          last = { t: e.time, his };
        }
        return b(s);
      };
    };
    fight({ player: createPlayer, enemy: createBandit, enemyAt: (i) => (i ? createBandit : createSorcerer), bot, size: 3, ground: 'flat', approach: 12, radius: 3, vary: true, seed: 1001 + k, maxTime: 60 });
  }
  const rate = (60 * tells) / time;
  console.log(`[sorcerer] two bandits beside him: ${rate.toFixed(1)} blows wound up a minute, ${casts / 3} fans and ${rings} rings in 60 fights, a blow and a bolt never closer than ${closest.toFixed(2)} s`);
  expect(casts / 3 + rings).toBeGreaterThan(20);
  expect(rate).toBeGreaterThanOrEqual(55);
  expect(closest).toBeGreaterThanOrEqual(0.25 - 1e-6);
});
