// THE TWO PLAYERS EVERY STRETCH IS JUDGED BY (test-only): one copy, for every bench that plays from a save to the next shrine.
//   const hands = lagFrames(seed), him = stretchPlayer('decent' | 'ordinary', { eye, seed, physics, view: viewOf(all), heavies });
//   each step: queue.push(him.decide(senseFor(sim, player, foes, events))); send one once more than `hands` wait (null: nothing to do)
// `heavies`: the ids of the enemies of class 'heavy' (their blows have a timing of their own). The way between the fights is the bench's.
// NOT TO BE COUNTED WITH before the palace courts bench has confirmed that standardPlayers fights as recorded.
import type { InputState } from '../../core/contract';
import { Rng } from '../../core/math';
import { withAbilities, type BotSense } from '../combat/bench';
import { DECENT, ORDINARY, standardPlayer, type StandardOptions } from './standardPlayers.copy.testkit';

/**
 * THE STRETCH PLAYERS (frozen by the Mechanics Lead, 2026-12-22 21:45, before any counted row; changed only by his word): the palace's
 * player with FOUR HABITS, the same for both and no others: he throws at an enemy the sword cannot reach (THE HARNESS does this one: 3 s
 * without getting nearer than 3.5 m, in sight, within 24 m, one every 0.45 s: see stretches.bench.test.ts); Berserk when two enemies are within 4 m; Fire at the nearest, 4 to 14 m off; a finisher when the game offers it. His roll
 * comes before all of them. NEVER: Phase in a fight, the heavy stroke, the charged circle, a stealth kill, a retreat, hiding.
 */
export function stretchPlayer(who: 'decent' | 'ordinary', o: StandardOptions): { decide(s: BotSense): InputState | null } {
  const him = standardPlayer(who === 'decent' ? DECENT : ORDINARY, o);
  let now: InputState | null = null;
  const powers = withAbilities(() => () => now!)(new Rng(o.seed));
  return {
    decide(s) {
      now = him.decide(s);
      const near = s.enemies.reduce<BotSense['enemies'][number] | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
      if (!near || !now || now.pressed.dodge) return now;
      if (s.prompt === 'Finish') return s.aim(s.chest(near), [], ['attack']);
      return powers({ ...s, abilities: (s.abilities ?? []).filter((a) => a.id !== 'phase') });
    },
  };
}
