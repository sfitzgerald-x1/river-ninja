// The review of cb588548 (bandit reviewer): (1) protection from thrown weapons is remembered PER SPOT — a completed reach
// check speaks only for where the player stands now; (2) a flurry follow-up may take up to followUpAimWait to align, so
// a 2 m sprint circle no longer cancels every follow-up. The reviewer's fixtures, pinned.
import { describe, expect, it, vi } from 'vitest';
import { type Actor } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { kingSpawn } from './arena';
import { ascentFort } from './ascent';
import { alongYaw } from './botkit';
import { KING_AI } from './king';
import { at, flatLevel, setupReal, solid } from './kingkit';

vi.setConfig({ testTimeout: 120_000 });

const opts = { autoRespawn: false, check: false, henchmen: false };
const spawn = { ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 };
const court = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };
type W = ReturnType<typeof setupReal>;
const step = (w: W, n: number) => {
  for (let i = 0; i < n; i++) {
    w.player.health.hp = w.player.health.max;
    w.step();
  }
};
const boot = (w: W) => {
  step(w, 1);
  w.king().notice(w.ctx(), w.player.pos, 'hit');
  step(w, 1);
};
const set = (w: W, x: number, y: number, z: number) => {
  Object.assign(w.player.pos, { x, y, z });
  Object.assign(w.player.vel, at(0, 0, 0));
};

describe('protection is remembered per spot', () => {
  const roof = () => solid(box3(-0.57, 0, 13, 0.57, 5, 42));
  const quietA = () => ({ ...solid(box3(-55, 0, -44, -53, 6, -43.75)), id: 690003 });
  const quietB = () => ({ ...solid(box3(53, 0, -34, 55, 6, -33.75)), id: 690004 });

  it("the reviewer's case: protected on a 5 m roof; down to reachable ground while two unrelated gates swap; back on the SAME roof → a real shuriken is cut (0 damage), as in the no-swap control", () => {
    const trace = (change: boolean) => {
      const w = setupReal([spawn], at(0.12, 5.001, 22), { ...flatLevel([roof()]), forts: [court] }, 0, opts);
      const k = w.king();
      const p = w.player;
      w.sim.physics.setDynamicSolids([quietA()]);
      boot(w);
      step(w, 360);
      expect(k.cannotReach()).toBe(true);
      set(w, k.pos.x > 0 ? k.pos.x + 3 : k.pos.x - 3, 0.001, k.pos.z);
      if (change) w.sim.physics.setDynamicSolids([quietB()]);
      let ground = 0;
      while (k.cannotReach() && ground < 90) {
        step(w, 1);
        ground++;
      }
      expect(k.cannotReach()).toBe(false); // the ground is reachable: proven
      const hp0 = k.hp();
      set(w, 0.12, 5.001, 22);
      for (let i = 1; i <= 70; i++) {
        p.health.hp = p.health.max;
        const yaw = Math.atan2(k.pos.x - p.pos.x, k.pos.z - p.pos.z);
        w.step(i === 1 ? alongYaw(p, yaw, k, [], ['throw']) : scriptedInput([], [], [], yaw));
      }
      return { damage: hp0 - k.hp(), throws: w.events('throw', (e) => e.ownerId === p.id).length, deflects: w.events('deflect', (e) => e.targetId === k.id).length };
    };
    const control = trace(false);
    const changed = trace(true);
    console.log(`[review36] return to the roof: control ${JSON.stringify(control)}, gates swapped ${JSON.stringify(changed)}`);
    expect(control.throws).toBe(1);
    expect(changed.throws).toBe(1);
    expect(control.damage).toBe(0);
    expect(changed.damage).toBe(0);
  });

  it('the mirror: a spot proven reachable is not protected by a verdict about another spot (a shuriken from the ground beside him lands)', () => {
    const w = setupReal([spawn], at(0.12, 5.001, 22), { ...flatLevel([roof()]), forts: [court] }, 0, opts);
    const k = w.king();
    w.sim.physics.setDynamicSolids([quietA()]);
    boot(w);
    step(w, 360);
    expect(k.cannotReach()).toBe(true);
    set(w, k.pos.x > 0 ? k.pos.x + 3 : k.pos.x - 3, 0.001, k.pos.z);
    w.sim.physics.setDynamicSolids([quietB()]);
    let ground = 0;
    while (k.cannotReach() && ground < 90) {
      step(w, 1);
      ground++;
    }
    expect(k.cannotReach()).toBe(false);
    const hp0 = k.hp();
    deliverHit(w.ctx(), k as Actor, { ...makeHit(w.player, k, { kind: 'shuriken', damage: 8, poiseDamage: 0, knockback: 0 }), thrown: true });
    console.log(`[review36] the mirror: a thrown hit from reachable ground 3 m beside him → ${hp0 - k.hp()} damage`);
    expect(hp0 - k.hp()).toBeGreaterThan(0);
  });
});

describe('a flurry follow-up may take up to followUpAimWait to align', () => {
  // the reviewer's orbit fixture: a wide open court, the player circling him at r for a minute at 12.5 m/s
  const orbit = (r: number, controlled: boolean) => {
    const dt = 1 / 60;
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0, r), { ...flatLevel(), forts: [{ ...ascentFort(), gate: undefined, courtyard: box3(-36, -1, -36, 36, 25, 36) }] }, 0, opts);
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    let primary = 0;
    let follow = 0;
    let pips = 0;
    let prev = '';
    let worst = 0;
    for (let i = 0; i < 3600; i++) {
      w.player.health.hp = w.player.health.max;
      const dx = w.player.pos.x - k.pos.x;
      const dz = w.player.pos.z - k.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const a = Math.atan2(dx, dz);
      if (controlled) {
        const t = a + (12.5 * dt) / r;
        Object.assign(w.player.pos, at(k.pos.x + r * Math.sin(t), 0.001, k.pos.z + r * Math.cos(t)));
        Object.assign(w.player.vel, at(0, 0, 0));
        w.step();
      } else {
        const steer = Math.max(-2, Math.min(2, (r - len) * 1.2));
        w.step(scriptedInput(['forward', 'sprint'], [], [], a + Math.atan2(1, steer)));
      }
      pips += w.player.health.max - w.player.health.hp;
      const st = k.currentState();
      if (st === 'tell' && prev !== st) primary++;
      if (st === 'retell' && prev !== st) {
        follow++;
        worst = Math.max(worst, k.tellAimErrDeg());
      }
      prev = st;
    }
    return { primary, follow, pips, worst };
  };
  // main (44e8d4e4) in the reviewer's run: r 2 sprint 21 attacks, 42 follow-ups, 23 pips; r 2 controlled 21 / 40 / 22
  const MAIN = { sprint: { follow: 42, pips: 23 }, controlled: { follow: 40, pips: 22 } };

  // The lead's ruling (73b1f780): against a 2 m sprint circle no facing gate can land a blow (a swing opened on target
  // lands 0.33–0.5 s later, 118–180° behind the player); main's pips there were chance hits from swings opened off
  // target. So the damage target is withdrawn; what stays: the follow-ups are not cancelled (the 0.6 s pivot wait) and
  // none opens beyond 30°. Whether circling WINS is the orbit striker's bench row, not this fixture.
  it('a 2 m sprint circle: the follow-ups are not cancelled (≥ 2/3 of main\'s count) and every one opens within 30°', () => {
    for (const controlled of [false, true]) {
      const o = orbit(2, controlled);
      const m = controlled ? MAIN.controlled : MAIN.sprint;
      console.log(`[review36] 2 m circle (${controlled ? 'controlled' : 'real sprint'}): ${o.primary} attacks, ${o.follow} follow-ups (main ${m.follow}), ${o.pips} pips (main ${m.pips}); worst follow-up facing error ${o.worst.toFixed(1)}°`);
      expect(o.follow).toBeGreaterThanOrEqual(Math.ceil((2 / 3) * m.follow));
      expect(o.worst).toBeLessThanOrEqual(KING_AI.tellAimDeg + 1e-6);
    }
  });

  it('a 4 m circle is unchanged (no flurry follow-ups there, before or after)', () => {
    const o = orbit(4, true);
    console.log(`[review36] 4 m circle (controlled): ${o.primary} attacks, ${o.follow} follow-ups, ${o.pips} pips`);
    expect(o.follow).toBe(0);
  });
});

describe('an unexpired proof is never evicted by count (the re-read of be094edd)', () => {
  const roof = () => solid(box3(-0.57, 0, 13, 0.57, 5, 60));
  const knownAt = (w: W, q: { x: number; y: number; z: number }) => (w.king() as unknown as { fromDeadSpot: (c: ReturnType<W['ctx']>, p: typeof q) => boolean }).fromDeadSpot(w.ctx(), q);
  const until = (w: W, pred: () => boolean, limit: number) => {
    let n = 0;
    while (!pred() && n < limit) {
      step(w, 1);
      n++;
    }
    return n;
  };
  const throwFrom = (w: W) => {
    const k = w.king();
    const p = w.player;
    const hp0 = k.hp();
    for (let i = 1; i <= 60; i++) {
      p.health.hp = p.health.max;
      const yaw = Math.atan2(k.pos.x - p.pos.x, k.pos.z - p.pos.z);
      w.step(i === 1 ? alongYaw(p, yaw, k, [], ['throw']) : scriptedInput([], [], [], yaw));
    }
    return hp0 - k.hp();
  };
  it("the reviewer's case: seven spots 2 m apart on one roof, down to reachable ground, back to the FIRST (its proof under 10 s old) → a real shuriken is cut", () => {
    const first = at(0.12, 5.001, 20);
    const w = setupReal([spawn], first, { ...flatLevel([roof()]), forts: [court] }, 0, opts);
    const k = w.king();
    boot(w);
    until(w, () => k.cannotReach() && knownAt(w, first), 380);
    const t0 = w.sim.time;
    for (let i = 1; i <= 6; i++) {
      const spot = at(0.12, 5.001, 20 + 2 * i);
      set(w, spot.x, spot.y, spot.z);
      until(w, () => knownAt(w, spot), 200);
      expect(knownAt(w, spot)).toBe(true);
    }
    set(w, k.pos.x > 0 ? k.pos.x + 3 : k.pos.x - 3, 0.001, k.pos.z);
    until(w, () => !k.cannotReach(), 120);
    expect(k.cannotReach()).toBe(false);
    set(w, first.x, first.y, first.z);
    const age = w.sim.time - t0;
    const known = knownAt(w, first);
    const dmg = throwFrom(w);
    console.log(`[review36] seven spots: the first's proof ${age.toFixed(2)} s old, remembered ${known}, a real shuriken → ${dmg} damage`);
    expect(age).toBeLessThan(10);
    expect(known).toBe(true);
    expect(dmg).toBe(0);
  });
  it('a 20-spot run along a long roof: every remembered spot holds; 0 damage from a shuriken thrown at each while the verdict holds', () => {
    const first = at(0.12, 5.001, 16);
    const w = setupReal([spawn], first, { ...flatLevel([roof()]), forts: [court] }, 0, opts);
    const k = w.king();
    boot(w);
    until(w, () => k.cannotReach() && knownAt(w, first), 380);
    const spots = [first];
    let damage = 0;
    let throws = 0;
    for (let i = 1; i < 20; i++) {
      const spot = at(0.12, 5.001, 16 + 2 * i);
      set(w, spot.x, spot.y, spot.z);
      until(w, () => knownAt(w, spot), 200);
      spots.push(spot);
      expect(k.cannotReach()).toBe(true);
      damage += throwFrom(w);
      throws++;
    }
    const stillKnown = spots.filter((q) => knownAt(w, q)).length;
    const entries = (k as unknown as { deadSpots: unknown[] }).deadSpots.length;
    console.log(`[review36] 20-spot run: ${throws} real shurikens, ${damage} damage; ${stillKnown} of 20 spots remembered at the end, ${entries} entries (the oldest proof ${w.sim.time.toFixed(1)} s into the fight)`);
    expect(damage).toBe(0);
  });
});
