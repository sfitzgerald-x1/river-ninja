// DENSE GROWTH (user: "slow walking movement too through thick bamboo, but you can use stealth effectively in it"; the
// Mechanics Lead's rule): how far off he is noticed in it depends on his gait, a waiting ambush does not notice a careful
// sneaker, and enemies on foot are slowed as he is. THE REAL PLAYER on real input in a flat strip of flagged thicket.
//
// Nothing is emulated: `hiddenRange` by his gait and the noise of a run or a roll are the real player's own (player.ts).
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState, Level, Solid, Zone } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { createHeavy } from '../heavy';
import { denseDepth } from '../shared/growth';
import { canHear, canSee, concealment, movementNoise, springsWaiting, stealthOf, walkerSpeed } from '../shared/perception';
import { stubShuriken } from '../shared/testing/stubs';
import { HEAVY, MOVE, NINJA, STEALTH } from '../shared/tuning';
import type { NinjaActor } from './index';
import { at, flatLevel, setupReal, spawn, zone, type World } from './testkit';

const PI = Math.PI;
/** `Level.growths`: the ground's shape alone, with no zone and no hunt. */
const GROWTHS = (square: { x: number; z: number }[]): [string, () => Level][] => [
  ['a growth, no zone and no hunt', () => ({ ...flatLevel([]), growths: [{ id: 1, bounds: square, trails: [] }] }) as unknown as Level],
];
const strip = (dense: boolean): Level => flatLevel([], [{ ...zone('thicket', box3(-30, -1, -30, 30, 8, 30)), ...(dense ? { dense: true } : {}) } as Zone]);

/** (the player publishes his own half: player.ts) */
function wire(w: World): World {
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
  // ——— the reviewer's findings on cd12be09 ———
  it('a sneaker starting right in front of its face (1.95 m) is noticed at once: standing that close to it does not hide him', () => {
    for (const [deg, r, notices] of [[0, 1.95, true], [0, 2.2, true], [45, 1.95, true], [49, 2.2, true], [51, 2.2, false], [90, 1.95, false], [180, 1.95, false], [180, 1.7, false]] as const) {
      const a = (deg * PI) / 180, w = build([waiting(3114, 0, 0)], at(r * Math.sin(a), 0, r * Math.cos(a)), true, PI);
      for (let i = 0; i < 150; i++) w.step(scriptedInput(['sneak']));
      expect(sprung(w), `${deg} degrees, ${r} m`).toBe(notices ? 1 : 0);
      expect(ninja(w, 3114).awareness() !== 'unaware', `${deg} degrees, ${r} m`).toBe(notices);
    }
  });
  it('found from behind it stays passive there; circled round to its front it notices him, inside 50 degrees and not before', () => {
    const w = build([waiting(3115, 0, 0)], at(0, 0, -4), true), n = ninja(w, 3115);
    const go = (q: Vec3) => { for (let i = 0; i < 300 && distXZ(w.player.pos, q) > 0.04 && !sprung(w); i++) w.step(toward(w, q, 'sneak')); };
    go(at(0, 0, -1.7));
    for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
    expect((n as unknown as { found: boolean }).found, 'he has found it').toBe(true);
    expect(sprung(w), 'and stands behind it unnoticed').toBe(0);
    for (let deg = 170; deg >= 0 && !sprung(w); deg -= 5) go(at(2.2 * Math.sin((deg * PI) / 180), 0, 2.2 * Math.cos((deg * PI) / 180)));
    expect(sprung(w)).toBe(1);
    const bearing = Math.abs(Math.atan2(w.player.pos.x - n.pos.x, w.player.pos.z - n.pos.z)) * (180 / PI);
    expect(bearing).toBeGreaterThan(44);
    expect(bearing).toBeLessThanOrEqual(50.5);
  });
  it('its mates sprung by something else, one he had found joins them the moment it sees him itself', () => {
    const w = build([waiting(3116, 0, 0), waiting(3117, 12, 0)], at(0, 0, -1.7), true), n = ninja(w, 3116);
    for (let i = 0; i < 30; i++) w.step(scriptedInput(['sneak']));
    ninja(w, 3117).notice(w.ctx(), at(12, 0, 3), 'hit'); // (a blow springs the group: the found one stays the opening)
    (ninja(w, 3117) as unknown as { springGroup(c: unknown, s: unknown): void }).springGroup(w.ctx(), null);
    for (let i = 0; i < 30; i++) w.step(scriptedInput(['sneak']));
    expect(n.awareness(), 'found, he behind it: passive').toBe('unaware');
    for (let deg = 170; deg >= 0 && n.awareness() === 'unaware'; deg -= 5) {
      const q = at(2.2 * Math.sin((deg * PI) / 180), 0, 2.2 * Math.cos((deg * PI) / 180));
      for (let i = 0; i < 300 && distXZ(w.player.pos, q) > 0.04 && n.awareness() === 'unaware'; i++) w.step(toward(w, q, 'sneak'));
    }
    expect(n.awareness()).not.toBe('unaware');
    expect(sprung(w), 'one cue').toBe(1);
  });
  it('a runner heard on the very step he enters the road circle is looked for where he was HEARD, not at the road point', () => {
    const wallAt = { id: 9, box: box3(-4, 0, -30, -2, 4, 30), material: 'stone' } as Solid; // (they hear him through it; they do not see him)
    const level = () => { const l = strip(true); return { ...l, solids: [...l.solids, wallAt] }; };
    const from = at(-10, 0, -14), runs = (w: World) => w.step(scriptedInput(['forward']));
    // the first place he is audible at, with no group to spring
    const c = setupReal([], from, level(), 0) as unknown as World;
    let heardAt: Vec3 | null = null;
    for (let i = 0; i < 300 && !heardAt; i++) {
      runs(c);
      if (canHear(at(0, 0, 0), c.player)) heardAt = { ...c.player.pos };
    }
    expect(heardAt).not.toBeNull();
    const road = at(heardAt!.x, 0, heardAt!.z + 5);
    const w = setupReal([waiting(3118, 0, 0, 0, { ambush: { at: road, radius: 5.025 } })], from, level(), 0) as unknown as World;
    for (let i = 0; i < 300 && !sprung(w); i++) runs(w);
    expect(sprung(w)).toBe(1);
    expect(distXZ(w.player.pos, road), 'he is in the circle on that step').toBeLessThanOrEqual(5.025);
    const stim = (ninja(w, 3118) as unknown as { stim: Vec3 }).stim;
    expect(distXZ(stim, w.player.pos), 'it goes where it heard him').toBeLessThan(0.3);
    expect(distXZ(stim, road)).toBeGreaterThan(4);
  });
  it('posted high above its road: a runner it only HEARS, through a wall, it goes to look for; the road trigger still finds him', () => {
    const perch: Solid = { id: 8, box: box3(-2, 0, -2, 2, 5, 2), material: 'stone' } as Solid, wallAt: Solid = { id: 9, box: box3(-4, 0, -30, -3, 12, 30), material: 'stone' } as Solid;
    const build2 = (radius: number, road: Vec3) => {
      const l = strip(true);
      return setupReal([spawn(3119, at(0, 5, 0), 0, { groupId: 31, ambush: { at: road, radius } })], at(-9, 0, -16), { ...l, solids: [...l.solids, perch, wallAt] }, 0) as unknown as World;
    };
    const until = (w: World) => {
      for (let i = 0; i < 300 && !sprung(w); i++) w.step(scriptedInput(['forward']));
      expect(sprung(w)).toBe(1);
      const spot = { ...w.player.pos };
      const levels: string[] = [];
      for (let i = 0; i < 90; i++) {
        w.step(scriptedInput(['sneak']));
        levels.push(ninja(w, 3119).awareness());
      }
      return { spot, levels, stim: (ninja(w, 3119) as unknown as { stim: Vec3 | null }).stim };
    };
    const heard = until(build2(1, at(20, 0, 20)));
    expect(heard.levels, 'never alert on sound alone').not.toContain('alert');
    expect(heard.levels.at(-1)).toBe('suspicious');
    expect(distXZ(heard.stim!, heard.spot), 'it looks where it heard him').toBeLessThan(0.3);
    // the road trigger, out of its hearing (he walks, wrapped in no growth at all): the exception as on main
    const l = flatLevel([perch, wallAt]);
    const w = setupReal([spawn(3119, at(0, 5, 0), 0, { groupId: 31, ambush: { at: at(-9, 0, -4), radius: 6 } })], at(-9, 0, -16), l, 0) as unknown as World;
    expect(until(w).levels).toContain('alert');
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
  it('a ROLL standing up within 12 m springs it; one out of the crouch does not (the user: it stays stealthy)', () => {
    for (const quiet of [false, true]) {
      const w = build([waiting(3142, 0, 0, 0, { ambush: { at: at(0, 0, 25), radius: 2 } })], at(-3, 0, -9), true);
      for (let i = 0; i < 10; i++) w.step(scriptedInput(['sneak']));
      for (let i = 0; i < 10; i++) w.step(quiet ? scriptedInput(['sneak']) : emptyInput());
      expect(sprung(w)).toBe(0);
      expect(stealthOf(w.player).sneaking).toBe(quiet);
      const x = w.player.pos.x;
      w.step(toward(w, at(20, 0, -9), quiet ? 'sneak' : 'walk', ['dodge']));
      for (let i = 0; i < 10; i++) w.step(quiet ? scriptedInput(['sneak']) : emptyInput());
      expect(w.player.pos.x - x, 'he rolled').toBeGreaterThan(0.8);
      expect(sprung(w)).toBe(quiet ? 0 : 1);
    }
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
  it('a red keeping pace with a runner is not taken for stuck; one held up by a wall still is', () => {
    const chase = (walled: boolean) => {
      const l = flatLevel(walled ? [{ id: 9, box: box3(-40, 0, 2, 40, 6, 3), material: 'stone' } as Solid] : [], [{ ...zone('thicket', box3(-90, -1, -90, 90, 9, 90)), dense: true } as Zone]);
      const w = setupReal([spawn(3190, at(0, 0, -60), 0, { groupId: 33 })], at(0, 0, walled ? 6 : -54), l, 0) as unknown as World;
      const n = ninja(w, 3190) as unknown as { unreachable: boolean; pos: Vec3 };
      if (walled) Object.assign(n.pos, at(0, n.pos.y, 0));
      let gaveUp = -1, fastest = 0;
      for (let i = 0; i < 12 * 60; i++) {
        w.player.health.hp = w.player.health.max;
        ninja(w, 3190).notice(w.ctx(), { ...w.player.pos }, 'group');
        const z = n.pos.z;
        w.step(walled ? scriptedInput() : scriptedInput(['forward']));
        fastest = Math.max(fastest, (n.pos.z - z) * 60);
        if (gaveUp < 0 && n.unreachable) gaveUp = w.sim.time;
      }
      return { gaveUp, fastest, gap: distXZ(n.pos, w.player.pos) };
    };
    const open = chase(false);
    expect(open.fastest, 'it runs, at his pace').toBeGreaterThan(4.4);
    expect(open.gaveUp, 'never marked unreachable in 12 s').toBe(-1);
    expect(chase(true).gaveUp, 'a wall between them: it gives up as before').toBeGreaterThan(0);
  });
});

// THE GROUND's SHAPE STANDS ALONE (the Mechanics Lead): everything above asks growth.ts denseDepth and nothing else, so
// growth with no 'thicket' zone under it hides, wakes and slows exactly alike.
describe('dense growth with no thicket zone under it', () => {
  const square = [{ x: -60, z: -60 }, { x: 60, z: -60 }, { x: 60, z: 60 }, { x: -60, z: 60 }];
  const grounds: [string, () => Level][] = [
    ['a flagged thicket', () => flatLevel([], [{ ...zone('thicket', box3(-60, -1, -60, 60, 8, 60)), dense: true } as Zone])],
    ["a hunt's ground off its trails", () => ({ ...flatLevel([]), hunts: [{ id: 1, bounds: square, trails: [], denseOffTrail: true }] }) as unknown as Level],
    ...GROWTHS(square),
  ];
  const on = (l: Level, sp: EnemySpawn[], p: Vec3, yaw = 0) => setupReal(sp, p, l, yaw) as unknown as World;
  for (const [name, ground] of grounds) {
    it(`${name}: noticed at 2.5, 6 and 12 m by his gait`, () => {
      for (const [gait, far] of [['sneak', 2.5], ['walk', 6], ['run', 12]] as const) {
        const w = on(ground(), [spawn(3201, at(0, 0, 0), 0, { groupId: 35 })], at(0, 0, 18), PI);
        let d = Infinity;
        for (let i = 0; i < 900 && !(ninja(w, 3201) as unknown as { seen: boolean }).seen; i++) {
          w.step(toward(w, at(0, 0, 0), gait));
          d = distXZ(w.player.pos, ninja(w, 3201).pos);
        }
        expect(d, gait).toBeLessThanOrEqual(far + 0.01);
        expect(d, gait).toBeGreaterThan(far - 0.35);
      }
    });
    it(`${name}: a sneaker passes behind a waiting ambush and kills from behind, its mate unaware; a runner springs it`, () => {
      const w = on(ground(), [waiting(3211, 0, 0), waiting(3212, 7, 8)], at(-7, 0, -3), PI / 2);
      for (let i = 0; i < 700 && w.player.pos.x < -0.3; i++) w.step(toward(w, at(0, 0, -3), 'sneak'));
      expect(sprung(w)).toBe(0);
      for (let i = 0; i < 300 && distXZ(w.player.pos, ninja(w, 3211).pos) > 1.8; i++) w.step(toward(w, ninja(w, 3211).pos, 'sneak'));
      w.step(toward(w, ninja(w, 3211).pos, 'sneak', ['attack']));
      for (let i = 0; i < 60; i++) w.step(scriptedInput(['sneak']));
      expect(ninja(w, 3211).alive()).toBe(false);
      expect(sprung(w)).toBe(0);
      expect(ninja(w, 3212).awareness()).toBe('unaware');
      const r = on(ground(), [waiting(3213, 0, 0, 0, { ambush: { at: at(0, 0, 40), radius: 2 } })], at(0, 0, -18));
      for (let i = 0; i < 300 && !sprung(r); i++) r.step(toward(r, at(0, 0, 30), 'run'));
      expect(sprung(r)).toBe(1);
      expect(distXZ(r.player.pos, ninja(r, 3213).pos)).toBeGreaterThan(11);
    });
    it(`${name}: a chasing red runs no faster than he does`, () => {
      const w = on(ground(), [spawn(3221, at(0, 0, -50), 0, { groupId: 36 })], at(0, 0, -44)), n = ninja(w, 3221);
      let top = 0;
      for (let i = 0; i < 480; i++) {
        w.player.health.hp = w.player.health.max;
        n.notice(w.ctx(), { ...w.player.pos }, 'group');
        const z = n.pos.z;
        w.step(scriptedInput(['forward']));
        if (i > 60) top = Math.max(top, (n.pos.z - z) * 60);
      }
      expect(top).toBeGreaterThan(MOVE.dense.run - 0.4);
      expect(top).toBeLessThan(MOVE.dense.run + 0.1);
    });
  }
});
