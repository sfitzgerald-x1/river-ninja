// The archer testkit spawns THE GAME's ROSTER (#455: its factory had no `bandit`, so every authored bandit came out as a
// blade ninja). Every class authored in the journey and today's layout is made by its own constructor.
import { describe, expect, it } from 'vitest';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { BanditActor } from '../bandit/bandit';
import { NinjaActor } from '../enemies';
import { HeavyActor } from '../heavy/heavy';
import { PhantomActor } from '../phantom/phantom';
import { classOf } from '../shared/enemy';
import { createCombatKit } from '../combat';
import { ArcherActor } from './archer';
import { factory, ROSTER } from './testkit';

const CTOR: Record<keyof typeof ROSTER, abstract new (...a: never[]) => unknown> = { blade: NinjaActor, archer: ArcherActor, heavy: HeavyActor, phantom: PhantomActor, bandit: BanditActor };

describe("the testkit's roster is the game's", () => {
  for (const [name, L] of [
    ['the journey (seed 1)', () => buildJourney(1)],
    ["today's layout (seed 1)", () => buildAscent(1)],
  ] as const)
    it(`${name}: every authored ninja class is made by its own constructor`, { timeout: 120_000 }, () => {
      const level = L();
      const kit = createCombatKit();
      const seen = new Map<string, number>();
      for (const s of level.spawns.enemies) {
        if (s.kind !== 'ninja') continue;
        const c = classOf(s);
        const a = factory(s, level, { shuriken: kit.shuriken });
        expect(c in CTOR, `class '${c}' (spawn ${s.id}) is in the roster`).toBe(true);
        expect(a instanceof CTOR[c as keyof typeof CTOR], `spawn ${s.id} (class '${c}') made by its own constructor`).toBe(true);
        seen.set(c, (seen.get(c) ?? 0) + 1);
      }
      console.log(`[roster] ${name}: ${[...seen].map(([c, n]) => `${c} ${n}`).join(', ')}`);
      expect(seen.get('bandit') ?? 0, 'bandits authored (the case #455 found)').toBeGreaterThan(0);
    });
});
