// IN WATER a bandit and the lieutenant are as slow as the player (the Mechanics Lead's rule): 60 % from 0.2 m deep. A river that slowed only
// the player was a place where he was caught.
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies';
import { BANDIT, MOVE } from '../shared/tuning';
import { KING_OF_SQUAD, type SquadKing } from './common';
import { at, flatLevel, setup, solid, spawn as plainSpawn } from './testkit';

/** Everybody here has a border, one that is never passed: only then does he wade (bandit.ts `bordered`). */
const spawn: typeof plainSpawn = (id, pos, yaw, extra, kind) => plainSpawn(id, pos, yaw, { letGo: { post: 1000, gap: 1000 }, ...extra }, kind);

type Held = Actor & { health: { hp: number; max: number; invuln: number } };
type Kind = 'bandit' | 'lieutenant';
/** Water `depth` m deep from x 0 on (a lake without a far bank), dry ground before it; `deck`: a causeway over it, 0.1 m above the water. */
const lake = (depth: number, deck = false): Level => ({
  ...flatLevel(deck ? [solid(box3(-1, -depth - 1, -3, 100, 0.1, 3))] : []),
  terrain: terrainFromFn(-120, -60, 0.5, 481, 241, (x) => -Math.min(depth, Math.max(0, x * 0.5))),
  rivers: [{ points: [{ x: 0, y: 0 }, { x: 200, y: 0 }], widths: [200, 200], surfaceY: [0, 0], flow: 0 }],
});
/** The speed his legs reach after a player who stays 9 m ahead of him, from x 10 on (the fastest quarter second: he also stops to look).
 *  `king`: he is a living Bandit King's man, who pursues or does not. */
function pace(level: Level, kind: Kind, y: number, king?: { pursues: boolean }): number {
  const w = setup([spawn(900, at(10, y, 0), Math.PI / 2, {}, kind)], at(19, y, 0), level, 0, { check: false });
  const p = w.player as unknown as Held, b = w.bandits()[0];
  const step = () => {
    Object.assign(p.pos, at(b.pos.x + 9, y, 0));
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    w.step();
  };
  step();
  if (king) {
    const k: SquadKing = { id: 1, alive: () => true, inOpening: () => false, pursuing: () => king.pursues, cannotReach: () => false, campWaypoint: (_c, _from, to) => to };
    KING_OF_SQUAD.set(squadFor(w.sim.physics, 1), k);
  }
  b.notice(w.ctx(), { ...p.pos } as Vec3, 'boss');
  const xs: number[] = [];
  let best = 0;
  for (let i = 0; i < 300; i++) {
    step();
    xs.push(b.pos.x);
    if (i >= 60) best = Math.max(best, (xs[i] - xs[i - 15]) * 4);
  }
  return best;
}

describe('wading', () => {
  it.each<Kind>(['bandit', 'lieutenant'])('a %s: his full speed on dry ground, in 0.1 and 0.19 m of water and on a causeway, six tenths of it in 0.21, 0.25, 0.6 and 0.9 m', (kind) => {
    const dry = pace(flatLevel(), kind, 0.001);
    const depths = [0.1, 0.19, 0.21, 0.25, 0.6, 0.9];
    const got = depths.map((d) => pace(lake(d), kind, -d + 0.001)), deck = pace(lake(0.9, true), kind, 0.101);
    console.log(`[wade] ${kind}: dry ${dry.toFixed(2)}, ${depths.map((d, i) => `${d} m ${got[i].toFixed(2)}`).join(', ')}, causeway ${deck.toFixed(2)} m/s`);
    if (kind === 'bandit') expect(dry).toBeGreaterThan(BANDIT.chaseSpeed * 0.8); // (each has a pace of his own)
    for (const v of got.slice(0, 2)) expect(v).toBeCloseTo(dry, 1);
    expect(deck).toBeCloseTo(dry, 1);
    for (const v of got.slice(2)) expect(v).toBeCloseTo(dry * MOVE.waterSpeedMul, 1);
  });
  it.each([false, true])('a Bandit King\'s man makes the same speed in 0.5 m of water as on land (the King pursues: %s)', (pursues) => {
    const dry = pace(flatLevel(), 'bandit', 0.001, { pursues }), wet = pace(lake(0.5), 'bandit', -0.499, { pursues }), other = pace(lake(0.5), 'bandit', -0.499);
    console.log(`[wade] a King's man (he pursues: ${pursues}): dry ${dry.toFixed(2)}, 0.5 m ${wet.toFixed(2)} m/s; a man of no King in 0.5 m ${other.toFixed(2)}`);
    expect(wet).toBeCloseTo(dry, 1);
    expect(other).toBeCloseTo(dry * MOVE.waterSpeedMul, 1);
  });
  it('thick growth in the water: the lower of the two limits, not one on top of the other (as for the player)', () => {
    const grown = (l: Level): Level => ({ ...l, zones: [...l.zones, { id: 77, kind: 'thicket', box: box3(-100, -5, -60, 100, 5, 60), tag: 'bamboo', dense: true }] });
    const growth = pace(grown(flatLevel()), 'bandit', 0.001), both = pace(grown(lake(0.6)), 'bandit', -0.599), water = pace(lake(0.6), 'bandit', -0.599);
    console.log(`[wade] growth ${growth.toFixed(2)}, water ${water.toFixed(2)}, both ${both.toFixed(2)} m/s`);
    expect(growth).toBeLessThan(5);
    expect(both).toBeCloseTo(Math.min(growth, water), 1);
  });
});
