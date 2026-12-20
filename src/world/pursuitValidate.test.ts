// THE PURSUIT AUTHORING RULE IN THE LEVEL VALIDATOR (the boss coder's `pursuitAuthoringErrors`, contract #406): `validateLevel`
// reports every violation as `pursuit: …`; the real levels (today's layout, the journey) report none; a group in which one
// ambush member pursues and another does not, or one naming an unknown path, is reported.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildAscent } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { validateLevel } from './validate';

const T = { timeout: 600_000 };
const pursuit = (l: Level) => validateLevel(l, { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain', skipGaps: true }).filter((m) => m.startsWith('pursuit: '));

describe('the level validator reports the pursuit authoring rule', () => {
  it('today (seed 1) and the journey (seed 1): no pursuit problems', T, () => {
    expect(pursuit(buildAscent(1))).toEqual([]);
    expect(pursuit(buildJourney(1))).toEqual([]);
  });
  it('a group where one ambush member pursues and another does not, naming an unknown path: reported', T, () => {
    const l = structuredClone(buildJourney(1));
    const g = 990001;
    const base = l.spawns.enemies.find((e) => e.class === 'phantom') ?? l.spawns.enemies[0];
    l.spawns.enemies.push(
      { ...structuredClone(base), id: 990001, class: 'phantom', groupId: g, boss: undefined, ambush: { ...(base.ambush ?? {}), pursue: true, pursuePath: 'no-such-path' } as never },
      { ...structuredClone(base), id: 990002, class: 'phantom', groupId: g, boss: undefined, ambush: { ...(base.ambush ?? {}) } as never },
    );
    const got = pursuit(l).join(' | ');
    expect(got).toMatch(/some members set pursue, some do not/);
    expect(got).toMatch(/unknown pursuePath 'no-such-path'/);
  });
});
