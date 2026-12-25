// DROP ATTACK (plan §10.4, numbers from shared DROP) on the real player + kit.
import { describe, expect, it } from 'vitest';
import type { Action, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { createPlayer } from '../player';
import { poiseOf } from '../shared/damage';
import type { PlayerOptions } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT, DROP } from '../shared/tuning';
import { terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { DROP_ANIM, dropNumbers, LAND_GRAZE } from './drop';
import { DODGE_LOCK_BUFFER } from './playerCombat';
import { AT, dummy, makeArena, stepAt, wall } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
type DropStart = { ownerId: number; from: { x: number; y: number; z: number }; to: { x: number; y: number; z: number }; duration: number; radius: number };
type DropImpact = { ownerId: number; pos: { x: number; y: number; z: number }; radius: number; height: number; hit: boolean; direct?: boolean };
const starts = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'dropStart').map((e) => e[1] as DropStart);
const impacts = (w: Arena) => w.log.filter((e) => (e[0] as string) === 'dropImpact').map((e) => e[1] as DropImpact);
const swipes = (w: Arena) => w.events('swipe');

/** The real player released `h` m above the meadow (falling from rest); dummies / level edits optional. */
const fallFrom = (h: number, dummies: Parameters<typeof makeArena>[3] = [], level?: Parameters<typeof makeArena>[4], x = -20, z = 0) => {
  const w = makeArena(real, AT(x, z, h), 0, dummies, level);
  w.step(); // airborne, falling
  w.clear();
  return w;
};
/** Press attack now (and release it next step), then run until the drop is over (or `n` steps). */
const attackAndRun = (w: Arena, n = 120, each?: (k: number) => InputState) => {
  w.step(w.input([], ['attack']));
  for (let k = 0; k < n; k++) {
    w.step(each ? each(k) : emptyInput());
    if (impacts(w).length && w.kit.combat.phase() === 'idle') break;
  }
};

describe('drop attack — trigger and priority', () => {
  it('heights 1.5 / 2.2 → air swipe; 2.5 / 4 / 8 / 12 → drop (falling)', () => {
    for (const h of [1.5, 2.2, 2.5, 4, 8, 12]) {
      const w = fallFrom(h + 0.02);
      w.step(w.input([], ['attack']));
      const dove = starts(w).length === 1;
      expect(dove, `${h} m`).toBe(h >= DROP.minHeight);
      if (!dove) expect(swipes(w)[0]).toMatchObject({ air: true });
    }
  });

  it('rising fast (a jump off a 4 m pillar) → air swipe; the same jump on its way down → drop', () => {
    const level = (l: { solids: unknown[] }) => (l.solids as ReturnType<typeof wall>[]).push(wall(9600, -21, 0, -1, -19, 4, 1));
    const w = makeArena(real, AT(-20, 0, 4.01), 0, [], level as never);
    w.settle();
    w.step(w.input(['jump'], ['jump']));
    w.step(w.input(['jump']), 2);
    w.clear();
    expect(w.p.vel.y).toBeGreaterThan(3.2);
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(0);
    expect(swipes(w)[0]).toMatchObject({ air: true });
    // walk off the pillar edge and fall: from 4 m a press dives
    const v = makeArena(real, AT(-20, 0, 4.01), 0, [], level as never);
    v.settle();
    let n = 0;
    while (v.p.view().grounded && n++ < 60) v.step(v.input(['forward']));
    v.step(emptyInput(), 3);
    v.clear();
    v.step(v.input([], ['attack']));
    expect(starts(v)).toHaveLength(1);
  });

  it('a plain jump from the ground never dives (apex < 2.5 m); a hostile level with you gets an air swipe', () => {
    const w = makeArena(real, AT(-20, 0), 0, [dummy(50, AT(-20, 1.6))]);
    w.settle();
    w.step(w.input(['jump'], ['jump']));
    let n = 0;
    while (w.p.vel.y > 0 && n++ < 60) w.step(w.input(['jump']));
    w.clear();
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(0);
    expect(swipes(w)[0]).toMatchObject({ air: true });
  });

  it('with and without a hostile below: both dive; an UNAWARE enemy below → the plunge prompt wins (silent assassination)', () => {
    for (const aw of ['alert', 'unaware'] as const) {
      const w = fallFrom(6, [dummy(50, AT(-20, 1.0), { awareness: aw, hp: 100 })]);
      w.step();
      const prompt = w.kit.combat.hud().prompt;
      w.step(w.input([], ['attack']));
      if (aw === 'unaware') {
        expect(prompt).toBe('Assassinate');
        expect(starts(w)).toHaveLength(0);
        expect(w.kit.combat.phase()).toBe('plunge');
      } else {
        expect(prompt).toBeNull();
        expect(starts(w)).toHaveLength(1);
        expect(starts(w)[0].to.z).toBeCloseTo(1.0, 1); // soft-aimed onto the alert dummy
      }
    }
    const empty = fallFrom(6);
    empty.step(empty.input([], ['attack']));
    expect(starts(empty)).toHaveLength(1);
  });

  it('D1: a REAL wall kick (jump, double jump into the shaft wall, kick) opens the kick window: attack → a drop attack', () => {
    // the test range's shaft: its +X wall east of (−42.5, 74); the same sequence as the movement tests use. Works on a
    // motor that publishes MotorView.sinceWallKick (combat trusts it) and on one that does not (the 'wall' jump event).
    const w = makeArena(real, AT(-42.5, 74), Math.PI / 2);
    w.settle();
    const E = Math.PI / 2;
    const go = (down: string[], pressed: string[] = []) => {
      const i = w.input(down as never, pressed as never);
      i.cameraYaw = E;
      w.step(i);
    };
    go(['forward', 'jump'], ['jump']);
    for (let k = 0; k < 4; k++) go(['forward', 'jump']);
    go(['forward', 'jump'], ['jump']); // the double jump
    let n = 0;
    while (w.m.wallNormal === null && n++ < 60) go(['forward']);
    w.clear();
    go(['forward', 'jump'], ['jump']); // the kick
    expect(w.events('jump').at(-1)?.kind).toBe('wall');
    if (w.m.sinceWallKick !== undefined) expect(w.m.sinceWallKick).toBeLessThan(DROP.kickWindow);
    // attack inside the kick window, once at least kickMinHeight is under the feet
    n = 0;
    while (w.p.pos.y < DROP.kickMinHeight + 0.05 && n++ < 20) go([]);
    expect(w.p.pos.y).toBeGreaterThanOrEqual(DROP.kickMinHeight);
    w.clear();
    go([], ['attack']);
    expect(starts(w).length).toBe(1);
  });

  it('D1: a plain or DOUBLE jump from the ground never dives (sneak + attack included); a wall kick opens the kick window', () => {
    for (const kick of [false, true]) {
      // (the fake kick below is a 'wall' jump event: it only stands in on a motor that does not publish sinceWallKick)
      if (kick && real({ spawn: AT(0, 0), yaw: 0, combat: { update: () => ({}) as never, interrupt: () => {}, hud: () => ({}) as never } }).motor.sinceWallKick !== undefined) continue;
      const w = makeArena(real, AT(-20, 0), 0);
      w.settle();
      w.step(w.input(['jump'], ['jump']));
      let n = 0;
      while (w.p.vel.y > 0.5 && n++ < 60) w.step(w.input(['jump']));
      w.step(w.input(['jump'], ['jump'])); // the double jump at the apex
      n = 0;
      while (w.p.vel.y > 0 && n++ < 60) w.step(w.input(['jump']));
      w.step(emptyInput(), 3); // falling from ≈ 3.8 m: ≥ DROP.minHeight of air below
      expect(w.p.pos.y).toBeGreaterThan(DROP.minHeight);
      if (kick) w.sim.events.emit('jump', { id: w.p.id, pos: { ...w.p.pos }, kind: 'wall' } as never);
      w.clear();
      w.step(w.input(['sneak'], ['attack']));
      expect(starts(w).length, `kick ${kick}`).toBe(kick ? 1 : 0);
      if (!kick) expect(swipes(w)[0]).toMatchObject({ air: true });
    }
  });
});

describe('drop attack — the dive', () => {
  it('commits: steering, dodge and jump are ignored; it lands at the predicted point (≤ 0.3 m), the soft aim included', () => {
    for (const dz of [0, 2.5]) {
      const w = fallFrom(8, dz ? [dummy(50, AT(-20, dz), { hp: 200 })] : []);
      // steer, dodge and jump every other step until the impact
      attackAndRun(w, 120, (k) => (impacts(w).length ? emptyInput() : k % 2 ? w.input(['left', 'forward'], ['dodge', 'jump']) : w.input(['left'])));
      const s = starts(w)[0];
      const i = impacts(w)[0];
      expect(s, `dz ${dz}`).toBeDefined();
      expect(i).toBeDefined();
      expect(Math.hypot(i.pos.x - s.to.x, i.pos.z - s.to.z), `dz ${dz}`).toBeLessThanOrEqual(0.3); // the ring is where it lands
      expect(w.events('dodge' as never)).toHaveLength(0);
      expect(w.events('jump')).toHaveLength(0);
      expect(w.directives.filter((d) => d.anim?.anim === DROP_ANIM).every((d) => d.allowDodge === false && d.allowJump === false && d.allowParkour === false)).toBe(true);
    }
  });

  it('events: dropStart once (to / duration / radius), dropImpact once (pos / radius / height / hit)', () => {
    const w = fallFrom(8, [dummy(50, AT(-20, 0.6), { hp: 200 })]);
    const t0 = w.sim.time;
    attackAndRun(w);
    expect(starts(w)).toHaveLength(1);
    expect(impacts(w)).toHaveLength(1);
    const s = starts(w)[0];
    const i = impacts(w)[0];
    expect(s.ownerId).toBe(w.p.id);
    expect(i).toMatchObject({ ownerId: w.p.id, hit: true });
    expect(i.radius).toBeCloseTo(dropNumbers(i.height).waveRadius, 6);
    const impactAt = w.log.find((e) => (e[0] as string) === 'dropImpact')!;
    void impactAt;
    expect(s.duration).toBeGreaterThan(DROP.startup);
    expect(w.sim.time - t0).toBeGreaterThan(0);
  });
});

describe('drop attack — the landing', () => {
  it('direct-hit damage / poise and the shockwave radius scale with the height fallen (2.5 / 5 / 8 m)', () => {
    for (const h of [2.5, 5, 8]) {
      const w = fallFrom(h + 0.02, [dummy(50, AT(-20, 0.5), { hp: 500 })]);
      attackAndRun(w);
      const i = impacts(w)[0];
      const n = dropNumbers(i.height);
      const hit = w.events('hit').find((e) => e.targetId === 50)!;
      expect(hit, `${h} m`).toMatchObject({ heavy: true });
      expect(hit.damage).toBeCloseTo(n.directDamage, 6);
      expect(poiseOf(w.ds[0].log.at(-1)!)).toBeCloseTo(n.directPoise, 6);
      expect(i.radius).toBeCloseTo(n.waveRadius, 6);
      // D2: the height is start − the LANDING SURFACE (the ground the target stands on), as predicted by dropStart
      expect(i.height).toBeCloseTo(Math.min(h + 0.02, DROP.fullHeight), 1);
      expect(starts(w)[0].radius).toBeCloseTo(i.radius, 3);
    }
  });

  it('D2: from 8 m over a blade (real 1.7 m bounds) → 40 damage / 60 poise, it dies; from 2.5 m → 20 / 30, it lives', () => {
    const top = fallFrom(DROP.fullHeight + 0.1, [dummy(50, AT(-20, 0.5), { hp: 40 })]);
    attackAndRun(top);
    const th = top.events('hit').find((e) => e.targetId === 50)!;
    expect(th.damage).toBeCloseTo(DROP.directDamageMax, 6);
    expect(poiseOf(top.ds[0].log.at(-1)!)).toBeCloseTo(DROP.directPoiseMax, 6);
    expect(top.ds[0].alive()).toBe(false);
    // (released 2 cm above minHeight so the first falling step still has the air for it)
    const low = fallFrom(DROP.minHeight + 0.02, [dummy(50, AT(-20, 0.5), { hp: 40 })]);
    attackAndRun(low);
    const lh = low.events('hit').find((e) => e.targetId === 50)!;
    expect(Math.abs(lh.damage - DROP.directDamageMin)).toBeLessThan(0.2);
    expect(Math.abs(poiseOf(low.ds[0].log.at(-1)!) - DROP.directPoiseMin)).toBeLessThan(0.3);
    expect(low.ds[0].alive()).toBe(true);
  });

  it('the shockwave is light (not heavy), knocks away, and respects line of sight (a wall between: no hit)', () => {
    for (const walled of [false, true]) {
      // dummy 50 straight below takes the direct hit (the soft aim's pick); dummy 51 stands 2.4 m off: the shockwave only
      const w = fallFrom(8, [dummy(50, AT(-20, 0), { hp: 500 }), dummy(51, AT(-17.6, 0), { hp: 100 })], walled ? (l) => l.solids.push(wall(9700, -18.6, 0, -1, -18.4, 3, 1)) : undefined);
      attackAndRun(w);
      const hits = w.events('hit').filter((e) => e.targetId === 51);
      if (walled) expect(hits).toHaveLength(0);
      else {
        expect(hits).toHaveLength(1);
        expect(hits[0]).toMatchObject({ heavy: false });
        expect(hits[0].damage).toBeCloseTo(dropNumbers(impacts(w)[0].height).waveDamage, 6);
        expect(hits[0].dir.x).toBeGreaterThan(0.5); // pushed away from the impact (+x)
      }
    }
  });

  it('D4: a miss → landMiss rooted + the dodge lock (a dodge in its last 0.1 s is buffered, an earlier one dropped); a graze → LAND_GRAZE, no combo step; a direct hit → landHit, then step 2', () => {
    const land = (w: Arena) => {
      w.step(w.input([], ['attack']));
      let n = 0;
      while (!impacts(w).length && n++ < 120) w.step();
    };
    // a miss, dodge pressed 3 steps before the lock ends: buffered, it fires on the step the lock ends
    const miss = fallFrom(6);
    land(miss);
    expect(impacts(miss)[0].hit).toBe(false);
    const lockSteps = stepAt(DROP.landMissLock);
    miss.step(emptyInput(), lockSteps - 4);
    miss.step(miss.input([], ['dodge']));
    expect(miss.m.mode).not.toBe('dodge');
    let k = 0;
    while (miss.m.mode !== 'dodge' && k++ < 30) miss.step();
    expect(k).toBeLessThanOrEqual(4); // fired as the lock ended
    // a dodge pressed earlier than the buffer window is dropped: the rooted landing runs to its end
    const early = fallFrom(6);
    land(early);
    early.step(emptyInput(), lockSteps - stepAt(DODGE_LOCK_BUFFER) - 3);
    early.step(early.input([], ['dodge']));
    let left = 0;
    while (early.kit.combat.phase() === 'drop' && left++ < 60) early.step();
    expect(early.m.mode).not.toBe('dodge');
    expect(left).toBeGreaterThan(stepAt(DROP.landMiss) - lockSteps - 2);
    // after the lock a dodge works at once
    const v = fallFrom(6);
    land(v);
    v.step(emptyInput(), lockSteps + 1);
    v.step(v.input([], ['dodge']));
    expect(v.m.mode).toBe('dodge');
    // a graze (only the shockwave connects): LAND_GRAZE, and the next swipe starts a NEW combo
    // (from 3 m the dummy 2.2 m off is out of the dive's reach — no soft aim — but inside the shockwave)
    const g = fallFrom(3.05, [dummy(50, AT(-17.8, 0), { hp: 500 })]);
    land(g);
    expect(impacts(g)[0]).toMatchObject({ hit: true, direct: false });
    let gr = 0;
    while (g.kit.combat.phase() === 'drop' && gr++ < 60) g.step();
    expect(gr).toBeGreaterThan(stepAt(LAND_GRAZE) - 3);
    expect(gr).toBeLessThanOrEqual(stepAt(LAND_GRAZE) + 1);
    g.tap('attack');
    g.step(emptyInput(), 10);
    expect(swipes(g).at(-1)!.comboIndex).toBe(0);
    expect(swipes(g).at(-1)!.rhythm).toBe('normal'); // a fresh combo, not a timed follow-up

    const hit = fallFrom(6, [dummy(50, AT(-20, 0.6), { hp: 500 })]);
    land(hit);
    expect(impacts(hit)[0]).toMatchObject({ hit: true, direct: true });
    let rec = 0;
    while (hit.kit.combat.phase() === 'drop' && rec++ < 60) hit.step();
    expect(rec).toBeLessThanOrEqual(stepAt(DROP.landHit) + 1);
    hit.tap('attack');
    hit.step(emptyInput(), 10);
    expect(swipes(hit).at(-1)!.comboIndex).toBe(1);
  });

  it('into water: no shockwave (radius 0, no hits), the player swims', () => {
    // the stream at x 10 is swimmable (the pool at x −18 is the test hazard)
    const w = makeArena(real, AT(10, 48.8, 7), 0);
    w.step();
    w.clear();
    attackAndRun(w, 160);
    const i = impacts(w)[0];
    expect(i).toMatchObject({ radius: 0, hit: false });
    expect(w.events('hit')).toHaveLength(0);
    w.step(emptyInput(), 20);
    expect(w.m.mode).toBe('swim');
  });

  it('dive off a climb: attack while climbing ≥ 2.5 m up lets go and dives', () => {
    const w = makeArena(real, AT(15, 78.4), 0);
    w.settle();
    let n = 0;
    while (w.p.bounds().max.z < 79.2 && n++ < 240) w.step(w.input(['forward']));
    w.step(w.input(['forward', 'jump'], ['jump']));
    n = 0;
    while (w.m.mode !== 'climb' && n++ < 90) w.step(w.input(['forward', 'jump']));
    expect(w.m.mode).toBe('climb');
    n = 0;
    while (w.p.pos.y < 3.2 && n++ < 240) w.step(w.input(['forward']));
    w.clear();
    w.step(w.input([], ['attack']));
    expect(starts(w)).toHaveLength(1);
    n = 0;
    while (!impacts(w).length && n++ < 120) w.step();
    expect(impacts(w)).toHaveLength(1);
  });

  it('determinism: the same dive twice gives the identical event log', () => {
    const run = () => {
      const w = fallFrom(7, [dummy(50, AT(-20, 1.5), { hp: 100 }), dummy(51, AT(-17.8, 0.5), { hp: 100 })]);
      attackAndRun(w);
      return JSON.stringify(w.log);
    };
    expect(run()).toBe(run());
  });
});

describe('drop attack — B1 / B2: what it can land on', () => {
  // a horizontal slab over the lane between a player 6 m up and an enemy below (y 1.85 … 1.93)
  const slab = wall(9800, -23, 1.85, -3, -17, 1.93, 3);
  it('a solid floor between: it lands ON the floor, the enemy under it takes nothing (static, and a gate closing mid-dive)', () => {
    for (const closing of [false, true]) {
      const w = fallFrom(6, [dummy(50, AT(-20, 0.5), { hp: 100 })], closing ? undefined : (l) => l.solids.push(slab));
      w.step(w.input([], ['attack']));
      if (closing) {
        expect(starts(w)[0].to.z).toBeCloseTo(0.5, 1); // aimed at the enemy while the lane was open
        w.step(emptyInput(), stepAt(DROP.startup) + 1);
        w.sim.physics.addSolid(slab);
      }
      let n = 0;
      while (!impacts(w).length && n++ < 120) w.step();
      const i = impacts(w)[0];
      expect(i.pos.y, `closing ${closing}`).toBeCloseTo(1.93, 1);
      expect(w.events('hit').filter((e) => e.targetId === 50)).toHaveLength(0);
      expect(w.ds[0].health.hp).toBe(100);
    }
  });
  it('a target removed from the world, or one moving up past the player: no body landing — it lands on the ground', () => {
    for (const how of ['removed', 'rising'] as const) {
      const w = fallFrom(8, [dummy(50, AT(-20, 0.5), { hp: 100 })]);
      w.step(w.input([], ['attack']));
      w.step(emptyInput(), stepAt(DROP.startup) + 2);
      if (how === 'removed') w.sim.actors.splice(w.sim.actors.indexOf(w.ds[0]), 1);
      let n = 0;
      while (!impacts(w).length && n++ < 120) {
        if (how === 'rising') w.ds[0].pos.y = Math.min(20, w.ds[0].pos.y + 0.8);
        w.step();
      }
      const i = impacts(w)[0];
      expect(i.pos.y, how).toBeCloseTo(0, 1);
      expect(i.direct).toBe(false);
      expect(w.events('hit').filter((e) => e.targetId === 50)).toHaveLength(0);
    }
  });
  it('B2: a dive onto STEEP terrain makes one surface impact at once and frees the motor (no 3 s freeze)', () => {
    const steep = Math.tan((60 * Math.PI) / 180);
    const w = fallFrom(14, [], (l) => {
      l.terrain = terrainFromFn(-80, -40, 2, 81, 141, (_x, z) => (z > 2 ? Math.min(30, (z - 2) * steep) : 0));
    }, -20, 6);
    const ground = w.sim.physics.groundHeight(-20, 6, 40).y;
    expect(14 - ground).toBeGreaterThan(DROP.minHeight);
    w.step(w.input([], ['attack']));
    let n = 0;
    while (!impacts(w).length && n++ < 120) w.step();
    expect(impacts(w)).toHaveLength(1);
    expect(n * (1 / 60)).toBeLessThan(DROP.startup + (14 - ground) / DROP.diveSpeed + 0.35);
    let k = 0;
    while (w.kit.combat.phase() === 'drop' && k++ < 120) w.step();
    expect(k).toBeLessThanOrEqual(1);
    w.step(emptyInput(), 30);
    expect(impacts(w)).toHaveLength(1);
  });

  // THE STALL: beside a cliff the body rests on the face by its rim while the ground under its centre is metres below
  // the feet, out of the B2 ray's reach.
  /** Half the terrain footprint core stands a body on (0.9 × the player's radius). */
  const RIM = 0.9 * BODY_SIZE.player.radius;
  /** He is released 3 m above the place where his rim meets a `deg` cliff (foot at z 2, rising toward +z) `rimY` above the floor. */
  const besideCliff = (deg: number, rimY: number, side = false) => {
    const tan = Math.tan((deg * Math.PI) / 180);
    return fallFrom(rimY + 3, [], (l) => {
      l.terrain = terrainFromFn(-24, -4, 0.5, 17, 33, (_x, z) => (z > 2 ? Math.min(30, (z - 2) * tan) : 0));
      if (side) l.solids.push(wall(9610, -22, 0, -4, -20 - BODY_SIZE.player.radius - 0.05, 40, 12)); // (a tall wall close at his side)
    }, -20, 2 + rimY / tan - RIM);
  };
  /** The drop is over with no impact and he is still in the air. */
  const endedInAir = (w: Arena) => starts(w).length > 0 && impacts(w).length === 0 && w.kit.combat.phase() !== 'drop' && !w.m.grounded;
  /** Press attack, then run (with `held` down) until he stands or swims: the longest stretch of steps in the air without moving. */
  const pressAndLand = (w: Arena, held: Action[] = []) => {
    let still = 0;
    let longest = 0;
    let stalled = false;
    for (let k = 0; k < 600; k++) {
      const q = { ...w.p.pos };
      w.step(w.input(held, k === 0 ? ['attack'] : []));
      if (w.m.grounded || w.m.mode === 'swim') return { longest, stalled, landed: true };
      still = Math.hypot(w.p.pos.x - q.x, w.p.pos.y - q.y, w.p.pos.z - q.z) < 0.001 ? still + 1 : 0;
      longest = Math.max(longest, still);
      stalled = stalled || endedInAir(w);
    }
    return { longest, stalled, landed: false };
  };
  const MAX_STILL = stepAt(0.3);

  it('a dive beside a CLIFF (70° … 88°, bare and beside a wall) never leaves him hanging: ≤ 0.3 s motionless in the air', () => {
    let stalls = 0;
    for (const deg of [70, 74, 78, 80, 83, 86, 88]) {
      for (const [rimY, side] of [[4.2, false], [6, false], [9, false], [6, true], [9, true]] as const) {
        const w = besideCliff(deg, rimY, side);
        const r = pressAndLand(w);
        const at = `${deg}°, rim at ${rimY} m${side ? ', beside a wall' : ''}`;
        expect(starts(w), at).toHaveLength(1);
        expect(r.landed, at).toBe(true);
        expect(r.longest, at).toBeLessThanOrEqual(MAX_STILL);
        if (r.stalled) stalls++;
      }
    }
    expect(stalls).toBeGreaterThan(0); // (the cliff really stalled a dive: the row is not passing by missing it)
  });

  it('Lead 5c62f827: already resting on the cliff face when pressing attack (70°…88° ladder + steep ~85° Watch-Leg-3 fixture): ≤ 0.3 s motionless from press', () => {
    let early = 0;
    for (const deg of [70, 74, 78, 80, 83, 85, 86, 88]) {
      for (const rimY of [4.2, 6, 9]) {
        const w = besideCliff(deg, rimY, false);
        // Drop him directly onto the cliff rim before pressing attack (pinned before press, reproducing (64, 491)!)
        w.p.pos.y = rimY + 0.02;
        w.p.vel.y = 0;
        const r = pressAndLand(w);
        const at = `pinned ${deg}°, rim ${rimY} m`;
        expect(r.landed, at).toBe(true);
        expect(r.longest, at).toBeLessThanOrEqual(MAX_STILL);
        early += w.kit.combat.dropEarlyStalls;
      }
    }
    expect(early, 'press-inclusive stall timer released pinned dives early').toBeGreaterThan(0);
  });

  // (a contact with the slope zeroes the falling speed at every step, also while the dive's aim carries him along it: five of the Movement
  //  Audit's tries, scene D of its 6,000 dives, that hit on main and were cut off when the falling speed alone told. Set up as there: the slope
  //  rises toward +x and ends at z 0, the enemy stands past its end; he stands on a platform first, then is put in the air with his speed)
  const GRAZES = [
    { deg: 79.09, h: 7.038, x: 0.656, z: -1.393, tx: 0.473, tz: 1.039, vz: -4.44, wait: 3, yaw: 0.072, forward: false },
    { deg: 78.25, h: 9.496, x: 1.272, z: -0.312, tx: 1.43, tz: 0.712, vz: -6.57, wait: 3, yaw: 0.219, forward: true },
    { deg: 79.35, h: 8.881, x: 0.7, z: -3.078, tx: 0.494, tz: 0.842, vz: -3.44, wait: 2, yaw: -0.252, forward: true },
    { deg: 79.05, h: 7.945, x: 0.769, z: -1.079, tx: 0.453, tz: 0.9, vz: -7.22, wait: 5, yaw: -0.138, forward: false },
    { deg: 79.09, h: 10.971, x: 1.414, z: -0.539, tx: 1.587, tz: 1.012, vz: -5.13, wait: 3, yaw: 0.037, forward: true },
  ];
  for (const scale of [1, 0.25, 0.1]) {
    it(`GRAZING a slope on the way to an enemy is no stall: the dive goes on and hits him (time × ${scale})`, () => {
      const seen = GRAZES.map((g) => {
        const tan = Math.tan((g.deg * Math.PI) / 180);
        const w = makeArena(real, AT(-13, -13, g.h), g.yaw, [dummy(50, AT(g.tx, g.tz), { hp: 200, awareness: 'alert' })], (l) => {
          l.terrain = terrainFromFn(-16, -16, 0.25, 129, 129, (px, pz) => (px > 0 && pz <= 0 ? Math.min(16, tan * px) : 0));
          l.solids = [wall(199, -14, 0, -14, -12, g.h, -12)];
          Object.assign(l, { zones: [], rivers: [], decor: [], forts: [], checkpoints: [] });
        });
        const keys: Action[] = g.forward ? ['forward'] : [];
        w.ds[0].update = () => {}; // (held where he stands, as there: at the slope's foot his own physics lifts him off his place)
        w.settle(8);
        const from = { x: g.x, y: g.h, z: g.z - (g.vz * g.wait) / 60 };
        w.p.teleport(from, w.sim.context(emptyInput(), FIXED_DT), g.yaw);
        Object.assign(w.p.pos, from);
        Object.assign(w.p.vel, { x: 0, y: 0, z: g.vz });
        w.step(w.input(keys), g.wait);
        w.clear();
        const at = [w.p.pos.x, w.p.pos.y, w.p.pos.z].map((v) => v.toFixed(2)).join(', ');
        w.step(w.input(keys, ['attack']), 1, FIXED_DT * scale);
        expect(starts(w)).toHaveLength(1);
        const to = starts(w)[0].to;
        expect(w.ds[0].pos.y).toBe(0);
        const action = () => (w.kit.combat as unknown as { action: { phase?: string } | null }).action;
        const moves: number[] = [];
        for (let k = 0; k < 240 / scale && !impacts(w).length && w.kit.combat.phase() === 'drop'; k++) {
          const q = { ...w.p.pos };
          const dive = action()?.phase === 'dive';
          w.step(w.input(keys), 1, FIXED_DT * scale);
          if (dive) moves.push(Math.hypot(w.p.pos.x - q.x, w.p.pos.y - q.y, w.p.pos.z - q.z) / scale);
        }
        // (steps on which the slope holds him back to less than half the dive's speed, and still he moves)
        const along = moves.filter((m) => m > 0.02 && m < 0.5 * DROP.diveSpeed * FIXED_DT).length;
        const end = !impacts(w).length ? 'CUT OFF' : w.events('hit').some((e) => e.targetId === 50) ? 'hit' : 'landed';
        const aimed = Math.hypot(to.x - g.tx, to.z - g.tz) < 0.05 ? 'at him' : 'NOT at him';
        return `${g.deg}° from (${at}), aimed ${aimed}: ${along} steps along the slope (cm: ${moves.slice(0, 16).map((m) => (m * 100).toFixed(0)).join(' ')}), ${end}`;
      });
      expect(seen.filter((q) => !q.endsWith(', hit')), seen.join('\n')).toEqual([]);
      expect(seen.filter((q) => Number(q.match(/: (\d+) steps/)![1]) >= 4).length, seen.join('\n')).toBeGreaterThan(2); // (they really graze it)
    });
  }

  it('the edge of a SLIDE-OFF top (an eave) above an enemy never holds him: ≤ 0.5 s within 5 cm, and he comes down', () => {
    let stalls = 0;
    // (as the Movement Audit's scene: the enemy in sight past the eave's edge, the way down to him clips it by less than half his width)
    for (const slant of [0.3, 0.5]) for (const past of [0.05, 0.12, 0.2, 0.28]) for (const thick of [0.3, 0.8]) {
      const at = `slant ${slant}, his centre passes ${past} m off the edge, ${thick} m thick`;
      const edge = slant * (9 - 4) + past;
      const w = fallFrom(9, [dummy(50, AT(-20, slant * (9 - 1.7)), { hp: 200, awareness: 'alert' })], (l) => {
        l.solids.push({ ...wall(9620, -24, 4, edge, -16, 4 + thick, edge + 8), slideTop: true });
      });
      w.step(w.input([], ['attack']));
      expect(starts(w), at).toHaveLength(1);
      let anchor = { ...w.p.pos };
      let still = 0;
      let longest = 0;
      let landed = false;
      for (let k = 0; k < 600 && !landed; k++) {
        w.step();
        if (endedInAir(w)) stalls++;
        const q = w.p.pos;
        if (Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) > 0.05) [anchor, still] = [{ ...q }, 0];
        else longest = Math.max(longest, ++still);
        landed = w.m.grounded;
      }
      expect(landed, at).toBe(true);
      expect(longest, at).toBeLessThanOrEqual(stepAt(0.5));
    }
    expect(stalls).toBeGreaterThan(0); // (some of them really hung there)
  });

  it('a real stall ends in slow motion too, after as much game time', () => {
    for (const scale of [0.25, 0.1]) {
      const w = besideCliff(83, 9);
      w.sim.step(w.input([], ['attack']), FIXED_DT * scale);
      let n = 0;
      while (w.kit.combat.phase() === 'drop' && n++ < 120 / scale) w.sim.step(emptyInput(), FIXED_DT * scale);
      expect(endedInAir(w), `time × ${scale}`).toBe(true);
      // (3 m of fall, the wind-up and the stall itself)
      expect(n * FIXED_DT * scale, `time × ${scale}`).toBeLessThan(DROP.startup + 3 / DROP.diveSpeed + 0.35);
    }
  });

  it('MASHING attack beside a cliff never holds him there: one dive an airtime once it stalled, ≤ 0.5 s within 5 cm', () => {
    let stalls = 0;
    for (const deg of [80, 83, 86, 88]) for (const every of [3, 6, 10]) for (const buttons of [['attack'], ['heavy'], ['heavy', 'attack']] as Action[][]) {
      const name = `${deg}°, ${buttons.join(' / ')} every ${every} steps`;
      const w = besideCliff(deg, 9);
      let at = { ...w.p.pos };
      let still = 0;
      let longest = 0;
      let landed = false;
      for (let k = 0; k < 900 && !landed; k++) {
        w.step(w.input([], k % every === 0 ? [buttons[(k / every) % buttons.length]] : []));
        if (endedInAir(w)) stalls++;
        const q = w.p.pos;
        if (Math.hypot(q.x - at.x, q.y - at.y, q.z - at.z) > 0.05) [at, still] = [{ ...q }, 0];
        else longest = Math.max(longest, ++still);
        landed = w.m.grounded;
      }
      expect(landed, name).toBe(true);
      expect(longest, name).toBeLessThanOrEqual(stepAt(0.5));
      expect(starts(w), name).toHaveLength(1);
      expect(swipes(w).length, name).toBeLessThanOrEqual(COMBAT.airSwipe.perAirtime); // (both buttons share the air's swings)
    }
    expect(stalls).toBeGreaterThan(0);
  });

  it('a stalled dive costs nothing: health unchanged, a dodge, a light or a heavy press right after it starts', () => {
    const stalled = (deg: number) => {
      const w = besideCliff(deg, 9);
      const hp = w.p.hp();
      w.step(w.input([], ['attack']));
      let n = 0;
      while (w.kit.combat.phase() === 'drop' && n++ < 120) w.step();
      expect(endedInAir(w), `${deg}°`).toBe(true);
      expect(w.p.hp()).toBe(hp);
      return { w, hp };
    };
    const d = stalled(83);
    d.w.step(d.w.input([], ['dodge']));
    expect(d.w.m.mode).toBe('airDash');
    expect(d.w.kit.combat.phase()).not.toBe('drop');
    // (an air swing, also where there is air enough under him for another dive: one stalled dive an airtime)
    const a = stalled(86);
    a.w.step(a.w.input([], ['attack']));
    expect(a.w.kit.combat.phase()).toBe('swipe');
    // (the heavy button starts a dive too: blocked, it is the same air swing, not a press that does nothing)
    const h = stalled(86);
    h.w.clear();
    h.w.step(h.w.input([], ['heavy']));
    expect(h.w.kit.combat.phase()).toBe('swipe');
    expect(swipes(h.w)).toHaveLength(1);
    expect(starts(h.w)).toHaveLength(0);
    for (const { w, hp } of [d, a, h]) {
      let n = 0;
      while (!w.m.grounded && n++ < 600) w.step();
      expect(w.m.grounded).toBe(true);
      expect(w.p.hp()).toBe(hp);
    }
  });

  it('a heavy press in the air with no stalled dive before it and too little height for one does nothing, as before', () => {
    const w = fallFrom(DROP.minHeight - 0.3);
    w.step(w.input([], ['heavy']));
    w.step(emptyInput(), 3);
    expect(starts(w)).toHaveLength(0);
    expect(swipes(w)).toHaveLength(0);
    expect(w.kit.combat.phase()).toBe('idle');
  });

  it("the journey's third leg: a dive beside the real cliff (x 64, z 491 … 533) never leaves him hanging", () => {
    const J = buildJourney(1);
    J.spawns.enemies = [];
    const onJourney = (l: Level) => {
      for (const k of Object.keys(l)) delete (l as unknown as Record<string, unknown>)[k]; // (nothing of the test range stays)
      Object.assign(l, J);
    };
    let drops = 0;
    for (let z = 491; z <= 533; z += 7) {
      for (const x of [64, 64.3, 64.6]) {
        const w = makeArena(real, AT(x, z, 58.5), Math.PI / 2, [], onJourney);
        for (let k = 0; k < 8; k++) w.step(w.input(['forward']));
        const r = pressAndLand(w, ['forward']);
        const at = `x ${x}, z ${z}`;
        drops += starts(w).length;
        expect(r.landed, at).toBe(true);
        expect(r.longest, at).toBeLessThanOrEqual(MAX_STILL);
      }
    }
    expect(drops).toBeGreaterThan(0);
  }, 120_000);
});

describe('drop attack — cue', () => {
  it("'dropAttack' shows while the drop conditions hold; 'plunge' (not dropAttack) above an unaware enemy", () => {
    const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
    const w = fallFrom(6);
    w.step();
    expect(cues(w)).toContain('dropAttack');
    const p = fallFrom(6, [dummy(50, AT(-20, 1.0), { awareness: 'unaware' })]);
    p.step();
    expect(cues(p)).toContain('plunge');
    expect(cues(p)).not.toContain('dropAttack');
    const g = makeArena(real, AT(-20, 0), 0);
    g.settle();
    expect(cues(g)).not.toContain('dropAttack');
  });
});

void box3;

describe('drop attack — V3 prep: actors without a body (noBodyContact / presence below the hittable threshold)', () => {
  class Bodyless extends TrainingDummy {
    noBodyContact = false;
    presence = 1;
    override view() {
      return { ...super.view(), presence: this.presence };
    }
  }
  for (const how of ['noBodyContact', 'presence 0'] as const) {
    it(`${how}: never the landing support, the dive target or the clearance — the dive lands on the ground under it`, () => {
      const make = () => {
        const d = new Bodyless(dummy(50, AT(-20, 0), { hp: 100 }));
        if (how === 'noBodyContact') d.noBodyContact = true;
        else d.presence = 0;
        return d;
      };
      // 7 m up, straight above it (a vaulting henchman under a deck)
      const at = (h: number) => {
        const w = makeArena(real, AT(-20, 0, h), 0, []);
        w.sim.add(make());
        w.step();
        w.clear();
        return w;
      };
      const w = at(7);
      attackAndRun(w);
      expect(starts(w)).toHaveLength(1);
      expect(starts(w)[0].to.y).toBeCloseTo(0, 1); // the ring on the GROUND, not on its head
      const i = impacts(w)[0];
      expect(i.pos.y).toBeLessThan(0.2); // never a miss impact in the air above the ground
      // clearance: 3.2 m above its head (1.8 m tall) is 3.2 m of air over the ground → a dive, not a refused one
      const v = at(3.2);
      attackAndRun(v);
      expect(starts(v)).toHaveLength(1);
      expect(impacts(v)[0].pos.y).toBeLessThan(0.2);
    });
  }
});
