// A DEATH TAKES THE WORLD BACK TO THE LAST SAVE (user rule): every enemy killed since then lives again under its spawn id.
// The Lead's rule for the reward: what heals him resets with the world; what counts for him does not. Real Player and kit;
// the count is the game's own (RunTracker), the resume is the game's own order (forgetKills, respawn, restore).
// (The finisher's row is in a10.test.ts, beside the finisher's own.)
import { describe, expect, it } from 'vitest';
import type { AbilityId, Action, GameEvents } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { RunTracker } from '../../game/run';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, REWARD } from '../shared/tuning';
import { DEPTH } from './depth';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer({ ...o, autoRespawn: false }); // (as in the game: it owns the death beat)
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const ev = (w: Arena, type: string) => w.log.filter((e) => (e[0] as string) === type).map((e) => e[1] as Record<string, unknown>);
const streak = (w: Arena) => (w.kit.combat as unknown as { streak: { count: number } }).streak.count;

const START = AT(-20, 0);
const victim = (id: number) => new TrainingDummy(dummy(id, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 }));
/** The player behind an unaware enemy (id 50), and the game's count of the run's unique kills. */
function arena() {
  const w = makeArena(real, START, 0, []);
  const run = new RunTracker(w.sim.events, () => w.p.id, () => '', () => 0, 0, { resumeOnDeath: true });
  run.start();
  w.sim.add(victim(50));
  w.settle();
  for (const id of ['berserk', 'fire', 'phase'] as AbilityId[]) w.kit.combat.grantAbility(id);
  w.clear();
  return { w, run };
}
const hurt = (w: Arena, pips: number) => {
  const from = { id: 999, pos: { x: w.p.pos.x + 5, y: 0, z: w.p.pos.z - 5 } };
  deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(from, w.p, { kind: 'enemySlash', damage: pips, knockback: 0, heavy: false }));
  w.step(emptyInput(), stepAt(1.2));
};
const assassinate = (w: Arena) => {
  const held: Action[] = ['sneak'];
  w.step(w.input(held), 15);
  w.step(w.input(held, ['attack']));
  w.step(w.input(held), 120);
};
const die = (w: Arena) => {
  hurt(w, 99);
  expect(w.p.alive()).toBe(false);
};
/** The rewind as the game does it: the bodies go, the ids come back fresh, combat forgets them, he resumes. */
const rewind = (w: Arena, ids: number[], forget: number[] | null = ids) => {
  for (const id of ids) {
    w.sim.actors = w.sim.actors.filter((a) => a.id !== id);
    w.sim.add(victim(id));
  }
  if (forget) w.kit.combat.forgetKills(forget);
  const ctx = w.sim.context(emptyInput(), FIXED_DT);
  w.p.respawn(START, ctx);
  w.p.restore!(ctx);
  w.step(emptyInput(), stepAt(1.5)); // (the swipe that brings him in)
};

describe('an enemy that comes back at a death pays again; the run counts it once', () => {
  useDepth(ALL_ON);
  it('stealth kill, death, stealth kill of the same enemy: healed both times, streak and ink again, ONE unique kill', () => {
    const { w, run } = arena();
    for (const life of [1, 2]) {
      hurt(w, 2);
      const hp = w.p.hp();
      w.clear();
      assassinate(w);
      expect(ev(w, 'assassinate'), `life ${life}`).toHaveLength(1);
      expect(ev(w, 'heal'), `life ${life}`).toEqual([{ amount: REWARD.stealth.heal[0], source: 'assassination' }]);
      expect(w.p.hp()).toBe(hp + REWARD.stealth.heal[0]);
      expect(ev(w, 'playerKill')).toMatchObject([{ targetId: 50, how: 'assassination', tier: 0, streak: 1 }]);
      expect(ev(w, 'inkSpill')).toHaveLength(1);
      expect(run.uniqueKills).toBe(1);
      if (life === 1) {
        die(w);
        expect(streak(w)).toBe(0); // (the death ends the streak, as before)
        rewind(w, [50]);
      }
    }
  });
  it('only the ids that came back: an enemy whose body returns WITHOUT a rewind pays nothing more, as before', () => {
    const { w } = arena();
    assassinate(w);
    die(w);
    rewind(w, [50], [51, 52]); // (others came back; this one is only re-added)
    hurt(w, 2);
    w.clear();
    assassinate(w);
    expect(ev(w, 'assassinate')).toHaveLength(1);
    expect(ev(w, 'heal')).toHaveLength(0);
    expect(ev(w, 'playerKill')).toHaveLength(0);
  });
  it('a BATTLE RESET (he left its ground, its fallen stand again) is not a rewind: however often it resets, each member pays once', () => {
    const { w, run } = arena();
    for (const reset of [0, 1, 2]) {
      if (reset) rewind(w, [50], null); // (he is alive all along: the body stands again and nobody calls forgetKills)
      hurt(w, 2);
      w.clear();
      assassinate(w);
      expect(ev(w, 'assassinate'), `reset ${reset}`).toHaveLength(1); // (the kill itself works every time…)
      expect(ev(w, 'heal'), `reset ${reset}`).toHaveLength(reset ? 0 : 1); // (…and only the first one pays)
      expect(ev(w, 'inkSpill'), `reset ${reset}`).toHaveLength(reset ? 0 : 1);
      expect(ev(w, 'playerKill'), `reset ${reset}`).toHaveLength(reset ? 0 : 1);
      expect(run.uniqueKills).toBe(1);
    }
    // the control: the same body after a real rewind pays
    die(w);
    rewind(w, [50]);
    hurt(w, 2);
    w.clear();
    assassinate(w);
    expect(ev(w, 'heal')).toHaveLength(1);
    expect(run.uniqueKills).toBe(1);
  });
  it('the downed bonus is once per knockdown, and once more in the life after a rewind (forgetKills), for the ids that came back only', () => {
    const { w } = arena();
    w.sim.actors = w.sim.actors.filter((a) => a.id !== 50);
    const d = new TrainingDummy(dummy(60, AT(-20, 1.8), { awareness: 'alert', yaw: Math.PI, hp: 900 }));
    const own = d.view.bind(d);
    d.view = () => ({ ...own(), anim: 'knockdown' }); // (down all along: only forgetKills can give the bonus back)
    w.sim.add(d);
    const light = () => {
      Object.assign(d.pos, { x: w.p.pos.x, y: w.p.pos.y, z: w.p.pos.z + 1.6 });
      w.step(emptyInput(), 2);
      w.clear();
      w.step(w.input([], ['attack']));
      w.step(emptyInput(), stepAt(1.5)); // (a rest: every one is the first light swing)
      const hits = ev(w, 'hit').filter((h) => h.targetId === 60);
      expect(hits).toHaveLength(1);
      return hits[0].damage as number;
    };
    const base = COMBAT.swipes[0].damage;
    expect(light()).toBeCloseTo(base * DEPTH.downedBonus, 5);
    expect(light()).toBeCloseTo(base, 5);
    w.kit.combat.forgetKills([61]);
    expect(light()).toBeCloseTo(base, 5);
    w.kit.combat.forgetKills([60]);
    expect(light()).toBeCloseTo(base * DEPTH.downedBonus, 5);
  });
  it('a living boss\'s escort: every death brings it back, every life of it heals once, the run counts one', () => {
    const { w, run } = arena();
    for (let life = 0; life < 4; life++) {
      if (life) { die(w); rewind(w, [50]); }
      hurt(w, 2);
      w.clear();
      assassinate(w);
      expect(ev(w, 'heal')).toHaveLength(1);
      // …and a body of that life that reports its death twice still pays once
      w.sim.events.emit('hit', { attackerId: w.p.id, targetId: 50, damage: 1, killed: true, kind: 'shuriken', pos: { ...w.p.pos } } as unknown as GameEvents['hit']);
      w.step(emptyInput(), 2);
      expect(ev(w, 'playerKill')).toHaveLength(1);
      expect(run.uniqueKills).toBe(1);
    }
  });
  for (const [who, id] of [['a victim who STAYS DEAD at the new save', 50], ['a REINFORCEMENT, not in the save at all', 9001]] as const) {
    it(`a kill in the last step before the rewind, of ${who}: nothing of it reaches the new life, as after a reload`, () => {
      // (a reload builds a new player: what he starts with)
      const fresh = arena().w;
      fresh.step(emptyInput(), stepAt(1.5));
      const { w } = arena();
      die(w);
      w.clear();
      // (a shuriken still in flight lands: the hit is queued, and the world goes back before anyone counts it)
      w.sim.events.emit('hit', { attackerId: w.p.id, targetId: id, damage: 30, killed: true, kind: 'shuriken', pos: { ...w.p.pos } } as unknown as GameEvents['hit']);
      w.sim.actors = w.sim.actors.filter((a) => a.id !== 50); // (he does not stand again)
      rewind(w, [51]); // (another one comes back)
      for (const type of ['playerKill', 'heal', 'inkSpill']) expect(ev(w, type), type).toHaveLength(0);
      expect(streak(w)).toBe(0);
      expect(streak(w)).toBe(streak(fresh));
      // the new life's first kill is its first
      hurt(w, 2);
      w.clear();
      assassinate(w);
      expect(ev(w, 'playerKill')).toMatchObject([{ targetId: 51, how: 'assassination', tier: 0, streak: 1 }]);
      expect(ev(w, 'heal')).toHaveLength(1);
    });
  }
  it('a kill still waiting to be counted at the rewind is dropped: it cannot use up the new life\'s heal', () => {
    const { w } = arena();
    die(w);
    w.clear();
    w.sim.events.emit('hit', { attackerId: w.p.id, targetId: 50, damage: 30, killed: true, kind: 'shuriken', pos: { ...w.p.pos } } as unknown as GameEvents['hit']);
    rewind(w, [50]);
    expect(ev(w, 'playerKill')).toHaveLength(0);
    hurt(w, 2);
    w.clear();
    assassinate(w);
    expect(ev(w, 'heal')).toHaveLength(1);
  });
});
