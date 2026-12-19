// K-RESUME — death no longer ends the run: after the death beat the game respawns the player at the last shrine and
// RE-SPAWNS every unbeaten boss's whole group (`retire` on each living member, removed, fresh actors with the same ids).
// Real player (the game owns the death beat: autoRespawn off) + real kit.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Actor, EnemySpawn } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { scriptedInput } from '../../core/input';
import { terrainFromFn } from '../../core/terrain';
import { createShogun } from '../boss';
import { createCombatKit } from '../combat';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { CAMP, campLevel, kingSpawn, PLATFORM } from './arena';
import { createBanditActor, isBandit, type BanditActor } from './bandit';
import { aimedAt } from './botkit';
import { contactAllowed, KING_OF_SQUAD, noteContact } from './common';
import { isKing, makeBanditKing, withBanditKing, type BanditKing } from './king';
import { at, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

type W = ReturnType<typeof setupReal>;
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
const NODE_ENV = env.NODE_ENV;
afterEach(() => {
  env.NODE_ENV = NODE_ENV;
});
const deps = () => ({ shuriken: createCombatKit().shuriken });
/** The camp on a 400 m plain (a resume 150 m away). */
const bigCamp = () => {
  const l = campLevel();
  l.bounds = box3(-200, -30, -200, 200, 60, 200);
  l.terrain = terrainFromFn(-200, -200, 1, 401, 401, () => 0);
  return l;
};
/** The three henchmen seated at the fire (the level's sitters, adopted as his starting three). */
const sitters = (): EnemySpawn[] => [0, 1, 2].map((i) => spawn(650 + i, at(CAMP.fire.x - 1.5 + i * 1.5, 0, CAMP.fire.z + 1.6), Math.PI, { groupId: CAMP.groupId, rest: 'sit' }));
const group = (w: W) => w.sim.actors.filter((a) => (isKing(a) || isBandit(a)) && a.groupId === CAMP.groupId) as (BanditKing | BanditActor)[];
const handlerCount = (w: W) => {
  const bus = w.sim.events as unknown as { handlers: Map<unknown, Set<unknown>>; anyHandlers: Set<unknown> };
  let n = bus.anyHandlers.size;
  for (const s of bus.handlers.values()) n += s.size;
  return n;
};
function killPlayer(w: W, by: Actor): number {
  for (let n = 0; n < 120 && w.player.alive(); n++) {
    if (deliverHit(w.ctx(), w.player, makeHit(by, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 })).killed) break;
    w.step();
  }
  expect(w.player.alive()).toBe(false);
  return w.sim.time;
}

/** An awkward moment of the King's fight, reached with the real kit; null when the seeded setup did not produce it. */
type Moment = { name: string; reach: () => W | null };
const moment = (name: string, reach: () => W | null): Moment => ({ name, reach });
const MOMENTS: Moment[] = [
  moment('mid-flurry (a swing active)', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, 3.5), bigCamp(), 0, { autoRespawn: false });
    w.run(0.1);
    w.king().debugStartAttack('flurry', w.ctx());
    for (let n = 0; n < 120 && w.king().currentState() !== 'swing'; n++) w.step();
    return w.king().currentState() === 'swing' ? w : null;
  }),
  moment('mid-charge', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, -4), bigCamp(), 0, { autoRespawn: false });
    w.run(0.1);
    w.king().debugStartAttack('charge', w.ctx());
    for (let n = 0; n < 120 && w.king().currentState() !== 'charge'; n++) w.step();
    return w.king().currentState() === 'charge' ? w : null;
  }),
  moment('mid-leap (airborne)', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, 0.5), bigCamp(), 0, { autoRespawn: false });
    w.run(0.05);
    w.king().debugStartAttack('chop', w.ctx());
    for (let n = 0; n < 120 && !(w.king().currentState() === 'leap' && w.king().pos.y > 0.3); n++) w.step();
    return w.king().currentState() === 'leap' ? w : null;
  }),
  moment('a cleaver in the air', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(PLATFORM.min.x + 0.2, PLATFORM.top + 0.001, PLATFORM.min.z + 1.0), bigCamp(), Math.PI, { autoRespawn: false });
    const k = w.king();
    for (let n = 0; n < 900 && w.player.alive() && !w.sim.projectiles.some((p) => p.view().kind === 'cleaver'); n++) w.step(aimedAt(w.player, k, [], n % 24 === 12 ? ['throw'] : []));
    return w.player.alive() && w.sim.projectiles.some((p) => p.view().kind === 'cleaver') ? w : null;
  }),
  moment('a henchman mid-wind-up', () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, -1), bigCamp(), 0, { autoRespawn: false });
    const k = w.king();
    for (let n = 0; n < 1200 && w.player.alive() && !w.bandits().some((b) => b.alive() && b.debug().action === 'windup'); n++) w.step(aimedAt(w.player, k, [], n % 40 === 0 ? ['dodge'] : []));
    return w.player.alive() && w.bandits().some((b) => b.debug().action === 'windup') ? w : null;
  }),
  moment("the 66 % wave just spawned", () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, -1), bigCamp(), 0, { autoRespawn: false });
    const k = w.king();
    w.run(0.2);
    k.notice(w.ctx(), w.player.pos, 'hit');
    w.run(0.2);
    for (let n = 0; n < 60 && k.hp() > k.maxHp() * 0.62; n++) deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 20, knockback: 0 }));
    const before = new Set(w.bandits());
    for (let n = 0; n < 900 && w.player.alive() && !w.bandits().some((b) => !before.has(b)); n++) w.step();
    return w.player.alive() && w.bandits().some((b) => !before.has(b)) ? w : null;
  }),
];

describe('K-RESUME (b): the player dies — the camp stands down; the resume is a normal encounter', () => {
  for (const m of MOMENTS)
    it(`dies ${m.name}: within 3 s one bossDisengaged, the King at full health, the gate open, no cleaver, nothing hits the body, every henchman unaware; no fight while he lies dead; resume 25 m → nothing engages until he walks in`, () => {
      const w = m.reach();
      expect(w, `${m.name} not reached`).not.toBeNull();
      if (!w) return;
      const k = w.king();
      const t = killPlayer(w, k);
      let engagedWhileDead = 0;
      for (let n = 0; n < 6 * 60; n++) {
        w.step();
        if (k.bossInfo().engaged) engagedWhileDead++;
      }
      const after = (type: Parameters<W['events']>[0], f: (p: Record<string, unknown>) => boolean = () => true) => w.events(type, f).filter((e) => e.time > t + 1e-9);
      expect(w.events('bossDisengaged').filter((e) => e.time >= t - 1e-9)).toHaveLength(1);
      expect(after('bossEngaged')).toHaveLength(0);
      expect(engagedWhileDead).toBe(0);
      expect(k.hp()).toBe(k.maxHp());
      expect(w.gates.isClosed(CAMP.fortId)).toBe(false);
      expect(w.sim.projectiles.filter((p) => p.view().kind === 'cleaver')).toHaveLength(0);
      expect(after('hit', (p) => p.targetId === w.player.id)).toHaveLength(0);
      const hench = w.bandits().filter((b) => b.alive() && b.groupId === CAMP.groupId && !b.isGone());
      expect(hench.length).toBeGreaterThanOrEqual(3);
      for (const b of hench) {
        expect(b.awareness()).toBe('unaware');
        expect(b.debug().action === 'windup' || b.debug().action === 'active').toBe(false);
      }
      // the resume: the game respawns him at the shrine 25 m south of the King and restores him
      w.player.respawn(at(0, 0, CAMP.kingPos.z - 25), w.ctx()); // the shrine 25 m south, in line with the gate
      const t1 = w.sim.time;
      w.run(4);
      expect(w.events('bossEngaged').filter((e) => e.time > t1)).toHaveLength(0);
      // walking in through the gate starts the fight normally (one engagement)
      w.run(14, () => scriptedInput(['forward', 'sprint'], [], [], 0));
      const eng = w.events('bossEngaged').filter((e) => e.time > t1);
      console.log(`[k-resume] ${m.name}: disengaged 1, engaged while dead 0, henchmen ${hench.map((b) => `${b.id}:${b.awareness()}${b.isSeated() ? '/sit' : ''}`).join(' ')}; after the resume he engages on walking in: ${eng.length}`);
      expect(eng).toHaveLength(1);
    });

  it('a resume 150 m away: the camp is restored (King dormant at his post, full health, three seated unaware sitters, the gate open); the dead body is never hit', () => {
    const w = MOMENTS[0].reach()!;
    const k = w.king();
    const t = killPlayer(w, k);
    w.run(3);
    w.player.respawn(at(CAMP.kingPos.x, 0, CAMP.kingPos.z - 150), w.ctx());
    w.run(20);
    expect(k.currentState()).toBe('dormant');
    expect(distXZ(k.pos, CAMP.kingPos)).toBeLessThan(0.7);
    expect(k.hp()).toBe(k.maxHp());
    const seated = w.bandits().filter((b) => b.alive() && b.isSeated() && b.awareness() === 'unaware');
    expect(seated).toHaveLength(3);
    expect(w.gates.isClosed(CAMP.fortId)).toBe(false);
    expect(w.events('hit', (p) => p.targetId === w.player.id).filter((e) => e.time > t + 1e-9)).toHaveLength(0);
  });

  it('a ROAD AMBUSH sprung, then the player dies: the ambushers keep their damage, walk back to their hides and lie in wait again; walking into the trigger springs ONE new ambush', () => {
    const g = 77;
    const trig = at(-40, 0, -40);
    const sp = [0, 1].map((i) => spawn(700 + i, at(-43 + i * 6, 0, -37), Math.PI, { groupId: g, ambush: { at: trig, radius: 2.5 } }));
    const w = setupReal([kingSpawn(), ...sp], at(-40, 0, -50), bigCamp(), 0, { autoRespawn: false });
    const amb = () => w.bandits().filter((b) => b.groupId === g);
    for (let n = 0; n < 600 && w.events('ambush').length === 0; n++) w.step(scriptedInput(['forward', 'sprint'], [], [], 0));
    expect(w.events('ambush')).toHaveLength(1);
    w.run(2.5);
    deliverHit(w.ctx(), amb()[0], makeHit(w.player, amb()[0], { kind: 'swipe', damage: 10, knockback: 0 }));
    const hurt = amb()[0].hp();
    expect(hurt).toBeLessThan(amb()[0].maxHp());
    const t = killPlayer(w, amb()[1]);
    w.run(12);
    for (const b of amb()) {
      expect(b.isLurking()).toBe(true);
      expect(b.awareness()).toBe('unaware');
      expect(distXZ(b.pos, b.postOf())).toBeLessThan(0.5);
    }
    expect(amb()[0].hp()).toBe(hurt); // survivors outside forts keep their damage
    expect(w.events('hit', (p) => p.targetId === w.player.id).filter((e) => e.time > t + 1e-9)).toHaveLength(0);
    w.player.respawn(at(-40, 0, -60), w.ctx());
    const a0 = w.events('ambush').length;
    for (let n = 0; n < 600; n++) w.step(scriptedInput(['forward', 'sprint'], [], [], 0));
    expect(w.events('ambush').length - a0).toBe(1);
  });
});

describe('K-RESUME (a): retire — the game removes his group and re-spawns it under the same ids', () => {
  /** The game's resume: retire every living member, remove them, add fresh ones with the same spawn ids. */
  function resume(w: W): { king: BanditKing; hench: BanditActor[] } {
    const olds = group(w).filter((a) => a.alive());
    for (const a of olds) a.retire(w.ctx());
    for (const a of olds) w.sim.actors.splice(w.sim.actors.indexOf(a), 1);
    const king = withBanditKing(createShogun, { henchmen: true })(kingSpawn(), w.sim.level, deps()) as BanditKing;
    const hench = sitters().map((s) => createBanditActor(s, w.sim.level, deps()));
    w.sim.add(king);
    for (const h of hench) w.sim.add(h);
    return { king, hench };
  }

  it('retired mid-fight with a cleaver in the air: one bossDisengaged (the gate opens), the cleaver is cut AT ONCE (no impact, no hit), no claim of the old group survives, the bus has exactly the handlers it had before the group was built; the fresh group fights normally', () => {
    // the bus before the group exists: the player (on the deck) has thrown and fought, so its own handlers are bound
    const w = setupReal([], at(PLATFORM.min.x + 0.2, PLATFORM.top + 0.001, PLATFORM.min.z + 1.0), bigCamp(), Math.PI, { autoRespawn: false });
    w.run(2, (t) => (Math.round(t * 60) % 24 === 12 ? scriptedInput([], ['throw'], [], Math.PI) : scriptedInput([], [], [], Math.PI)));
    const empty = handlerCount(w);
    const built = withBanditKing(createShogun, { henchmen: true })(kingSpawn(), w.sim.level, deps()) as BanditKing;
    w.sim.add(built);
    for (const s of sitters()) w.sim.add(createBanditActor(s, w.sim.level, deps()));
    for (let n = 0; n < 900 && w.player.alive() && !w.sim.projectiles.some((p) => p.view().kind === 'cleaver'); n++) w.step(aimedAt(w.player, built, [], n % 24 === 12 ? ['throw'] : []));
    expect(w.sim.projectiles.some((p) => p.view().kind === 'cleaver')).toBe(true);
    expect(handlerCount(w)).toBe(empty); // the bandit module installs no bus handler
    const old = w.king();
    expect(old.bossInfo().engaged).toBe(true);
    const shot = w.sim.projectiles.find((p) => p.view().kind === 'cleaver')!;
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const olds = new Set<unknown>(group(w));
    const from = w.log.length;
    const fresh = resume(w);
    // retire emitted the disengagement at once; the gate controller opens on its next step
    expect(w.log.slice(from).filter((e) => e.type === 'bossDisengaged')).toHaveLength(1);
    expect(old.alive()).toBe(false);
    expect(KING_OF_SQUAD.get(sq)).not.toBe(old);
    for (const m of sq.members.values()) expect(olds.has(m)).toBe(false);
    w.player.respawn(at(0, 0, -60), w.ctx()); // the resume puts him at the shrine, outside the camp
    w.step();
    expect(w.sim.projectiles.includes(shot)).toBe(false);
    expect(w.gates.isClosed(CAMP.fortId)).toBe(false);
    expect(handlerCount(w)).toBe(empty);
    // the fresh group: sitters seated, the King dormant until the player comes; then a normal fight
    let tells = 0;
    let engaged = 0;
    const fightFrom = w.log.length;
    // nothing of the OLD group landed between the retire and the fresh fight (the fresh King has the same id)
    expect(w.log.slice(from, fightFrom).filter((e) => e.type === 'hit' && e.p.attackerId === old.id)).toHaveLength(0);
    w.player.respawn(at(4, 0, 1), w.ctx());
    for (let n = 0; n < 600; n++) {
      w.step(aimedAt(w.player, fresh.king, [], n % 30 === 0 ? ['attack'] : []));
      if (fresh.king.bossInfo().engaged) engaged++;
    }
    tells = w.log.slice(from).filter((e) => e.type === 'enemyTelegraph' && (e.p.enemyId === fresh.king.id || fresh.hench.some((h) => h.id === e.p.enemyId))).length;
    expect(w.log.slice(from).filter((e) => e.type === 'projectileImpact' && e.p.projectileId === shot.view().id)).toHaveLength(0);
    expect(KING_OF_SQUAD.get(sq)).toBe(fresh.king);
    console.log(`[k-resume] retire mid-fight: fresh King engaged ${engaged} of 600 ticks, ${tells} tells`);
    expect(engaged).toBeGreaterThan(300);
    expect(tells).toBeGreaterThan(0);
  });

  it('retired mid-leap: he never lands his old chop; a henchman retired mid-wind-up holds no wind-up, token or reservation', () => {
    const w = MOMENTS[2].reach()!;
    const k = w.king();
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const from = w.log.length;
    resume(w);
    w.player.respawn(at(0, 0, -60), w.ctx()); // far away: the fresh King (same id) stays dormant — any land / hit under
    // this id in the next 2 s would be the OLD leap's
    w.run(2);
    expect(w.log.slice(from).filter((e) => (e.type === 'land' && e.p.id === k.id) || (e.type === 'hit' && e.p.attackerId === k.id))).toHaveLength(0);
    const w2 = MOMENTS[4].reach()!;
    const winder = w2.bandits().find((b) => b.debug().action === 'windup')!;
    const sq2 = squadFor(w2.sim.physics, CAMP.groupId);
    winder.retire(w2.ctx());
    expect(sq2.members.get(winder.id)).toBeUndefined();
    expect(sq2.melee.has(winder.id)).toBe(false);
    expect(winder.alive()).toBe(false);
    expect(winder.gone()).toBe(true);
    void sq;
  });

  it("a REMOVED member's contact stamp never withholds the fresh group's first hit (the stamp carries its owner); clearContact clears only the owner's own stamp", () => {
    const w = setupReal([kingSpawn(), ...sitters()], at(4, 0, 3.5), campLevel(), 0, { autoRespawn: false });
    w.run(0.1);
    const sq = squadFor(w.sim.physics, CAMP.groupId);
    const guard = w.bandits()[0];
    noteContact(sq, guard.id, w.sim.time, guard);
    expect(contactAllowed(sq, 999, w.sim.time + 0.05, w.ctx())).toBe(false); // a living guard's spacing holds
    w.sim.actors.splice(w.sim.actors.indexOf(guard), 1); // removed without retire
    expect(contactAllowed(sq, 999, w.sim.time + 0.05, w.ctx())).toBe(true);
    const k = w.king();
    noteContact(sq, k.id, w.sim.time, k);
    k.retire(w.ctx()); // clears his own stamp
    expect(contactAllowed(sq, 999, w.sim.time + 0.05)).toBe(true);
  });
});

describe('K-RESUME: the owner of an id (and of a group) is the EARLIEST eligible actor in the sim, whichever is touched first', () => {
  const hit = (w: W, t: Actor, damage = 10) => deliverHit(w.ctx(), t, makeHit(w.player, t, { kind: 'swipe', damage, knockback: 0 }));
  for (const mode of ['test', 'production'] as const)
    for (const signal of ['hit', 'notice', 'spring'] as const)
      for (const klass of ['king', 'bandit'] as const) {
        if (signal === 'spring' && klass === 'king') continue;
        it(`${mode}: two live same-id ${klass}s, the SECOND touched first (${signal}) → the first in the sim owns; the second is inert`, () => {
          env.NODE_ENV = mode;
          const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
          try {
            const w = setupReal([], at(4, 0, 1), campLevel(), 0, { henchmen: false, autoRespawn: false });
            const spec = spawn(677, at(5, 0, 6), Math.PI, { groupId: CAMP.groupId, ambush: { at: at(4, 0, 1), radius: 2 } });
            const a = klass === 'king' ? makeBanditKing(kingSpawn(), w.sim.level, deps(), { henchmen: false }) : createBanditActor(spec, w.sim.level, deps());
            const b = klass === 'king' ? makeBanditKing({ ...kingSpawn(), pos: at(4, 0, 3) }, w.sim.level, deps(), { henchmen: false }) : createBanditActor({ ...spec, pos: at(4, 0, 3.5) }, w.sim.level, deps());
            w.sim.add(a);
            w.sim.add(b);
            const touch = () => (signal === 'hit' ? hit(w, b) : signal === 'notice' ? b.notice(w.ctx(), w.player.pos, 'hit') : (b as BanditActor).springGroup(w.ctx()));
            let r: unknown;
            let threw = false;
            try {
              r = touch();
            } catch (e) {
              threw = true;
              expect(String(e)).toMatch(/second live/);
            }
            expect(threw).toBe(mode === 'test'); // dev throws at the duplicate's first touch; production logs once
            if (signal === 'hit' && !threw) expect((r as { applied: boolean }).applied).toBe(false);
            expect(b.alive()).toBe(false);
            expect(() => w.step()).not.toThrow();
            const sq = squadFor(w.sim.physics, CAMP.groupId);
            expect(a.alive()).toBe(true);
            expect(sq.members.get(a.id)).toBe(a);
            expect(w.sim.actors.includes(b)).toBe(false);
            if (klass === 'king') expect(KING_OF_SQUAD.get(sq)).toBe(a);
          } finally {
            warn.mockRestore();
          }
        });
      }

  it('an untouched live duplicate King is rejected at the owner\'s admission: when the owner dies nothing takes over — exactly one bossDefeated', () => {
    env.NODE_ENV = 'production';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const w = setupReal([kingSpawn()], at(4, 0, 3.5), campLevel(), 0, { henchmen: false, autoRespawn: false });
      w.step();
      const a = w.king();
      const b = makeBanditKing(kingSpawn(), w.sim.level, deps(), { henchmen: false });
      w.sim.add(b);
      // the reviewer's order: the owner dies BEFORE the duplicate is ever touched
      expect(hit(w, a, 10000).killed).toBe(true);
      w.run(1);
      expect(b.alive()).toBe(false);
      expect(hit(w, b, 10000).applied).toBe(false);
      expect(w.events('bossDefeated')).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
