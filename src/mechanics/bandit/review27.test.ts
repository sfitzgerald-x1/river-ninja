// ARENA 1 — THE OPEN CAMP, step 1: pursuit, no reset, tracking (user ruling: "the camp stays open, but if you leave,
// the King and his henchmen chase you (no reset); you can't shake the fight"). The ascent-shaped camp fixture: the
// north opening (z ≈ 14, 12 m wide) leads onto open ground to z 60.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { BANDIT, BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ascentCampLevel } from './ascent';
import { isBandit, type BanditActor } from './bandit';
import { KING_TEST } from './king';
import { at, setup } from './kingkit';

vi.setConfig({ testTimeout: 60_000 });
afterEach(() => void (KING_TEST.legacyCamp = false));

type W = ReturnType<typeof setup>;
/** A stub player that cannot die (the chase is under test, not his health) and is moved by hand. */
function camp(playerAt: Vec3 = at(0, 0, 6)) {
  const w = setup([kingSpawn()], playerAt, ascentCampLevel(), Math.PI, { henchmen: true });
  return w;
}
const immortal = (w: W) => {
  w.player.health.hp = w.player.health.max;
};
/** Move the player toward `to` at `speed` m/s (on the flat fixture floor), every tick, for `secs` (then he stands). */
function runTo(w: W, to: Vec3, speed: number, secs: number, each?: () => void): void {
  w.run(secs, undefined, () => {
    const p = w.player.pos;
    const d = distXZ(p, to);
    const s = Math.min(d, speed * FIXED_DT);
    if (d > 1e-6) {
      p.x += ((to.x - p.x) / d) * s;
      p.z += ((to.z - p.z) / d) * s;
    }
    immortal(w);
    each?.();
  });
}
const henchmen = (w: W): BanditActor[] => w.sim.actors.filter((a): a is BanditActor => isBandit(a) && a.alive() && a.groupId === w.king().groupId);

describe('ARENA 1 (open camp) step 1: pursuit, no reset, tracking', () => {
  it('the player runs out of the north opening to 45 m: no bossDisengaged, engaged on every tick; the King and his henchmen follow him out, running beyond 15 m', () => {
    const w = camp();
    w.run(1, undefined, () => immortal(w));
    const k = w.king();
    expect(k.bossInfo().engaged).toBe(true);
    let notEngaged = 0;
    let maxKingSpeed = 0;
    let prev = { ...k.pos };
    const hSpeed = new Map<number, number>();
    const hPrev = new Map<number, Vec3>();
    const watch = () => {
      if (!k.bossInfo().engaged) notEngaged++;
      maxKingSpeed = Math.max(maxKingSpeed, distXZ(prev, k.pos) / FIXED_DT);
      prev = { ...k.pos };
      for (const h of henchmen(w)) {
        const q = hPrev.get(h.id);
        if (q && h.debug().action === 'none') hSpeed.set(h.id, Math.max(hSpeed.get(h.id) ?? 0, distXZ(q, h.pos) / FIXED_DT));
        hPrev.set(h.id, { ...h.pos });
      }
    };
    runTo(w, at(0, 0, 45), BANDIT_KING.pursuit.runSpeed + 3.5, 4, watch); // a sprint out (12.5 m/s)
    runTo(w, at(0, 0, 45), 0, 20, watch); // then he stands
    const kd = distXZ(k.pos, w.player.pos);
    console.log(`[open camp] out to 45 m: King ${kd.toFixed(1)} m from the player after 20 s (max speed ${maxKingSpeed.toFixed(1)} m/s), henchmen ${henchmen(w).map((h) => distXZ(h.pos, w.player.pos).toFixed(1)).join(', ')} m (max ${[...hSpeed.values()].map((v) => v.toFixed(1)).join(', ')} m/s)`);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(notEngaged).toBe(0);
    expect(kd).toBeLessThanOrEqual(6);
    expect(maxKingSpeed).toBeGreaterThan(BANDIT_KING.walkSpeed + 2);
    expect(maxKingSpeed).toBeLessThanOrEqual(BANDIT_KING.charge.speed + 0.5); // on foot (a charge at most): never a teleport
    for (const h of henchmen(w)) expect(distXZ(h.pos, w.player.pos), `henchman ${h.id}`).toBeLessThanOrEqual(8);
    expect(Math.max(...hSpeed.values())).toBeGreaterThan(BANDIT.chaseSpeed + 1);
  });

  it('out of his sight (60 m away behind the camp): he never loses the player — no lost state, his henchmen never search or stand down', () => {
    const w = camp();
    w.run(1, undefined, () => immortal(w));
    const k = w.king();
    let lost = 0;
    let notAlert = 0;
    runTo(w, at(-40, 0, -45), 12.5, 6, () => {
      if (k.debugInfo().lost) lost++;
      for (const h of henchmen(w)) if (h.awareness() !== 'alert') notAlert++;
    });
    runTo(w, at(-40, 0, -45), 0, 15, () => {
      if (k.debugInfo().lost) lost++;
      for (const h of henchmen(w)) if (h.awareness() !== 'alert') notAlert++;
    });
    expect(lost).toBe(0);
    expect(notAlert).toBe(0);
    expect(k.bossInfo().engaged).toBe(true);
    expect(distXZ(k.pos, w.player.pos)).toBeLessThan(25); // and he is on his way
  });

  it('a PHASED player is lost, not gone: still engaged, they search within ≈ 6 m of his last known position, and pick him up the moment he is detectable', () => {
    const w = camp();
    w.run(1, undefined, () => immortal(w));
    const k = w.king();
    runTo(w, at(0, 0, 40), 12.5, 3);
    runTo(w, at(0, 0, 40), 0, 6); // they close on him
    const lk = { ...w.player.pos };
    const phased = { on: true };
    const st = w.player as unknown as { stealth: () => object };
    const base = st.stealth.bind(w.player);
    st.stealth = () => ({ ...base(), phased: phased.on, hidden: phased.on });
    let notEngaged = 0;
    let unaware = 0;
    let far = 0;
    runTo(w, at(30, 0, 55), 6, 12, () => {
      if (!k.bossInfo().engaged) notEngaged++;
      for (const h of henchmen(w)) if (h.awareness() === 'unaware') unaware++;
      if (w.sim.time > 4 && distXZ(k.pos, lk) > 9) far++;
    });
    expect(k.debugInfo().lost).toBe(true);
    expect(notEngaged).toBe(0);
    expect(unaware).toBe(0);
    expect(far).toBe(0);
    phased.on = false;
    runTo(w, at(30, 0, 55), 0, 1);
    expect(k.debugInfo().lost).toBe(false);
    expect(w.events('bossDisengaged').length).toBe(0);
  });

  it('the player DIES out on the road: then (and only then) bossDisengaged and the full reset', () => {
    const w = camp();
    w.run(1, undefined, () => immortal(w));
    const k = w.king();
    k.receiveHit({ attackerId: w.player.id, kind: 'swipe', damage: 40, knockback: { x: 0, y: 0, z: 0 }, pos: { ...k.pos } } as never, w.ctx());
    runTo(w, at(0, 0, 45), 12.5, 10);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(k.hp()).toBeLessThan(k.maxHp());
    w.player.health.hp = 0;
    w.run(0.5);
    expect(w.events('bossDisengaged').length).toBe(1);
    expect(k.hp()).toBe(k.maxHp());
  });

  it('beyond the WEST palisade (no opening on that side): every henchman finds its way out of the camp (the opening, then round the wall) and is on him within 25 s — none stops short of a waypoint by its hold distance', () => {
    const w = camp();
    w.run(1, undefined, () => immortal(w));
    runTo(w, at(-8, 0, 13), 12.5, 2); // out through the north opening…
    runTo(w, at(-30, 0, 13), 12.5, 2);
    runTo(w, at(-30, 0, 0), 12.5, 1.5); // …round to the west side, behind the palisade
    runTo(w, at(-30, 0, 0), 0, 25);
    const k = w.king();
    const far = henchmen(w).map((h) => distXZ(h.pos, w.player.pos));
    console.log(`[open camp] west of the palisade: King ${distXZ(k.pos, w.player.pos).toFixed(1)} m, henchmen ${far.map((d) => d.toFixed(1)).join(', ')} m`);
    expect(far.length).toBeGreaterThan(0);
    for (const d of far) expect(d).toBeLessThanOrEqual(6);
    expect(distXZ(k.pos, w.player.pos)).toBeLessThanOrEqual(6);
  });
});
