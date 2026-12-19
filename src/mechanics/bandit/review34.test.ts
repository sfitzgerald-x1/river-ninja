// A GATE CHANGE ANYWHERE MUST NOT DROP HIS PERCH PROTECTION (chase confirmation 2f3b707f, reviewer's probe pinned):
// on a dynamic-solid change navigation is invalidated at once, but the last PROVEN ranged protection (out of reach, its
// dead spots) stays in force until the re-check on the new geometry completes — and a gate that really opens a way to
// the player ends it as soon as that re-check completes.
import { describe, expect, it, vi } from 'vitest';
import { type Actor } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { alongYaw } from './botkit';
import { at, flatLevel, setupReal, solid } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });

const opts = { autoRespawn: false, check: false, henchmen: false };
const spawn = { ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 };
const court = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };
type W = ReturnType<typeof setupReal>;
function step(w: W, n: number) {
  for (let i = 0; i < n; i++) {
    w.player.health.hp = w.player.health.max;
    w.step();
  }
}
function boot(w: W) {
  step(w, 1);
  w.king().notice(w.ctx(), w.player.pos, 'hit');
  step(w, 1);
}

describe('a dynamic-solid change keeps his proven ranged protection until reach is re-checked', () => {
  it("the reviewer's case: two UNRELATED gates swap on a real shuriken's impact tick, the player on a still-unreachable roof → 0 damage, never reachable", () => {
    const roof = solid(box3(-0.57, 0, 20, 0.57, 5, 42));
    const quietA = { ...solid(box3(-55, 0, -44, -53, 6, -43.75)), id: 690003 };
    const quietB = { ...solid(box3(53, 0, -34, 55, 6, -33.75)), id: 690004 };
    const trace = (changeAt: number, stopAt: number) => {
      const w = setupReal([spawn], at(0.12, 5.001, 28), { ...flatLevel([roof]), forts: [court] }, 0, opts);
      const k = w.king();
      const p = w.player;
      w.sim.physics.setDynamicSolids([quietA]);
      boot(w);
      step(w, 360);
      expect(k.cannotReach()).toBe(true);
      p.grantAbility('phase');
      const hp0 = k.hp();
      let firstDeflect = -1;
      let cleared = 0;
      for (let i = 1; i <= stopAt; i++) {
        if (i === changeAt) w.sim.physics.setDynamicSolids([quietB]);
        p.health.hp = p.health.max;
        const yawTo = Math.atan2(k.pos.x - p.pos.x, k.pos.z - p.pos.z);
        const j = i - 1;
        const yaw = (Math.floor(j / 37) % 2) * Math.PI;
        w.step(j % 37 === 5 ? alongYaw(p, yawTo, k, [], ['throw']) : scriptedInput(j % 37 === 0 ? ['forward'] : [], j % 37 === 0 ? ['ability3'] : [], [], yaw));
        if (!k.cannotReach()) cleared++;
        if (firstDeflect < 0 && w.events('deflect', (x) => x.targetId === k.id && x.attackerId === p.id).length) firstDeflect = i;
      }
      return { damage: hp0 - k.hp(), firstDeflect, cleared };
    };
    const stable = trace(-1, 1080);
    expect(stable.firstDeflect).toBeGreaterThan(0);
    expect(stable.damage).toBe(0);
    const reconfigured = trace(stable.firstDeflect, stable.firstDeflect + 120);
    console.log(`[review34] remote gate swap on the impact tick (${stable.firstDeflect}): damage ${reconfigured.damage}, ticks not out of reach ${reconfigured.cleared}`);
    expect(reconfigured.damage).toBe(0);
    expect(reconfigured.cleared).toBe(0);
  });

  it('the opposite: a gate across the only ramp up to the player opens → he is reachable as soon as the re-check completes, and comes', () => {
    // a 4 m plateau (x −15…15, z 32…58; the player at its middle, beyond any leap from the ground round it) reached
    // only by a 5 m wide terrain ramp from z 8 (walled along its low part); a 6 m gate across the ramp's foot
    const h = (x: number, z: number) => {
      if (Math.abs(x) <= 15 && z >= 32 && z <= 58) return 4;
      if (Math.abs(x) <= 2.5 && z >= 8 && z < 32) return ((z - 8) / 24) * 4;
      return 0;
    };
    const walls = [solid(box3(-3.5, 0, 6, -2.5, 6, 12)), solid(box3(2.5, 0, 6, 3.5, 6, 12))];
    const gate = { ...solid(box3(-2.5, 0, 6, 2.5, 6, 6.5)), id: 690010 };
    const w = setupReal([spawn], at(0, 4.001, 45), { ...flatLevel(walls, [], h), forts: [court] }, 0, opts);
    const k = w.king();
    w.sim.physics.setDynamicSolids([gate]);
    boot(w);
    step(w, 600);
    expect(k.cannotReach()).toBe(true);
    // a shuriken now is cut
    const shuriken = () => deliverHit(w.ctx(), k as Actor, { ...makeHit(w.player, k, { kind: 'shuriken', damage: 8, poiseDamage: 0, knockback: 0 }), thrown: true });
    const hpA = k.hp();
    shuriken();
    expect(k.hp()).toBe(hpA);
    // the gate opens
    w.sim.physics.setDynamicSolids([]);
    let ticks = 0;
    while (k.cannotReach() && ticks < 600) {
      step(w, 1);
      ticks++;
    }
    console.log(`[review34] gate opened: reachable again after ${ticks} ticks (${(ticks / 60).toFixed(2)} s)`);
    expect(k.cannotReach()).toBe(false);
    expect(ticks).toBeLessThanOrEqual(60);
    // and he comes: round to the ramp's foot and up it, onto the plateau and to the player
    let t = 0;
    while (Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z) > 4 && t < 1500) {
      step(w, 1);
      t++;
    }
    console.log(`[review34] then on the plateau beside the player after ${(t / 60).toFixed(2)} s (his feet at ${k.pos.y.toFixed(2)} m)`);
    expect(Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z)).toBeLessThanOrEqual(4);
    expect(k.pos.y).toBeGreaterThan(3.5);
  });
});
