// DENSE GROWTH (user: "slow walking movement too through thick bamboo, but you can use stealth effectively in it"; the
// Mechanics Lead's rule): how far off he is noticed in it depends on his gait, a waiting ambush does not notice a careful
// sneaker, and enemies on foot are slowed as he is. THE REAL PLAYER on real input in a flat strip of flagged thicket.
//
// The one thing emulated is player.ts's half, which lands after this one (the movement coder): `hiddenRange` by his gait,
// and the noise of a run or a roll. Everything else — hidden, the reveal timer, the gait — is the real player's own.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState, Level, Zone } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { createHeavy } from '../heavy';
import { denseDepth } from '../shared/growth';
import { canSee, concealment, movementNoise, springsWaiting, stealthOf, walkerSpeed, type StealthProfile } from '../shared/perception';
import { stubShuriken } from '../shared/testing/stubs';
import { HEAVY, MOVE, NINJA, STEALTH } from '../shared/tuning';
import type { NinjaActor } from './index';
import { at, flatLevel, setupReal, spawn, zone, type World } from './testkit';

const PI = Math.PI;
const strip = (dense: boolean): Level => flatLevel([], [{ ...zone('thicket', box3(-30, -1, -30, 30, 8, 30)), ...(dense ? { dense: true } : {}) } as Zone]);
type P = World['player'] & { stealth(): StealthProfile };

/** player.ts's half: the seen range by gait, and a run's noise. */
function wire(w: World): World {
  const p = w.player as P;
  const real = p.stealth.bind(p);
  p.stealth = () => {
    const s = real();
    if (denseDepth(w.ctx(), p.pos) <= 0) return s;
    const sp = Math.hypot(p.vel.x, p.vel.z), D = STEALTH.dense;
    const running = !s.sneaking && sp > MOVE.walkSpeed + 0.25;
    return { ...s, hiddenRange: s.sneaking ? D.seenSneak : running ? D.seenRun : D.seenWalk, noiseRadius: running ? D.noiseRun : s.noiseRadius };
  };
  return w;
}
const build = (spawns: EnemySpawn[], player: Vec3, dense = true, yaw = 0) => wire(setupReal(spawns, player, strip(dense), yaw) as unknown as World);
type Gait = 'sneak' | 'walk' | 'run';
/** One step's input toward `to` at a gait. */
function toward(w: World, to: Vec3, gait: Gait, pressed: ('attack' | 'throw' | 'dodge')[] = []): InputState {
  const i = scriptedInput(gait === 'sneak' ? ['forward', 'sneak'] : ['forward'], pressed, [], Math.atan2(to.x - w.player.pos.x, to.z - w.player.pos.z));
  if (gait === 'walk') i.move = { x: 0, y: 0.4 };
  return i;
}
const sprung = (w: World) => w.events('ambush').length;
const ninja = (w: World, id: number) => w.ninjas.find((n) => n.id === id)! as NinjaActor;
const waiting = (id: number, x: number, z: number, yaw = 0, extra: Partial<EnemySpawn> = {}): EnemySpawn => spawn(id, at(x, 0, z), yaw, { groupId: 31, ambush: { at: at(0, 0, 4), radius: 9 }, ...extra });

describe('a waiting red ambush in dense growth', () => {
  it('a sneaking player passes 3 m behind it unnoticed and assassinates it: 20 of 20, its mate never springs', () => {
    let passed = 0;
    for (let k = 0; k < 20; k++) {
      const side = k % 2 ? 1 : -1, back = -3 - 0.03 * k;
      const w = build([waiting(3101, 0, 0), waiting(3102, 7, 8)], at(side * (7 + 0.1 * k), 0, back), true);
      // across its back, through the circle, to the far side of its shoulder …
      for (let i = 0; i < 700 && Math.abs(w.player.pos.x) > 0.3; i++) w.step(toward(w, at(0, 0, back), 'sneak'));
      expect(distXZ(w.player.pos, at(0, 0, 4)), 'inside the circle').toBeLessThan(9);
      expect(sprung(w), `run ${k}: unnoticed behind it`).toBe(0);
      // … then up to it, and the blade
      for (let i = 0; i < 300 && distXZ(w.player.pos, ninja(w, 3101).pos) > 1.8; i++) w.step(toward(w, ninja(w, 3101).pos, 'sneak'));
      w.step(toward(w, ninja(w, 3101).pos, 'sneak', ['attack']));
      for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
      expect(ninja(w, 3101).alive(), `run ${k}: assassinated`).toBe(false);
      expect(sprung(w), `run ${k}: silent`).toBe(0);
      expect(ninja(w, 3102).awareness(), `run ${k}: its mate`).toBe('unaware');
      passed++;
    }
    expect(passed).toBe(20);
  });
  it('the same walk through an ordinary thicket springs it (the flag is what hides him)', () => {
    const w = build([waiting(3101, 0, 0), waiting(3102, 7, 8)], at(-9, 0, -3), false);
    for (let i = 0; i < 700 && w.player.pos.x < 0; i++) w.step(toward(w, at(1, 0, -3), 'sneak'));
    expect(sprung(w)).toBe(1);
  });
  it('sneaking up to its FACE he is noticed within 2.5 m, and slipping away it searches the spot he was at, not the road point', () => {
    const road = at(0, 0, -8);
    const w = build([waiting(3111, 0, 0, 0, { ambush: { at: road, radius: 3 } })], at(0.4, 0, 6), true, PI);
    let seenAt = Infinity;
    for (let i = 0; i < 400 && !sprung(w); i++) {
      w.step(toward(w, at(0.4, 0, 0), 'sneak'));
      seenAt = distXZ(w.player.pos, ninja(w, 3111).pos);
    }
    expect(sprung(w)).toBe(1);
    expect(seenAt).toBeLessThanOrEqual(STEALTH.dense.seenSneak + 0.05);
    expect(seenAt).toBeGreaterThan(2);
    const spot = { ...w.player.pos };
    // he slips off sideways, sneaking, behind the growth
    const away = w.ninjas[0] as unknown as { stim: Vec3 | null };
    for (let i = 0; i < 50; i++) w.step(toward(w, at(12, 0, 5), 'sneak'));
    if (ninja(w, 3111).awareness() === 'suspicious') {
      expect(distXZ(away.stim!, spot), 'it looks where he was').toBeLessThan(0.5);
      expect(distXZ(away.stim!, road)).toBeGreaterThan(5);
    } else expect(ninja(w, 3111).awareness(), 'or it still saw him as it rose').toBe('alert');
  });
  it('unseen when it has risen, it is SUSPICIOUS at the spot (the player taken out of sight during the rise)', () => {
    const road = at(0, 0, -8);
    const w = build([waiting(3112, 0, 0, 0, { ambush: { at: road, radius: 3 } })], at(0.4, 0, 6), true, PI);
    for (let i = 0; i < 400 && !sprung(w); i++) w.step(toward(w, at(0.4, 0, 0), 'sneak'));
    const spot = { ...w.player.pos };
    Object.assign(w.player.pos, at(20, w.player.pos.y, 20)); // (out of its sight: the case, not a move he can make)
    for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
    expect(ninja(w, 3112).awareness()).toBe('suspicious');
    expect(distXZ((w.ninjas[0] as unknown as { stim: Vec3 }).stim, spot)).toBeLessThan(0.5);
  });
  it('he stops sneaking inside the circle: it springs on that step', () => {
    const w = build([waiting(3121, 0, 0)], at(-9, 0, -3), true, PI / 2);
    for (let i = 0; i < 300 && w.player.pos.x < -4; i++) w.step(toward(w, at(1, 0, -3), 'sneak'));
    expect(sprung(w)).toBe(0);
    let steps = 0;
    while (!sprung(w) && steps < 30) {
      w.step(emptyInput());
      steps++;
    }
    expect(steps, 'as soon as he stands up').toBeLessThanOrEqual(15);
    expect(stealthOf(w.player).sneaking).toBe(false);
  });
  it('a throw that hits nobody, while sneaking inside the circle, springs it', () => {
    const w = build([waiting(3131, 0, 0)], at(-9, 0, -4), true, PI / 2);
    for (let i = 0; i < 300 && w.player.pos.x < -4; i++) w.step(toward(w, at(1, 0, -4), 'sneak'));
    expect(sprung(w)).toBe(0);
    const i0 = scriptedInput(['sneak'], ['throw'], [], -PI / 2); // away from it
    w.step(i0);
    for (let i = 0; i < 40; i++) w.step(scriptedInput(['sneak'], [], [], -PI / 2));
    expect(sprung(w)).toBe(1);
  });
  for (const [what, gait, dense, from, springs] of [
    ['a RUNNER 11 m off, outside its circle, springs it', 'run', true, 11, true],
    ['a runner 13 m off does not', 'run', true, 13.5, false],
    ['a WALKER 5 m off, outside its circle, does not (only the circle)', 'walk', true, 5, false],
    ['a runner 11 m off in an ORDINARY thicket does not (as today)', 'run', false, 11, false],
  ] as const)
    it(what, () => {
      const w = build([waiting(3141, 0, 0, 0, { ambush: { at: at(0, 0, 25), radius: 2 } })], at(-3, 0, -from), dense);
      for (let i = 0; i < 40; i++) w.step(toward(w, at(20, 0, -from), gait));
      expect(sprung(w)).toBe(springs ? 1 : 0);
    });
  it('a ROLL within 12 m springs it', () => {
    const w = build([waiting(3142, 0, 0, 0, { ambush: { at: at(0, 0, 25), radius: 2 } })], at(-3, 0, -9), true);
    for (let i = 0; i < 10; i++) w.step(scriptedInput(['sneak']));
    expect(sprung(w)).toBe(0);
    w.step(toward(w, at(20, 0, -9), 'walk', ['dodge']));
    for (let i = 0; i < 10; i++) w.step(emptyInput());
    expect(sprung(w)).toBe(1);
  });
  it('the answer does not depend on the order the members update in', () => {
    const members = [waiting(3151, 0, 0), waiting(3152, 3, 1), waiting(3153, -3, 1)];
    const run = (sp: EnemySpawn[]) => {
      const w = build(sp, at(-1, 0, 7), true, PI);
      const out: string[] = [];
      for (let i = 0; i < 260; i++) {
        w.step(toward(w, at(-1, 0, 0), 'sneak'));
        out.push(`${sprung(w)}|${[...w.ninjas].sort((a, b) => a.id - b.id).map((n) => `${n.awareness()}:${n.pos.x.toFixed(3)},${n.pos.z.toFixed(3)}`).join(';')}`);
        if (sprung(w)) break;
      }
      return out;
    };
    expect(run([...members].reverse())).toEqual(run(members));
  });
});

describe('an ordinary standing red in dense growth', () => {
  /** The distance (m, eye to body centre: canSee's) at which it first sees him walking up to its face. */
  const firstSeen = (gait: Gait, dense: boolean): number => {
    const w = build([spawn(3201, at(0, 0, -12), 0)], at(0, 0, 8), dense, PI);
    for (let i = 0; i < 1200; i++) {
      w.step(toward(w, at(0, 0, -12), gait));
      const n = ninja(w, 3201);
      const s = canSee(w.ctx(), n, w.player, { range: NINJA.visionRange, halfAngleDeg: NINJA.visionHalfAngleDeg, upDeg: NINJA.visionUpDeg, downDeg: NINJA.visionDownDeg, eyeHeight: NINJA.eyeHeight });
      if (n.debug().meter > 0 || n.awareness() !== 'unaware') return s.dist;
    }
    return 0;
  };
  it('sees a WALKING player at 6 m, a SNEAKING one at 2.5 m', () => {
    const walk = firstSeen('walk', true), sneak = firstSeen('sneak', true);
    expect(walk).toBeGreaterThan(5.7);
    expect(walk).toBeLessThanOrEqual(6);
    expect(sneak).toBeGreaterThan(2.2);
    expect(sneak).toBeLessThanOrEqual(2.5);
  });
  it('a RUNNER behind it is heard at 12 m: SUSPICIOUS, it comes to look; not alert from the noise', () => {
    const w = build([spawn(3202, at(0, 0, 0), 0)], at(-3, 0, -11), true);
    let first = '';
    for (let i = 0; i < 60 && !first; i++) {
      w.step(toward(w, at(20, 0, -11), 'run'));
      if (ninja(w, 3202).awareness() !== 'unaware') first = ninja(w, 3202).awareness();
    }
    expect(first).toBe('suspicious');
    const far = build([spawn(3203, at(0, 0, 0), 0)], at(-3, 0, -13.5), true);
    for (let i = 0; i < 40; i++) far.step(toward(far, at(20, 0, -13.5), 'run'));
    expect(ninja(far, 3203).awareness()).toBe('unaware');
  });
});

describe('enemies on foot are slowed as he is', () => {
  it('a chasing red makes 4.7 m/s deep in it, 7.5 in an ordinary thicket', () => {
    const top = (dense: boolean) => {
      const w = build([spawn(3301, at(0, 0, 0), 0)], at(0, 0, 14), dense);
      ninja(w, 3301).notice(w.ctx(), w.player.pos, 'group');
      let v = 0;
      for (let i = 0; i < 70; i++) {
        w.player.health.invuln = 5;
        w.step(emptyInput());
        v = Math.max(v, Math.hypot(ninja(w, 3301).vel.x, ninja(w, 3301).vel.z));
      }
      return v;
    };
    expect(top(true)).toBeLessThanOrEqual(MOVE.dense.run + 0.05);
    expect(top(true)).toBeGreaterThan(MOVE.dense.run - 0.5);
    expect(top(false)).toBeGreaterThan(6.5);
  });
  it('a heavy walking back to his post makes 2.6 m/s in it, 3.2 outside', () => {
    const top = (dense: boolean) => {
      const w = build([], at(0, 0, 29), dense);
      const h = createHeavy({ id: 3310, kind: 'ninja', class: 'heavy', pos: at(0, 0, -20), yaw: 0, groupId: 33 } as EnemySpawn, w.sim.level, { shuriken: stubShuriken });
      w.sim.add(h);
      for (let i = 0; i < 5; i++) w.step(scriptedInput(['sneak']));
      h.pos.x += 9;
      let v = 0;
      for (let i = 0; i < 90; i++) {
        w.step(scriptedInput(['sneak']));
        v = Math.max(v, Math.hypot(h.vel.x, h.vel.z));
      }
      return v;
    };
    expect(top(true)).toBeLessThanOrEqual(MOVE.dense.walk + 0.05);
    expect(top(false)).toBeGreaterThan(HEAVY.walkSpeed * 0.85);
  });
  it('walkerSpeed eases in from the edge, never speeds anyone up, and is the same number clear of it', () => {
    const w = build([], at(0, 0, 0));
    const c = w.ctx();
    expect(walkerSpeed(c, at(0, 0, 0), 7.5)).toBeCloseTo(MOVE.dense.run, 9);
    expect(walkerSpeed(c, at(0, 0, 0), 3.5)).toBeCloseTo(MOVE.dense.walk, 9);
    expect(walkerSpeed(c, at(0, 0, 0), 2.2)).toBe(2.2);
    expect(walkerSpeed(c, at(-28.75, 0, 0), 7.5)).toBeCloseTo((7.5 + MOVE.dense.run) / 2, 6);
    expect(walkerSpeed(c, at(-40, 0, 0), 7.5)).toBe(7.5);
  });
});

describe('with no dense growth every rule is today\'s', () => {
  it('springsWaiting is the circle alone, whatever his gait; concealment, noise and the hidden range are unchanged', () => {
    const w = build([], at(0, 0, 0), false);
    const c = w.ctx();
    for (const sneaking of [true, false])
      for (const noiseRadius of [0, 3, 7, 13]) {
        const him = Object.create(w.player, { stealth: { value: () => ({ sneaking, hidden: true, noiseRadius }) } }) as typeof w.player;
        expect(springsWaiting(c, him, true, [{ pos: at(0, 0, 1), yaw: PI }])).toBe('circle');
        expect(springsWaiting(c, him, false, [{ pos: at(0, 0, 1), yaw: PI }])).toBeNull();
      }
    expect(concealment(w.sim.physics, w.player.bounds(), false)).toBe('thicket');
    expect(movementNoise(8.5, false, true, MOVE.runSpeed, MOVE.walkSpeed)).toBe(STEALTH.noiseThicketRun);
    expect(movementNoise(12.5, false, true, MOVE.runSpeed, MOVE.walkSpeed)).toBe(STEALTH.noiseThicketSprint);
    const eyes = { range: 16, halfAngleDeg: 50, upDeg: 30, downDeg: 60, eyeHeight: 1.55 };
    const him = Object.create(w.player, { stealth: { value: () => ({ sneaking: false, hidden: true, noiseRadius: 0 }) } }) as typeof w.player;
    expect(canSee(c, { pos: at(0, 0, -6), yaw: 0 }, him, eyes).range).toBe(STEALTH.hiddenRevealRange);
  });
  it('and in it, concealment and noise are the dense ones', () => {
    const w = build([], at(0, 0, 0));
    expect(concealment(w.sim.physics, w.player.bounds(), false, denseDepth(w.ctx(), w.player.pos))).toBe('dense');
    expect(movementNoise(4.7, false, true, MOVE.runSpeed, MOVE.walkSpeed, true)).toBe(12);
    expect(movementNoise(2.6, false, true, MOVE.runSpeed, MOVE.walkSpeed, true)).toBe(STEALTH.noiseWalk);
    expect(movementNoise(2.0, true, true, MOVE.runSpeed, MOVE.walkSpeed, true)).toBe(0);
  });
});
