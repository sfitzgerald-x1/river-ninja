// The archer testkit spawns THE GAME's ROSTER (#455: its factory had no `bandit`, so every authored bandit came out as a
// blade ninja). Every class authored in the journey and today's layout is made by its own constructor.
import { describe, expect, it } from 'vitest';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { BanditActor, LieutenantActor } from '../bandit';
import { BerserkerActor } from '../berserker';
import { NinjaActor } from '../enemies';
import { HeavyActor } from '../heavy/heavy';
import { PhantomActor } from '../phantom/phantom';
import { classOf } from '../shared/enemy';
import { SorcererActor } from '../sorcerer';
import { SorceressActor } from '../sorceress';
import { WandererActor } from '../wanderer';
import { WraithActor } from '../wisp';
import { createCombatKit } from '../combat';
import { ArcherActor } from './archer';
import { arena, at, bladeSpawn, factory, flatLevel, ROSTER } from './testkit';

const CTOR: Record<keyof typeof ROSTER | 'wisp', abstract new (...a: never[]) => unknown> = { blade: NinjaActor, archer: ArcherActor, heavy: HeavyActor, phantom: PhantomActor, bandit: BanditActor, berserker: BerserkerActor, wanderer: WandererActor, lieutenant: LieutenantActor, sorcerer: SorcererActor, sorceress: SorceressActor, wisp: WraithActor };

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

describe('the strict factory: an unsupported class or a boss THROWS (never a silent blade)', () => {
  const kit = () => ({ shuriken: createCombatKit().shuriken });
  it("a 'wisp' spawn (a class the game rejects as a level spawn) throws — through factory and arena", () => {
    const L = flatLevel();
    const wisp = { ...bladeSpawn(900, at(5, 0, 5), 0), class: 'wisp' as const };
    expect(() => factory(wisp, L, kit())).toThrow(/class 'wisp'/);
    expect(() => arena([wisp], at(0, 0, 0))).toThrow(/class 'wisp'/);
  });
  it('a boss spawn (kind shogun, boss banditKing) throws — through factory and arena', () => {
    const L = flatLevel();
    const boss = { ...bladeSpawn(901, at(5, 0, 5), 0), kind: 'shogun' as const, boss: 'banditKing' as const, fortId: 13 };
    expect(() => factory(boss, L, kit())).toThrow(/is a boss/);
    expect(() => arena([boss], at(0, 0, 0))).toThrow(/is a boss/);
    // a ninja spawn carrying a `boss` field is a boss too
    expect(() => factory({ ...bladeSpawn(902, at(5, 0, 5), 0), boss: 'banditKing' as const }, L, kit())).toThrow(/is a boss/);
  });
  it('class omitted: a blade (the game\'s default)', () => {
    const L = flatLevel();
    expect(factory(bladeSpawn(903, at(5, 0, 5), 0), L, kit()) instanceof NinjaActor).toBe(true);
  });
});
