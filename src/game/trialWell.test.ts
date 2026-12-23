// TRIAL ONLY (rn/game-well-trial): the graveyard's battle as the user tries it, on the journey as it is built.
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { battleProblems, onGround } from '../mechanics/shared/battle';
import { buildJourney } from '../world';
import { trialWell } from './trialWell';

describe('the trial of one well', () => {
  it('the runner has nothing against the battle; the five reds alone stand near it; he starts outside its ground, on his feet', { timeout: 300_000 }, () => {
    const level = buildJourney(1);
    trialWell(level);
    const [battle, ...more] = (level.battles ?? []).filter((b) => b.groupId === 7701);
    expect([battle?.well !== undefined, more]).toEqual([true, []]);
    expect(battleProblems(level)).toEqual([]);
    const near = level.spawns.enemies.filter((e) => Math.hypot(e.pos.x - 98, e.pos.z - 563) < 60);
    expect(near.map((e) => [e.id, e.class ?? 'blade', e.groupId])).toEqual([7711, 7712, 7713, 7714, 7715].map((id) => [id, 'blade', 7701]));
    const p = level.spawns.player, physics = new PhysicsWorld(level);
    expect(onGround(battle.ground!, p.x, p.z)).toBe(false);
    expect(Math.abs(physics.groundHeight(p.x, p.z, p.y + 2).y - p.y)).toBeLessThan(0.3);
    console.log(`TRIAL start (${p.x}, ${p.y.toFixed(2)}, ${p.z}), well (${battle.well!.x}, ${battle.well!.y}, ${battle.well!.z}), ${battle.ground!.length} boxes, wisps ${JSON.stringify(battle.wisps?.from)}`);
  });
});
