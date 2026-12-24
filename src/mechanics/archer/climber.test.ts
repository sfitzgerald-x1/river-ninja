// A TARGET WHOSE HANDS ARE BUSY (archer.ts isBusyHands): he climbs, hangs, or is in the air with a drop of climbDrop m under him.
//  1. outside a battle no second archer draws at him beside the first (on the ground two do)
//  2. a draw begun at him is warned of for climbDraw s, and the arrow leaves no sooner
//  3. nothing is loosed within holdLeaveGrace s of his leaving a hold: the finished draw is held, not called off
//  4. on level ground nothing of it shows: 0.9 s, two at once, and a plain jump is no drop
import { describe, expect, it } from 'vitest';
import type { AnimState, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { StubPlayer } from '../shared/testing/stubs';
import { ARCHER } from '../shared/tuning';
import { AIR_ANIMS, ARCHER_AI, HOLD_ANIMS } from './archer';
import { arena, archerSpawn, at, flatLevel, solid, type Arena } from './testkit';

const EPS = 1e-6;
/** Feet this high: well over climbDrop, and well inside her view upward at 10 m. */
const UP = 5;

/** An archer on the ground `d` m from the origin at bearing `yaw`, facing it. */
const post = (id: number, d: number, yaw: number, groupId: number) => archerSpawn(id, at(Math.sin(yaw) * d, 0, Math.cos(yaw) * d), yaw + Math.PI, { groupId });
/** Two archers of different groups (no shot book spaces their arrows), a quarter turn apart. */
const two = (d: number) => [post(10, d, 0, 1), post(11, d, Math.PI / 2, 2)];

/** The player pinned at `feet` in the pose `pose.anim` (null: the stub's own), unhurt whatever strikes him; every archer alert. */
function pinned(spawns: ReturnType<typeof post>[], feet: Vec3, anim: AnimState | null, level = flatLevel()) {
  const w = arena(spawns, feet, { player: 'stub', level });
  const p = w.player as StubPlayer;
  const pose = { anim };
  const own = p.view.bind(p);
  p.view = () => (pose.anim ? { ...own(), anim: pose.anim } : own());
  const step = () => {
    w.step();
    Object.assign(p.pos, feet);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
  };
  step();
  w.alertAll();
  return { w, pose, step };
}
const drawing = (w: Arena) => w.archers.filter((a) => a.debug().shot === 'draw').length;
const draws = (w: Arena) => w.events('enemyTelegraph', (p) => p.kind === 'shoot');
/** For every arrow: s since the last warning of the archer who loosed it. */
const warned = (w: Arena) => w.releases().map((r) => r.time - Math.max(...draws(w).filter((t) => t.p.enemyId === r.p.ownerId && t.time <= r.time).map((t) => t.time)));

describe('one draw at a time at a player who climbs or hangs (outside a battle)', () => {
  const most = (feet: Vec3, anim: AnimState | null) => {
    const { w, step } = pinned(two(20), feet, anim);
    let max = 0;
    while (w.sim.time < 20) {
      step();
      max = Math.max(max, drawing(w));
    }
    return { max, shooters: new Set(w.releases().map((r) => r.p.ownerId)).size };
  };
  for (const anim of ['ledgeHang', 'climb'] as const)
    it(`${anim}, 20 m from two archers, 20 s: never two draws at once, and both get their turn`, () => {
      expect(most(at(0, UP, 0), anim)).toEqual({ max: 1, shooters: 2 });
    });
  it('in the air over a drop: the same', () => {
    expect(most(at(0, UP, 0), 'fall')).toEqual({ max: 1, shooters: 2 });
  });
  it('on the ground at 20 m both draw at once', () => {
    expect(most(at(0, 0, 0), null)).toEqual({ max: 2, shooters: 2 });
  });
});

describe('the long draw at such a player', () => {
  const shots = (feet: Vec3, anim: AnimState, level = flatLevel()) => {
    const { w, step } = pinned([post(10, 20, 0, 1)], feet, anim, level);
    while (w.sim.time < 8) step();
    expect(w.releases().length, 'she shoots').toBeGreaterThan(0);
    return { told: draws(w).map((t) => t.p.duration), warned: warned(w) };
  };
  for (const anim of [...HOLD_ANIMS, ...AIR_ANIMS])
    it(`${anim}, ${UP} m up: warned of for ${ARCHER_AI.climbDraw} s, and no arrow sooner`, () => {
      const r = shots(at(0, UP, 0), anim);
      for (const d of r.told) expect(d).toBeGreaterThanOrEqual(1.2);
      for (const s of r.warned) expect(s).toBeGreaterThanOrEqual(1.2 - EPS);
    });
  it('the drop is to what is under him: in the air 2 m over a platform she draws as ever', () => {
    const r = shots(at(0, UP, 0), 'fall', flatLevel([solid(box3(-2, 0, -2, 2, UP - 2, 2))]));
    for (const d of r.told) expect(d).toBe(ARCHER.drawTelegraph);
  });
  it('a hold counts at any height', () => {
    const r = shots(at(0, 0.5, 0), 'climb');
    for (const d of r.told) expect(d).toBe(ARCHER_AI.climbDraw);
  });
});

describe('he leaves a hold under her draw', () => {
  // (at 10 m the arrow flies for less than the grace: its landing must be put off with it, or it would lapse under the held draw)
  for (const d of [10, 20])
    for (const to of ['jump', 'fall'] as const)
      it(`climb -> ${to} 0.05 s before it is finished, ${d} m off: held for ${ARCHER_AI.holdLeaveGrace} s, then loosed`, () => {
        const { w, pose, step } = pinned([post(10, d, 0, 1)], at(0, UP, 0), 'climb');
        const a = w.archers[0];
        while (w.sim.time < 10 && !(a.debug().shot === 'draw' && a.debug().shotT >= ARCHER_AI.climbDraw - 0.05 - EPS)) step();
        expect(a.debug().shot).toBe('draw');
        expect(w.releases().length, 'the first draw').toBe(0);
        pose.anim = to;
        const left = w.sim.time; // (the time of the step in which she sees it)
        while (w.sim.time < left + 1 && !w.releases().length) {
          step();
          if (w.releases().length) break;
          expect(a.debug().shot, `held ${(w.sim.time - left).toFixed(2)} s after`).toBe('draw');
          const [win] = a.landingWindows();
          expect(win?.to ?? -Infinity, 'its landing is still booked, after the grace').toBeGreaterThan(left + ARCHER_AI.holdLeaveGrace);
        }
        expect(w.releases().length).toBe(1);
        const after = w.releases()[0].time - left;
        expect(after).toBeGreaterThanOrEqual(0.4 - EPS);
        expect(after).toBeLessThanOrEqual(0.4 + 2 * FIXED_DT);
        expect(draws(w).length, 'one warning').toBe(1);
        expect(Object.values(a.aborts).every((n) => n === 0), 'nothing called off').toBe(true);
      });
  it('he left it long before she is done: loosed on time', () => {
    const { w, pose, step } = pinned([post(10, 20, 0, 1)], at(0, UP, 0), 'climb');
    while (w.sim.time < 10 && !w.releases().length) {
      if (w.archers[0].debug().shotT >= 0.5) pose.anim = 'fall';
      step();
    }
    expect(warned(w)[0]).toBeCloseTo(ARCHER_AI.climbDraw, 6);
  });
});

describe('level ground is untouched', () => {
  /** Two archers and one who stands, runs or jumps for 20 s: every warning and every arrow. */
  const fight = (input: (w: Arena, step: number) => InputState) => {
    const w = arena(two(20), at(0, 0, 0), { player: 'stub' });
    const p = w.player as StubPlayer;
    w.step();
    w.alertAll();
    let max = 0;
    let top = 0;
    for (let i = 0; w.sim.time < 20; i++) {
      w.step(input(w, i));
      p.health.hp = p.health.max;
      max = Math.max(max, drawing(w));
      top = Math.max(top, p.pos.y);
    }
    const log = w.log.filter((e) => (e.type === 'enemyTelegraph' && e.p.kind === 'shoot') || (e.type === 'throw' && e.p.kind === 'arrow'));
    return { max, top, durations: draws(w).map((t) => t.p.duration), log: JSON.stringify(log) };
  };
  const ways: Record<string, (w: Arena, step: number) => InputState> = {
    standing: (w) => w.input(),
    // (to and fro, 0.75 s each way)
    running: (w, i) => w.input([Math.floor(i / 45) % 2 ? 'left' : 'right']),
    jumping: (w, i) => w.input(['jump'], i % 60 === 0 ? ['jump'] : []),
  };
  for (const [name, input] of Object.entries(ways))
    it(`${name}: every draw ${ARCHER.drawTelegraph} s, and the fight is the one without the rule of the drop`, () => {
      const r = fight(input);
      expect(r.durations.length).toBeGreaterThan(4);
      for (const d of r.durations) expect(d).toBe(0.9);
      if (name === 'standing') expect(r.max, 'two at once').toBe(2);
      if (name === 'jumping') expect(r.top, 'he does jump').toBeGreaterThan(1.5);
      expect(r.top).toBeLessThan(ARCHER_AI.climbDrop);
      // (no hold ever: with the drop out of reach none of the rules can act, and she draws as before them)
      const ai = ARCHER_AI as { climbDrop: number };
      const was = ai.climbDrop;
      ai.climbDrop = Infinity;
      try {
        expect(fight(input).log).toBe(r.log);
      } finally {
        ai.climbDrop = was;
      }
    });
});
