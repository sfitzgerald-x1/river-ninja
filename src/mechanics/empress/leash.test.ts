// LEASH-ENGAGE (the lead's rule after the movement coder's probe at her court on the journey): her engage rule and her
// leash agree. She engages on sight or a guard's shout only a player inside her fight area (her fort's `sealInside`, else
// her courtyard); a hit from outside engages her as before, but her leash then lets go ONCE (more than fightMargin outside
// the area) and latches him out: no re-engage on sight or a shout, his thrown hits refused, until he is back in. No
// flapping anywhere; nowhere outside her walls does her fight run with her walls down.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { makeHit, deliverHit } from '../shared/damage';
import { buildJourney } from '../../world/ascent/journey';
import { court } from './testkit';

let base: Level;
beforeAll(() => {
  base = buildJourney(1, { arenas: ['A2'] });
}, 120_000);
function level(): Level {
  const her = base.spawns.enemies.find((s) => s.kind === 'shogun' && s.boss === 'dragonEmpress')!;
  return { ...base, spawns: { ...base.spawns, enemies: base.spawns.enemies.filter((s) => s.groupId === her.groupId).map((s) => ({ ...s, pos: { ...s.pos } })) } };
}
/** Her court on the journey with the player placed at `at` (feet on the ground there); event counters. */
function rig(at: { x: number; z: number }) {
  const L = level();
  const probe = court({ level: L, gates: true });
  const y = probe.sim.physics.groundHeight(at.x, at.z, 60).y;
  const w = court({ level: L, gates: true, playerAt: { x: at.x, y, z: at.z }, playerYaw: 0 });
  const n = { engaged: 0, disengaged: 0, gateShut: 0 };
  w.sim.events.on('bossEngaged', () => n.engaged++);
  w.sim.events.on('bossDisengaged', () => n.disengaged++);
  w.sim.events.on('gate', (e) => {
    if (e.closed) n.gateShut++;
  });
  w.run(0.05);
  return { w, n, E: w.empress };
}
/** A shuriken of his at her (a thrown hit from where he stands). */
function shurikenAt(w: ReturnType<typeof rig>['w']) {
  return deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'shuriken', damage: 6, knockback: 0, pos: { ...w.empress.pos } } as never));
}
const DOOR = { x: -30, z: 216.05 };
const BEFORE_DOOR = { x: -30, z: 213 };
const EAST: Vec3 = { x: 1.4, y: 28.1, z: 239.4 };
const YARD: Vec3 = { x: -7.5, y: 30.5, z: 251.0 };

describe('LEASH-ENGAGE: her engage rule and her leash agree (her court on the journey)', () => {
  for (const [name, at] of [
    ['in her doorway', DOOR],
    ['outside before her door', BEFORE_DOOR],
    ['out east past her E wall', EAST],
    ['out in the yard north', YARD],
  ] as const)
    it(`${name}: a sight notice does not engage her; a hit engages her ONCE, her leash lets go ONCE, and in 10 s nothing flaps`, { timeout: 120_000 }, () => {
      const { w, n, E } = rig(at);
      E.notice(w.ctx(), { ...w.player.pos }, 'sight');
      E.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.run(0.5);
      expect(n.engaged, 'a sight / a shout from outside her fight area').toBe(0);
      shurikenAt(w);
      w.run(10);
      // the doorway lies within the leash margin: she fights there (the gate controller waits for him to step in);
      // every spot beyond it: one engage, one disengage, then latched
      if (name === 'in her doorway') {
        // within her leash's margin: she fights him there (the gate controller waits for him to step in, or a
        // `sealInside` reaching her walls seals him); a knock out of the doorway lets her go once — never more
        expect(n.engaged).toBe(1);
        expect(n.disengaged).toBeLessThanOrEqual(1);
      } else {
        expect(n.engaged, 'engaged once by his hit').toBe(1);
        expect(n.disengaged, 'her leash let go once').toBe(1);
        expect(E.bossInfo().engaged).toBe(false);
        expect(n.gateShut, 'her walls never rose for a fight outside them').toBe(0);
      }
    });

  for (const [name, at] of [
    ['out east past her E wall', EAST],
    ['out in the yard north', YARD],
  ] as const)
    it(`${name}: once latched out, his thrown hits are refused (she cannot be worn down from outside her walls)`, { timeout: 120_000 }, () => {
      const { w, n, E } = rig(at);
      shurikenAt(w);
      w.run(1);
      expect(n.disengaged).toBe(1);
      const hp = E.hp();
      for (let i = 0; i < 10; i++) {
        shurikenAt(w);
        w.run(0.5);
      }
      expect(E.hp(), 'no damage from outside while latched').toBe(hp);
      expect(n.engaged, 'no re-engage').toBe(1);
    });

  it('back inside: the latch ends and she engages him on sight as before (and her walls rise)', { timeout: 120_000 }, () => {
    const { w, n, E } = rig(BEFORE_DOOR);
    E.notice(w.ctx(), { ...w.player.pos }, 'hit'); // engaged from outside (a hit)
    w.run(1);
    expect(n.disengaged).toBe(1); // let go, latched
    // he walks in through her door
    for (let i = 0; i < 60 * 8 && w.player.pos.z < 224; i++) w.step(scriptedInput(['forward'], [], [], 0));
    w.run(2);
    expect(n.engaged, 'engaged again once he is in').toBe(2);
    expect(E.bossInfo().engaged).toBe(true);
    expect(n.gateShut, 'her walls rise behind him').toBe(1);
  });

  it('a player walking up to her door and standing there never engages her (no events in 10 s)', { timeout: 120_000 }, () => {
    const { w, n } = rig({ x: -30, z: 196 });
    for (let i = 0; i < 60 * 8 && w.player.pos.z < 216; i++) w.step(scriptedInput(['forward'], [], [], 0));
    w.run(10);
    expect(n.engaged).toBe(0);
    expect(n.disengaged).toBe(0);
  });
});
