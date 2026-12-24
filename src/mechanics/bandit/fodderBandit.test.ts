// ONE OF THE GARDEN'S MANY (EnemySpawn.fodder): a bandit with 20 health and a longer warning from behind the player's back. Everything else of him is as it was.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type EnemySpawn, type InputState, type NinjaClass } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { arena, flatLevel as battleLevel } from '../archer/testkit';
import { squadFor } from '../enemies';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT, COMBAT } from '../shared/tuning';
import { BanditActor } from './bandit';
import { LIEUTENANT } from './lieutenant';
import { alertOn, at, flatLevel, setupReal, spawn } from './testkit';

const PI = Math.PI, SWING = BANDIT.swing, ID = 900;
const many: Partial<EnemySpawn> = { fodder: true };

describe('one of the many: his health', () => {
  const made = (extra: Partial<EnemySpawn>, cls: NinjaClass = 'bandit') => setupReal([spawn(ID, at(0, 0, 10), PI, extra, cls)], at(0, 0, 0), flatLevel()).enemies[0] as BanditActor;
  it('20 where another has 50; `debugHp` leaves him alone; the kill can read the mark; a lieutenant is never one of them', () => {
    const [plain, marked, test, chief] = [made({}), made(many), made({ ...many, debugHp: 40 }), made(many, 'lieutenant')];
    expect([plain, marked, test, chief].map((b) => [b.health.hp, b.health.max, b.fodder])).toEqual([
      [BANDIT.hp, BANDIT.hp, false], [20, 20, true], [BANDIT.hp, BANDIT.hp, true], [LIEUTENANT.hp, LIEUTENANT.hp, false],
    ]);
  });

  /** The real player with his real sword, a bandit right before him, until `hits` have landed (or 6 s are over). */
  const fight = (extra: Partial<EnemySpawn>, hits: number, press: (tick: number, off: number) => InputState, from = 1.6) => {
    const w = setupReal([spawn(ID, at(0, 0, from), PI, extra)], at(0, 0, 0), flatLevel()), b = w.enemies[0] as BanditActor;
    alertOn(w, b);
    const landed = () => w.events('hit', (p) => p.targetId === ID);
    const left: number[] = [];
    for (let k = 0; k < 360 && landed().length < hits; k++) {
      const n = landed().length;
      w.step(press(k, distXZ(b.pos, w.player.pos)));
      if (landed().length > n) left.push(b.health.hp);
    }
    return { left, alive: b.alive(), damage: landed().map((e) => e.p.damage) };
  };
  const taps = (k: number): InputState => (k % 14 === 0 ? scriptedInput([], ['attack']) : emptyInput());
  it('two light swings of the sword fell him; another stands with 30', () => {
    const [a, b] = COMBAT.swipes;
    const marked = fight(many, 2, taps), plain = fight({}, 2, taps);
    expect([a.damage, b.damage]).toEqual([10, 10]);
    expect(marked.left).toEqual([10, 0]);
    expect(marked.alive).toBe(false);
    expect(plain.left).toEqual([40, 30]);
    expect(plain.alive).toBe(true);
  });
  it('one charged blow fells him; another stands', () => {
    // (held from before he is near, for the press itself is a light swing; let go when he is in its reach)
    const press = () => {
      let gone = false;
      return (k: number, off: number): InputState => {
        if (gone) return emptyInput();
        gone = k * FIXED_DT > COMBAT.chargeHold + 0.35 && off <= COMBAT.spin.radiusMin - 0.4;
        const i = gone ? scriptedInput([], [], ['attack']) : scriptedInput(['attack'], k === 0 ? ['attack'] : []);
        i.held.attack = k * FIXED_DT;
        return i;
      };
    };
    const marked = fight(many, 1, press(), 12), plain = fight({}, 1, press(), 12);
    expect(marked.damage[0]).toBeGreaterThanOrEqual(COMBAT.spin.damageMin);
    expect(marked.alive).toBe(false);
    expect(plain.left[0]).toBe(BANDIT.hp - (plain.damage[0] as number)); // (a blow tells no more than the health that was left: his 20 of it, the other's all)
    expect(plain.alive).toBe(true);
  });
});

describe("one of the many: his warning from behind the player's back", () => {
  /** In a battle, until he warns; `behind`: what the battle's turn answers him. */
  const warned = (extra: Partial<EnemySpawn>, behind: number | null) => {
    const G = 78, b: EnemySpawn = { id: ID, kind: 'ninja', class: 'bandit', pos: at(0, 0, 14), yaw: PI, groupId: G, ...extra };
    const level = { ...battleLevel(), battles: [{ groupId: G, gap: 0.4, ground: [box3(-14, 0, 0, 14, 0, 28)] }] };
    level.spawns = { ...level.spawns, enemies: [b] };
    const w = arena([b], at(0, 0, 11), { level, player: 'stub' });
    const he = w.player as unknown as { health: { hp: number; max: number; invuln: number } };
    const step = () => {
      he.health.hp = he.health.max;
      he.health.invuln = 0;
      Object.assign(w.player.pos, at(0, 0, 11));
      w.step(emptyInput());
    };
    step();
    const turn = squadFor(w.sim.physics, G).turn!;
    (turn as unknown as { behindWarning(): number | null }).behindWarning = () => behind;
    w.alertAll();
    const e = w.enemies.find((x) => x.id === ID) as BanditActor, tells = () => w.events('enemyTelegraph', (p) => p.enemyId === ID);
    for (let k = 0; k < 1200 && tells().length === 0; k++) step();
    expect(tells().length, 'he warns').toBe(1);
    return { w, e, step, duration: tells()[0].p.duration as number };
  };
  /** s from the moment a light hit no longer stops him to his blow. */
  const committed = (f: ReturnType<typeof warned>): number => {
    let n = 0;
    for (let k = 0; k < 120 && f.e.debug().action === 'windup'; k++) {
      if (f.e.committedSwing()) n++;
      f.step();
    }
    expect(f.e.debug().action).toBe('active');
    return n * FIXED_DT;
  };
  it('0.8 s where the turn asks for it, the ordinary one else; another never asks', () => {
    expect(warned(many, 0.8).duration).toBe(0.8);
    expect(warned(many, null).duration).toBe(SWING.telegraph);
    expect(warned({}, 0.8).duration).toBe(SWING.telegraph);
  });
  it('the longer warning does not make him harder to stop: he commits as long before the blow as ever', () => {
    const long = committed(warned(many, 0.8)), usual = committed(warned({}, null));
    expect(usual).toBeCloseTo((1 - BANDIT.commitFrac) * SWING.telegraph, 1);
    expect(long).toBeCloseTo(usual, 6);
  });
  it.each([['the longer warning', many, 0.8, 'hurt'], ['the ordinary one', {}, null, 'windup']] as const)('a light hit 0.45 s into %s', (_, extra, behind, then) => {
    const f = warned(extra, behind);
    for (let k = 0; k < 27; k++) f.step();
    expect(f.e.debug().action).toBe('windup');
    deliverHit(f.w.ctx(), f.e, makeHit(f.w.player, f.e, { kind: 'swipe', damage: 1, knockback: 0 }));
    f.step();
    expect(f.e.debug().action).toBe(then);
  });
});
