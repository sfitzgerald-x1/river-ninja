// AN ARCHER WITH A LEGAL SHOT SHOOTS (the lead's ruling on the shrine alley, #455) — the loops it fixes, each a fixture:
// (1) FLEEING INTO BLINDNESS: it sees him, retreats to a point with no line of fire, turns cornered unseen, searches,
//     returns, sees him, retreats … (0 arrows). Now a retreat only goes to a point that keeps a line of fire to his chest;
//     with none, it holds and draws. The alley's own case: #124 and the player hanging from the east wall's south end.
// (2) A RETREAT THAT NEVER ARRIVES (its way blocked): no more than ARCHER_AI.retreatDrawAfter s in retreat without arriving
//     or drawing — then a legal shot is taken.
// (3) A LOOKOUT's WATCH DWELL after two draws lost to sight is for a target it has LOST: one it sees again is drawn on.
// (4) CORNERED beyond its jab: cornered.test.
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { ARCHER } from '../shared/tuning';
import { ARCHER_AI } from './archer';
import { box3 } from '../../core/math';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid } from './testkit';

type A = { id: number; role: string; shot: string; pos: Vec3 };
/** Hold the (stub) player at `p` every step (a body hanging from a ledge does not move). */
const holdAt = (w: ReturnType<typeof arena>, p: Vec3) => {
  Object.assign(w.player.pos, p);
  w.player.vel.x = w.player.vel.y = w.player.vel.z = 0;
  (w.player as unknown as { health?: { heal(n: number): void } }).health?.heal(9);
};

describe('(1) the alley: #124 and a player hanging from the east wall\'s south end — it shoots, it does not flee into blindness', () => {
  for (const x of [-35.9, -35.7, -35.5])
    it(`hang at x ${x} (feet 17.68, z −92.41; journey seed 1): an arrow within 2 s, no retreat to a blind point`, { timeout: 120_000 }, () => {
      const L = buildJourney(1);
      const s124 = L.spawns.enemies.find((e) => e.id === 124)!;
      const hang = { x, y: 17.68, z: -92.41 };
      const w = arena([{ ...s124 }], { ...hang }, { level: L, player: 'stub' });
      const a = w.archers[0] as unknown as A;
      holdAt(w, hang);
      w.step();
      w.alertAll();
      const roles = new Set<string>();
      const t0 = w.sim.time;
      w.run(4, w.input(), () => {
        holdAt(w, hang);
        roles.add(a.role);
      });
      const rel = w.releases(124).map((e) => e.time - t0);
      console.log(`[legalshot] (1) hang x ${x}: roles ${[...roles].join(',')}; releases at +${rel.map((t) => t.toFixed(2)).join(', +') || '—'}`);
      expect(rel.length, 'an arrow').toBeGreaterThan(0);
      expect(rel[0], 'within 2 s').toBeLessThanOrEqual(2.0);
      expect(roles.has('search'), 'no flee-into-blindness loop (it never lost him and searched)').toBe(false);
    });
});

describe('(2) a retreat that does not arrive: after retreatDrawAfter s without arriving or drawing, a legal shot', () => {
  it('its way north along a 1.2 m wall top slowed by two sentries of another group standing on it: it stops and draws within retreatDrawAfter of starting its retreat', { timeout: 120_000 }, () => {
    const L = flatLevel([solid(box3(-0.6, 0, -6, 0.6, 3, 10)), solid(box3(3, 0, -1.5, 5, 2, 1.5))]);
    const w = arena([archerSpawn(10, at(0, 3, 0), Math.PI / 2), bladeSpawn(20, at(0, 3, 1.4), Math.PI, { groupId: 9 }), bladeSpawn(21, at(0, 3, -1.4), 0, { groupId: 9 })], at(4, 2, 0), { level: L, player: 'stub' });
    const a = w.archers[0] as unknown as A & { notice(c: unknown, p: Vec3, r: string): void };
    w.run(0.05);
    a.notice(w.ctx(), { ...w.player.pos }, 'group'); // (the archer alone: the sentries stay unaware at their posts)
    let retreatFrom = -1;
    let drawAt = -1;
    w.run(4, w.input(), () => {
      holdAt(w, { x: 4, y: 2, z: 0 });
      if (retreatFrom < 0 && a.role === 'retreat') retreatFrom = w.sim.time;
      if (drawAt < 0 && a.shot === 'draw') drawAt = w.sim.time;
    });
    console.log(`[legalshot] (2) a slowed retreat: retreat from ${retreatFrom.toFixed(2)} s, first draw ${drawAt.toFixed(2)} s, at (${a.pos.x.toFixed(2)}, ${a.pos.z.toFixed(2)})`);
    expect(retreatFrom, 'it retreats').toBeGreaterThanOrEqual(0);
    expect(drawAt, 'it draws').toBeGreaterThan(0);
    expect(drawAt - retreatFrom, 'within retreatDrawAfter (+ a step) of starting its retreat').toBeLessThanOrEqual(ARCHER_AI.retreatDrawAfter + 0.2);
  });
});

describe("(3) a lookout's watch dwell is for a target it has LOST: one it sees again is drawn on", () => {
  it('after two draws lost to sight, the player in plain view 15 m away: a draw within 1 s (not after the 12 s dwell)', { timeout: 120_000 }, () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 15), { level: flatLevel(), player: 'stub' });
    const a = w.archers[0] as unknown as A & { setWatch(p: Vec3[]): void; sightAborts: number; cooldown: number };
    a.setWatch([at(0, 0, 20)]);
    w.run(0.05);
    w.alertAll();
    a.sightAborts = 2; // (two draws in a row lost to sight: the lookout's watch dwell starts on its next combat step)
    const t0 = w.sim.time;
    let drawAt = -1;
    w.run(3, w.input(), () => {
      holdAt(w, { x: 0, y: 0, z: 15 });
      if (drawAt < 0 && a.shot === 'draw') drawAt = w.sim.time - t0;
    });
    console.log(`[legalshot] (3) watch dwell (${ARCHER.watchDwell} s): first draw +${drawAt.toFixed(2)} s`);
    expect(drawAt, 'a draw').toBeGreaterThanOrEqual(0);
    expect(drawAt, 'within 1 s').toBeLessThanOrEqual(1.0);
  });
});
