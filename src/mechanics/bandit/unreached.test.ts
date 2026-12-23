// UNREACHED: a player a bandit cannot get to. He never goes into deep water (a river carries no 'deepWater' zone: he used to walk
// through along its bed); he looks for a way round on foot once his straight way has failed; and while there is none, thrown hits
// cost him at most 24.
import { describe, expect, it, vi } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { squadFor } from '../enemies/squad';
import { deliverHit, makeHit } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { BANDIT, COMBAT } from '../shared/tuning';
import { BANDIT_AI, type BanditActor } from './bandit';
import { KING_OF_SQUAD, type SquadKing, tooWet } from './common';
import { GroundPlanner } from './groundPath';
import { at, flatLevel, setup, solid, spawn, zone } from './testkit';

type Held = Actor & { health: { hp: number; max: number; invuln: number } };
type Kind = 'bandit' | 'lieutenant' | "King's man";
const KINDS: Kind[] = ['bandit', 'lieutenant', "King's man"];
type Peek = { way: { level?: boolean } | null; roundGround: unknown; wayGround: unknown; cutOff: boolean };
const peek = (b: BanditActor) => b as unknown as Peek;
const CAP = 24;
const THROW = COMBAT.shurikenDamage;

/** A river along x, its surface level with its banks (y 0), its edges at z = ±HALF, `depth` m deep, the banks at 27 degrees. */
const HALF = 6;
const GRADE = Math.tan((27 * Math.PI) / 180);
const river = (depth: number, bridge = false): Level => ({
  ...flatLevel(bridge ? [solid(box3(13.5, -0.25, -HALF - 0.6, 16.5, 0.1, HALF + 0.6))] : []),
  terrain: terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => -Math.min(depth, Math.max(0, (HALF - Math.abs(z)) * GRADE))),
  rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [2 * HALF, 2 * HALF], surfaceY: [0, 0], flow: 0 }],
});

function stage(level: Level, kind: Kind, from: Vec3, q: Vec3, alert = true) {
  const w = setup([spawn(900, from, Math.atan2(q.x - from.x, q.z - from.z), {}, kind === 'lieutenant' ? 'lieutenant' : 'bandit')], q, level, 0, { check: false });
  const p = w.player as unknown as Held;
  const b = w.bandits()[0];
  /** One step with the player held at `to`, alive. */
  const step = (to: Vec3 = q) => {
    Object.assign(p.pos, to);
    Object.assign(p.vel, at(0, 0, 0));
    p.health.hp = p.health.max;
    p.health.invuln = 5;
    w.step();
  };
  if (kind === "King's man") {
    const king: SquadKing = { id: 1, alive: () => true, inOpening: () => false, pursuing: () => true, cannotReach: () => false, campWaypoint: (_c, _from, to) => to };
    KING_OF_SQUAD.set(squadFor(w.sim.physics, 1), king);
  }
  step();
  if (alert) b.notice(w.ctx(), { ...p.pos }, 'group');
  const struck = (damage: number = THROW) => deliverHit(w.ctx(), b, { ...makeHit(w.player, b, { kind: 'shuriken', damage, knockback: 0 }), thrownFrom: chestOf(w.player) });
  const turned = () => w.events('deflect', (e) => e.targetId === b.id && e.guard === true).length;
  return { w, p, b, step, struck, turned };
}
/** Runs until he is beside the player (s; Infinity: never), and how deep under the surface (y 0) his feet ever were. */
function chase(s: ReturnType<typeof stage>, secs: number, q: Vec3, each: (i: number) => void = () => {}) {
  let deepest = 0;
  let there = Infinity;
  for (let i = 0; i < secs * 60 && there === Infinity; i++) {
    each(i);
    s.step(q);
    deepest = Math.max(deepest, -s.b.pos.y);
    if (distXZ(s.b.pos, q) < 2.6 && Math.abs(s.b.pos.y - q.y) <= 1) there = (i + 1) / 60;
  }
  return { deepest, there };
}
const NEAR = at(0, 0.001, 9);
const ACROSS = at(0, 0.001, -9);

describe('deep water', () => {
  for (const kind of KINDS) {
    it.each([0.6, 0.9])(`a river %f m deep: the ${kind} wades through`, (depth) => {
      const r = chase(stage(river(depth), kind, NEAR, ACROSS), 20, ACROSS);
      expect(r.there).toBeLessThan(20);
      expect(r.deepest).toBeGreaterThan(depth - 0.05);
      expect(r.deepest).toBeLessThanOrEqual(0.95);
    });
    it(`a river 1.8 m deep: the ${kind} stays on his bank`, () => {
      const s = stage(river(1.8), kind, NEAR, ACROSS);
      const r = chase(s, 30, ACROSS);
      expect(r.there).toBe(Infinity);
      expect(r.deepest).toBeLessThanOrEqual(0.95);
      expect(s.b.pos.z).toBeGreaterThan(0);
    });
    it(`shoved toward it from the edge, the ${kind} does not end in it`, () => {
      const s = stage(river(1.8), kind, at(0, 0, 4.6), ACROSS);
      let deepest = 0;
      for (let i = 0; i < 4 * 60; i++) {
        if (i % 60 === 0) deliverHit(s.w.ctx(), s.b, { ...makeHit(s.w.player, s.b, { kind: 'sprintSlash', damage: 0.01, knockback: 0 }), knockback: at(0, 2, -14) });
        s.step();
        deepest = Math.max(deepest, -s.b.pos.y);
      }
      expect(deepest).toBeLessThanOrEqual(0.95);
      expect(s.b.pos.z).toBeGreaterThan(0);
    });
    it.each([1, -1])(`set down in the middle (z %f), the player on the far bank: the ${kind} is out on the nearer one within 6 s, and stays there`, (z) => {
      const q = at(0, 0.001, -9 * z);
      const s = stage(river(1.8), kind, at(0, 0, 9 * z), q);
      Object.assign(s.b.pos, at(0, -1.799, z));
      Object.assign(s.b.vel, at(0, 0, 0));
      for (let i = 0; i < 6 * 60; i++) s.step();
      for (let i = 0; i < 6 * 60; i++) {
        expect(-s.b.pos.y).toBeLessThanOrEqual(0.95);
        expect(s.b.pos.z * z).toBeGreaterThan(0);
        s.step();
      }
    });
  }

  it('a deck over it is dry, its bed is not', () => {
    const { physics } = stage(river(1.8, true), 'bandit', NEAR, ACROSS).w.sim;
    expect(tooWet(physics, 15, 0, 0.5, BANDIT_AI.wadeDepth)).toBe(false);
    expect(tooWet(physics, 15, 0, -1, BANDIT_AI.wadeDepth)).toBe(true);
    expect(tooWet(physics, 0, 0, 0.5, BANDIT_AI.wadeDepth)).toBe(true);
  });

  it('a chase along shallow water that runs into a pool: he stops before it and does not jitter there', () => {
    const level: Level = {
      ...flatLevel(),
      terrain: terrainFromFn(-60, -60, 0.5, 241, 241, (x) => -(0.6 + Math.min(1.4, Math.max(0, (x - 10) * 0.3)))),
      rivers: [{ points: [{ x: -90, y: 0 }, { x: 90, y: 0 }], widths: [200, 200], surfaceY: [0, 0], flow: 0 }],
    };
    const q = at(22, -1.999, 0);
    const s = stage(level, 'bandit', at(0, -0.6, 0), q);
    let deepest = 0;
    let flips = 0;
    let was = 0;
    for (let i = 0; i < 25 * 60; i++) {
      s.step();
      deepest = Math.max(deepest, -s.b.pos.y);
      const way = Math.abs(s.b.vel.x) > 0.5 ? Math.sign(s.b.vel.x) : 0;
      if (way && was && way !== was) flips++;
      if (way) was = way;
    }
    expect(s.b.pos.x).toBeGreaterThan(5);
    expect(deepest).toBeLessThanOrEqual(0.95);
    expect(flips, 'times he turned about in 25 s').toBeLessThanOrEqual(25);
  });

  it('a noise on the far bank: he goes to the shore and looks, he does not follow the river', () => {
    const s = stage(river(1.8), 'bandit', NEAR, at(50, 0.001, 50), false);
    s.b.notice(s.w.ctx(), { ...ACROSS }, 'noise');
    let far = 0;
    for (let i = 0; i < 20 * 60; i++) {
      s.step();
      far = Math.max(far, Math.abs(s.b.pos.x));
    }
    expect(far).toBeLessThan(20);
  });
});

describe('a way round', () => {
  for (const kind of ['bandit', 'lieutenant'] as const) {
    it(`a bridge 15 m along the deep river: the ${kind} comes over it`, () => {
      const s = stage(river(1.8, true), kind, NEAR, ACROSS);
      const r = chase(s, 40, ACROSS);
      expect(r.there).toBeLessThan(40);
      expect(r.deepest).toBeLessThanOrEqual(0.95);
    });
    it.each([false, true])(`a pond 12 m wide: the ${kind} walks round it (thrown at: %s)`, (throws) => {
      const q = at(0, 0.001, -4);
      const s = stage(flatLevel([], [zone('deepWater', box3(-6, -2, -1, 6, 0.4, 1))]), kind, at(0, 0, 6), q);
      const r = chase(s, 25, q, (i) => {
        if (throws && i % 90 === 0) s.struck(0.001);
      });
      expect(r.there).toBeLessThan(25);
    });
  }
  it('two on one shore: both come over the bridge', () => {
    const w = setup([spawn(900, at(0, 0, 9), Math.PI), spawn(901, at(3, 0, 9), Math.PI)], ACROSS, river(1.8, true), 0, { check: false });
    const p = w.player as unknown as Held;
    const over = new Set<number>();
    w.step();
    for (const b of w.bandits()) b.notice(w.ctx(), { ...p.pos }, 'group');
    for (let i = 0; i < 45 * 60 && over.size < 2; i++) {
      Object.assign(p.pos, ACROSS);
      Object.assign(p.vel, at(0, 0, 0));
      p.health.hp = p.health.max;
      p.health.invuln = 5;
      w.step();
      for (const b of w.bandits()) if (b.pos.z < -HALF) over.add(b.id);
    }
    expect(over.size).toBe(2);
  });
});

describe('throws he cannot answer', () => {
  /** A throw every second for a minute, the player held at `q`; what he lost. */
  const minute = (s: ReturnType<typeof stage>, first: number = THROW): number => {
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 60 === 0) s.struck(i ? THROW : first);
      s.step();
    }
    return BANDIT.hp - s.b.hp();
  };
  // (from the edge of the far bank to where he stops in the shallows: some 10 m)
  const SHORE = at(0, 0.001, -6.2);
  it.each([
    ['alert', true, THROW],
    ['unaware, the first throw at double damage', false, 2 * THROW],
  ] as const)('across deep water without a way (%s): exactly 24 in a minute, the rest turned; on his own side they count in full', (_name, alert, first) => {
    const s = stage(river(1.8), 'bandit', at(0, 0, 7), SHORE, alert);
    expect(minute(s, first)).toBe(CAP);
    expect(s.b.alive()).toBe(true);
    expect(s.turned()).toBeGreaterThan(40);
    const here = at(s.b.pos.x, 0.001, 9.5);
    s.step(here);
    const hp = s.b.hp();
    expect(s.struck()).toMatchObject({ applied: true, damage: THROW });
    expect(s.struck()).toMatchObject({ applied: true, damage: THROW });
    expect(s.b.hp()).toBe(hp - 2 * THROW);
  });
  it('a player pacing 8 m along the far bank gains nothing by it', () => {
    const s = stage(river(1.8), 'bandit', at(0, 0, 7), SHORE);
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 60 === 0) s.struck();
      s.step(at(4 * Math.sin(i / 90), SHORE.y, SHORE.z));
    }
    expect(BANDIT.hp - s.b.hp()).toBe(CAP);
  });
  it('a blow that is not thrown is not limited', () => {
    const s = stage(river(1.8), 'bandit', at(0, 0, 7), SHORE);
    expect(minute(s)).toBe(CAP);
    deliverHit(s.w.ctx(), s.b, makeHit(s.w.player, s.b, { kind: 'swipe', damage: 10, knockback: 0 }));
    expect(BANDIT.hp - s.b.hp()).toBe(CAP + 10);
  });

  /** A block 4 m high, 4 m square; with its stair: 14 steps up its +x side, 0.55 m deep. */
  const TOP = 4;
  const tower = (stair: boolean): Level => {
    const out = [solid(box3(-2, 0, -2, 2, TOP, 2))];
    if (stair) for (let k = 1; k <= 14; k++) out.push(solid(box3(2 + (14 - k) * 0.55, 0, -1.2, 2 + (15 - k) * 0.55, (k * TOP) / 15, 1.2)));
    return flatLevel(out);
  };
  const UP = at(0, TOP + 0.001, 0);
  it('a platform 4 m up without a stair: the same 24', () => {
    const s = stage(tower(false), 'bandit', at(0, 0, 8), UP);
    expect(minute(s)).toBe(CAP);
    expect(s.turned()).toBeGreaterThan(40);
  });
  it('with a stair: he takes it, nothing is limited, and he comes up', () => {
    const s = stage(tower(true), 'bandit', at(9, 0, 6), UP);
    for (let i = 0; i < 10 * 60 && !peek(s.b).way; i++) s.step();
    expect(peek(s.b).way).not.toBeNull();
    for (let k = 0; k < 5; k++) expect(s.struck()).toMatchObject({ applied: true, damage: THROW });
    expect(s.turned()).toBe(0);
    let up = false;
    for (let i = 0; i < 25 * 60 && !up; i++) {
      s.step();
      up = s.b.view().grounded && TOP - s.b.pos.y <= BANDIT_AI.swingDy;
    }
    expect(up).toBe(true);
  });
});

describe('the lieutenant and a player he has no way to, on his own level', () => {
  // (the deep part some 5.6 m wide: with the player a step behind the far edge 8 m lie between the two; no way round)
  const M = 4.6;
  const bed = (z: number) => -Math.min(1.8, Math.max(0, (M - Math.abs(z)) * GRADE));
  const moat: Level = { ...river(1.8), terrain: terrainFromFn(-60, -60, 0.5, 241, 241, (_x, z) => bed(z)) };
  const guards = (s: ReturnType<typeof stage>) => s.b.view().guard === 'deflect';

  it.each([
    [8, 0],
    [8, 3],
    [14, 0],
    [14, 3],
  ])('thrown at for a minute from %f m, the player pacing %f m: he loses at most 32, and the guard stays up', (far, pace) => {
    const z = 3.1 - far;
    const s = stage(moat, 'lieutenant', at(0, 0, 6), at(0, 0.001, z));
    const drops: number[] = [];
    let was = false;
    let first = Infinity;
    for (let i = 0; i < 60 * 60; i++) {
      if (i % 60 === 0) s.struck();
      s.step(at((pace / 2) * Math.sin(i / 40), 0.001, z));
      const up = guards(s);
      if (up) first = Math.min(first, i / 60);
      if (was && !up) drops.push(i / 60);
      was = up;
    }
    expect(s.b.maxHp() - s.b.hp()).toBeLessThanOrEqual(32);
    expect(first, 's until his guard is up').toBeLessThan(4);
    expect(was, 'up at the end').toBe(true);
    expect(drops.filter((t, k) => k > 0 && t - drops[k - 1] < 10), 'dropped again within 10 s').toEqual([]);
    expect(distXZ(s.b.pos, s.p.pos), 'he stays about where the water stopped him').toBeLessThan(far + 2);
  });

  it('the player wades back to his side: he attacks within 4 s', () => {
    const s = stage(moat, 'lieutenant', at(0, 0, 6), at(0, 0.001, -4.9));
    for (let i = 0; i < 10 * 60; i++) s.step();
    expect(guards(s)).toBe(true);
    const tells = () => s.w.events('enemyTelegraph', (e) => e.enemyId === s.b.id).length;
    const before = tells();
    // (4 m a second; the clock runs from where the water lets him pass)
    let z = -4.9;
    let dry = 0;
    while (dry < 4 * 60 && tells() === before) {
      z = Math.min(4.5, z + 4 / 60);
      s.step(at(0, bed(z) + 0.001, z));
      if (z > 3) dry++;
    }
    expect(tells(), 'swings begun').toBeGreaterThan(before);
  });
});

describe('level ground', () => {
  it.each(['standing still', 'running circles faster than they do'])('a camp of three, the player %s: no question is ever asked, and no water is found', (how) => {
    const asked = vi.spyOn(GroundPlanner.prototype, 'path');
    try {
      const w = setup([at(0, 0, 8), at(1, 0, 9.5), at(-7, 0, -2)].map((p, i) => spawn(900 + i, p, Math.PI)), at(0, 0.001, 0), flatLevel([solid(box3(1, 0, 3, 2.5, 1.1, 4))]), 0, { check: false });
      const p = w.player as unknown as Held;
      w.step();
      for (const b of w.bandits()) b.notice(w.ctx(), { ...p.pos }, 'group');
      for (let i = 0; i < 25 * 60; i++) {
        const a = i / 100; // (20 m round, 12 m/s)
        Object.assign(p.pos, how === 'standing still' ? at(0, 0.001, 0) : at(20 * Math.sin(a), 0.001, 20 - 20 * Math.cos(a)));
        Object.assign(p.vel, at(0, 0, 0));
        p.health.hp = p.health.max;
        p.health.invuln = 5;
        w.step();
        for (const b of w.bandits()) {
          expect([peek(b).way, peek(b).roundGround, peek(b).wayGround, peek(b).cutOff]).toEqual([null, null, null, false]);
          expect(tooWet(w.sim.physics, b.pos.x, b.pos.z, b.pos.y + 0.5, BANDIT_AI.wadeDepth)).toBe(false);
        }
      }
      expect(asked).not.toHaveBeenCalled();
    } finally {
      asked.mockRestore();
    }
  });
});
