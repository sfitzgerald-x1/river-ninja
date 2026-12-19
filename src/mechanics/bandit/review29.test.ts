// ARENA 1 — THE OPEN CAMP, step 3 (ruling 4): "you can't shake the fight" also means no cheese from where he cannot go.
// While no walkable route reaches the player (a perch he cannot leap onto, the far bank of deep water) — after a second
// of failed checks, cleared at once by a success — the King takes NO damage from the player's thrown weapons or Fire
// (the `deflect`), holds the nearest walkable ground within unreachable.holdRange with a cleaver lane and throws on his
// normal cadence; his henchmen hold their ground too and stay hittable; the old 20 s chip reset is gone; and the fight
// stays engaged (no regeneration for the player).
import { describe, expect, it, vi } from 'vitest';
import type { River, Solid } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { kingSpawn } from './arena';
import { ascentCampLevel } from './ascent';
import { isBandit, type BanditActor } from './bandit';
import { bossHoldsSquad, groupContactGate, noteContact } from './common';
import { squadFor } from '../enemies';
import { KING_AI } from './king';
import { at, flatLevel, setup } from './kingkit';

vi.setConfig({ testTimeout: 90_000 });

const K = BANDIT_KING;
/** A 1.2 m pillar, 4.5 m tall, outside the camp's north opening: no room for his feet on it, nothing to walk up. */
const PILLAR: Solid = { id: 46_001, box: box3(-0.6, 0, 34.4, 0.6, 4.5, 35.6), material: 'stone' };
const TOP = at(0, 4.5 + 0.001, 35);

function pillarCamp() {
  const lv = ascentCampLevel();
  lv.solids = [...lv.solids, PILLAR];
  return setup([kingSpawn()], at(0, 0, 6), lv, Math.PI, { henchmen: true });
}
type W = ReturnType<typeof pillarCamp>;
const henchmen = (w: W): BanditActor[] => w.sim.actors.filter((a): a is BanditActor => isBandit(a) && a.alive() && a.groupId === w.king().groupId);
/** Hold the stub player at `p` (and alive). */
const pin = (w: W, p: Vec3) => {
  Object.assign(w.player.pos, p);
  w.player.vel = { x: 0, y: 0, z: 0 };
  w.player.health.hp = w.player.health.max;
};
const shuriken = (w: W, t = w.king()) => deliverHit(w.ctx(), t, makeHit(w.player, t, { kind: 'shuriken', damage: 6, knockback: 0 }));

describe('ARENA 1 (open camp) step 3: unreachable', () => {
  it('60 s on a pillar he cannot climb or leap onto: engaged throughout, every shuriken and burn cut (deflect), cleavers on his normal cadence from within the hold range; his henchmen hold their ground and stay hittable', () => {
    const w = pillarCamp();
    w.run(1, undefined, () => pin(w, w.player.pos));
    const k = w.king();
    expect(k.bossInfo().engaged).toBe(true);
    // he follows to the pillar's foot (the player stands on its top from the start of the stand-off)
    let notEngaged = 0;
    let firstUnreachable = null as number | null;
    const t0 = w.sim.time;
    let hits = 0;
    let landed = 0;
    let nextThrow = t0 + 6;
    const hp0 = k.hp();
    w.run(60, undefined, () => {
      pin(w, TOP);
      if (!k.bossInfo().engaged) notEngaged++;
      if (k.cannotReach() && firstUnreachable === null) firstUnreachable = w.sim.time - t0;
      if (w.sim.time >= nextThrow) {
        nextThrow += 2;
        hits++;
        const r = shuriken(w);
        if (r.applied) landed++;
        // and a burn tick of his Fire (kind 'fire', no poise)
        const b = deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'fire', damage: 2, knockback: 0, poise: 0 } as never));
        if (b.applied) landed++;
      }
    });
    const throws = w.events('enemyTelegraph', (e) => e.enemyId === k.id && e.kind === 'throw').length;
    const deflects = w.events('deflect', (e) => e.targetId === k.id).length;
    console.log(`[unreachable] pillar 60 s: unreachable from ${firstUnreachable?.toFixed(2)} s, ${hits} shurikens + ${hits} burns → ${landed} landed, ${deflects} deflects, ${throws} cleaver tells, King ${distXZ(k.pos, TOP).toFixed(1)} m from the pillar, HP ${hp0} → ${k.hp()}`);
    expect(notEngaged).toBe(0);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(firstUnreachable).not.toBeNull();
    expect(landed).toBe(0);
    expect(deflects).toBe(2 * hits);
    expect(k.hp()).toBe(hp0);
    expect(throws).toBeGreaterThanOrEqual(Math.floor(55 / K.cleaverThrow.cooldown) - 2); // his normal cadence (5 s)
    expect(throws).toBeLessThanOrEqual(Math.ceil(60 / K.cleaverThrow.cooldown) + 1); // never the 2.5 s perch cadence
    expect(distXZ(k.pos, TOP)).toBeLessThanOrEqual(K.unreachable.holdRange + 1.5);
    for (const h of henchmen(w)) {
      expect(distXZ(h.pos, TOP), `henchman ${h.id}`).toBeLessThanOrEqual(K.unreachable.holdRange + 2.5);
      expect(shuriken(w, h as never).applied, `henchman ${h.id} is hittable`).toBe(true);
    }
  });

  it('the moment a route exists they come: he steps down off the pillar → reachable within a check, the King on him within 6 s; the reach state never flickers (unreachable only after 1 s of failures)', () => {
    const w = pillarCamp();
    w.run(1, undefined, () => pin(w, w.player.pos));
    const k = w.king();
    let up = null as number | null;
    let flips = 0;
    let prev = false;
    w.run(20, undefined, () => {
      pin(w, TOP);
      const u = k.cannotReach();
      if (u !== prev) flips++;
      prev = u;
      if (u && up === null) up = w.sim.time;
    });
    expect(k.cannotReach()).toBe(true);
    expect(flips).toBe(1);
    const down = at(2.5, 0, 35);
    const t1 = w.sim.time;
    let reachableAt = null as number | null;
    let closeAt = null as number | null;
    w.run(8, undefined, () => {
      pin(w, down);
      if (!k.cannotReach() && reachableAt === null) reachableAt = w.sim.time - t1;
      if (closeAt === null && distXZ(k.pos, down) <= KING_AI.flurryStart) closeAt = w.sim.time - t1;
    });
    console.log(`[unreachable] stepped down: reachable after ${reachableAt?.toFixed(2)} s, the King within ${KING_AI.flurryStart} m after ${closeAt?.toFixed(2)} s`);
    expect(reachableAt).not.toBeNull();
    expect(reachableAt!).toBeLessThanOrEqual(K.pursuit.reachCheckEvery + 0.05);
    expect(closeAt).not.toBeNull();
    expect(closeAt!).toBeLessThanOrEqual(6);
  });

  it('the far bank of DEEP water (1.5 m): unreachable — thrown hits cut; the old 20 s chip reset never comes', () => {
    const deep: River = { points: [{ x: -60, y: -27 }, { x: 60, y: -27 }], widths: [8, 8], surfaceY: [1.5, 1.5], flow: 0 };
    const lv = { ...flatLevel(), rivers: [deep] };
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -40), yaw: 0, groupId: 77 }], at(0, 0, -15), lv, Math.PI, { henchmen: false });
    const k = w.king();
    w.run(0.05);
    k.notice(w.ctx(), w.player.pos, 'hit');
    let landed = 0;
    let n = 0;
    let next = 8;
    w.run(40, undefined, () => {
      pin(w, at(0, 0, -15));
      if (w.sim.time >= next) {
        next += 1;
        n++;
        if (shuriken(w).applied) landed++;
      }
    });
    console.log(`[unreachable] far bank: ${n} shurikens, ${landed} landed, King at z ${k.pos.z.toFixed(1)}, engaged ${k.bossInfo().engaged}`);
    expect(k.cannotReach()).toBe(true);
    expect(landed).toBe(0);
    expect(k.bossInfo().engaged).toBe(true);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(k.hp()).toBe(k.maxHp());
  });
});

describe('ARENA 1: CUT WHILE PURSUING — a thrown weapon from his front, beyond pursuit.runBeyond, while he pursues', () => {
  /** Engaged, the player out on the open ground beyond the north opening, the King running at him: `d` m apart. */
  function pursuing(d: number) {
    const w = setup([kingSpawn()], at(0, 0, 6), ascentCampLevel(), Math.PI, { henchmen: false });
    const k = w.king();
    w.run(0.3);
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.3);
    pin(w, at(0, 0, 55));
    let ok = false;
    for (let i = 0; i < 60 * 12 && !ok; i++) {
      w.step();
      pin(w, at(0, 0, 55));
      ok = k.pursuing() && !(k as unknown as { campTarget: boolean }).campTarget && k.currentState() === 'approach' && distXZ(k.pos, w.player.pos) > d + 3;
    }
    expect(ok).toBe(true);
    // the player `d` m straight ahead of him
    const f = { x: Math.sin(k.yaw), z: Math.cos(k.yaw) };
    pin(w, { x: k.pos.x + f.x * d, y: k.pos.y, z: k.pos.z + f.z * d });
    return { w, k };
  }
  const fire = (w: W, splash = false) =>
    deliverHit(w.ctx(), w.king(), { ...makeHit(w.player, w.king(), { kind: 'fire', damage: splash ? 36 : 48, poiseDamage: splash ? 50 : 70, knockback: 0 }), thrown: true, ...(splash ? { splash: true } : null) } as never);
  it('beyond runBeyond, from his front: a shuriken and a direct Fire bolt are cut (`deflect`, no damage)', () => {
    const { w, k } = pursuing(K.pursuit.runBeyond + 8);
    const hp = k.hp();
    const before = w.events('deflect').length;
    shuriken(w);
    fire(w);
    expect(k.hp()).toBe(hp);
    expect(w.events('deflect').length - before).toBe(2);
  });
  it('NOT cut: inside runBeyond (a player who stops and fights at 10 m), from behind, in his openings, or with the player in his camp', () => {
    const near = pursuing(10);
    const h0 = near.k.hp();
    shuriken(near.w);
    expect(near.k.hp()).toBeLessThan(h0);
    const back = pursuing(K.pursuit.runBeyond + 8);
    (back.k as unknown as { yaw: number }).yaw += Math.PI; // he faces away
    const h1 = back.k.hp();
    shuriken(back.w);
    expect(back.k.hp()).toBeLessThan(h1);
    const open = pursuing(K.pursuit.runBeyond + 8);
    (open.k as unknown as { state: string }).state = 'recover';
    const h2 = open.k.hp();
    shuriken(open.w);
    expect(open.k.hp()).toBeLessThan(h2);
    const camp = pursuing(K.pursuit.runBeyond + 8);
    (camp.k as unknown as { campTarget: boolean }).campTarget = true;
    const h3 = camp.k.hp();
    shuriken(camp.w);
    expect(camp.k.hp()).toBeLessThan(h3);
  });
  it("a level-3 Fire burst's SPLASH at his feet still lands while he pursues — at his guarded multiplier (in full once he is within runBeyond)", () => {
    const { w, k } = pursuing(K.pursuit.runBeyond + 8);
    const hp = k.hp();
    fire(w, true);
    expect(hp - k.hp()).toBeCloseTo(36 * K.damageTakenMul * K.guardedTakenMul, 5);
    const near = pursuing(10);
    const h1 = near.k.hp();
    fire(near.w, true);
    expect(h1 - near.k.hp()).toBeCloseTo(36 * K.damageTakenMul, 5);
  });
});

describe('ARENA 1 step 4: the two calls for the archers of his group', () => {
  it('bossHoldsSquad(groupId): true exactly while the King is in an opening; groupContactGate: an arrow within 0.25 s of his landed strike is refused, later it lands', () => {
    const w = setup([kingSpawn()], at(0, 0, 6), ascentCampLevel(), Math.PI, { henchmen: false });
    w.run(0.5);
    const k = w.king();
    const g = k.groupId;
    expect(bossHoldsSquad(w.ctx(), g)).toBe(false);
    const st = k as unknown as { state: string };
    for (const s of ['recover', 'release', 'stun', 'stagger']) {
      st.state = s;
      expect(bossHoldsSquad(w.ctx(), g), s).toBe(true);
    }
    st.state = 'approach';
    expect(bossHoldsSquad(w.ctx(), g)).toBe(false);
    expect(bossHoldsSquad(w.ctx(), g + 999)).toBe(false); // a group with no King
    // the contact stamp: the King's strike lands now — an archer's arrow 0.1 s later is refused, 0.3 s later lands
    const archer = { id: 7001, alive: () => true } as never;
    const sq = squadFor(w.sim.physics, g);
    noteContact(sq, k.id, w.sim.time, k);
    w.run(0.1);
    expect(groupContactGate(w.ctx(), g, archer)).toBe(false);
    w.run(0.2);
    expect(groupContactGate(w.ctx(), g, archer)).toBe(true);
    expect(groupContactGate(w.ctx(), g + 999, archer)).toBe(true);
  });
});
