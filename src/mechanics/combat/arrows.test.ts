// Combat v3a: archers' arrows through the kit's projectile factory, sword cuts against them (swept), the thicket
// reveal signal combat gives the player, and player shurikens against the new classes.
import { describe, expect, it, onTestFinished } from 'vitest';
import type { InputState, ProjectileLike } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import { throwShuriken, type ShurikenSpec } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { StubPlayer } from '../shared/testing/stubs';
import { ARCHER, COMBAT } from '../shared/tuning';
import { createShuriken, isCuttable, STUCK_DIR_SPEED } from './shuriken';
import { DEPTH } from './depth';
import { AT, dummy, makeArena, stepAt, wall } from './testing';

const stub = (o: PlayerOptions) => new StubPlayer(o);
const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;

/** An archer's arrow (the ARCHER numbers) from `pos` along `dir` (normalised here). */
const arrowSpec = (pos: Vec3, dir: Vec3, o: Partial<ShurikenSpec> = {}): ShurikenSpec => {
  const l = Math.hypot(dir.x, dir.y, dir.z);
  return {
    kind: 'arrow',
    radius: ARCHER.arrowRadius,
    ownerId: 900,
    faction: 'enemy',
    pos: { ...pos },
    vel: { x: (dir.x / l) * ARCHER.arrowSpeed, y: (dir.y / l) * ARCHER.arrowSpeed, z: (dir.z / l) * ARCHER.arrowSpeed },
    damage: ARCHER.arrowDamage,
    hitKind: 'enemyArrow',
    gravity: ARCHER.arrowGravity,
    flatTime: ARCHER.arrowFlatTime,
    life: ARCHER.arrowLife,
    ...o,
  };
};
const fire = (w: Arena, spec: ShurikenSpec): ProjectileLike => throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, spec);
/** Analytic drop (m) after flying `dist` metres horizontally (flat for flatTime, then g). */
const dropAt = (dist: number, speed: number = ARCHER.arrowSpeed, flat: number = ARCHER.arrowFlatTime, g: number = ARCHER.arrowGravity) => {
  const t = Math.max(0, dist / speed - flat);
  return 0.5 * g * t * t;
};
const STEP = ARCHER.arrowSpeed * FIXED_DT; // 0.567 m per step
/** Geometry tests hit a training dummy (enemy faction): the same arrow, flown as a hostile-to-enemies projectile. */
const AT_DUMMY = { faction: 'player' as const };

describe('arrows through the kit factory (ARCHER numbers)', () => {
  it('view kind "arrow", no spin, collision radius from the spec (a 0.15 m graze misses an arrow, hits a shuriken)', () => {
    const run = (kind: 'arrow' | 'shuriken') => {
      const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-12, 0), { hp: 30, awareness: 'alert' })]);
      w.settle();
      const body = w.ds[0].bounds();
      // fly along +z past the dummy, the path 0.15 m outside its box (between the arrow's 0.12 and the shuriken's 0.18)
      const x = body.max.x + 0.15;
      const p = fire(w, kind === 'arrow' ? arrowSpec({ x, y: 1.1, z: -6 }, { x: 0, y: 0, z: 1 }, AT_DUMMY) : { ...arrowSpec({ x, y: 1.1, z: -6 }, { x: 0, y: 0, z: 1 }, AT_DUMMY), kind: undefined, radius: undefined });
      w.step(emptyInput(), 3);
      const v = p.view();
      w.step(emptyInput(), 30);
      return { v, hp: w.ds[0].hp() };
    };
    const a = run('arrow');
    expect(a.v.kind).toBe('arrow');
    expect(a.v.spin).toBe(0);
    expect(a.hp).toBe(30);
    const s = run('shuriken');
    expect(s.v.kind).toBe('shuriken');
    expect(s.v.spin).toBeGreaterThan(0);
    expect(s.hp).toBeLessThan(30);
  });

  it('the arc: flat for 0.25 s, then 12 m/s² — the drop over 20 m matches the analytic value', () => {
    const w = makeArena(stub, AT(-20, -8), 0);
    const y0 = 6;
    const p = fire(w, arrowSpec({ x: -30, y: y0, z: 9 }, { x: 1, y: 0, z: 0 }));
    let n = 0;
    while (p.view().pos.x < -10 && n++ < 120) w.step();
    const v = p.view();
    const flown = v.pos.x + 30;
    const drop = y0 - v.pos.y;
    expect(v.stuck).toBe(false);
    // explicit-Euler integration adds at most one step's worth of fall speed × time
    expect(drop).toBeGreaterThan(dropAt(flown) - 0.02);
    expect(drop).toBeLessThan(dropAt(flown) + ARCHER.arrowGravity * FIXED_DT * (flown / ARCHER.arrowSpeed) + 0.02);
    expect(dropAt(20)).toBeCloseTo(0.686, 2); // ≈ 0.69 m at 20 m (the tuning comment says ≈ 0.4: see the report)
  });

  it('never tunnels a 0.3 m wall at 34 m/s: 60 sub-frame phase offsets, stuck on the face, the body behind untouched', () => {
    for (let k = 0; k < 60; k++) {
      const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-12, 0), { hp: 30, awareness: 'alert' })], (l) => {
        l.solids.push(wall(9001, -14.3, 0, -1, -14, 3, 1));
      });
      w.settle();
      w.clear();
      const p = fire(w, arrowSpec({ x: -22 - (k / 60) * STEP, y: 1.1, z: 0 }, { x: 1, y: 0, z: 0 }, AT_DUMMY));
      w.step(emptyInput(), 40);
      const v = p.view();
      expect(v.stuck, `offset ${k}`).toBe(true);
      expect(v.pos.x).toBeCloseTo(-14.3, 3);
      expect(w.ds[0].hp()).toBe(30);
      const imp = w.events('projectileImpact');
      expect(imp).toHaveLength(1);
      expect(imp[0]).toMatchObject({ onEntity: false, normal: { x: -1, y: 0, z: 0 } });
    }
  });

  it("never slips past a body's edge: a path just inside the inflated box hits at all 60 phase offsets", () => {
    for (let k = 0; k < 60; k++) {
      const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-12, 0), { hp: 30, awareness: 'alert' })]);
      w.settle();
      const body = w.ds[0].bounds();
      const z = body.max.z + ARCHER.arrowRadius - 0.01; // grazes the corner region by 1 cm
      const p = fire(w, arrowSpec({ x: -22 - (k / 60) * STEP, y: 1.1, z }, { x: 1, y: 0, z: 0 }, AT_DUMMY));
      w.step(emptyInput(), 40);
      expect(w.ds[0].hp(), `offset ${k}`).toBe(30 - ARCHER.arrowDamage);
      expect(p.alive()).toBe(false);
    }
  });

  it('a stuck arrow: view stuck, |vel| = 1 mm/s along its flight direction (the renderer\'s pose), removed after shurikenStuckTime', () => {
    const w = makeArena(stub, AT(-20, -8), 0, [], (l) => l.solids.push(wall(9001, -14.3, 0, -1, -14, 3, 1)));
    const dir = { x: 1, y: -0.1, z: 0.2 };
    const p = fire(w, arrowSpec({ x: -20, y: 1.6, z: -0.5 }, dir));
    w.step(emptyInput(), 20);
    const v = p.view();
    expect(v.stuck).toBe(true);
    expect(Math.hypot(v.vel.x, v.vel.y, v.vel.z)).toBeCloseTo(STUCK_DIR_SPEED, 9);
    // the stored direction is the flight direction at impact (gravity has not bent it yet: still inside flatTime)
    const l = Math.hypot(dir.x, dir.y, dir.z);
    expect(v.vel.x / STUCK_DIR_SPEED).toBeCloseTo(dir.x / l, 6);
    expect(v.vel.z / STUCK_DIR_SPEED).toBeCloseTo(dir.z / l, 6);
    w.step(emptyInput(), stepAt(COMBAT.shurikenStuckTime) + 2);
    expect(p.alive()).toBe(false);
  });

  it('hits a standing (real) player at 12 / 20 / 28 m when aimed with the drop compensated: 1 pip, knocked back along the flight', () => {
    for (const d of [12, 20, 28]) {
      const w = makeArena(real, AT(-6, 0, 0), 0);
      w.settle();
      const chest = chestOf(w.p);
      const from = { x: chest.x - d, y: chest.y + 0.5, z: chest.z };
      const goal = { x: chest.x, y: chest.y + dropAt(d), z: chest.z };
      const hp0 = w.p.hud().hp;
      w.clear();
      fire(w, arrowSpec(from, { x: goal.x - from.x, y: goal.y - from.y, z: 0 }));
      w.step(emptyInput(), 60);
      expect(w.p.hud().hp, `${d} m`).toBe(hp0 - ARCHER.arrowDamage);
      const hit = w.events('hit')[0];
      expect(hit.kind).toBe('enemyArrow');
      expect(hit.dir.x).toBeGreaterThan(0.9); // along the flight (+x)
    }
  });
});

describe('dodging an arrow (real player, i-frames)', () => {
  it('every press tick whose i-frames cover the contact evades (no damage, perfectDodge, the arrow flies on); the others are hit', () => {
    const covered: number[] = [];
    const hitRuns: number[] = [];
    for (let press = 0; press <= 30; press++) {
      const w = makeArena(real, AT(-15, 0, 0), Math.PI / 2); // facing +x; a dodge with no input rolls straight back (−x)
      w.setCamera(Math.PI / 2);
      w.settle();
      const hp0 = w.p.hud().hp;
      const chest = chestOf(w.p);
      // head-on from +x, 30 steps away from the chest's front
      const p = fire(w, arrowSpec({ x: chest.x + 0.4 + 30 * STEP, y: chest.y, z: chest.z }, { x: -1, y: 0, z: 0 }));
      w.clear();
      let invAtContact: boolean | null = null;
      for (let t = 0; t < 60; t++) {
        const before = p.view().pos.x;
        w.step(t === press ? w.input(['dodge'], ['dodge']) : emptyInput());
        const after = p.alive() ? p.view().pos.x : -Infinity;
        const front = w.p.bounds().max.x + ARCHER.arrowRadius;
        if (invAtContact === null && before >= front && after < front) invAtContact = w.p.view().invulnerable;
      }
      const damaged = w.p.hud().hp < hp0;
      if (invAtContact) {
        covered.push(press);
        expect(damaged, `press ${press}`).toBe(false);
        expect(w.events('perfectDodge').length).toBeGreaterThan(0);
        expect(w.events('projectileImpact').filter((e) => e.onEntity)).toHaveLength(0); // it flew on
      } else {
        hitRuns.push(press);
        expect(damaged, `press ${press}`).toBe(true);
      }
    }
    // the i-frame window (0.03–0.30 s) is ≈ 16 steps; the roll moves the body, so the covered press ticks are a contiguous band
    expect(covered.length).toBeGreaterThanOrEqual(10);
    expect(covered.at(-1)! - covered[0] + 1).toBe(covered.length);
    expect(hitRuns.length).toBeGreaterThan(0);
  });
});

describe('cutting arrows with the sword (swept: every sub-frame offset)', () => {
  /** Arena facing +z; an arrow head-on from +z at chest height, `lead` s of flight from the blade's mid-reach. */
  const arrowAt = (w: Arena, lead: number, k: number, reach: number) => {
    const chest = chestOf(w.p);
    return fire(w, arrowSpec({ x: chest.x, y: chest.y, z: chest.z + reach + ARCHER.arrowSpeed * lead + (k / 60) * STEP }, { x: 0, y: 0, z: -1 }));
  };
  const swipeCut = (index: number) => {
    const s = COMBAT.swipes[index];
    for (let k = 0; k < 60; k++) {
      const w = makeArena(stub, AT(-20, -6), 0);
      w.settle();
      for (let i = 0; i < index; i++) {
        w.tap('attack');
        let n = 0;
        while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
      }
      w.clear();
      const hp0 = w.p.hud().hp;
      // spawned on the press step: it is at the blade's half reach in the middle of the active frames
      w.step(w.input([], ['attack']));
      expect(w.events('swipe').at(-1)).toMatchObject({ comboIndex: index, air: false });
      const p = arrowAt(w, s.startup + s.active / 2 - FIXED_DT, k, s.radius * 0.5);
      w.step(w.input([], [], ['attack']));
      w.step(emptyInput(), 40);
      expect(p.alive(), `swipe ${index + 1}, offset ${k}`).toBe(false);
      expect(w.events('deflect').filter((e) => e.targetId === p.id)).toHaveLength(1);
      expect(w.p.hud().hp).toBe(hp0);
      expect(w.events('hit')).toHaveLength(0);
    }
  };
  it('swipe 1 cuts it', () => swipeCut(0));
  it('swipe 2 cuts it', () => swipeCut(1));
  it('swipe 3 cuts it', () => swipeCut(2));

  it('an air swipe cuts it', () => {
    const s = COMBAT.airSwipe;
    for (let k = 0; k < 60; k++) {
      const w = makeArena(stub, AT(-20, -6), 0);
      w.settle();
      w.step(w.input(['jump'], ['jump']));
      w.step(w.input(['jump']), 8);
      w.clear();
      const hp0 = w.p.hud().hp;
      w.step(w.input(['jump'], ['attack']));
      expect(w.events('swipe').at(-1)).toMatchObject({ air: true });
      const p = arrowAt(w, s.startup + s.active / 2 - FIXED_DT, k, s.radius * 0.5);
      w.step(w.input(['jump'], [], ['attack']));
      w.step(emptyInput(), 40);
      expect(p.alive(), `offset ${k}`).toBe(false);
      expect(w.events('deflect').filter((e) => e.targetId === p.id)).toHaveLength(1);
      expect(w.p.hud().hp).toBe(hp0);
    }
  });

  it('the charge spin cuts it', () => {
    for (let k = 0; k < 60; k++) {
      const w = makeArena(stub, AT(-20, -6), 0);
      w.settle();
      w.step(w.input([], ['attack']));
      w.step(w.input(['attack']), stepAt(COMBAT.chargeFull) - 1);
      w.clear();
      const hp0 = w.p.hud().hp;
      w.step(w.input([], [], ['attack'])); // release: the spin starts
      expect(w.events('chargeRelease')).toHaveLength(1);
      const p = arrowAt(w, COMBAT.spin.active / 2 - FIXED_DT, k, w.events('chargeRelease')[0].radius * 0.5);
      w.step(emptyInput(), 40);
      expect(p.alive(), `offset ${k}`).toBe(false);
      expect(w.events('deflect').filter((e) => e.targetId === p.id)).toHaveLength(1);
      expect(w.p.hud().hp).toBe(hp0);
    }
  });

  it('a swipe whose active frames are over before the arrow arrives does not cut it (the window is real)', () => {
    const w = makeArena(stub, AT(-20, -6), 0);
    w.settle();
    w.clear();
    const hp0 = w.p.hud().hp;
    w.step(w.input([], ['attack']));
    const s = COMBAT.swipes[0];
    const p = arrowAt(w, s.startup + s.active + 0.15, 0, s.radius);
    w.step(w.input([], [], ['attack']));
    w.step(emptyInput(), 40);
    expect(w.events('deflect')).toHaveLength(0);
    expect(p.alive()).toBe(false);
    expect(w.p.hud().hp).toBe(hp0 - ARCHER.arrowDamage);
  });
});

describe('thicket reveal: what combat reports (the player decides `hidden`)', () => {
  // the player reveals while the directive carries an `anim` override; assassinations carry `quiet: true` and must not
  // reveal — so the rule the player needs is `reveal = !!d.anim && !d.quiet` (see the report)
  const reveals = (d: { anim?: unknown; quiet?: boolean }) => !!d.anim && !d.quiet;

  it('a swipe reveals on every step from the press to its last recovery frame, then stops', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('attack');
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 60) w.step();
    w.step();
    const d = w.directives;
    const len = stepAt(COMBAT.swipes[0].startup + COMBAT.swipes[0].active + COMBAT.swipes[0].recovery);
    expect(d.slice(0, len).every(reveals)).toBe(true);
    expect(reveals(d.at(-1)!)).toBe(false);
  });

  it('a charge wind-up and the spin reveal on every step', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.step(w.input([], ['attack']));
    w.step(w.input(['attack']), stepAt(COMBAT.chargeFull));
    w.step(w.input([], [], ['attack']));
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 90) w.step();
    const d = w.directives.slice(0, -1);
    expect(d.some((x) => (x.anim as { anim?: string } | undefined)?.anim === 'chargeWindup')).toBe(true);
    expect(d.some((x) => (x.anim as { anim?: string } | undefined)?.anim === 'chargeSpin')).toBe(true);
    expect(d.every(reveals)).toBe(true);
  });

  it('a throw reveals from the press for throwAnimTime (it never slows the run)', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.clear();
    w.tap('throw');
    w.step(emptyInput(), 40);
    const flags = w.directives.map(reveals);
    const n = stepAt(COMBAT.throwAnimTime);
    expect(flags.slice(0, n).every(Boolean)).toBe(true);
    expect(flags.slice(n + 1).some(Boolean)).toBe(false);
  });

  it('an assassination never reveals: every step carries quiet (behind kill and plunge)', () => {
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
    w.settle();
    w.step(w.input(['sneak']), 10);
    w.clear();
    w.step(w.input(['sneak'], ['attack']));
    let n = 0;
    while (w.kit.combat.phase() !== 'idle' && n++ < 90) w.step(w.input(['sneak']));
    expect(w.events('assassinate')).toHaveLength(1);
    const steps = w.directives.filter((d) => (d.anim as { anim?: string } | undefined)?.anim === 'assassinate');
    expect(steps.length).toBe(stepAt(COMBAT.assassinTime));
    expect(steps.some(reveals)).toBe(false);

    const q = makeArena(stub, AT(0, 79.05, 6.45), Math.PI, [dummy(51, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
    q.settle();
    q.clear();
    q.step(q.input([], ['attack']));
    n = 0;
    while (q.kit.combat.phase() !== 'idle' && n++ < 120) q.step();
    expect(q.events('assassinate')).toHaveLength(1);
    expect(q.directives.filter((d) => (d.anim as { anim?: string } | undefined)?.anim === 'assassinate').some(reveals)).toBe(false);
  });
});

describe('player shurikens against the new classes', () => {
  const thrower = (target: { hp: number; awareness?: 'unaware' | 'alert' }, thicket = false) => {
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(60, AT(-20, 8), { hp: target.hp, awareness: target.awareness ?? 'alert' })], (l) => {
      if (thicket) l.zones.push({ id: 9100, kind: 'thicket', box: box3(-23, -1, -3, -17, 4, 3) });
    });
    w.settle();
    return w;
  };
  const throwAt = (w: Arena): InputState => {
    const i = w.input([], ['throw']);
    const chest = chestOf(w.p);
    const goal = chestOf(w.ds[0]);
    const d = { x: goal.x - chest.x, y: goal.y - chest.y, z: goal.z - chest.z };
    const l = Math.hypot(d.x, d.y, d.z);
    i.cameraPos = { x: chest.x, y: chest.y, z: chest.z - 0.5 };
    i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
    return i;
  };
  const volley = (w: Arena, n: number) => {
    for (let k = 0; k < n; k++) {
      w.step(throwAt(w));
      w.step(emptyInput(), stepAt(COMBAT.throwCooldown) + 30);
    }
  };

  it(`an archer-hp target (${ARCHER.hp}) dies to four shurikens (${COMBAT.shurikenDamage} each), not three`, () => {
    const w = thrower({ hp: ARCHER.hp });
    volley(w, 3);
    expect(w.ds[0].alive()).toBe(true);
    expect(w.ds[0].hp()).toBe(ARCHER.hp - 3 * COMBAT.shurikenDamage);
    volley(w, 1);
    expect(w.ds[0].alive()).toBe(false);
  });

  it('the sneak multiplier is unchanged: an unaware archer-hp target takes × shurikenSneakMul', () => {
    const w = thrower({ hp: ARCHER.hp, awareness: 'unaware' });
    volley(w, 1);
    expect(w.events('hit')[0].damage).toBe(COMBAT.shurikenDamage * COMBAT.shurikenSneakMul);
  });

  it('a shuriken thrown from inside a thicket flies and hits normally', () => {
    const w = thrower({ hp: ARCHER.hp }, true);
    expect(w.sim.physics.inZone(w.p.bounds(), 'thicket')).toBe(true);
    volley(w, 1);
    expect(w.events('throw')).toHaveLength(1);
    expect(w.ds[0].hp()).toBe(ARCHER.hp - COMBAT.shurikenDamage);
  });
});

describe('lock-on and thrown shurikens vs a distant archer on a 6 m wall', () => {
  /** A 6 m wall top at z [zWall, zWall+2]; the archer stands on it `d` m (horizontal) from the player. */
  const perch = (d: number) => {
    const zWall = -6 + d - 1;
    const w = makeArena(stub, AT(-20, -6), 0, [dummy(70, { x: -20, y: 6.01, z: -6 + d }, { hp: ARCHER.hp })], (l) => {
      l.solids.push({ id: 9200, box: box3(-22, 0, zWall, -18, 6, zWall + 2), material: 'stone' });
    });
    w.settle();
    return w;
  };
  const aimAtArcher = (w: Arena, extra: string[] = []) => {
    const i = w.input([], extra as never[]);
    const c = chestOf(w.p);
    const g = chestOf(w.ds[0]);
    const d = { x: g.x - c.x, y: g.y - c.y, z: g.z - c.z };
    const l = Math.hypot(d.x, d.y, d.z);
    i.cameraPos = { x: c.x, y: c.y + 0.6, z: c.z - 3 };
    const e = { x: g.x - i.cameraPos.x, y: g.y - i.cameraPos.y, z: g.z - i.cameraPos.z };
    const el = Math.hypot(e.x, e.y, e.z);
    i.aimDir = { x: e.x / el, y: e.y / el, z: e.z / el };
    void l;
    return i;
  };

  it(`lock range is COMBAT.lockRange (${COMBAT.lockRange} m, 3D): a perched archer safely inside locks and the lock survives unpressed updates; safely outside it does not`, () => {
    // the archer's chest is ≈ 6 m above the player's: the horizontal distance at which the 3D distance reaches lockRange
    const edge = Math.sqrt(COMBAT.lockRange * COMBAT.lockRange - 36);
    for (const [d, locks] of [
      [edge - 2, true],
      [edge + 2, false],
    ] as const) {
      const w = perch(d);
      w.clear();
      w.step(aimAtArcher(w, ['lock']));
      const ev = w.events('lockOn');
      expect(ev.length > 0 && ev[0].targetId === 70, `${d.toFixed(1)} m`).toBe(locks);
      if (locks) {
        w.step(emptyInput(), 30); // unpressed updates: the lock holds (lockBreakRange ≥ lockRange)
        expect(w.kit.combat.lock.target?.id).toBe(70);
        expect(w.events('lockOn')).toHaveLength(1);
      }
    }
  });

  it('free aim at the archer 25 m away on the 6 m wall: the aim assist targets its chest and the shuriken lands (drop ≈ 0.32 m, uncompensated)', () => {
    // (the legacy crosshair assist, DEPTH.throwAuto off — auto-targeting is pinned in throw.test.ts)
    const prevAuto = DEPTH.throwAuto;
    DEPTH.throwAuto = false;
    onTestFinished(() => {
      DEPTH.throwAuto = prevAuto;
    });
    const w = perch(25);
    w.clear();
    w.step(aimAtArcher(w, ['throw']));
    w.step(emptyInput(), 60);
    expect(w.events('throw')).toHaveLength(1);
    expect(w.ds[0].hp()).toBe(ARCHER.hp - COMBAT.shurikenDamage);
    const hit = w.events('hit')[0];
    // it lands below the chest by about the analytic drop (the assist aims straight at the chest)
    const drop = dropAt(25 * 1.03, COMBAT.shurikenSpeed as number, COMBAT.shurikenFlatTime, COMBAT.shurikenGravity);
    expect(drop).toBeGreaterThan(0.2);
    expect(drop).toBeLessThan(0.4);
    expect(chestOf(w.ds[0]).y - hit.pos.y).toBeGreaterThan(0);
  });
});

describe('determinism', () => {
  it('the same arrow / cut / dodge scenario twice gives the identical event log', () => {
    const run = () => {
      const w = makeArena(real, AT(-15, 0, 0), Math.PI / 2);
      w.setCamera(Math.PI / 2);
      w.settle();
      const chest = chestOf(w.p);
      for (let k = 0; k < 3; k++) fire(w, arrowSpec({ x: chest.x + 8 + 6 * k, y: chest.y, z: chest.z }, { x: -1, y: 0, z: 0 }));
      w.clear();
      w.step(w.input([], ['attack']));
      w.step(w.input([], [], ['attack']), 20);
      w.step(w.input(['dodge'], ['dodge']));
      w.step(emptyInput(), 60);
      return JSON.stringify(w.log);
    };
    expect(run()).toBe(run());
  });
});

describe('the sword intercepts a projectile BEFORE its impact, never past it (review B1 / B2)', () => {
  /** Real player at (−20, 0) facing +z; first swipe pressed on tick 0; `spawn` runs at the start of active tick 4. */
  const scene = (spawn: (w: Arena) => ProjectileLike, opts: { swipe?: boolean; cover?: boolean } = {}) => {
    const w = makeArena(real, AT(-20, 0), 0, [], (l) => {
      if (opts.cover) l.solids.push({ id: 9300, box: box3(-21, 0, 1.85, -19, 3, 1.95), material: 'stone' });
    });
    w.settle();
    w.clear();
    const hp0 = w.p.hud().hp;
    w.step(opts.swipe === false ? emptyInput() : w.input([], ['attack']));
    w.step(opts.swipe === false ? emptyInput() : w.input([], [], ['attack']));
    w.step(emptyInput(), 2);
    const p = spawn(w);
    w.step(emptyInput(), 40);
    return { w, p, damaged: w.p.hud().hp < hp0 };
  };
  const enemyShuriken = (pos: Vec3, vel: Vec3): ShurikenSpec => ({ ownerId: 900, faction: 'enemy', pos, vel, damage: 1, hitKind: 'enemyShuriken', gravity: 0, life: 3 });

  for (const kind of ['arrow', 'shuriken'] as const) {
    it(`cover: a ${kind} stopped by a wall in front of the blade sticks in it — no deflect, a surface impact (with and without the swipe)`, () => {
      for (const swipe of [false, true]) {
        const { w, p } = scene(
          (x) =>
            fire(
              x,
              kind === 'arrow'
                ? arrowSpec({ x: -20, y: 1.02, z: 2.15 }, { x: 0, y: 0, z: -1 })
                : enemyShuriken({ x: -20, y: 1.02, z: 2.15 }, { x: 0, y: 0, z: -22 }),
            ),
          { swipe, cover: true },
        );
        expect(w.events('deflect'), `swipe ${swipe}`).toHaveLength(0);
        expect(p.view().stuck).toBe(true);
        expect(p.view().pos.z).toBeCloseTo(1.95, 3);
        expect(w.events('projectileImpact')).toMatchObject([{ onEntity: false }]);
        if (swipe) expect(w.events('swipe')).toHaveLength(1);
      }
    });
  }

  for (const behind of [0.5, 0.68]) {
    it(`an arrow arriving from BEHIND (${behind} m behind the centre at active tick 4) hits the player — the frontal swipe does not cut it`, () => {
      const { w, damaged } = scene((x) => fire(x, arrowSpec({ x: x.p.pos.x, y: chestOf(x.p).y, z: x.p.pos.z - behind }, { x: 0, y: 0, z: 1 })));
      expect(w.events('deflect')).toHaveLength(0);
      expect(damaged).toBe(true);
      expect(w.events('projectileImpact')).toMatchObject([{ onEntity: true }]);
    });
  }

  it('a side shot passing behind the blade and a head-on shot above the swipe band are not cut', () => {
    const side = scene((x) => fire(x, arrowSpec({ x: x.p.pos.x - 6, y: chestOf(x.p).y, z: x.p.pos.z - 1.2 }, { x: 1, y: 0, z: 0 })));
    expect(side.w.events('deflect')).toHaveLength(0);
    expect(side.damaged).toBe(false);
    const high = scene((x) => fire(x, arrowSpec({ x: x.p.pos.x, y: chestOf(x.p).y + COMBAT.swipes[0].halfHeight + 1, z: x.p.pos.z + 6 }, { x: 0, y: 0, z: -1 }, { gravity: 0 })));
    expect(high.w.events('deflect')).toHaveLength(0);
    expect(high.damaged).toBe(false);
  });
});

describe('projectile life is exact (review S3)', () => {
  // gravity off, flying high over the range: a 1.6 s arrow covers exactly 54.4 m (96 steps of 0.567 m), never a 97th
  const flight = (wallAt: number) => {
    const w = makeArena(stub, AT(-20, -8), 0, [], (l) => {
      l.solids.push({ id: 9400, box: box3(-30 + wallAt, 25, -2, -30 + wallAt + 1, 35, 2), material: 'stone' });
    });
    const p = fire(w, arrowSpec({ x: -30, y: 30, z: 0 }, { x: 1, y: 0, z: 0 }, { gravity: 0 }));
    w.clear();
    w.step(emptyInput(), 120);
    return { w, p };
  };
  it('a wall at 54.3 m catches the arrow', () => {
    const { w } = flight(54.3);
    expect(w.events('projectileImpact')).toMatchObject([{ onEntity: false }]);
  });
  it('a wall at 54.6 m is never reached: the arrow expires at 54.4 m', () => {
    const { w, p } = flight(54.6);
    expect(w.events('projectileImpact')).toHaveLength(0);
    expect(p.alive()).toBe(false);
    expect(p.view().pos.x + 30).toBeCloseTo(ARCHER.arrowSpeed * ARCHER.arrowLife, 6);
  });
});

describe('an assassination cancels a throw still in the hand (review S5)', () => {
  for (let off = 1; off <= stepAt(COMBAT.throwStartup); off++) {
    it(`behind kill: attack ${off} tick(s) after the throw press — no shuriken leaves, ammo refunded`, () => {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0, hp: 30 })]);
      w.settle();
      w.step(w.input(['sneak']), 10);
      expect(w.kit.combat.hud().prompt).toBe('Assassinate');
      w.clear();
      w.step(w.input(['sneak'], ['throw']));
      w.step(w.input(['sneak'], [], ['throw']), off - 1);
      w.step(w.input(['sneak'], ['attack']));
      w.step(w.input(['sneak']), 60);
      expect(w.events('assassinate')).toHaveLength(1);
      expect(w.events('throw')).toHaveLength(0);
      expect(w.kit.combat.hud().shuriken).toBe(COMBAT.shurikenMax);
    });
  }
  it('plunge from the ledge: attack right after a throw press — no shuriken leaves, ammo refunded', () => {
    for (let off = 1; off <= stepAt(COMBAT.throwStartup); off++) {
      const w = makeArena(stub, AT(0, 79.05, 6.45), Math.PI, [dummy(51, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI, hp: 30 })]);
      w.settle();
      expect(w.kit.combat.hud().prompt).toBe('Assassinate');
      w.clear();
      w.step(w.input([], ['throw']));
      w.step(w.input([], [], ['throw']), off - 1);
      w.step(w.input([], ['attack']));
      w.step(emptyInput(), 90);
      expect(w.events('assassinate'), `offset ${off}`).toHaveLength(1);
      expect(w.events('throw')).toHaveLength(0);
      expect(w.kit.combat.hud().shuriken).toBe(COMBAT.shurikenMax);
    }
  });
});

describe('flight integration (review follow-up)', () => {
  // a free arrow high over the range, driven directly with any dt (not through the Sim)
  const freeArrow = (w: Arena, o: Partial<ShurikenSpec> = {}) =>
    createShuriken(w.sim.context(emptyInput(), FIXED_DT), arrowSpec({ x: -30, y: 40, z: 0 }, { x: 1, y: 0, z: 0 }, o)) as ProjectileLike;
  const fly = (w: Arena, p: ProjectileLike, dt: number, steps: number) => {
    const ctx = w.sim.context(emptyInput(), dt);
    for (let k = 0; k < steps; k++) p.update(ctx);
    return p.view();
  };

  it('gravity starts at flatTime even inside a step: age 0.247 → 0.257 with dt 0.010 falls at g·0.007 = 0.084 m/s', () => {
    const w = makeArena(stub, AT(-20, -8), 0);
    const p = freeArrow(w);
    fly(w, p, 0.247, 1);
    const v = fly(w, p, 0.01, 1);
    expect(v.vel.y).toBeCloseTo(-ARCHER.arrowGravity * 0.007, 9);
  });

  it('dt 1/60, 1/600 (hit-stop 0.1×) and a fractional 0.01: the same fall speed at the same age, and the height within the integrator\'s own drift', () => {
    const runs = [
      [1 / 60, 18, 30],
      [1 / 600, 180, 300],
      [0.01, 30, 50],
    ] as const; // [dt, steps to age 0.3, steps to age 0.5]
    for (const age of [0.3, 0.5]) {
      const res = runs.map(([dt, s3, s5]) => {
        const w = makeArena(stub, AT(-20, -8), 0);
        const p = freeArrow(w);
        return { dt, v: fly(w, p, dt, age === 0.3 ? s3 : s5) };
      });
      const fall = age - ARCHER.arrowFlatTime;
      for (const r of res) {
        // velocity is exact under the split step: −g·(age − flatTime), whatever the step size
        expect(r.v.vel.y, `dt ${r.dt}`).toBeCloseTo(-ARCHER.arrowGravity * fall, 9);
        // semi-implicit Euler over the falling part lies below the exact parabola by g·dt·t_fall/2 — the onset adds nothing
        const exactY = 40 - 0.5 * ARCHER.arrowGravity * fall * fall;
        const drift = (ARCHER.arrowGravity * r.dt * fall) / 2;
        expect(Math.abs(r.v.pos.y - (exactY - drift)), `dt ${r.dt} age ${age}`).toBeLessThan(0.001);
      }
      // 1/600 and 0.01 (both with no onset error) agree within 1 mm at the same age
      expect(Math.abs(res[1].v.pos.y - res[2].v.pos.y)).toBeLessThan(0.001 + (ARCHER.arrowGravity * (0.01 - 1 / 600) * fall) / 2);
    }
  });

  it('the standard 60 Hz trajectory is bit-identical to the whole-step reference (the 18 m shot)', () => {
    const w = makeArena(stub, AT(-20, -8), 0);
    const p = freeArrow(w);
    // reference: the pre-fix integrator (gravity for a whole step once age > flatTime, semi-implicit)
    let age = 0;
    let vy = 0;
    let y = 40;
    let x = -30;
    for (let k = 0; k < 32; k++) {
      age += FIXED_DT;
      if (age > ARCHER.arrowFlatTime) vy -= ARCHER.arrowGravity * FIXED_DT;
      y += vy * FIXED_DT;
      x += ARCHER.arrowSpeed * FIXED_DT;
      const v = fly(w, p, FIXED_DT, 1);
      expect(v.pos.y, `step ${k + 1}`).toBe(y);
      expect(v.vel.y).toBe(vy);
      expect(v.pos.x).toBe(x);
    }
    expect(x + 30).toBeGreaterThan(18);
  });

  it('a zero-length update (full pause) changes nothing and does not expire the projectile', () => {
    const w = makeArena(stub, AT(-20, -8), 0);
    const p = freeArrow(w);
    fly(w, p, FIXED_DT, 5);
    const before = p.view();
    fly(w, p, 0, 10);
    expect(p.alive()).toBe(true);
    expect(p.view()).toEqual(before);
    fly(w, p, FIXED_DT, 1);
    expect(p.view().pos.x).toBeGreaterThan(before.pos.x);
  });

  it('isCuttable needs cut(), flightPreview() and a finite positive radius', () => {
    const w = makeArena(stub, AT(-20, -8), 0);
    const real = freeArrow(w);
    expect(isCuttable(real)).toBe(true);
    const base = { id: 1, alive: () => true, update: () => {}, view: () => real.view(), cut: () => {}, flightPreview: () => null, radius: 0.1 };
    expect(isCuttable(base as unknown as ProjectileLike)).toBe(true);
    expect(isCuttable({ ...base, flightPreview: undefined } as unknown as ProjectileLike)).toBe(false);
    expect(isCuttable({ ...base, radius: 0 } as unknown as ProjectileLike)).toBe(false);
    expect(isCuttable({ ...base, radius: Number.NaN } as unknown as ProjectileLike)).toBe(false);
    expect(isCuttable({ ...base, radius: Infinity } as unknown as ProjectileLike)).toBe(false);
  });
});
