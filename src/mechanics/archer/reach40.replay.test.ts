// THE RECORDED FIGHTS, REPLAYED for the 40 m bows (the lead: name every fight that changes, and why). Every archer encounter of the journey
// (seeds 1-3) and the King's fort fight (decent and skilled, seeds 1-3), each played three times on the same code: `old` (reach 30, alerted
// sight 34, no turn), `reach` (40 / 44, no turn), `both`. A row names the first step on which a run leaves the one before it, and what the archers
// were doing then. Report, long form (JOURNEY_LONG=1); the bench is the archers' identity bench (the combat bench's decent bot, 6 pips, 75 s).
import { afterEach, describe, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { longForm } from '../../world/journey/mode';
import { changed, compare, encounter, kingFight, restore, SHIPPED, thrice } from './reach40.kit';

afterEach(restore);

describe.runIf(longForm())('the recorded fights with an archer in them, before and after the 40 m', () => {
  it('the shipped numbers are the ones under test', () => {
    expect(SHIPPED).toEqual({ maxRange: 40, visionRangeAlert: 44 });
  });
  const spawns = longForm() ? buildJourney(1).spawns.enemies : [];
  const groups = [...new Set(spawns.filter((e) => e.class === 'archer').map((e) => e.groupId))];
  for (const g of groups)
    it(`the journey, group ${g}, seeds 1-3`, { timeout: 3_600_000 }, () => {
      const ids = spawns.filter((e) => e.groupId === g && e.class === 'archer').map((e) => e.id).join(', ');
      for (let seed = 1; seed <= 3; seed++) compare(`journey g${g} (${ids}) s${seed}`, thrice(() => encounter(seed, g)));
    });
  for (const kind of ['decent', 'skilled'] as const)
    it(`the King's fort fight, ${kind}, seeds 1-3`, { timeout: 3_600_000 }, () => {
      for (let seed = 1; seed <= 3; seed++) compare(`king ${kind} s${seed}`, thrice(() => kingFight(kind, seed)));
    });
  it('the sum', () => {
    console.log(`[replay] changed: ${changed.length ? changed.join('; ') : 'none'}`);
    expect(groups.length).toBeGreaterThan(0);
  });
});
