// V2.2 — the confirmation review of c5eda46: regressions from the reviewer's repros (real player + kit).
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { CUE_LAUNCHER } from './playerCombat';
import { ReactionDummy } from './reactionDummy';
import { AT, dummy, makeArena, stepAt, useDepth, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const yawOfDir = (d: Vec3) => Math.atan2(d.x, d.z);
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const swipes = (w: Arena) => w.events('swipe') as unknown as { dir: Vec3; style?: string; kind?: string }[];
const look = (w: Arena, i: InputState, yaw: number): InputState => {
  w.setCamera(yaw);
  i.cameraYaw = yaw;
  return i;
};
const HEAVY = 'heavy' as Action;
const deg = (d: number) => (d * Math.PI) / 180;

describe('V2.2 B1: each button owns its snapshot; a delayed charge release spins where the camera looked at the RELEASE', () => {
  useDepth(ALL_ON);
  it('light one; heavy buffered at 0°, then a left click at 90° before the chain point: the heavy executes at 0°', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, w.input([], [], ['attack']), 0), 3);
    w.step(look(w, w.input([], [HEAVY]), 0));
    w.step(look(w, w.input([], ['attack']), deg(90)));
    let n = 0;
    while (swipes(w).length < 2 && n++ < 60) w.step(look(w, emptyInput(), deg(90)));
    expect(swipes(w)[1].style).toBe('heavy');
    expect(angDiff(yawOfDir(swipes(w)[1].dir), 0)).toBeLessThan(1e-6);
  });
  it('held past chargeHold during swipe one and released at 90° while the swipe still runs: the spin goes along 90°', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.settle();
    w.step(look(w, w.input([], ['attack']), 0));
    for (let k = 0; k < stepAt(COMBAT.chargeHold) + 2; k++) w.step(look(w, w.input(['attack']), 0));
    expect(w.kit.combat.phase()).toBe('swipe'); // still in the first swipe (it whiffed: long recovery)
    w.step(look(w, w.input([], [], ['attack']), deg(90)));
    let n = 0;
    while (w.kit.combat.phase() !== 'spin' && n++ < 60) w.step(look(w, emptyInput(), 0));
    expect(w.kit.combat.phase()).toBe('spin');
    w.step(look(w, emptyInput(), 0));
    expect(angDiff(w.p.yaw, deg(90))).toBeLessThan(1e-3);
  });
});

describe('V2.2 B2: the slide attack strikes ALONG THE SLIDE; its carry never enters a hazard', () => {
  useDepth(ALL_ON);
  const slideWith = (camDeg: number, dummies: ReturnType<typeof dummy>[] = [], zone?: { min: Vec3; max: Vec3 }, place?: (w: Arena) => void) => {
    const w = makeArena(real, AT(-20, -25), 0, dummies, zone ? (l) => l.zones.push({ id: 9991, kind: 'deepWater', box: zone }) : undefined);
    w.settle();
    for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak'], ['sneak']), 0));
    w.step(look(w, w.input(['forward', 'sprint', 'sneak']), 0), 8);
    expect(w.m.mode).toBe('slide');
    place?.(w);
    const cam = deg(camDeg);
    const keep: Action[] = ['sprint', 'sneak'];
    const probe = look(w, w.input(keep), cam);
    probe.move = { x: -Math.sin(-cam), y: Math.cos(-cam) };
    w.step(probe);
    const cue = cues(w).includes('slideAttack');
    const i = look(w, w.input(keep, ['attack']), cam);
    i.move = { x: -Math.sin(-cam), y: Math.cos(-cam) };
    w.step(i);
    return { w, cue };
  };
  it('the camera 150° off: the cut sweeps along the slide (+Z, its 200° wedge) — a dummy ahead on the slide takes the legSweep, one on the camera bearing (outside that wedge) does not', () => {
    // the dummies are placed once the slide is under way (in the run-up they would block it)
    let z0 = 0;
    const { w, cue } = slideWith(150, [], undefined, (v) => {
      z0 = v.p.pos.z;
      v.sim.add(new TrainingDummy(dummy(50, AT(-20, z0 + 2.2), { hp: 999 })));
      v.sim.add(new TrainingDummy(dummy(51, AT(-20 + Math.sin(deg(150)) * 1.8, z0 + Math.cos(deg(150)) * 1.8), { hp: 999 })));
    });
    expect(cue).toBe(true);
    const sw = swipes(w).at(-1)!;
    expect(sw.kind).toBe('slide');
    expect(angDiff(yawOfDir(sw.dir), 0)).toBeLessThan(0.05);
    w.step(emptyInput(), 20);
    const hit = w.events('hit');
    expect(hit.some((h) => h.targetId === 50 && h.kind === 'legSweep')).toBe(true);
    expect(hit.some((h) => h.targetId === 51)).toBe(false);
  });
  it('the camera 150° off: never refused — a slide attack along the slide, the cue shown', () => {
    const { w, cue } = slideWith(150);
    expect(cue).toBe(true);
    expect(swipes(w).at(-1)!.kind).toBe('slide');
    expect(angDiff(yawOfDir(swipes(w).at(-1)!.dir), 0)).toBeLessThan(0.05);
  });
  it('a deepWater zone starting ≈ 0.4 m ahead of the body at the attack: the carry stops before it; no pip lost to the attack', () => {
    // find where the slide attack starts, then place the zone 0.39 m beyond the body's front there
    const dry = slideWith(0);
    const zStart = dry.w.p.pos.z;
    const front = zStart + 0.35 + 0.39;
    const { w } = slideWith(0, [], { min: { x: -26, y: -3, z: front }, max: { x: -14, y: 0.5, z: front + 8 } });
    const hp = w.p.health.hp;
    w.step(emptyInput(), 40);
    expect(w.p.health.hp).toBe(hp);
    expect(w.p.pos.z + 0.35).toBeLessThanOrEqual(front + 1e-3);
  });
});

describe('V2.2 B3: one cone-filtered landing plan; the facing never follows the assist', () => {
  useDepth(ALL_ON);
  it('from 8 m looking north, a target 1.5 m away at 30°: the facing stays north (the landing may be assisted)', () => {
    const w = makeArena(real, AT(-20, 0, 8), 0, [dummy(50, AT(-20 + Math.sin(deg(30)) * 1.5, Math.cos(deg(30)) * 1.5), { hp: 100 })]);
    w.step(look(w, emptyInput(), 0));
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, emptyInput(), 0), 3);
    expect(w.log.some((e) => (e[0] as string) === 'dropStart')).toBe(true);
    expect(angDiff(w.p.yaw, 0)).toBeLessThan(1e-3);
  });
  it('a short-drop enemy on a side ledge BEHIND the camera does not veto a legal drop to the ground', () => {
    // the airtime began from 5.5 m (a roof); a ledge top at 3.6 m south-behind with an enemy on it: chosen as the landing
    // it would leave only 1.9 m of rise (< launchRise) — outside the camera cone it is never part of the plan
    const w = makeArena(real, AT(-20, 0, 8), 0, [dummy(50, AT(-20, -1.0, 3.6), { hp: 100 })], (l) => l.solids.push(wall(9992, -21, 0, -2.0, -19, 3.6, -0.6) as never));
    (w.kit.combat as unknown as { launchY: number }).launchY = 5.5;
    w.step(look(w, emptyInput(), 0));
    (w.kit.combat as unknown as { launchY: number }).launchY = 5.5;
    w.step(look(w, w.input([], ['attack']), 0));
    w.step(look(w, emptyInput(), 0), 3);
    expect(w.log.some((e) => (e[0] as string) === 'dropStart')).toBe(true);
    expect(swipes(w).filter((s) => !s.style && !s.kind)).toHaveLength(0); // not an air swipe
  });
});

describe('V2.2 S1: the launcher cue asks the receiver (launchable?())', () => {
  useDepth(ALL_ON);
  const afterTwo = (d: TrainingDummy) => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.sim.add(d);
    w.settle();
    w.tap('attack');
    let n = 0;
    while (!w.log.some((e) => (e[0] as string) === 'swipeWindow') && n++ < 60) w.step();
    w.step();
    w.tap('attack');
    const seen = w.log.filter((e) => (e[0] as string) === 'swipeWindow').length;
    n = 0;
    while (w.log.filter((e) => (e[0] as string) === 'swipeWindow').length === seen && n++ < 60) w.step();
    w.step(emptyInput(), 3);
    return w;
  };
  it('a grounded reaction dummy: the cue; 0.10 m airborne, bodyless, immune, or a dummy without launchable(): none', () => {
    expect(cues(afterTwo(new ReactionDummy(dummy(50, AT(-20, 1.6), { hp: 9999 })))).includes(CUE_LAUNCHER)).toBe(true);
    const air = new ReactionDummy(dummy(51, AT(-20, 1.6), { hp: 9999 }));
    const up = air.update.bind(air);
    air.update = (ctx) => {
      up(ctx);
      air.pos.y = 0.1;
      air.vel.y = 0;
      (air as unknown as { grounded: boolean }).grounded = false;
    };
    expect(cues(afterTwo(air)).includes(CUE_LAUNCHER)).toBe(false);
    const ghost = new ReactionDummy(dummy(52, AT(-20, 1.6), { hp: 9999 }));
    (ghost as unknown as { noBodyContact: boolean }).noBodyContact = true;
    expect(cues(afterTwo(ghost)).includes(CUE_LAUNCHER)).toBe(false);
    const immune = new ReactionDummy(dummy(53, AT(-20, 1.6), { hp: 9999 }));
    (immune as unknown as { immuneT: number }).immuneT = 99;
    expect(cues(afterTwo(immune)).includes(CUE_LAUNCHER)).toBe(false);
    expect(cues(afterTwo(new TrainingDummy(dummy(54, AT(-20, 1.6), { hp: 9999 })))).includes(CUE_LAUNCHER)).toBe(false);
  });
});

describe('V2.2 S2: a safe deck over a hazard is safe', () => {
  useDepth(ALL_ON);
  it('a 1 m deck over a deepWater box topping out at 0.5 m: a plain swipe steps its full free distance', () => {
    const w = makeArena(real, AT(-20, 0, 1), 0, [], (l) => {
      l.solids.push(wall(9993, -24, 0, -6, -16, 1, 6) as never);
      l.zones.push({ id: 9994, kind: 'deepWater', box: { min: { x: -24, y: -2, z: -6 }, max: { x: -16, y: 0.5, z: 6 } } });
    });
    w.settle();
    const z0 = w.p.pos.z;
    w.step(w.input([], ['attack']));
    w.step(emptyInput(), 40);
    expect(w.p.pos.z - z0).toBeCloseTo(COMBAT.swipeStepFree[0], 1);
  });
});
