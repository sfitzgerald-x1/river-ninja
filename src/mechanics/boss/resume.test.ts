// B-RESUME for the LEGACY Shogun (the river valley's fort boss): when the player dies and resumes 150 m away
// (`respawn(pos, ctx)` → `playerRespawn`), the fight ends cleanly — bossDisengaged (the gate re-opens), his attack and
// shockwaves dropped, FULL health and phase 1 — and the next approach is a normal fight; a beaten Shogun stays beaten.
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { PLAYER, SHOGUN } from '../shared/tuning';
import { harness } from './testing';

const FAR = { x: 0, y: 0.02, z: -165 };
function rig() {
  // a floor 150 m away for the shrine the player resumes at
  const h = harness({ player: { x: 0, y: 0, z: -8 }, solids: [{ box: box3(-6, -1, -170, 6, 0, -160), material: 'stone' } as never] });
  h.sim.level.forts[0].gate = box3(-3, 0, -16.5, 3, 4, -15); // the courtyard's gate opening (as gates.test sets it)
  const gates = new GateController(h.sim);
  const fortId = h.boss.bossInfo().fortId;
  const post = { ...h.boss.pos };
  const run = (s: number) => {
    for (let k = 0; k < Math.round(s / FIXED_DT); k++) {
      h.sim.step(emptyInput(), FIXED_DT);
      gates.step();
    }
  };
  const count = (type: string) => h.log.filter((l) => l.type === type).length;
  return { h, gates, fortId, post, run, count };
}
const killPlayer = (r: ReturnType<typeof rig>) => {
  const hz: HitInfo = { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.h.player.pos }, heavy: false };
  deliverHit(r.h.ctx(), r.h.player, hz);
  expect(r.h.player.alive()).toBe(false);
};
const hurt = (r: ReturnType<typeof rig>, dmg: number) => deliverHit(r.h.ctx(), r.h.boss, makeHit(r.h.player, r.h.boss, { kind: 'swipe', damage: dmg, poiseDamage: 0, knockback: 0 }));

describe('B-RESUME: the legacy Shogun when the player dies and resumes 150 m away', () => {
  it('stands down: bossDisengaged, the gate open, FULL health and phase 1, back at his post; the next approach is a normal fight', () => {
    const r = rig();
    r.run(2);
    expect(r.count('bossEngaged')).toBe(1);
    expect(r.gates.isClosed(r.fortId)).toBe(true);
    for (let k = 0; k < 6; k++) hurt(r, SHOGUN.hp * 0.08 / (SHOGUN.damageTakenMul ?? 1)); // ≈ half his health: phase 2
    r.run(1);
    const before = { hp: r.h.boss.hp(), phase: r.h.boss.bossInfo().phase };
    killPlayer(r);
    const disBefore = r.count('bossDisengaged');
    r.run(1); // the death beat
    r.h.player.respawn(FAR, r.h.ctx());
    const hitsBefore = r.count('playerDamaged');
    r.run(10);
    const b = r.h.boss;
    console.log(`[resume] legacy before death hp ${before.hp.toFixed(0)} phase ${before.phase} · after: hp ${b.hp().toFixed(0)} phase ${b.bossInfo().phase} engaged ${b.bossInfo().engaged} gate closed ${r.gates.isClosed(r.fortId)} disengaged ${r.count('bossDisengaged') - disBefore} from post ${distXZ(b.pos, r.post).toFixed(2)} m`);
    expect(before.phase).toBeGreaterThanOrEqual(2);
    expect(r.count('bossDisengaged') - disBefore).toBe(1);
    expect(r.gates.isClosed(r.fortId)).toBe(false);
    expect(b.bossInfo().engaged).toBe(false);
    expect(b.hp()).toBe(SHOGUN.hp);
    expect(b.bossInfo().phase).toBe(1);
    expect(r.count('playerDamaged')).toBe(hitsBefore);
    expect(distXZ(b.pos, r.post)).toBeLessThan(2);
    // the next approach
    const eng = r.count('bossEngaged');
    r.h.player.pos = { x: 0, y: 0.02, z: -8 }; // (the stub player walks back in: placed inside, in his view)
    r.run(3);
    expect(r.count('bossEngaged')).toBe(eng + 1);
    expect(r.gates.isClosed(r.fortId)).toBe(true);
  });

  it('a BEATEN Shogun stays beaten: no respawn, no engagement, the gate open', () => {
    const r = rig();
    r.run(2);
    for (let k = 0; k < 60 && r.h.boss.alive(); k++) {
      hurt(r, 40);
      r.run(0.2);
    }
    expect(r.h.boss.alive()).toBe(false);
    killPlayer(r);
    r.run(1);
    r.h.player.respawn(FAR, r.h.ctx());
    r.run(1);
    r.h.player.pos = { x: 0, y: 0.02, z: -8 };
    r.run(3);
    expect(r.h.boss.alive()).toBe(false);
    expect(r.count('bossEngaged')).toBe(1);
    expect(r.count('bossDefeated')).toBe(1);
    expect(r.gates.isClosed(r.fortId)).toBe(false);
  });
});
