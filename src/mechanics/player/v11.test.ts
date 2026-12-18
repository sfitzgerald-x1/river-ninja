// Movement v3 item 1: THICKET concealment + noise (plan §9.1) and PlayerActor.camera().
import { describe, expect, it } from 'vitest';
import type { AnimState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { deliverHit, makeHit } from '../shared/damage';
import { canHear, canSee, type VisionParams } from '../shared/perception';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { STEALTH } from '../shared/tuning';
import { inp, rig, type Rig } from './testkit';

const DT = FIXED_DT;
const VISION: VisionParams = { range: 22, halfAngleDeg: 60, upDeg: 45, downDeg: 45, eyeHeight: 1.6 };
/** Flat ground; a bamboo thicket over x −10…10, z 10…40; grass over x 20…40, z 10…40. */
const grove = (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.solids = [];
  l.zones = [
    { id: 1101, kind: 'thicket', box: box3(-10, -1, 10, 10, 4, 40) },
    { id: 1102, kind: 'grass', box: box3(20, -1, 10, 40, 1.2, 40) },
  ];
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** A watcher `d` m in front (+Z) of the player, looking back at it. */
const seenFrom = (r: Rig, d: number) =>
  canSee(r.sim.context(inp({}), DT), { pos: { x: r.p.pos.x, y: 0, z: r.p.pos.z + d }, yaw: Math.PI }, r.p, VISION).seen;
const heardFrom = (r: Rig, d: number) => canHear({ x: r.p.pos.x + d, y: 0, z: r.p.pos.z }, r.p);
/** A combat module that plays `anim` (optionally a quiet pose) on the listed steps. */
function swiping(onSteps: Set<number>, anim: AnimState = 'swipe', quiet = false) {
  let step = 0;
  const combat: PlayerCombatModule = {
    update: (): MotorDirective => (onSteps.has(step++) ? { ...FREE, anim: { anim, time: 0, progress: 0.5 }, ...(quiet ? { quiet: true } : {}) } : FREE),
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
  return combat;
}

describe('item 1: thicket concealment', () => {
  it('standing in a thicket: hidden — not seen from 8 m, seen at 2 m', () => {
    const r = rig({ x: 0, y: 0, z: 20 }, { level: grove });
    r.run(10);
    expect(r.p.stealth().hidden).toBe(true);
    expect(r.p.stealth().sneaking).toBe(false);
    expect(seenFrom(r, 8)).toBe(false);
    expect(seenFrom(r, 2)).toBe(true);
  });
  it('sprinting through a thicket: hidden on every step inside, not seen from 8 m; the rustle is heard at 12 m', () => {
    const r = rig({ x: -8, y: 0, z: 20 }, { yaw: Math.PI / 2, level: grove });
    let n = 0;
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['forward', 'sprint'], yaw: Math.PI / 2 });
      if (r.p.pos.x > 9) break;
      if (i < 20) continue; // (up to speed)
      n++;
      expect(r.p.stealth().hidden).toBe(true);
      expect(seenFrom(r, 8)).toBe(false);
      expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseThicketSprint);
      expect(heardFrom(r, 12)).toBe(true);
    }
    expect(n).toBeGreaterThan(5);
  });
  it('walking through a thicket is not heard at 12 m (walk noise as in the open)', () => {
    const r = rig({ x: -8, y: 0, z: 20 }, { yaw: Math.PI / 2, level: grove });
    for (let i = 0; i < 40; i++) {
      r.step({ move: { x: 0, y: 0.4 }, yaw: Math.PI / 2 });
      if (i > 10) {
        expect(r.p.stealth().hidden).toBe(true);
        expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseWalk);
        expect(heardFrom(r, 12)).toBe(false);
      }
    }
  });
  it('a swipe reveals while it plays and for 1.5 s after, then hides again', () => {
    const r = rig({ x: 0, y: 0, z: 20 }, { level: grove, combat: swiping(new Set([50, 51, 52, 53, 54])) }); // (30 settle steps + 20)
    r.run(20);
    expect(r.p.stealth().hidden).toBe(true);
    r.run(5); // the swipe
    expect(r.p.stealth().hidden).toBe(false);
    expect(seenFrom(r, 8)).toBe(true);
    const steps = Math.round(STEALTH.thicketRevealTime / DT);
    for (let i = 0; i < steps - 2; i++) {
      r.step({});
      expect(r.p.stealth().hidden, `step ${i} after the swipe`).toBe(false);
    }
    r.run(4);
    expect(r.p.stealth().hidden).toBe(true);
  });
  for (const anim of ['throw', 'chargeWindup', 'chargeSpin'] as const)
    it(`a ${anim} reveals while it plays and for 1.5 s after`, () => {
      const steps = new Set<number>();
      for (let i = 50; i < 70; i++) steps.add(i);
      const r = rig({ x: 0, y: 0, z: 20 }, { level: grove, combat: swiping(steps, anim) });
      r.run(20);
      expect(r.p.stealth().hidden).toBe(true);
      for (let i = 0; i < 20; i++) {
        r.step({});
        expect(r.p.stealth().hidden).toBe(false);
      }
      r.run(Math.round(STEALTH.thicketRevealTime / DT) - 2);
      expect(r.p.stealth().hidden).toBe(false);
      r.run(4);
      expect(r.p.stealth().hidden).toBe(true);
    });
  for (const [what, anim] of [
    ['a behind-assassination', 'assassinate'],
    ['a plunge (assassination from above)', 'assassinate'],
  ] as const)
    it(`${what} started inside a thicket (quiet pose) never unhides the player`, () => {
      const steps = new Set<number>();
      for (let i = 50; i < 110; i++) steps.add(i);
      const r = rig({ x: 0, y: 0, z: 20 }, { level: grove, combat: swiping(steps, anim, true) });
      r.run(20);
      for (let i = 0; i < 160; i++) {
        r.step({});
        expect(r.p.stealth().hidden, `step ${i}`).toBe(true);
      }
    });
  it('an attack and a dodge on the same step still reveal (judged on the combat directive, not the stripped one)', () => {
    const r = rig({ x: 0, y: 0, z: 20 }, { level: grove, combat: swiping(new Set([50])) });
    r.run(20);
    r.step({ down: ['dodge'], pressed: ['dodge'] }); // the dodge replaces the directive with FREE this step
    expect(r.p.motor.mode).toBe('dodge');
    expect(r.p.stealth().hidden).toBe(false);
    r.run(30);
    expect(r.p.stealth().hidden).toBe(false); // the linger
  });
  it('a hit inside a thicket reveals for 1.5 s', () => {
    const r = rig({ x: 0, y: 0, z: 20 }, { level: grove });
    r.run(10);
    deliverHit(r.sim.context(inp({}), DT), r.p, makeHit({ id: 77, pos: { x: 0, y: 0, z: 22 } }, r.p, { kind: 'enemySlash', damage: 1, knockback: 2 }));
    r.run(Math.round(1.0 / DT));
    expect(r.p.stealth().hidden).toBe(false);
    r.run(Math.round(0.6 / DT));
    expect(r.p.stealth().hidden).toBe(true);
  });
  it('leaving the thicket reveals at once', () => {
    const r = rig({ x: 0, y: 0, z: 37 }, { level: grove });
    let wasHidden = false;
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['forward'] });
      const inside = r.p.bounds().min.z < 40;
      if (inside) wasHidden = r.p.stealth().hidden;
      else {
        expect(wasHidden).toBe(true);
        expect(r.p.stealth().hidden).toBe(false);
        return;
      }
    }
    throw new Error('never left the thicket');
  });
  it('grass is unchanged: standing in it is not hidden, sneaking is', () => {
    const r = rig({ x: 30, y: 0, z: 20 }, { level: grove });
    r.run(10);
    expect(r.p.stealth().hidden).toBe(false);
    r.run(10, { down: ['sneak'] });
    expect(r.p.stealth().hidden).toBe(true);
  });
});

describe('item 1: PlayerActor.camera()', () => {
  it('is null before the first step, then the last input’s camera position and yaw', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: grove, settle: 0 });
    expect(r.p.camera()).toBeNull();
    const i = inp({ yaw: 1.2 });
    i.cameraPos = { x: 3, y: 4, z: -5 };
    r.step(i);
    expect(r.p.camera()).toEqual({ pos: { x: 3, y: 4, z: -5 }, yaw: 1.2 });
  });
});
