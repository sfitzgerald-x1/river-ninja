// Regression tests for the Astra review of v1 (B1–B5 blockers, S1–S6 should-fix). Each `describe` names its finding.
import { describe, expect, it } from 'vitest';
import type { ZoneKind } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3, distXZ, forwardFromYaw, yawOf } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { chestOf } from '../shared/targeting';
import { NINJA } from '../shared/tuning';
import { JUMP_CLEARANCE, squadFor } from './index';
import { at, flatLevel, setup, solid, spawn, zone } from './testkit';

const PI = Math.PI;
const same = (a: Vec3 | null, b: Vec3 | null) => (a === null || b === null ? a === b : Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9);

describe('B1 — the ninja never reads an unperceived player position', () => {
  /** Invariant: on every step where neither canSee nor canHear succeeded, lastKnown is unchanged. */
  function watchLastKnown(w: ReturnType<typeof setup>, seconds: number, input: (t: number) => ReturnType<typeof emptyInput>) {
    const n = w.ninjas[0];
    let prev = n.debug().lastKnown;
    let unperceivedSteps = 0;
    w.run(seconds, input, () => {
      const d = n.debug();
      if (!d.perceived && d.awareness === 'alert') {
        unperceivedSteps++;
        expect(same(d.lastKnown, prev)).toBe(true);
      }
      prev = d.lastKnown;
    });
    return unperceivedSteps;
  }

  it('pursuit: a player sneaking behind a wall is not tracked through it', () => {
    const level = flatLevel([solid(box3(-5, 0, 4, 5, 3, 5))]);
    const w = setup([spawn(900, at(0, 0, -4), 0)], at(-3, 0, 2), level);
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    const hiddenSteps = watchLastKnown(w, 4, () => scriptedInput(['sneak', 'forward'], [], [], 0));
    expect(hiddenSteps).toBeGreaterThan(30); // the player really was out of perception for a while
  });

  it('pursuit: a player hidden in the plateau grass is not tracked', () => {
    const w = setup([spawn(900, at(-5, 12, 86), 0)], at(-5, 12, 95));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), at(-5, 12, 95), 'group');
    const hiddenSteps = watchLastKnown(w, 3, () => scriptedInput(['sneak', 'right'], [], [], 0));
    expect(w.player.stealth().hidden).toBe(true);
    expect(hiddenSteps).toBeGreaterThan(30);
  });

  it('wind-up: the slash lunges at the last OBSERVED position, not where the player moved behind cover', () => {
    // pillar right beside the player: at telegraph start the player steps behind it
    const level = flatLevel([solid(box3(1.2, 0, 1.4, 3.2, 3, 2.0))]);
    const w = setup([spawn(900, at(0, 0, 0), PI / 2)], at(1.6, 0, 0.3), level);
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 120 && w.events('enemyTelegraph').length === 0; i++) w.step();
    const observed = n.debug().lastKnown!;
    w.player.pos.x = 2.2;
    w.player.pos.z = 3.2; // behind the pillar: out of sight, silent
    let strikeYaw: number | null = null;
    w.run(1, emptyInput(), () => {
      if (strikeYaw === null && n.debug().action === 'strike') strikeYaw = n.yaw;
    });
    expect(strikeYaw).not.toBeNull();
    expect(Math.abs(Math.atan2(Math.sin(strikeYaw! - yawOf({ x: observed.x, y: 0, z: observed.z })), Math.cos(strikeYaw! - yawOf({ x: observed.x, y: 0, z: observed.z }))))).toBeLessThan(0.05);
    expect(w.events('playerDamaged')).toEqual([]);
  });

  it('wind-up: a thrower aborts when the player becomes hidden in grass during the telegraph', () => {
    const w = setup([spawn(900, at(-5, 12, 86), 0)], at(-5, 12, 97));
    w.run(0.1);
    const sq = squadFor(w.sim.physics, 1);
    for (const id of [9001, 9002]) {
      sq.join({ id, pos: at(-40, 12, 90), alive: () => true }); // both melee tokens taken elsewhere
      sq.requestMelee(id);
    }
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 400 && w.events('enemyTelegraph', (p) => p.kind === 'throw').length === 0; i++) w.step();
    expect(w.events('enemyTelegraph', (p) => p.kind === 'throw')).toHaveLength(1);
    w.run(NINJA.throwTelegraph + 0.2, scriptedInput(['sneak']));
    expect(w.player.stealth().hidden).toBe(true);
    expect(w.events('throw')).toEqual([]);
    expect(sq.throwers.has(n.id)).toBe(false);
  });
});

describe('B2 — attack tokens are mutually exclusive', () => {
  it('melee and throw token sets stay disjoint on every step, and the throw token is handed over', () => {
    const w = setup([spawn(900, at(-10, 0, 9.5), PI), spawn(901, at(-6.5, 0, 6), -PI / 2), spawn(902, at(-13.5, 0, 6), PI / 2), spawn(903, at(-10, 0, 2.5), 0)], at(-10, 0, 6));
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 1);
    const throwHolders = new Set<number>();
    w.run(12, emptyInput(), () => {
      for (const id of sq.melee) expect(sq.throwers.has(id)).toBe(false);
      for (const id of sq.throwers) throwHolders.add(id);
    });
    expect(throwHolders.size).toBeGreaterThanOrEqual(2);
  });

  it('Squad.requestMelee gives up the caller’s throw token and vice versa', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-30, 0, -30));
    w.run(0.05);
    const sq = squadFor(w.sim.physics, 1);
    expect(sq.requestThrow(900)).toBe(true);
    expect(sq.requestMelee(900)).toBe(true);
    expect(sq.throwers.has(900)).toBe(false);
    expect(sq.requestThrow(900)).toBe(true);
    expect(sq.melee.has(900)).toBe(false);
  });
});

describe('B3 — jumps only what the jump can clear', () => {
  const wallRun = (h: number) => {
    const level = flatLevel([solid(box3(-3, 0, 4, 3, h, 4.5))]);
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    w.ninjas[0].notice(w.ctx(), at(0, 0, 8), 'noise');
    let maxAbsX = 0;
    let closest = Infinity;
    let maxZ = -Infinity;
    w.run(12, emptyInput(), () => {
      const p = w.ninjas[0].pos;
      if (closest > 1) maxAbsX = Math.max(maxAbsX, Math.abs(p.x)); // on the way there
      maxZ = Math.max(maxZ, p.z);
      closest = Math.min(closest, distXZ(p, at(0, 0, 8)));
    });
    return { w, n: w.ninjas[0], jumps: w.events('jump', (p) => p.id === 900).length, maxAbsX, maxZ, closest };
  };

  it('the usable clearance is the real fixed-step apex minus a margin', () => {
    expect(JUMP_CLEARANCE).toBeGreaterThan(1.75);
    expect(JUMP_CLEARANCE).toBeLessThan(1.85);
  });

  it('1.75 m: jumps it and goes straight over', () => {
    const r = wallRun(1.75);
    expect(r.jumps).toBeGreaterThanOrEqual(1);
    expect(r.jumps).toBeLessThanOrEqual(2);
    expect(r.maxZ).toBeGreaterThan(6);
    expect(r.closest).toBeLessThan(1);
    expect(r.maxAbsX).toBeLessThan(1);
  });

  for (const h of [1.95, 2.03]) {
    it(`${h} m: never tries to jump it, walks around and reaches the spot`, () => {
      const r = wallRun(h);
      expect(r.jumps).toBe(0);
      expect(r.maxAbsX).toBeGreaterThan(3); // went round the end of the wall
      expect(r.closest).toBeLessThan(1);
    });
  }
});

describe('B4 — wall following and giving up', () => {
  it('a 16 m wide, 5 m tall wall is followed round to the stimulus (no oscillation)', () => {
    const level = flatLevel([solid(box3(-8, 0, 4, 8, 5, 5))]);
    const w = setup([spawn(900, at(-4.6, 0, 3.3), 0)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 0, 8), 'noise');
    let closest = Infinity;
    w.run(15, emptyInput(), () => (closest = Math.min(closest, distXZ(n.pos, at(0, 0, 8)))));
    expect(closest).toBeLessThan(1);
  });

  it('an unreachable stimulus (walled in) ends the investigation: unaware, then back at the post', () => {
    const level = flatLevel([solid(box3(-3, 0, 6, 3, 5, 6.5)), solid(box3(-3, 0, 11.5, 3, 5, 12)), solid(box3(-3.5, 0, 6, -3, 5, 12)), solid(box3(3, 0, 6, 3.5, 5, 12))]);
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 0, 9), 'noise');
    w.run(40);
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['suspicious', 'unaware']);
    expect(distXZ(n.pos, at(0, 0, 0))).toBeLessThan(0.5);
  });

  it('an unreachable post: the ninja stands guard where it gave up instead of looping', () => {
    // the post is sealed in a box after the ninja left it
    const level = flatLevel();
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 0, 10), 'noise');
    w.run(5);
    for (const b of [box3(-2, 0, -2, 2, 5, -1.5), box3(-2, 0, 1.5, 2, 5, 2), box3(-2, 0, -2, -1.5, 5, 2), box3(1.5, 0, -2, 2, 5, 2)]) w.sim.physics.addSolid(solid(b));
    w.run(30);
    expect(n.awareness()).toBe('unaware');
    expect(n.debug().role).toBe('guard');
    const p0 = { ...n.pos };
    w.run(3);
    expect(distXZ(n.pos, p0)).toBeLessThan(0.05); // standing, not looping
  });
});

describe('B5 — lunges respect hazards', () => {
  for (const kind of ['deepWater', 'killVolume'] as ZoneKind[]) {
    it(`a lunge never carries the body into ${kind}`, () => {
      const level = flatLevel([], [zone(kind, box3(0.6, -3, -3, 1.2, 0.3, 3))]);
      const w = setup([spawn(900, at(0, 0, 0), PI / 2)], at(1.85, 0, 0), level);
      w.run(0.05);
      const n = w.ninjas[0];
      n.notice(w.ctx(), w.player.pos, 'group');
      w.run(3, emptyInput(), () => {
        expect(w.sim.physics.inZone(n.bounds(), kind)).toBe(false);
      });
      expect(w.events('swipe', (p) => p.ownerId === 900).length).toBeGreaterThanOrEqual(1);
      expect(n.alive()).toBe(true);
    });
  }
});

describe('S1 — a single patrol point is a guard post', () => {
  it('walks to it, and comes back to it after an investigation', () => {
    const w = setup([spawn(900, at(0, 0, 0), 0, { patrol: [at(4, 0, 0)] })], at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(4);
    const n = w.ninjas[0];
    expect(distXZ(n.pos, at(4, 0, 0))).toBeLessThan(0.3);
    n.notice(w.ctx(), at(-4, 0, 0), 'noise');
    w.run(15);
    expect(n.awareness()).toBe('unaware');
    expect(distXZ(n.pos, at(4, 0, 0))).toBeLessThan(0.3);
    expect(n.debug().role).toBe('guard');
  });
});

describe('S2 — losing the target cancels the attack', () => {
  const duelToTelegraph = () => {
    const w = setup([spawn(900, at(-10, 0, 6), PI)], at(-10, 0, 4.5));
    w.run(0.1);
    w.ninjas[0].notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 120 && w.events('enemyTelegraph').length === 0; i++) w.step();
    w.run(0.1);
    expect(w.ninjas[0].debug().action).toBe('windup');
    return w;
  };
  const expectCancelled = (w: ReturnType<typeof setup>) => {
    const t0 = w.sim.time;
    w.run(1);
    expect(w.events('swipe', (p) => p.ownerId === 900).filter((e) => e.time >= t0)).toEqual([]);
    expect(w.events('playerDamaged').filter((e) => e.time >= t0)).toEqual([]);
    expect(squadFor(w.sim.physics, 1).melee.has(900)).toBe(false);
  };

  it('ghost (ctx.player null) mid-windup', () => {
    const w = duelToTelegraph();
    w.sim.player = null;
    expectCancelled(w);
    expect(w.ninjas[0].view().targetId).toBeNull();
  });

  it('player dead mid-windup', () => {
    const w = duelToTelegraph();
    deliverHit(w.ctx(), w.player, makeHit({ id: 0, pos: w.player.pos }, w.player, { kind: 'hazard', damage: 99, knockback: 0 }));
    expect(w.player.alive()).toBe(false);
    w.step();
    expect(w.ninjas[0].debug().action).toBe('none');
    expect(w.ninjas[0].view().targetId).toBeNull();
    expectCancelled(w);
  });

  it('player respawned far away mid-windup: no hit, and the lunge stays short', () => {
    const w = duelToTelegraph();
    const start = { ...w.ninjas[0].pos };
    w.player.respawn(at(-40, 0, -30), w.ctx());
    const t0 = w.sim.time;
    w.run(0.8);
    expect(w.events('playerDamaged').filter((e) => e.time >= t0)).toEqual([]);
    expect(distXZ(w.ninjas[0].pos, start)).toBeLessThan(NINJA.slashLunge * NINJA.slashLungeTime + 0.05);
  });
});

describe('S3 — throws need the full chest-to-chest line and leave from the chest', () => {
  it('thin cover right in front of the thrower blocks the release (abort, token released)', () => {
    // flat ground, the player 10 m away straight down −Z; both melee tokens are held elsewhere, so the ninja throws
    const w = setup([spawn(900, at(0, 0, 0), PI)], at(0, 0, -10), flatLevel());
    w.run(0.05);
    const sq = squadFor(w.sim.physics, 1);
    for (const id of [9001, 9002]) {
      sq.join({ id, pos: at(-40, 0, 40), alive: () => true });
      sq.requestMelee(id);
    }
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    for (let i = 0; i < 400 && w.events('enemyTelegraph', (p) => p.kind === 'throw').length === 0; i++) w.step();
    expect(w.events('enemyTelegraph', (p) => p.kind === 'throw')).toHaveLength(1);
    // a 3 cm slat across the chest line just outside the body box (z −0.43…−0.40): inside the old 0.5 m spawn offset,
    // at chest height only, so the eyes still see the player over it
    const cy = chestOf(n).y;
    w.sim.physics.addSolid(solid(box3(n.pos.x - 0.3, cy - 0.12, n.pos.z - 0.43, n.pos.x + 0.3, cy + 0.12, n.pos.z - 0.4)));
    expect(w.sim.physics.lineOfSight(chestOf(n), chestOf(w.player))).toBe(false);
    w.run(NINJA.throwTelegraph + 0.2, emptyInput(), () => expect(n.debug().seen || n.debug().action !== 'throwWindup').toBe(true));
    expect(w.events('throw')).toEqual([]);
    expect(sq.throwers.has(n.id)).toBe(false);
  });

  it('a clear throw spawns the shuriken at the thrower’s chest', () => {
    const w = setup([spawn(900, at(10, 0, 36), PI)], at(10, 5, 28));
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), w.player.pos, 'group');
    let chest: Vec3 | null = null;
    w.run(6, emptyInput(), () => {
      if (!chest && n.debug().action === 'throwRelease') chest = { x: n.pos.x, y: n.pos.y + 1.7 * 0.6, z: n.pos.z };
    });
    const t = w.events('throw', (p) => p.ownerId === 900)[0];
    expect(t).toBeDefined();
    const pos = t.p.pos as Vec3;
    expect(Math.hypot(pos.x - chest!.x, pos.y - chest!.y, pos.z - chest!.z)).toBeLessThan(0.05);
  });
});

describe('S4 — searching goes back to alert at once on a sighting', () => {
  it('a reacquisition just before the search expires', () => {
    const w = setup([spawn(900, at(-10, 0, 10), PI)], at(-50, 0, -30));
    w.sim.player = null;
    w.run(0.1);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(-10, 0, 4), 'group');
    for (let i = 0; i < 1200 && n.awareness() !== 'searching'; i++) w.step();
    expect(n.awareness()).toBe('searching');
    w.run(NINJA.searchTime - 0.3);
    expect(n.awareness()).toBe('searching');
    const f = forwardFromYaw(n.yaw);
    w.player.pos.x = n.pos.x + f.x * 4;
    w.player.pos.z = n.pos.z + f.z * 4;
    w.player.pos.y = n.pos.y;
    w.sim.player = w.player;
    w.step();
    w.step();
    expect(n.awareness()).toBe('alert');
    expect(w.awarenessOf(900).map((e) => e.level)).toEqual(['alert', 'searching', 'alert']);
  });
});

describe('S5 — walkable slopes are walked, not jumped', () => {
  it('a continuous 38.7° grade causes no jumps', () => {
    const level = flatLevel([], [], (_x, z) => Math.min(8, Math.max(0, (z - 5) * 0.8)));
    const w = setup([spawn(900, at(0, 0, 0), 0)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    const n = w.ninjas[0];
    n.notice(w.ctx(), at(0, 8, 17), 'noise');
    let closest = Infinity;
    let maxY = 0;
    w.run(10, emptyInput(), () => {
      closest = Math.min(closest, distXZ(n.pos, at(0, 8, 17)));
      maxY = Math.max(maxY, n.pos.y);
    });
    expect(w.events('jump', (p) => p.id === 900)).toEqual([]);
    expect(closest).toBeLessThan(1);
    expect(maxY).toBeGreaterThan(7.5);
  });
});

describe('S6 — live ring spread and the pool detour', () => {
  it('with ≥ 2 simultaneous ringers, their slots stay well apart around the player over many frames', () => {
    const ids = [0, 1, 2, 3, 4, 5];
    const w = setup(
      ids.map((i) => spawn(900 + i, at(-10 + 5 * Math.sin(i), 0, 6 + 5 * Math.cos(i)), 0)),
      at(-10, 0, 6),
    );
    w.run(0.1);
    for (const n of w.ninjas) n.notice(w.ctx(), w.player.pos, 'group');
    const sq = squadFor(w.sim.physics, 1);
    let frames = 0;
    w.run(4, emptyInput(), () => {
      const ringers = [...sq.ringers];
      if (ringers.length < 2) return;
      frames++;
      const c = w.player.pos;
      const b = ringers.map((id) => sq.slots.get(id)!).map((s) => yawOf({ x: s.x - c.x, y: 0, z: s.z - c.z }));
      for (let i = 0; i < b.length; i++)
        for (let j = i + 1; j < b.length; j++) expect(Math.abs(Math.atan2(Math.sin(b[i] - b[j]), Math.cos(b[i] - b[j])))).toBeGreaterThan((2 * PI) / (ringers.length + 2) - 1e-6); // even spread (+1 slot a ringer may have just vacated)
    });
    expect(frames).toBeGreaterThan(60);
  });

  it('the pool: the whole body stays out of deepWater and the detour reaches the far bank', () => {
    const w = setup([spawn(900, at(-18, 0, 38), 0)], at(-60, 0, -30));
    w.sim.player = null;
    w.run(0.1);
    const n = w.ninjas[0];
    const goal = at(-18, 0, 62);
    n.notice(w.ctx(), goal, 'noise');
    const d0 = distXZ(n.pos, goal);
    let maxZ = -Infinity;
    let closest = Infinity;
    w.run(14, emptyInput(), () => {
      expect(w.sim.physics.inZone(n.bounds(), 'deepWater')).toBe(false);
      maxZ = Math.max(maxZ, n.pos.z);
      closest = Math.min(closest, distXZ(n.pos, goal));
    });
    expect(maxZ).toBeGreaterThan(56); // got past the pool (z 44…56)
    expect(closest).toBeLessThan(d0 - 15);
  });
});

describe('Separation — ninjas are solid (shared applySeparation)', () => {
  it('four ninjas converging on one point end ≥ 0.6 m apart, centre to centre', () => {
    const corners = [at(-3, 0, -3), at(3, 0, -3), at(-3, 0, 3), at(3, 0, 3)];
    const w = setup(corners.map((p, i) => spawn(900 + i, p, 0)), at(-50, 0, -50), flatLevel());
    w.sim.player = null;
    w.run(0.05);
    for (const n of w.ninjas) n.notice(w.ctx(), at(0, 0, 0), 'noise');
    w.run(5);
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(distXZ(w.ninjas[i].pos, w.ninjas[j].pos)).toBeGreaterThanOrEqual(0.6);
    expect(Math.max(...w.ninjas.map((n) => distXZ(n.pos, at(0, 0, 0))))).toBeLessThan(1.5); // they did converge
  });

  it('a squad-mate cannot push a ninja into deepWater', () => {
    // A stands 0.15 m from a deep-water strip; B walks into A from the other side
    const level = flatLevel([], [zone('deepWater', box3(0.5, -2, -3, 3, 0.3, 3))]);
    const w = setup([spawn(900, at(0, 0, 0), -PI / 2), spawn(901, at(-3, 0, 0), PI / 2)], at(-50, 0, -50), level);
    w.sim.player = null;
    w.run(0.05);
    const [a, b] = w.ninjas;
    b.notice(w.ctx(), at(0.1, 0, 0), 'noise');
    let pressed = 0;
    w.run(5, emptyInput(), () => {
      expect(w.sim.physics.inZone(a.bounds(), 'deepWater')).toBe(false);
      expect(w.sim.physics.inZone(b.bounds(), 'deepWater')).toBe(false);
      if (distXZ(a.pos, b.pos) < 0.75) pressed++;
    });
    expect(pressed).toBeGreaterThan(30); // B really pressed into A
  });
});
