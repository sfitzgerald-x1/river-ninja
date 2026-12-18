// B-RESUME.2 for the LEGACY Shogun:
//  B4 — a Shogun that had ALREADY leashed out (a living player left) before the player died still resets in full on that
//       death (FULL health, phase 1): the death reset does not depend on his being engaged at the moment of death. The
//       living leash-out itself leaves his health as it is (main).
//  C  — `retire(ctx)` (the game, just before it removes him on a resume): an engaged fight is cancelled (`bossDisengaged`,
//       the gate OPENS, his shockwaves dropped) — 0 damage in the next 10 s once removed; on an idle or a beaten Shogun it
//       emits nothing. (He registers no bus handler and installs nothing on any other object.)
import { describe, expect, it } from 'vitest';
import type { Actor, HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { PLAYER, SHOGUN } from '../shared/tuning';
import { harness } from './testing';

const FAR = { x: 0, y: 0.02, z: -165 };
function rig(playerAt = { x: 0, y: 0, z: -8 }) {
  const h = harness({ player: playerAt, solids: [{ box: box3(-6, -1, -170, 6, 0, -160), material: 'stone' } as never] });
  h.sim.level.forts[0].gate = box3(-3, 0, -16.5, 3, 4, -15);
  const gates = new GateController(h.sim);
  const fortId = h.boss.bossInfo().fortId;
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) {
      h.sim.step(emptyInput(), FIXED_DT);
      gates.step();
    }
  };
  const count = (type: string) => h.log.filter((l) => l.type === type).length;
  return { h, gates, fortId, run, count };
}
const killPlayer = (r: ReturnType<typeof rig>) => {
  const hz: HitInfo = { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.h.player.pos }, heavy: false };
  deliverHit(r.h.ctx(), r.h.player, hz);
  expect(r.h.player.alive()).toBe(false);
};
const hurt = (r: ReturnType<typeof rig>, dmg: number) => deliverHit(r.h.ctx(), r.h.boss, makeHit(r.h.player, r.h.boss, { kind: 'swipe', damage: dmg, poiseDamage: 0, knockback: 0 }));
const toPhase2 = (r: ReturnType<typeof rig>) => {
  for (let k = 0; k < 6; k++) hurt(r, (SHOGUN.hp * 0.08) / (SHOGUN.damageTakenMul ?? 1));
};

describe('B-RESUME.2: the legacy Shogun', () => {
  it('B4: leashed out by a LIVING player (health kept), then the player DIES: the death resets him in full', () => {
    const r = rig();
    r.run(2);
    expect(r.count('bossEngaged')).toBe(1);
    toPhase2(r);
    r.run(0.5);
    const b = r.h.boss;
    expect(b.bossInfo().phase).toBe(2);
    // the living player leaves the courtyard for good: he leashes out
    r.h.player.pos = { ...FAR };
    r.run(SHOGUN.leashTime + 2);
    expect(b.bossInfo().engaged).toBe(false);
    const leashed = { hp: b.hp(), phase: b.bossInfo().phase };
    expect(leashed.hp).toBeLessThan(SHOGUN.hp); // a living leash-out leaves his health as it is (main)
    expect(leashed.phase).toBe(2);
    // the player dies out there
    killPlayer(r);
    r.run(1);
    console.log(`[B4] leashed out: hp ${leashed.hp.toFixed(1)} phase ${leashed.phase} · after the death: hp ${b.hp()} phase ${b.bossInfo().phase}`);
    expect(b.hp()).toBe(SHOGUN.hp);
    expect(b.bossInfo().phase).toBe(1);
  });

  it('C: retire mid-fight — bossDisengaged opens the gate; once removed, 0 damage in the next 10 s; twice is a no-op', () => {
    const r = rig();
    r.run(2);
    toPhase2(r);
    r.run(1);
    expect(r.gates.isClosed(r.fortId)).toBe(true);
    const dis = r.count('bossDisengaged');
    const b = r.h.boss;
    b.retire(r.h.ctx());
    expect(r.count('bossDisengaged')).toBe(dis + 1);
    r.h.sim.actors = r.h.sim.actors.filter((a) => a !== (b as unknown as Actor));
    const hits = r.count('playerDamaged');
    r.run(10);
    expect(r.gates.isClosed(r.fortId)).toBe(false);
    expect(r.count('playerDamaged')).toBe(hits);
    const n = r.h.log.length;
    b.retire(r.h.ctx());
    expect(r.h.log.length).toBe(n);
  });

  it('retire on an IDLE or a BEATEN Shogun emits nothing', () => {
    const idle = rig(FAR);
    idle.run(1);
    expect(idle.h.boss.bossInfo().engaged).toBe(false);
    let n = idle.h.log.length;
    idle.h.boss.retire(idle.h.ctx());
    expect(idle.h.log.length).toBe(n);
    const r = rig();
    r.run(2);
    for (let k = 0; k < 60 && r.h.boss.alive(); k++) {
      hurt(r, SHOGUN.hp * 0.2);
      r.run(0.2);
    }
    expect(r.h.boss.alive()).toBe(false);
    n = r.h.log.length;
    r.h.boss.retire(r.h.ctx());
    expect(r.h.log.length).toBe(n);
  });
});
