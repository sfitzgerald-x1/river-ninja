// B-RESUME for the HEAVY samurai: the player dies and resumes at a shrine 150 m away (`respawn(pos, ctx)` →
// `playerRespawn`). A ROAD heavy (no boss) drops its aggro and its token and never strikes the resumed player; an
// ESCORT, when its boss resets the encounter (bossDisengaged), is back at its post at FULL health, unaware, tokens
// released; an escort whose boss is BEATEN stays stood down (no re-engagement after the resume).
import { describe, expect, it } from 'vitest';
import type { Actor, CharacterView, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, distXZ } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies';
import { NO_HIT } from '../shared/damage';
import { alertOn, at, flatLevel, setup, spawn } from './testkit';

const FAR = at(0, 0, -160);
function bigLevel(): Level {
  const l = flatLevel();
  l.bounds = box3(-200, -30, -200, 200, 60, 200);
  l.terrain = terrainFromFn(-200, -200, 2, 201, 201, () => 0);
  return l;
}
/** A stand-in boss in group 1 that behaves as a real one does on the player's death: it disengages (bossDisengaged). */
class ResetBoss implements Actor {
  readonly kind = 'shogun' as const;
  readonly faction = 'enemy' as const;
  readonly groupId = 1;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  engaged = true;
  beaten = false;
  constructor(readonly id: number, public pos: Vec3) {}
  bounds() {
    return bodyBox({ pos: this.pos, radius: 0.45, height: 2 });
  }
  alive() {
    return !this.beaten;
  }
  update() {}
  receiveHit() {
    return NO_HIT;
  }
  hp() {
    return this.beaten ? 0 : 100;
  }
  maxHp() {
    return 100;
  }
  awareness() {
    return 'alert' as const;
  }
  canBeAssassinatedBy() {
    return false;
  }
  notice() {}
  bossInfo() {
    return { name: 'Stub boss', fortId: -1, engaged: this.engaged && !this.beaten, phase: 1, boss: 'dragonEmpress' as const };
  }
  view(): CharacterView {
    return { id: this.id, kind: 'shogun', pos: { ...this.pos }, vel: { ...this.vel }, yaw: this.yaw, anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 2, hp: 100, maxHp: 100, invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null };
  }
}
function rig(withBoss: boolean) {
  const w = setup([spawn(301, at(-3, 0, 7), Math.PI), spawn(302, at(3, 0, 7), Math.PI)], at(0, 0, 0), bigLevel(), 0);
  const boss = new ResetBoss(900, at(0, 0, 10));
  if (withBoss) {
    w.sim.add(boss);
    w.sim.events.on('playerDied', () => {
      if (boss.engaged && !boss.beaten) {
        boss.engaged = false;
        w.sim.events.emit('bossDisengaged', { enemyId: boss.id, fortId: -1 });
      }
    });
  }
  const posts = w.heavies.map((h) => ({ ...h.pos }));
  w.run(0.05);
  for (const h of w.heavies) alertOn(w, h as never);
  return { w, boss, posts, sq: squadFor(w.sim.physics, 1) };
}
const killPlayer = (w: ReturnType<typeof rig>['w']) => {
  const pl = w.player as unknown as { health: { hp: number }; die(c: unknown): void };
  pl.health.hp = 0;
  pl.die(w.ctx());
  expect(w.player.alive()).toBe(false);
};
const damage = (w: ReturnType<typeof rig>['w'], after: number) => w.log.filter((e) => (e.type as string) === 'playerDamaged' && e.time > after).length;

describe('B-RESUME: heavies when the player dies and resumes 150 m away', () => {
  it('a ROAD heavy (no boss): aggro dropped, its token released, it never strikes the resumed player', () => {
    const { w, sq } = rig(false);
    w.run(4); // fighting: a token taken, wind-ups
    killPlayer(w);
    w.run(1);
    w.player.respawn(FAR, w.ctx());
    const resumed = w.sim.time;
    w.run(1);
    const st = w.heavies.map((h) => `${h.id} ${h.debug().awareness} token ${sq.melee.has(h.id)}`);
    w.run(20);
    console.log(`[resume] road heavies 1 s after the resume: ${st.join(' · ')} · after 21 s: ${w.heavies.map((h) => `${h.id} ${h.debug().awareness} from post ${distXZ(h.pos, at(h.id === 301 ? -3 : 3, 0, 7)).toFixed(1)}`).join(' · ')} · hits ${damage(w, resumed)}`);
    expect(damage(w, resumed)).toBe(0);
    for (const h of w.heavies) {
      expect(h.debug().awareness, `${h.id}`).not.toBe('alert');
      expect(sq.melee.has(h.id), `${h.id}`).toBe(false);
    }
  });

  it("an ESCORT: on its boss's reset it is back at its post at FULL health, unaware, its token released", () => {
    const { w, posts, sq } = rig(true);
    w.run(4);
    // a guard is hurt
    (w.heavies[0] as unknown as { health: { hp: number } }).health.hp = 60;
    killPlayer(w);
    w.run(1);
    w.player.respawn(FAR, w.ctx());
    const resumed = w.sim.time;
    w.run(8);
    console.log(`[resume] escorts after the resume: ${w.heavies.map((h, k) => `${h.id} ${h.debug().awareness} hp ${h.hp()}/${h.maxHp()} from post ${distXZ(h.pos, posts[k]).toFixed(2)} token ${sq.melee.has(h.id)}`).join(' · ')} · hits ${damage(w, resumed)}`);
    expect(damage(w, resumed)).toBe(0);
    for (const [k, h] of w.heavies.entries()) {
      expect(h.debug().awareness, `${h.id}`).toBe('unaware');
      expect(h.hp(), `${h.id}`).toBe(h.maxHp());
      expect(distXZ(h.pos, posts[k]), `${h.id}`).toBeLessThan(0.6);
      expect(sq.melee.has(h.id), `${h.id}`).toBe(false);
    }
  });

  it("a BEATEN boss's escort stays stood down: no re-engagement after the resume", () => {
    const { w, boss } = rig(true);
    w.run(3);
    boss.beaten = true;
    w.sim.events.emit('bossDefeated', { enemyId: boss.id, fortId: -1 });
    w.run(2);
    killPlayer(w);
    w.run(1);
    w.player.respawn(FAR, w.ctx());
    w.run(2);
    // the player walks back up to them
    w.player.pos = at(0, 0, 3);
    const back = w.sim.time;
    w.run(6);
    const winds = w.log.filter((e) => (e.type as string) === 'enemyTelegraph' && e.time > back).length;
    console.log(`[resume] beaten boss's escorts: ${w.heavies.map((h) => `${h.id} ${h.debug().awareness} anim ${h.view().anim}`).join(' · ')} · tells after the return ${winds} · hits ${damage(w, back)}`);
    expect(winds).toBe(0);
    expect(damage(w, back)).toBe(0);
  });
});
