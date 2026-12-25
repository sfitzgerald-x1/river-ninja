// STEP 2: EnemySpawn.tightFriendArc (Captain 58500d3a, Mechanics Lead 6a4307d3): an archer with the switch asks ONE question about her
// friends everywhere (place, eligibility, draw, couldDraw, lock, release): is one within 0.15 m of the solved arc? Without it: the 0.6 m band.
// Everybody is put on his spot after every step, and the player kept whole. She has a guardBox: she holds her post instead of looking for another lane.
import { describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type EnemySpawn } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid } from './testkit';

const T = { timeout: 120_000 };
const HER = 9901;
type Friend = { cls: 'bandit' | 'berserker' | 'heavy'; pos: Vec3 };

/** She at (0, y, 0.5), he at `he`, her friends held where they are put. `could`: steps on which couldDraw said yes. */
function scene(extra: Partial<EnemySpawn>, y: number, he: Vec3, friends: Friend[], secs: number, deck = box3(-4, 0, -4, 4, y, 2)) {
  const her = archerSpawn(HER, at(0, y, 0.5), 0, { groupId: 511, guardBox: box3(-1, y - 0.5, -1, 1, y + 2.5, 1.8), ...extra });
  const spawns = friends.map((f, i): EnemySpawn => ({ ...bladeSpawn(HER + 1 + i, { ...f.pos }, Math.PI, { groupId: 511 }), class: f.cls }));
  const w = arena([her, ...spawns], he, { level: flatLevel(y > 0 ? [solid(deck, 'wood', { tag: 'cherry-walk' })] : []), player: 'stub' });
  const bodies = spawns.map((s) => w.sim.actors.find((a) => a.id === s.id)!);
  const health = (w.player as unknown as { health: { hp: number; max: number } }).health;
  const a = w.archers[0];
  let could = 0;
  const hold = () => {
    bodies.forEach((b, i) => Object.assign(b.pos, friends[i].pos));
    Object.assign(w.player.pos, he);
    Object.assign(w.player.vel, at(0, 0, 0));
    health.hp = health.max;
    if (a.couldDraw(w.ctx())) could++;
  };
  w.run(0.05, undefined, hold);
  w.alertAll();
  w.run(secs, undefined, hold);
  return {
    bodies,
    could,
    releases: w.releases(HER),
    draws: w.events('enemyTelegraph', (e) => e.enemyId === HER && e.kind === 'shoot'),
    friendlyAborts: a.aborts.friendly,
  };
}
const counts = (r: ReturnType<typeof scene>) => `${r.draws.length} draws, ${r.releases.length} loosed, couldDraw on ${r.could} steps, ${r.friendlyAborts} friendly aborts`;

describe('EnemySpawn.tightFriendArc: one solved-arc friend check, 0.15 m', () => {
  it('a friend whose body is 0.4 m beside the arc at 10 m: she shoots with it, holds without; one in the arc holds both', T, () => {
    // (0.4 m from the arc to his BODY, which is what the margins measure: his middle is a radius farther)
    const beside = BODY_SIZE.ninja.radius + 0.4;
    const runWith = (tightFriendArc: boolean, x: number) => scene({ tightFriendArc }, 0, at(0, 0, 14), [{ cls: 'bandit', pos: at(x, 0, 10) }], 5);
    const tight = runWith(true, beside), wide = runWith(false, beside), tightIn = runWith(true, 0), wideIn = runWith(false, 0);
    console.log(`[tight-arc] beside: tight ${counts(tight)}; wide ${counts(wide)} | in the arc: tight ${counts(tightIn)}; wide ${counts(wideIn)}`);
    const gap = tight.bodies[0].bounds().min.x;
    expect(gap, 'his body is 0.4 m from the arc (x = 0)').toBeCloseTo(0.4, 2);
    expect(gap).toBeGreaterThan(ARCHER_AI.friendlyClearTight);
    expect(gap).toBeLessThan(ARCHER_AI.friendlyClear);
    expect(tight.draws.length, 'tight: she draws').toBeGreaterThan(0);
    expect(tight.releases.length, 'tight: she looses').toBeGreaterThan(0);
    expect(tight.friendlyAborts).toBe(0);
    expect(wide.draws.length, '0.6 m band: she holds').toBe(0);
    for (const r of [tightIn, wideIn]) {
      expect(r.draws.length, 'a friend in the arc: she holds').toBe(0);
      expect(r.could, 'and couldDraw says so').toBe(0);
    }
  });

  it('a berserker or a heavy in the arc stops the shot of a tight fodder archer 5 m up', T, () => {
    for (const cls of ['berserker', 'heavy'] as const) {
      const r = scene({ tightFriendArc: true, fodder: true }, 5, at(0, 0, 14), [{ cls, pos: at(0, 0, 12.5) }], 5);
      console.log(`[tight-arc] +5 m, ${cls} 1.5 m before him: ${counts(r)}`);
      expect(r.draws.length, `${cls}: no draw`).toBe(0);
      expect(r.could, `${cls}: couldDraw false`).toBe(0);
    }
  });

  it('a crowd round him on her own deck: she shoots past it for 30 s, no friendly abort, every warning whole', T, () => {
    const deck = box3(-10, 0, -4, 10, 5, 24);
    const crowd = [at(-0.9, 5, 12.5), at(0.9, 5, 12.5), at(0, 5, 15.5)].map((pos): Friend => ({ cls: 'bandit', pos }));
    const r = scene({ tightFriendArc: true }, 5, at(0, 5, 14), crowd, 30, deck);
    const wide = scene({}, 5, at(0, 5, 14), crowd, 5, deck);
    const shut = scene({ tightFriendArc: true }, 5, at(0, 5, 14), [...crowd, { cls: 'bandit', pos: at(0, 5, 11) }], 5, deck);
    console.log(`[tight-arc] crowd on her deck, 30 s: ${counts(r)} | without the switch, 5 s: ${counts(wide)} | one more in the arc, 5 s: ${counts(shut)}`);
    expect(r.releases.length, 'she shoots').toBeGreaterThan(0);
    expect(r.could, 'couldDraw says so').toBeGreaterThan(0);
    expect(r.friendlyAborts, 'couldDraw and release never disagree over a friend').toBe(0);
    for (const e of r.draws) expect(e.p.duration, 'full 0.9 s warning published').toBe(ARCHER.drawTelegraph);
    for (const s of r.releases) {
      const warned = r.draws.filter((d) => d.time <= s.time).at(-1);
      expect(warned, 'no arrow without a warning').toBeDefined();
      expect(s.time - warned!.time, 'and it ran its whole length').toBeGreaterThanOrEqual(ARCHER.drawTelegraph - FIXED_DT);
    }
    expect(wide.draws.length, 'the 0.6 m band holds her fire here').toBe(0);
    expect(shut.draws.length, 'one in the arc: no draw').toBe(0);
    expect(shut.could, 'and couldDraw says so').toBe(0);
  });

  it('Step 1 on top: a tight fodder archer 5 m up shoots over a bandit 1.5 m before him', T, () => {
    const r = scene({ tightFriendArc: true, fodder: true }, 5, at(0, 0, 14), [{ cls: 'bandit', pos: at(0, 0, 12.5) }], 5);
    console.log(`[tight-arc] +5 m, bandit 1.5 m before him: ${counts(r)}`);
    expect(r.releases.length).toBeGreaterThan(0);
    expect(r.friendlyAborts).toBe(0);
  });

  it('buildJourney(1): only the six Watch bay archers (2144–2149) carry the switch (no other fight of main changes)', T, () => {
    const archers = buildJourney(1).spawns.enemies.filter((e) => e.class === 'archer');
    expect(archers.length).toBeGreaterThan(0);
    expect(archers.filter((e) => e.tightFriendArc).map((e) => e.id).sort((a, b) => a - b)).toEqual([2144, 2145, 2146, 2147, 2148, 2149]);
  });
});
