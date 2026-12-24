// THE RONIN (class 'wanderer'): the draw slash and its lane, the guard, the shuriken at a runner, two at once, the basics.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Action, EnemySpawn, HitKind, Level, Solid, Zone } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { angleDiff, box3, norm3, Rng, sub3, type Vec3 } from '../../core/math';
import { arena, flatLevel, solid } from '../archer/testkit';
import { GameEye } from '../combat/fighter';
import { Battles } from '../enemies/battle';
import { squadFor } from '../enemies';
import { setStandsBy } from '../shared/battle';
import { BERSERK_RESPECT, BerserkRespect } from '../shared/berserkRespect';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../shared/damage';
import { DENSE_FULL_DEPTH, denseDepth } from '../shared/growth';
import { onCap } from '../shared/kinematics';
import { findAssassinationTarget, stealthOf } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { ABILITY } from '../shared/tuning';
import { setWord, WORD } from './bench';
import { RONIN_POST_CLEAR, roninPostProblems, WANDERER as W, WANDERER_AI, WANDERER_ROW, WandererActor } from './index';

const W_SHRINE = WANDERER_AI.shrineClear;

const P = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const ronin = (id: number, pos: Vec3, yaw = Math.PI, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', class: 'wanderer', pos, yaw, groupId: 5, ...extra });
/** The player LOOKS at the ronin (he draws only when he is seen); `watch: false` leaves the look to the test. */
const mk = (spawns: EnemySpawn[], player: Vec3, level?: Level, watch = true) => {
  const w = arena(spawns, player, level ? { level } : {});
  const r = w.enemies.filter((e): e is WandererActor => e instanceof WandererActor);
  if (watch) {
    const step = w.sim.step.bind(w.sim);
    w.sim.step = (i, dt) => {
      const to = r.reduce<WandererActor | null>((b, q) => (q.alive() && (!b || Math.hypot(q.pos.x - w.player.pos.x, q.pos.z - w.player.pos.z) < Math.hypot(b.pos.x - w.player.pos.x, b.pos.z - w.player.pos.z)) ? q : b), null);
      // (level, as scriptedInput looks: a tilted look would aim his throws at the ground; a test's own aim is left alone)
      if (i && to && Math.abs(i.aimDir.y) < 1e-9) {
        const a = yawToward(w.player.pos, to.pos);
        i.aimDir = { x: Math.sin(a), y: 0, z: Math.cos(a) };
      }
      return step(i, dt);
    };
  }
  return { ...w, r };
};
type World = ReturnType<typeof mk>;
const until = (w: World, ok: () => boolean, max = 12, input?: () => ReturnType<World['input']>) => {
  for (let k = 0; k < max * 60; k++) {
    if (ok()) return true;
    w.step(input?.());
  }
  return ok();
};
/** The throw by itself: a player who runs is chased first (THE CHASE has its own rows). Back on after every test. */
const chaseOff = () => void ((W.chase as { on: boolean }).on = false);
/** After how many s of looking away he may draw unseen (view.unseen); Infinity: never. Back to its own value after every test. */
const UNSEEN: number = W.view.unseen;
const setUnseen = (s: number) => void ((W.view as { unseen: number }).unseen = s);
/** The cure for cover kept between them (W.trunk). Back to its own values after every test. */
const TRUNK = { ...W.trunk };
const setTrunk = (o: Partial<{ after: number; clear: number }>) => void Object.assign(W.trunk, o);
afterEach(() => {
  setWord(WORD);
  setTrunk(TRUNK);
  (W.chase as { on: boolean }).on = true;
  setUnseen(UNSEEN);
});
const manyHearts = (w: World) => {
  const h = (w.player as unknown as { health: { hp: number; max: number } }).health;
  h.hp = h.max = 99;
};
const act = (r: WandererActor) => r.debug().action;
const zone = (kind: Zone['kind'], b: Zone['box']): Zone => ({ id: 900, kind, box: b });
const hurts = (w: World) => w.events('hit', (p) => p.targetId === w.player.id);
const strike = (w: World, r: WandererActor, kind: HitKind, extra: Partial<MechanicsHitInfo> = {}) => deliverHit(w.ctx(), r, { ...makeHit(w.player, r, { kind, damage: 10, knockback: 3 }), ...extra });
/** Alert, facing the player at `z` m in front, guard up. */
const guarding = (z = 3) => {
  const w = mk([ronin(50, P(0, z))], P(0, 0));
  w.alertAll();
  expect(until(w, () => w.r[0].guard() === 'deflect' && Math.abs(angleDiff(w.r[0].yaw, yawToward(w.r[0].pos, w.player.pos))) < 0.2, 3)).toBe(true);
  return w;
};

/** s of its warning the player has before each slash (the lead): himself with his sword, the arrow at the edge, or the mark at his place. */
const TOLD = { draw: 0.75, cut: 0.45 } as const;

describe('the draw slash', () => {
  it('settles, fixes his line, cuts a player who stands still as he passes, and ends behind him with his back turned', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    const r = w.r[0];
    w.alertAll();
    expect(until(w, () => act(r) === 'drawTell')).toBe(true);
    const t0 = w.sim.time;
    expect(until(w, () => act(r) === 'lunge', 2)).toBe(true);
    expect(w.sim.time - t0).toBeCloseTo(W.draw.tell, 1);
    expect(until(w, () => act(r) === 'spent', 2)).toBe(true);
    expect(hurts(w)).toHaveLength(1);
    expect(hurts(w)[0].p.damage).toBe(WANDERER_ROW.drawDamage);
    expect(r.pos.z).toBeLessThan(-1.5); // past him
    expect(r.guard()).toBe('deflect'); // it landed: being hit by him opens nothing
    expect(r.isOpen()).toBe(false);
    expect(Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos)))).toBeGreaterThan(Math.PI / 2); // his back
    const t1 = w.sim.time;
    until(w, () => act(r) !== 'spent', 3);
    expect(w.sim.time - t1).toBeCloseTo(W.draw.recoverHit, 1); // it landed: no opening to speak of
  });

  it('a step aside once the line is fixed avoids it', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    const r = w.r[0];
    w.alertAll();
    expect(until(w, () => !!r.debug().lane?.locked)).toBe(true);
    until(w, () => act(r) === 'spent', 2, () => w.input(['right']));
    expect(act(r)).toBe('spent');
    expect(hurts(w)).toHaveLength(0);
    const t = w.sim.time;
    until(w, () => act(r) !== 'spent', 3);
    expect(w.sim.time - t).toBeCloseTo(W.draw.recover, 1); // dodged: the whole opening
  });

  it('every hit lies inside the lane he fixed, and nothing is ever marked on the ground', () => {
    let hits = 0;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const w = mk([ronin(50 + k, P(Math.sin(a) * 7.5, Math.cos(a) * 7.5), a + Math.PI)], P(0, 0));
      const r = w.r[0];
      w.alertAll();
      expect(until(w, () => !!r.debug().lane?.locked)).toBe(true);
      const lane = r.hurtLane();
      // he walks a little, some ways out and some not
      const keys = [[], ['left'], ['right'], ['forward'], ['back']][k % 5] as never[];
      const n = hurts(w).length;
      until(w, () => act(r) === 'spent' || hurts(w).length > n, 2, () => w.input(k % 2 ? keys : []));
      if (hurts(w).length > n) {
        hits++;
        const l = Math.hypot(lane.to.x - lane.from.x, lane.to.z - lane.from.z);
        const f = { x: (lane.to.x - lane.from.x) / l, z: (lane.to.z - lane.from.z) / l };
        const d = { x: w.player.pos.x - lane.from.x, z: w.player.pos.z - lane.from.z };
        const along = d.x * f.x + d.z * f.z;
        // (the player moved before the enemy's step: his pos now is the one the check used)
        expect(Math.abs(d.x * f.z - d.z * f.x)).toBeLessThanOrEqual(lane.halfWidth + 1e-6);
        expect(along).toBeGreaterThanOrEqual(-1e-6);
        expect(along).toBeLessThanOrEqual(l + 1e-6);
      }
      until(w, () => act(r) === 'spent', 2);
      expect(w.log.filter((e) => String(e.type).startsWith('groundTell'))).toHaveLength(0);
      expect(r.view().rushAim).toBeUndefined();
    }
    expect(hits).toBeGreaterThan(8);
  });

  for (const [name, level] of [
    ['a wall behind the player', flatLevel([solid(box3(-20, 0, -1.6, 20, 4, -1))])],
    ['deep water behind the player', flatLevel([], [zone('deepWater', box3(-20, -3, -6, 20, 0.5, -0.9))])],
    ['a kill zone behind the player', flatLevel([], [zone('killVolume', box3(-20, -3, -6, 20, 0.5, -0.9))])],
    ['dense growth between them', flatLevel([], [zone('thicket', box3(-20, -1, 3, 20, 3, 5))])],
  ] as const)
    it(`never starts with ${name}`, () => {
      const w = mk([ronin(50, P(0, 8))], P(0, 0), level);
      w.alertAll();
      w.run(6);
      expect(w.r[0].stats.draws).toBe(0);
      expect(w.r[0].alive()).toBe(true);
    });

  /** A maze of dense growth (Level.growths) with one trail along z through it. */
  const maze = (trailHalf: number): Level => ({
    ...flatLevel(),
    paths: [{ id: 'trail', points: [P(0, -30), P(0, 30)], width: 4, surface: 'earth' }],
    growths: [{ id: 1, bounds: [{ x: -30, z: -30 }, { x: 30, z: -30 }, { x: 30, z: 30 }, { x: -30, z: 30 }], trails: ['trail'], trailHalf }],
  });
  it('in a maze of growth: draws along a clear trail, never into, out of or through the growth, and walks slower in it', () => {
    const draws = (from: Vec3, to: Vec3, half: number) => {
      const w = mk([ronin(50, from, yawToward(from, to))], to, maze(half));
      manyHearts(w);
      w.alertAll();
      let fastest = 0;
      let begun = 0;
      w.run(1.5, undefined, () => {
        if (act(w.r[0]) === 'drawTell') begun = 1;
        else if (act(w.r[0]) === 'none') fastest = Math.max(fastest, Math.hypot(w.r[0].vel.x, w.r[0].vel.z));
      });
      return { begun, fastest };
    };
    expect(draws(P(0, 8), P(0, 0), 2.5).begun, 'along the trail').toBe(1);
    expect(draws(P(8, 4), P(0, 0), 2.5).begun, 'out of the growth').toBe(0);
    expect(draws(P(0, 4), P(7, 0), 2.5).begun, 'into the growth').toBe(0);
    expect(draws(P(12, 14), P(12, 0), 2.5).fastest, 'deep in it').toBeLessThanOrEqual(4.7 + 0.05);
  });

  it('his lane may cross the edge band of growth, never growth at full depth; nobody who stands that deep is hurt by it', () => {
    let lawful = 0;
    // growth to the right of x = edge, the player at x = 0. THE REVIEWER'S LAYOUT is -0.02 … -0.08: the player stands 2 to 8 cm
    // in, in the EDGE BAND, where growth neither slows nor hides him: a lawful draw. From -1.3 on the lane (1.2 m to each side)
    // would reach full depth, 2.5 m in
    for (const edge of [-0.02, -0.04, -0.08, 0.5, -0.9, -1.6, -2, -2.6, -5]) {
      const growths = [{ id: 1, bounds: [{ x: edge, z: -20 }, { x: 20, z: -20 }, { x: 20, z: 20 }, { x: edge, z: 20 }], trails: [] }];
      const w = mk([ronin(50, P(-0.45, 5))], P(0, 0), { ...flatLevel(), growths });
      w.alertAll();
      const lanes: { p: { a: Vec3; b: Vec3; halfWidth: number } }[] = [];
      let was = false;
      w.run(2.5, undefined, () => {
        const now = !!w.r[0].debug().lane?.locked;
        if (now && !was) {
          const l = w.r[0].hurtLane();
          lanes.push({ p: { a: l.from, b: l.to, halfWidth: l.halfWidth } });
        }
        was = now;
      });
      if (edge < -1.3) {
        expect(w.r[0].stats.draws, `growth from ${edge}`).toBe(0);
        expect(hurts(w).filter((h) => h.p.kind === 'enemyRush')).toHaveLength(0);
      } else {
        expect(lanes.length, `growth from ${edge}: lawful`).toBeGreaterThan(0);
        lawful += lanes.length;
      }
      for (const { p } of lanes) {
        const len = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z);
        const f = { x: (p.b.x - p.a.x) / len, z: (p.b.z - p.a.z) / len };
        for (let s = 0; s <= len; s += 0.1)
          for (let o = -p.halfWidth; o <= p.halfWidth; o += 0.1) expect(denseDepth(w.ctx(), { x: p.a.x + f.x * s + f.z * o, y: 0, z: p.a.z + f.z * s - f.x * o })).toBeLessThan(DENSE_FULL_DEPTH);
      }
    }
    expect(lawful).toBeGreaterThan(3);
  });
  it('draws on a trail 3 m wide through growth, with the player anywhere on it', () => {
    for (const x of [-1.4, -0.7, 0, 0.7, 1.4]) {
      const w = mk([ronin(50, P(0, 8))], P(x, 0), maze(1.5));
      w.alertAll();
      w.run(2);
      expect(w.r[0].stats.draws, `player ${x} m off the middle`).toBe(1);
    }
  });

  it('a drop behind the player shortens his slide: he never goes over the edge', () => {
    // a 3 m platform; the player stands 2 m from its edge
    const w = mk([ronin(50, P(0, 8, 3))], P(0, 0, 3), flatLevel([solid(box3(-10, 0, -2, 10, 3, 12))]));
    const r = w.r[0];
    w.alertAll();
    let low = Infinity;
    w.run(10, undefined, () => void (low = Math.min(low, r.pos.y)));
    expect(r.stats.draws).toBeGreaterThan(0);
    expect(low).toBeGreaterThan(2.9);
  });

  it('something that shuts across the lane during the lunge stops him in front of it', () => {
    const level = flatLevel();
    const w = mk([ronin(50, P(0, 8))], P(0, 0), level);
    const r = w.r[0];
    w.alertAll();
    expect(until(w, () => act(r) === 'lunge')).toBe(true);
    const gate = solid(box3(-6, 0, -1.4, 6, 4, -1));
    w.sim.physics.setDynamicSolids([gate]);
    until(w, () => act(r) === 'spent', 2);
    expect(act(r)).toBe('spent');
    expect(r.pos.z).toBeGreaterThan(-1);
  });
});

describe('the guard', () => {
  it('stops light blows and shurikens from the front, and reports them as the heavy samurai does', () => {
    for (const kind of ['swipe', 'shuriken'] as const) {
      const w = guarding();
      const r = w.r[0];
      const hp = r.hp();
      const res = strike(w, r, kind);
      expect(res).toMatchObject({ applied: false, damage: 0, deflected: true });
      expect(r.hp()).toBe(hp);
      expect(w.events('deflect', (p) => p.guard === true && p.kind === kind)).toHaveLength(1);
      expect(act(r)).toBe('block');
    }
  });

  it('is broken by every breaker: full damage and a stagger; the leg cut sweeps him', () => {
    const rows: [HitKind, Partial<MechanicsHitInfo>][] = [
      ['heavy', { heavy: true, pierce: true }],
      ['launcher', { pierce: true }],
      ['spin', {}],
      ['sprintSlash', {}],
      ['drop', { heavy: true }],
      ['swipe', { heavy: true }], // the counter after a perfect dodge
      ['fire', { thrown: true }],
    ];
    for (const [kind, extra] of rows) {
      const w = guarding();
      const r = w.r[0];
      const hp = r.hp();
      expect(strike(w, r, kind, extra), kind).toMatchObject({ applied: true, damage: 10 });
      expect(r.hp()).toBe(hp - 10);
      expect(act(r), kind).toBe('stagger');
      expect(r.view().guardBroken).toBe(true);
      expect(r.guard()).toBe('open');
      const t = w.sim.time;
      until(w, () => act(r) !== 'stagger', 3);
      expect(w.sim.time - t).toBeCloseTo(W.guard.breakTime, 1);
    }
    const w = guarding();
    expect(strike(w, w.r[0], 'legSweep').applied).toBe(true);
    expect(act(w.r[0])).toBe('down');
  });

  it('an opening is never stretched: a light cut or a leg cut in it hurts in full and it runs its time; a heavy ends it', () => {
    for (const [kind, extra, ends] of [['swipe', {}, false], ['legSweep', {}, false], ['heavy', { heavy: true, pierce: true }, true], ['swipe', { heavy: true }, true]] as [HitKind, Partial<MechanicsHitInfo>, boolean][]) {
      const w = mk([ronin(50, P(0, 8))], P(0, 0));
      const r = w.r[0];
      w.alertAll();
      until(w, () => !!r.debug().lane?.locked);
      expect(until(w, () => act(r) === 'spent', 2, () => w.input(['right']))).toBe(true);
      const t = w.sim.time;
      const hp = r.hp();
      w.run(0.5);
      expect(strike(w, r, kind, extra).applied, kind).toBe(true);
      expect(r.hp()).toBe(hp - 10);
      expect(act(r) === 'spent', kind).toBe(!ends);
      expect(act(r), kind).not.toBe('stagger');
      expect(act(r), kind).not.toBe('down');
      if (ends) continue;
      until(w, () => act(r) !== 'spent', 3);
      expect(w.sim.time - t).toBeCloseTo(W.draw.recover, 1);
      expect(r.guard()).toBe('deflect'); // leaping out of it, or on guard again
    }
  });

  it('stays braced when his attack LANDS: only a dodged one opens his front again', () => {
    const w = guarding(3);
    manyHearts(w);
    const r = w.r[0];
    r.health.hp = r.health.max = 9999;
    const heavy = () => strike(w, r, 'heavy', { heavy: true, pierce: true });
    heavy();
    const n = r.stats.draws + r.stats.cuts;
    // the player stands still: the next attack lands
    expect(until(w, () => r.stats.draws + r.stats.cuts > n && !r.attacking() && !r.isOpen() && act(r) === 'none', 12)).toBe(true);
    expect(hurts(w).length).toBeGreaterThan(0);
    expect(r.view().stance).toBe('planted');
    expect(heavy()).toMatchObject({ armoured: 'heavy' });
  });

  it('a cut that LANDS opens nothing: his guard is up on the first tick of its recovery', () => {
    for (const braced of [false, true]) {
      const w = mk([ronin(50, P(0, 1.5))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      expect(until(w, () => r.guard() === 'deflect', 3)).toBe(true);
      if (braced) strike(w, r, 'heavy', { heavy: true, pierce: true });
      expect(until(w, () => act(r) === 'cutRecover', 60)).toBe(true);
      expect(hurts(w).some((h) => h.p.kind === 'enemySlash')).toBe(true);
      expect(r.guard()).toBe('deflect');
      expect(r.isOpen()).toBe(false);
      expect(r.view().attackPhase).toBeUndefined(); // and it is drawn as his guard, not as a recovery
      const hp = r.hp();
      expect(strike(w, r, 'swipe')).toMatchObject({ applied: false, deflected: true });
      expect(r.hp()).toBe(hp);
    }
  });

  it('stands by, guard up and out of the way, while red ninjas fight the player; steps in when they are down', () => {
    const w = mk([ronin(50, P(0, 9)), { id: 61, kind: 'ninja', class: 'blade', pos: P(-2, 4), yaw: Math.PI, groupId: 5 }], P(0, 0));
    manyHearts(w);
    const r = w.r[0];
    w.alertAll();
    w.run(1);
    w.run(12, undefined, () => {
      expect(r.attacking(), `${act(r)} at ${w.sim.time.toFixed(1)} s, the red ${w.enemies[1].pos.x.toFixed(1)}, ${w.enemies[1].pos.z.toFixed(1)} ${(w.enemies[1] as unknown as { awareness(): string }).awareness()}`).toBe(false);
      expect(Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z)).toBeGreaterThan(5);
    });
    deliverHit(w.ctx(), w.enemies[1], { ...makeHit(w.player, w.enemies[1], { kind: 'swipe', damage: 999, knockback: 0 }) });
    expect(until(w, () => r.attacking(), 5)).toBe(true);
  });

  /** The ronin 9 m in front, a red ninja behind the player: he stands by. */
  const watching = (level?: Level) => {
    const w = mk([ronin(50, P(0, 9)), { id: 61, kind: 'ninja', class: 'blade', pos: P(-3, -5), yaw: 0, groupId: 5 }], P(0, 0), level);
    manyHearts(w);
    w.alertAll();
    return w;
  };
  const standing = (r: WandererActor) => (r as unknown as { standing: boolean }).standing;

  it('is no free target while he stands by: shurikens glance off his guard, Fire he steps out of, and what hurts him he answers', () => {
    for (const [verb, kind] of [['throw', 'shuriken'], ['ability2', 'fireBolt']] as const) {
      const w = watching();
      w.player.grantAbility?.('fire');
      const r = w.r[0];
      let k = 0;
      let owed = -1; // when a blow hurt him that he has not answered yet
      let hurt = 0;
      let answered = 0;
      let hp = r.hp();
      w.run(24, () => (++k % 24 === 0 ? w.input([verb], [verb]) : w.input()), () => {
        if (r.hp() < hp) {
          hurt++;
          if (owed < 0) owed = w.sim.time;
        }
        hp = r.hp();
        if (owed >= 0 && r.attacking()) {
          owed = -1;
          answered++;
        }
        if (owed >= 0) expect(w.sim.time - owed, `${kind}: hurt and no answer`).toBeLessThan(8);
      });
      const thrown = w.events('throw', (p) => p.ownerId === w.player.id && p.kind === kind).length;
      console.log(`${kind}: ${thrown} thrown at him while he stood by, ${r.stats.blocks} stopped, hurt him ${hurt} times (${W ? r.maxHp() - r.hp() : 0} health), answered ${answered}`);
      expect(thrown, kind).toBeGreaterThan(3);
      if (kind === 'shuriken') expect(hurt).toBe(0);
      else expect(hurt).toBeLessThan(thrown / 2);
    }
  });

  it('is not hurt by Fire or shurikens while he stands by with no room to step aside', () => {
    for (const [verb, kind] of [['throw', 'shuriken'], ['ability2', 'fireBolt']] as const) {
      const w = watching(flatLevel([solid(box3(-2, 0, 7, -0.5, 4, 11)), solid(box3(0.5, 0, 7, 2, 4, 11))]));
      w.player.grantAbility?.('fire');
      const r = w.r[0];
      let k = 0;
      let lost = 0;
      let hp = r.hp();
      w.run(16, () => (++k % 24 === 0 ? w.input([verb], [verb]) : w.input()), () => {
        if (standing(r)) lost += hp - r.hp();
        hp = r.hp();
      });
      expect(w.events('throw', (p) => p.ownerId === w.player.id && p.kind === kind).length).toBeGreaterThan(3);
      expect(lost, kind).toBe(0);
    }
  });

  it('never stands by in growth, nor on a red ninja\'s way to the player', () => {
    const w = watching(flatLevel([], [zone('thicket', box3(-4, -1, 7, 4, 3, 12))]));
    const r = w.r[0];
    let bad = 0;
    let longest = 0;
    w.run(2);
    w.run(15, undefined, () => {
      const red = w.enemies[1].pos;
      const p = w.player.pos;
      const dx = p.x - red.x;
      const dz = p.z - red.z;
      const t = Math.max(0, Math.min(1, ((r.pos.x - red.x) * dx + (r.pos.z - red.z) * dz) / Math.max(1e-6, dx * dx + dz * dz)));
      const crossed = Math.hypot(r.pos.x - red.x - dx * t, r.pos.z - red.z - dz * t) < 1.2;
      const inside = Math.abs(r.pos.x) < 4 && r.pos.z > 7 && r.pos.z < 12;
      bad = standing(r) && (crossed || inside) ? bad + 1 / 60 : 0;
      longest = Math.max(longest, bad);
    });
    expect(standing(r)).toBe(true);
    expect(longest).toBeLessThan(0.8); // (long enough to step aside)
  });

  it('takes a breath of 2 s after the last red ninja falls', () => {
    const w = watching();
    const r = w.r[0];
    w.run(6);
    expect(r.attacking()).toBe(false);
    deliverHit(w.ctx(), w.enemies[1], { ...makeHit(w.player, w.enemies[1], { kind: 'swipe', damage: 999, knockback: 0 }) });
    const t = w.sim.time;
    expect(until(w, () => r.attacking(), 8)).toBe(true);
    expect(w.sim.time - t).toBeGreaterThan(W.standBy.breath - 0.05);
  });

  it('a player hit by every attack still finds his front breakable before each next one', () => {
    let least = Infinity;
    let landed = 0;
    for (const id of [50, 57, 64, 71, 78]) {
      const w = mk([ronin(id, P(0, 3))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      r.health.hp = r.health.max = 9999;
      w.alertAll();
      expect(until(w, () => r.guard() === 'deflect', 3)).toBe(true);
      strike(w, r, 'heavy', { heavy: true, pierce: true });
      let open = 0; // s of plain guard since his last attack
      let was = false;
      let first = true;
      w.run(40, undefined, () => {
        const now = r.attacking();
        if (now && !was) {
          if (!first) least = Math.min(least, open);
          first = false;
          open = 0;
        }
        was = now;
        if (r.guard() === 'deflect' && r.view().stance === 'guard') open += 1 / 60;
      });
      landed += hurts(w).length;
    }
    console.log(`his front is breakable for at least ${least.toFixed(2)} s between two attacks (${landed} landed)`);
    expect(landed).toBeGreaterThan(15);
    expect(least).toBeGreaterThan(0.75);
  });

  it('does not cover his back, and is down in every tell, strike and recovery', () => {
    const w = guarding();
    const r = w.r[0];
    r.yaw += Math.PI;
    expect(strike(w, r, 'swipe').applied).toBe(true);
    const v = mk([ronin(50, P(0, 8))], P(0, 0));
    v.alertAll();
    v.run(12, undefined, () => {
      const a = act(v.r[0]);
      const landed = (a === 'spent' || a === 'cutRecover') && !v.r[0].isOpen(); // (guarded: it opens nothing)
      if (!landed && a !== 'none' && a !== 'block' && a !== 'leap' && a !== 'skid') expect(v.r[0].guard(), a).toBe('open');
      expect(v.r[0].view().guard).toBe(v.r[0].guard());
    });
  });

  it('two quick sword blocks make him answer with his cut; knocked-away shurikens do not', () => {
    const answered = (kind: 'swipe' | 'shuriken') => {
      const w = guarding();
      const r = w.r[0];
      // the player right in front of him, his next attack not due yet
      Object.assign(r.pos, { x: w.player.pos.x, z: w.player.pos.z + 1.8 });
      (r as unknown as { decideIn: number }).decideIn = 5;
      const cuts = r.stats.cuts;
      strike(w, r, kind);
      w.run(0.3);
      expect(r.guard()).toBe('deflect');
      strike(w, r, kind);
      until(w, () => r.stats.cuts > cuts, 1);
      // (his answer is wound up behind the blade: a third light blow glances off it too)
      if (r.stats.cuts > cuts) expect(strike(w, r, 'swipe').deflected).toBe(true);
      return r.stats.cuts > cuts;
    };
    expect(answered('swipe')).toBe(true);
    expect(answered('shuriken')).toBe(false);
  });

  it("shows the player the heavy attack's key while he can block, and not while he is open", () => {
    const w = guarding(3);
    const r = w.r[0];
    const hint = () => ((w.kit.combat.hud() as { affordances?: string[] }).affordances ?? []).includes('heavy');
    expect(until(w, () => r.guard() === 'deflect' && hint(), 2)).toBe(true);
    strike(w, r, 'heavy', { heavy: true, pierce: true });
    w.step();
    w.step();
    expect(act(r)).toBe('stagger');
    expect(hint()).toBe(false);
  });

  it('ONE BREAK AN EXCHANGE: after a stagger he is braced (drawn as such) until he has made his next attack', () => {
    const w = guarding(3);
    const r = w.r[0];
    const heavy = () => strike(w, r, 'heavy', { heavy: true, pierce: true });
    expect(r.view().stance).toBe('guard');
    heavy();
    expect(act(r)).toBe('stagger');
    until(w, () => act(r) !== 'stagger', 3);
    until(w, () => act(r) === 'none', 2);
    expect(r.view().stance).toBe('planted');
    const hp = r.hp();
    const x0 = { ...r.pos };
    expect(heavy()).toMatchObject({ applied: true, armoured: 'heavy' }); // a quarter of the blow …
    expect(r.hp()).toBe(hp - 2.5);
    expect(act(r)).toBe('skid'); // … and he skids and holds
    w.run(0.3);
    expect(Math.hypot(r.pos.x - x0.x, r.pos.z - x0.z)).toBeGreaterThan(0.8);
    expect(r.guard()).toBe('deflect');
    const n = r.stats.draws + r.stats.cuts;
    // his next attack, dodged (the player is no longer there)
    expect(until(w, () => r.stats.draws + r.stats.cuts > n && (act(r) === 'cutTell' || !!r.debug().lane?.locked), 8)).toBe(true);
    w.player.pos.x += 5;
    expect(until(w, () => !r.attacking(), 3)).toBe(true);
    expect(until(w, () => r.guard() === 'deflect' && act(r) === 'none', 3)).toBe(true);
    expect(r.view().stance).toBe('guard');
    heavy();
    expect(act(r)).toBe('stagger');
  });

  it('takes two blows in an opening, then leaps back out of reach with his guard up; a break gives its own blow and two', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    const r = w.r[0];
    w.alertAll();
    until(w, () => !!r.debug().lane?.locked);
    expect(until(w, () => act(r) === 'spent', 2, () => w.input(['right']))).toBe(true);
    Object.assign(r.pos, { x: w.player.pos.x + 1.6, z: w.player.pos.z });
    strike(w, r, 'swipe');
    expect(act(r)).toBe('spent');
    strike(w, r, 'swipe');
    expect(act(r)).toBe('leap');
    let top = 0;
    until(w, () => (top = Math.max(top, r.pos.y), expect(r.guard()).toBe('deflect'), act(r) !== 'leap'), 1);
    expect(top).toBeGreaterThan(0.5);
    expect(Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z)).toBeGreaterThan(5.5);
    const g = guarding(3);
    const q = g.r[0];
    strike(g, q, 'heavy', { heavy: true, pierce: true });
    strike(g, q, 'swipe');
    expect(act(q)).toBe('stagger');
    strike(g, q, 'swipe');
    expect(act(q)).toBe('leap');
    expect(q.view()).toMatchObject({ footwork: 'hop', stance: 'planted' });
  });

  it('leaps only over ground his slash could run: a ledge, water, a wall behind him; boxed in, he guards', () => {
    for (const [name, level, y] of [
      ['a ledge', flatLevel([solid(box3(-4, 0, -4, 4, 3, 4.4))]), 3],
      ['water', flatLevel([], [{ id: 900, kind: 'deepWater', box: box3(-20, -3, 4.4, 20, 0.5, 30) }, { id: 901, kind: 'deepWater', box: box3(1.6, -3, -20, 20, 0.5, 30) }, { id: 902, kind: 'deepWater', box: box3(-20, -3, -20, -1.6, 0.5, 30) }]), 0],
      ['walls', flatLevel([solid(box3(-20, 0, 3.6, 20, 5, 4.4)), solid(box3(1.6, 0, -20, 2, 5, 4)), solid(box3(-2, 0, -20, -1.6, 5, 4))]), 0],
    ] as [string, Level, number][]) {
      const w = mk([ronin(50, P(0, 2.8, y))], P(0, 0.4, y), level);
      manyHearts(w);
      const r = w.r[0];
      r.health.hp = r.health.max = 9999;
      w.alertAll();
      for (let k = 0; k < 40; k++) {
        w.run(0.25);
        strike(w, r, 'heavy', { heavy: true, pierce: true });
        strike(w, r, 'swipe');
        strike(w, r, 'swipe');
        expect(r.pos.y, name).toBeGreaterThan(y - 0.1);
        expect(r.alive(), name).toBe(true);
      }
    }
  });

  for (const flagged of [true, false])
    it(`his leap back onto a chip that came under it after take-off${flagged ? ' (a slideTop cap): no `land`, never at rest on it' : ' (the unflagged twin): he lands there'}`, () => {
      const w = guarding(2);
      manyHearts(w);
      const r = w.r[0];
      strike(w, r, 'heavy', { heavy: true, pierce: true });
      expect(until(w, () => act(r) === 'leap', 4)).toBe(true);
      const q = r as unknown as { laneFrom: Vec3; stepYaw: number; stepRun: number };
      const to = P(q.laneFrom.x + Math.sin(q.stepYaw) * q.stepRun, q.laneFrom.z + Math.cos(q.stepYaw) * q.stepRun);
      w.sim.physics.addSolid({ id: 7950, box: box3(to.x + 0.16, -0.01, to.z + 0.11, to.x + 0.24, 0.0005, to.z + 0.19), material: 'stone', ...(flagged ? { slideTop: true } : {}) } as Solid);
      const lands = () => w.events('land', (p) => p.id === r.id).length;
      const before = lands();
      expect(until(w, () => act(r) !== 'leap', 2)).toBe(true);
      expect(Math.hypot(r.pos.x - to.x, r.pos.z - to.z)).toBeLessThan(0.05);
      expect(lands() - before).toBe(flagged ? 0 : 1);
      if (!flagged) return;
      w.run(3, undefined, () => {
        if (onCap(w.sim.physics, r.pos, W.radius, W.height)) expect(r.view().grounded && Math.hypot(r.vel.x, r.vel.y, r.vel.z) < 0.05, 'at rest on the cap').toBe(false);
      });
      expect(onCap(w.sim.physics, r.pos, W.radius, W.height)).toBe(false);
      expect(r.alive()).toBe(true);
    });

  it('never leaps twice without attacking in between', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    manyHearts(w);
    w.alertAll();
    const seq: string[] = [];
    let last = '';
    w.run(40, undefined, () => {
      const a = act(w.r[0]);
      if (a !== last && (a === 'leap' || a === 'drawTell' || a === 'cutTell')) seq.push(a);
      last = a;
    });
    expect(seq.filter((a) => a === 'leap').length).toBeGreaterThan(2);
    for (let k = 1; k < seq.length; k++) expect(seq[k] === 'leap' && seq[k - 1] === 'leap').toBe(false);
  });

  it('a finisher works only while he is staggered or down, at or below half health', () => {
    const w = guarding();
    const r = w.r[0];
    expect(r.finishable()).toBe(false);
    r.health.hp = r.maxHp() / 2;
    expect(r.finishable()).toBe(false);
    strike(w, r, 'heavy', { heavy: true, pierce: true });
    expect(r.finishable()).toBe(true);
    expect(strike(w, r, 'finisher')).toMatchObject({ killed: true, executed: true });
  });
});

describe('the shuriken for a runner', () => {
  const chase = (inp: (w: World) => ReturnType<World['input']>, secs = 6, z = 10) => {
    const w = mk([ronin(50, P(0, z))], P(0, 0));
    w.alertAll();
    w.run(secs, () => inp(w));
    return w;
  };
  it('comes when the player runs away, with a tell, twice at most', () => {
    chaseOff();
    const w = chase((v) => v.input(['back']));
    const n = w.events('throw', (p) => p.ownerId === 50);
    expect(n.length).toBeGreaterThan(0);
    expect(n.length).toBeLessThanOrEqual(W.flee.perEscape);
    const tell = w.events('enemyTelegraph', (p) => p.kind === 'throw');
    expect(n[0].time - tell[0].time).toBeCloseTo(W.flee.tell, 1);
  });
  it('leads his throw: a player who runs off at a slant is hit too, and one who changes his line is not', () => {
    chaseOff();
    for (const turns of [false, true]) {
      const w = mk([ronin(50, P(-4, 10))], P(0, 0));
      manyHearts(w);
      w.alertAll();
      let threw = -1;
      w.run(7, () => w.input(threw >= 0 && turns ? ['right'] : ['back']), () => {
        if (threw < 0 && w.events('throw', (p) => p.ownerId === 50).length) threw = w.sim.time;
        return threw >= 0 && w.sim.time - threw > 1.8;
      });
      expect(threw).toBeGreaterThan(0);
      expect(hurts(w).filter((h) => h.p.kind === 'enemyShuriken').length > 0, turns ? 'turned' : 'straight on').toBe(!turns);
    }
  });
  it('a runner who changes direction 0.3 s after the throw is never hit: 20 of 20', () => {
    chaseOff();
    let thrown = 0;
    for (let k = 0; k < 20; k++) {
      const w = mk([ronin(50 + k * 7, P((k % 5) - 2, 10 + (k % 4)))], P(0, 0));
      manyHearts(w);
      w.alertAll();
      let threw = -1;
      const turn = k % 2 ? 'right' : 'left';
      w.run(8, () => w.input(threw >= 0 && w.sim.time - threw >= 0.3 ? [turn] : ['back']), () => {
        if (threw < 0 && w.events('throw', (p) => p.ownerId === w.r[0].id).length) threw = w.sim.time;
        return threw >= 0 && w.sim.time - threw > 2;
      });
      if (threw >= 0) thrown++;
      expect(hurts(w).filter((h) => h.p.kind === 'enemyShuriken'), `run ${k}`).toHaveLength(0);
    }
    expect(thrown).toBe(20);
  });
  it('never at a player who stands, comes at him, or circles him', () => {
    expect(chase((v) => v.input([])).r[0].stats.throws).toBe(0);
    const toward = (keys: never[]) => {
      const w = mk([ronin(50, P(0, 12))], P(0, 0));
      w.alertAll();
      w.run(6, () => {
        w.setCamera(yawToward(w.player.pos, w.r[0].pos)); // he keeps looking at him
        return w.input(keys);
      });
      return w.events('enemyTelegraph', (p) => p.kind === 'throw').length;
    };
    expect(toward(['forward'] as never[])).toBe(0);
    expect(toward(['left'] as never[])).toBe(0);
  });
  it('stops the throw when the player turns to face him', () => {
    chaseOff();
    const w = mk([ronin(50, P(0, 10))], P(0, 0));
    w.alertAll();
    expect(until(w, () => act(w.r[0]) === 'throwTell', 6, () => w.input(['back']))).toBe(true);
    w.run(1, () => w.input(['forward']));
    expect(w.events('throw')).toHaveLength(0);
  });
  it('never while another enemy is on the player', () => {
    const w = mk([ronin(50, P(0, 10)), { id: 60, kind: 'ninja', class: 'blade', pos: P(0, -4), yaw: 0, groupId: 6 }], P(0, 0));
    w.alertAll();
    w.run(5, () => w.input(['back']), () => {
      const near = Math.hypot(w.enemies[1].pos.x - w.player.pos.x, w.enemies[1].pos.z - w.player.pos.z) <= W.flee.clearOf;
      if (near && act(w.r[0]) === 'throwTell') expect(w.r[0].view().animProgress).toBeGreaterThan(0); // (one already begun may finish)
    });
    const begun = w.events('enemyTelegraph', (p) => p.kind === 'throw' && p.enemyId === 50);
    expect(begun.length).toBeLessThanOrEqual(1);
  });
  it('answers a player on a perch he cannot reach, every 3 s at most', () => {
    const w = mk([ronin(50, P(0, 9))], P(0, 0, 5), flatLevel([solid(box3(-1.5, 0, -1.5, 1.5, 5, 1.5))]));
    w.alertAll();
    const trace: string[] = [];
    let next = 0;
    w.run(14, undefined, () => {
      if (w.sim.time < next) return;
      next = w.sim.time + 1;
      const r = w.r[0];
      const q = r as unknown as { seen: boolean; unreachable: number; plan: { whole: boolean } | null; throwReady: number };
      trace.push(`${w.sim.time.toFixed(0)}s z ${r.pos.z.toFixed(1)} y ${r.pos.y.toFixed(1)} ${r.awareness()} ${act(r)} seen ${q.seen} out ${q.unreachable.toFixed(1)} whole ${q.plan?.whole} · player (${w.player.pos.x.toFixed(1)}, ${w.player.pos.y.toFixed(1)}, ${w.player.pos.z.toFixed(1)})`);
    });
    const n = w.events('throw', (p) => p.ownerId === 50);
    expect(n.length, trace.join('\n')).toBeGreaterThan(1);
    for (let k = 1; k < n.length; k++) expect(n[k].time - n[k - 1].time).toBeGreaterThanOrEqual(W.flee.cooldown - 0.05);
    expect(w.r[0].awareness()).toBe('alert'); // he keeps the player in sight instead of losing him under the wall
  });
  it('is never thrown without a warning: not while he is on the screen but hidden, and one begun is stopped; behind the camera (the arrow shows) or in clear sight he throws', () => {
    chaseOff();
    // a long roof over both of them: from above it the camera looks at him and sees only tiles; under it chest sees chest
    const roof = () => flatLevel([solid(box3(-8, 3.4, -40, 8, 3.6, 75))]);
    type Look = 'hidden' | 'ahead' | 'clear';
    const run = () => {
      const w = mk([ronin(50, P(0, -10), 0)], P(0, 0), roof(), false);
      manyHearts(w);
      w.setCamera(0);
      w.alertAll();
      return w;
    };
    /** He runs away along +z; where he LOOKS is the camera's business. */
    const see = (w: World, look: Look) => {
      const i = w.input(['forward']);
      const p = w.player.pos;
      const r = w.r[0].pos;
      i.cameraPos = look === 'ahead' ? { x: p.x, y: p.y + 2.5, z: p.z - 5 } : { x: p.x, y: p.y + (look === 'hidden' ? 6 : 2.5), z: p.z + 4 };
      i.aimDir = look === 'ahead' ? { x: 0, y: 0, z: 1 } : norm3(sub3({ x: r.x, y: r.y + 1.2, z: r.z }, i.cameraPos));
      return i;
    };
    const tells = (w: World) => w.events('enemyTelegraph', (p) => p.enemyId === 50 && p.kind === 'throw').length;
    const thrown = (w: World) => w.events('throw', (p) => p.ownerId === 50).length;
    for (const look of ['hidden', 'ahead', 'clear'] as const) {
      const w = run();
      let line = 0;
      w.run(5, () => see(w, look), () => {
        const [a, b] = [w.r[0].pos, w.player.pos];
        if (w.sim.physics.lineOfSight({ ...a, y: a.y + 1.1 }, { ...b, y: b.y + 1 })) line++;
      });
      expect(line, `${look}: chest to chest the line is clear`).toBe(300);
      if (look === 'hidden') expect(tells(w), 'hidden: no throw begins').toBe(0);
      else expect(thrown(w), look).toBeGreaterThan(0);
    }
    // begun in clear sight, then the roof comes between
    const w = run();
    expect(until(w, () => act(w.r[0]) === 'throwTell', 6, () => see(w, 'clear'))).toBe(true);
    w.run(0.1, () => see(w, 'clear'));
    expect(act(w.r[0])).toBe('throwTell');
    w.step(see(w, 'hidden'));
    expect(act(w.r[0])).not.toBe('throwTell');
    w.run(1, () => see(w, 'hidden'));
    expect(thrown(w)).toBe(0);
  });
});

describe('a player he cannot answer', () => {
  const shrineAt = (pos: Vec3, solids: Parameters<typeof flatLevel>[0] = []): Level => ({ ...flatLevel(solids), checkpoints: [{ id: 42, name: 'shrine', pos, shrine: true }] }) as Level;
  const perch = () => solid(box3(-1.5, 0, -1.5, 1.5, 5, 1.5));
  for (const [name, y, solids] of [
    ['on a perch beside a shrine', 5, [perch()]],
    ['on the shrine itself', 0, []],
    ['on a perch beside a shrine, with a wall to hide behind', 5, [perch(), solid(box3(-3, 0, 14, 3, 6, 15))]],
  ] as const)
    it(`does not stand exposed to one ${name}: he strikes down what is thrown, takes cover, and comes back to the duel`, () => {
      let most = 0;
      let thrown = 0;
      let slowest = 0;
      let far = Infinity;
      for (let k = 0; k < 20; k++) {
        const turn = k * 0.7;
        const at = 7 + (k % 4) * 1.5;
        // (the wall scene: he starts on the wall's side)
        const from = solids.length > 1 ? P((k % 5) - 2, at) : P(Math.sin(turn) * at, Math.cos(turn) * at);
        const w = mk([ronin(50 + k * 7, from, yawToward(from, P(0, 0)))], P(0, 0, y), shrineAt(P(0, 0, y), [...solids]));
        manyHearts(w);
        w.player.grantAbility?.('fire');
        w.alertAll();
        const r = w.r[0];
        let hits = 0;
        let hp = r.hp();
        let n = 0;
        w.run(60, () => {
          w.setCamera(yawToward(w.player.pos, r.pos));
          const verb = n++ % 84 < 42 ? 'ability2' : 'throw';
          return n % 42 === 1 ? w.input([verb], [verb]) : w.input();
        }, () => {
          if (r.hp() < hp) hits++;
          hp = r.hp();
        });
        thrown += w.events('throw', (p) => p.ownerId === w.player.id).length;
        most = Math.max(most, hits);
        const d = Math.hypot(r.pos.x, r.pos.z);
        const open = w.sim.physics.lineOfSight({ x: 0, y: y + 1.2, z: 0 }, { x: r.pos.x, y: r.pos.y + 1.2, z: r.pos.z });
        expect(!open || d > 26, `stand ${k}: ${d.toFixed(0)} m off, in the open`).toBe(true);
        far = Math.min(far, d);
        // he steps off the shrine's ground and walks up to him
        const begun = r.stats.draws + r.stats.cuts;
        let sawHim = -1;
        const back = until(w, () => {
          const q = r as unknown as { seen: boolean };
          const off = Math.hypot(w.player.pos.x, w.player.pos.z) > 3.2 && w.player.pos.y < 0.5;
          if (sawHim < 0 && q.seen && off) sawHim = w.sim.time;
          return r.stats.draws + r.stats.cuts > begun;
        }, 60, () => {
          // (round the wall he hides behind, not into it)
          const p = w.player.pos;
          const seesHim = w.sim.physics.lineOfSight({ ...p, y: p.y + 1.2 }, { ...r.pos, y: r.pos.y + 1.2 });
          w.setCamera(yawToward(p, seesHim || solids.length < 2 ? r.pos : p.z < 13 ? P(6, 14) : P(6, 19)));
          return !seesHim || Math.hypot(r.pos.x - p.x, r.pos.z - p.z) > 5 ? w.input(['forward']) : w.input();
        });
        expect(back, `stand ${k}: never came back`).toBe(true);
        slowest = Math.max(slowest, w.sim.time - sawHim);
      }
      console.log(`${name}: 20 stands of 60 s, ${thrown} thrown, at most ${most} hit in one; ${far.toFixed(0)} m off or more; back in the duel ${slowest.toFixed(1)} s after he sees the player, at the slowest`);
      expect(thrown).toBeGreaterThan(200);
      expect(most).toBeLessThanOrEqual(1);
      expect(slowest).toBeLessThan(10);
    }, 120_000);
});

describe("a shrine's quiet", () => {
  type Asks = { onShrine(c: unknown, at: Vec3): boolean; sheltered(c: unknown, at: Vec3): boolean };
  const withShrine = (pos: Vec3, quiet?: ReturnType<typeof box3>[]): Level => ({ ...flatLevel(), checkpoints: [{ id: 42, name: 'shrine', pos, shrine: true, ...(quiet ? { quiet } : {}) }] }) as Level;
  it('one that names its own: he begins nothing at a player in its boxes, and attacks one outside them, at the shrine itself', () => {
    const fight = (quiet: ReturnType<typeof box3>) => {
      const w = mk([ronin(50, P(0, 6))], P(0, 0), withShrine(P(0, 0), [quiet]));
      manyHearts(w);
      w.alertAll();
      w.run(10);
      const s = w.r[0].stats;
      return s.draws + s.cuts + s.throws;
    };
    expect(fight(box3(-3, -1, -3, 3, 3, 3))).toBe(0);
    expect(fight(box3(-3, -1, -12, 3, 3, -9))).toBeGreaterThan(0);
  });
  it('one that names its own is the whole answer for his attacks and for his throws', () => {
    const w = mk([ronin(50, P(0, 40))], P(0, 30), withShrine(P(0, 0), [box3(-3, -1, 4, 3, 3, 9)]));
    const r = w.r[0] as unknown as Asks;
    for (const [at, quiet] of [[P(0, 6), true], [P(0, 0), false], [P(0, 10), false], [P(0, 6, 3.5), false]] as const) {
      expect(r.onShrine(w.ctx(), at), `${at.z}, ${at.y} m up: attacks`).toBe(quiet);
      expect(r.sheltered(w.ctx(), at), `${at.z}, ${at.y} m up: throws`).toBe(quiet);
    }
  });
  it('one without boxes: the old answers at 200 random places round it, for his attacks (3 m, ± 3 m) and his throws (15 m, any height)', () => {
    const S = P(5, -4, 1);
    const w = mk([ronin(50, P(0, 40))], P(0, 30), withShrine(S));
    const r = w.r[0] as unknown as Asks;
    const rng = new Rng(13);
    const count = { near: 0, far: 0 };
    for (let i = 0; i < 200; i++) {
      const wide = i % 2 ? 20 : 4;
      const at = P(S.x + rng.range(-wide, wide), S.z + rng.range(-wide, wide), S.y + rng.range(-5, 5));
      const d = Math.hypot(at.x - S.x, at.z - S.z);
      const near = d <= W_SHRINE && Math.abs(at.y - S.y) <= 3, far = d <= W.flee.shrineClear;
      if (near) count.near++;
      if (far) count.far++;
      expect(r.onShrine(w.ctx(), at)).toBe(near);
      expect(r.sheltered(w.ctx(), at)).toBe(far);
    }
    expect(count.near).toBeGreaterThan(10);
    expect(count.far).toBeLessThan(190);
  });
});

describe('his post and the shrines', () => {
  const place = (post: Vec3, solids: Parameters<typeof flatLevel>[0] = []): Level => {
    const l = { ...flatLevel(solids), checkpoints: [{ id: 42, name: 'shrine', pos: P(0, 0), shrine: true }] } as Level;
    return { ...l, spawns: { ...l.spawns, enemies: [ronin(50, post, 0)] } };
  };
  it('the level check names a post in clear line of a shrine, and nothing else', () => {
    expect(roninPostProblems(place(P(0, 9)))).toHaveLength(1); // the reviewer's layout
    expect(roninPostProblems(place(P(0, 9)))[0]).toContain('ronin 50');
    expect(roninPostProblems(place(P(0, RONIN_POST_CLEAR - 0.5)))).toHaveLength(1);
    expect(roninPostProblems(place(P(0, RONIN_POST_CLEAR + 0.5)))).toHaveLength(0);
    expect(roninPostProblems(place(P(0, 15), [solid(box3(-8, 0, 7, 8, 6, 8))]))).toHaveLength(0); // out of its sight
    const reds = place(P(0, 9));
    expect(roninPostProblems({ ...reds, spawns: { ...reds.spawns, enemies: [{ id: 61, kind: 'ninja', class: 'blade', pos: P(0, 9), yaw: 0, groupId: 5 }] } })).toHaveLength(0);
  });
  it('of a shrine that names its own quiet the level check looks from its boxes, not from round the shrine', () => {
    const own = (l: Level, quiet: ReturnType<typeof box3>) => ({ ...l, checkpoints: l.checkpoints.map((c) => ({ ...c, quiet: [quiet] })) }) as Level;
    // (a wall hides him from the shrine and what is round it, not from a box off to the side)
    const hidden = place(P(0, 15), [solid(box3(-8, 0, 7, 8, 6, 8))]);
    expect(roninPostProblems(hidden)).toHaveLength(0);
    expect(roninPostProblems(own(hidden, box3(-20, -1, -2, -16, 3, 2)))).toHaveLength(1);
    // (and the other way round: he is seen from the shrine, but not from its box behind a wall)
    const open = place(P(0, 9), [solid(box3(-20, 0, -6, 20, 6, -5))]);
    expect(roninPostProblems(open)).toHaveLength(1);
    expect(roninPostProblems(own(open, box3(-2, -1, -12, 2, 3, -10)))).toHaveLength(0);
  });
  it('at a lawful post nothing thrown from the shrine\'s ground reaches him', () => {
    const reach: string[] = [];
    for (const d of [24, 27, 30, 33, 36, 39]) {
      const got: string[] = [];
      for (const [name, verb, hold] of [['shuriken', 'throw', 0], ['Fire', 'ability2', 0], ['Fire, 2 charges', 'ability2', 1.2], ['Fire, 3 charges', 'ability2', 2]] as const) {
        let hurt = 0;
        for (const pitch of [0, 0.04, 0.08, 0.14, 0.22, 0.32]) {
          const l = place(P(0, d));
          const w = mk([ronin(50, P(0, d), 0)], P(0, W_SHRINE), l); // (from the edge of its ground nearest to him)
          w.player.grantAbility?.('fire');
          const n = Math.round(hold * 60) + 1;
          let k = 0;
          w.run(hold + 2.2, () => {
            k++;
            const i = k <= n ? w.input([verb], k === 1 ? [verb] : []) : w.input([], [], k === n + 1 ? [verb] : []);
            i.cameraPitch = pitch;
            return i;
          });
          hurt = Math.max(hurt, w.r[0].maxHp() - w.r[0].hp());
        }
        if (hurt > 0) got.push(`${name} ${hurt}`);
        if (d >= RONIN_POST_CLEAR) expect.soft(hurt, `${name} at ${d} m`).toBe(0);
      }
      reach.push(`${d} m: ${got.join(', ') || 'nothing'}`);
    }
    console.log(`thrown from the shrine's edge at a ronin who has not noticed (distance from the shrine): ${reach.join(' · ')}`);
  }, 60_000);
  it('hit from ground he cannot answer, he does not come back to stand unaware in clear line of it', () => {
    const w = mk([ronin(50, P(0, 9), 0)], P(0, 0), place(P(0, 9)));
    manyHearts(w);
    const r = w.r[0];
    until(w, () => r.hp() < r.maxHp(), 3, () => w.input(['throw'], ['throw']));
    expect(r.hp()).toBeLessThan(r.maxHp()); // the first shot is every enemy's price
    const hp = r.hp();
    w.run(8);
    let exposed = 0;
    let k = 0;
    w.run(200, () => {
      w.setCamera(yawToward(w.player.pos, r.pos));
      return k++ % 60 === 0 ? w.input(['throw'], ['throw']) : w.input();
    }, () => {
      const near = Math.hypot(r.pos.x, r.pos.z) <= 26;
      if (near && r.awareness() === 'unaware' && w.sim.physics.lineOfSight(P(0, 0, 1.2), { x: r.pos.x, y: 1.2, z: r.pos.z })) exposed += 1 / 60;
    });
    expect(exposed).toBe(0);
    expect(r.hp()).toBe(hp);
  });
});

describe('two ronin', () => {
  it('never attack at once: a tell opens at least the pair gap after the other strike ended', () => {
    const w = mk([ronin(50, P(-3, 8)), ronin(51, P(3, 8))], P(0, 0));
    manyHearts(w);
    w.alertAll();
    w.run(30, undefined, () => expect(w.r.filter((r) => r.attacking()).length).toBeLessThanOrEqual(1));
    const h = hurts(w).map((e) => e.time);
    expect(w.r.every((r) => r.stats.draws + r.stats.cuts > 0)).toBe(true);
    for (let k = 1; k < h.length; k++) expect(h[k] - h[k - 1]).toBeGreaterThan(0.85);
  });
});

describe('the basics', () => {
  it('PHASE is no way round the duel: once he has noticed the player a phased strike from behind is a blow, not a kill, and waiting unseen behind him does not make it one', () => {
    for (const wait of [false, true]) {
      const w = mk([ronin(50, P(0, 3))], P(0, 0));
      const r = w.r[0];
      w.player.grantAbility?.('phase');
      w.alertAll();
      expect(until(w, () => r.guard() === 'deflect', 3)).toBe(true);
      w.step(w.input(['ability3'], ['ability3']));
      let phased = 0;
      let behind = 0;
      let struck = false;
      const hp = r.hp();
      w.run(ABILITY.phase.invisible + 1.5, () => {
        const f = { x: Math.sin(r.yaw), z: Math.cos(r.yaw) };
        const dx = w.player.pos.x - r.pos.x;
        const dz = w.player.pos.z - r.pos.z;
        const back = -(dx * f.x + dz * f.z);
        const side = dx * f.z - dz * f.x >= 0 ? 1 : -1;
        const goal = back > 0.6 ? P(r.pos.x - f.x * 1.3, r.pos.z - f.z * 1.3) : P(r.pos.x + f.z * side * 2.6 - f.x * 1.5, r.pos.z - f.x * side * 2.6 - f.z * 1.5);
        const near = back > 0.9 && Math.hypot(dx, dz) < 1.7;
        w.setCamera(yawToward(w.player.pos, near ? r.pos : goal));
        if (near) behind++;
        // (after 2 s: his last attack at where he lost the player is over; a blow during it would only hurt him)
        if (near && !wait && !struck && phased > 2) {
          struck = true;
          return w.input(['attack'], ['attack']);
        }
        return near || struck ? w.input() : w.input(['forward']);
      }, () => {
        if (!stealthOf(w.player).phased) return struck && r.hp() < hp;
        phased += 1 / 60;
        expect(findAssassinationTarget(w.ctx(), w.player)?.target, `assassinable, ${r.awareness()} at ${w.sim.time.toFixed(1)} s`).not.toBe(r);
      });
      expect(behind).toBeGreaterThan(0);
      expect(w.events('assassinate')).toHaveLength(0);
      expect(r.alive()).toBe(true);
      if (wait) expect(phased).toBeGreaterThan(ABILITY.phase.invisible - 0.5); // (the whole of it: a longer Phase fails here)
      else {
        expect(r.hp()).toBeLessThan(hp); // it did land, on an unguarded back
        const t = w.sim.time; // … and is no guard break: he leaps clear, turned to where it came from, and holds
        expect(until(w, () => r.guard() === 'deflect' && Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos))) <= (W.guard.arcDeg * Math.PI) / 180, 3)).toBe(true);
        console.log(`struck out of Phase: ${hp - r.hp()} health, his guard faces the player again after ${(w.sim.time - t).toFixed(2)} s`);
        expect(w.sim.time - t).toBeLessThan(1);
        expect(r.view().stance).toBe('planted');
        expect(r.stats.breaks).toBe(0);
      }
    }
  });
  it('what he cannot see cannot break his guard: a strike out of Phase hurts him from any side, never staggers him; he leaps clear, braced', () => {
    for (const verb of ['heavy', 'attack', 'ability2', 'throw'] as const)
      for (const from of [0, 90, 180]) {
        const w = guarding(3.1);
        manyHearts(w);
        const r = w.r[0];
        w.player.grantAbility?.('phase');
        w.player.grantAbility?.('fire');
        const what = `${verb} from ${from} degrees off his front`;
        until(w, () => stealthOf(w.player).phased === true, 1, () => w.input(['ability3'], ['ability3']));
        // (put there: the way round him is the bench's business; out of the way of his last attack at where he lost the player,
        // for a player who is hit is invisible no longer)
        Object.assign(w.player.pos, { x: r.pos.x + 12, z: r.pos.z });
        w.run(2.4);
        expect(stealthOf(w.player).phased, what).toBe(true);
        const a = r.yaw + (from * Math.PI) / 180;
        const at = verb === 'heavy' || verb === 'attack' ? 1.5 : 4;
        Object.assign(w.player.pos, { x: r.pos.x + Math.sin(a) * at, y: r.pos.y, z: r.pos.z + Math.cos(a) * at });
        const hp = r.hp();
        let n = 0;
        let staggered = false;
        const hit = until(w, () => r.hp() < hp, 2, () => {
          w.setCamera(yawToward(w.player.pos, r.pos));
          return n++ === 1 ? w.input([verb], [verb]) : w.input();
        });
        expect(hit, what).toBe(true);
        expect(r.stats.breaks, what).toBe(0);
        w.run(0.7, undefined, () => {
          if (act(r) === 'stagger') staggered = true;
        });
        expect(staggered, what).toBe(false);
        expect(r.view().stance, what).toBe('planted');
        expect(Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos))), what).toBeLessThan((W.guard.arcDeg * Math.PI) / 180);
      }
  });
  it('LIGHT FEET: between attacks he never stands for long, changes direction, keeps his face to the player', () => {
    let longest = 0;
    let turns = 0;
    let away = 0;
    let steps = 0;
    let hops = 0;
    let path = 0;
    let time = 0;
    for (const id of [50, 57, 64, 71]) {
      const w = mk([ronin(id, P(0, 6))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      w.run(1);
      let still = 0;
      let side = 0;
      let was = false;
      w.run(30, undefined, () => {
        const v = r.view();
        if (act(r) !== 'none' || r.awareness() !== 'alert') return void (still = 0);
        const sp = Math.hypot(r.vel.x, r.vel.z);
        path += sp / 60;
        time += 1 / 60;
        still = sp < 0.4 ? still + 1 / 60 : 0;
        longest = Math.max(longest, still);
        const dx = r.pos.x - w.player.pos.x;
        const dz = r.pos.z - w.player.pos.z;
        const round = Math.sign(dx * r.vel.z - dz * r.vel.x);
        if (sp > 2 && round && round !== side) {
          if (side) turns++;
          side = round;
        }
        steps++;
        if (Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos))) > 0.6) away++;
        if (v.footwork === 'hop' && !was) hops++;
        was = v.footwork === 'hop';
        if (v.footwork === 'hop') expect(v.guard).toBe('deflect');
      });
    }
    console.log(`between attacks: ${(path / time).toFixed(1)} m/s on average, never still for more than ${longest.toFixed(2)} s, ${turns} changes of direction and ${hops} light hops in ${time.toFixed(0)} s; his face off the player in ${((100 * away) / steps).toFixed(0)} % of it`);
    expect(longest).toBeLessThan(0.5);
    expect(turns).toBeGreaterThan(10);
    expect(hops).toBeGreaterThan(4);
    expect(away / steps).toBeLessThan(0.15);
    expect(path / time).toBeGreaterThan(1.8);
  });
  it('he can still be cornered: a player who runs at him reaches him', () => {
    let slowest = 0;
    for (const id of [50, 57, 64, 71, 78]) {
      const w = mk([ronin(id, P(0, 6))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      expect(until(w, () => act(r) === 'spent' || act(r) === 'cutRecover', 20)).toBe(true);
      until(w, () => act(r) === 'none', 5);
      const t = w.sim.time;
      expect(until(w, () => Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z) < 1.9, 6, () => {
        w.setCamera(yawToward(w.player.pos, r.pos));
        return w.input(['forward']);
      })).toBe(true);
      slowest = Math.max(slowest, w.sim.time - t);
    }
    console.log(`run at him: reached within ${slowest.toFixed(1)} s`);
    expect(slowest).toBeLessThan(4);
  });
  it('THE SWORD IS SEEN: he begins a draw only with his whole figure on the player\'s screen, or once the player has looked away for view.unseen s; out of it he works round into it', () => {
    // the player looks away from him and never turns; on a wide screen, and on a phone held upright. First with the unseen draw off: then
    // every one begins on the screen, and he does come round to it
    for (const unseen of [Infinity, UNSEEN]) for (const aspect of [16 / 9, 9 / 19.5]) for (const yaw of [Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const edge = Math.ceil((Math.atan(Math.tan(Math.PI / 6) * aspect) * 180) / Math.PI); // 46 degrees, 15 on the phone
      setUnseen(unseen);
      const w = mk([ronin(50, P(0, 7))], P(0, 0), undefined, false);
      manyHearts(w);
      const r = w.r[0];
      w.setCamera(yaw);
      w.alertAll();
      let was = false;
      let begun = 0;
      let out = 0; // s since he was last on the screen with both shoulders, well inside its edges
      w.run(25, () => Object.assign(w.input(), { aspect, aimDir: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) } }), () => {
        const now = act(r) === 'drawTell';
        const off = (Math.abs(angleDiff(yaw, yawToward(w.player.pos, r.pos))) * 180) / Math.PI;
        if (now && !was) {
          begun++;
          if (off >= edge) expect(out, `begun ${off.toFixed(0)} degrees off the middle of the screen: s out of it before`).toBeGreaterThanOrEqual(unseen - 0.05);
        }
        was = now;
        const d = Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
        out = d > 3 && off < edge - 2 - (Math.atan(W.radius / d) * 180) / Math.PI ? 0 : out + 1 / 60;
      });
      expect(begun, `looking ${((yaw * 180) / Math.PI).toFixed(0)} degrees away, aspect ${aspect.toFixed(2)}: he comes round`).toBeGreaterThan(0);
    }
    // a wall between the camera and him
    const w = mk([ronin(50, P(0, 7))], P(0, 0), flatLevel([solid(box3(-1.2, 0, 3, 1.2, 1.4, 3.3))]));
    w.alertAll();
    let hidden = 0;
    w.run(1.2, undefined, () => {
      if (act(w.r[0]) === 'drawTell' && Math.abs(w.r[0].pos.x) < 0.4) hidden++;
    });
    expect(hidden).toBe(0);
  });
  it("THE CUT'S LINE IS FIXED once he shows it is: he neither turns after a player who circles him nor follows him sideways", () => {
    for (const id of [50, 57, 64]) for (const turn of [3, -3, 6, -6]) {
      const w = mk([ronin(id, P(0, 2))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      expect(until(w, () => act(r) === 'cutTell')).toBe(true);
      let a = yawToward(r.pos, w.player.pos);
      let line: { yaw: number; x: number; z: number } | null = null;
      let struck = false;
      while (act(r) === 'cutTell' || act(r) === 'cut') {
        if (r.view().telegraphCommitted) line ??= { yaw: r.yaw, x: r.pos.x, z: r.pos.z };
        if (line) {
          expect(Math.abs(angleDiff(line.yaw, r.yaw)), 'his yaw').toBeLessThan(0.001);
          const side = (r.pos.x - line.x) * Math.cos(line.yaw) - (r.pos.z - line.z) * Math.sin(line.yaw);
          expect(Math.abs(side), 'm sideways').toBeLessThan(0.01);
        }
        struck ||= act(r) === 'cut';
        // (close to him until the line is fixed, then farther out: that is when he would step after the player)
        a += turn / 60;
        const d = line ? 1.9 : 1.35;
        Object.assign(w.player.pos, { x: r.pos.x + Math.sin(a) * d, z: r.pos.z + Math.cos(a) * d });
        // (the camera where the game has it, behind him: from his own eyes at this distance the hilt is under the picture's edge)
        w.setCamera(yawToward(w.player.pos, r.pos));
        const look = w.input();
        look.cameraPos = { x: w.player.pos.x + Math.sin(a) * 5, y: 2.2, z: w.player.pos.z + Math.cos(a) * 5 };
        look.aimDir = { x: -Math.sin(a), y: 0, z: -Math.cos(a) };
        w.step(look);
      }
      expect(line, 'he showed it').not.toBeNull();
      expect(struck, 'and cut').toBe(true);
    }
  });
  it('publishes the moment his line is fixed (commitAt), and the parry: which side, a new count each time, gone when it is over', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    const r = w.r[0];
    w.alertAll();
    expect(until(w, () => act(r) === 'drawTell')).toBe(true);
    const at = r.view().commitAt!;
    expect(at).toBeCloseTo(W.draw.lockAt / W.draw.tell, 5);
    expect(W.draw.tell - W.draw.lockAt).toBeGreaterThan(0.25); // longer than the lane gave
    while (!r.view().telegraphCommitted) {
      expect(r.view().animProgress).toBeLessThan(at + 0.03);
      w.step();
    }
    expect(r.view().animProgress).toBeGreaterThan(at - 0.03);

    const g = guarding(2);
    manyHearts(g);
    const q = g.r[0];
    const seen: string[] = [];
    let seq = -1;
    // (his left is +x while he faces the player at -z … the player walks round him in the arc)
    for (const off of [-0.7, 0.7, 0]) {
      expect(until(g, () => q.guard() === 'deflect' && act(q) === 'none' && !q.view().parry, 8)).toBe(true);
      const a = q.yaw + off;
      Object.assign(g.player.pos, { x: q.pos.x + Math.sin(a) * 2, z: q.pos.z + Math.cos(a) * 2 });
      strike(g, q, 'swipe');
      const p = q.view().parry!;
      expect(p, `${off}`).toBeDefined();
      expect(p.seq).toBeGreaterThan(seq);
      seq = p.seq;
      seen.push(p.side);
      g.run(W.guard.parry + 0.05);
      expect(q.view().parry).toBeUndefined();
    }
    expect(seen.slice(0, 2)).toEqual(['right', 'left']);
    // a broken guard ends it at once
    expect(until(g, () => q.guard() === 'deflect' && act(q) === 'none', 8)).toBe(true);
    Object.assign(g.player.pos, { x: q.pos.x + Math.sin(q.yaw) * 1.6, z: q.pos.z + Math.cos(q.yaw) * 1.6 });
    strike(g, q, 'swipe');
    expect(q.view().parry).toBeDefined();
    strike(g, q, 'heavy', { heavy: true, pierce: true });
    if (act(q) === 'stagger') expect(q.view().parry).toBeUndefined();
  });
  it('a player who swings at his front with the attack button sees all three parries', () => {
    const w = mk([ronin(50, P(0, 6))], P(0, 0));
    manyHearts(w);
    const r = w.r[0];
    w.alertAll();
    const sides: string[] = [];
    let seq = 0;
    let k = 0;
    w.run(20, () => {
      w.setCamera(yawToward(w.player.pos, r.pos));
      const near = Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z) < 2.2;
      return near && ++k % 14 === 1 ? w.input([], ['attack']) : w.input(near ? [] : ['forward']);
    }, () => {
      const p = r.view().parry;
      if (p && p.seq !== seq) {
        seq = p.seq;
        sides.push(p.side);
      }
    });
    console.log(`parries of a player who only swings: ${sides.join(' ')}`);
    expect(new Set(sides).size).toBe(3);
  });
  describe('the player is berserk: he gives ground and parries (as long as his word is not on the shared list)', () => {
    beforeEach(() => setWord(false));
    const rage = (at: Vec3, level?: Level) => {
      const w = mk([ronin(50, P(0, 0), Math.PI)], at, level);
      w.player.grantAbility?.('berserk');
      const r = w.r[0];
      w.alertAll();
      return { w, r };
    };
    const press = (w: ReturnType<typeof rage>['w']) => {
      let n = 0;
      expect(until(w, () => w.player.view().berserk === true, 2, () => (n++ % 4 === 1 ? w.input(['ability1'], ['ability1']) : w.input()))).toBe(true);
    };
    it('takes back a settle whose line is not fixed, starts nothing while it runs, and warns again 0.5 to 2 s after it', () => {
      const { w, r } = rage(P(0, -7));
      expect(until(w, () => act(r) === 'drawTell', 6)).toBe(true);
      press(w);
      w.run(0.05);
      expect(act(r)).not.toBe('drawTell');
      let steps = 0;
      for (; w.player.view().berserk === true && steps < 420; steps++) {
        expect(act(r).endsWith('Tell'), act(r)).toBe(false);
        w.step();
      }
      expect(steps).toBeGreaterThan(200);
      const t = w.sim.time;
      expect(until(w, () => act(r).endsWith('Tell'), 4)).toBe(true);
      expect(w.sim.time - t).toBeGreaterThanOrEqual(0.49);
      expect(w.sim.time - t).toBeLessThanOrEqual(2);
    });
    it('turns light and heavy blows aside from the front, a new parry each; from behind one hurts in full, breaks nothing, and he leaps clear facing the player', () => {
      const { w, r } = rage(P(0, -3));
      press(w);
      w.run(0.1);
      let seq = -1;
      for (const [kind, o] of [['swipe', {}], ['heavy', { heavy: true, pierce: true }], ['spin', { heavy: true }], ['heavy', { heavy: true, pierce: true }]] as const) {
        expect(until(w, () => r.guard() === 'deflect', 2)).toBe(true);
        Object.assign(w.player.pos, { x: r.pos.x + Math.sin(r.yaw) * 1.6, z: r.pos.z + Math.cos(r.yaw) * 1.6 });
        const hp = r.hp();
        strike(w, r, kind, o);
        expect(r.hp(), kind).toBe(hp);
        expect(r.view().parry!.seq, kind).toBeGreaterThan(seq);
        seq = r.view().parry!.seq;
        w.run(0.1);
      }
      expect(r.stats.breaks).toBe(0);
      expect(until(w, () => act(r) === 'none' && r.view().grounded !== false, 2)).toBe(true);
      Object.assign(w.player.pos, { x: r.pos.x - Math.sin(r.yaw) * 1.4, z: r.pos.z - Math.cos(r.yaw) * 1.4 });
      const hp = r.hp();
      strike(w, r, 'heavy', { heavy: true, pierce: true });
      expect(r.hp()).toBeLessThan(hp);
      expect(act(r)).not.toBe('stagger');
      w.run(0.1);
      expect(Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos)))).toBeLessThan(0.3);
    });
    it('in a corner a heavy breaks through once a Berserk, a spin never', () => {
      const { w, r } = rage(P(-1.6, -1.6), flatLevel([solid(box3(-12, 0, 0.6, 12, 5, 1.4)), solid(box3(0.6, 0, -12, 1.4, 5, 2))]));
      manyHearts(w);
      expect(until(w, () => r.guard() === 'deflect', 3)).toBe(true); // (past his start as he notices the player)
      press(w);
      let hurt = 0;
      let spins = 0;
      let k = 0;
      for (let n = 0; w.player.view().berserk === true && n < 420; n++) {
        w.step();
        // held in the corner: put back whenever he gets out, the player on him
        if (act(r) !== 'none') continue;
        r.pos.x = 0.15;
        r.pos.z = 0.15;
        Object.assign(w.player.pos, { x: -0.9, z: -0.9 });
        if (++k % 12) continue;
        const hp = r.hp();
        const spin = k % 24 !== 0;
        strike(w, r, spin ? 'spin' : 'heavy', { heavy: true, pierce: true });
        if (spin) {
          spins++;
          expect(r.hp(), 'a spin').toBe(hp);
        } else if (r.hp() < hp) hurt++;
      }
      expect(spins).toBeGreaterThan(2);
      expect(hurt).toBe(1);
      expect(r.hp()).toBeGreaterThanOrEqual(r.maxHp() - 40);
    });
  });
  describe('BERSERK, THE SHARED RULE (his word on the list): wary, then away', () => {
    /** Him at the middle, alert, on guard; the player turns berserk when `s.on` says so, and looks at him through a camera 5 m behind. */
    const meet = (at: Vec3, o: { level?: Level; id?: number; extra?: Partial<EnemySpawn>; others?: EnemySpawn[]; word?: boolean } = {}) => {
      setWord(o.word ?? true);
      const w = mk([ronin(o.id ?? 50, P(0, 0), Math.PI, o.extra), ...(o.others ?? [])], at, o.level);
      manyHearts(w);
      const r = w.r[0];
      const s = { on: false };
      const view = w.player.view.bind(w.player);
      w.player.view = () => ({ ...view(), berserk: s.on });
      const look = (down: Action[] = []) => {
        const p = w.player.pos;
        const a = yawToward(p, r.pos);
        w.setCamera(a);
        return Object.assign(w.input(down), { cameraPos: P(p.x - Math.sin(a) * 5, p.z - Math.cos(a) * 5, p.y + 2), fovY: Math.PI / 3, aspect: 16 / 9 });
      };
      r.notice(w.ctx(), { ...w.player.pos }, 'group');
      expect(until(w, () => r.guard() === 'deflect', 3, look)).toBe(true);
      const respect = (r as unknown as { respect: BerserkRespect }).respect;
      const gap = () => Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
      /** The player `m` from him, on the side he faces (`behind`: at his back). */
      const put = (m: number, behind = false) => {
        const k = behind ? -m : m;
        Object.assign(w.player.pos, { x: r.pos.x + Math.sin(r.yaw) * k, z: r.pos.z + Math.cos(r.yaw) * k });
      };
      const off = () => Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos)));
      const tells = () => w.events('enemyTelegraph', (p) => p.enemyId === r.id).map((e) => e.time);
      /** More than half of his health in one light blow at his back. */
      const half = () => {
        put(1.4, true);
        const hp = r.hp();
        strike(w, r, 'swipe', { damage: 56 });
        expect(hp - r.hp()).toBe(56);
      };
      return { w, r, s, look, respect, gap, put, off, tells, half };
    };
    const rage = (f: ReturnType<typeof meet>) => {
      f.s.on = true;
      f.w.step(f.look());
      expect(f.respect.state()).toBe('wary');
    };

    it('WARY: he gives ground with his own evasions, his face to the player, and begins nothing', () => {
      const f = meet(P(0, -3));
      const { w, r } = f;
      rage(f);
      const before = f.tells().length;
      let farthest = 0;
      for (let k = 0; k < 280; k++) {
        if (k % 40 === 0) f.put(2.5);
        w.step(f.look());
        expect(act(r).endsWith('Tell'), act(r)).toBe(false);
        expect(f.off(), `step ${k}`).toBeLessThan(0.5);
        farthest = Math.max(farthest, f.gap());
      }
      expect(farthest).toBeGreaterThan(4.5);
      expect(f.tells().length).toBe(before);
      expect(f.respect.state()).toBe('wary');
    });
    it('WARY: his parry stays as it is today: front blows glance off, one at his back lands and counts toward the half', () => {
      const f = meet(P(0, -3));
      const { w, r } = f;
      rage(f);
      expect(until(w, () => r.guard() === 'deflect' && act(r) === 'none', 2, f.look)).toBe(true);
      f.put(1.6);
      strike(w, r, 'swipe');
      expect(r.hp()).toBe(r.maxHp());
      expect(act(r), 'he parries on the move').toBe('none');
      f.put(1.6);
      strike(w, r, 'heavy', { heavy: true, pierce: true, damage: 22 });
      expect(r.hp(), 'front heavy parried as today').toBe(r.maxHp());
      f.put(1.4, true);
      strike(w, r, 'swipe');
      expect(r.hp()).toBe(r.maxHp() - 10);
      expect(f.respect.cost()).toBe(10);
    });
    it('a warning whose line is not fixed is taken back; one whose line is fixed runs out, and nothing follows it', () => {
      for (const fixed of [false, true]) {
        const f = meet(P(0, -7));
        const { w, r } = f;
        expect(until(w, () => act(r) === 'drawTell' && (!fixed || !!r.debug().lane?.locked), 8, f.look)).toBe(true);
        const before = f.tells().length;
        rage(f);
        if (!fixed) expect(act(r)).not.toBe('drawTell');
        let ran = false;
        w.run(4, () => f.look(), () => void (ran ||= act(r) === 'lunge'));
        expect(ran, fixed ? 'fixed' : 'not fixed').toBe(fixed);
        expect(f.tells().length).toBe(before);
      }
    });
    it('in a battle he gives the turn back with the warning he drops', () => {
      const level: Level = { ...flatLevel(), battles: [{ groupId: 5, gap: 0.4 }] };
      level.spawns = { ...level.spawns, enemies: [ronin(50, P(0, 0))] };
      const f = meet(P(0, -7), { level });
      const { w, r } = f;
      const turn = squadFor(w.sim.physics, 5).turn!;
      expect(until(w, () => act(r) === 'drawTell', 10, f.look)).toBe(true);
      expect(turn.current()).toBe(r.id);
      rage(f);
      expect(turn.current()).toBeNull();
      w.run(2, () => f.look(), () => expect(turn.current()).toBeNull());
      expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
    });

    it('AWAY: more than half of his health gone, he is off to 9 m, and off again each time the player is within 5 m, his face to him', () => {
      const f = meet(P(0, -3));
      const { w, r } = f;
      rage(f);
      f.half();
      let quick = 0;
      const each = () => {
        if (++quick > 40) expect(f.off(), act(r)).toBeLessThan(0.6);
        expect(act(r).endsWith('Tell')).toBe(false);
      };
      const out = () => {
        for (let k = 0; k < 150 && f.gap() < BERSERK_RESPECT.keep; k++) {
          w.step(f.look());
          each();
        }
        expect(f.gap()).toBeGreaterThanOrEqual(BERSERK_RESPECT.keep);
        expect(f.respect.state()).toBe('away');
        expect(until(w, () => act(r) === 'none', 1, f.look)).toBe(true);
        w.run(0.1, () => f.look()); // (he has landed, and sees that he is far enough)
      };
      out();
      expect(r.stats.breakAways).toBeGreaterThan(0);
      for (let n = 0; n < 3; n++) {
        const leaps = r.stats.breakAways;
        f.put(7); // (not near enough yet)
        for (let k = 0; k < 10; k++) {
          w.step(f.look());
          each();
        }
        expect(r.stats.breakAways, 'at 7 m').toBe(leaps);
        f.put(4.5);
        out();
        expect(r.stats.breakAways, 'at 4.5 m').toBeGreaterThan(leaps);
      }
      expect(r.hp(), 'nothing heals him').toBe(r.maxHp() - 56);
    });
    it('AWAY: he does not leap behind cover: a player who looks at him has him out of the picture for 1 s at most', () => {
      // (`half` puts the player at his back, so the straight way out is toward -z: the pillar stands before the place he would land)
      const f = meet(P(0, -3), { level: flatLevel([solid(box3(-1, 0, -6, 1, 5, -5))]) });
      const { w, r } = f;
      rage(f);
      f.half();
      let hid = 0;
      let longest = 0;
      let last = f.look();
      w.run(4, () => (last = f.look()), () => {
        hid = w.sim.physics.lineOfSight(last.cameraPos, P(r.pos.x, r.pos.z, r.pos.y + 1.2)) ? 0 : hid + 1 / 60;
        longest = Math.max(longest, hid);
      });
      expect(r.stats.breakAways).toBeGreaterThan(0);
      expect(f.gap()).toBeGreaterThan(W.respect.near);
      expect(longest).toBeLessThanOrEqual(BERSERK_RESPECT.unseen + 1e-6);
    });
    it('AWAY: from a player who turns his back on him he comes round into the picture again by himself', () => {
      // (9 m behind that back, and 4 m behind the camera, no leap of his ends in the picture: NOT within 1 s. That bar is for a player who looks for him)
      const f = meet(P(0, -3));
      const { w, r } = f;
      rage(f);
      f.half();
      w.run(2, () => f.look());
      const turned = w.camera() + Math.PI;
      let hid = 0;
      let longest = 0;
      for (let k = 0; k < 240; k++) {
        const p = w.player.pos;
        w.setCamera(turned);
        w.step(Object.assign(w.input(), { aimDir: { x: Math.sin(turned), y: -1e-6, z: Math.cos(turned) }, cameraPos: P(p.x - Math.sin(turned) * 5, p.z - Math.cos(turned) * 5, 2), fovY: Math.PI / 3, aspect: 16 / 9 }));
        const c = P(p.x - Math.sin(turned) * 5, p.z - Math.cos(turned) * 5);
        const depth = (r.pos.x - c.x) * Math.sin(turned) + (r.pos.z - c.z) * Math.cos(turned);
        const side = Math.abs((r.pos.x - c.x) * Math.cos(turned) - (r.pos.z - c.z) * Math.sin(turned));
        hid = depth > 0 && side <= depth * Math.tan(Math.PI / 6) * (16 / 9) ? 0 : hid + 1 / 60;
        longest = Math.max(longest, hid);
      }
      console.log(`a player who turns his back on him: ${longest.toFixed(2)} s until he is in the picture`);
      expect(longest).toBeLessThanOrEqual(3);
    });
    it('AWAY: chased for a whole Berserk he never leaves his ground nor enters deep water', () => {
      const ground = [box3(-9, -1, -9, 9, 4, 9)];
      const level = flatLevel([], [zone('deepWater', box3(4, -3, -9, 9, 0.5, 9))]);
      for (const id of [50, 57, 64]) {
        const f = meet(P(0, -3), { level, id, extra: { ground } });
        const { w, r } = f;
        rage(f);
        f.half();
        w.run(4.5, () => f.look(['forward']), () => {
          expect(r.pos.x, 'the water').toBeLessThanOrEqual(4);
          expect(r.pos.x).toBeGreaterThanOrEqual(-9);
          expect(Math.abs(r.pos.z)).toBeLessThanOrEqual(9);
        });
        expect(r.stats.breakAways, `${id}`).toBeGreaterThan(0);
      }
    });
    it('AWAY: he leads the player nowhere within 24 m of the post of another group', () => {
      const red: EnemySpawn = { id: 60, kind: 'ninja', class: 'blade', pos: P(0, -34), yaw: Math.PI, groupId: 6 }; // (on his straight way out, see `half`)
      const level = flatLevel();
      level.spawns = { ...level.spawns, enemies: [red] };
      const f = meet(P(0, -3), { level, others: [red] });
      const { w, r } = f;
      rage(f);
      f.half();
      let nearest = Infinity;
      w.run(4.5, () => f.look(['forward']), () => void (nearest = Math.min(nearest, Math.hypot(r.pos.x, r.pos.z + 34))));
      expect(r.stats.breakAways).toBeGreaterThan(0);
      expect(nearest).toBeGreaterThanOrEqual(W.respect.others - 0.3);
    });
    it('AWAY, and no way out: he stands on his ground, guards as he can, and blows land', () => {
      const ground = [box3(-1.6, -1, -2, 1.6, 4, 1.6)];
      const f = meet(P(0, -1.8), { extra: { ground } });
      const { w, r } = f;
      rage(f);
      f.half();
      Object.assign(w.player.pos, { x: 0, z: -1.8 });
      expect(until(w, () => f.respect.state() === 'away' && act(r) === 'none' && r.guard() === 'deflect' && f.off() < 0.3, 2, f.look)).toBe(true);
      w.run(0.5, () => f.look());
      expect(r.stats.breakAways).toBe(0);
      expect(Math.abs(r.pos.x)).toBeLessThanOrEqual(1.6);
      expect(r.pos.z).toBeLessThanOrEqual(1.6);
      const hp = r.hp();
      f.put(1.5);
      strike(w, r, 'swipe');
      expect(r.hp(), 'a light one').toBe(hp);
      strike(w, r, 'heavy', { heavy: true, pierce: true, damage: 22 });
      expect(r.hp(), 'a heavy one').toBeLessThan(hp);
    });

    it('BERSERK ENDS: nothing of his begins for 0.5 s, whatever hurries him, then he fights on with the health he has', () => {
      for (const id of [50, 57, 64, 71])
        for (const [name, hurry] of [['left alone', false], ['two light blows at his guard', true]] as const) {
          const f = meet(P(0, -3), { id });
          const { w, r } = f;
          rage(f);
          w.run(1.5, () => f.look());
          const hp = r.hp();
          f.s.on = false;
          const end = w.sim.time; // (the step on which he first sees that it is over)
          const n = f.tells().length;
          w.step(f.look());
          expect(f.respect.state()).toBe('none');
          if (hurry) {
            f.put(1.8);
            for (let k = 0; k < 2; k++) strike(w, r, 'swipe');
          }
          expect(until(w, () => f.tells().length > n, 8, f.look), `${id}, ${name}: he goes on`).toBe(true);
          expect(f.tells()[n] - end, `${id}, ${name}`).toBeGreaterThanOrEqual(W.respect.after - 1e-6);
          expect(r.hp()).toBeLessThanOrEqual(hp);
        }
    });

    // THE CONTROL. Without his word none of the rule's code runs at all; and the print of these fights is to be the same with main's own
    // wanderer.ts: `git checkout origin/main -- src/mechanics/wanderer/wanderer.ts`, run this row, compare the line it logs
    it('CONTROL: without his word none of it is ever asked, and a fight with Berserk is the old one, step for step', () => {
      const proto = WandererActor.prototype as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>;
      const rule = BerserkRespect.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
      const names = ['watchRespect', 'inFrameNow', 'yieldGround', 'backStep', 'breakAway', 'nearStrangers'];
      const own = names.map((n) => proto[n]);
      const step = rule.step;
      let calls = 0;
      names.forEach((n, k) => {
        const f = own[k];
        if (f) proto[n] = function (this: unknown, ...a: unknown[]) { calls++; return f.apply(this, a); };
      });
      rule.step = function (this: unknown, ...a: unknown[]) { calls++; return step.apply(this, a); };
      const fights = (word: boolean) => {
        let print = 2166136261;
        for (const id of [50, 57, 64]) {
          const f = meet(P(0, -5), { id, word });
          const { w, r } = f;
          for (let k = 0; k < 1500; k++) {
            f.s.on = k >= 240 && k < 540; // (5 s of it, the player on him with both buttons all the while)
            const i = f.look(f.gap() > 1.6 ? ['forward'] : []);
            const press = k % 36 ? 'attack' : 'heavy';
            if (k % 12 === 0) i.pressed[press] = i.down[press] = true;
            w.step(i);
            for (const c of `${r.pos.x} ${r.pos.y} ${r.pos.z} ${r.yaw} ${act(r)} ${r.hp()} ${r.guard()};`) print = Math.imul(print ^ c.charCodeAt(0), 16777619) >>> 0;
          }
        }
        return print.toString(16);
      };
      try {
        const old = fights(false);
        console.log(`RONIN CONTROL, his word not on the list: ${old}`);
        expect(calls).toBe(0);
        expect(fights(false), 'the same fights again').toBe(old);
        if (own[0]) {
          expect(fights(true), 'with his word').not.toBe(old); // (this print does see the rule)
          expect(calls).toBeGreaterThan(0);
        }
      } finally {
        names.forEach((n, k) => {
          if (own[k]) proto[n] = own[k];
        });
        rule.step = step;
      }
    });
  });
  it('unaware: he can be assassinated, and his guard is down', () => {
    const w = mk([ronin(50, P(0, 20), 0)], P(0, 0));
    w.run(0.5);
    const r = w.r[0];
    expect(r.awareness()).toBe('unaware');
    expect(r.guard()).toBe('open');
    expect(strike(w, r, 'assassination')).toMatchObject({ applied: true, killed: true });
    expect(r.view().anim).toBe('assassinated');
  });
  it('loses the player, walks home and sleeps there', () => {
    const w = mk([ronin(50, P(0, 12))], P(0, 0), flatLevel([solid(box3(-30, 0, -14, 30, 6, -12))]));
    const r = w.r[0];
    w.alertAll();
    w.run(2);
    expect(r.awareness()).toBe('alert');
    w.player.pos.z = -60;
    expect(until(w, () => r.awareness() === 'unaware' && r.atRest(), 40)).toBe(true);
    expect(Math.hypot(r.pos.x, r.pos.z - 12)).toBeLessThan(0.5);
    expect(r.canSleep(w.ctx())).toBe(true);
  });
  it('refuses a second live actor under his id', () => {
    const w = mk([ronin(50, P(0, 20))], P(0, 0));
    w.step();
    w.sim.add(new WandererActor(ronin(50, P(5, 20)), { shuriken: w.kit.shuriken }));
    expect(() => w.step()).toThrow(/second live actor/);
  });
  it('FLUID: his path bends, it never snaps: at a walk its direction turns by no more than 230 degrees a second', () => {
    let sharp = 0;
    let steps = 0;
    let slow = 0;
    let backs = 0; // the other way round, within one walk
    for (const id of [50, 57, 64, 71]) {
      const w = mk([ronin(id, P(0, 6))], P(0, 0));
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      w.run(1);
      let was: number | null = null;
      let since = 0;
      let way = 0;
      w.run(30, undefined, () => {
        const sp = Math.hypot(r.vel.x, r.vel.z);
        since = act(r) === 'none' && r.view().footwork !== 'hop' ? since + 1 : 0;
        if (since < 20) return void ((was = null), (way = 0)); // (getting under way after an attack or a hop)
        steps++;
        const about = ((r.pos.x - w.player.pos.x) * r.vel.z - (r.pos.z - w.player.pos.z) * r.vel.x) / Math.max(1, Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z));
        const round = Math.sign(about);
        if (Math.abs(about) > 1.2 && round !== way) {
          if (way) backs++;
          way = round;
        }
        if (sp < 1.5) return void (slow++, (was = null));
        const h = Math.atan2(r.vel.x, r.vel.z);
        if (was !== null && Math.abs(angleDiff(was, h)) * 60 > (230 * Math.PI) / 180) sharp++;
        was = h;
      });
    }
    console.log(`his walk: ${steps} steps, ${sharp} sharper than 230 degrees a second, ${slow} slower than 1.5 m/s; the other way round once in ${(steps / 60 / Math.max(1, backs)).toFixed(1)} s of walking`);
    expect(steps).toBeGreaterThan(1000);
    expect(sharp / steps).toBeLessThan(0.01);
    expect(slow / steps).toBeLessThan(0.03);
    expect(steps / 60 / Math.max(1, backs)).toBeGreaterThan(2.5);
  });
  describe('THE CHASE: a player who runs away', () => {
    const FAR = P(0, 0);
    /** The player runs straight off with the camera ahead of him; the ronin `gap` m behind. `steer` (asked before every step) may
     *  give him another look and other keys; `prepare` gets the ronin before the first step. */
    const flee = (id: number, gap: number, keys: string[], o: { wide?: boolean; level?: Level; heading?: number; others?: EnemySpawn[]; seconds?: number; each?: (w: World, r: WandererActor, i: ReturnType<World['input']>) => void; until?: (r: WandererActor, w: World) => boolean; steer?: (w: World, r: WandererActor) => { yaw: number; keys: string[] }; prepare?: (r: WandererActor) => void; /** seen through the game's own chase camera, behind and above him */ game?: boolean; /** his screen, width / height */ aspect?: number } = {}) => {
      const h = o.heading ?? 0;
      const from = o.wide ? P(-Math.sin(h) * 45, -Math.cos(h) * 45) : FAR;
      const post = ronin(id, P(from.x - Math.sin(h) * gap, from.z - Math.cos(h) * gap), h);
      const w = mk([o.wide ? ({ ...post, ground: [box3(-79, -1, -79, 79, 5, 79)] } as EnemySpawn) : post, ...(o.others ?? [])], from, o.level, false);
      manyHearts(w);
      const r = w.r[0];
      w.setCamera(h);
      o.prepare?.(r);
      const eye = o.game ? new GameEye(w.sim.physics, w.player, h) : null;
      r.notice(w.ctx(), { ...w.player.pos }, 'group');
      const n = Math.round((o.seconds ?? 8) * 60);
      for (let k = 0; k < n; k++) {
        const now = o.steer?.(w, r) ?? { yaw: h, keys };
        w.setCamera(now.yaw);
        const look = w.input(now.keys as never);
        look.cameraYaw = now.yaw;
        look.aimDir = { x: Math.sin(now.yaw), y: 0, z: Math.cos(now.yaw) };
        const i = eye ? eye.see(look) : look;
        if (o.aspect) i.aspect = o.aspect;
        w.step(i);
        o.each?.(w, r, i);
        if (o.until?.(r, w)) break;
      }
      return { w, r };
    };
    const gapOf = (w: World, r: WandererActor) => Math.hypot(r.pos.x - w.player.pos.x, r.pos.z - w.player.pos.z);
    it('one who runs is overtaken at the side, cut off, and shown the full sign before anything can hit him: 20 of 20', () => {
      let slowest = 0;
      let nearest = Infinity;
      let cut = 0;
      let hits = 0;
      const signs: number[] = [];
      for (let s = 0; s < 20; s++) {
        let sign = 0;
        let caught = NaN;
        let front = false;
        let hurt = 0;
        const { w } = flee(50 + s * 7, 15, ['forward'], { wide: true, heading: (s / 20) * Math.PI * 2, seconds: 11, each: (w, r) => {
          const d = gapOf(w, r);
          const p = w.player;
          if (Number.isNaN(caught) && d <= W.draw.maxRange) caught = w.sim.time;
          const f = { x: Math.sin(w.camera()), z: Math.cos(w.camera()) };
          const along = (r.pos.x - p.pos.x) * f.x + (r.pos.z - p.pos.z) * f.z;
          if (r.view().anim === 'sprint' || r.view().anim === 'skid') nearest = Math.min(nearest, d);
          if (along > 5) front = true;
          if (act(r) === 'drawTell' || act(r) === 'cutTell') {
            const b = Math.abs(angleDiff(w.camera(), yawToward(p.pos, r.pos)));
            sign = b < (46 * Math.PI) / 180 ? sign + 1 / 60 : 0;
          } else if (act(r) !== 'lunge' && act(r) !== 'cut') sign = 0;
          const n = hurts(w).filter((e) => e.p.kind === 'enemyRush').length;
          if (n > hurt) {
            hurt = n;
            hits++;
            signs.push(sign);
          }
        } });
        expect(caught, `seed ${s}: within his reach`).not.toBeNaN();
        slowest = Math.max(slowest, caught);
        if (front) cut++;
        expect(w.player.alive()).toBe(true);
      }
      console.log(`a player who runs, 15 m ahead: within his reach after ${slowest.toFixed(1)} s at the slowest, cut off in ${cut} of 20, passed no nearer than ${nearest.toFixed(1)} m; ${hits} slashes landed, the sign in view at least ${Math.min(...signs, 9).toFixed(2)} s before`);
      expect(slowest).toBeLessThan(5);
      expect(cut).toBe(20);
      expect(nearest).toBeGreaterThanOrEqual(1.5);
      for (const t of signs) expect(t).toBeGreaterThanOrEqual(0.75);
    });
    it('within his 30 m he stays at the heels of a player who runs, never gives up early, and is on him when he turns: 12 of 12', () => {
      let latest = 0;
      let gapAtTurn = 0;
      for (let s = 0; s < 12; s++) {
        const h = (s / 12) * Math.PI * 2;
        const { w, r } = flee(50 + s * 7, 8, ['forward'], { heading: h, seconds: 2.6, each: (w, r) => {
          if (r.view().anim === 'sprint') expect(gapOf(w, r)).toBeGreaterThan(1.5);
        } });
        expect(r.stats.chases, `seed ${s}: he set off`).toBeGreaterThan(0);
        gapAtTurn = Math.max(gapAtTurn, gapOf(w, r));
        const t = w.sim.time;
        const back = until(w, () => act(r).endsWith('Tell') && Math.abs(angleDiff(w.camera(), yawToward(w.player.pos, r.pos))) < 0.8, 4, () => {
          w.setCamera(yawToward(w.player.pos, r.pos));
          const a = w.camera();
          return Object.assign(w.input(), { aimDir: { x: Math.sin(a), y: 0, z: Math.cos(a) } });
        });
        expect(back, `seed ${s}: his sign after the player turned`).toBe(true);
        latest = Math.max(latest, w.sim.time - t);
      }
      console.log(`at his heels: ${gapAtTurn.toFixed(1)} m behind at most when the player turns, the next sign ${latest.toFixed(1)} s later at the latest`);
      expect(gapAtTurn).toBeLessThan(9);
      expect(latest).toBeLessThan(2);
    });
    /** What of him the player's screen shows on this step: written apart from his own `wholeInView`, so that it can catch an error in it.
     *  `upper` = chest and head alone: a level look from 1.6 m up has his feet under its lower edge nearer than 2.6 m. */
    const onScreen = (w: World, at: Vec3, i: ReturnType<World['input']>) => {
      const shows = (h: number) => pointShows(w, i, { x: at.x, y: at.y + h, z: at.z });
      const upper = shows(1.2) && shows(1.85);
      return { upper, whole: upper && shows(0.1) }; // (0.1: a ray to the sole itself ends in the ground)
    };
    /** Where a point lies for the player's camera (m ahead of it, aside, up or down), and half his picture's height as a tangent. */
    const place = (w: World, i: ReturnType<World['input']>, q: Vec3) => {
      const c = i.cameraPos;
      const p = w.player.pos;
      const eye = Math.hypot(c.x, c.y, c.z) > 1e-6 ? c : { x: p.x, y: p.y + 1.6, z: p.z };
      const yaw = Math.atan2(i.aimDir.x, i.aimDir.z);
      const pitch = Math.atan2(i.aimDir.y, Math.hypot(i.aimDir.x, i.aimDir.z));
      const flat = Math.hypot(q.x - eye.x, q.z - eye.z);
      const off = angleDiff(yaw, yawToward(eye, q));
      const ahead = flat * Math.cos(off);
      return {
        eye,
        tan: Math.tan(Math.PI / 6), // half of 60 degrees
        depth: ahead * Math.cos(pitch) + (q.y - eye.y) * Math.sin(pitch),
        side: Math.abs(flat * Math.sin(off)),
        up: Math.abs((q.y - eye.y) * Math.cos(pitch) - ahead * Math.sin(pitch)),
      };
    };
    const pointShows = (w: World, i: ReturnType<World['input']>, q: Vec3) => {
      const v = place(w, i, q);
      return v.depth > 0 && v.side <= v.depth * v.tan * (i.aspect ?? 16 / 9) && v.up <= v.depth * v.tan && w.sim.physics.lineOfSight(v.eye, q);
    };
    /** Out of the picture, where the HUD's arrow is up: his chest is outside it by 3 % at least. */
    const offScreen = (w: World, at: Vec3, i: ReturnType<World['input']>) => {
      const v = place(w, i, { x: at.x, y: at.y + 1.2, z: at.z });
      const t = v.depth * v.tan * 1.0299; // (a hair under his own 1.03, for rounding)
      return v.depth <= 0 || v.side > t * (i.aspect ?? 16 / 9) || v.up > t;
    };
    /** The points of him that warn (tuning.ts, view.pose) `t` s into the tell, for a man at `at` who faces `yaw`. His right is (-cos, sin). */
    const cuePoints = (kind: 'draw' | 'cut', at: Vec3, yaw: number, t: number, part: 'body' | 'sword' = 'sword', stance: 'open' | 'planted' = 'open'): Vec3[] => {
      const keys: readonly { t: number; at: readonly (readonly number[])[] }[] = W.view.pose[stance][kind][part];
      const before = keys.filter((q) => q.t <= t).pop() ?? keys[0];
      const after = keys.find((q) => q.t > t) ?? before;
      const k = after.t > before.t ? (t - before.t) / (after.t - before.t) : 0;
      return before.at.map((q, n) => {
        const [ahead, right, up] = q.map((v, c) => v * (1 - k) + after.at[n][c] * k);
        return { x: at.x + Math.sin(yaw) * ahead - Math.cos(yaw) * right, y: at.y + up, z: at.z + Math.cos(yaw) * ahead + Math.sin(yaw) * right };
      });
    };
    /** Nothing covers any of these points (whether they are in the picture is not asked). */
    const uncovered = (w: World, i: ReturnType<World['input']>, points: Vec3[]) => points.every((q) => w.sim.physics.lineOfSight(place(w, i, q).eye, q));
    /** How he stands: his action, place, facing, and the pose Characters draw (planted: braced, his guard up). */
    type Stand = { a: string; at: Vec3; yaw: number; stance: 'open' | 'planted' };
    const standOf = (r: WandererActor): Stand => ({ a: act(r), at: { ...r.pos }, yaw: r.yaw, stance: r.guard() === 'deflect' && r.view().stance === 'planted' ? 'planted' : 'open' });
    /** THE THREE SIGNS of his attack, `t` s into its tell, for one who stands as `s`: he himself can be read, the arrow, the mark. Only the mark is his own word. */
    const signs = (w: World, i: ReturnType<World['input']>, r: WandererActor, t: number, s: Stand = standOf(r)) => {
      const run = s.a === 'lunge' || s.a === 'cut'; // (as his tell ended, the blade out: crown and chest alone)
      const kind = s.a === 'cutTell' || s.a === 'cut' ? 'cut' : 'draw';
      const points = (part: 'body' | 'sword') =>
        cuePoints(kind, s.at, s.yaw, run ? W[kind].tell : t, part, s.stance).map((q) => {
          // (a point inside a wall beside him is looked for where it meets the wall)
          const wall = w.sim.physics.raycast(P(s.at.x, s.at.z, q.y), q);
          const k = wall ? Math.max(0, wall.t - 0.05) : 1;
          return P(s.at.x + (q.x - s.at.x) * k, s.at.z + (q.z - s.at.z) * k, q.y);
        });
      const self = points('body').every((q) => pointShows(w, i, q)) && (run || uncovered(w, i, points('sword')));
      return { self, arrow: offScreen(w, s.at, i), mark: r.view().signHidden === true };
    };
    /** THE WATCHER, called after every step with that step's input. `bad`: steps of a tell, or of its lunge or swing while the player is ahead of him and not
     *  hit, with none of the three signs as he stands AFTER the step, but for view.blink s after he himself was there. `stray`: steps with the mark up in no attack. Of the attack under way (or the last one):
     *  `told` = s of its tell with a sign, `unmarked` the same with the mark not read, `unarrowed` with the arrow not read; `marks` = steps with the mark.
     *  `now`: the signs of this step; `up`: the mark is up. */
    const watcher = (w: World, r: WandererActor) => {
      const o = { bad: [] as string[], stray: 0, told: 0, unmarked: 0, unarrowed: 0, marks: 0, up: false, now: null as ReturnType<typeof signs> | null };
      const tell = (a: string) => a === 'drawTell' || a === 'cutTell';
      let before = standOf(r);
      let going = false;
      let t = 0; // s into the tell
      let bare = 0; // s without a sign in this warning, after he himself was there; Infinity: it was the arrow or the mark that was there last
      let spent = 0; // the same, kept while another sign is there: it is forgiven once a warning
      let log = w.log.length;
      let hit = false; // this attack has hit the player
      const out = (a: string) => a === 'lunge' || a === 'cut';
      const step = (i: ReturnType<World['input']>) => {
        const now = standOf(r);
        if (w.log.slice(log).some((e) => e.type === 'hit' && e.p.targetId === w.player.id && e.p.attackerId === r.id)) hit = true;
        log = w.log.length;
        o.now = null;
        o.up = r.view().signHidden === true;
        if (o.up && !tell(now.a) && !out(now.a)) o.stray++;
        if (tell(now.a) && now.a !== before.a) {
          going = true;
          hit = false;
          t = o.told = o.unmarked = o.unarrowed = o.marks = spent = 0;
          const s = signs(w, i, r, 0, now);
          bare = s.self ? 0 : Infinity;
          // (the picture on which it begins counts as well)
          if (s.self || s.arrow || s.mark) o.told = 1 / 60;
          if (s.self || s.arrow) o.unmarked = 1 / 60;
          if (s.self || s.mark) o.unarrowed = 1 / 60;
          if (!s.self && !s.arrow && !s.mark) o.bad.push(`${w.sim.time.toFixed(2)} s: nothing to see as it begins, ${now.a}, ${gapOf(w, r).toFixed(1)} m off`);
        } else if (going) {
          const inTell = tell(before.a);
          const ahead = (w.player.pos.x - now.at.x) * Math.sin(now.yaw) + (w.player.pos.z - now.at.z) * Math.cos(now.yaw);
          if (now.a !== before.a && !(inTell && out(now.a))) going = false;
          else if (out(now.a) && (hit || (now.a === 'lunge' && ahead <= 0))) t += 1 / 60;
          else {
            t += 1 / 60;
            const s = signs(w, i, r, t, now);
            const any = s.self || s.arrow || s.mark;
            if (any) bare = s.self ? spent : Infinity;
            else if ((bare += 1 / 60, (spent += 1 / 60), bare) > W.view.blink + 1e-6) o.bad.push(`${w.sim.time.toFixed(2)} s: nothing to see ${t.toFixed(2)} s into it, ${now.a}, ${gapOf(w, r).toFixed(1)} m off`);
            const counts = inTell && now.a !== 'cut';
            if (counts && any) o.told += 1 / 60;
            if (counts && (s.self || s.arrow)) o.unmarked += 1 / 60;
            if (counts && (s.self || s.mark)) o.unarrowed += 1 / 60;
            if (s.mark) o.marks++;
            o.now = s;
          }
        }
        before = now;
      };
      return Object.assign(o, { step });
    };
    /** THE RUNNERS who turn to face him at the worst moments: 40, or 20 when the view BREAKS after a tell has begun (`breaks`): the
     *  camera swings 120 degrees away, or a trunk stands between it and him, for a third of a second. There, and in a draw BEGUN UNSEEN
     *  (view.unseen: he has stopped and still looks ahead), the sign is the time of the tell with any of the three (`watcher`), else the unbroken
     *  stretch before the strike with him whole in view. `early`: the camera swings within the first 0.1 s of the tell. */
    const CASES = ['turns at any time', 'turns when he is level', 'turns as he brakes', 'stops, turns 1.5 s later'] as const;
    const NEED = { enemyRush: 0.75, enemySlash: 0.45 } as const;
    type Blow = keyof typeof NEED;
    const play = (name: string, blind: boolean, o: { aspect?: number; breaks?: 'camera' | 'trunk'; early?: boolean } = {}) => {
      const runs = o.breaks ? 20 : 40;
      const landed: { kind: Blow; sign: number; unmarked: number; unarrowed: number; upper: number; line: string }[] = [];
      const bad: string[] = []; // steps with nothing to see
      const missed: string[] = [];
      let shurikens = 0;
      for (let n = 0; n < runs; n++) {
        const how = CASES[n % 4];
        const rng = new Rng(7001 + n * 13);
        const heading = rng.range(0, Math.PI * 2);
        const gap = rng.range(8, 15);
        const at = 1 + (5 * (Math.floor(n / 4) + rng.next())) / (runs / 4); // 1 to 6 s, one in each half second (of 40 runs)
        let stopped = NaN;
        let turned = NaN;
        let was = '';
        let sign = 0;
        let upper = 0;
        let began = '';
        let struckFrom = '';
        let seen = 0;
        // the break: when in the tell it comes, which way the camera swings, and the tell it belongs to
        const part = o.breaks ? rng.next() : 0;
        const swing = (n % 2 ? 1 : -1) * ((120 * Math.PI) / 180);
        let tellAt = NaN;
        let lens = P(0, 0);
        let trunkUp = false;
        const eyes: ReturnType<typeof watcher>[] = [];
        let arrow = false; // this tell began unseen
        let unseenDraws = 0;
        const broken = (w: World, r: WandererActor) => {
          const a = act(r);
          if (!o.breaks || (a !== 'drawTell' && a !== 'cutTell')) return false;
          // (the trunk only before a draw: at the cut there is no room for one between the two. By turns it is gone before he fixes
          // his line, stands in the lane as he does (he calls the draw off), or comes after it; never as he runs)
          if (o.breaks === 'trunk' && a !== 'drawTell') return false;
          const from = o.early ? part * 0.1 : o.breaks === 'trunk' ? [part * 0.14, 0.15 + part * 0.3, 0.5 + part * 0.04][n % 3] : part * ((a === 'drawTell' ? W.draw.tell : W.cut.tell) - 1 / 3);
          const since = w.sim.time - tellAt;
          return since >= from - 1e-9 && since < from + 1 / 3 - 1e-9;
        };
        const side = (w: World, r: WandererActor, yaw: number) => {
          const off = (angleDiff(yaw, yawToward(w.player.pos, r.pos)) * 180) / Math.PI;
          return `${Math.abs(off) < 45 ? 'in front' : Math.abs(off) > 135 ? 'behind' : off > 0 ? 'left' : 'right'} at ${gapOf(w, r).toFixed(1)} m`;
        };
        flee(50 + n * 7, gap, ['forward'], {
          wide: true, game: true, heading, seconds: 20, aspect: o.aspect,
          prepare: (r) => {
            if (blind) Object.assign(r, { wholeInView: () => true });
          },
          steer: (w, r) => {
            const t = w.sim.time;
            if (Number.isNaN(stopped)) {
              const along = (r.pos.x - w.player.pos.x) * Math.sin(heading) + (r.pos.z - w.player.pos.z) * Math.cos(heading);
              if (how === 'turns when he is level' ? along >= 0 : how === 'turns as he brakes' ? act(r) === 'brake' : t >= at) stopped = t;
            }
            if (Number.isNaN(turned) && t - stopped >= (how === 'stops, turns 1.5 s later' ? 1.5 : 0) - 1e-9) turned = t;
            const away = broken(w, r);
            if (o.breaks === 'trunk' && away !== trunkUp) {
              trunkUp = away;
              // half way from him to the player, on the line to the camera
              const to = yawToward(r.pos, lens);
              const x = r.pos.x + (Math.sin(to) * gapOf(w, r)) / 2;
              const z = r.pos.z + (Math.cos(to) * gapOf(w, r)) / 2;
              w.sim.physics.setDynamicSolids(away ? [solid(box3(x - 0.3, 0, z - 0.3, x + 0.3, 6, z + 0.3), 'wood')] : []);
            }
            const yaw = Number.isNaN(turned) ? heading : yawToward(w.player.pos, r.pos);
            return { yaw: away && o.breaks === 'camera' ? yaw + swing : yaw, keys: Number.isNaN(stopped) ? ['forward'] : [] };
          },
          each: (w, r, i) => {
            const a = act(r);
            lens = i.cameraPos;
            const eye = (eyes[0] ??= watcher(w, r));
            eye.step(i);
            if (a === 'drawTell' || a === 'cutTell') {
              const yaw = Math.atan2(i.aimDir.x, i.aimDir.z);
              if (a !== was) {
                sign = upper = 0;
                arrow = r.stats.unseenDraws > unseenDraws;
                unseenDraws = r.stats.unseenDraws;
                tellAt = w.sim.time;
                began = side(w, r, yaw);
              }
              const v = onScreen(w, r.pos, i);
              sign = v.whole ? sign + 1 / 60 : 0;
              upper = v.upper ? upper + 1 / 60 : 0;
              struckFrom = side(w, r, yaw);
            }
            was = a; // (the counts stand still from the strike's first step to the next tell)
            for (const e of w.log.slice(seen)) {
              if (e.type !== 'hit' || e.p.targetId !== w.player.id || e.p.attackerId !== r.id) continue;
              const kind = e.p.kind as HitKind;
              if (kind === 'enemyRush' || kind === 'enemySlash') landed.push({ kind, sign: o.breaks || arrow ? eye.told : sign, unmarked: eye.unmarked, unarrowed: eye.unarrowed, upper, line: `run ${n} (${how}) ${kind}: ${o.breaks || arrow ? `the player had ${eye.told.toFixed(2)} s of it${arrow ? ', begun unseen' : ''}; ` : ''}whole in view ${sign.toFixed(2)} s before the strike, chest and head ${upper.toFixed(2)} s; tell begun ${began}, struck from ${struckFrom}` });
              else shurikens++;
            }
            seen = w.log.length;
          },
          // (a moment that has not come after 12 s never will: the ground ends)
          until: (_r, w) => w.sim.time - turned >= 6 || (Number.isNaN(stopped) && w.sim.time > 12),
        });
        if (Number.isNaN(turned)) missed.push(`run ${n} (${how})`);
        bad.push(...eyes.flatMap((e) => e.bad.map((b) => `run ${n} (${how}), ${b}`)));
      }
      const short = landed.filter((x) => x.sign < NEED[x.kind] - 1e-6);
      const of = (kind: Blow) => {
        const q = landed.filter((x) => x.kind === kind);
        return `${kind} ${q.length}${q.length ? ` (shortest sign ${Math.min(...q.map((x) => x.sign)).toFixed(2)} s)` : ''}`;
      };
      console.log(`${name}: ${landed.length} hits, ${of('enemyRush')}, ${of('enemySlash')}, and ${shurikens} shurikens; ${short.length} without the sign (${short.filter((x) => x.kind === 'enemyRush').length} slashes, ${short.filter((x) => x.kind === 'enemySlash').length} cuts; in ${short.filter((x) => x.upper >= NEED[x.kind] - 1e-6).length} only his feet were off the screen)${missed.length ? `; the moment never came in ${missed.join(', ')}` : ''}`);
      const without = (sign: 'unmarked' | 'unarrowed') => landed.filter((x) => x[sign] < NEED[x.kind] - 1e-6).length;
      return { landed, missed, bad, short: short.map((x) => x.line), unmarked: without('unmarked'), unarrowed: without('unarrowed') };
    };
    it('no hit without the sign: a runner who turns to face him at the worst moments, 40 runs, and a control that shows a hit without it', () => {
      const real = play('he turns at the worst moment', false);
      const control = play('control, his view condition off', true);
      if (real.short.length) console.log(real.short.join('\n'));
      // (soft: a red rule must not hide what the control says)
      expect.soft(real.missed, 'every moment was tried').toEqual([]);
      expect.soft(real.landed.length).toBeGreaterThanOrEqual(10);
      expect.soft(real.short, 'hits without the sign').toEqual([]);
      expect.soft(control.short.length, 'the control: hits without the sign').toBeGreaterThan(0);
    }, 120_000);
    it('no hit without the sign when the view BREAKS during the tell (a trunk stands before him for a third of a second): 20 runs, and a control that does not read the mark', () => {
      // (fails without the mark: nothing is held any more, he strikes though the trunk hid him)
      const real = play('a trunk stands before him', false, { breaks: 'trunk' });
      console.log(`control, the mark not read: ${real.unmarked} hits without the sign`);
      if (real.short.length + real.bad.length) console.log([...real.short, ...real.bad.slice(0, 8)].join('\n'));
      expect.soft(real.missed, 'every moment was tried').toEqual([]);
      expect.soft(real.landed.length, 'he still strikes').toBeGreaterThan(0);
      expect.soft(real.short, 'hits without the sign').toEqual([]);
      expect.soft(real.bad, 'steps with nothing to see').toEqual([]);
      expect.soft(real.unmarked, 'the control: hits without the sign').toBeGreaterThan(0);
    }, 120_000);
    it('the view BREAKS during the tell (the camera swings 120 degrees away for a third of a second): the arrow tells of it; 20 runs at any moment, 20 at the start, and a control that does not read the arrow', () => {
      // (swung so far he is out of the picture: the sign there is the arrow, so it is the arrow that the control leaves out, not the mark)
      const real = play('the camera swings 120 degrees away', false, { breaks: 'camera' });
      const early = play('the camera swings away as the tell begins', false, { breaks: 'camera', early: true });
      console.log(`control, the arrow not read: ${real.unarrowed} and ${early.unarrowed} hits without the sign; the mark not read: ${real.unmarked} and ${early.unmarked}`);
      for (const x of [real, early]) {
        if (x.short.length + x.bad.length) console.log([...x.short, ...x.bad.slice(0, 8)].join('\n'));
        expect.soft(x.missed, 'every moment was tried').toEqual([]);
        expect.soft(x.landed.length, 'he still strikes').toBeGreaterThan(0);
        expect.soft(x.short, 'hits without the sign').toEqual([]);
        expect.soft(x.bad, 'steps with nothing to see').toEqual([]);
        expect.soft(x.unarrowed, 'the control: hits without the sign').toBeGreaterThan(0);
      }
    }, 180_000);
    it('no hit without the sign on a phone held upright: the 40 runners once more', () => {
      const real = play('a phone held upright', false, { aspect: 9 / 19.5 });
      if (real.short.length) console.log(real.short.join('\n'));
      expect.soft(real.missed, 'every moment was tried').toEqual([]);
      expect.soft(real.landed.length, 'he still strikes').toBeGreaterThan(0);
      expect.soft(real.short, 'hits without the sign').toEqual([]);
    }, 120_000);
    it('breaking the view does not disarm him: a player who swings the camera to and fro or keeps stepping behind a trunk is struck at at least a third as often as one who looks at him', () => {
      /** Strikes begun in 60 s against a player who never hits back, over ten fights, and the longest he went without one. */
      const count = (name: string, how: (t: number, n: number) => { swing: number; hide: boolean }, trunk = false) => {
        let strikes = 0;
        let begun = 0;
        let longest = 0;
        for (let n = 0; n < 10; n++) {
          const w = mk([ronin(50 + n * 7, P(0, 7))], P(0.9, -1.2), trunk ? flatLevel([solid(box3(-0.3, 0, -0.3, 0.3, 6, 0.3))]) : undefined, false);
          manyHearts(w);
          const r = w.r[0];
          const eye = new GameEye(w.sim.physics, w.player, 0);
          w.alertAll();
          let was = '';
          let last = 0;
          for (let k = 0; k < 3600; k++) {
            const { swing, hide } = how(k / 60, n);
            const p = w.player.pos;
            if (trunk) {
              // behind the trunk as he sees it, or a step out to the side of it, at a run
              const a = yawToward(r.pos, P(0, 0));
              const to = { x: Math.sin(a) * 1.1 + (hide ? 0 : Math.cos(a) * 1.3), z: Math.cos(a) * 1.1 - (hide ? 0 : Math.sin(a) * 1.3) };
              const d = Math.hypot(to.x - p.x, to.z - p.z);
              const m = Math.min(1, 6 / 60 / Math.max(d, 1e-6));
              Object.assign(p, { x: p.x + (to.x - p.x) * m, z: p.z + (to.z - p.z) * m });
            }
            const i = w.input();
            i.cameraYaw = yawToward(p, r.pos) + swing;
            w.step(eye.see(i));
            const now = act(r);
            if (now !== was && (now === 'lunge' || now === 'cut')) {
              strikes++;
              last = k / 60;
            }
            if (now !== was && (now === 'drawTell' || now === 'cutTell')) begun++;
            longest = Math.max(longest, k / 60 - last);
            was = now;
          }
        }
        console.log(`${name}: ${(strikes / 10).toFixed(1)} strikes a minute of ${(begun / 10).toFixed(1)} begun, ${longest.toFixed(1)} s at most without one`);
        return strikes;
      };
      const steady = count('looks at him', () => ({ swing: 0, hide: false }));
      for (const [away, there] of [[0.33, 0.33], [0.33, 0.67], [0.5, 0.5], [1, 0.5], [1, 1]])
        expect.soft(count(`camera ${away} s away, ${there} s on him`, (t, n) => ({ swing: (t + n * 0.13) % (away + there) < away ? (120 * Math.PI) / 180 : 0, hide: false })), `${away} s away, ${there} s on him`).toBeGreaterThanOrEqual(steady / 3);
      const open = count('beside a trunk', () => ({ swing: 0, hide: false }), true);
      for (const [away, there] of [[0.5, 0.5], [1, 1]])
        expect.soft(count(`${away} s behind a trunk, ${there} s beside it`, (t, n) => ({ swing: 0, hide: (t + n * 0.13) % (away + there) < away }), true), `${away} s behind it, ${there} s beside it`).toBeGreaterThanOrEqual(open / 3);
      // (a pure hider, two thirds of the time behind it, wins nothing: the lead asks only that he strikes at all. 0.4 a minute when this was
      // written, 0.7 before the warning had to be seen; if he ever seems passive there, he should walk round to see, not strike unseen)
      expect.soft(count('2 s behind a trunk, 1 s beside it', (t, n) => ({ swing: 0, hide: (t + n * 0.13) % 3 < 2 }), true), '2 s behind it, 1 s beside it').toBeGreaterThan(0);
    }, 240_000);
    it('a player with his back to a wall, or with the camera at its closest zoom, is no safer from him than one in the open', () => {
      const cuts = (wall: boolean, aspect: number, closest = false) => {
        let hits = 0;
        for (let n = 0; n < 10; n++) {
          const w = mk([ronin(50 + n * 7, P(0, 2))], P(0, 0), wall ? flatLevel([solid(box3(-12, 0, -1.4, 12, 6, -0.5))]) : undefined, false);
          manyHearts(w);
          const eye = new GameEye(w.sim.physics, w.player, 0);
          if (closest) eye.cam.distance = eye.cam.minDistance;
          w.alertAll();
          for (let k = 0; k < 1800; k++) {
            // (he stays at the wall and goes after nobody; the ronin has to come)
            Object.assign(w.player.pos, { x: w.player.pos.x, z: 0 });
            w.setCamera(yawToward(w.player.pos, w.r[0].pos));
            const i = eye.see(w.input());
            i.aspect = aspect;
            w.step(i);
          }
          hits += hurts(w).filter((e) => e.p.attackerId === w.r[0].id).length;
        }
        console.log(`${wall ? 'back to a wall' : 'in the open'}, aspect ${aspect.toFixed(2)}${closest ? ', the closest zoom' : ''}: struck ${(hits / 5).toFixed(1)} times a minute`);
        return hits;
      };
      for (const aspect of [16 / 9, 9 / 19.5]) {
        const open = cuts(false, aspect);
        expect.soft(cuts(true, aspect), 'back to a wall').toBeGreaterThanOrEqual(open / 2);
        expect.soft(cuts(false, aspect, true), 'the closest zoom').toBeGreaterThanOrEqual(open / 2);
      }
    }, 120_000);
    /** SOL'S RECIPE: 20 fights at 4 hearts, 60 s each at most. The player goes to about 2 m and looks at him, hits him on the first step of
     *  every close cut's warning and breaks the view 0.17 s later until it is over; on a draw's he only breaks the view. `trunk`: he keeps
     *  beside a thin trunk and steps behind it, else he swings the camera 150 degrees away. */
    const cheat = (name: string, o: { aspect?: number; closest?: boolean; trunk?: boolean; throws?: boolean; heavy?: boolean; at?: number } = {}) => {
      const sum = { won: 0, died: 0, lost: 0, time: 0, begun: 0, hit: 0, cutShort: 0, guarded: 0, left: 0, draws: 0, stars: 0, starHits: 0, drawHits: 0, unhurt: 0 };
      for (let n = 0; n < 20; n++) {
        const w = mk([ronin(50 + n * 7, P(0, 7))], o.trunk ? P(0.9, -1.2) : P(0, 0), o.trunk ? flatLevel([solid(box3(-0.3, 0, -0.3, 0.3, 6, 0.3))]) : undefined, false);
        const h = (w.player as unknown as { health: { hp: number; max: number } }).health;
        h.hp = h.max = 4;
        const r = w.r[0];
        const eye = new GameEye(w.sim.physics, w.player, 0);
        if (o.closest) eye.cam.distance = eye.cam.minDistance;
        w.alertAll();
        let was = '';
        let tellAt = NaN;
        let first = false;
        let open = false; // a cut's warning that began in view and is not settled yet
        let seen = w.log.length;
        for (let k = 0; k < 3600; k++) {
          const p = w.player.pos;
          const before = act(r);
          const tell = before === 'cutTell' || before === 'drawTell';
          const away = tell && w.sim.time - tellAt >= (o.at ?? 0.17) - 1e-9;
          const d = Math.max(gapOf(w, r), 0.5);
          // (the camera sits 0.45 m to his right: turned by this much, it has the ronin in the middle of the picture)
          const yaw = yawToward(p, r.pos) + Math.asin(0.45 / d) + (away && !o.trunk ? (150 * Math.PI) / 180 : 0);
          w.setCamera(yaw);
          const i = w.input([], first ? (before === 'cutTell' ? [o.heavy ? 'heavy' : 'attack'] : o.throws ? ['throw'] : []) : []);
          let to: Vec3 | null = !tell && d > 2.1 ? r.pos : null;
          if (o.throws) {
            // (he keeps the distance at which the draw comes, 5 to 7 m, round the middle of the ground; never out of shurikens)
            (w.player as unknown as { combat: { ammo: number } }).combat.ammo = 5;
            const a = yawToward(r.pos, p) + (Math.hypot(p.x, p.z) > 25 ? 1.2 : 0);
            to = d > 7 ? r.pos : d < 5 && !tell ? P(p.x + Math.sin(a) * 3, p.z + Math.cos(a) * 3) : null;
          }
          if (o.trunk && (!o.throws || tell)) {
            // behind the trunk as the ronin sees it, or a step out to the side of it
            const a = yawToward(r.pos, P(0, 0));
            const out = away ? 0 : 1.3;
            to = P(Math.sin(a) * 1.1 + Math.cos(a) * out, Math.cos(a) * 1.1 - Math.sin(a) * out);
          }
          if (to) {
            const x = to.x - p.x;
            const z = to.z - p.z;
            const l = Math.hypot(x, z);
            const m = Math.min(1, l / 0.6) / Math.max(l, 1e-6); // (he slows down as he gets there)
            i.move = { x: (z * Math.sin(yaw) - x * Math.cos(yaw)) * m, y: (x * Math.sin(yaw) + z * Math.cos(yaw)) * m };
          }
          eye.see(i);
          if (o.aspect) i.aspect = o.aspect;
          w.step(i);
          sum.time += 1 / 60;
          const now = act(r);
          first = now !== was && (now === 'cutTell' || now === 'drawTell');
          if (first) {
            tellAt = w.sim.time;
            open = now === 'cutTell' && onScreen(w, r.pos, i).upper;
            if (open) sum.begun++;
            if (now === 'cutTell' && r.guard() === 'deflect') sum.guarded++;
          }
          if (first && now === 'drawTell') sum.draws++;
          for (const e of w.log.slice(seen)) {
            if (e.type === 'throw' && e.p.ownerId === w.player.id) sum.stars++;
            if (e.type === 'hit' && e.p.targetId === r.id && e.p.kind === 'shuriken') sum.starHits++;
            if (e.type === 'hit' && e.p.targetId === w.player.id && e.p.kind === 'enemyRush') sum.drawHits++;
            if (e.type !== 'hit' || e.p.targetId !== w.player.id || e.p.attackerId !== r.id || e.p.kind !== 'enemySlash' || !open) continue;
            sum.hit++;
            open = false;
          }
          seen = w.log.length;
          was = now;
          const over = !r.alive() || !w.player.alive();
          if (open && (over || k === 3599)) sum.cutShort++; // (a death, or the end of the minute, before it was settled)
          if (now !== 'cutTell' && now !== 'cut') open = false;
          if (over) break;
        }
        if (!r.alive()) sum.won++;
        sum.left += Math.max(0, r.hp());
        if (!r.alive() && w.player.hp() >= 4) sum.unhurt++;
        if (!w.player.alive()) sum.died++;
        sum.lost += 4 - Math.max(0, w.player.hp());
      }
      if (o.throws) console.log(`${name}: ${sum.draws} draws begun, ${sum.stars} shurikens thrown into their warnings, ${sum.starHits} hurt him, ${sum.drawHits} draws hit the player`);
      console.log(`${name}: the player wins ${sum.won} of 20 (${sum.unhurt} unhurt), dies in ${sum.died}; ${(sum.lost / 20).toFixed(1)} hearts lost and ${(sum.time / 20).toFixed(1)} s a fight, his health at the end ${(sum.left / 20).toFixed(0)}; ${sum.begun} warnings of the cut begun in view (${sum.guarded} behind the blade), ${sum.hit} ended in a cut that hit him, ${sum.cutShort} cut short by a death or the end`);
      return sum;
    };
    for (const [name, o] of [['a phone held upright, the closest zoom', { aspect: 9 / 19.5, closest: true }], ['a 16:9 screen, the normal zoom', {}]] as const)
      it(`hitting him as the cut's warning starts and swinging the camera away does not beat him (${name}): 20 fights`, () => {
        const s = cheat(`hits and looks away, ${name}`, o);
        expect.soft(s.won, 'fights won').toBeLessThanOrEqual(2);
        expect.soft(s.begun, 'the recipe was played').toBeGreaterThan(0);
        expect.soft(s.hit, 'cuts that hit him, of the warnings begun in view').toBeGreaterThanOrEqual((2 / 3) * (s.begun - s.cutShort));
      }, 240_000);
    it("hitting him as the cut's warning starts and stepping behind a thin trunk does not beat him: 20 fights", () => {
      const s = cheat('hits and steps behind a trunk', { trunk: true });
      expect.soft(s.won, 'fights won').toBeLessThanOrEqual(2);
      expect.soft(s.begun, 'the recipe was played').toBeGreaterThan(0);
    }, 240_000);
    // (Sol on 51b2520c: the heavy landed on every step he stood there, and the cut was taken back each time: 20 of 20, unhurt)
    for (const [name, o] of [['swings the camera away, a phone held upright at the closest zoom', { aspect: 9 / 19.5, closest: true }], ['swings the camera away, a 16:9 screen', {}], ['steps behind a thin trunk', { trunk: true }]] as const)
      it(`a HEAVY as the cut's warning starts does not beat him for one who then ${name}: no better than for one who keeps looking, and never unhurt`, () => {
        const open = cheat(`heavy, keeps looking (${name})`, { ...o, heavy: true, at: Infinity });
        for (const at of [0.08, 0.17]) {
          const s = cheat(`heavy, ${name} after ${at} s`, { ...o, heavy: true, at });
          expect.soft(s.won, `${at} s: fights won`).toBeLessThanOrEqual(open.won);
          expect.soft(s.unhurt, `${at} s: won unhurt`).toBe(0);
          if ('trunk' in o) expect.soft(s.won, `${at} s, a trunk: fights won`).toBe(0);
          expect.soft(s.begun, 'the recipe was played').toBeGreaterThan(0);
        }
      }, 240_000);
    for (const [name, o] of [['swinging the camera away', {}], ['stepping behind a thin trunk', { trunk: true }]] as const)
      it(`a shuriken as the draw's warning starts, then ${name}, does not beat him either: 20 fights`, () => {
        const s = cheat(`throws at the draw, ${name}`, { ...o, throws: true });
        expect.soft(s.won, 'fights won').toBeLessThanOrEqual(2);
        expect.soft(s.stars, 'the trick was played').toBeGreaterThan(20);
      }, 240_000);
    it('THE SWORD ITSELF MUST BE SEEN: a rail that hides his hip and nothing else of him for a third of the draw\'s warning brings the mark; no draw lands with less than 0.75 s of a sign, and a control that does not read the mark', () => {
      // (fails if he is asked for his crown and chest alone: then no mark comes)
      const landed: { told: number; unmarked: number }[] = [];
      const bad: string[] = [];
      let hidden = 0;
      let clear = 0;
      let up = 0;
      for (let n = 0; n < 20; n++) {
        const w = mk([ronin(50 + n * 7, P(0, 5 + (n % 5)))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        const eye = new GameEye(w.sim.physics, w.player, 0);
        w.alertAll();
        const eyes = watcher(w, r);
        let was = '';
        let tellAt = NaN;
        let lens = P(0, 0);
        let bar: Solid | null = null;
        for (let k = 0; k < 480; k++) {
          const stand = { ...r.pos };
          const faced = r.yaw;
          const since = w.sim.time - tellAt;
          const wanted = was === 'drawTell' && since >= 0.2 - 1e-9 && since < 0.55 - 1e-9;
          if (wanted && !bar) {
            // a level beam over the player's head, where the lines from the camera to the ronin's hip are some 2.05 m up: higher than
            // either of them stands, so it is in nobody's way
            const f = (lens.y - 2.06) / (lens.y - (stand.y + 0.9));
            const z = lens.z + (stand.z - lens.z) * f;
            const ys = cuePoints('draw', stand, faced, since + 1 / 60).map((q) => lens.y + ((q.y - lens.y) * (z - lens.z)) / (q.z - lens.z));
            bar = solid(box3(-2, Math.min(...ys) - 0.02, z - 0.02, 2, Math.max(...ys) + 0.02, z + 0.02), 'wood');
            w.sim.physics.setDynamicSolids([bar]);
          } else if (!wanted && bar) {
            bar = null;
            w.sim.physics.setDynamicSolids([]);
          }
          w.setCamera(yawToward(w.player.pos, r.pos));
          const i = eye.see(w.input());
          w.step(i);
          eyes.step(i);
          lens = i.cameraPos;
          if (was === 'drawTell' && bar) {
            up++;
            if (!uncovered(w, i, cuePoints('draw', stand, faced, since + 1 / 60))) hidden++;
            if (onScreen(w, stand, i).whole) clear++;
          }
          const now = act(r);
          if (now === 'drawTell' && was !== now) tellAt = w.sim.time;
          was = now;
          if (hurts(w).some((e) => e.p.kind === 'enemyRush')) {
            landed.push({ told: eyes.told, unmarked: eyes.unmarked });
            break;
          }
        }
        bad.push(...eyes.bad.map((b) => `run ${n}, ${b}`));
      }
      console.log(`a rail across his hip: ${landed.length} draws landed, a sign for ${Math.min(...landed.map((x) => x.told), 9).toFixed(2)} s at the least, with the mark not read ${Math.min(...landed.map((x) => x.unmarked), 9).toFixed(2)} s; in ${up} steps of rail the sword was hidden in ${hidden}, feet, chest and head clear in ${clear}`);
      if (bad.length) console.log(bad.slice(0, 8).join('\n'));
      expect.soft(up, 'the rail was there').toBeGreaterThan(0);
      expect.soft(hidden, 'it hid the sword').toBe(up);
      expect.soft(clear, 'and nothing else').toBe(up);
      expect.soft(landed.length, 'he still strikes').toBeGreaterThan(0);
      expect.soft(landed.filter((x) => x.told < TOLD.draw - 1e-6), 'draws that landed without the sign').toEqual([]);
      expect.soft(bad, 'steps with nothing to see').toEqual([]);
      expect.soft(landed.filter((x) => x.unmarked < TOLD.draw - 1e-6).length, 'the control: such draws').toBeGreaterThan(0);
    }, 120_000);
    it('THE ARROW IS CERTAIN only while at most 3 others can have one: he throws at a runner who looks ahead; a 4th who becomes alert stops the throw at once', () => {
      chaseOff();
      const far = [P(-70, -70), P(70, -70), P(-60, -70), P(60, -70)];
      const run = () => {
        const w = mk([ronin(50, P(0, -10), 0), ...far.map((at, k): EnemySpawn => ({ id: 90 + k, kind: 'ninja', class: 'blade', pos: at, yaw: 0, groupId: 77 + k }))], P(0, 0), undefined, false);
        const others = w.enemies.slice(1);
        // (they stay as they are, where they are)
        for (const e of others) (e as unknown as { update: () => void }).update = () => {};
        manyHearts(w);
        w.setCamera(0);
        const wake = (e: World['enemies'][number]) => e.notice(w.ctx(), { ...w.player.pos }, 'group');
        for (const e of w.enemies.slice(0, 4)) wake(e);
        expect(others.map((e) => e.view().awareness === 'alert')).toEqual([true, true, true, false]);
        return { w, r: w.r[0], fourth: others[3], wake };
      };
      const ahead = (w: World) => () => w.input(['forward']);
      const thrown = (w: World) => w.events('throw', (p) => p.ownerId === 50).length;
      {
        const { w } = run();
        w.run(5, ahead(w));
        expect(thrown(w), '3 others alert: he throws').toBeGreaterThan(0);
      }
      const { w, r, fourth, wake } = run();
      expect(until(w, () => act(r) === 'throwTell', 6, ahead(w)), 'the warning of the throw').toBe(true);
      w.run(0.1, ahead(w));
      expect(act(r)).toBe('throwTell');
      wake(fourth);
      expect(fourth.view().awareness).toBe('alert');
      w.step(w.input(['forward']));
      expect(act(r), 'the next step').toBe('none');
      expect(r.guard()).toBe('deflect');
      // (longer than the 0.5 s he waits after a throw called off)
      w.run(0.7, ahead(w), () => expect(act(r)).not.toBe('throwTell'));
      expect(thrown(w), '4 others alert: no shuriken').toBe(0);
      deliverHit(w.ctx(), fourth, { ...makeHit(w.player, fourth, { kind: 'swipe', damage: 999, knockback: 0 }) });
      expect(fourth.alive()).toBe(false);
      expect(until(w, () => thrown(w) > 0, 3, ahead(w)), '3 again: he throws').toBe(true);
    });
    /** Something thin and solid half way between the two. */
    const between = (w: World, r: WandererActor) => {
      const x = (w.player.pos.x + r.pos.x) / 2;
      const z = (w.player.pos.z + r.pos.z) / 2;
      return solid(box3(x - 0.3, 0, z - 0.3, x + 0.3, 6, z + 0.3));
    };
    it('a warning taken back is no free opening (a solid comes between them in a draw\'s): his guard is up from that very step, and he winds his next cuts up behind the blade until he strikes', () => {
      const w = mk([ronin(50, P(0, 6.5))], P(0, 0), undefined, false);
      manyHearts(w);
      const r = w.r[0];
      w.alertAll();
      const look = (): ReturnType<World['input']> => {
        const a = yawToward(w.player.pos, r.pos);
        w.setCamera(a);
        const i = w.input();
        i.cameraPos = { x: w.player.pos.x - Math.sin(a) * 4, y: w.player.pos.y + 1.6, z: w.player.pos.z - Math.cos(a) * 4 };
        return i;
      };
      expect(until(w, () => act(r) === 'drawTell', 6, look)).toBe(true);
      expect(r.guard(), 'the first draw: nothing held against the player yet').toBe('open');
      w.run(0.1, look);
      expect(act(r)).toBe('drawTell');
      w.sim.physics.setDynamicSolids([between(w, r)]);
      // (as his line is fixed. Fails if he only gives the draw up: then the next heavy blow staggers him, and the player wins 20 of 20 unhurt from behind a thin trunk)
      expect(until(w, () => act(r) !== 'drawTell', 1, look)).toBe(true);
      expect(act(r), 'given up, and too far off to leap away').toBe('none');
      expect(r.guard()).toBe('deflect');
      expect(hurts(w)).toHaveLength(0);
      w.sim.physics.setDynamicSolids([]);
      // the next close cut: the player is put before him, no draw comes in between
      const mind = r as unknown as { wary: boolean; decideIn: number };
      expect(mind.wary).toBe(true);
      Object.assign(w.player.pos, { x: r.pos.x + Math.sin(r.yaw) * 1.6, z: r.pos.z + Math.cos(r.yaw) * 1.6 });
      mind.decideIn = 0;
      expect(until(w, () => act(r) === 'cutTell', 3, look)).toBe(true);
      const hp = r.hp();
      expect(strike(w, r, 'swipe')).toMatchObject({ applied: false, deflected: true });
      expect(r.hp()).toBe(hp);
      expect(until(w, () => act(r) === 'cut', 1, look), 'seen in full, it is struck').toBe(true);
      expect(mind.wary).toBe(false);
    });
    it('changes nothing for a player who keeps looking at him: the same duel step for step with the sword, the arrow and the taking back as they were', () => {
      const run = (old: boolean) => {
        const out: string[] = [];
        let strikes = 0;
        for (const id of [50, 57, 64]) {
          const w = mk([ronin(id, P(0, 6))], P(0, 0), undefined, false);
          manyHearts(w);
          const r = w.r[0];
          const his = r as unknown as { dropAttack: () => void; decideIn: number };
          if (old)
            Object.assign(r, {
              cueInView: () => true,
              carried: () => false,
              markSure: () => true,
              takeBack: () => {
                his.dropAttack();
                his.decideIn = 0.3;
              },
            });
          const eye = new GameEye(w.sim.physics, w.player, 0);
          w.alertAll();
          for (let k = 1; k <= 1500; k++) {
            w.setCamera(yawToward(w.player.pos, r.pos));
            w.step(eye.see(k % 90 < 15 ? w.input(['forward']) : k % 40 === 1 ? w.input([], ['attack']) : w.input()));
            out.push(`${r.pos.x} ${r.pos.z} ${r.yaw} ${act(r)} ${r.guard()} ${r.hp()}`);
          }
          strikes += r.stats.draws + r.stats.cuts;
        }
        return { out, strikes };
      };
      const a = run(false);
      const b = run(true);
      expect(a.strikes, 'they did fight').toBeGreaterThan(5);
      expect(a.out.findIndex((x, k) => x !== b.out[k])).toBe(-1);
    });
    /** 20 fights at 4 hearts, 90 s each at most, against a player who strikes on every 14th step within 2.6 m. Where he LOOKS: at the
     *  ronin, always straight away from him, or one way all the fight. What he does: comes at him; backs off from him at a walk; or does so
     *  and runs from every draw begun unseen until it is taken back. */
    const lookAway = (name: string, o: { eyes: 'on him' | 'away' | 'fixed'; stroke: 'heavy' | 'attack'; does?: 'backs off' | 'runs' }) => {
      const rows: { won: number; died: number; time: number; lost: number; draws: number; unseen: number; cuts: number; tricks: number }[] = [];
      for (let n = 0; n < 20; n++) {
        const w = mk([ronin(100 + n * 7, P(0, 7), Math.PI, { ground: [box3(-79, -1, -79, 79, 5, 79)] })], P(0, 0), undefined, false);
        const h = (w.player as unknown as { health: { hp: number; max: number } }).health;
        h.hp = h.max = 4;
        const r = w.r[0];
        const eye = new GameEye(w.sim.physics, w.player, 0);
        w.alertAll();
        let told = 0;
        let tricks = 0;
        let off = false; // running from a warning
        let k = 0;
        for (; k < 5400 && r.alive() && w.player.alive(); k++) {
          const p = w.player.pos;
          const to = yawToward(p, r.pos);
          if (o.does === 'runs' && r.stats.unseenDraws > told) {
            told = r.stats.unseenDraws;
            tricks++;
            off = true;
          }
          if (act(r) !== 'drawTell') off = false;
          let go = to;
          if (o.does) {
            go = to + Math.PI;
            // (toward the end of the ground he turns along it)
            const out = yawToward(P(0, 0), p);
            if (Math.hypot(p.x, p.z) > 45 && Math.abs(angleDiff(out, go)) < 1.9) go = out + (angleDiff(out, go) >= 0 ? 1.9 : -1.9);
          }
          const look = o.eyes === 'on him' ? to : o.eyes === 'away' ? to + Math.PI : Math.PI + n * 0.3 - 3;
          w.setCamera(look);
          const i = w.input([], !off && k % 14 === 0 && gapOf(w, r) <= 2.6 ? [o.stroke] : []);
          const pace = o.does && !off ? 0.45 : 1; // (a stick less than half way over is a walk: 3.5 m/s of 8.5)
          i.move = { x: -Math.sin(go - look) * pace, y: Math.cos(go - look) * pace };
          w.step(eye.see(i));
        }
        rows.push({ won: +!r.alive(), died: +!w.player.alive(), time: k / 60, lost: 4 - Math.max(0, w.player.hp()), draws: r.stats.draws, unseen: r.stats.unseenDraws, cuts: r.stats.cuts, tricks });
      }
      const sum = (f: (q: (typeof rows)[number]) => number) => rows.reduce((a, q) => a + f(q), 0);
      const mid = (f: (q: (typeof rows)[number]) => number, digits = 0) => {
        const s = rows.map(f).sort((a, b) => a - b);
        return `${s[Math.floor(s.length / 2)].toFixed(digits)} (${s[0].toFixed(digits)} to ${s[s.length - 1].toFixed(digits)})`;
      };
      const all = { won: sum((q) => q.won), died: sum((q) => q.died), lost: sum((q) => q.lost) / rows.length, tricks: sum((q) => q.tricks), struck: rows.filter((q) => q.lost > 0).length };
      console.log(`${name}: ronin dead ${all.won}, player dead ${all.died} of 20; ${mid((q) => q.time, 1)} s; hearts lost ${mid((q) => q.lost)}, ${all.lost.toFixed(2)} on average; draws begun ${mid((q) => q.draws)}, unseen ${mid((q) => q.unseen)}; cuts begun ${mid((q) => q.cuts)}${o.does === 'runs' ? `; struck in ${all.struck}, ran from ${all.tricks} warnings` : ''}`);
      return all;
    };
    it('NOT LOOKING AT HIM IS NO SHELTER: heavy strokes with the camera away cost as many hearts as with it on him, the attack button alone loses: 20 fights a row', () => {
      const seen = lookAway('heavies, the camera on him', { eyes: 'on him', stroke: 'heavy' });
      for (const eyes of ['away', 'fixed'] as const) {
        expect.soft(lookAway(`heavies, the camera ${eyes}`, { eyes, stroke: 'heavy' }).lost, `heavies, ${eyes}: hearts lost on average`).toBeGreaterThanOrEqual(seen.lost - 0.5);
        expect.soft(lookAway(`attack button, the camera ${eyes}`, { eyes, stroke: 'attack' }).died, `attack button, ${eyes}: fights lost`).toBe(20);
      }
    }, 240_000);
    it('A RUNNER IS NOT CUT FROM BEHIND: who runs away with the camera ahead for 8 s meets no draw: 20 runs', () => {
      // (on the wide ground he is overtaken, and the draw comes from in front of him, in his sight, as ever: only told here)
      for (const wide of [false, true]) {
        const sum = { draws: 0, unseen: 0, hits: 0 };
        for (let n = 0; n < 20; n++) {
          const { w, r } = flee(100 + n * 7, 6.5 + ((n * 1.7) % 9), ['forward'], { heading: (n / 20) * Math.PI * 2, seconds: 8, game: true, wide });
          expect.soft(r.stats.chases, `run ${n}: he set off after him`).toBeGreaterThan(0);
          sum.draws += r.stats.draws;
          sum.unseen += r.stats.unseenDraws;
          sum.hits += hurts(w).filter((e) => e.p.kind === 'enemyRush').length;
        }
        console.log(`runs away for 8 s${wide ? ' on open ground' : ''}: ${sum.draws} draws begun in 20 runs, ${sum.unseen} of them unseen, ${sum.hits} hit him`);
        if (!wide) expect.soft(sum).toEqual({ draws: 0, unseen: 0, hits: 0 });
      }
    }, 120_000);
    it('BACKING AWAY at a walk with the camera turned away, heavies as he arrives: that is no runner, and he loses 18 of 20; without the unseen draw he is never touched', () => {
      setUnseen(Infinity);
      expect(lookAway('backs off at a walk, the camera away, no unseen draw', { eyes: 'away', stroke: 'heavy', does: 'backs off' }).lost, 'what it is for').toBeLessThan(0.5);
      setUnseen(UNSEEN);
      expect(lookAway('backs off at a walk, the camera away', { eyes: 'away', stroke: 'heavy', does: 'backs off' }).died).toBeGreaterThanOrEqual(18);
    }, 120_000);
    it('RUNNING AS A TRICK: he backs away, and runs from every warning begun unseen until it is taken back: no free ride, he is struck in 18 of 20 fights at least', () => {
      const s = lookAway('runs from each unseen warning, the camera away', { eyes: 'away', stroke: 'heavy', does: 'runs' });
      expect.soft(s.tricks, 'the trick was played').toBeGreaterThan(20);
      expect.soft(s.struck, 'fights in which he was struck').toBeGreaterThanOrEqual(18); // (the lead's bar; he never leaves the ground)
    }, 120_000);
    it('A SHORT GLANCE AWAY changes nothing: 0.4 s in every 3 s, the same duel step for step with the unseen draw and without it', () => {
      const run = (unseen: number) => {
        setUnseen(unseen);
        const out: string[] = [];
        let strikes = 0;
        let longest = 0;
        for (const id of [50, 57, 64]) {
          const w = mk([ronin(id, P(0, 6))], P(0, 0), undefined, false);
          manyHearts(w);
          const r = w.r[0];
          const eye = new GameEye(w.sim.physics, w.player, 0);
          w.alertAll();
          for (let k = 1; k <= 1800; k++) {
            const glance = k % 180 >= 120 && k % 180 < 144;
            w.setCamera(yawToward(w.player.pos, r.pos) + (glance ? 2.6 : 0));
            w.step(eye.see(k % 90 < 15 ? w.input(['forward']) : k % 40 === 1 ? w.input([], ['attack']) : w.input()));
            longest = Math.max(longest, (r as unknown as { unseenFor: number }).unseenFor);
            out.push(`${r.pos.x} ${r.pos.z} ${r.yaw} ${act(r)} ${r.guard()} ${r.hp()}`);
          }
          strikes += r.stats.draws + r.stats.cuts;
        }
        return { out, strikes, longest };
      };
      const a = run(UNSEEN);
      const b = run(Infinity);
      expect(a.strikes, 'they did fight').toBeGreaterThan(5);
      expect(a.longest, 'the glances were counted').toBeGreaterThan(0.3);
      expect(a.longest).toBeLessThan(UNSEEN);
      expect(a.out.findIndex((x, k) => x !== b.out[k])).toBe(-1);
    });
    it('HIDDEN INSIDE THE PICTURE is no shelter: after 2 s (a block before the camera, 10 s) he begins a draw, the mark up from its first step; no cut begins while he is hidden', () => {
      // (fails without mayDrawUnseen for one inside the picture, and without the mark)
      for (const id of [50, 57, 64]) {
        const w = mk([ronin(id, P(0, 6.5))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        w.alertAll();
        const eyes = watcher(w, r);
        let last = w.input();
        // the camera 8 m behind the player, the block 2 m before it: far enough behind him to be out of the lane
        const look = () => {
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
          const b = back(6);
          w.sim.physics.setDynamicSolids([solid(box3(b.x - 0.8, 0, b.z - 0.8, b.x + 0.8, 6, b.z + 0.8))]);
          w.setCamera(a);
          return (last = Object.assign(w.input(), { cameraPos: back(8, 1.6) }));
        };
        const start = w.sim.time;
        let began = NaN;
        let launched = 0;
        let was = act(r);
        w.run(10, look, () => {
          eyes.step(last);
          const a = act(r);
          expect(offScreen(w, r.pos, last), 'his chest is inside the picture').toBe(false);
          if (a === 'drawTell' && was !== a && Number.isNaN(began)) began = w.sim.time - start;
          if (a === 'drawTell' && was === a) expect(eyes.now?.mark, `${id}: the mark, ${w.sim.time.toFixed(2)} s`).toBe(true);
          if (a === 'lunge' && was === 'drawTell') {
            launched++;
            expect(eyes.told, `${id}: s of the mark`).toBeGreaterThanOrEqual(TOLD.draw - 1e-6);
          }
          was = a;
        });
        expect(began, `${id}: s until he drew`).toBeGreaterThanOrEqual(UNSEEN - 0.02);
        expect(launched, `${id}: draws launched`).toBeGreaterThan(0);
        expect(r.stats.cuts, `${id}: cuts begun`).toBe(0);
        expect(eyes.bad).toEqual([]);
        expect(eyes.stray).toBe(0);
      }
    });
    it('NO SLASH WITHOUT ITS WARNING UP TO THE LAUNCH: the arrow for 0.8 s, then he would be in the picture but a wall or a trunk hides him: he strikes on time, and the mark takes the arrow\'s place in the same step', () => {
      // (Sol on 3bd04bf8. Fails if the mark waits its view.blink after the arrow too: the slash came with neither blade nor arrow)
      for (const aspect of [16 / 9, 9 / 19.5]) for (const half of [0.8, 0.3]) for (const id of [50, 57, 64]) {
        const why = `${half > 0.5 ? 'a wall' : 'a trunk'}, aspect ${aspect.toFixed(2)}, ${id}`;
        const w = mk([ronin(id, P(0, 6.5))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        w.alertAll();
        const eyes = watcher(w, r);
        let t = -1; // s into the draw begun unseen
        let turned = false;
        let last = w.input();
        const look = () => {
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
          const b = back(6);
          turned = t >= 0.8;
          w.sim.physics.setDynamicSolids(turned ? [solid(box3(b.x - half, 0, b.z - half, b.x + half, 6, b.z + half))] : []);
          w.setCamera(turned ? a : a + Math.PI);
          return (last = Object.assign(w.input(), { aspect, cameraPos: back(8, 1.6) }));
        };
        let launched = -1;
        w.run(12, look, () => {
          eyes.step(last);
          const a = act(r);
          if (t < 0 && r.stats.unseenDraws && a === 'drawTell') t = 0;
          else if (t >= 0) t += 1 / 60;
          if (a === 'lunge' && launched < 0) launched = t;
          if (t > 0 && a === 'drawTell') expect(eyes.now, `${why}, ${t.toFixed(2)} s in`).toMatchObject({ self: false, arrow: !turned, mark: turned });
          return t >= 0 && a !== 'drawTell' && a !== 'lunge';
        });
        expect(Math.abs(launched - W.draw.tell), `${why}: launched ${launched.toFixed(2)} s in`).toBeLessThan(0.02);
        expect(eyes.bad, why).toEqual([]);
        expect(eyes.stray, why).toBe(0);
      }
    });
    // Draws that end in every way there is, and then one with the arrow for 0.8 s and a wall, which must be launched. `feet`: his feet out of the picture for 3 steps, and
    // a low barrier behind the player as the line is fixed. `seen`: that barrier alone. `slot`: the arrow, and covered for a moment as the launch is due. `heavy`: a
    // heavy blow stops him. `runs`: the player runs from an unseen one. `strikes`: he launches it. `berserk`: the player turns berserk. `lost`, `calm`, `down`, `off`, `dropped`: he
    // loses him, forgets him, the player falls, a sleeping battle calls it off, any other call. `to X`: the tell ends in action X, for EVERY action there is (read from the source, so a new one is
    // asked too). `hidden`: the arrow, then a wall: launched like the last one. `hidden X`: a wall hides him nearly from its beginning, so the mark is up as X ends it
    const SOURCE = Object.values(import.meta.glob('./wanderer.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    const union = SOURCE.slice(SOURCE.indexOf('export type WandererAction ='), SOURCE.indexOf(';', SOURCE.indexOf('export type WandererAction =')));
    const ENDS = [...union.replace(/\/\/.*$/gm, '').matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((a) => !a.endsWith('Tell') || a === 'throwTell');
    it('every end of a tell goes through setAction, and that puts the mark out', () => {
      expect(ENDS.length).toBeGreaterThan(10);
      expect(ENDS).toEqual(expect.arrayContaining(['none', 'stagger', 'leap', 'block', 'lunge']));
      expect(SOURCE.match(/this\.action = /g), 'places that set his action').toHaveLength(1);
      expect(SOURCE).toMatch(/private setAction\([^)]*\): void \{\s*this\.signHidden = false;/);
    });
    /** WHO CAN END A TELL: every method that calls `dropAttack` or `takeBack`, read from the source, and the way below that asks it. */
    const ENDERS: Record<string, string> = {
      lockLane: 'feet, seen', step: 'runs', react: 'heavy', becomeSearching: 'lost', becomeUnaware: 'calm', playerDown: 'down',
      watchFury: 'berserk', watchRespect: 'berserk (with his word on the shared list)', receiveHit: 'dropped (struck out of hiding)', furyHit: 'dropped (a heavy blow while he is berserk)', takeBack: 'all who call it',
      runAction: 'a throw: no tell of a slash', die: 'dies', retire: 'retired', callOff: 'off', enter: 'entrance (enter calls off any open warning)',
    };
    it('each method that can end a tell has its way below', () => {
      const found = new Set<string>();
      let method = '';
      for (const line of SOURCE.split('\n')) {
        const m = /^  (?:private |readonly )?([a-zA-Z]+)\(.*\{\s*$/.exec(line);
        if (m && !['if', 'for', 'while', 'switch'].includes(m[1])) method = m[1];
        if (/this\.(?:dropAttack|takeBack)\(/.test(line)) found.add(method);
      }
      expect([...found].sort()).toEqual(Object.keys(ENDERS).sort());
    });
    it.each(['die', 'retire', 'be blocked'] as const)('he %s in a tell while he is hidden: the mark is gone at once', (how) => {
      // (`be blocked`: taken back, a solid between them as his line is fixed. Fails if setAction leaves the mark up)
      const w = mk([ronin(50, P(0, 6.5))], P(0, 0), undefined, false);
      manyHearts(w);
      const r = w.r[0];
      let more: Solid[] = [];
      const look = () => {
        const p = w.player.pos;
        const a = yawToward(p, r.pos);
        const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
        const b = back(6);
        w.sim.physics.setDynamicSolids([...(act(r).endsWith('Tell') ? [solid(box3(b.x - 0.8, 0, b.z - 0.8, b.x + 0.8, 6, b.z + 0.8))] : []), ...more]);
        w.setCamera(a);
        return Object.assign(w.input(), { cameraPos: back(8, 1.6) });
      };
      w.alertAll();
      expect(until(w, () => act(r) === 'drawTell', 12, look)).toBe(true);
      w.run(0.2, look);
      expect(act(r)).toBe('drawTell');
      expect(r.view().signHidden, 'the mark is up').toBe(true);
      if (how === 'die') (r as unknown as { die: (silent: boolean, hit: null) => void }).die(false, null);
      else if (how === 'retire') r.retire!(w.ctx());
      else {
        more = [between(w, r)];
        expect(until(w, () => act(r) !== 'drawTell', 1, look)).toBe(true);
        expect(act(r), 'given up').toBe('none');
      }
      expect(r.view().signHidden ?? false).toBe(false);
    });
    const CALLS: Record<string, string> = { lost: 'becomeSearching', calm: 'becomeUnaware', down: 'playerDown', off: 'callOff', dropped: 'dropAttack' };
    const WAYS = ['feet', 'slot', 'seen', 'heavy', 'runs', 'strikes', 'berserk', ...Object.keys(CALLS)];
    it.each<[string, string[]]>([
      ...WAYS.map((x): [string, string[]] => [`${x}, twice`, [x, x]]),
      // (not `slot`: that is a way of hiding him itself)
      ...WAYS.filter((x) => x !== 'slot').map((x): [string, string[]] => [`hidden, ${x}`, [`hidden ${x}`]]),
      ...ENDS.map((x): [string, string[]] => [`hidden, one that ends in ${x}`, [`hidden to ${x}`]]),
      ['two launched from behind a wall', ['hidden', 'hidden']],
    ])('NO SLASH WITH NOTHING TO SEE after attacks that ended in another way: %s', (_name, seq) => {
      // (Sol on 52bc8c78 and 5b934be8. Fails if any end leaves the mark up, or anything of itself for the next attack)
      for (const id of seq.at(-1)!.includes('to ') ? [50] : [50, 57, 64]) {
        const w = mk([ronin(id, P(0, 6.5))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        const his = r as unknown as { decideIn: number; drawsInARow: number; braced: number; setAction: (a: string, len: number) => void };
        w.alertAll();
        const eyes = watcher(w, r);
        const view = w.player.view.bind(w.player);
        let fury = false;
        w.player.view = () => ({ ...view(), berserk: fury });
        let k = 0; // draws of `seq` that have ended as they should
        let t = -1; // s into this draw, its lunge included
        let was = act(r);
        let last = w.input();
        let end = '';
        const trail: string[] = []; // (for a failure)
        const look = () => {
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m);
          const block = (at: Vec3, half: number, top: number) => solid(box3(at.x - half, 0, at.z - half, at.x + half, top, at.z + half));
          const step = seq[k] ?? 'last';
          const hid = step.startsWith('hidden ');
          const now = hid ? step.slice(7) : step;
          const covered = hid ? t >= 0.05 : now === 'slot' ? t >= 0.84 && t < 0.95 : (now === 'hidden' || now === 'last') && t >= 0.8;
          const onHim = covered || !['slot', 'hidden', 'last', 'runs'].includes(now);
          const solids: Solid[] = covered ? [block(back(6), 0.8, 6)] : [];
          if (now === 'feet' && t >= 0.2 && t < 0.24) solids.push(block(back(6), 0.3, 1.43)); // before the camera: over his feet alone
          if ((now === 'feet' || now === 'seen') && t >= 0.3) solids.push(block(back(1.6), 0.8, 0.8));
          if (now === 'heavy') his.braced = 0; // (braced, a heavy blow from the front does not stop him)
          if (now === 'heavy' && t >= 0.2 && act(r) === 'drawTell') strike(w, r, 'heavy', { heavy: true, pierce: true });
          fury = now === 'berserk' && t >= 0.2;
          if (r.awareness() !== 'alert') w.alertAll();
          if (CALLS[now] && t >= 0.4 && act(r) === 'drawTell') {
            (his as unknown as Record<string, (c: unknown) => void>)[CALLS[now]](w.ctx());
            his.decideIn = 0.3;
          }
          if (now.startsWith('to ') && t >= 0.4 && act(r) === 'drawTell') {
            his.setAction(now.slice(3), 0.1);
            his.setAction('none', 0);
            his.decideIn = 0.3;
          }
          w.sim.physics.setDynamicSolids(solids);
          w.setCamera(onHim ? a : a + Math.PI);
          last = Object.assign(w.input(), { cameraPos: { ...back(8), y: 1.6 } });
          if (now === 'runs' && t >= 0) last.move = { x: 0, y: onHim ? -1 : 1 }; // (away from him, wherever the camera looks)
          return last;
        };
        w.run(90, look, () => {
          const marked = eyes.up; // as the step began
          eyes.step(last);
          const a = act(r);
          if (a !== was) trail.push(`${w.sim.time.toFixed(1)} ${seq[k] ?? 'last'}: ${was} ${t < 0 ? '' : t.toFixed(2)} > ${a}, ${gapOf(w, r).toFixed(1)} m`);
          if (was === 'drawTell' && a !== 'drawTell') {
            his.drawsInARow = 0; // (after three of them he would come up for a cut first, and there is none for eyes that look away)
            if (a === 'lunge') expect.soft(eyes.told, `${id}: s of its warning he had`).toBeGreaterThanOrEqual(TOLD.draw - 1e-6);
            else expect.soft(r.view().signHidden ?? false, `${id}: the mark after ${seq[k] ?? 'last'}`).toBe(false);
            if (k === seq.length) end = a;
            else {
              const done = (a === 'lunge') === ['strikes', 'hidden strikes', 'hidden', 'slot'].includes(seq[k]);
              if (done && seq[k].startsWith('hidden')) expect.soft(marked, `${id}: the mark was up as ${seq[k]} ended it`).toBe(true);
              k = done ? k + 1 : 0;
            }
          }
          if (a === 'cut') k = 0;
          t = a === 'drawTell' ? (was === 'drawTell' ? t + 1 / 60 : 0) : a === 'lunge' && t >= 0 ? t + 1 / 60 : -1;
          was = a;
          return end !== '' && a !== 'lunge'; // (the last one is watched until its lunge is over)
        });
        expect(r.alive(), `${id}: he lives`).toBe(true);
        expect(end, `${id}: all of them ended so, and one more draw, launched. ${trail.slice(-24).join(' | ')}`).toBe('lunge');
        expect(eyes.bad, `${id}: steps with nothing to see`).toEqual([]);
        expect(eyes.stray, `${id}: steps with the mark and no attack`).toBe(0);
      }
    });
    // A cut begins only when he is seen; then the arrow for 0.45 s, and a wall. (He draws no more, and comes up for a cut by himself.)
    it.each<[string, string[]]>([
      ['covered for a moment as it is due, twice', ['slot', 'slot']],
      ['a heavy blow stopped him, twice', ['heavy', 'heavy']],
      ['hidden, a heavy blow', ['hidden heavy']],
      ['hidden, any other call', ['hidden dropped']],
      ['hidden, one that he strikes', ['hidden strikes']],
      ['two struck from behind a wall', ['hidden', 'hidden']],
    ])('THE SAME WITH CUTS, none with nothing to see: %s', (_name, seq) => {
      for (const id of [50, 57, 64]) {
        const w = mk([ronin(id, P(0, 3))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        const his = r as unknown as { decideIn: number; drawsInARow: number; braced: number; dropAttack: () => void };
        w.alertAll();
        const eyes = watcher(w, r);
        let k = 0;
        let t = -1; // s into this cut's tell
        let was = act(r);
        let last = w.input();
        let end = '';
        const trail: string[] = []; // (for a failure)
        const look = () => {
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m);
          const step = seq[k] ?? 'last';
          const hid = step.startsWith('hidden ');
          const now = hid ? step.slice(7) : step;
          const away = now === 'slot' || now === 'hidden' || now === 'last';
          const covered = hid ? t >= 0 : now === 'slot' ? t >= 0.44 && t < 0.55 : away && t >= 0.45;
          const b = back(6);
          const solids: Solid[] = covered ? [solid(box3(b.x - 0.8, 0, b.z - 0.8, b.x + 0.8, 6, b.z + 0.8))] : [];
          his.drawsInARow = 3;
          if (now === 'heavy') his.braced = 0;
          // (0.15: by then the mark is up, and his line is not fixed yet)
          if (now === 'heavy' && t >= 0.15 && act(r) === 'cutTell') strike(w, r, 'heavy', { heavy: true, pierce: true });
          if (now === 'dropped' && t >= 0.2 && act(r) === 'cutTell') {
            his.dropAttack();
            his.decideIn = 0.3;
          }
          w.sim.physics.setDynamicSolids(solids);
          w.setCamera(away && t >= 0 && !covered ? a + Math.PI : a);
          last = Object.assign(w.input(), { cameraPos: { ...back(8), y: 1.6 } });
          return last;
        };
        w.run(90, look, () => {
          const marked = eyes.up; // as the step began
          eyes.step(last);
          const a = act(r);
          if (a !== was) trail.push(`${w.sim.time.toFixed(1)} ${seq[k] ?? 'last'}: ${was} ${t < 0 ? '' : t.toFixed(2)} > ${a}, ${gapOf(w, r).toFixed(1)} m`);
          if (was === 'cutTell' && a !== 'cutTell') {
            if (a !== 'cut') expect.soft(r.view().signHidden ?? false, `${id}: the mark after ${seq[k] ?? 'last'}`).toBe(false);
            if (k === seq.length) {
              end = a;
              // (only of this one: covered straight after he was seen, a cut has 0.1 s less, view.blink)
              if (a === 'cut') expect.soft(eyes.told, `${id}: s of its warning he had`).toBeGreaterThanOrEqual(TOLD.cut - 1e-6);
              return true;
            }
            const done = (a === 'cut') === ['hidden strikes', 'hidden', 'slot'].includes(seq[k]);
            if (done && seq[k].startsWith('hidden')) expect.soft(marked, `${id}: the mark was up as ${seq[k]} ended it`).toBe(true);
            k = done ? k + 1 : 0;
          }
          t = a === 'cutTell' ? (was === 'cutTell' ? t + 1 / 60 : 0) : -1;
          was = a;
          return false;
        });
        expect(r.alive(), `${id}: he lives`).toBe(true);
        expect(end, `${id}: all of them ended so, and one more cut, struck. ${trail.slice(-24).join(' | ')}`).toBe('cut');
        expect(eyes.bad, `${id}: steps with nothing to see`).toEqual([]);
        expect(eyes.stray, `${id}: steps with the mark and no attack`).toBe(0);
      }
    });
    /** HIDING HIM AT EVERY LAUNCH: a pillar stands 1.2 m beside the player, and before each launch he turns the camera to where it covers the ronin,
     *  though he would be in the picture. The MACHINE does it at once, 0.1 s before the launch, on every step anew. The HUMAN needs 0.25 s from the
     *  beginning of the warning, is up to 0.1 s early or late, aims up to 10 degrees beside it and stays there. EARLY: he hides him as soon as he can react, 0.25 s into the
     *  warning, and keeps him hidden (the early machine finds the angle anew on every step). `fights`: 4 hearts, he walks up
     *  to him and strikes heavy ones; else he stands there and cannot die. */
    const hides = (name: string, o: { who: 'machine' | 'human' | 'early' | 'early machine' | 'nobody'; eyes: 'on him' | 'away'; fights: boolean; secs?: number; n?: number }) => {
      const N = o.n ?? 20, secs = o.secs ?? 60;
      const least = { draw: Infinity, cut: Infinity }; // the least of a warning the player had, of those that struck though hidden
      const sum = { bad: 0, soon: 0, never: 0, won: 0, died: 0, lost: 0, hurt: 0, time: 0, backs: 0, hid: 0 };
      for (let n = 0; n < N; n++) {
        const px = Math.sin(n * 1.3) * 1.2, pz = Math.cos(n * 1.3) * 1.2;
        const w = mk([ronin(100 + n * 7, P(0, 7))], P(0, 0), flatLevel([solid(box3(px - 0.35, 0, pz - 0.35, px + 0.35, 5, pz + 0.35))]), false);
        const h = (w.player as unknown as { health: { hp: number; max: number } }).health;
        h.hp = h.max = o.fights ? 4 : 99;
        const r = w.r[0], full = r.hp(), rng = new Rng(900 + n), eye = new GameEye(w.sim.physics, w.player, 0), eyes = watcher(w, r);
        w.alertAll();
        let t = 0, was = act(r), first = NaN, k = 0, at = 0, held: number | null = null;
        for (; k < secs * 60 && r.alive() && w.player.alive(); k++) {
          const a = act(r), kind = a === 'drawTell' ? 'draw' : a === 'cutTell' ? 'cut' : null;
          if (a !== was) {
            if ((was === 'drawTell' || was === 'cutTell') && a !== 'lunge' && a !== 'cut') sum.backs++;
            if ((a === 'lunge' || a === 'cut') && eyes.marks > 0) least[a === 'cut' ? 'cut' : 'draw'] = Math.min(least[a === 'cut' ? 'cut' : 'draw'], eyes.told);
            t = 0;
            held = null;
            if (kind) at = o.who === 'early' || o.who === 'early machine' ? 0.25 : o.who === 'human' ? Math.max(0.25, W[kind].tell - 0.1 + (rng.next() - 0.5) * 0.2) : W[kind].tell - 0.1;
          } else t += 1 / 60;
          was = a;
          const to = yawToward(w.player.pos, r.pos);
          if (kind && t >= at - 1e-9 && o.who !== 'nobody' && (o.who === 'machine' || o.who === 'early machine' || held === null)) {
            held = null;
            for (let q = 0; q < 72 && held === null; q++) {
              const yaw = to + (q % 2 ? 1 : -1) * Math.ceil(q / 2) * (Math.PI / 36);
              w.setCamera(yaw);
              const c = new GameEye(w.sim.physics, w.player, yaw).see(w.input()), s = signs(w, c, r, t);
              if (!s.arrow && !s.self) held = yaw;
            }
            if (held !== null && (o.who === 'human' || o.who === 'early')) held += (rng.next() - 0.5) * 2 * (Math.PI / 18);
            if (held === null && (o.who === 'human' || o.who === 'early')) held = o.eyes === 'on him' ? to : to + Math.PI; // (no such angle)
          }
          if (held !== null) sum.hid++;
          const look = held ?? (o.eyes === 'on him' ? to : to + Math.PI);
          w.setCamera(look);
          const gap = gapOf(w, r), i = w.input([], o.fights && k % 14 === 0 && gap <= 2.6 ? ['heavy'] : []);
          if (o.fights && gap > 1.7) i.move = { x: -Math.sin(to - look), y: Math.cos(to - look) };
          const shown = held !== null ? new GameEye(w.sim.physics, w.player, look).see(i) : eye.see(i);
          w.step(shown);
          eyes.step(shown);
          if (Number.isNaN(first) && hurts(w).some((e) => e.p.kind === 'enemyRush' || e.p.kind === 'enemySlash')) first = k / 60;
        }
        if (first <= 15) sum.soon++;
        sum.bad += eyes.bad.length + eyes.stray;
        if (Number.isNaN(first)) sum.never++;
        sum.won += +!r.alive();
        sum.died += +!w.player.alive();
        sum.lost += h.max - Math.max(0, w.player.hp());
        sum.hurt += full - Math.max(0, r.hp());
        sum.time += k / 60;
      }
      expect.soft(least.draw, `${name}: s of sign before a draw that struck`).toBeGreaterThanOrEqual(TOLD.draw - 1e-6);
      expect.soft(least.cut, `${name}: s of sign before a cut that struck`).toBeGreaterThanOrEqual(W.cut.tell - W.view.blink - 1e-6);
      console.log(`HIDES ${name}: struck within 15 s in ${sum.soon} of ${N}, never in ${sum.never}; ronin dead ${sum.won}, player dead ${sum.died}; on average ${(sum.time / N).toFixed(1)} s, hearts lost ${(sum.lost / N).toFixed(2)}, the ronin's health lost ${(sum.hurt / N).toFixed(0)}, attacks taken back ${(sum.backs / N).toFixed(1)}; struck though hidden, the least he was told: draw ${least.draw.toFixed(2)}, cut ${least.cut.toFixed(2)} s; ${sum.bad} steps with nothing to see, or with the mark for nothing`);
      return sum;
    };
    it.each(['on him', 'away'] as const)('a person who hides him at every launch, or 0.25 s into every warning (THE EARLY HIDER), his eyes %s else: struck within 15 s in 18 of 20, and never untouched for a minute', (eyes) => {
      // (the lead's bar. The early one fails it if a hidden attack is held or taken back: he was struck so soon in 8 to 10 of 20 only)
      for (const who of ['human', 'early'] as const) {
        const s = hides(`stands, eyes ${eyes}, ${who}`, { who, eyes, fights: false });
        expect.soft(s.soon, `${who}: struck within 15 s`).toBeGreaterThanOrEqual(18);
        expect.soft(s.never, `${who}: never struck`).toBe(0);
        expect.soft(s.bad, `${who}: steps with nothing to see, or with the mark for nothing`).toBe(0);
      }
    }, 240_000);
    it('A TRUNK CROSSES THE CAMERA as the launch is due: covered for 0.1 s, no mark; for 0.2 s, the mark after 0.1 s; he strikes on time in both', () => {
      // (fails without view.blink: the mark would flicker in watched duels; and if anything is still held for the view)
      for (const steps of [6, 12]) for (const id of [50, 57, 64]) {
        const why = `covered for ${steps} steps, ${id}`;
        const w = mk([ronin(id, P(0, 6.5))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        w.alertAll();
        const eyes = watcher(w, r);
        const tell = Math.round(W.draw.tell * 60);
        let n = -1; // steps into his draw, its lunge included
        let last = w.input();
        let launched = -1;
        const marked: number[] = []; // steps of cover after which the mark was up
        const look = () => {
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
          const b = back(6);
          // (the last step of the cover is the one on which he launches)
          w.sim.physics.setDynamicSolids(n >= tell - steps && n < tell ? [solid(box3(b.x - 0.3, 0, b.z - 0.3, b.x + 0.3, 6, b.z + 0.3))] : []);
          w.setCamera(a);
          return (last = Object.assign(w.input(), { cameraPos: back(8, 1.6) }));
        };
        w.run(12, look, () => {
          eyes.step(last);
          const a = act(r);
          if (a === 'drawTell' || (a === 'lunge' && n >= 0)) n++;
          if (a === 'lunge' && launched < 0) launched = n;
          if (eyes.up) marked.push(n - (tell - steps));
          return n >= 0 && a !== 'drawTell' && a !== 'lunge';
        });
        expect(launched, `${why}: launched on time`).toBe(tell);
        expect(marked, `${why}: steps of cover with the mark`).toEqual(steps === 6 ? [] : [7, 8, 9, 10, 11, 12]);
        expect(eyes.bad, why).toEqual([]);
      }
    });
    // SOL ON fdd0a3ba: three attacks with nothing to see for a step or more, red there
    it.each(['a post hides the end of his scabbard as a draw begins, his figure in full view', 'his first step of the lunge brings him into the picture, behind a wall',
      'the player steps back 2 m along the lane once the line is fixed'] as const)('NOT ONE STEP WITHOUT A SIGN: %s', (name) => {
      const kind = name.startsWith('a post') ? 'post' : name.startsWith('his first') ? 'launch' : 'back';
      for (const id of [50, 57, 64]) {
        const w = mk([ronin(id, P(0, 6.5))], P(0, 0), undefined, false);
        manyHearts(w);
        const r = w.r[0];
        w.alertAll();
        const eyes = watcher(w, r);
        let t = -1; // s into his draw, its lunge included
        let aspect = 16 / 9;
        let whole = false;
        let judged = false; // the step in question has come
        let last = w.input();
        const look = () => {
          if (kind === 'back' && act(r) === 'drawTell' && t >= 0.6) Object.assign(w.player.pos, { x: 0, z: -2 });
          const p = w.player.pos;
          const a = yawToward(p, r.pos);
          const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
          const solids: Solid[] = [];
          let eye = back(8, 1.6);
          let yaw = a;
          if (kind === 'post') {
            const q = cuePoints('draw', r.pos, r.yaw, 0)[2];
            const m = P(eye.x + (q.x - eye.x) * 0.4, eye.z + (q.z - eye.z) * 0.4, eye.y + (q.y - eye.y) * 0.4);
            solids.push(solid(box3(m.x - 0.05, m.y - 0.05, m.z - 0.05, m.x + 0.05, m.y + 0.05, m.z + 0.05)));
          } else if (kind === 'back') {
            const b = back(6);
            if (t >= 0) solids.push(solid(box3(b.x - 0.8, 0, b.z - 0.8, b.x + 0.8, 6, b.z + 0.8)));
          } else if (t >= 0) {
            // from the side: he stands just beyond the edge until he launches, and a wall hides all of his lane
            eye = P(9, 0, 1.6);
            yaw = -Math.PI / 2;
            solids.push(solid(box3(3, 0, 0.8, 3.4, 6, 12)));
          }
          w.sim.physics.setDynamicSolids(solids);
          w.setCamera(yaw);
          last = Object.assign(w.input(), { cameraPos: eye });
          if (kind === 'launch' && t >= 0 && act(r) === 'drawTell') {
            const v = place(w, last, { x: r.pos.x, y: r.pos.y + 1.2, z: r.pos.z });
            aspect = v.side / (v.depth * v.tan * 1.035);
          }
          if (kind === 'launch' && t >= 0) last.aspect = aspect;
          return last;
        };
        w.run(12, look, () => {
          const was = t;
          eyes.step(last);
          const a = act(r);
          t = a === 'drawTell' || (a === 'lunge' && t >= 0) ? t + (t < 0 ? 1 : 1 / 60) : -1;
          if (kind === 'post' && was < 0 && t >= 0) {
            whole = onScreen(w, r.pos, last).whole;
            judged = true;
            expect.soft(r.view().signHidden ?? false, `${id}: the mark on the first step`).toBe(true);
          }
          if (kind === 'launch' && a === 'lunge' && !judged) {
            judged = true;
            expect.soft(offScreen(w, r.pos, last), `${id}: still out of the picture`).toBe(false);
            expect.soft(r.view().signHidden ?? false, `${id}: the mark on the step he launches`).toBe(true);
          }
          return was >= 0 && t < 0;
        });
        if (kind === 'back') judged = w.log.some((e) => e.type === 'hit' && e.p.targetId === w.player.id && e.p.kind === 'enemyRush');
        expect(judged, `${id}: the case was played`).toBe(true);
        if (kind === 'post') expect(whole, `${id}: his figure in full view`).toBe(true);
        expect(eyes.bad, `${id}: steps with nothing to see`).toEqual([]);
        expect(eyes.stray, `${id}: steps with the mark and no attack`).toBe(0);
      }
    });
    it('COVERED TWICE IN ONE CUT, 0.1 s each: the first is forgiven, the second brings the mark at once: 0.4 s of its 0.5 s with a sign; a control that forgives each of them has less', () => {
      const least = (each: boolean) => {
        let told = Infinity;
        for (const id of [50, 57, 64]) {
          const w = mk([ronin(id, P(0, 2.4))], P(0, 0), undefined, false);
          manyHearts(w);
          const r = w.r[0];
          const his = r as unknown as { drawsInARow: number; forgiven: number };
          his.drawsInARow = 3; // (a cut comes first)
          w.alertAll();
          const eyes = watcher(w, r);
          let n = -1; // steps into his cut's tell
          let cut = false;
          let last = w.input();
          const look = () => {
            const p = w.player.pos;
            const a = yawToward(p, r.pos);
            const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
            const b = back(6);
            const covered = (n >= 5 && n < 11) || (n >= 15 && n < 21);
            w.sim.physics.setDynamicSolids(covered ? [solid(box3(b.x - 0.3, 0, b.z - 0.3, b.x + 0.3, 6, b.z + 0.3))] : []);
            if (each && !covered) his.forgiven = W.view.blink;
            w.setCamera(a);
            return (last = Object.assign(w.input(), { cameraPos: back(8, 1.6) }));
          };
          w.run(12, look, () => {
            eyes.step(last);
            if (act(r) === 'cutTell') n++;
            cut = act(r) === 'cut';
            return cut;
          });
          expect(cut, `${id}: he cut`).toBe(true);
          if (!each) expect(eyes.bad, `${id}: steps with nothing to see`).toEqual([]);
          told = Math.min(told, eyes.told);
        }
        return told;
      };
      const once = least(false);
      const control = least(true);
      console.log(`COVERED TWICE: ${once.toFixed(2)} s with a sign, ${control.toFixed(2)} s if each is forgiven`);
      expect(once).toBeGreaterThanOrEqual(W.cut.tell - W.view.blink - 1e-6);
      expect(control).toBeLessThan(W.cut.tell - W.view.blink - 1e-6);
    });
    it('NO MARK AT REST: a wall hides him, unaware, walking, suspicious, searching, on guard, or standing by while a red fights: it is never up but in a tell or lunge; 20 runs on a 16:9 screen, 20 on a phone held upright', () => {
      // (fails if the mark goes by the view alone, or outlives the attack)
      const STATES = ['unaware', 'walking', 'suspicious', 'searching', 'on guard', 'standing by'] as const;
      for (const aspect of [16 / 9, 9 / 19.5]) {
        const rest = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<(typeof STATES)[number], number>; // steps hidden in that state, no attack under way
        let marks = 0;
        for (let n = 0; n < 20; n++) {
          const state = STATES[n % STATES.length];
          const why = `run ${n}, ${state}, aspect ${aspect.toFixed(2)}`;
          const calm = state !== 'on guard' && state !== 'standing by';
          // (calm, he stands 14 m off with his back to the player, or walks to and fro across his view)
          const him = calm ? ronin(100 + n * 7, P(0, 14), 0, state === 'walking' ? { patrol: [P(6, 14), P(-6, 14)] } : {}) : ronin(100 + n * 7, P(0, state === 'on guard' ? 7 : 9));
          const w = mk([him, ...(state === 'standing by' ? [{ id: 61, kind: 'ninja', class: 'blade', pos: P(-3, 3), yaw: Math.PI, groupId: 5 } as EnemySpawn] : [])], P(0, 0), undefined, false);
          manyHearts(w);
          const r = w.r[0];
          const his = r as unknown as { standing: boolean; becomeSearching: (c: unknown) => void };
          if (state === 'suspicious') r.notice(w.ctx(), P(0, 22), 'noise');
          else if (state === 'searching') {
            r.notice(w.ctx(), P(0, 24), 'group');
            his.becomeSearching(w.ctx());
          } else if (!calm) w.alertAll();
          const eyes = watcher(w, r);
          let last = w.input();
          const look = () => {
            const p = w.player.pos;
            const a = yawToward(p, r.pos);
            const back = (m: number, y = 0) => P(p.x - Math.sin(a) * m, p.z - Math.cos(a) * m, y);
            const b = back(6);
            w.sim.physics.setDynamicSolids([solid(box3(b.x - 0.8, 0, b.z - 0.8, b.x + 0.8, 6, b.z + 0.8))]);
            w.setCamera(a);
            return (last = Object.assign(w.input(), { aspect, cameraPos: back(8, 1.6) }));
          };
          w.run(6, look, () => {
            eyes.step(last);
            if (eyes.up) marks++;
            const there = { unaware: r.awareness() === 'unaware', walking: Math.hypot(r.vel.x, r.vel.z) > 0.5, suspicious: r.awareness() === 'suspicious', searching: r.awareness() === 'searching', 'on guard': r.awareness() === 'alert' && r.guard() === 'deflect', 'standing by': his.standing };
            if (there[state] && !r.attacking() && !offScreen(w, r.pos, last) && !onScreen(w, r.pos, last).upper) rest[state]++;
          });
          expect.soft(eyes.stray, `${why}: steps with the mark and no attack`).toBe(0);
          expect.soft(eyes.bad, `${why}: steps with nothing to see`).toEqual([]);
        }
        console.log(`NO MARK AT REST, aspect ${aspect.toFixed(2)}: steps hidden and at rest ${JSON.stringify(rest)}; the mark up on ${marks} steps, all in his attacks`);
        for (const s of STATES) expect.soft(rest[s], `${s}: steps hidden`).toBeGreaterThan(60);
        expect.soft(marks, 'on guard and hidden he does draw, with the mark').toBeGreaterThan(0);
      }
    }, 120_000);
    /** A TRUNK KEPT BETWEEN THEM: 20 fights of 60 s. The player stays behind a thin trunk as the ronin sees it and strikes heavy within 2.6 m.
     *  Both are kept whole, so that each fight lasts its minute; `won` counts those in which the ronin would have lost all his health before
     *  the player four hearts. `longest` = s without an attack begun while a blow of the player's has landed within the last 5 s. */
    const kept = (name: string, clear: number) => {
      setTrunk({ clear });
      const sum = { longest: 0, over: 0, strikes: 0, begun: 0, hits: 0, bad: [] as string[], stray: 0, won: 0, lost: 0 };
      const each: number[] = [];
      for (let n = 0; n < 20; n++) {
        const w = mk([ronin(100 + n * 7, P(0, 7))], P(0.9, -1.2), flatLevel([solid(box3(-0.3, 0, -0.3, 0.3, 6, 0.3))]), false);
        manyHearts(w);
        const r = w.r[0];
        const eye = new GameEye(w.sim.physics, w.player, 0);
        w.alertAll();
        const eyes = watcher(w, r);
        let was = act(r);
        let quiet = 0; // s since he last began an attack
        let sinceHit = Infinity; // s since a blow of the player's last landed on him
        let longest = 0;
        let dealt = 0;
        let settled = false;
        let hp = w.player.hp();
        let lost = 0; // hearts, added up (they grow back)
        let seen = w.log.length;
        for (let k = 0; k < 3600; k++) {
          r.health.hp = r.health.max;
          const p = w.player.pos;
          const yaw = yawToward(p, r.pos);
          w.setCamera(yaw);
          const i = w.input([], k % 14 === 0 && gapOf(w, r) <= 2.6 ? ['heavy'] : []);
          const a = yawToward(r.pos, P(0, 0));
          const x = Math.sin(a) * 1.1 - p.x;
          const z = Math.cos(a) * 1.1 - p.z;
          const l = Math.hypot(x, z);
          const m = Math.min(1, l / 0.6) / Math.max(l, 1e-6); // (he slows down as he gets there)
          i.move = { x: (z * Math.sin(yaw) - x * Math.cos(yaw)) * m, y: (x * Math.sin(yaw) + z * Math.cos(yaw)) * m };
          eye.see(i);
          w.step(i);
          eyes.step(i);
          dealt += r.health.max - r.hp();
          lost += Math.max(0, hp - w.player.hp());
          hp = w.player.hp();
          if (!settled && (dealt >= r.health.max || lost >= 4)) {
            settled = true;
            if (lost < 4) sum.won++;
          }
          const now = act(r);
          if (now !== was && (now === 'lunge' || now === 'cut')) sum.strikes++;
          quiet += 1 / 60;
          sinceHit += 1 / 60;
          if (now !== was && now.endsWith('Tell')) {
            sum.begun++;
            quiet = 0;
          }
          for (const e of w.log.slice(seen)) {
            if (e.type !== 'hit' || e.p.targetId !== r.id || e.p.attackerId !== w.player.id) continue;
            sum.hits++;
            sinceHit = 0;
          }
          seen = w.log.length;
          if (sinceHit <= 5 + 1e-9) longest = Math.max(longest, quiet);
          was = now;
        }
        each.push(longest);
        sum.lost += lost;
        sum.bad.push(...eyes.bad.map((b) => `fight ${n}, ${b}`));
        sum.stray += eyes.stray;
      }
      sum.longest = Math.max(...each);
      sum.over = each.filter((s) => s >= 10).length;
      console.log(`A TRUNK KEPT BETWEEN THEM, ${name}: ${sum.longest.toFixed(1)} s at most without an attack while blows land (within 5 s), 10 s or more in ${sum.over} of 20 fights; player wins ${sum.won} of 20, ${(sum.lost / 20).toFixed(1)} hearts lost a minute, ${(sum.hits / 20).toFixed(1)} blows landed; ${(sum.strikes / 20).toFixed(1)} strikes of ${(sum.begun / 20).toFixed(1)} begun; ${sum.bad.length} steps with nothing to see, ${sum.stray} stray`);
      return sum;
    };
    it('A TRUNK KEPT BETWEEN THEM, heavy ones at him within 2.6 m, 20 fights of 60 s: never 10 s without an attack while blows land, 0 player wins, and no step with nothing to see', () => {
      // (fails without trunk.clear: the control below)
      const s = kept('with trunk.clear', TRUNK.clear);
      expect.soft(s.hits, 'the trick was played').toBeGreaterThan(20);
      expect.soft(s.won, 'player wins').toBe(0);
      expect.soft(s.longest, 's without an attack while blows land').toBeLessThan(10);
      expect.soft(s.bad, 'steps with nothing to see').toEqual([]);
      expect.soft(s.stray, 'steps with the mark for nothing').toBe(0);
    }, 240_000);
    it('A TRUNK KEPT BETWEEN THEM, a control with the cure off: 10 s and more without an attack, and the player wins', () => {
      const s = kept('cure off', 0);
      expect(s.longest).toBeGreaterThanOrEqual(10);
      expect(s.won).toBeGreaterThan(0);
    }, 240_000);
    it('A PLAYER WHO USES NO COVER notices nothing of the cure: six kinds of player, the same duel step for step with it on and off', () => {
      // (`after` 0: it may start with the first blow that lands, which is stricter than the game. Fails if it asks for less than something solid)
      type Move = { x: number; y: number; press?: 'attack' | 'heavy' | 'throw'; turn?: number };
      const KINDS: Record<string, (k: number, d: number) => Move> = {
        'light blows, in and out': (k) => ({ x: 0, y: k % 90 < 15 ? 1 : 0, press: k % 40 === 1 ? 'attack' : undefined }),
        'heavy ones, always at him': (k, d) => ({ x: 0, y: d > 1.8 ? 1 : 0, press: k % 14 === 0 && d <= 2.6 ? 'heavy' : undefined }),
        'circles him and strikes': (k, d) => ({ x: 0.7, y: d > 2.2 ? 0.7 : 0, press: k % 45 === 0 ? 'heavy' : undefined }),
        'backs away and strikes': (k, d) => ({ x: 0, y: -0.45, press: k % 14 === 0 && d <= 2.6 ? 'heavy' : undefined }),
        'shurikens from afar': (k, d) => ({ x: k % 240 < 120 ? 0.7 : -0.7, y: d < 6 ? -0.7 : 0, press: k % 50 === 0 ? 'throw' : undefined }),
        'heavy ones, half looking past him': (k, d) => ({ x: 0, y: d > 1.8 ? 1 : 0, press: k % 14 === 0 && d <= 2.6 ? 'heavy' : undefined, turn: 0.75 * Math.sin(k / 40) }),
      };
      let ready = 0; // steps on which the cure might have begun but for the cover
      for (const [kind, plays] of Object.entries(KINDS)) {
        const run = (on: boolean) => {
          setTrunk(on ? { after: 0, clear: TRUNK.clear || 3.5 } : { after: 0, clear: 0 });
          const out: string[] = [];
          let begun = 0;
          for (const id of [50, 57, 64]) {
            const w = mk([ronin(id, P(0, 6))], P(0, 0), undefined, false);
            manyHearts(w);
            const r = w.r[0];
            const his = r as unknown as { stalled: (c: unknown, at: Vec3) => boolean };
            const eye = new GameEye(w.sim.physics, w.player, 0);
            w.alertAll();
            for (let k = 1; k <= 1500; k++) {
              r.health.hp = r.health.max;
              const q = plays(k, gapOf(w, r));
              w.setCamera(yawToward(w.player.pos, r.pos) + (q.turn ?? 0));
              const i = w.input([], q.press ? [q.press] : []);
              i.move = { x: q.x, y: q.y };
              w.step(eye.see(i));
              if (on && his.stalled(w.ctx(), w.player.pos)) ready++;
              out.push(`${r.pos.x} ${r.pos.z} ${r.yaw} ${act(r)} ${r.guard()} ${r.hp()} ${w.player.pos.x} ${w.player.pos.z} ${w.player.hp()}`);
            }
            begun += r.stats.draws + r.stats.cuts + r.stats.throws;
          }
          return { out, begun };
        };
        const on = run(true);
        const off = run(false);
        expect.soft(on.begun, `${kind}: they did fight`).toBeGreaterThan(3);
        expect.soft(on.out.findIndex((x, k) => x !== off.out[k]), `${kind}: the first step that differs`).toBe(-1);
      }
      expect.soft(ready, 'steps on which a blow had landed and he had begun nothing since').toBeGreaterThan(100);
    }, 240_000);
    it('begins no draw unseen while a 4th other enemy is alert (his arrow is not certain); with three he does', () => {
      for (const others of [3, 4]) {
        const far = [P(-70, -70), P(70, -70), P(-60, -70), P(60, -70)].map((at, k): EnemySpawn => ({ id: 90 + k, kind: 'ninja', class: 'blade', pos: at, yaw: 0, groupId: 77 + k }));
        const w = mk([ronin(50, P(0, 7)), ...far], P(0, 0), undefined, false);
        // (they stay as they are, where they are)
        for (const e of w.enemies.slice(1)) (e as unknown as { update: () => void }).update = () => {};
        manyHearts(w);
        for (const e of w.enemies.slice(0, 1 + others)) e.notice(w.ctx(), { ...w.player.pos }, 'group');
        expect(w.enemies.slice(1).filter((e) => e.view().awareness === 'alert')).toHaveLength(others);
        const r = w.r[0];
        w.run(8, () => {
          w.setCamera(yawToward(w.player.pos, r.pos) + Math.PI);
          return w.input();
        });
        if (others === 3) expect(r.stats.unseenDraws, '3 others').toBeGreaterThan(0);
        else expect(r.stats.draws, '4 others').toBe(0);
      }
    });
    it('goes home with his eyes on a player who waits beyond the edge', () => {
      const { w, r } = flee(57, 8, ['forward', 'sprint'], { seconds: 4 });
      Object.assign(w.player.pos, { x: 0, y: 0.01, z: 34 });
      let off = 0;
      let still = 0;
      w.run(9, undefined, () => {
        const toPost = Math.hypot(r.pos.x, r.pos.z + 8);
        if (toPost > 1.5 && Math.hypot(r.vel.x, r.vel.z) < 0.3) still += 1 / 60;
        if (Math.hypot(r.vel.x, r.vel.z) > 1 && r.view().anim === 'walk' && Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos))) > 0.6) off++;
      });
      console.log(`walking home: ${(off / 60).toFixed(1)} s with his face off the player, ${still.toFixed(1)} s standing, ${Math.hypot(r.pos.x, r.pos.z + 8).toFixed(1)} m from his post after 9 s`);
      expect(still).toBeLessThan(2.2);
      expect(off / 60).toBeLessThan(0.7);
    });
    it('a player who gets away over the edge of his ground takes a shuriken along, at most two, with the tell', () => {
      let threw = 0;
      for (let s = 0; s < 8; s++) {
        const { w, r } = flee(50 + s * 7, 8, ['forward', 'sprint'], { seconds: 6 });
        const tells = w.events('enemyTelegraph', (p) => p.enemyId === r.id && p.kind === 'throw');
        expect(r.stats.throws).toBeLessThanOrEqual(2);
        expect(tells.length).toBeGreaterThanOrEqual(r.stats.throws);
        if (r.stats.throws) threw++;
      }
      console.log(`over the edge: a shuriken after ${threw} of 8`);
      expect(threw).toBeGreaterThan(4);
    });
    it('one who sprints is kept up with, never gained on by more than 1 m over 30 m; at most two shurikens', () => {
      for (let s = 0; s < 6; s++) {
        let from = NaN;
        let least = Infinity;
        const { r } = flee(50 + s * 7, 12, ['forward', 'sprint'], { wide: true, seconds: 5, each: (w, r) => {
          if (r.view().anim !== 'sprint' || Math.hypot(r.vel.x, r.vel.z) < 12) return;
          const d = gapOf(w, r);
          if (Number.isNaN(from)) from = d;
          least = Math.min(least, d);
        } });
        expect(from, 'he sprints').not.toBeNaN();
        expect(from - least).toBeLessThanOrEqual(1);
        expect(r.stats.throws).toBeLessThanOrEqual(2);
      }
    });
    it('never leaves his ground: 30 m from his post, 16 m from the post of another living group; there he stops, faces the player and goes home', () => {
      for (const [name, others, far] of [['alone', [], 30], ['another group ahead', [{ id: 90, kind: 'ninja', pos: P(0, 26), yaw: 0, groupId: 77 } as EnemySpawn], 30]] as const) {
        let out = 0;
        let near = Infinity;
        const lv = flatLevel();
        const { w, r } = flee(57, 10, ['forward', 'sprint'], { seconds: 6, others: [...others], level: { ...lv, spawns: { ...lv.spawns, enemies: [...others] } }, each: (_w, r) => {
          out = Math.max(out, Math.hypot(r.pos.x - 0, r.pos.z + 10));
          near = Math.min(near, Math.hypot(r.pos.x, r.pos.z - 26));
        } });
        console.log(`${name}: ${out.toFixed(1)} m from his post at the farthest${others.length ? `, ${near.toFixed(1)} m from the other post` : ''}`);
        expect(out).toBeLessThanOrEqual(far);
        if (others.length) expect(near).toBeGreaterThanOrEqual(16);
        else expect(out).toBeGreaterThan(24);
        Object.assign(w.player.pos, { x: 0, y: 0.01, z: 75 });
        const t = w.sim.time;
        expect(until(w, () => Math.hypot(r.pos.x, r.pos.z + 10) < 1, 14), `${name}: home`).toBe(true);
        console.log(`${name}: home ${(w.sim.time - t).toFixed(1)} s after the player was gone`);
        expect(w.sim.time - t).toBeLessThan(10);
      }
    });
    it('given boxes he keeps to them (the L-shaped yard of the stables), the far end too, and comes to rest inside', () => {
      const yard = [box3(-17, -1, -3, 20, 5, 46), box3(-40, -1, 6, -17, 5, 46)];
      const inside = (q: { x: number; z: number }) => yard.some((b) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z);
      let farthest = 0;
      let least = Infinity;
      for (const [id, h, from] of [[50, 0, P(0, 10)], [57, Math.PI / 2, P(5, 10)], [64, -Math.PI / 2, P(-6, 20)], [71, -2.4, P(-10, 30)], [78, Math.PI, P(-25, 30)]] as const) {
        for (const keys of [['forward'], ['forward', 'sprint']]) {
          const w = mk([{ ...ronin(id, P(0, 0)), ground: yard } as EnemySpawn], from, undefined, false);
          manyHearts(w);
          const r = w.r[0];
          Object.assign(r.pos, { x: from.x - Math.sin(h) * 9, z: from.z - Math.cos(h) * 9 });
          if (!inside(r.pos)) Object.assign(r.pos, { x: 0, z: 0 });
          w.setCamera(h);
          r.notice(w.ctx(), { ...w.player.pos }, 'group');
          w.run(9, () => Object.assign(w.input(keys as never), { aimDir: { x: Math.sin(h), y: 0, z: Math.cos(h) } }), () => {
            expect(inside(r.pos), `${keys.join('+')} heading ${h.toFixed(1)}: at ${r.pos.x.toFixed(1)}, ${r.pos.z.toFixed(1)}`).toBe(true);
            farthest = Math.max(farthest, Math.hypot(r.pos.x, r.pos.z));
            for (const b of yard) if (r.view().anim === 'skid' && r.pos.x > b.min.x && r.pos.x < b.max.x) least = Math.min(least, b.max.z - r.pos.z);
          });
        }
      }
      console.log(`the yard: ${farthest.toFixed(1)} m from his post at the farthest; braking he came within ${least.toFixed(1)} m of the far edge`);
      expect(farthest).toBeGreaterThan(30);
    });
    it('the level check: a post outside the ground drawn for him is a problem, one inside is not', () => {
      const at = (pos: Vec3) => roninPostProblems({ ...flatLevel(), spawns: { ...flatLevel().spawns, enemies: [{ ...ronin(50, pos), ground: [box3(-5, 0, -5, 5, 3, 5)] } as EnemySpawn] } });
      expect(at(P(0, 0))).toEqual([]);
      expect(at(P(9, 0))).toEqual([expect.stringContaining('outside his own ground')]);
    });
    it('a player beyond his ground throws shurikens and Fire for a minute and does him no harm: 20 stands', () => {
      let worst = 0;
      for (let s = 0; s < 20; s++) {
        const w = mk([ronin(50 + s * 7, P(0, 0))], P(Math.sin(s) * 2, 24), undefined, false);
        w.player.grantAbility?.('fire');
        manyHearts(w);
        const r = w.r[0];
        w.alertAll();
        let k = 0;
        let hp = -1;
        for (let n = 0; n < 60 * 60; n++) {
          // out of his ground before the first throw
          Object.assign(w.player.pos, { x: Math.sin(s) * 2, z: 31.5 + (s % 5) });
          if (n < 90) {
            w.step(w.input());
            hp = r.hp();
            continue;
          }
          w.setCamera(yawToward(w.player.pos, r.pos));
          const i = w.input();
          if (++k % 30 === 1) (s % 2 ? (i.pressed.ability2 = i.down.ability2 = true) : (i.pressed.throw = i.down.throw = true));
          w.step(i);
        }
        worst = Math.max(worst, hp - r.hp());
        expect(Math.hypot(r.pos.x, r.pos.z)).toBeLessThanOrEqual(30);
      }
      console.log(`from beyond his ground: ${worst} health at worst in a minute`);
      expect(worst).toBe(0);
    });
    /** He himself with his legs driven: every step `v` m/s along `yaw` (0: he stands), through his own `integrate`. Alert, but he
     *  decides nothing. Short runs only: he does not look after the player. */
    const drive = (w: World, r: WandererActor, from: Vec3, yaw: number, v: number, each: () => void, before?: () => void) => {
      const legs = r as unknown as { combat: () => void; wish: { x: number; z: number } };
      let go = 0;
      legs.combat = () => void (legs.wish = { x: Math.sin(yaw) * go, z: Math.cos(yaw) * go });
      r.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.run(0.5); // (past his start as he notices the player)
      Object.assign(r.pos, { x: from.x, z: from.z });
      Object.assign(r.vel, { x: 0, y: 0, z: 0 });
      go = v;
      w.run(2, () => {
        before?.();
        return w.input();
      }, each);
    };
    /** Another group's man at his post, who never stirs. */
    const other = (at: Vec3) => ({ id: 90, kind: 'ninja', pos: at, yaw: 0, groupId: 77 }) as EnemySpawn;
    const beside = (his: EnemySpawn, at: Vec3, player: Vec3) => {
      const lv = flatLevel();
      const w = mk([his, other(at)], player, { ...lv, spawns: { ...lv.spawns, enemies: [other(at)] } });
      (w.enemies[1] as unknown as { update: () => void }).update = () => {};
      manyHearts(w);
      return w;
    };
    it('the inner corner of an L-shaped ground: never outside it on any step, at a walk and at a sprint, a wall in his way or not', () => {
      const yard = [box3(-20, -1, -20, 20, 5, 0), box3(-20, -1, 0, 0, 5, 20)]; // the corner at (0, 0), x > 0 and z > 0 is not his
      const inside = (q: Vec3) => yard.some((b) => q.x >= b.min.x && q.x <= b.max.x && q.z >= b.min.z && q.z <= b.max.z);
      const wall = solid(box3(-4, 0, -1.4, 6, 4, -0.395)); // its face just short of the corner: from the arm beyond it z is blocked
      const to = (x: number, z: number) => Math.atan2(x, z);
      for (const [name, from, yaw, solids] of [
        ['along the first arm', P(-3, -0.05), to(10, 1), []],
        ['along the second arm', P(-0.05, 3), to(1, -10), []],
        ['diagonally from inside', P(-2.1, -2.1), to(1, 1), []],
        ['across it, from the second arm to the first', P(-2, 1), to(2, -1), []],
        ['across it, from the first arm to the second', P(1, -2), to(-1, 2), []],
        ['from the second arm, z blocked by a wall', P(-2, 0.01), to(4, -3), [wall]],
      ] as const)
        for (const v of [W.walkSpeed, W.chase.speed])
          for (const shift of [0, 0.03, 0.07, 0.11, 0.17]) {
            const w = mk([{ ...ronin(50, P(-10, -10), 0), ground: yard } as EnemySpawn], P(-15, -5), flatLevel([...solids]), false);
            const r = w.r[0];
            let near = Infinity;
            const at = P(from.x - Math.sin(yaw) * shift, solids.length ? from.z : from.z - Math.cos(yaw) * shift);
            drive(w, r, at, yaw, v, () => {
              expect(inside(r.pos), `${name}, ${v} m/s, ${shift}: at ${r.pos.x.toFixed(3)}, ${r.pos.z.toFixed(3)}`).toBe(true);
              near = Math.min(near, Math.hypot(r.pos.x, r.pos.z));
            });
            expect(near, `${name}, ${v} m/s: he came to the corner`).toBeLessThan(1);
          }
    });
    it('a body that leans on him does not push him off his ground', () => {
      const w = mk([{ ...ronin(50, P(0, 0), 0), ground: [box3(-20, -1, -20, 20, 5, 10)] } as EnemySpawn], P(0, 5), undefined, false);
      const r = w.r[0];
      drive(w, r, P(0, 9.99), 0, 0, () => expect(r.pos.z).toBeLessThanOrEqual(10), () => void Object.assign(w.player.pos, { x: 0, z: r.pos.z - 0.5 }));
    });
    it("a grazing pass along another group's 16 m: never inside it, at a walk and at a sprint", () => {
      for (const v of [W.walkSpeed, W.chase.speed])
        for (const x of [15.5, 15.7, 15.9, 15.99, 16])
          for (const slant of [-0.1, 0, 0.1]) {
            const w = beside(ronin(50, P(24, 0), 0), P(0, 0), P(30, -4));
            const r = w.r[0];
            const from = P(x, -4.5);
            if (Math.hypot(from.x, from.z) < 16) from.x = Math.sqrt(16.01 ** 2 - 4.5 ** 2);
            let near = Infinity;
            drive(w, r, from, slant, v, () => {
              near = Math.min(near, Math.hypot(r.pos.x, r.pos.z));
              expect(near, `from x ${from.x.toFixed(2)}, ${v} m/s, slant ${slant}`).toBeGreaterThanOrEqual(16);
            });
            expect(near).toBeLessThan(18);
          }
    });
    it("a post 10 m from another group's: he stands at home, fights, comes home again, and is never nearer to that post than home is", () => {
      const w = beside(ronin(50, P(0, 0)), P(0, 10), P(0, -40));
      const r = w.r[0];
      let near = Infinity;
      const each = () => void (near = Math.min(near, Math.hypot(r.pos.x, r.pos.z - 10)));
      w.run(1, undefined, each);
      expect(Math.hypot(r.pos.x, r.pos.z), 'at home').toBeLessThan(0.4);
      Object.assign(w.player.pos, { x: 0, y: 0.01, z: -6 });
      r.notice(w.ctx(), { ...w.player.pos }, 'group');
      w.run(20, undefined, each);
      expect(r.stats.draws + r.stats.cuts, 'he fights').toBeGreaterThan(0);
      // the player beside that post, off his ground
      const lure = () => {
        Object.assign(w.player.pos, { x: 4, z: 5 });
        return w.input();
      };
      w.run(6, lure, each);
      const home = until(w, () => {
        each();
        return Math.hypot(r.pos.x, r.pos.z) < 0.7;
      }, 30, lure);
      expect(home, 'home again').toBe(true);
      expect(near).toBeGreaterThanOrEqual(10 - 0.01);
    });
    /** The player stands at `at` whatever happens, his eyes on the ronin, and from 1.5 s on throws twice a second, a shuriken and Fire in turn. */
    const besiege = (w: World, r: WandererActor, at: Vec3, seconds: number) => {
      w.player.grantAbility?.('fire');
      manyHearts(w);
      w.alertAll();
      const hp = r.hp();
      for (let n = 0; n < seconds * 60; n++) {
        Object.assign(w.player.pos, { x: at.x, z: at.z });
        const a = yawToward(w.player.pos, r.pos);
        w.setCamera(a);
        const verb = (n / 30) % 2 === 1 ? 'throw' : 'ability2';
        const i = n >= 90 && n % 30 === 0 ? w.input([verb], [verb]) : w.input();
        i.cameraPos = { x: at.x - Math.sin(a) * 3, y: w.player.pos.y + 1.6, z: at.z - Math.cos(a) * 3 };
        w.step(i);
      }
      return { lost: hp - r.hp(), hits: hurts(w).filter((e) => e.p.attackerId === r.id).length };
    };
    it('no free damage: he stands at the edge of his ground, the player 2.3 m outside it with shurikens and Fire for a minute: 20 stands', () => {
      let worst = 0;
      let turned = 0;
      for (let s = 0; s < 20; s++) {
        const a = (s / 20) * Math.PI * 2;
        const at = (m: number) => P(Math.sin(a) * m, Math.cos(a) * m);
        const w = mk([ronin(50 + s * 7, P(0, 0), a)], at(32.3), undefined, false);
        const r = w.r[0];
        Object.assign(r.pos, { x: at(29.4).x, z: at(29.4).z });
        worst = Math.max(worst, besiege(w, r, at(32.3), 60).lost);
        turned += r.stats.blocks;
      }
      console.log(`2.3 m outside his edge: ${worst} health at worst in a minute, ${turned} throws turned aside`);
      expect(turned, 'the throws did reach him').toBeGreaterThan(20);
      expect(worst).toBe(0);
    }, 120_000);
    it('no free damage at any distance from the edge: either he loses nothing or he hits the player', () => {
      for (const out of [0.5, 1, 1.5, 1.8, 2, 2.2, 2.4]) {
        const w = mk([{ ...ronin(50, P(0, 0), 0), ground: [box3(-20, -1, -20, 20, 5, 10)] } as EnemySpawn], P(0, 10 + out), undefined, false);
        const r = w.r[0];
        Object.assign(r.pos, { x: 0, z: 9.7 });
        const { lost, hits } = besiege(w, r, P(0, 10 + out), 60);
        console.log(`${out} m outside: he lost ${lost} and hit the player ${hits} times`);
        expect.soft(lost === 0 || hits > 0, `${out} m outside: lost ${lost}, hits ${hits}`).toBe(true);
      }
    }, 120_000);
    it('the player turns berserk while he sprints after him: from the next step his guard is up, and a light swing at his front takes nothing', () => {
      const { w, r } = flee(57, 10, ['forward'], { wide: true, seconds: 6, until: (r) => r.view().anim === 'sprint' });
      expect(r.view().anim).toBe('sprint');
      w.player.grantAbility?.('berserk');
      let running = false;
      let n = 0;
      expect(until(w, () => w.player.view().berserk === true, 2, () => {
        running = (r as unknown as { chase: unknown }).chase !== null;
        return n++ % 4 === 1 ? w.input(['forward', 'ability1'], ['ability1']) : w.input(['forward']);
      })).toBe(true);
      expect(running, 'in the middle of the sprint').toBe(true);
      for (let k = 0; k < 6; k++) {
        w.step(w.input(['forward']));
        expect(r.guard(), `step ${k + 1}`).toBe('deflect');
      }
      Object.assign(w.player.pos, { x: r.pos.x + Math.sin(r.yaw) * 1.6, z: r.pos.z + Math.cos(r.yaw) * 1.6 });
      const hp = r.hp();
      strike(w, r, 'swipe');
      expect(r.hp()).toBe(hp);
    });
    it('changes nothing in a duel in which nobody runs away: the same step for step with and without it', () => {
      const fights: WandererActor[] = [];
      let far = 0;
      const run = (on: boolean) => {
        (W.chase as { on: boolean }).on = on;
        try {
          const out: string[] = [];
          for (const id of [50, 57, 64]) {
            const w = mk([ronin(id, P(0, 6))], P(0, 0));
            manyHearts(w);
            w.alertAll();
            fights.push(w.r[0]);
            let k = 0;
            // (by turns a step at him and one back: the duel stays where it is, far from the edge of his ground, which the switch turns off too)
            w.run(25, () => (++k % 90 < 15 ? w.input([k % 180 < 90 ? 'forward' : 'back']) : k % 40 === 1 ? w.input([], ['attack']) : w.input()), () => {
              far = Math.max(far, Math.hypot(w.r[0].pos.x, w.r[0].pos.z - 6));
              out.push(`${w.r[0].pos.x} ${w.r[0].pos.z} ${w.r[0].yaw} ${act(w.r[0])} ${w.r[0].hp()}`);
            });
          }
          return out;
        } finally {
          (W.chase as { on: boolean }).on = true;
        }
      };
      const a = run(true);
      for (const r of fights) expect(r.stats.chases).toBe(0); // (nobody ran away)
      expect(far, 'm from his post at most').toBeLessThan(25);
      const b = run(false);
      expect(a.findIndex((x, k) => x !== b[k])).toBe(-1);
    });
  });
  // A DEATH TAKES THE WORLD BACK (the user): whoever died since the last save stands at his post again, as at load. The game's own
  // way (game/resume.ts): retire, out of the actor list, the same spawn made anew
  for (const how of ['killed', 'broken off in the middle of a duel', 'broken off while the player is berserk'] as const)
    it(`spawned anew at the same post (${how}) he is as on the first day, step for step`, () => {
      const spawn = ronin(50, P(0, 0), Math.PI);
      const meet = (w: World) => {
        // the player well out of his sight, then coming up in front of him
        const r = new WandererActor({ ...spawn, pos: { ...spawn.pos } }, { shuriken: w.kit.shuriken });
        Object.assign(w.player.pos, { x: 0, y: 0.01, z: -40 });
        Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
        w.setCamera(0);
        w.sim.add(r);
        const first = { hp: r.hp(), aware: r.awareness(), guard: r.guard(), stats: JSON.stringify(r.stats) };
        const trace: string[] = [];
        w.run(1, undefined, () => void trace.push([r.awareness(), act(r), r.pos.x, r.pos.z, r.yaw].join(' ')));
        Object.assign(w.player.pos, { x: 0, y: 0.01, z: -8 });
        w.run(8, undefined, () => void trace.push([r.awareness(), act(r), r.pos.x.toFixed(6), r.pos.z.toFixed(6), r.yaw.toFixed(6), r.guard(), r.view().stance].join(' ')));
        return { first, trace };
      };
      const old = mk([{ ...spawn, pos: { ...spawn.pos } }], P(0, -7), undefined, false);
      manyHearts(old);
      old.player.grantAbility?.('berserk');
      const r = old.r[0];
      old.alertAll();
      old.run(4);
      if (how === 'killed') {
        while (r.alive()) strike(old, r, 'heavy', { heavy: true, pierce: true, damage: 200 });
        old.run(0.5);
      }
      if (how.endsWith('berserk')) {
        let n = 0;
        until(old, () => old.player.view().berserk === true, 2, () => (n++ % 4 === 1 ? old.input(['ability1'], ['ability1']) : old.input()));
        old.run(6);
      } else expect(r.awareness() === 'alert' || !r.alive()).toBe(true);
      r.retire(old.ctx());
      old.sim.actors = old.sim.actors.filter((a) => a !== (r as unknown));
      const again = meet(old);
      const fresh = mk([], P(0, -40), undefined, false);
      manyHearts(fresh);
      const day1 = meet(fresh);
      expect(again.first).toEqual(day1.first);
      expect(again.first.aware).toBe('unaware');
      expect(again.trace).toEqual(day1.trace);
      expect(day1.trace.some((t) => t.startsWith('alert'))).toBe(true); // (a fight did begin)
    });
  it('reports the whole fight as finite numbers, and leaves the ground only to leap or for a light hop', () => {
    const w = mk([ronin(50, P(0, 8))], P(0, 0));
    manyHearts(w);
    w.alertAll();
    w.run(40, undefined, () => {
      const r = w.r[0];
      expect(Number.isFinite(r.pos.x + r.pos.y + r.pos.z + r.yaw)).toBe(true);
      expect(r.pos.y).toBeGreaterThan(-0.05);
      // (a light hop: 3.4 m/s up is 0.18 m, and he says so)
      expect(r.pos.y).toBeLessThan(act(r) === 'leap' ? W.leap.height + 0.1 : r.view().footwork === 'hop' ? 0.2 : 0.1);
    });
    expect(w.r[0].stats.draws).toBeGreaterThan(1);
    expect(w.r[0].stats.cuts).toBeGreaterThan(0);
  });
});

describe('KEEPER ENTRANCE (garden battle: enter / skipEnter)', () => {
  const CLEAR = W.radius + BODY_SIZE.player.radius;
  /** The bridge: a deck 0.5 m up, 4 m wide, its middle at z = 0. */
  const bridge = () => flatLevel([solid(box3(-2, 0, -9, 2, 0.5, 9))]);
  const MID = P(0, 0, 0.5);
  const steps = (secs: number) => Math.ceil(secs * 60 - 1e-6);
  const apart = (w: World, r: WandererActor) => Math.hypot(w.player.pos.x - r.pos.x, w.player.pos.z - r.pos.z);
  const facing = (w: World, r: WandererActor) => Math.abs(angleDiff(r.yaw, yawToward(r.pos, w.player.pos)));
  /** Over, and ready to fight: nothing has begun yet. */
  const ready = (w: World, r: WandererActor, what: string) => {
    expect(r.awareness(), what).toBe('alert');
    expect(r.guard(), what).toBe('deflect');
    expect(r.view().stance, what).toBe('guard');
    expect(act(r), what).toBe('none');
    expect(r.attacking(), what).toBe(false);
    expect(Math.hypot(r.vel.x, r.vel.y, r.vel.z), what).toBe(0);
    expect(facing(w, r), what).toBeLessThan(0.2);
  };
  /** A light blow glances off his guard, a heavy one breaks it: as ever. */
  const fights = (w: World, r: WandererActor, what: string) => {
    const hp = r.hp();
    expect(strike(w, r, 'swipe'), what).toMatchObject({ applied: false, deflected: true });
    expect(strike(w, r, 'heavy', { heavy: true, pierce: true }), what).toMatchObject({ applied: true, damage: 10 });
    expect(r.hp(), what).toBe(hp - 10);
    expect(act(r), what).toBe('stagger');
  };
  const BLOWS: [HitKind, Partial<MechanicsHitInfo>][] = [['swipe', {}], ['heavy', { heavy: true, pierce: true }], ['shuriken', {}], ['spin', {}], ['legSweep', {}], ['launcher', { pierce: true }], ['fire', { thrown: true }]];

  it('20 plays with the player on the middle of the bridge: nobody is hurt, nothing is parried or announced, he stops short, and then he fights', () => {
    for (let k = 0; k < 20; k++) {
      const side = k % 2 ? -1 : 1;
      const from = P(((k % 5) - 2) * 0.5, side * (1.8 + k * 0.33), 0.5);
      const swings = k % 4 >= 2; // (the player's own sword; else blows of every kind delivered to him)
      const what = `play ${k}`;
      const w = mk([ronin(50 + k, P(0, 8, 0.5))], MID, bridge());
      const r = w.r[0];
      if (k >= 10) w.run(0.5); // (some have stood there for a while, some have never taken a step)
      const dur = r.enter(w.ctx(), from, MID);
      expect(dur, what).toBeGreaterThanOrEqual(2 - 1e-9);
      expect(dur, what).toBeLessThanOrEqual(3 + 1e-9);
      expect(Math.hypot(r.pos.x - from.x, r.pos.z - from.z), what).toBeLessThan(1e-6);
      const hp = r.hp();
      const log = w.log.length;
      const anims = new Set<string>();
      const n = steps(dur);
      let drawn = 0;
      for (let i = 0; i < n; i++) {
        w.step(swings && i % 20 === 0 ? w.input(['attack'], ['attack']) : w.input());
        const d = apart(w, r);
        if (!swings) expect(d, `${what}, step ${i}`).toBeGreaterThanOrEqual(CLEAR + 0.3);
        else if (d < CLEAR + 0.39) // (the swing's own step brought the player nearer: he comes no nearer himself)
          expect((r.vel.x * (w.player.pos.x - r.pos.x) + r.vel.z * (w.player.pos.z - r.pos.z)) / d, `${what}, step ${i}`).toBeLessThanOrEqual(1e-6);
        expect(r.attacking(), what).toBe(false);
        expect(r.pos.y, what).toBeGreaterThan(0.45);
        if (i === n - 1) break; // (over on this very step)
        const v = r.view();
        anims.add(v.anim);
        if (v.anim === 'alerted') {
          expect(v.animProgress, what).toBeGreaterThanOrEqual(drawn);
          drawn = v.animProgress;
          expect(Math.hypot(r.vel.x, r.vel.z), what).toBe(0);
        }
        expect(r.guard(), what).toBe('open');
        expect(v.signHidden, what).toBeUndefined();
        expect(v.telegraph, what).toBeUndefined();
        expect(v.parry, what).toBeUndefined();
        if (!swings && i % 6 === 0) {
          const [kind, extra] = BLOWS[(i / 6) % BLOWS.length];
          const res = strike(w, r, kind, extra);
          expect(res, `${what}, ${kind}`).toMatchObject({ applied: false, damage: 0 });
          expect(res.deflected, `${what}, ${kind}`).toBeFalsy();
        }
      }
      expect(anims.has('walk'), what).toBe(true);
      expect(drawn, what).toBeGreaterThan(0.9);
      const seen = w.log.slice(log);
      expect(seen.filter((e) => e.type === 'enemyTelegraph'), what).toHaveLength(0);
      expect(seen.filter((e) => e.type === 'hit' && (e.p.targetId === w.player.id || e.p.targetId === r.id)), what).toHaveLength(0);
      expect(seen.filter((e) => e.type === 'deflect' && e.p.guard === true), what).toHaveLength(0);
      expect(r.hp(), what).toBe(hp);
      expect(r.stats.blocks, what).toBe(0);
      ready(w, r, what);
      fights(w, r, what);
    }
  });

  it('nobody in the way: he walks all the way, and turns to the player', () => {
    const w = mk([ronin(50, P(0, 8, 0.5))], P(0, -5, 0.5), bridge());
    const r = w.r[0];
    const dur = r.enter(w.ctx(), P(0, 5, 0.5), MID);
    for (let i = 0; i < steps(dur); i++) w.step();
    expect(Math.hypot(r.pos.x - MID.x, r.pos.z - MID.z)).toBeLessThan(0.05);
    ready(w, r, 'the free bridge');
  });

  it('skipEnter: at any moment of it he stands at its end, short of a player who is there, and fights at once', () => {
    for (const he of [MID, P(0, -4, 0.5)])
      for (const after of [0, 0.3, 1, 1.9]) {
        const what = `player at z ${he.z}, after ${after} s`;
        const w = mk([ronin(50, P(0, 8, 0.5))], he, bridge());
        const r = w.r[0];
        r.enter(w.ctx(), P(0, 4, 0.5), MID);
        w.run(after);
        r.skipEnter(w.ctx());
        if (he === MID) {
          expect(apart(w, r), what).toBeGreaterThanOrEqual(CLEAR + 0.3);
          expect(apart(w, r), what).toBeLessThan(CLEAR + 0.6);
        } else expect(Math.hypot(r.pos.x - MID.x, r.pos.z - MID.z), what).toBeLessThan(1e-6);
        expect(r.pos.y, what).toBeCloseTo(0.5, 1);
        ready(w, r, what);
        fights(w, r, what);
      }
  });

  it('begun in the middle of a warning, it takes the warning back and frees the shared turn', () => {
    const spawn = ronin(50, P(0, 8));
    const level: Level = { ...flatLevel(), battles: [{ groupId: 5, gap: 0.4 }] };
    level.spawns = { ...level.spawns, enemies: [spawn] };
    const w = mk([spawn], P(0, 0), level);
    const r = w.r[0];
    w.alertAll();
    expect(until(w, () => act(r) === 'drawTell')).toBe(true);
    const turn = squadFor(w.sim.physics, 5).turn!;
    expect(turn.current()).toBe(r.id);
    const dur = r.enter(w.ctx(), P(0, 6), P(0, 2));
    expect(r.attacking()).toBe(false);
    expect(turn.current()).toBeNull();
    const n = hurts(w).length;
    for (let i = 0; i < steps(dur); i++) {
      w.step();
      expect(turn.current()).toBeNull();
    }
    expect(hurts(w)).toHaveLength(n);
    ready(w, r, 'after a warning');
    expect(until(w, () => r.attacking(), 12)).toBe(true); // (and his turn comes again)
    expect(turn.stats).toMatchObject({ overran: 0, clashes: 0 });
  });

  it('CONTROL: without an entrance nothing of it is ever run: the duel is the same step for step', () => {
    const duel = (skip: boolean) => {
      const w = mk([ronin(50, P(0, 8))], P(0, 0));
      const r = w.r[0];
      manyHearts(w);
      w.alertAll();
      const trace: string[] = [];
      let k = 0;
      w.run(20, () => (k++ % 45 === 0 ? w.input(['attack'], ['attack']) : w.input()), () => {
        const c = w.ctx();
        if (skip) r.skipEnter(c); // (none under way: it must change nothing)
        const v = r.view();
        trace.push([r.awareness(), act(r), r.guard(), v.anim, v.animProgress, v.stance, r.pos.x, r.pos.y, r.pos.z, r.vel.x, r.vel.z, r.yaw, r.hp()].join(' '));
      });
      expect((r as unknown as { entrance: unknown }).entrance).toBeNull();
      return { trace, stats: JSON.stringify(r.stats), events: w.log.map((e) => `${e.type} ${e.time}`) };
    };
    const plain = duel(false);
    expect(duel(true)).toEqual(plain);
    expect(plain.trace.some((t) => t.includes('drawTell') || t.includes('cutTell'))).toBe(true);
  });

  describe('EnemySpawn.hpMul', () => {
    it('absent plays step for step as today; 1.5x scales full health, blow count, wounded share, Berserk respect share, and fresh respawn', () => {
      const trace = (hpMul?: number) => {
        const sp = { ...ronin(55, P(0, 8)), ...(hpMul === undefined ? {} : { hpMul }) };
        const w = mk([sp], P(0, 0));
        const r = w.r[0];
        manyHearts(w);
        w.alertAll();
        const out: string[] = [];
        w.run(4, () => w.input(), () => {
          const v = r.view();
          out.push(`${v.hp}/${v.maxHp}:${r.pos.x.toFixed(3)},${r.pos.z.toFixed(3)}:${v.anim}`);
        });
        return out;
      };
      expect(trace(undefined)).toEqual(trace(1));

      const expected = Math.ceil(WANDERER_ROW.hp * 1.5);
      const sp = { ...ronin(56, P(0, 8)), hpMul: 1.5 };
      const w = mk([sp], P(0, 0));
      const r = w.r[0];
      expect(r.maxHp()).toBe(expected);
      expect(r.view().maxHp).toBe(expected);

      // Wounded share scales with 1.5x maxHp
      r.health.hp = expected * W.finishHpFrac + 1;
      expect(r.view().wounded).toBe(false);
      r.health.hp = expected * W.finishHpFrac;
      expect(r.view().wounded).toBe(true);

      // Berserk respect scales with 1.5x maxHp (55 = old half, 82.5 = 1.5x half)
      const respect = (r as unknown as { respect: { step(on: boolean, aware: boolean): string; took(d: number): void } }).respect;
      expect(respect.step(true, true)).toBe('wary');
      respect.took(WANDERER_ROW.hp * 0.5 + 5); // 60 > 55 (old half), < 82.5 (1.5x half)
      expect(respect.step(true, true)).toBe('wary');
      respect.took(30); // 90 > 82.5
      expect(respect.step(true, true)).toBe('away');

      // Blow count to kill with unguarded rear 10-dmg hits (17 vs 11 at 1x) and fresh respawn whole at 1.5x
      const countBlows = (hpMul?: number) => {
        const sx = { ...ronin(57, P(0, 8), 0), ...(hpMul === undefined ? {} : { hpMul }) }; // yaw 0 faces +z, player behind at (0,0)
        const wx = mk([sx], P(0, 0));
        wx.alertAll();
        const rx = wx.r[0];
        let hits = 0;
        while (rx.alive() && hits < 50) {
          deliverHit(wx.ctx(), rx, makeHit(wx.player, rx, { kind: 'swipe', damage: 10, knockback: 0 }));
          hits++;
        }
        return { max: rx.maxHp(), hits };
      };
      expect(countBlows(undefined)).toEqual({ max: WANDERER_ROW.hp, hits: Math.ceil(WANDERER_ROW.hp / 10) });
      expect(countBlows(1.5)).toEqual({ max: expected, hits: Math.ceil(expected / 10) });
      const w2 = mk([sp], P(0, 0));
      expect(w2.r[0].hp()).toBe(expected);
      expect(w2.r[0].maxHp()).toBe(expected);
    });
  });

  describe('Battle.lull (tempo call — Lead 73784807)', () => {
    const G = 410;
    const mkBattle = (
      spawns: EnemySpawn[],
      playerAt: Vec3,
      lull?: number,
      extraBattle: Partial<NonNullable<Level['battles']>[number]> = {},
      solids: Level['solids'] = [],
    ) => {
      const battle: NonNullable<Level['battles']>[number] = {
        groupId: G,
        gap: 0.4,
        ground: [box3(-20, -2, -20, 20, 8, 20)],
        ...(lull === undefined ? {} : { lull }),
        ...extraBattle,
      };
      const level: Level = { ...flatLevel(solids), battles: [battle] };
      const w = mk(spawns.map((s) => ({ ...s, groupId: G })), playerAt, level, false);
      const b = new Battles(level);
      return { w, b, level };
    };

    it('1. without `lull` on the battle: not one step differs from a battle without it (step-for-step parity)', () => {
      const run = () => {
        const { w, b } = mkBattle([ronin(61, P(-2.2, 5), Math.PI), ronin(62, P(2.2, 5), Math.PI)], P(0, 0));
        w.alertAll();
        const trace: string[] = [];
        for (let i = 0; i < Math.round(10 / FIXED_DT); i++) {
          w.player.heal?.(99);
          w.sim.step(w.input(), FIXED_DT);
          b.step(w.ctx());
          trace.push(w.r.map((r) => `${r.debug().action}:${r.pos.x.toFixed(3)},${r.pos.z.toFixed(3)}:${r.yaw.toFixed(3)}`).join('|'));
        }
        return trace;
      };
      const a = run(), b = run();
      expect(a).toEqual(b);
      const { w, b: bt } = mkBattle([ronin(63, P(0, 2), Math.PI)], P(0, 0));
      w.alertAll();
      const rested0 = (squadFor(w.sim.physics, G).turn! as unknown as { resting: Map<number, unknown> }).resting;
      for (let i = 0; i < 120; i++) {
        w.sim.step(w.input(), FIXED_DT);
        bt.step(w.ctx());
        expect(rested0.has(63)).toBe(false);
      }
    });

    it('2. recovery is untouched & no warning is shortened: never says `rests` during cut/draw recovery; prints exact recovery durations', () => {
      console.log(`[wanderer-lull] recovery figures (never shortened): cutHit=${W.cut.recoverHit}s cutMiss=${W.cut.recover}s drawHit=${W.draw.recoverHit}s drawMiss=${W.draw.recover}s`);
      const { w, b } = mkBattle([ronin(64, P(0, 1.8), Math.PI)], P(0, 0), 0.1);
      w.alertAll();
      const r = w.r[0];
      const turn = squadFor(w.sim.physics, G).turn!;
      let restDuringRecovery = 0;
      let sawRecovery = false;
      const tells: { kind: string; dur: number }[] = [];
      let openStart = -1, openKind = '';
      for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
        w.player.heal?.(99);
        const inp = w.input();
        inp.cameraYaw = 0;
        inp.cameraPos = { x: 0, y: 2.2, z: -4 };
        inp.aimDir = { x: 0, y: 0, z: 1 };
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());
        const act = r.debug().action;
        if (act === 'cutRecover' || act === 'spent') {
          sawRecovery = true;
          const restedRec = (turn as unknown as { resting: Map<number, { last: number }> }).resting.get(r.id);
          if (restedRec && w.sim.time - restedRec.last <= FIXED_DT + 1e-6) restDuringRecovery++;
          if (turn.called(r.id, w.sim.time)) restDuringRecovery++;
        }
        if (act === 'cutTell' || act === 'drawTell') {
          if (openStart < 0) { openStart = w.sim.time; openKind = act; }
        } else if (openStart >= 0) {
          tells.push({ kind: openKind, dur: +(w.sim.time - openStart).toFixed(3) });
          openStart = -1;
        }
      }
      expect(sawRecovery, 'experienced post-attack recovery').toBe(true);
      expect(restDuringRecovery, 'never rests or is called during recovery').toBe(0);
      expect(tells.length, 'opened multiple warnings').toBeGreaterThanOrEqual(2);
      for (const t of tells) {
        const expected = t.kind === 'cutTell' ? W.cut.tell : W.draw.tell;
        expect(t.dur, `${t.kind} warning duration not shortened`).toBeGreaterThanOrEqual(expected - FIXED_DT - 1e-6);
      }
    });

    it('3. exclusions: never says `rests` when standing by (`keeps`), respecting Berserk, blocked by a wall (no way/line), or a garden warden', () => {
      const checkNeverRests = (label: string, setup: () => { w: ReturnType<typeof mk>; b: Battles; tick?: (i: number) => void }) => {
        const { w, b, tick } = setup();
        w.alertAll();
        const r = w.r[0];
        const turn = squadFor(w.sim.physics, G).turn!;
        const rested = (turn as unknown as { resting: Map<number, unknown> }).resting;
        for (let i = 0; i < Math.round(3 / FIXED_DT); i++) {
          tick?.(i);
          w.player.heal?.(99);
          const inp = w.input();
          inp.cameraYaw = 0;
          inp.cameraPos = { x: 0, y: 2.2, z: -4 };
          inp.aimDir = { x: 0, y: 0, z: 1 };
          w.sim.step(inp, FIXED_DT);
          b.step(w.ctx());
          expect(rested.has(r.id), `${label}: must not register rests() at tick ${i}`).toBe(false);
          expect(turn.called(r.id, w.sim.time), `${label}: must not be called at tick ${i}`).toBe(false);
        }
      };

      // 3a. Garden warden (gardenLeader set)
      checkNeverRests('gardenLeader warden', () => {
        const sp: EnemySpawn = { ...ronin(65, P(0, 1.8), Math.PI), gardenLeader: 'winterRonin' as EnemySpawn['gardenLeader'] };
        const { w, b } = mkBattle([sp], P(0, 0), 0.2);
        return { w, b, tick: () => { (w.r[0] as unknown as { decideIn: number }).decideIn = 5; } };
      });

      // 3b. Standing by (`keeps` via setStandsBy)
      checkNeverRests('standsBy / keeps', () => {
        const { w, b } = mkBattle([ronin(66, P(0, 1.8), Math.PI)], P(0, 0), 0.2);
        setStandsBy(w.sim.physics, 66, true);
        return { w, b, tick: () => { (w.r[0] as unknown as { decideIn: number }).decideIn = 5; } };
      });

      // 3c. Blocked by a solid wall (no line / no attack to player)
      checkNeverRests('wall between ronin and player', () => {
        const wall = [solid(box3(-4, 0, 1.0, 4, 4, 1.5), 'stone')];
        const { w, b } = mkBattle([ronin(67, P(0, 3.0), Math.PI)], P(0, 0), 0.2, {}, wall);
        return { w, b, tick: () => { (w.r[0] as unknown as { decideIn: number }).decideIn = 5; } };
      });

      // 3d. Respecting player's Berserk
      checkNeverRests('respecting Berserk', () => {
        const { w, b } = mkBattle([ronin(68, P(0, 1.8), Math.PI)], P(0, 0), 0.2);
        return {
          w,
          b,
          tick: () => {
            (w.r[0] as unknown as { decideIn: number }).decideIn = 5;
            const origView = w.player.view.bind(w.player);
            w.player.view = () => ({ ...origView(), berserk: true });
          },
        };
      });

      // 3e. Missed step restarts `since` to now (stepping out of reach for > 1.5 steps does not preserve old rest time)
      const { w: wr, b: br } = mkBattle([ronin(69, P(0, 1.8), Math.PI)], P(0, 0), 5.0);
      wr.alertAll();
      const rr = wr.r[0];
      const tr = squadFor(wr.sim.physics, G).turn!;
      const restingMap = (tr as unknown as { resting: Map<number, { since: number; last: number }> }).resting;
      const stepR = (at: Vec3) => {
        (rr as unknown as { decideIn: number }).decideIn = 5;
        Object.assign(wr.player.pos, at);
        const inp = wr.input();
        inp.cameraYaw = 0; inp.cameraPos = { x: at.x, y: 2.2, z: at.z - 4 }; inp.aimDir = { x: 0, y: 0, z: 1 };
        wr.sim.step(inp, FIXED_DT);
        br.step(wr.ctx());
      };
      for (let i = 0; i < 60; i++) stepR(P(0, 0)); // resting in reach for 1 s
      const firstSince = restingMap.get(69)?.since ?? NaN;
      expect(Number.isFinite(firstSince), 'registered initial rest').toBe(true);
      for (let i = 0; i < 60; i++) stepR(P(0, -15)); // out of reach for 1 s (misses steps)
      const backAt = wr.sim.time;
      Object.assign(rr.pos, P(0, 1.8));
      rr.yaw = Math.PI;
      for (let i = 0; i < 30; i++) stepR(P(0, 0)); // returns into reach
      const rec = restingMap.get(69);
      expect(rec?.last ?? -Infinity, 're-registered rest after returning').toBeGreaterThanOrEqual(backAt - 1e-6);
      expect(rec?.since ?? NaN, 'missed steps restarted `since` to return time').toBeGreaterThanOrEqual(backAt - 1e-6);
      expect(rec!.since).toBeGreaterThan(firstSince + 0.5);
    });

    it('4. `lull: 1.0` with two wanderers & a player who stands and rolls: worst quiet spell while one is in reach & past recovery <= 1.0 s + 2 steps (plus turn); every warning full length; never two warnings at once', () => {
      const { w, b } = mkBattle([ronin(71, P(-1.4, 2.0), Math.PI), ronin(72, P(1.4, 2.0), Math.PI)], P(0, 0), 1.0);
      w.alertAll();
      let maxConcurrent = 0;
      let worstQuiet = 0;
      let quietSince = -1;
      const openStart = new Map<number, { t: number; kind: string }>();
      const finishedTells: { id: number; kind: string; dur: number }[] = [];

      for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
        w.player.heal?.(99);
        const roll = i > 0 && i % Math.round(3.5 / FIXED_DT) === 0;
        const midX = (w.r[0].pos.x + w.r[1].pos.x) / 2;
        const midZ = (w.r[0].pos.z + w.r[1].pos.z) / 2;
        const yaw = Math.atan2(midX - w.player.pos.x, midZ - w.player.pos.z);
        const inp = w.input([], roll ? ['dodge'] : []);
        inp.cameraYaw = yaw;
        inp.cameraPos = { x: w.player.pos.x - Math.sin(yaw) * 4.5, y: w.player.pos.y + 2.4, z: w.player.pos.z - Math.cos(yaw) * 4.5 };
        inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());

        let tellingNow = 0;
        let attackingNow = false;
        let anyReadyResting = false;
        for (const r of w.r) {
          const act = r.debug().action;
          const isTell = act === 'cutTell' || act === 'drawTell' || act === 'throwTell';
          if (isTell) {
            tellingNow++;
            if (!openStart.has(r.id)) openStart.set(r.id, { t: w.sim.time, kind: act });
          } else if (openStart.has(r.id)) {
            const st = openStart.get(r.id)!;
            openStart.delete(r.id);
            finishedTells.push({ id: r.id, kind: st.kind, dur: +(w.sim.time - st.t).toFixed(3) });
          }
          if (r.attacking()) attackingNow = true;
          const rec = (squadFor(w.sim.physics, G).turn! as unknown as { resting: Map<number, { last: number }> }).resting.get(r.id);
          if (rec && w.sim.time - rec.last <= FIXED_DT + 1e-6) anyReadyResting = true;
        }
        if (tellingNow > maxConcurrent) maxConcurrent = tellingNow;

        if (attackingNow) {
          quietSince = -1;
        } else if (anyReadyResting) {
          if (quietSince < 0) quietSince = w.sim.time;
          const span = w.sim.time - quietSince;
          if (span > worstQuiet) worstQuiet = span;
        } else {
          quietSince = -1;
        }
      }

      console.log(`[wanderer-lull] 2 wanderers (lull=1.0, 25s): warnings=${finishedTells.length}, worstQuiet=${worstQuiet.toFixed(3)}s, maxConcurrent=${maxConcurrent}`);
      expect(finishedTells.length, 'plenty of warnings opened in 25 s').toBeGreaterThanOrEqual(8);
      expect(maxConcurrent, 'never two warnings open at once').toBeLessThanOrEqual(1);
      expect(worstQuiet, 'worst quiet spell while one rests in reach <= 1.0 s + 2 steps').toBeLessThanOrEqual(1.0 + 2 * FIXED_DT + 1e-6);
      for (const ft of finishedTells) {
        const expected = ft.kind === 'cutTell' ? W.cut.tell : ft.kind === 'drawTell' ? W.draw.tell : W.flee.tell;
        expect(ft.dur, `${ft.kind} warning full length`).toBeGreaterThanOrEqual(expected - FIXED_DT - 1e-6);
      }

      // Control without lull: same 2-wanderer fight has longer quiet spells (> 1.5 s)
      const ctrl = mkBattle([ronin(73, P(-1.4, 2.0), Math.PI), ronin(74, P(1.4, 2.0), Math.PI)], P(0, 0), undefined);
      ctrl.w.alertAll();
      let ctrlWorst = 0, ctrlQuiet = -1;
      for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
        ctrl.w.player.heal?.(99);
        const roll = i > 0 && i % Math.round(3.5 / FIXED_DT) === 0;
        const midX = (ctrl.w.r[0].pos.x + ctrl.w.r[1].pos.x) / 2;
        const midZ = (ctrl.w.r[0].pos.z + ctrl.w.r[1].pos.z) / 2;
        const yaw = Math.atan2(midX - ctrl.w.player.pos.x, midZ - ctrl.w.player.pos.z);
        const inp = ctrl.w.input([], roll ? ['dodge'] : []);
        inp.cameraYaw = yaw;
        inp.cameraPos = { x: ctrl.w.player.pos.x - Math.sin(yaw) * 4.5, y: ctrl.w.player.pos.y + 2.4, z: ctrl.w.player.pos.z - Math.cos(yaw) * 4.5 };
        inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
        ctrl.w.sim.step(inp, FIXED_DT);
        ctrl.b.step(ctrl.w.ctx());
        if (ctrl.w.r.some((r) => r.attacking())) {
          ctrlQuiet = -1;
        } else if (ctrl.w.r.some((r) => r.debug().action === 'none' && (r as unknown as { decideIn: number }).decideIn > 0)) {
          if (ctrlQuiet < 0) ctrlQuiet = ctrl.w.sim.time;
          ctrlWorst = Math.max(ctrlWorst, ctrl.w.sim.time - ctrlQuiet);
        } else {
          ctrlQuiet = -1;
        }
      }
      console.log(`[wanderer-lull] control without lull (25s): worstQuiet=${ctrlWorst.toFixed(3)}s`);
      expect(ctrlWorst, 'control without lull has quiet spells > 1.5 s').toBeGreaterThan(1.5);
    });
  });
});
