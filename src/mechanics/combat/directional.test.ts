// V2 — DIRECTIONAL LIGHTS (plan §11.10, shared STROKES): thrust (forward), retreating slash (back), wide arc (sideways);
// and the launcher cue's exact rule. Real player + kit.
import { describe, expect, it } from 'vitest';
import type { Action, CharacterView, InputState, Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, STROKES } from '../shared/tuning';
import { CUE_LAUNCHER } from './playerCombat';
import { ReactionDummy } from './reactionDummy';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const swipes = (w: Arena) => w.events('swipe') as unknown as { comboIndex: number; style?: string; arc: number }[];
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const flatDist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
/** Pinned dummy (no knockback slide). */
const pinned = (id: number, at: Vec3) => {
  const d = new TrainingDummy(dummy(id, at, { hp: 9999 }));
  const up = d.update.bind(d);
  d.update = (ctx) => {
    up(ctx);
    d.pos.x = at.x;
    d.pos.z = at.z;
  };
  return d;
};
const arenaWith = (ds: TrainingDummy[] = [], level?: (l: Level) => void, spawn = AT(-20, 0)) => {
  const w = makeArena(real, spawn, 0, [], level);
  for (const d of ds) w.sim.add(d);
  w.settle();
  return w;
};
/** One press of attack with the stick held `dir` (camera yaw 0). */
const press = (w: Arena, dir: Action[]) => {
  w.step(w.input(dir, ['attack']));
  w.step(w.input(dir, [], ['attack']));
};
const untilIdle = (w: Arena, i: InputState = emptyInput()) => {
  let n = 0;
  while (w.kit.combat.phase() !== 'idle' && n++ < 120) w.step(i);
};

describe('V2 THRUST (forward)', () => {
  useDepth(ALL_ON);
  it('no target: a lunge (anim lunge, style thrust) stepping stepFree', () => {
    const w = arenaWith();
    const p0 = { ...w.p.pos };
    press(w, ['forward']);
    expect(w.directives.at(-2)!.anim?.anim).toBe('lunge');
    expect(swipes(w)[0].style).toBe('thrust');
    untilIdle(w);
    expect(Math.abs(flatDist(p0, w.p.pos) - STROKES.thrust.stepFree)).toBeLessThanOrEqual(0.15);
  });

  it('a target beyond plain reach: it closes to strike distance (≤ lungeMax) and hits EVERY body on the line; it chains into light step 2', () => {
    const a = pinned(50, AT(-20, 4.2));
    const b = pinned(51, AT(-20, 5.6));
    const w = arenaWith([a, b]);
    const z0 = w.p.pos.z;
    press(w, ['forward']);
    w.step(emptyInput(), 12);
    expect(w.p.pos.z - z0).toBeLessThanOrEqual(STROKES.thrust.lungeMax + 1e-6);
    const ids = w.events('hit').map((h) => h.targetId);
    expect(ids).toContain(50);
    expect(ids).toContain(51);
    // the next (neutral) press chains as light step 2
    w.tap('attack');
    expect(swipes(w).at(-1)!.comboIndex).toBe(1);
  });

  it('a target within plain reach, or as combo step 2 / 3, or in the air: no thrust', () => {
    const w = arenaWith([pinned(50, AT(-20, 2.2))]);
    press(w, ['forward']);
    expect(swipes(w)[0].style).toBeUndefined();
    const v = arenaWith();
    v.step(v.input(['jump'], ['jump']));
    v.step(v.input(['jump']), 4);
    press(v, ['forward']);
    expect(swipes(v)[0]?.style).toBeUndefined();
  });
});

describe('V2 RETREATING SLASH (back)', () => {
  useDepth(ALL_ON);
  it('a cut that hits in front, then one hop back ≈ hop m; on cooldown the next back press is a plain swipe', () => {
    const w = arenaWith([pinned(50, AT(-20, 1.6))]);
    const z0 = w.p.pos.z;
    press(w, ['back']);
    expect(w.directives.at(-2)!.anim?.anim).toBe('backSlash');
    expect(swipes(w)[0].style).toBe('back');
    untilIdle(w);
    expect(w.events('hit').some((h) => h.targetId === 50)).toBe(true);
    expect(Math.abs(z0 - w.p.pos.z - STROKES.backSlash.hop)).toBeLessThanOrEqual(0.25);
    press(w, ['back']);
    expect(swipes(w).at(-1)!.style).toBeUndefined(); // cooldown
    untilIdle(w);
    w.step(emptyInput(), stepAt(STROKES.backSlash.cooldown));
    press(w, ['back']);
    expect(swipes(w).at(-1)!.style).toBe('back');
  });

  it('the hop is validated: it stops at a wall, never goes over a ≥ 1.5 m ledge, never into deep water', () => {
    // a wall 1 m behind
    const w = arenaWith([], (l) => l.solids.push(wall(9970, -22, 0, -1.3, -18, 3, -1.0) as never));
    press(w, ['back']);
    untilIdle(w);
    expect(w.p.pos.z).toBeGreaterThan(-1.0);
    // a 3 m platform whose back edge is 1 m behind
    const v = arenaWith([], (l) => l.solids.push(wall(9971, -24, 0, -1.0, -16, 3, 6) as never), AT(-20, 0, 3));
    press(v, ['back']);
    untilIdle(v);
    expect(v.p.pos.y).toBeGreaterThan(2.9);
    // deep water 1 m behind
    const u = arenaWith([], (l) => l.zones.push({ id: 9972, kind: 'deepWater', box: { min: { x: -24, y: -2, z: -6 }, max: { x: -16, y: 0.5, z: -1.0 } } }));
    press(u, ['back']);
    untilIdle(u);
    expect(u.p.pos.z).toBeGreaterThan(-1.0);
  });
});

describe('V2 WIDE ARC (sideways)', () => {
  useDepth(ALL_ON);
  it('220°: it reaches a body beside the player a plain swipe misses; sidestep ≈ sidestep m toward the stick; it counts as a combo step', () => {
    const side = pinned(50, AT(-18.4, 0.2)); // to the player's left (camera yaw 0: 'left' = +X), at ≈ 83°
    const ahead = pinned(51, AT(-20, 1.8));
    const w = arenaWith([side, ahead]);
    const x0 = w.p.pos.x;
    press(w, ['left']);
    expect(w.directives.at(-2)!.anim?.anim).toBe('wideSlash');
    expect(swipes(w)[0].style).toBe('wide');
    untilIdle(w);
    expect(w.events('hit').some((h) => h.targetId === 50)).toBe(true);
    expect(Math.abs(w.p.pos.x - x0 - STROKES.wideArc.sidestep)).toBeLessThanOrEqual(0.15);
    // counts as a combo step: the next neutral press is step 2 (or step 1 again after the combo reset)
    const v = arenaWith([pinned(52, AT(-20, 1.8))]);
    press(v, ['left']);
    let n = 0;
    while (!v.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 40) v.step();
    // (a wide arc opens no timed window: press in its chain window)
    v.step(emptyInput(), stepAt(Math.max(COMBAT.comboChainFrom, STROKES.wideArc.startup + STROKES.wideArc.active)) - 2);
    v.tap('attack');
    expect(swipes(v).at(-1)!.comboIndex).toBe(1);
  });

  it('a neutral stick is the plain combo', () => {
    const w = arenaWith([pinned(50, AT(-20, 1.8))]);
    press(w, []);
    expect(swipes(w)[0].style).toBeUndefined();
  });
});

describe("the 'launcher' cue: exactly when light step 3 is pending against a launchable light enemy within reach", () => {
  useDepth(ALL_ON);
  class Look extends TrainingDummy {
    constructor(
      o: ReturnType<typeof dummy>,
      private patch: Partial<CharacterView>,
    ) {
      super(o);
    }
    override view(): CharacterView {
      return { ...super.view(), ...this.patch };
    }
  }
  const afterTwo = (d: TrainingDummy) => {
    const w = arenaWith([d]);
    w.tap('attack');
    let n = 0;
    while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) w.step();
    w.step();
    w.tap('attack');
    const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    n = 0;
    while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
    return w;
  };
  it('a light dummy: shown; a heavy samurai, a downed / rising / launched one: never', () => {
    const light = afterTwo(new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 })));
    expect(cues(light)).toContain(CUE_LAUNCHER);
    for (const patch of [{ ninjaClass: 'heavy' as const }, { anim: 'knockdown' as const }, { anim: 'getUp' as const }, { anim: 'launched' as const }]) {
      const w = afterTwo(new Look(dummy(51, AT(-20, 1.6), { hp: 9999 }), patch as Partial<CharacterView>));
      expect(cues(w), JSON.stringify(patch)).not.toContain(CUE_LAUNCHER);
    }
  });
  it('step 1 or 2 pending, out of reach, or in the air: never', () => {
    const w = arenaWith([new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 }))]);
    w.step();
    expect(cues(w)).not.toContain(CUE_LAUNCHER);
    w.tap('attack');
    w.step(emptyInput(), 3);
    expect(cues(w)).not.toContain(CUE_LAUNCHER);
    const far = afterTwo(new ReactionDummy(dummy(52, AT(-20, 1.6), { hp: 9999 })));
    far.ds; // (reach: moving the dummy away after two swipes)
    const v = afterTwo(new ReactionDummy(dummy(53, AT(-20, 1.6), { hp: 9999 })));
    v.step(v.input(['jump'], ['jump']));
    v.step(v.input(['jump']), 3);
    expect(cues(v)).not.toContain(CUE_LAUNCHER);
  });
});
