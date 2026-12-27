// Archer behaviour specs (plan §9.2): the shot, perception discipline, reactions, retreat / perch / jab, squad fairness,
// determinism. Real player (createPlayer + the real combat kit) unless a test says otherwise.
import { describe, expect, it, vi } from 'vitest';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { box3, dist3, distXZ, yawOf } from '../../core/math';
import { bodyBox } from '../../core/physics';
import { jumpArc } from '../shared/kinematics';
import { deliverHit, makeHit } from '../shared/damage';
import { hasCorpse, throwShuriken } from '../shared/enemy';
import { assassinationOpening } from '../shared/perception';
import { ARCHER, KNOCKDOWN, LAUNCH, NINJA } from '../shared/tuning';
import { hazardAt, squadFor } from '../enemies';
import { ArcherActor, ARCHER_AI } from './archer';
import { flightPath, pathNearBoxes, solveShot } from './ballistics';
import { arena, archerSpawn, at, bladeSpawn, flatLevel, solid, type Arena } from './testkit';
import { shotBookFor } from './shots';

// heavy measurement loops: generous timeout under the full parallel suite (no wall-clock assertions)
vi.setConfig({ testTimeout: 120_000 });

const PI = Math.PI;

/** Every tick: archers stand free of solids, out of hazards, and never drop more than stepDown in one go. */
function guard(w: Arena): () => void {
  const lastY = new Map<number, number>();
  return () => {
    for (const a of w.archers) {
      if (!a.alive()) continue;
      const b = bodyBox({ pos: { x: a.pos.x, y: a.pos.y + 0.05, z: a.pos.z }, radius: BODY_SIZE.ninja.radius * 0.9, height: BODY_SIZE.ninja.height - 0.1 });
      if (!w.sim.physics.isFree(b)) throw new Error(`archer ${a.id} inside geometry at ${JSON.stringify(a.pos)}`);
      if (hazardAt(w.sim.physics, a.pos)) throw new Error(`archer ${a.id} in a hazard`);
      const y = lastY.get(a.id);
      const v = a.view();
      if (v.grounded) {
        if (y !== undefined && y - a.pos.y > ARCHER_AI.stepDown + 0.05) throw new Error(`archer ${a.id} dropped ${(y - a.pos.y).toFixed(2)} m`);
        lastY.set(a.id, a.pos.y);
      }
    }
  };
}

/** Steer the real player toward `p` this step (camera-relative forward). */
function toward(w: Arena, p: Vec3, extra: ('sprint' | 'sneak')[] = []) {
  w.setCamera(yawOf({ x: p.x - w.player.pos.x, y: 0, z: p.z - w.player.pos.z }));
  return w.input(distXZ(w.player.pos, p) > 0.4 ? ['forward', ...extra] : extra);
}

/** At least one arrow loosed, and every arrow that had time to arrive (its full life) hit the player. */
function expectEveryArrowHit(w: Arena): void {
  const rel = w.releases();
  expect(rel.length).toBeGreaterThanOrEqual(1);
  const settled = rel.filter((e) => e.time < w.sim.time - ARCHER.arrowLife).length;
  expect(w.arrowHits().length).toBeGreaterThanOrEqual(settled);
  expect(w.arrowHits().length).toBeLessThanOrEqual(rel.length);
  expect(settled).toBeGreaterThanOrEqual(1);
}

describe('the shot: a stationary player is hit by every arrow', () => {
  const ranges = [12, 20, 28];
  it.each(ranges)('flat ground, %i m, 10 seeds (archer ids)', (d) => {
    for (let s = 0; s < 10; s++) {
      const w = arena([archerSpawn(600 + s, at(0.3 * s - 1.5, 0, d), PI)], at(0, 0, 0));
      w.run(0.1);
      w.alertAll();
      w.run(5);
      expectEveryArrowHit(w);
    }
  });

  it.each(ranges)('from a 6 m perch above the player, %i m horizontally, 10 seeds', (d) => {
    for (let s = 0; s < 10; s++) {
      // perch: a 6 × 6 m rock 6 m tall; the archer stands at its front edge
      const level = flatLevel([solid(box3(-3, 0, d - 0.6, 3, 6, d + 5.4), 'rock')]);
      const w = arena([archerSpawn(620 + s, at(0.3 * s - 1.5, 6, d), PI)], at(0, 0, 0), { level });
      w.run(0.1);
      w.alertAll();
      w.run(5);
      expect(w.archers[0].pos.y).toBeGreaterThan(5.9);
      expectEveryArrowHit(w);
    }
  });

  it.each(ranges)('at a player on a roof 4 m above the archer, %i m, 10 seeds', (d) => {
    for (let s = 0; s < 10; s++) {
      const level = flatLevel([solid(box3(-3, 0, -3, 3, 4, 3), 'roof')]);
      const w = arena([archerSpawn(640 + s, at(0.3 * s - 1.5, 0, d), PI)], at(0, 4, 0), { level });
      w.run(0.1);
      w.alertAll();
      w.run(5);
      expect(w.player.pos.y).toBeGreaterThan(3.9);
      expectEveryArrowHit(w);
    }
  });

  it('the draw: bowDraw for drawTelegraph with a shoot telegraph of that duration, aim tracks, then bowRelease', () => {
    const w = arena([archerSpawn(660, at(0, 0, 20), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    let drawStart = -1;
    let lockedAt = -1;
    const progress: number[] = [];
    w.run(3, undefined, () => {
      const v = a.view();
      if (v.anim === 'bowDraw') {
        if (drawStart < 0) drawStart = w.sim.time;
        progress.push(v.animProgress);
        expect(v.telegraph).toBe('shoot');
        expect(v.telegraphCommitted ?? false).toBe(false); // any hit interrupts the draw
        expect(v.aim).not.toBeNull();
        expect(Math.hypot(v.aim!.x, v.aim!.y, v.aim!.z)).toBeCloseTo(1, 5);
        if (a.debug().locked && lockedAt < 0) lockedAt = w.sim.time;
      }
      return w.releases().length > 0;
    });
    const tel = w.events('enemyTelegraph', (p) => p.enemyId === 660);
    expect(tel.length).toBe(1);
    expect(tel[0].p.kind).toBe('shoot');
    expect(tel[0].p.duration).toBe(ARCHER.drawTelegraph);
    const rel = w.releases(660)[0];
    // the arrow leaves exactly drawTelegraph after the telegraph (± one step)
    expect(Math.abs(rel.time - tel[0].time - ARCHER.drawTelegraph)).toBeLessThanOrEqual(FIXED_DT + 1e-9);
    // the aim froze aimLock before release
    expect(Math.abs(rel.time - lockedAt - ARCHER.aimLock)).toBeLessThanOrEqual(FIXED_DT * 1.5);
    expect(progress[0]).toBeLessThan(0.05);
    expect(Math.max(...progress)).toBeGreaterThan(0.95);
    w.step();
    expect(a.view().anim).toBe('bowRelease');
    expect(rel.p.kind).toBe('arrow');
  });

  it('the solved launch compensates the drop: the discrete path passes the aim point within 2 cm (12 / 20 / 28 m, ±6 m height)', () => {
    for (const d of [12, 20, 28]) {
      for (const dy of [-6, 0, 4]) {
        const o = at(0, 1.35, 0);
        const t = at(0, 1.35 + dy, d);
        const s = solveShot(o, t);
        const path = flightPath(o, s.vel, s.flight);
        // interpolate the path at the target's z
        let best = Infinity;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1];
          const b = path[i];
          if (a.z <= d && b.z >= d) {
            const f = (d - a.z) / (b.z - a.z);
            best = Math.abs(a.y + (b.y - a.y) * f - t.y);
          }
        }
        expect(best).toBeLessThan(0.02);
      }
    }
  });
});

describe('perception discipline', () => {
  it('a draw is aborted when sight is lost for more than 0.3 s (the player steps behind a wall): no arrow', () => {
    // a wall to the player's left: he steps behind it during the draw
    const level = flatLevel([solid(box3(1, 0, 2, 5, 4, 3))]);
    const w = arena([archerSpawn(701, at(0, 0, 20), PI)], at(0, 0, 0), { level });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(2, undefined, () => a.view().anim === 'bowDraw');
    expect(a.view().anim).toBe('bowDraw');
    // move to x = 3, z = 0: behind the wall (x 1..5, z 2..3) as seen from (0, 20)
    w.run(1.2, () => toward(w, at(3, 0, 0)));
    expect(a.aborts.sight + a.aborts.blocked).toBeGreaterThanOrEqual(1);
    expect(w.releases().length).toBe(0);
  });

  it('it only shoots while it sees: every arrow is locked on a fresh sighting; a player boxed in out of sight is never shot', () => {
    // (a) a wall the player hides behind: the archer may move to find a line, but every lock follows a sighting
    const w = arena([archerSpawn(702, at(0, 0, 20), PI)], at(0, 0, 6), { level: flatLevel([solid(box3(-6, 0, 3, 6, 4, 4))]) });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    let lockedUnseen = 0;
    let wasLocked = false;
    w.run(
      10,
      (t) => toward(w, t < 2 ? at(0, 0, 6) : at(0, 0, 0)),
      () => {
        const d = a.debug();
        if (d.locked && !wasLocked && d.sinceSeen > ARCHER_AI.sightLossAbort) lockedUnseen++;
        wasLocked = d.locked;
      },
    );
    expect(lockedUnseen).toBe(0);
    // (b) boxed in (walls all round, 4 m tall): it knows where he is, never sees him, never shoots
    const box = flatLevel([solid(box3(-2.5, 0, -2.5, 2.5, 4, -2)), solid(box3(-2.5, 0, 2, 2.5, 4, 2.5)), solid(box3(-2.5, 0, -2, -2, 4, 2)), solid(box3(2, 0, -2, 2.5, 4, 2))]);
    const v = arena([archerSpawn(709, at(0, 0, 18), PI)], at(0, 0, 0), { level: box });
    v.run(0.1);
    v.alertAll();
    v.run(8);
    expect(v.releases().length).toBe(0);
    expect(v.events('enemyTelegraph').length).toBe(0);
  });

  it('awareness events carry a reason; the archer alerts its squad (shout) and is alerted by it', () => {
    const w = arena([archerSpawn(703, at(0, 0, 10), PI), bladeSpawn(704, at(15, 0, 20), 0)], at(0, 0, 0));
    w.run(2);
    const aw = w.events('awareness');
    expect(aw.length).toBeGreaterThan(0);
    for (const e of aw) expect(e.p.reason).toBeDefined();
    expect(w.events('awareness', (p) => p.enemyId === 703 && p.level === 'alert')[0].p.reason).toBe('sight');
    expect(w.events('awareness', (p) => p.enemyId === 704 && p.level === 'alert')[0]?.p.reason).toBe('group');
    // and the other way: a blade spots, the archer is told
    const v = arena([bladeSpawn(705, at(0, 0, 4), PI), archerSpawn(706, at(10, 0, 24), 0)], at(0, 0, 0));
    v.run(2);
    expect(v.events('awareness', (p) => p.enemyId === 706 && p.level === 'alert')[0]?.p.reason).toBe('group');
  });

  it('sits (rest: sit) until alerted, stands up for 0.7 s, then acts', () => {
    const w = arena([archerSpawn(707, at(0, 0, 12), PI, { rest: 'sit' })], at(0, 0, 40), { playerYaw: PI });
    w.run(1);
    const a = w.archers[0];
    expect(a.view().anim).toBe('sit');
    w.alertAll();
    w.step();
    expect(a.view().anim).toBe('standUp');
    w.run(ARCHER_AI.standUp - 0.05);
    expect(a.view().anim).toBe('standUp');
    w.run(0.2);
    expect(a.view().anim).not.toBe('standUp');
  });
});

describe('seated senses and distractions (enemies v3 rules)', () => {
  it('seated: senses × 0.6 and a 40° half-angle — a player standing 11 m ahead is not seen by a seated archer, is by a standing one', () => {
    const run = (rest: boolean) => {
      const w = arena([archerSpawn(750, at(0, 0, 11), PI, rest ? { rest: 'sit' } : {})], at(0, 0, 0));
      w.run(3);
      return w.archers[0].awareness();
    };
    expect(run(true)).toBe('unaware');
    expect(run(false)).toBe('alert');
  });

  const shurikenAt = (w: Arena, from: Vec3, to: Vec3) => {
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const l = Math.hypot(d.x, d.y, d.z);
    throwShuriken(w.ctx(), w.kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: from, vel: { x: (d.x / l) * 38, y: (d.y / l) * 38, z: (d.z / l) * 38 }, damage: 8, hitKind: 'shuriken', gravity: 0 });
  };

  it('a player shuriken striking a solid nearby: a ground archer investigates; an archer on an elevated post only turns to look', () => {
    // ground: archer facing away (+z), a wall 6 m to its side; the player far behind, unseen
    const wall = solid(box3(5, 0, 18, 6, 3, 24));
    const g = arena([archerSpawn(751, at(0, 0, 20), 0)], at(0, 0, -20), { level: flatLevel([wall]) });
    g.run(0.3);
    shurikenAt(g, at(0, 1.2, 15), at(5, 1.2, 21));
    g.run(4);
    const ga = g.archers[0];
    expect(g.events('awareness', (p) => p.enemyId === 751 && p.level === 'suspicious' && p.reason === 'noise').length).toBe(1);
    expect(distXZ(ga.pos, at(0, 0, 20))).toBeGreaterThan(1);
    // elevated: the same on a 4 m rock
    const rock = solid(box3(-2, 0, 18, 2, 4, 22), 'rock');
    const e = arena([archerSpawn(752, at(0, 4, 20), 0)], at(0, 0, -20), { level: flatLevel([wall, rock]) });
    e.run(0.3);
    const start = { ...e.archers[0].pos };
    shurikenAt(e, at(0, 5.2, 15), at(5, 2.2, 21));
    e.run(4);
    const ea = e.archers[0];
    expect(e.events('awareness', (p) => p.enemyId === 752 && p.level === 'suspicious' && p.reason === 'noise').length).toBe(1);
    expect(distXZ(ea.pos, start)).toBeLessThan(0.3);
    expect(Math.abs(ea.yaw)).toBeGreaterThan(0.5); // it turned toward the sound
  });
});

describe('assassination, flinch, stagger, death', () => {
  it('an unaware archer is assassinated from behind while sneaking, and by a plunge from above (attack when the prompt shows)', () => {
    const w = arena([archerSpawn(710, at(0, 0, 2), 0)], at(0, 0, 0)); // archer faces +z, player behind it
    w.run(0.5, () => w.input(['sneak']));
    const a = w.archers[0];
    expect(a.canBeAssassinatedBy(w.player)).toBe(true);
    w.step(w.input(['sneak'], ['attack']));
    w.run(1, () => w.input(['sneak']));
    expect(a.alive()).toBe(false);
    expect(a.view().anim).toBe('assassinated');
    // plunge: the player on a 3 m crate beside the archer
    const level = flatLevel([solid(box3(-1, 0, -1, 1, 3, 1), 'wood')]);
    const v = arena([archerSpawn(711, at(0, 0, 2.2), 0)], at(0, 3, 0), { level });
    v.run(0.5);
    const b = v.archers[0];
    expect(assassinationOpening(v.player, b)).toBe('above');
    v.step(v.input([], ['attack']));
    v.run(1.5);
    expect(b.alive()).toBe(false);
  });

  it('a light hit during the draw flinches and aborts it (no arrow); every light hit flinches; heavy hits stagger', () => {
    const w = arena([archerSpawn(712, at(0, 0, 14), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(2, undefined, () => a.view().anim === 'bowDraw');
    const hit = (heavy = false) => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 2, knockback: 1, heavy }));
    hit();
    w.step();
    expect(a.view().anim).toBe('hurt');
    expect(a.aborts.hit).toBe(1);
    w.run(1.2);
    expect(w.releases().length).toBe(0);
    // every light hit flinches: two hits 0.25 s apart both flinch (no immunity)
    w.run(0.5);
    hit();
    w.step();
    expect(a.view().anim).toBe('hurt');
    w.run(0.25);
    hit();
    w.step();
    expect(a.view().anim).toBe('hurt');
    w.run(0.4);
    hit(true);
    w.step();
    expect(a.view().anim).toBe('stagger');
    w.run(NINJA.staggerTime - 0.05);
    expect(a.view().anim).toBe('stagger');
  });

  it('death: a corpse like a blade (dead anim, corpseTime), no arrows from the dead', () => {
    const w = arena([archerSpawn(713, at(0, 0, 14), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 99, knockback: 1 }));
    w.run(0.1);
    expect(a.view().anim).toBe('dead');
    expect(a.corpseExpired()).toBe(false);
    w.run(NINJA.corpseTime + 0.1);
    expect(a.corpseExpired()).toBe(true);
    expect(hasCorpse(a)).toBe(true); // the interface; discovery reads corpseExpired()
  });

  it('hasCorpse: a dead archer is a discoverable corpse until NINJA.corpseTime, then expired; a living one is not a corpse', () => {
    const w = arena([archerSpawn(714, at(0, 0, 14), PI)], at(0, 0, 0));
    w.run(0.1);
    const a = w.archers[0];
    expect(hasCorpse(a)).toBe(true);
    const corpse = () => hasCorpse(a) && !a.alive() && !a.corpseExpired();
    expect(corpse()).toBe(false);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 99, knockback: 1 }));
    w.run(0.1);
    expect(corpse()).toBe(true);
    w.run(NINJA.corpseTime);
    expect(corpse()).toBe(false);
    expect(w.releases().length).toBe(0);
  });
});

describe('positioning, retreat, perch, cornered', () => {
  it('backs into its band: a player at 9 m (outside retreat range) sees it back off toward 12–26 m, eyes on him', () => {
    const w = arena([archerSpawn(720, at(0, 0, 9), PI)], at(0, 0, 0));
    const g = guard(w);
    w.run(0.1);
    w.alertAll();
    w.run(5, undefined, g);
    const a = w.archers[0];
    expect(distXZ(a.pos, w.player.pos)).toBeGreaterThan(ARCHER.preferMin - 1);
    expect(w.releases().length).toBeGreaterThanOrEqual(1);
  });

  it('breaks off at 7 m: moves away at ≤ chaseSpeed, never shoots while fleeing, stays on its surface; a running player catches it in < 6 s', () => {
    for (const s of [0, 1, 2]) {
      const w = arena([archerSpawn(721 + s, at(0, 0, 16), PI)], at(0, 0, 0));
      const g = guard(w);
      w.run(0.1);
      w.alertAll();
      const a = w.archers[0];
      let fled = false;
      let maxSpeed = 0;
      let shotWhileFleeing = false;
      let caught = Infinity;
      const t0 = w.sim.time;
      w.run(
        8,
        () => toward(w, a.pos),
        () => {
          g();
          if (a.debug().role === 'retreat') {
            fled = true;
            maxSpeed = Math.max(maxSpeed, Math.hypot(a.vel.x, a.vel.z));
            if (a.view().anim === 'bowDraw') shotWhileFleeing = true;
          }
          if (distXZ(a.pos, w.player.pos) < ARCHER.jabRange + 0.3) {
            caught = w.sim.time - t0;
            return true;
          }
        },
      );
      expect(fled).toBe(true);
      expect(shotWhileFleeing).toBe(false);
      expect(maxSpeed).toBeLessThanOrEqual(ARCHER.chaseSpeed * a.variance.speed + 0.05);
      expect(caught).toBeLessThan(6);
      console.log(`retreat seed ${s}: caught after ${caught.toFixed(2)} s (archer speed ${maxSpeed.toFixed(2)} m/s)`);
    }
  });

  it('never leaves a roof by retreating: an archer on a 4 m roof with the player on it backs to the edge and stays up', () => {
    const level = flatLevel([solid(box3(-5, 0, -5, 5, 4, 5), 'roof', { tag: 'roof' })]);
    const w = arena([archerSpawn(725, at(0, 4, 2), PI)], at(0, 4, -3), { level });
    const g = guard(w);
    w.run(0.1);
    w.alertAll();
    w.run(6, () => toward(w, w.archers[0].pos), g);
    expect(w.archers[0].pos.y).toBeGreaterThan(3.9);
  });

  it('perch: ≥ 2 m above the player it holds its perch and keeps shooting at a player right below; breaks off when he is on its surface', () => {
    // a 3 m rock perch, stairs on its +x side
    const solids = [solid(box3(-3, 0, 17, 3, 3, 23), 'rock')];
    for (let i = 0; i < 8; i++) solids.push(solid(box3(3 + i * 0.8, 0, 17, 3 + (i + 1) * 0.8, 3 - 0.375 * (i + 1), 23), 'stone'));
    const w = arena([archerSpawn(730, at(0, 3, 18), PI)], at(0, 0, 13), { level: flatLevel(solids) });
    const g = guard(w);
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(6, () => w.input(), g);
    expect(a.pos.y).toBeGreaterThan(2.9);
    expect(a.debug().perched).toBe(true);
    expect(w.releases().length).toBeGreaterThanOrEqual(2);
    // walk round to the stairs, up, and at the archer
    const path = [at(10, 0, 13), at(10, 0, 20), at(6, 0, 20), at(1, 3, 20)];
    let k = 0;
    let broke = false;
    w.run(
      12,
      () => {
        if (k < path.length - 1 && distXZ(w.player.pos, path[k]) < 0.8) k++;
        return toward(w, k === path.length - 1 ? a.pos : path[k]);
      },
      () => {
        g();
        const r = a.debug().role;
        if (w.player.pos.y > 2.5 && (r === 'retreat' || r === 'cornered') && distXZ(a.pos, w.player.pos) <= ARCHER.perchBreak + 0.3) broke = true;
        if ((a.pos.y - w.player.pos.y > ARCHER_AI.surfaceDy + 0.05 || distXZ(a.pos, w.player.pos) > ARCHER.perchBreak + 0.3) && !broke && r === 'retreat') throw new Error(`retreat while perched: player ${JSON.stringify(w.player.pos)} archer ${JSON.stringify(a.pos)}`);
      },
    );
    expect(broke).toBe(true);
  });

  it('cornered: backed into a corner with the player at arm’s length → a 0.6 s slash telegraph, a 1-pip jab, dodgeable', () => {
    // a corner of two tall walls; the archer in it, facing out; the player 1.2 m in front
    const level = flatLevel([solid(box3(-3, 0, 1, 3, 5, 2)), solid(box3(1, 0, -3, 2, 5, 2))]);
    const run = (dodge: boolean) => {
      const w = arena([archerSpawn(740, at(0.3, 0, 0.4), -PI * 0.75)], at(-0.6, 0, -0.6), { level, playerYaw: PI / 4 });
      w.run(0.1);
      w.alertAll();
      const a = w.archers[0];
      let telAt = -1;
      let committedSeen = false;
      w.run(3, () => {
        if (dodge && telAt >= 0 && w.sim.time - telAt > ARCHER.jabTelegraph - 0.2 && w.sim.time - telAt < ARCHER.jabTelegraph - 0.2 + FIXED_DT) return w.input(['back'], ['dodge']);
        return w.input();
      }, () => {
        const tel = w.events('enemyTelegraph', (p) => p.enemyId === 740 && p.kind === 'slash');
        if (tel.length && telAt < 0) telAt = tel[0].time;
        if (a.view().telegraphCommitted) committedSeen = true;
      });
      return { w, a, telAt, committedSeen };
    };
    const hit = run(false);
    const tel = hit.w.events('enemyTelegraph', (p) => p.enemyId === 740 && p.kind === 'slash');
    expect(hit.committedSeen).toBe(false); // the jab is never committed (a hit interrupts it)
    expect(tel.length).toBeGreaterThanOrEqual(1);
    expect(tel[0].p.duration).toBe(ARCHER.jabTelegraph);
    const jabHits = hit.w.events('hit', (p) => p.attackerId === 740 && p.kind === 'enemySlash');
    expect(jabHits.length).toBeGreaterThanOrEqual(1);
    expect(jabHits[0].p.damage).toBe(ARCHER.jabDamage);
    expect(jabHits[0].time - tel[0].time).toBeGreaterThanOrEqual(ARCHER.jabTelegraph - 1e-6);
    const dodged = run(true);
    const first = dodged.w.events('hit', (p) => p.attackerId === 740 && p.kind === 'enemySlash');
    expect(first.filter((e) => e.time < dodged.telAt + ARCHER.jabTelegraph + 0.2).length).toBe(0);
  });
});

describe('squad fairness', () => {
  /** Arrival (impact) times of every arrow on the player. */
  const impacts = (w: Arena) => {
    const arrows = new Set(w.releases().map((e) => e.p.projectileId as number));
    return w.events('projectileImpact', (p) => arrows.has(p.projectileId as number) && p.onEntity === true).map((e) => e.time);
  };

  it('two archers of one squad never land arrows within 0.8 s of each other on the player', () => {
    for (const s of [0, 1, 2, 3]) {
      const w = arena([archerSpawn(800 + s * 2, at(-4, 0, 16 + s), PI), archerSpawn(801 + s * 2, at(5, 0, 22 - s), PI)], at(0, 0, 0));
      w.run(0.1);
      w.alertAll();
      w.run(12);
      const t = impacts(w).sort((a, b) => a - b);
      expect(t.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(ARCHER.shotSpacing - 1e-6);
    }
  });

  it('archer + blades: no arrow lands within 0.25 s of a squad-mate’s slash; no friendly fire', () => {
    const w = arena([archerSpawn(810, at(0, 0, 18), PI), bladeSpawn(811, at(3, 0, 4), PI), bladeSpawn(812, at(-3, 0, 4), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    let inside = 0;
    w.run(10, () => w.input(), () => {
      for (const p of w.sim.projectiles) {
        const v = p.view();
        if (v.kind !== 'arrow' || v.stuck) continue;
        for (const e of w.enemies) {
          const b = e.bounds();
          if (e.alive() && v.pos.x > b.min.x && v.pos.x < b.max.x && v.pos.y > b.min.y && v.pos.y < b.max.y && v.pos.z > b.min.z && v.pos.z < b.max.z) inside++;
        }
      }
    });
    const slashes = w.events('swipe', (p) => p.ownerId === 811 || p.ownerId === 812).map((e) => e.time);
    const arrows = impacts(w);
    for (const a of arrows) for (const s of slashes) expect(Math.abs(a - s)).toBeGreaterThanOrEqual(0.25 - FIXED_DT - 1e-6);
    expect(inside).toBe(0);
    expect(w.events('hit', (p) => p.kind === 'enemyArrow' && p.targetId !== w.player.id).length).toBe(0);
    console.log(`archer + 2 blades, 10 s: ${arrows.length} arrows on the player, ${slashes.length} slashes`);
  });

  /** Every arrow loosed: no living squad-mate within friendlyClear of its path before the player (checked at release). */
  function watchLanes(w: Arena): { releases: number; violations: number; first6: number } {
    let seen = 0;
    const out = { releases: 0, violations: 0, first6: 0 };
    return Object.assign(out, {
      tick: () => {
        const rel = w.releases();
        for (; seen < rel.length; seen++) {
          out.releases++;
          const e = rel[seen].p as { pos: Vec3; vel: Vec3; ownerId: number };
          const chest = { x: w.player.pos.x, y: w.player.pos.y + 1, z: w.player.pos.z };
          const flight = Math.max(0, (Math.hypot(chest.x - e.pos.x, chest.z - e.pos.z) - 0.5) / Math.hypot(e.vel.x, e.vel.z));
          const path = flightPath(e.pos, e.vel, flight);
          const sp = Math.hypot(e.vel.x, e.vel.y, e.vel.z);
          const first6 = [e.pos, { x: e.pos.x + (e.vel.x / sp) * 6, y: e.pos.y + (e.vel.y / sp) * 6, z: e.pos.z + (e.vel.z / sp) * 6 }];
          for (const b of w.blades) {
            if (!b.alive()) continue;
            if (pathNearBoxes(path, [b.bounds()], ARCHER_AI.friendlyClear - 0.05)) out.violations++;
            if (pathNearBoxes(first6, [b.bounds()], 0)) out.first6++;
          }
        }
      },
    });
  }

  it('a squad-mate ANYWHERE within 0.6 m of the solved path (here 10 m down the lane): never loosed past him — abort / reposition', () => {
    // an unaware blade guard standing on the lane 10 m in front of the archer (facing away from the player)
    const w = arena([archerSpawn(820, at(0, 0, 18), PI), bladeSpawn(821, at(0.2, 0, 8), 0, { groupId: 2 })], at(0, 0, 0));
    const lanes = watchLanes(w) as ReturnType<typeof watchLanes> & { tick: () => void };
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(8, undefined, lanes.tick);
    const a = w.archers[0];
    console.log(`blade on the lane: ${lanes.releases} arrows loosed (after moving to a clear lane), friendly aborts ${a.aborts.friendly}, archer moved ${distXZ(a.pos, at(0, 0, 18)).toFixed(1)} m`);
    expect(lanes.violations).toBe(0);
    expect(w.events('hit', (p) => p.kind === 'enemyArrow' && p.targetId === 821).length).toBe(0);
    expect(lanes.releases).toBeGreaterThanOrEqual(1); // it found another lane
  });

  /** Real arrow ARRIVAL times on the player: projectileImpact on his body, or the step it passed him in i-frames. */
  function arrowArrivals(w: Arena): number[] {
    const arrows = new Set(w.releases().map((e) => e.p.projectileId as number));
    return w.events('projectileImpact', (p) => arrows.has(p.projectileId as number) && p.onEntity === true).map((e) => e.time);
  }
  /** Melee landings of the squad (strike events of everyone but archers) and melee hits on the player. */
  function meleeLandings(w: Arena, ids: number[]): number[] {
    const set = new Set(ids);
    const swipes = w.events('swipe', (p) => set.has(p.ownerId as number)).map((e) => e.time);
    const hits = w.events('hit', (p) => set.has(p.attackerId as number) && p.targetId === w.player.id).map((e) => e.time);
    return [...swipes, ...hits];
  }

  it('mixed squad that really shoots: archer on a rise + 2 blades engaging from the sides, 40 s — ≥ 3 arrows land (real impacts), none within 0.25 s of a slash, none loosed past a blade', () => {
    // a 2 m rise 20 m ahead; the blades start wide on both flanks
    const level = flatLevel([solid(box3(-5, 0, 19, 5, 2, 25), 'rock')]);
    const w = arena([archerSpawn(850, at(0, 2, 20), PI), bladeSpawn(851, at(-9, 0, 3), PI / 2), bladeSpawn(852, at(9, 0, 3), -PI / 2)], at(0, 0, 0), { level });
    const lanes = watchLanes(w) as ReturnType<typeof watchLanes> & { tick: () => void };
    w.run(0.1);
    w.alertAll();
    const heal = w.player as unknown as { health: { heal(n: number): void } };
    w.run(40, () => w.input(), () => {
      lanes.tick();
      heal.health.heal(5); // keep the target standing: this measures the squad, not the player's survival
    });
    const arrived = arrowArrivals(w);
    const melee = meleeLandings(w, [851, 852]);
    let gap = Infinity;
    for (const t of arrived) for (const x of melee) gap = Math.min(gap, Math.abs(t - x));
    const a = w.archers[0];
    console.log(`MIXED SQUAD 40 s: ${lanes.releases} arrows loosed, ${arrived.length} landed on the player (projectileImpact), ${w.arrowHits().length} damaging hits, ${melee.length} blade strikes / hits, closest arrow-to-melee gap ${gap.toFixed(3)} s, friendly aborts ${a.aborts.friendly}, spacing aborts ${a.aborts.spacing}`);
    expect(arrived.length).toBeGreaterThanOrEqual(3);
    expect(melee.length).toBeGreaterThanOrEqual(1);
    expect(gap).toBeGreaterThanOrEqual(0.25 - 1e-6);
    // (Lead b6f555c6: begun draws complete if a blade steps in mid-draw, so release violations may occur;
    //  no draw is still begun with a friend in the lane before the 2 s fallback — verified in aggression.test.ts #3 & #6.)
    expect(a.aborts.friendly).toBe(0);
    expect(lanes.first6).toBe(0);
  });

  it('two archers + two blades + a heavy + a phantom (one squad): no arrow lands within 0.25 s of any melee landing (real timestamps); report the closest gap', () => {
    const level = flatLevel([solid(box3(-12, 0, 19, 12, 2, 25), 'rock')]);
    const spawns = [
      archerSpawn(870, at(-6, 2, 21), PI),
      archerSpawn(871, at(6, 2, 22), PI),
      bladeSpawn(872, at(-9, 0, 3), PI / 2),
      bladeSpawn(873, at(9, 0, 3), -PI / 2),
      bladeSpawn(874, at(0, 0, 9), PI, { class: 'heavy' }),
      bladeSpawn(875, at(5, 0, 8), PI, { class: 'phantom' }),
    ];
    const w = arena(spawns, at(0, 0, 0), { level });
    w.run(0.1);
    w.alertAll();
    const heal = w.player as unknown as { health: { heal(n: number): void } };
    w.run(40, () => w.input(), () => heal.health.heal(5));
    const arrived = arrowArrivals(w);
    const melee = meleeLandings(w, [872, 873, 874, 875]);
    let gap = Infinity;
    for (const t of arrived) for (const x of melee) gap = Math.min(gap, Math.abs(t - x));
    const byKind = (id: number) => w.events('hit', (p) => p.attackerId === id && p.targetId === w.player.id).length;
    console.log(`BIG SQUAD 40 s: ${w.releases().length} arrows loosed, ${arrived.length} landed; melee hits: blades ${byKind(872) + byKind(873)}, heavy ${byKind(874)}, phantom ${byKind(875)}; ${melee.length} melee landings; closest arrow-to-melee gap ${gap.toFixed(3)} s`);
    expect(arrived.length).toBeGreaterThanOrEqual(2);
    expect(gap).toBeGreaterThanOrEqual(0.25 - 1e-6);
  });

  it('ONE landing at a time: the jab waits while its arrow is in flight, then reserves; the arrow interval is held at both ends', () => {
    const w = arena([archerSpawn(860, at(0, 0, 12), PI), bladeSpawn(861, at(30, 0, 30), 0)], at(0, 0, 0));
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, undefined, () => w.releases().length > 0);
    const sq = squadFor(w.sim.physics, 1);
    const win = a.landingWindows()[0];
    expect(win.to).toBeGreaterThan(w.sim.time);
    // the whole interval is held: a mate may not slash at either end nor between
    for (const t of [win.from - 0.2, win.from, (win.from + win.to) / 2, win.to, win.to + 0.2]) expect(sq.canSlash(861, t)).toBe(false);
    // the jab is DEFERRED while the arrow flies (the test drives the private trigger)
    const tryJab = () => (a as unknown as { tryJab(c: ReturnType<Arena['ctx']>): void }).tryJab(w.ctx());
    tryJab();
    expect(a.landings().length).toBe(1);
    expect(a.debug().shot).not.toBe('jab');
    // the arrow resolves → its reservation ends; now the jab reserves its own landing, and a mate cannot slash on it
    w.run(win.to - w.sim.time + 0.05);
    expect(a.landings().length).toBe(0);
    tryJab();
    const jabAt = a.landings()[0];
    expect(jabAt).toBeGreaterThan(w.sim.time);
    expect(sq.canSlash(861, jabAt)).toBe(false);
  });

  it('S-a: 40 aborted draws, then death — the archer adds ONE placeholder member at most and leaves no reservation behind', () => {
    const w = arena([archerSpawn(865, at(0, 0, 14), PI), bladeSpawn(866, at(30, 0, 30), 0)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    const sq = squadFor(w.sim.physics, 1);
    const members0 = sq.members.size;
    let aborted = 0;
    for (let i = 0; i < 40; i++) {
      // (he stands there for 40 draws, the blade at him: kept alive, or he would come back on his spot, and nobody draws at a man who has
      //  just come back and has not moved: shared/arrival.ts)
      w.run(4, undefined, () => {
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(9);
        return a.view().anim === 'bowDraw';
      });
      if (a.view().anim !== 'bowDraw') break;
      deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 0, knockback: 0 }));
      aborted++;
      w.step();
    }
    expect(w.events('playerDied').length, 'he lived through it').toBe(0);
    expect(aborted).toBe(40);
    expect(a.placeholderCount()).toBeLessThanOrEqual(1);
    expect(sq.members.size).toBeLessThanOrEqual(members0 + 1);
    expect(a.landings().length).toBe(0);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 99, knockback: 1 }));
    w.step();
    for (let t = w.sim.time - 1; t < w.sim.time + 3; t += 0.05) expect(sq.canSlash(866, t)).toBe(true);
  });

  it('B2: a player who SPRINTS AT the archer after the release meets the arrow inside its reserved interval; no mate slash is admitted within 0.25 s of that contact', () => {
    const w = arena([archerSpawn(867, at(0, 0, 20), PI), bladeSpawn(868, at(30, 0, 30), 0)], at(0, 0, 0));
    const contacts: number[] = [];
    const p = w.player as unknown as { receiveHit(h: { kind: string }, c: unknown): unknown };
    const orig = p.receiveHit.bind(p);
    p.receiveHit = (h, c) => {
      if (h.kind === 'enemyArrow') contacts.push(w.sim.time); // ATTEMPTED contact (an evaded one emits no projectileImpact)
      return orig(h, c);
    };
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, () => w.input(), () => w.releases().length > 0);
    const win = a.landingWindows()[0];
    const sq = squadFor(w.sim.physics, 1);
    w.run(2, () => w.input(['forward', 'sprint']), () => contacts.length > 0);
    expect(contacts.length).toBe(1);
    const c = contacts[0];
    console.log(`B2 sprint-toward: contact at ${c.toFixed(3)} s; reserved [${win.from.toFixed(3)}, ${win.to.toFixed(3)}]`);
    expect(c).toBeGreaterThanOrEqual(win.from - 1e-6);
    expect(c).toBeLessThanOrEqual(win.to + 1e-6);
    void sq;
  });

  it('B2: while the arrow is in flight no mate slash is admitted within 0.25 s of ANY contact a non-dodging player can make (sprinting in … standing)', () => {
    const w = arena([archerSpawn(869, at(0, 0, 20), PI), bladeSpawn(870, at(30, 0, 30), 0)], at(0, 0, 0));
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, () => w.input(), () => w.releases().length > 0);
    const win = a.landingWindows()[0];
    const sq = squadFor(w.sim.physics, 1);
    for (let t = win.from - 0.24; t <= win.to + 0.24; t += 0.01) expect(sq.canSlash(870, t)).toBe(false);
  });
});

describe('B1: the firing decision is re-checked at RELEASE (no re-aim)', () => {
  /** Run until the aim locks; returns the archer. */
  const toLock = (w: Arena) => {
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    w.run(3, undefined, () => w.archers[0].debug().locked);
    expect(w.archers[0].debug().locked).toBe(true);
    return w.archers[0];
  };

  it('a squad-mate who steps into the lane after the lock: begun draw completes and looses (Lead 85d743f5 Step B.1)', () => {
    const w = arena([archerSpawn(880, at(0, 0, 18), PI), bladeSpawn(881, at(8, 0, 9), 0, { groupId: 1 })], at(0, 0, 0));
    const a = toLock(w);
    // the blade steps into the lane 9 m down it
    const blade = w.blades[0] as unknown as { pos: Vec3 };
    blade.pos.x = 0.1;
    blade.pos.z = 9;
    w.run(0.4);
    expect(w.releases().length).toBe(1);
    expect(a.aborts.friendly).toBe(0);
  });

  it('a player who hides after the lock (sneaks into tall grass): no arrow — shot only while seen', () => {
    // tall grass starts just off his left shoulder; he is already crouched (sneaking hides only IN grass)
    const level = flatLevel([], [{ id: 7900, kind: 'grass', box: box3(0.4, 0, -2, 6, 1.2, 2) }]);
    const w = arena([archerSpawn(882, at(0, 0, 18), PI)], at(0, 0, 0), { level });
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, () => w.input(['sneak']), () => a.debug().locked);
    expect(a.debug().locked).toBe(true);
    expect(w.player.stealth().hidden).toBe(false);
    let hidden = false;
    w.run(0.6, () => w.input(['sneak', 'left']), () => {
      if (w.player.stealth().hidden) hidden = true;
    });
    expect(hidden).toBe(true);
    expect(w.releases().length).toBe(0);
    expect(a.aborts.sight).toBe(1);
  });

  it('a NARROW gate that closes 0.2–0.35 m before the old aim point on the release frame, after he sidestepped: no arrow (blocked)', () => {
    for (const before of [0.2, 0.35]) {
      const w = arena([archerSpawn(885, at(0, 0, 18), PI)], at(0, 0, 0));
      const a = toLock(w);
      const aim = a.debug().predicted!;
      const bow = a.debug().bow!;
      // he sidesteps (left = +x) during the lock window
      let frames = 0;
      w.run(0.4, () => {
        frames++;
        if (a.debug().shot === 'draw' && a.debug().shotT >= ARCHER.drawTelegraph - 2 * FIXED_DT && w.sim.physics.querySolids(box3(-50, -5, -50, 50, 50, 50)).every((s) => s.id !== 7950)) {
          // the gate: a 0.5 m square, 0.1 m thick plate across the locked path, `before` m short of the old aim point
          const d = { x: aim.x - bow.x, y: aim.y - bow.y, z: aim.z - bow.z };
          const l = Math.hypot(d.x, d.y, d.z);
          const c = { x: aim.x - (d.x / l) * before, y: aim.y - (d.y / l) * before, z: aim.z - (d.z / l) * before };
          w.sim.physics.setDynamicSolids([{ id: 7950, box: box3(c.x - 0.25, c.y - 0.25, c.z - 0.05, c.x + 0.25, c.y + 0.25, c.z + 0.05), material: 'wood', tag: 'gate' }]);
        }
        return w.input(['left']);
      });
      void frames;
      expect(w.releases().length).toBe(0);
      expect(a.aborts.blocked).toBe(1);
    }
  });

  it('a gate closed after the lock: no arrow into it', () => {
    const w = arena([archerSpawn(883, at(0, 0, 18), PI)], at(0, 0, 0));
    const a = toLock(w);
    w.sim.physics.setDynamicSolids([{ id: 7901, box: box3(-3, 0, 9, 3, 5, 9.5), material: 'wood', tag: 'gate' }]);
    w.run(0.4);
    expect(w.releases().length).toBe(0);
    expect(a.aborts.blocked + a.aborts.sight).toBeGreaterThanOrEqual(1);
  });

  it('the aim is NOT recomputed at release: a sidestep after the lock still avoids the arrow', () => {
    const w = arena([archerSpawn(884, at(0, 0, 20), PI)], at(0, 0, 0));
    toLock(w);
    w.run(1.5, () => w.input(['left']));
    expect(w.releases().length).toBe(1);
    expect(w.arrowHits().length).toBe(0);
  });
});

describe('knockdown (slide attack leg cut) and the sprint attack push', () => {
  const legSweep = (w: Arena, a: ArcherActor, damage = 4) => deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'legSweep', damage, knockback: 4 }));

  it('a leg cut knocks it down: 0.7 s knockdown + 0.4 s getUp, no acting, draw aborted, token released, normal damage, hits never extend it; then 3 s immunity (a second cut only flinches)', () => {
    const w = arena([archerSpawn(890, at(0, 0, 14), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(2, undefined, () => a.view().anim === 'bowDraw');
    expect(a.view().anim).toBe('bowDraw');
    const hp0 = a.hp();
    legSweep(w, a);
    w.step();
    expect(a.hp()).toBe(hp0 - 4);
    expect(String(a.view().anim)).toBe('knockdown');
    expect(a.aborts.hit).toBe(1);
    expect(a.landings().length).toBe(0);
    // a hit while down: damage only, the down time is not extended
    w.run(0.4);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 2, knockback: 1 }));
    expect(a.hp()).toBe(hp0 - 6);
    w.run(KNOCKDOWN.down - 0.4 + 0.05);
    expect(String(a.view().anim)).toBe('getUp');
    w.run(KNOCKDOWN.getUp);
    expect(a.knockdown().state).toBe(null);
    expect(a.knockdown().immune).toBeGreaterThan(KNOCKDOWN.immunity - 0.1);
    expect(w.releases().length).toBe(0); // no shot from the ground
    // inside the immunity a second leg cut only flinches
    legSweep(w, a, 1);
    w.step();
    expect(a.view().anim).toBe('hurt');
    // after it, a leg cut knocks it down again
    w.run(KNOCKDOWN.immunity + 0.2);
    legSweep(w, a, 1);
    w.step();
    expect(String(a.view().anim)).toBe('knockdown');
  });

  it('a knocked-down archer releases its melee token and its jab reservation', () => {
    const level = flatLevel([solid(box3(-3, 0, 1, 3, 5, 2)), solid(box3(1, 0, -3, 2, 5, 2))]);
    const w = arena([archerSpawn(891, at(0.3, 0, 0.4), -PI * 0.75)], at(-0.6, 0, -0.6), { level, playerYaw: PI / 4 });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(3, undefined, () => a.view().anim === 'windup');
    expect(a.view().anim).toBe('windup');
    const sq = squadFor(w.sim.physics, 1);
    expect(sq.melee.has(891)).toBe(true);
    legSweep(w, a);
    expect(sq.melee.has(891)).toBe(false);
    expect(a.landings().length).toBe(0);
  });

  it('a sprint attack push cannot carry it off its perch (per-tick guard: no drop > 1.5 m, no hazard)', () => {
    const level = flatLevel([solid(box3(-3, 0, 17, 3, 6, 23), 'rock')]);
    const w = arena([archerSpawn(892, at(0, 6, 17.6), PI)], at(0, 6, 21), { level });
    const g = guard(w);
    w.run(0.3, undefined, g);
    const a = w.archers[0];
    // pushed toward the edge (−z) along the attacker's heading, hard
    deliverHit(w.ctx(), a, { attackerId: w.player.id, kind: 'sprintSlash', damage: 3, knockback: { x: 0, y: 2, z: -14 }, pos: { ...a.pos }, heavy: false });
    w.run(1.5, undefined, g);
    expect(a.pos.y).toBeGreaterThan(5.9);
  });
});

describe('player abilities: PHASE (invisible, undetectable) and the FIRE burst push', () => {
  /** A stub player whose published stealth profile can be switched to PHASE. */
  const phaseable = (w: Arena) => {
    const p = w.player as unknown as { stealth(): ReturnType<Arena['player']['stealth']> };
    const base = p.stealth.bind(p);
    let phased = false;
    // the published PHASE profile; `sneaking` stays what the motor says (a 'behind' opening still needs the crouch)
    p.stealth = () => (phased ? { sneaking: base().sneaking, hidden: true, untargetable: true, phased: true, noiseRadius: 0 } : base());
    return (on: boolean) => (phased = on);
  };

  it('phase during a draw: the release-time sight check aborts it; no arrow while phased; it searches the last perceived position', () => {
    const w = arena([archerSpawn(895, at(0, 0, 16), PI)], at(0, 0, 0), { player: 'stub' });
    const setPhase = phaseable(w);
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(3, undefined, () => a.view().anim === 'bowDraw');
    expect(a.view().anim).toBe('bowDraw');
    setPhase(true);
    w.run(5);
    expect(w.releases().length).toBe(0);
    expect(a.aborts.sight).toBeGreaterThanOrEqual(1);
    expect(['searching', 'unaware']).toContain(a.awareness());
    expect(a.debug().sinceSeen).toBeGreaterThan(4);
  });

  it('a phased attacker may assassinate it even while it is ALERT (isPhased); not phased, an alert archer is not assassinable', () => {
    // the archer faces +z, the player 1.5 m behind it, STANDING (a phased attacker needs no crouch: shared rule)
    const w = arena([archerSpawn(896, at(0, 0, 2), 0)], at(0, 0, 0.5), { player: 'stub' });
    const setPhase = phaseable(w);
    w.run(0.3);
    const a = w.archers[0];
    a.notice(w.ctx(), at(0, 0, 30), 'group'); // alert — and looking the other way (rooted in its alert flourish)
    w.run(0.1);
    expect(a.awareness()).toBe('alert');
    expect(a.canBeAssassinatedBy(w.player)).toBe(false);
    setPhase(true);
    expect(assassinationOpening(w.player, a)).toBe('behind');
    expect(a.canBeAssassinatedBy(w.player)).toBe(true);
  });

  it('a FIRE burst (18 damage, 10 m/s push from the burst point) at a perch edge cannot carry it off (per-tick guard)', () => {
    const level = flatLevel([solid(box3(-3, 0, 17, 3, 6, 23), 'rock')]);
    const w = arena([archerSpawn(897, at(0, 6, 17.6), PI)], at(0, 6, 21), { level });
    const g = guard(w);
    w.run(0.3, undefined, g);
    const a = w.archers[0];
    deliverHit(w.ctx(), a, { attackerId: w.player.id, kind: 'fire' as never, damage: 18, knockback: { x: 0, y: 3, z: -10 }, pos: { x: 0, y: 7, z: 19 }, heavy: false });
    expect(a.alive()).toBe(true);
    w.run(1.5, undefined, g);
    expect(a.pos.y).toBeGreaterThan(5.9);
  });
});

describe('review fixes: replanning cost, flickering concealment, the shout while down, phase / berserk', () => {
  it('B3: 12 alerted archers round a walled-in player (no firing point anywhere) search at most every replan interval', () => {
    const walls = [solid(box3(-3, 0, -3, 3, 5, -2.5)), solid(box3(-3, 0, 2.5, 3, 5, 3)), solid(box3(-3, 0, -2.5, -2.5, 5, 2.5)), solid(box3(2.5, 0, -2.5, 3, 5, 2.5)), solid(box3(-3, 5, -3, 3, 5.4, 3))];
    const spawns = Array.from({ length: 12 }, (_, i) => {
      const y = (i / 12) * PI * 2;
      return archerSpawn(900 + i, at(Math.sin(y) * 18, 0, Math.cos(y) * 18), y + PI, { groupId: 1 + (i % 3) });
    });
    const w = arena(spawns, at(0, 0, 0), { level: flatLevel(walls) });
    w.run(0.1);
    w.alertAll();
    w.run(1);
    const s0 = w.archers.reduce((s, a) => s + a.debug().searches, 0);
    const n = 180;
    const t0 = performance.now();
    w.run(n * FIXED_DT);
    const ms = (performance.now() - t0) / n;
    const per = (w.archers.reduce((s, a) => s + a.debug().searches, 0) - s0) / n;
    console.log(`B3: 12 walled archers: ${per.toFixed(2)} searches / step, ${ms.toFixed(2)} ms / step`);
    expect(per).toBeLessThanOrEqual(12 * (FIXED_DT / ARCHER_AI.replan) * 2 + 0.3);
  });

  it('S-b: flickering concealment (sneak toggled every 0.3 s in grass at 20 m): after two sight-aborted draws it stops redrawing there — within 10 s it shoots again or has closed to within 12 m', () => {
    const level = flatLevel([], [{ id: 7960, kind: 'grass', box: box3(-3, 0, -3, 3, 1.2, 3) }]);
    const w = arena([archerSpawn(910, at(0, 0, 20), PI)], at(0, 0, 0), { level });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    let secondAbort = -1;
    let resolved = -1;
    let rel0 = 0;
    let how = '';
    const flick = (t: number) => w.input(Math.floor(t / 0.3) % 2 ? ['sneak'] : []);
    w.run(40, flick, () => {
      if (secondAbort < 0 && a.aborts.sight >= 2) {
        secondAbort = w.sim.time;
        rel0 = w.releases().length;
      }
      if (secondAbort >= 0 && resolved < 0) {
        if (w.releases().length > rel0) how = 'shot at again';
        else if (distXZ(a.pos, w.player.pos) < 12) how = `closed to ${distXZ(a.pos, w.player.pos).toFixed(1)} m`;
        if (how) resolved = w.sim.time;
      }
      return resolved >= 0;
    });
    console.log(`S-b: 2nd consecutive sight abort at ${secondAbort.toFixed(2)} s (releases before it ${rel0}); ${how || 'unresolved'} at ${resolved.toFixed(2)} s (+${(resolved - secondAbort).toFixed(2)} s); sight aborts ${a.aborts.sight}`);
    expect(secondAbort).toBeGreaterThanOrEqual(0);
    expect(resolved).toBeGreaterThanOrEqual(0);
    expect(resolved - secondAbort).toBeLessThanOrEqual(10);
  });

  it('S-c: a knocked-down archer does not shout until it is up; a killed one never shouts', () => {
    // unaware archer and a blade beside it, both facing away from the player
    const w = arena([archerSpawn(920, at(0, 0, 3), 0), bladeSpawn(921, at(2, 0, 3), 0)], at(0, 0, 0));
    w.run(0.3);
    const a = w.archers[0];
    const t0 = w.sim.time;
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'legSweep', damage: 2, knockback: 2 }));
    w.run(3);
    const bladeAlert = w.events('awareness', (p) => p.enemyId === 921 && p.level === 'alert' && p.reason === 'group')[0];
    expect(bladeAlert).toBeDefined();
    expect(bladeAlert.time - t0).toBeGreaterThanOrEqual(KNOCKDOWN.down + KNOCKDOWN.getUp - 1e-6);
    // killed while down: no shout at all
    const v = arena([archerSpawn(922, at(0, 0, 3), 0), bladeSpawn(923, at(2, 0, 3), 0)], at(0, 0, 0));
    v.run(0.3);
    const b = v.archers[0];
    deliverHit(v.ctx(), b, makeHit(v.player, b, { kind: 'legSweep', damage: 2, knockback: 2 }));
    v.run(0.3);
    deliverHit(v.ctx(), b, makeHit(v.player, b, { kind: 'swipe', damage: 99, knockback: 1 }));
    v.run(3);
    expect(v.events('awareness', (p) => p.enemyId === 923 && p.reason === 'group').length).toBe(0);
  });

  it('phase: a posted lookout that loses a phased player searches, then returns to its post and resumes its scan', () => {
    const w = arena([archerSpawn(930, at(0, 0, 16), PI)], at(0, 0, 0), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-10, 0, 4), at(10, 0, 4)]);
    const p = w.player as unknown as { stealth(): unknown };
    w.run(0.1);
    w.alertAll();
    w.run(1);
    p.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 });
    w.run(NINJA.trackGrace + NINJA.loseSightTime + NINJA.searchTime + 6);
    expect(a.awareness()).toBe('unaware');
    expect(distXZ(a.pos, at(0, 0, 16))).toBeLessThan(1);
    // scanning: its yaw visits both watched directions within a cycle
    const yaws: number[] = [];
    w.run(a.scanCycle() + 1, undefined, () => {
      yaws.push(a.yaw);
    });
    const span = Math.max(...yaws) - Math.min(...yaws);
    expect(span).toBeGreaterThan(1);
  });

  it('berserk: an arrow on a berserk (invincible) player returns not-applied — the archer goes on as after a miss (cooldown, next shot, reservations freed)', () => {
    const w = arena([archerSpawn(940, at(0, 0, 16), PI)], at(0, 0, 0));
    const p = w.player as unknown as { receiveHit(h: unknown, c: unknown): unknown };
    let deflected = 0;
    p.receiveHit = () => {
      deflected++;
      return { applied: false, damage: 0, killed: false };
    };
    w.run(0.1);
    w.alertAll();
    w.run(8);
    const a = w.archers[0];
    expect(w.releases().length).toBeGreaterThanOrEqual(2);
    expect(deflected).toBeGreaterThanOrEqual(2);
    expect(w.player.hp()).toBe(w.player.maxHp());
    // between shots no landing is held
    if (a.debug().shot === 'none') expect(a.landings().length).toBe(0);
  });
});

describe('re-review (B2 at release, S1 flanks / posts, S2 projectile liveness)', () => {
  const contactsOf = (w: Arena) => {
    const contacts: number[] = [];
    const p = w.player as unknown as { receiveHit(h: { kind: string }, c: unknown): unknown };
    const orig = p.receiveHit.bind(p);
    p.receiveHit = (h, c) => {
      if (h.kind === 'enemyArrow') contacts.push(w.sim.time); // ATTEMPTED contact
      return orig(h, c);
    };
    return contacts;
  };

  it('B2: a sprint toward the archer started on the LOCK frame: contact inside the interval reserved at release; no mate slash admitted within 0.25 s of it', () => {
    const w = arena([archerSpawn(950, at(0, 0, 20), PI), bladeSpawn(951, at(30, 0, 30), 0)], at(0, 0, 0));
    const contacts = contactsOf(w);
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, () => w.input(), () => a.debug().locked);
    expect(a.debug().locked).toBe(true);
    let win: { from: number; to: number } | null = null;
    w.run(2.5, () => w.input(['forward', 'sprint']), () => {
      if (!win && w.releases().length) win = a.landingWindows()[0];
      return contacts.length > 0;
    });
    expect(win).not.toBeNull();
    expect(contacts.length).toBe(1);
    const c = contacts[0];
    console.log(`B2 lock-frame sprint: contact ${c.toFixed(3)} s; reserved at release [${win!.from.toFixed(3)}, ${win!.to.toFixed(3)}]`);
    expect(c).toBeGreaterThanOrEqual(win!.from - 1e-6);
    expect(c).toBeLessThanOrEqual(win!.to + 1e-6);
  });

  it('B2: the release-time widening never overrides a mate: a blade slash admitted just before the old window makes the ARROW wait (abort spacing, no arrow)', () => {
    const w = arena([archerSpawn(952, at(0, 0, 20), PI), bladeSpawn(953, at(30, 0, 30), 0)], at(0, 0, 0), { player: 'stub' });
    w.run(0.1);
    w.archers[0].notice(w.ctx(), { ...w.player.pos }, 'group');
    const a = w.archers[0];
    w.run(3, () => w.input(), () => a.debug().locked);
    const old = a.landingWindows()[0];
    const sq = squadFor(w.sim.physics, 1);
    const slashAt = old.from - 0.3;
    expect(sq.canSlash(953, slashAt)).toBe(true);
    sq.reserveSlash(953, slashAt);
    const spacing0 = a.aborts.spacing;
    // he closes 6 m before the release (a dash): the earliest contact moves well inside the mate's slash spacing
    (w.player as unknown as { pos: Vec3 }).pos = at(0, 0, 6);
    w.run(0.4);
    expect(w.releases().length).toBe(0);
    expect(a.aborts.spacing).toBe(spacing0 + 1);
  });

  it('S1: flicker on a 3.1 m wall-walk over a kill volume: ≤ 3 flank moves in 46 s, then it watches / investigates; never a drop or a hazard', () => {
    const level = flatLevel(
      [solid(box3(-12, 0, 18, 12, 3.1, 19.2))],
      [
        { id: 7970, kind: 'killVolume', box: box3(-14, -2, 13, 14, 0.4, 17.6) },
        { id: 7971, kind: 'killVolume', box: box3(-14, -2, 19.6, 14, 0.4, 24) },
        { id: 7972, kind: 'grass', box: box3(-3, 0, -3, 3, 1.2, 3) },
      ],
    );
    const w = arena([archerSpawn(955, at(0, 3.1, 18.6), PI)], at(0, 0, 0), { level });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    let bad = 0;
    w.run(46, () => {
      const v = a.view();
      return w.input(v.anim === 'bowDraw' && v.animProgress > 0.6 ? ['sneak'] : []);
    }, () => {
      if (a.pos.y < 3.0 || hazardAt(w.sim.physics, a.pos)) bad++;
    });
    console.log(`S1 wall-walk flicker: ${a.flankMoves} flank moves in 46 s (sight aborts ${a.aborts.sight}, arrows ${w.releases().length}); ends ${a.debug().role} / ${a.awareness()}`);
    expect(a.flankMoves).toBeLessThanOrEqual(3);
    expect(bad).toBe(0);
  });

  it('S1: a POSTED archer is within 1 m of its post after every stand-down', () => {
    const w = arena([archerSpawn(957, at(0, 0, 18), PI)], at(0, 0, 0), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6), at(6, 0, 6)]);
    const p = w.player as unknown as { stealth(): unknown; pos: Vec3 };
    const hide = () => (p.stealth = () => ({ sneaking: false, hidden: true, untargetable: true, phased: true, noiseRadius: 0 }));
    const show = () => (p.stealth = () => ({ sneaking: false, hidden: false, untargetable: false, phased: false, noiseRadius: 0 }));
    const dists: number[] = [];
    for (const spot of [at(0, 0, 9), at(14, 0, 12), at(-14, 0, 4)]) {
      show();
      p.pos = { ...spot };
      w.alertAll();
      w.run(4);
      hide();
      w.run(NINJA.trackGrace + NINJA.loseSightTime + NINJA.searchTime + 10, undefined, () => a.awareness() === 'unaware' && a.debug().role === 'guard');
      w.run(0.5);
      dists.push(distXZ(a.pos, at(0, 0, 18)));
    }
    console.log(`S1 posted archer: distance from its post after each stand-down ${dists.map((d) => d.toFixed(2)).join(' / ')} m`);
    for (const d of dists) expect(d).toBeLessThanOrEqual(1);
  });

  it('S2: three archers killed while their arrows fly leave no ShotBook entries', () => {
    const w = arena([archerSpawn(960, at(-4, 0, 20), PI), archerSpawn(961, at(0, 0, 22), PI), archerSpawn(962, at(4, 0, 20), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const book = shotBookFor(squadFor(w.sim.physics, 1));
    let killed = 0;
    w.run(20, () => w.input(), () => {
      for (const a of w.archers) {
        if (!a.alive()) continue;
        if (w.releases(a.id).length > 0) {
          deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 99, knockback: 1 }));
          killed++;
        }
      }
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      return killed === 3;
    });
    expect(killed).toBe(3);
    w.run(2);
    expect(book.arrivals.size).toBe(0);
  });

  it('S2: the jab waits on its LIVE arrow (≤ the reserved end + one step); a player arriving adjacent is still jabbed within 0.9 s', () => {
    // a 2 m pocket (back wall + two side walls) open toward the player: once he stands in its mouth the archer is cornered
    const level = flatLevel([solid(box3(-3, 0, 21.4, 3, 3, 22.4)), solid(box3(1, 0, 17, 2, 3, 21.4)), solid(box3(-2, 0, 17, -1, 3, 21.4))]);
    const w = arena([archerSpawn(965, at(0, 0, 20.4), PI)], at(0, 0, 4), { level, player: 'stub' });
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(4, () => w.input(), () => w.releases().length > 0);
    expect(w.releases().length).toBe(1);
    const arrowId = w.releases()[0].p.projectileId as number;
    let resolved = -1;
    w.sim.events.on('projectileImpact', (e) => {
      if (e.projectileId === arrowId && resolved < 0) resolved = w.sim.time;
    });
    const end = a.landingWindows()[0].to;
    // he steps into the pocket's mouth once the arrow has passed it (it flies on toward where he stood)
    w.run(0.5, () => w.input(), () => {
      const q = w.sim.projectiles.find((x) => x.id === arrowId);
      return !q || q.view().pos.z < 17.5;
    });
    (w.player as unknown as { pos: Vec3 }).pos = at(0, 0, 19.1);
    const t0 = w.sim.time;
    const n0 = w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'slash').length;
    let jabAt = -1;
    let aliveAtJab = false;
    w.run(2, () => w.input(), () => {
      if (jabAt < 0 && w.events('enemyTelegraph', (p) => p.enemyId === a.id && p.kind === 'slash').length > n0) {
        jabAt = w.sim.time;
        aliveAtJab = w.sim.projectiles.some((q) => q.id === arrowId && q.alive());
      }
      return jabAt >= 0;
    });
    console.log(`S2: arrow resolved ${resolved >= 0 ? `${(resolved - t0).toFixed(3)} s` : 'not yet'}, reserved end ${(end - t0).toFixed(3)} s, jab tell ${(jabAt - t0).toFixed(3)} s after the player arrived (arrow alive then: ${aliveAtJab})`);
    expect(jabAt).toBeGreaterThan(0);
    expect(jabAt - t0).toBeLessThanOrEqual(0.9);
    // never while the arrow is alive — unless the reserved interval has ended (+ one step)
    if (aliveAtJab) expect(jabAt).toBeGreaterThan(end + FIXED_DT - 1e-9);
  });
});

describe('posted lookouts keep to their post surface (last re-review)', () => {
  const stairsPlatform = () => {
    const solids = [solid(box3(-4, 0, 14, 4, 3.1, 22)), solid(box3(-5, 0, 3, 5, 4, 3.5))];
    for (let i = 0; i < 10; i++) solids.push(solid(box3(-1, 0, 14 - 0.5 * (i + 1), 1, 3.1 - 0.3 * (i + 1), 14 - 0.5 * i)));
    return flatLevel(solids);
  };

  it('a posted archer on a 3.1 m platform with stairs, the player hidden behind a wall: it never goes below the top − 0.3 m in 60 s; it holds / watches', () => {
    const w = arena([archerSpawn(970, at(0, 3.1, 18), PI)], at(0, 0, 0), { level: stairsPlatform() });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6), at(6, 0, 6)]);
    w.run(0.1);
    w.alertAll();
    let minY = Infinity;
    const roles = new Set<string>();
    w.run(60, () => w.input(), () => {
      minY = Math.min(minY, a.pos.y);
      roles.add(a.debug().role);
    });
    console.log(`posted on the stair platform: min height ${minY.toFixed(2)} m (top 3.1), ${distXZ(a.pos, at(0, 0, 18)).toFixed(2)} m from its post at the end, roles ${[...roles].join(' ')}, ends ${a.debug().role} / ${a.awareness()}`);
    expect(minY).toBeGreaterThanOrEqual(3.1 - 0.3);
  });

  it('retreat with the player climbing onto its platform: it backs to the far edge, jabs when cornered, never jumps off', () => {
    const w = arena([archerSpawn(972, at(0, 3.1, 18), PI)], at(0, 0, 0), { level: stairsPlatform(), player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6), at(6, 0, 6)]);
    w.run(0.1);
    w.alertAll();
    w.run(1);
    const p = w.player as unknown as { pos: Vec3 };
    let minY = Infinity;
    p.pos = at(0, 3.1, 14.6); // he tops the stairs
    w.run(8, () => w.input(), () => {
      minY = Math.min(minY, a.pos.y);
      // he follows it across the platform, 1.2 m short of it
      const d = distXZ(a.pos, p.pos);
      if (d > 1.3) {
        const k = Math.min(0.1, d - 1.2) / d;
        p.pos = { x: p.pos.x + (a.pos.x - p.pos.x) * k, y: 3.1, z: p.pos.z + (a.pos.z - p.pos.z) * k };
      }
    });
    const jabs = w.events('enemyTelegraph', (q) => q.enemyId === a.id && q.kind === 'slash').length;
    console.log(`posted retreat on its platform: min height ${minY.toFixed(2)} m; ended at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}); jabs ${jabs}`);
    expect(minY).toBeGreaterThanOrEqual(3.1 - 0.3);
    expect(jabs).toBeGreaterThanOrEqual(1);
  });

  it.each([
    ['UP', 0.65],
    ['DOWN', -0.65],
  ])('a posted archer next to a 0.65 m riser going %s, patrol points across it: 30 s, never leaves its post surface, never jumps', (_dir, rise) => {
    // its post surface: x < 0.5 at height `base`; across the riser (x ≥ 0.5) the ground is `base + rise`
    const base = rise > 0 ? 0 : 0.65;
    const solids = rise > 0 ? [solid(box3(0.5, 0, -6, 8, 0.65, 30))] : [solid(box3(-8, 0, -6, 0.5, 0.65, 30))];
    const w = arena([archerSpawn(976, at(0, base, 12), 0, { patrol: [at(0, base, 12), at(4, base + rise, 12), at(4, base + rise, 16), at(0, base, 16)] })], at(-30, 0, -30), {
      level: flatLevel(solids),
      player: 'stub',
    });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 30)]);
    let off = 0;
    w.run(30, () => w.input(), () => {
      if (a.view().grounded && Math.abs(a.pos.y - base) > 0.2) off++;
    });
    const jumps = w.events('jump', (p) => p.id === a.id).length;
    console.log(`riser ${rise > 0 ? 'up' : 'down'}: off-surface grounded steps ${off}, jumps ${jumps}, final (${a.pos.x.toFixed(2)}, ${a.pos.y.toFixed(2)}, ${a.pos.z.toFixed(2)})`);
    expect(off).toBe(0);
    expect(jumps).toBe(0);
  });

  it.each([
    ['a separate pad 0.1 m higher, 0.3 m away (a walkable route back)', 3.2, 0.3, true],
    ['a separate pad at the same height, 0.6 m away (no walkable route: archers never jump gaps)', 3.1, 0.6, false],
  ])('pushed onto %s: it is NOT on its post surface there — it walks back if it can, else holds there; never a new post, never a fall', (_name, padY, gap, walkable) => {
    const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2 + gap, 0, 16, 6, padY, 20))]);
    const w = arena([archerSpawn(978, at(1.2, 3.1, 18), PI)], at(-30, 0, -30), { level, player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(0, 0, 4)]);
    w.run(0.3);
    const home = { ...(a as unknown as { post: Vec3 }).post };
    deliverHit(w.ctx(), a, { attackerId: w.player.id, kind: 'sprintSlash', damage: 0, knockback: { x: 9, y: 1, z: 0 }, pos: { ...a.pos }, heavy: false });
    w.run(0.8);
    const pushedOnto = a.pos.x > 2 + gap;
    if (!pushedOnto) a.pos = at(3.2 + gap, padY, 18); // the per-tick guard kept it on the post: put it on the pad as the push would
    w.run(0.2);
    const t0 = w.sim.time;
    let back = -1;
    w.run(15, () => w.input(), () => {
      if (back < 0 && distXZ(a.pos, home) <= 0.25 && Math.abs(a.pos.y - home.y) < 0.2) back = w.sim.time - t0;
      return back >= 0;
    });
    console.log(`pad ${padY} m / gap ${gap} m: pushed onto it by the push: ${pushedOnto}; ${back >= 0 ? `back within 0.25 m of its anchor after ${back.toFixed(2)} s` : `holds on the pad ${distXZ(a.pos, home).toFixed(2)} m from its anchor`}`);
    const post = (a as unknown as { post: Vec3 }).post;
    expect(distXZ(post, home)).toBeLessThan(1e-3); // never adopts a new post
    expect(a.pos.y).toBeGreaterThan(3.0); // never falls into the gap
    if (walkable) expect(back).toBeGreaterThanOrEqual(0);
    else {
      // it is off its post surface: alerted, it shoots from where it holds
      (w.player as unknown as { pos: Vec3 }).pos = at(3.6, 0, 2);
      w.alertAll();
      w.run(6);
      expect(w.releases(a.id).length).toBeGreaterThanOrEqual(1);
    }
  });

  it('a watch-only spawn 2 m above its platform: the anchor is its landing point, and it holds that surface', () => {
    const w = arena([archerSpawn(979, at(0, 5.1, 18), PI)], at(0, 0, 0), { level: flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20))]), player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6)]);
    w.run(1.5);
    const post = (a as unknown as { post: Vec3 }).post;
    expect(post.y).toBeCloseTo(3.1, 1);
    w.alertAll();
    let minY = Infinity;
    w.run(20, () => w.input(), () => {
      minY = Math.min(minY, a.pos.y);
    });
    console.log(`airborne spawn: anchor (${post.x.toFixed(2)}, ${post.y.toFixed(2)}, ${post.z.toFixed(2)}); min height after landing ${minY.toFixed(2)}`);
    expect(minY).toBeGreaterThanOrEqual(2.9);
  });

  it('an L-shaped platform: patrol points round the corner — the full post predicate per step keeps it ≤ 2.5 m from its anchor and connected (30 s); it still turns and shoots (no jab: on the arm it can still back away)', () => {
    // an L: a 6 × 2 m arm along x and a 2 × 6 m arm along z, 3 m up; the anchor 0.25 m from the inside edge
    const level = flatLevel([solid(box3(-1, 0, 14, 5, 3, 16)), solid(box3(-1, 0, 16, 1, 3, 22))]);
    const anchorAt = at(0.75, 3, 16.25 - 0.25 - 0.5);
    const w = arena([archerSpawn(980, anchorAt, PI, { patrol: [at(0.75, 3, 15.5), at(4, 3, 15), at(0, 3, 21)] })], at(10, 0, 2), { level, player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 4)]);
    w.run(0.3);
    const anchor = { ...(a as unknown as { post: Vec3 }).post };
    let maxD = 0;
    w.run(30, () => w.input(), () => {
      if (a.view().grounded) maxD = Math.max(maxD, distXZ(a.pos, anchor));
    });
    // alerted: it turns, shoots
    w.alertAll();
    w.run(6, () => w.input(), () => {
      maxD = Math.max(maxD, distXZ(a.pos, anchor));
    });
    const shots = w.releases(a.id).length;
    // cornered on the arm: a player beside it is jabbed
    (w.player as unknown as { pos: Vec3 }).pos = { x: a.pos.x + 1.0, y: 3, z: a.pos.z };
    w.run(3, () => w.input(), () => {
      maxD = Math.max(maxD, distXZ(a.pos, anchor));
    });
    const jabs = w.events('enemyTelegraph', (q) => q.enemyId === a.id && q.kind === 'slash').length;
    console.log(`L-platform: anchor (${anchor.x.toFixed(2)}, ${anchor.z.toFixed(2)}); max distance from it ${maxD.toFixed(2)} m; arrows ${shots}; jabs ${jabs}`);
    expect(maxD).toBeLessThanOrEqual(2.5 + 0.05);
    expect(shots).toBeGreaterThanOrEqual(1);
  });

  it('three blocked returns never move a posted archer\'s anchor (to 1 mm)', () => {
    // a post-sized block 0.78 m short of home: the walk back is blocked there
    const w = arena([archerSpawn(974, at(0, 0, 18), PI)], at(0, 0, -30), { level: flatLevel([solid(box3(-0.45, 0, 17.55, 0.45, 2, 18.45))]), player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6)]);
    w.run(0.2); // its anchor: the first landing
    const anchor = { ...(a as unknown as { post: Vec3 }).post };
    for (let i = 0; i < 3; i++) {
      a.pos = at(4 + i, 0, 12);
      (a as unknown as { returning: boolean }).returning = true;
      w.run(4);
      const post = (a as unknown as { post: Vec3 }).post;
      expect(Math.abs(post.x - anchor.x)).toBeLessThan(1e-3);
      expect(Math.abs(post.z - anchor.z)).toBeLessThan(1e-3);
    }
  });
});

describe('a posted lookout and distractions', () => {
  /** A thrown projectile's impact near it (what the projectileImpact listener records). */
  const impact = (a: ArcherActor, p: Vec3) => ((a as unknown as { distraction: Vec3 | null }).distraction = { ...p });
  const posted = () => {
    const w = arena([archerSpawn(995, at(0, 0, 18), PI)], at(0, 0, -40), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6)]);
    w.run(0.3);
    return { w, a };
  };

  it('looks at an IMPACT for ARCHER.distractDwell without walking; a second one restarts the dwell once, a third does not; then a full scan before the next', () => {
    const { w, a } = posted();
    const home = { ...a.pos };
    const dwell = ARCHER.distractDwell;
    impact(a, at(6, 0, 12));
    w.step();
    expect(a.awareness()).toBe('suspicious');
    w.run(2);
    impact(a, at(-6, 0, 12)); // restarts the dwell (once)
    w.run(2);
    impact(a, at(6, 0, 12)); // ignored: the dwell restarted already
    w.run(dwell - 2 - 0.2);
    expect(a.awareness()).toBe('suspicious'); // still in the restarted dwell (2 + dwell after the first)
    w.run(0.5);
    expect(a.awareness()).toBe('unaware');
    expect(distXZ(a.pos, home)).toBeLessThan(0.3); // never walked
    impact(a, at(6, 0, 12)); // inside the following full scan sweep: ignored
    w.step();
    expect(a.awareness()).toBe('unaware');
  });

  it('B1: optimal throwing for 60 s (an impact every step it could matter, incl. the expiry frame): turned away at most 2 × distractDwell + one frame at a time, then at least one full scan', () => {
    const { w, a } = posted();
    const runs: { start: number; end: number }[] = [];
    let cur = -1;
    w.run(60, () => {
      impact(a, at(6, 0, 12)); // every step
      return w.input();
    }, () => {
      const inDwell = a.awareness() === 'suspicious';
      if (inDwell && cur < 0) cur = w.sim.time;
      if (!inDwell && cur >= 0) {
        runs.push({ start: cur, end: w.sim.time });
        cur = -1;
      }
    });
    if (cur >= 0) runs.push({ start: cur, end: w.sim.time });
    const longest = Math.max(...runs.map((r) => r.end - r.start));
    const gaps = runs.slice(1).map((r, i) => r.start - runs[i].end);
    console.log(`B1 optimal throwing: ${runs.length} dwells, longest ${longest.toFixed(2)} s, shortest gap ${gaps.length ? Math.min(...gaps).toFixed(2) : '—'} s (scan cycle ${a.scanCycle().toFixed(1)} s)`);
    expect(longest).toBeLessThanOrEqual(2 * ARCHER.distractDwell + FIXED_DT + 1e-6);
    for (const g of gaps) expect(g).toBeGreaterThanOrEqual(a.scanCycle() - FIXED_DT - 1e-6);
  });

  /** Seconds of SCAN actually performed (unaware at its post, scanning) — the lookout's own scan clock. */
  const scanClock = (a: ArcherActor) => (a as unknown as { watchT: number }).watchT;

  it("B1': sustained sprint noise for 60 s (behind a wall, every step): one bounded look per episode, then a full scan — turned toward the noise ≤ 25 % of the time", () => {
    const { w, a } = posted();
    let looking = 0;
    w.run(60, () => {
      a.notice(w.ctx(), at(8, 0, 12), 'noise'); // footsteps / sprint every step
      return w.input();
    }, () => {
      if (a.awareness() === 'suspicious') looking += FIXED_DT;
    });
    console.log(`B1' sprint noise: turned toward it ${looking.toFixed(2)} of 60 s (${((100 * looking) / 60).toFixed(1)} %)`);
    expect(looking).toBeLessThanOrEqual(0.25 * 60);
    expect((a as unknown as { distractUntil: number }).distractUntil <= w.sim.time + ARCHER_AI.noiseLook).toBe(true); // never an impact-length dwell
  });

  it("B1': mixed — after an impact dwell, sprint noise cannot overwrite it and a second impact is refused until a FULL scan has been performed", () => {
    const { w, a } = posted();
    const starts: { t: number; scan: number }[] = [];
    const ends: { t: number; scan: number }[] = [];
    let was = false;
    w.run(60, () => {
      a.notice(w.ctx(), at(8, 0, 12), 'noise'); // sprint noise every step
      impact(a, at(-6, 0, 12)); // and an impact every step
      return w.input();
    }, () => {
      const imp = (a as unknown as { lookKind: string }).lookKind === 'impact' && a.awareness() === 'suspicious';
      if (imp && !was) starts.push({ t: w.sim.time, scan: scanClock(a) });
      if (!imp && was) ends.push({ t: w.sim.time, scan: scanClock(a) });
      was = imp;
      // the impact target is never replaced by the sprint noise while the impact look runs
      if (imp) expect(distXZ((a as unknown as { stim: Vec3 }).stim, at(-6, 0, 12))).toBeLessThan(1e-6);
    });
    const scanned = starts.slice(1).map((s0, i) => s0.scan - ends[i].scan);
    console.log(`B1' mixed: ${starts.length} impact looks; scan performed between them ${scanned.map((x) => x.toFixed(2)).join(' / ')} s (cycle ${a.scanCycle().toFixed(1)} s)`);
    expect(starts.length).toBeGreaterThanOrEqual(1);
    for (const x of scanned) expect(x).toBeGreaterThanOrEqual(a.scanCycle() - FIXED_DT - 1e-6);
  });
});

describe('posted lookouts that cannot get home, sit or patrol: the scan clock still runs', () => {
  const impact = (a: ArcherActor, p: Vec3) => ((a as unknown as { distraction: Vec3 | null }).distraction = { ...p });
  const owed = (a: ArcherActor) => (a as unknown as { scanOwed: number }).scanOwed;
  const inImpactLook = (a: ArcherActor) => a.awareness() === 'suspicious' && (a as unknown as { lookKind: string }).lookKind === 'impact';

  it('on a pad it cannot walk back from (0.6 m gap): it scans where it holds (anchor unchanged), and a second impact is accepted after one real scan', () => {
    const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2.6, 0, 16, 6, 3.1, 20))]);
    const w = arena([archerSpawn(1001, at(1.2, 3.1, 18), PI)], at(-30, 0, -30), { level, player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(0, 0, 4)]);
    w.run(0.3);
    const home = { ...(a as unknown as { post: Vec3 }).post };
    a.pos = at(3.8, 3.1, 18); // on the pad (as a push would leave it)
    w.run(0.3);
    impact(a, at(4, 3.1, 14));
    w.step();
    expect(inImpactLook(a)).toBe(true);
    // the look ends; it tries to go home, stalls, scans where it holds
    let accepted = -1;
    const t0 = w.sim.time;
    w.run(40, () => {
      impact(a, at(4, 3.1, 14)); // an impact every step
      return w.input();
    }, () => {
      if (accepted < 0 && w.sim.time - t0 > ARCHER.distractDwell + 0.5 && inImpactLook(a)) accepted = w.sim.time - t0;
      return accepted >= 0;
    });
    const post = (a as unknown as { post: Vec3 }).post;
    console.log(`pad 0.6 m: second impact accepted ${accepted.toFixed(2)} s after the first (dwell ${ARCHER.distractDwell} s + scan ${a.scanCycle()} s); anchor moved ${distXZ(post, home).toFixed(3)} m; held ${distXZ(a.pos, home).toFixed(2)} m from it`);
    expect(accepted).toBeGreaterThan(0);
    expect(accepted).toBeLessThan(ARCHER.distractDwell + a.scanCycle() + ARCHER_AI.returnStall + 1);
    expect(distXZ(post, home)).toBeLessThan(1e-3);
  });

  it('a SITTING lookout with watch points scans (turns in place) and pays its scan clock down', () => {
    const w = arena([archerSpawn(1002, at(0, 0, 18), PI, { rest: 'sit' })], at(0, 0, -40), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6)]);
    w.run(0.3);
    impact(a, at(6, 0, 12));
    w.step();
    w.run(ARCHER.distractDwell + 1);
    const o0 = owed(a);
    const yaws: number[] = [];
    w.run(a.scanCycle(), undefined, () => {
      yaws.push(a.yaw);
    });
    console.log(`sitting lookout: owed ${o0.toFixed(1)} → ${owed(a).toFixed(1)} s; yaw span ${(Math.max(...yaws) - Math.min(...yaws)).toFixed(2)} rad`);
    expect(o0).toBeGreaterThan(5);
    expect(owed(a)).toBeLessThan(0.5);
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(0.5);
  });

  it('a PATROLLING lookout with watch points pays its scan clock down as it walks', () => {
    const w = arena([archerSpawn(1003, at(0, 0, 18), PI, { patrol: [at(-4, 0, 18), at(4, 0, 18)] })], at(0, 0, -40), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(-6, 0, 6)]);
    w.run(0.3);
    impact(a, at(6, 0, 12));
    w.step();
    w.run(ARCHER.distractDwell + 1);
    const o0 = owed(a);
    w.run(a.scanCycle() + 2);
    console.log(`patrolling lookout: owed ${o0.toFixed(1)} → ${owed(a).toFixed(1)} s`);
    expect(o0).toBeGreaterThan(5);
    expect(owed(a)).toBeLessThan(0.5);
  });
});

describe('lookout blind spots: a displaced lookout faces its lane; a patrolling lookout keeps its turnaround check', () => {
  const yawTo = (a: Vec3, b: Vec3) => Math.atan2(b.x - a.x, b.z - a.z);
  const fwd = (y: number, d: number): Vec3 => ({ x: Math.sin(y) * d, y: 0, z: Math.cos(y) * d });
  const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const setScanT = (a: ArcherActor, t: number) => ((a as unknown as { watchT: number }).watchT = t);

  it('scanYaw aims LIVE from where it stands at every range (no threshold, no snap); within 0.15 m a point keeps its last valid bearing; with none ever it HOLDS its current yaw', () => {
    const w = arena([archerSpawn(1011, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    const P = at(0.65, 0, -1.6);
    a.setWatch([P]);
    setScanT(a, a.lookout.postDwell + 0.1);
    a.pos = at(1.22, 0, 0);
    expect(angle(a.scanYaw()!, yawTo(a.pos, P))).toBeLessThan(1e-6);
    a.pos = at(0.9, 0, -0.4); // 1.24 m from P: live too
    expect(angle(a.scanYaw()!, yawTo(a.pos, P))).toBeLessThan(1e-6);
    // sweeping the lookout across the old 1.5 m threshold: the facing changes smoothly (no snap)
    let prev: number | null = null;
    let jump = 0;
    for (let d = 1.3; d <= 1.7 + 1e-9; d += 0.01) {
      a.pos = at(P.x + d, 0, P.z);
      const y = a.scanYaw()!;
      if (prev !== null) jump = Math.max(jump, angle(y, prev));
      prev = y;
    }
    expect(jump).toBeLessThan((1 * PI) / 180);
    // close lane 5: within 0.15 m a point keeps its LAST VALID bearing (never drops out, never jumps)
    a.pos = at(P.x + 0.2, 0, P.z);
    const lastValid = a.scanYaw()!;
    a.pos = at(P.x + 0.05, 0, P.z);
    a.yaw = -PI / 2;
    expect(angle(a.scanYaw()!, lastValid)).toBeLessThan(1e-6);
    // no valid bearing ever (a fresh watch list read from on top of its point): it HOLDS the yaw it has now
    a.setWatch([P]);
    a.pos = at(P.x, 0, P.z); // exactly on it
    a.yaw = 0.3;
    expect(angle(a.scanYaw(a.lookout.postDwell + 0.1)!, 0.3)).toBeLessThan(1e-6);
  });

  // close lane 2 ---------------------------------------------------------------------------------------------------
  /** The parent's (c1d08aa) heading: bearing to the cluster's spatial centroid (its authored yaw within 1.5 m). */
  const parentYaw = (a: ArcherActor, t: number): number | null => {
    const dirs = a.scanDirections();
    const L = a.lookout;
    const cycle = L.postDwell + L.watchDwell * dirs.length;
    const u = ((t % cycle) + cycle) % cycle;
    if (u < L.postDwell) return null;
    const i = Math.min(dirs.length - 1, Math.floor((u - L.postDwell) / L.watchDwell));
    const pts = (a as unknown as { watchPts: Vec3[][] }).watchPts[i];
    const c = { x: pts.reduce((s2, q) => s2 + q.x, 0) / pts.length, y: 0, z: pts.reduce((s2, q) => s2 + q.z, 0) / pts.length };
    return Math.hypot(c.x - a.pos.x, c.z - a.pos.z) < 1.5 ? dirs[i] : yawTo(a.pos, c);
  };
  const usable = ((50 - 10) * PI) / 180;
  /** Over one scan cycle at 60 Hz: the smallest off-axis angle each watch point gets (≤ usable ⇒ inside the cone). */
  const bestOffAxis = (a: ArcherActor, pts: Vec3[]) => {
    const L = a.lookout;
    const cycle = L.postDwell + L.watchDwell * a.scanDirections().length;
    const best = pts.map(() => Infinity);
    for (let t = 0; t < cycle; t += 1 / 60) {
      const y = a.scanYaw(t);
      if (y === null) continue;
      pts.forEach((q, k) => {
        if (Math.hypot(q.x - a.pos.x, q.z - a.pos.z) < 0.15) return (best[k] = 0);
        best[k] = Math.min(best[k], angle(y, yawTo(a.pos, q)));
      });
    }
    return best;
  };

  it('close lane 2 (fixture A): post (0, 0), lookout at (0, 1.2), points (0, 2.2), (0, 2.35), (0.69, 1.33) — one group, clamped: every point inside the usable cone', () => {
    const w = arena([archerSpawn(1021, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    const pts = [at(0, 0, 2.2), at(0, 0, 2.35), at(0.69, 0, 1.33)];
    a.setWatch(pts);
    a.pos = at(0, 0, 1.2);
    const best = bestOffAxis(a, pts);
    const y = a.scanYaw(a.lookout.postDwell + 0.1)!;
    console.log(`close lane 2 A: heading ${((y * 180) / PI).toFixed(2)}°; worst point ${((Math.max(...best) * 180) / PI).toFixed(2)}° off-axis (usable 40°)`);
    expect(Math.max(...best)).toBeLessThanOrEqual(usable + 1e-9);
  });

  it('close lane 2 (fixture B): an UNDISPLACED lookout aims exactly as its parent — points 2 m / 0° and 20 m / 30°: the heading stays 27.37°, a player at 4 m / 70° is seen', () => {
    const w = arena([archerSpawn(1022, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    w.run(0.3);
    a.setWatch([fwd(0, 2), fwd((30 * PI) / 180, 20)]);
    const y = a.scanYaw(a.lookout.postDwell + 0.1)!;
    expect(angle(y, parentYaw(a, a.lookout.postDwell + 0.1)!)).toBeLessThan(1e-9);
    (w.player as { pos: Vec3 }).pos = fwd((70 * PI) / 180, 4);
    let t = -1;
    const t0 = w.sim.time;
    w.run(a.scanCycle() + 1, undefined, () => {
      if (a.awareness() !== 'unaware') t = w.sim.time - t0;
      return t >= 0;
    });
    console.log(`close lane 2 B: heading ${((y * 180) / PI).toFixed(2)}° (parent 27.37°); the player at 4 m / 70° noticed after ${t.toFixed(2)} s (frame ${Math.round(t * 60)})`);
    expect((y * 180) / PI).toBeCloseTo(27.37, 1);
    expect(t).toBeGreaterThanOrEqual(0);
  });

  const shapes: [string, (o: Vec3) => Vec3[]][] = [
    ['single point', (o) => [at(o.x + 0, 0, o.z + 6)]],
    ['equal range', (o) => [at(o.x + 6 * Math.sin(-0.2), 0, o.z + 6 * Math.cos(-0.2)), at(o.x + 6 * Math.sin(0.2), 0, o.z + 6 * Math.cos(0.2))]],
    ['unequal range', (o) => [fwd(0, 2), fwd((30 * PI) / 180, 20)].map((q) => at(o.x + q.x, 0, o.z + q.z))],
  ];

  it('close lane 2: at its post the 60 s heading trace equals the parent (c1d08aa) to within 0.1° for single-point, equal-range and unequal-range clusters', () => {
    const rows: string[] = [];
    for (const [name, mk] of shapes) {
      const w = arena([archerSpawn(1023, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
      const a = w.archers[0];
      a.setWatch(mk(at(0, 0, 0)));
      a.pos = at(0, 0, 0);
      let worst = 0;
      for (let f = 0; f < 3600; f++) {
        const t = f / 60;
        const mine = a.scanYaw(t);
        const par = parentYaw(a, t);
        if (mine === null || par === null) expect(mine).toBe(par);
        else worst = Math.max(worst, angle(mine, par));
      }
      rows.push(`${name} ${((worst * 180) / PI).toFixed(4)}°`);
      expect(worst).toBeLessThanOrEqual((0.1 * PI) / 180);
    }
    console.log(`close lane 2: undisplaced vs parent, worst heading difference: ${rows.join(' · ')}`);
  });

  it('close lane 2: 72 displaced cases (8 directions × 0.5 / 1.2 / 2.4 m × the three cluster shapes): every watch point inside the usable cone within one cycle', () => {
    let worst = 0;
    let misses = 0;
    for (const [, mk] of shapes)
      for (let k = 0; k < 8; k++)
        for (const d of [0.5, 1.2, 2.4]) {
          const w = arena([archerSpawn(1024, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
          const a = w.archers[0];
          const pts = mk(at(0, 0, 0));
          a.setWatch(pts);
          a.pos = fwd((k * PI) / 4, d);
          const best = Math.max(...bestOffAxis(a, pts));
          worst = Math.max(worst, best);
          if (best > usable + 1e-9) misses++;
        }
    console.log(`close lane 2: 72 displaced cases — misses ${misses}, worst point ${((worst * 180) / PI).toFixed(2)}° off-axis (usable 40°)`);
    expect(misses).toBe(0);
  });

  it('close lane 3: no distance threshold on the centroid — the reviewer\'s sweep across 0.15 m: the heading moves < 1° for a 0.1 mm step; and the heading is continuous', () => {
    const w = arena([archerSpawn(1026, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    const L0 = at(0, 0, 1.2);
    const pts = [...[0.151, 0.152, 0.153, 0.154].map((d) => at(L0.x, 0, L0.z + d)), at(L0.x + 0.153 * Math.sin((50 * PI) / 180), 0, L0.z + 0.153 * Math.cos((50 * PI) / 180))];
    a.setWatch(pts);
    const t = a.lookout.postDwell + 0.1;
    // the reviewer's 0.1 mm move (z 1.1934622 → 1.1935622) and a fine sweep round it
    let jump = 0;
    let prev: number | null = null;
    for (let z = 1.1924622; z <= 1.1945622 + 1e-12; z += 0.00001) {
      a.pos = at(0, 0, z);
      const y = a.scanYaw(t)!;
      if (prev !== null) jump = Math.max(jump, angle(y, prev));
      prev = y;
    }
    a.pos = at(0, 0, 1.1934622);
    const y0 = a.scanYaw(t)!;
    a.pos = at(0, 0, 1.1935622);
    const y1 = a.scanYaw(t)!;
    console.log(`close lane 3: z 1.1934622 → 1.1935622 heading ${((y0 * 180) / PI).toFixed(3)}° → ${((y1 * 180) / PI).toFixed(3)}°; largest step over the sweep ${((jump * 180) / PI).toFixed(4)}° per 0.01 mm`);
    expect(angle(y0, y1)).toBeLessThan(PI / 180);
    expect(jump).toBeLessThan(PI / 180);
  });

  // close lane 4 ---------------------------------------------------------------------------------------------------
  it("close lane 4 (the reviewer's 0.1 mm case): grouping is decided once per dwell — a nudge that brings a point within 0.15 m keeps it in its group; a player 3 m ahead stays in the cone", () => {
    const w = arena([archerSpawn(1028, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    const L = at(0, 0, 1.2);
    a.setWatch([at(L.x, 0, L.z + 0.15), at(L.x + 0.17 * Math.sin((70 * PI) / 180), 0, L.z + 0.17 * Math.cos((70 * PI) / 180))]);
    const t = a.lookout.postDwell + 0.1;
    a.pos = at(L.x, 0, L.z - 0.00005); // the first point 0.15005 m away: valid when the dwell's groups are decided
    const h0 = a.scanYaw(t)!;
    a.pos = at(L.x, 0, L.z + 0.00005); // 0.1 mm toward it: now within 0.15 m
    const h1 = a.scanYaw(t)!;
    const ahead = yawTo(a.pos, at(L.x, 0, L.z + 3));
    console.log(`close lane 4: heading ${((h0 * 180) / PI).toFixed(2)}° → ${((h1 * 180) / PI).toFixed(2)}° after the 0.1 mm nudge; the player 3 m ahead ${((angle(h1, ahead) * 180) / PI).toFixed(2)}° off-axis (cone 50°)`);
    expect(angle(h0, h1)).toBeLessThan(PI / 180);
    expect(angle(h1, ahead)).toBeLessThan((50 * PI) / 180);
    // the next dwell regroups from scratch where it stands (that point is now out of its group)
    const next = a.scanYaw(t + a.scanCycle())!;
    expect(Number.isFinite(next)).toBe(true);
  });

  it('close lane 4: a rear nudge of 4 mm during the dwell (real sim) — the lookout sees a player on the approach at least as much as without it, and turns suspicious', () => {
    const run = (nudge: boolean) => {
      const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2.6, 0, 16, 6, 3.1, 20))]);
      const w = arena([archerSpawn(1029, at(1.2, 3.1, 18), PI)], at(-30, 0, -40), { level, player: 'stub' });
      const a = w.archers[0];
      w.run(0.3);
      a.pos = at(3.8, 3.1, 18);
      (a as unknown as { returning: boolean }).returning = true;
      w.run(4); // stranded on the pad's near edge (≈ 1.22 m east of its anchor)
      const L = { ...a.pos };
      a.setWatch([at(L.x, 3.1, L.z + 0.152), at(L.x + 0.17 * Math.sin((70 * PI) / 180), 3.1, L.z + 0.17 * Math.cos((70 * PI) / 180))]);
      setScanT(a, a.lookout.postDwell + 0.05);
      w.run(0.6); // into the dwell, turned toward the lane
      if (nudge) a.pos = at(L.x, L.y, L.z + 0.00408); // a rear nudge: 4.08 mm toward the first point (now 0.148 m away)
      (w.player as { pos: Vec3 }).pos = at(L.x - 0.5, 0, L.z + 6); // on the approach, ahead of it
      let sight = 0;
      w.run(2, undefined, () => {
        if (angle(a.yaw, yawTo(a.pos, w.player.pos)) <= (50 * PI) / 180) sight++;
      });
      return { sight, aware: a.awareness() };
    };
    const plain = run(false);
    const nudged = run(true);
    console.log(`close lane 4 nudge: without ${plain.sight} sight frames (${plain.aware}); with the 4 mm nudge ${nudged.sight} (${nudged.aware})`);
    expect(nudged.sight).toBeGreaterThanOrEqual(plain.sight);
    expect(nudged.aware).not.toBe('unaware');
  });

  it('close lane 4: a 0.6 m shove regroups at once (as a fresh lookout would there) and every watch point is still covered within one cycle', () => {
    const pts = [fwd(0, 2), fwd((30 * PI) / 180, 20), at(0.69, 0, 1.33)];
    const mk = () => {
      const w = arena([archerSpawn(1030, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
      const a = w.archers[0];
      a.setWatch(pts);
      return a;
    };
    const a = mk();
    const t = a.lookout.postDwell + 0.1;
    a.pos = at(0, 0, 0);
    a.scanYaw(t); // groups frozen here
    a.pos = at(0.6, 0, 0); // shoved 0.6 m
    const shoved = a.scanYaw(t)!;
    const fresh = mk();
    fresh.pos = at(0.6, 0, 0);
    expect(angle(shoved, fresh.scanYaw(t)!)).toBeLessThan(1e-9);
    const best = bestOffAxis(a, pts);
    console.log(`close lane 4 shove: heading = a fresh lookout's there; worst point ${((Math.max(...best) * 180) / PI).toFixed(2)}° off-axis over a cycle`);
    expect(Math.max(...best)).toBeLessThanOrEqual(usable + 1e-9);
  });

  // close lane 5 ---------------------------------------------------------------------------------------------------
  type Grp = { pts: Vec3[] };
  type Frz = { groups: Grp[]; from: number };
  const guts5 = (a: ArcherActor) =>
    a as unknown as { watchT: number; seen: boolean; returning: boolean; frozenScan: (Frz & { at: Vec3 }) | null; shareIndex(f: Frz, local: number): number; lastBearing: Map<Vec3, number> };
  /** The active group at scan time t (after scanYaw(t) has run): its members' valid bearings, and the worst off-axis one. */
  const worstMember = (a: ArcherActor, t: number, heading: number) => {
    const g5 = guts5(a);
    const f = g5.frozenScan;
    if (!f || !f.groups.length) return 0;
    const L5 = a.lookout;
    const n = a.scanDirections().length;
    const cycle = L5.postDwell + L5.watchDwell * n;
    const u = ((t % cycle) + cycle) % cycle;
    const i = Math.min(n - 1, Math.floor((u - L5.postDwell) / L5.watchDwell));
    const local = u - L5.postDwell - i * L5.watchDwell;
    const grp = f.groups[g5.shareIndex(f, local)];
    let worst = 0;
    for (const q of grp.pts) {
      const b = Math.hypot(q.x - a.pos.x, q.z - a.pos.z) >= 0.15 ? yawTo(a.pos, q) : g5.lastBearing.get(q);
      if (b === undefined) continue;
      worst = Math.max(worst, angle(heading, b));
    }
    return worst;
  };
  const pt5 = (f: Vec3, b: number, r: number) => at(f.x + r * Math.sin((b * PI) / 180), f.y, f.z + r * Math.cos((b * PI) / 180));
  const L5 = at(0, 0, 1.2);
  const drift5 = [pt5(L5, 0, 0.2), pt5(L5, 70, 0.7)];

  it("close lane 5: the reviewer's mid-dwell 0.30 m and 0.49 m pushes along 33° — every member stays inside 40° of the heading, and a stationary player on the first lane is seen within one group share", () => {
    const rows: string[] = [];
    for (const d of [0.3, 0.49]) {
      const w = arena([archerSpawn(1661, at(0, 0, 0), PI, { watch: drift5 })], at(0, 0, -65), { player: 'stub' });
      Object.assign(w.player, { noBodyContact: true });
      const a = w.archers[0];
      w.run(0.1);
      a.pos = { ...L5 };
      const g5 = guts5(a);
      g5.watchT = 6.01;
      a.scanYaw();
      const displaced = pt5(L5, 33, d);
      a.pos = { ...displaced };
      const h = a.scanYaw()!;
      const worst = worstMember(a, g5.watchT, h);
      const first = yawTo(a.pos, drift5[0]);
      (w.player as { pos: Vec3 }).pos = pt5(displaced, (first * 180) / PI, 3);
      const share = a.lookout.watchDwell / Math.max(1, g5.frozenScan!.groups.length);
      let seenAt = -1;
      const t0 = w.sim.time;
      w.run(share + 0.5, undefined, () => {
        if (seenAt < 0 && g5.seen) seenAt = w.sim.time - t0;
        return seenAt >= 0;
      });
      // control: a fresh lookout standing there (the reviewer's ≈ 6.1 s)
      const v = arena([archerSpawn(1661, at(0, 0, 0), PI, { watch: drift5 })], at(0, 0, -65), { player: 'stub' });
      Object.assign(v.player, { noBodyContact: true });
      const b = v.archers[0];
      v.run(0.1);
      b.pos = { ...displaced };
      guts5(b).watchT = 6.01;
      (v.player as { pos: Vec3 }).pos = { ...w.player.pos };
      let fresh = -1;
      const f0 = v.sim.time;
      v.run(18, undefined, () => {
        if (fresh < 0 && guts5(b).seen) fresh = v.sim.time - f0;
        return fresh >= 0;
      });
      rows.push(`${d} m: heading ${((h * 180) / PI).toFixed(1)}°, worst member ${((worst * 180) / PI).toFixed(1)}° off-axis, ${g5.frozenScan!.groups.length} group(s); the player on the first lane seen after ${seenAt.toFixed(2)} s (one share ${share.toFixed(1)} s; a fresh lookout there ${fresh.toFixed(2)} s)`);
      expect(worst).toBeLessThanOrEqual(usable + 1e-9);
      expect(seenAt).toBeGreaterThanOrEqual(0);
      // within one group share (+ the turn to it and the notice), and never later than a fresh lookout standing there
      expect(seenAt).toBeLessThanOrEqual(share + 0.5);
      expect(seenAt).toBeLessThanOrEqual(fresh + 0.25);
    }
    console.log(`close lane 5 pushes:\n  ${rows.join('\n  ')}`);
  });

  it("close lane 5: the reviewer's rear sneak contact — the real player leaning in from behind along 33°: the watched point never leaves the cone; sight frames ≥ the same route stopped short of contact", () => {
    const P5 = at(0, 0, 1.4);
    const Q5 = at(0.7 * Math.sin((70 * PI) / 180), 0, 1.2 + 0.7 * Math.cos((70 * PI) / 180));
    const run = (contact: boolean) => {
      const w = arena([archerSpawn(1661, at(0, 0, 0), PI, { watch: [P5, Q5] })], at(0, 0, -65));
      const a = w.archers[0];
      w.run(0.1);
      a.pos = { ...L5 };
      const g5 = guts5(a);
      g5.watchT = 6.1;
      w.run(2);
      const mv = (33 * PI) / 180;
      Object.assign(w.player.pos, at(-0.71 * Math.sin(mv), 0, L5.z - 0.71 * Math.cos(mv)));
      w.setCamera(mv);
      let seen = 0;
      let worst = 0;
      let moved = 0;
      for (let f = 0; f < 180; f++) {
        const gap = Math.hypot(a.pos.x - w.player.pos.x, a.pos.z - w.player.pos.z);
        w.step(contact || gap > 0.9 ? w.input(['forward', 'sneak']) : w.input());
        if (g5.seen) seen++;
        worst = Math.max(worst, angle(a.yaw, yawTo(a.pos, P5)));
        moved = Math.max(moved, Math.hypot(a.pos.x - L5.x, a.pos.z - L5.z));
      }
      w.run(0.7);
      return { seen, worst, moved, aware: a.awareness() };
    };
    const short = run(false);
    const contact = run(true);
    console.log(`close lane 5 sneak contact: stopped short ${short.seen} sight frames (${short.aware}); with contact (pushed ${(contact.moved * 100).toFixed(1)} cm) ${contact.seen} (${contact.aware}); the watched point at most ${((contact.worst * 180) / PI).toFixed(1)}° off its body yaw`);
    expect(contact.seen).toBeGreaterThanOrEqual(short.seen);
    expect(contact.worst).toBeLessThanOrEqual((50 * PI) / 180);
  });

  it('close lane 5: the coverage invariant — every frame of a dwell, every member with a bearing within 40° of the heading — over the 72 + 120 placements and 60 s of seeded random sub-0.5 m nudges', () => {
    const shapes5: Vec3[][] = [[fwd(0, 6)], [fwd(-0.2, 6), fwd(0.2, 6)], [fwd(0, 2), fwd((30 * PI) / 180, 20)], [at(0, 0, 2.2), at(0, 0, 2.35), at(0.69, 0, 1.33)], drift5];
    let worst = 0;
    let frames = 0;
    let cases = 0;
    for (const pts of shapes5)
      for (const r of [0.5, 1.2, 2.4])
        for (let k = 0; k < 8; k++) {
          const w = arena([archerSpawn(1662, at(0, 0, 0), 0, { watch: pts })], at(0, 0, -65), { player: 'stub' });
          const a = w.archers[0];
          a.pos = fwd((k * PI) / 4, r);
          cases++;
          const cyc = a.scanCycle();
          for (let t = 0; t < cyc; t += 1 / 60) {
            const y = a.scanYaw(t);
            if (y === null) continue;
            frames++;
            worst = Math.max(worst, worstMember(a, t, y));
          }
        }
    // 60 s in the sim with a random nudge (< 0.5 m) every second
    let rng = 12345;
    const rand = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const w = arena([archerSpawn(1663, at(0, 0, 0), 0, { watch: drift5.concat([fwd(0.4, 6)]) })], at(0, 0, -65), { player: 'stub' });
    const a = w.archers[0];
    const g5 = guts5(a);
    let worstSim = 0;
    for (let f = 0; f < 3600; f++) {
      if (f % 60 === 30) {
        const ang = rand() * 2 * PI;
        const d = rand() * 0.49;
        a.pos = at(a.pos.x + Math.sin(ang) * d, a.pos.y, a.pos.z + Math.cos(ang) * d);
      }
      w.step();
      const y = a.scanYaw(g5.watchT);
      if (y === null || g5.returning) continue;
      worstSim = Math.max(worstSim, worstMember(a, g5.watchT, y));
    }
    console.log(`close lane 5 invariant: ${cases} placements, ${frames} dwell frames — worst member ${((worst * 180) / PI).toFixed(2)}° off the heading; 60 s of random nudges — worst ${((worstSim * 180) / PI).toFixed(2)}° (usable 40°)`);
    expect(cases).toBe(120);
    expect(worst).toBeLessThanOrEqual(usable + 1e-9);
    expect(worstSim).toBeLessThanOrEqual(usable + 1e-9);
  });

  it('close lane 5: a walk home drops the dwell\'s groups — the first resumed scan aims as a fresh lookout would there', () => {
    const pts = [at(0.31, 0, 0.28), at(0.4, 0, 0.55)];
    const w = arena([archerSpawn(1664, at(0, 0, 0), PI, { watch: pts })], at(0, 0, -65), { player: 'stub' });
    w.player.stealth = () => ({ hidden: true, untargetable: true, phased: true, noiseRadius: 0, sneaking: false });
    const a = w.archers[0];
    const g5 = guts5(a);
    g5.watchT = 6.1;
    w.step();
    const before = g5.frozenScan;
    for (const dx of [9, -9, 9, -9]) {
      deliverHit(w.ctx(), a, { attackerId: w.player.id, kind: 'sprintSlash', damage: 0, knockback: at(dx, 1, 0), pos: { ...a.pos }, heavy: false });
      w.run(14 / 60);
    }
    let resumed: { at: Vec3; mine: number; fresh: number } | null = null;
    let returned = false;
    for (let i = 0; i < 1800 && !resumed; i++) {
      w.step();
      if (g5.returning) returned = true;
      if (returned && !g5.returning && a.awareness() === 'unaware') {
        const y = a.scanYaw(g5.watchT);
        if (y === null) continue;
        const v = arena([archerSpawn(1665, at(0, 0, 0), PI, { watch: pts })], at(0, 0, -65), { player: 'stub' }).archers[0];
        v.pos = { ...a.pos };
        resumed = { at: { ...a.pos }, mine: y, fresh: v.scanYaw(g5.watchT)! };
      }
    }
    console.log(`close lane 5 return: walked home ${returned}; first resumed scan at (${resumed?.at.x.toFixed(3)}, ${resumed?.at.z.toFixed(3)}): ${((resumed!.mine * 180) / PI).toFixed(2)}° vs a fresh lookout ${((resumed!.fresh * 180) / PI).toFixed(2)}°; pre-hit cache reused ${g5.frozenScan === before}`);
    expect(returned).toBe(true);
    expect(resumed).not.toBeNull();
    expect(g5.frozenScan).not.toBe(before);
    expect(angle(resumed!.mine, resumed!.fresh)).toBeLessThan(1e-6);
  });

  it('close lane 2: setWatch drops the previous list\'s facing — a new list is aimed from scratch', () => {
    const w = arena([archerSpawn(1025, at(0, 0, 0), 0)], at(0, 0, -60), { player: 'stub' });
    const a = w.archers[0];
    a.setWatch([at(6, 0, 0)]);
    expect(angle(a.scanYaw(a.lookout.postDwell + 0.1)!, PI / 2)).toBeLessThan(1e-6);
    a.setWatch([at(-6, 0, 0)]);
    expect(angle(a.scanYaw(a.lookout.postDwell + 0.1)!, -PI / 2)).toBeLessThan(1e-6);
  });

  it('the close lane: a watch point 0.65 m east of the anchor, the lookout stranded 1.22 m east — it faces WEST and sees a player there', () => {
    const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2.6, 0, 16, 6, 3.1, 20))]);
    const w = arena([archerSpawn(1013, at(1.2, 3.1, 18), PI)], at(-30, 0, -40), { level, player: 'stub' });
    const a = w.archers[0];
    w.run(0.3);
    a.pos = at(3.8, 3.1, 18);
    (a as unknown as { returning: boolean }).returning = true;
    w.run(4); // it walks to the pad's near edge, stalls and holds there (≈ 1.22 m east of its anchor)
    a.setWatch([at(1.2 + 0.65, 3.1, 18)]);
    setScanT(a, a.lookout.postDwell + 0.05);
    w.run(1.0); // turned into that lane's dwell
    (w.player as { pos: Vec3 }).pos = at(-10, 0, 18); // west, in clear sight past the platform's edge
    let t = -1;
    const t0 = w.sim.time;
    w.run(5, undefined, () => {
      if (a.awareness() !== 'unaware') t = w.sim.time - t0;
      return t >= 0;
    });
    console.log(`close lane: lookout faces ${((a.yaw * 180) / PI).toFixed(0)}° (west = −90°); noticed the player west after ${t.toFixed(2)} s`);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(1.0);
  });

  it('two watch points 0.95 m either side of the displaced lookout: the cluster dwell is SPLIT — a player at either side is seen within the dwell', () => {
    for (const side of [-1, 1]) {
      const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2.6, 0, 16, 6, 3.1, 20))]);
      const w = arena([archerSpawn(1014, at(1.2, 3.1, 18), PI)], at(-30, 0, -40), { level, player: 'stub' });
      const a = w.archers[0];
      w.run(0.3);
      a.pos = at(3.8, 3.1, 18);
      (a as unknown as { returning: boolean }).returning = true;
      w.run(4); // stranded at the pad's near edge
      const L = { ...a.pos };
      a.setWatch([at(L.x - 0.95, 3.1, L.z), at(L.x + 0.95, 3.1, L.z)]); // one cluster seen from its anchor (both due east)
      setScanT(a, a.lookout.postDwell + 0.05);
      (w.player as { pos: Vec3 }).pos = at(L.x + side * 12, 0, L.z);
      let t = -1;
      const t0 = w.sim.time;
      const yaws: number[] = [];
      w.run(a.lookout.watchDwell, undefined, () => {
        yaws.push(a.yaw);
        if (a.awareness() !== 'unaware') t = w.sim.time - t0;
        return t >= 0;
      });
      console.log(`split cluster, player ${side < 0 ? 'west' : 'east'}: noticed after ${t.toFixed(2)} s (dwell ${a.lookout.watchDwell} s, ${(a as unknown as { liveGroups(i: number): number[] }).liveGroups(0).length} groups)`);
      expect(t).toBeGreaterThanOrEqual(0);
    }
  });

  it('a lookout stranded on its 0.6 m-gap pad sees a stationary player in its lane within its normal detection time', () => {
    const time = (displaced: boolean) => {
      const level = flatLevel([solid(box3(-2, 0, 16, 2, 3.1, 20)), solid(box3(2.6, 0, 16, 6, 3.1, 20))]);
      const w = arena([archerSpawn(1012, at(1.2, 3.1, 18), PI)], at(-30, 0, -40), { level, player: 'stub' });
      const a = w.archers[0];
      w.run(0.3);
      const A = { ...a.pos };
      if (displaced) {
        a.pos = at(3.8, 3.1, 18);
        (a as unknown as { returning: boolean }).returning = true;
        w.run(4); // it walks to the pad's near edge, stalls and holds there
      }
      const H = { ...a.pos };
      // the lane: a point between home and the holding spot, 1.6 m south — east of home, west of the pad
      const P = at((A.x + (displaced ? H.x : A.x + 1.22)) / 2, 0, A.z - 1.6);
      a.setWatch([P]);
      setScanT(a, a.lookout.postDwell + 0.05);
      w.run(1.5); // settled into that lane's dwell
      const authored = yawTo(A, P);
      const live = yawTo(H, P);
      // the player stands in the lane, 20° beyond the live bearing (outside the authored facing's cone when displaced)
      const side = displaced ? Math.sign(Math.atan2(Math.sin(live - authored), Math.cos(live - authored))) || 1 : 1;
      const pp = fwd(live + (side * 20 * PI) / 180, 9);
      (w.player as { pos: Vec3 }).pos = at(H.x + pp.x, 0, H.z + pp.z);
      const t0 = w.sim.time;
      let t = -1;
      w.run(6, undefined, () => {
        if (a.awareness() !== 'unaware') t = w.sim.time - t0;
        return t >= 0;
      });
      return { t, held: distXZ(H, A), off: (angle(live, authored) * 180) / PI };
    };
    const home = time(false);
    const pad = time(true);
    console.log(`displaced lookout: held ${pad.held.toFixed(2)} m off its anchor, lane bearing ${pad.off.toFixed(0)}° from the authored one; noticed after ${pad.t.toFixed(2)} s (at home ${home.t.toFixed(2)} s)`);
    expect(pad.held).toBeGreaterThan(1);
    expect(home.t).toBeGreaterThanOrEqual(0);
    expect(pad.t).toBeGreaterThanOrEqual(0);
    expect(pad.t).toBeLessThanOrEqual(home.t + 0.5);
  });

  it('a patrolling lookout still looks back along its next leg at each end: a player on the leg just walked is noticed like by an ordinary patrol', () => {
    const notice = (watching: boolean) => {
      // (a posted lookout patrols within its 2.5 m post disc)
      const w = arena([archerSpawn(1013, at(0, 0, 18), PI / 2, { patrol: [at(2, 0, 18), at(-2, 0, 18)] })], at(-40, 0, -40), { player: 'stub' });
      const a = w.archers[0];
      if (watching) a.setWatch([at(0, 0, 32)]); // the lane is north; the patrol runs east – west
      let t = -1;
      let t0 = -1;
      w.run(20, undefined, () => {
        const paused = (a as unknown as { routePause: number }).routePause > 0;
        if (t0 < 0 && paused && a.pos.x > 1.5) {
          t0 = w.sim.time;
          if (watching) setScanT(a, a.lookout.postDwell + 0.1); // its scan is in the lane's dwell (the worst case)
          (w.player as { pos: Vec3 }).pos = at(-4, 0, 18); // exposed on the leg it has just walked
        }
        if (t0 >= 0 && a.awareness() !== 'unaware') t = w.sim.time - t0;
        return t >= 0 || (t0 >= 0 && w.sim.time - t0 > 1.4);
      });
      return t;
    };
    const plain = notice(false);
    const lookout = notice(true);
    console.log(`turnaround check at the east end: ordinary patrol ${plain.toFixed(2)} s, patrolling lookout ${lookout.toFixed(2)} s (-1 = not within the 1.4 s exposure)`);
    expect(plain).toBeGreaterThanOrEqual(0);
    expect(lookout).toBeGreaterThanOrEqual(0);
    expect(lookout).toBeLessThanOrEqual(plain + 0.1);
  });
});

describe('bounds(): memoised', () => {
  it('the same frozen box while it stands still; a new frozen box once it moves', () => {
    const w = arena([archerSpawn(1020, at(0, 0, 10), PI)], at(0, 0, -40), { player: 'stub' });
    const a = w.archers[0];
    w.step();
    const b0 = a.bounds();
    expect(a.bounds()).toBe(b0);
    expect(Object.isFrozen(b0) && Object.isFrozen(b0.min) && Object.isFrozen(b0.max)).toBe(true);
    a.pos = at(a.pos.x + 1, a.pos.y, a.pos.z);
    const b1 = a.bounds();
    expect(b1).not.toBe(b0);
    expect(b1.min.x).toBeCloseTo(b0.min.x + 1, 9);
  });
});

describe('the LAUNCHER (L, L, H): launched', () => {
  const launchHit = (w: Arena, a: ArcherActor, extra: Record<string, unknown> = {}) =>
    deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'swipe', damage: 6, knockback: 1, heavy: true }), launch: LAUNCH.vy, ...extra } as never);

  it('thrown up LAUNCH.vy (apex and air time from LAUNCH.vy, gravity and the fixed step), cannot act, draw aborted, token and jab reservation released; lands into getUp (LAUNCH.landGetUp); then the shared knockdown immunity: no second launch', () => {
    const w = arena([archerSpawn(990, at(0, 0, 14), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const a = w.archers[0];
    w.run(3, undefined, () => a.view().anim === 'bowDraw');
    expect(a.view().anim).toBe('bowDraw');
    const y0 = a.pos.y;
    launchHit(w, a);
    w.step();
    expect(a.view().anim).toBe('launched');
    let apex = 0;
    let landedAt = -1;
    const t0 = w.sim.time;
    w.run(2, undefined, () => {
      apex = Math.max(apex, a.pos.y - y0);
      if (landedAt < 0 && a.view().anim === 'getUp') landedAt = w.sim.time - t0;
      return a.view().anim !== 'launched' && a.view().anim !== 'getUp' && landedAt >= 0;
    });
    const arc = jumpArc(LAUNCH.vy, false);
    console.log(`launched: apex ${apex.toFixed(2)} m (expected ${arc.apex.toFixed(2)}), landed into getUp after ${landedAt.toFixed(2)} s (air time ${arc.airTime.toFixed(2)})`);
    expect(apex).toBeGreaterThan(arc.apex - 0.1);
    expect(apex).toBeLessThan(arc.apex + 0.1);
    expect(Math.abs(landedAt - arc.airTime)).toBeLessThanOrEqual(3 * FIXED_DT);
    expect(w.releases().length).toBe(0); // the draw was aborted
    expect(a.knockdown().immune).toBeGreaterThan(2.5);
    // inside the shared immunity: a second launch is an ordinary (heavy) hit — no second launch
    launchHit(w, a);
    w.step();
    expect(a.view().anim).not.toBe('launched');
    expect(['hurt', 'stagger']).toContain(a.view().anim);
  });

  it('juggling: the first LAUNCH.juggleMax air hits lift it again, a fourth only damages', () => {
    const w = arena([archerSpawn(991, at(0, 0, 6), PI)], at(0, 0, 0), { player: 'stub' });
    w.run(0.2);
    const a = w.archers[0];
    launchHit(w, a);
    // the rises come from LAUNCH.juggleVy × juggleFalloff^n (asserted below)
    const after: number[] = [];
    let fourthUnchanged = false;
    for (let k = 0; k < 4; k++) {
      w.run(0.15);
      expect(a.view().anim).toBe('launched');
      const vy0 = a.vel.y;
      deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'swipe', damage: 1, knockback: 1 }));
      after.push(a.vel.y);
      if (k === 3) fourthUnchanged = a.vel.y === vy0;
    }
    console.log(`juggle: vertical speed after each air hit ${after.map((l) => l.toFixed(2)).join(' / ')} m/s`);
    for (let k = 0; k < 3; k++) expect(after[k]).toBeCloseTo(LAUNCH.juggleVy * LAUNCH.juggleFalloff ** k, 6);
    expect(fourthUnchanged).toBe(true);
    expect(a.alive()).toBe(true);
  });
});

describe('launch safety (B3, S2)', () => {
  it('B3: launched from a 3.10 m tower under a kill volume starting at 5.65 m: the rise stops under it, it lands safely', () => {
    const level = flatLevel([solid(box3(-2, 0, 4, 2, 3.1, 8))], [{ id: 7980, kind: 'killVolume', box: box3(-6, 5.65, 0, 6, 9, 12) }]);
    const w = arena([archerSpawn(996, at(0, 3.1, 6), PI)], at(0, 3.1, 4.6), { level, player: 'stub' });
    w.run(0.2);
    const a = w.archers[0];
    deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'swipe', damage: 3, knockback: 1, heavy: true }), launch: LAUNCH.vy } as never);
    let top = 0;
    w.run(2, undefined, () => {
      top = Math.max(top, a.bounds().max.y);
    });
    console.log(`B3: head reached ${top.toFixed(2)} m under a kill volume at 5.65 m; alive ${a.alive()}`);
    expect(a.alive()).toBe(true);
    expect(top).toBeLessThanOrEqual(5.65 + 0.05);
  });

  it("B3': launched beside an elevated kill volume, an airborne blade overlapping it on the safe side: separation never pushes it into the volume", () => {
    const level = flatLevel([], [{ id: 7985, kind: 'killVolume', box: box3(0.45, 1.0, -3, 4, 4, 3) }]);
    const w = arena([archerSpawn(998, at(0, 0, 0), PI), bladeSpawn(999, at(-3, 0, 0), 0)], at(-10, 0, -10), { level, player: 'stub' });
    w.run(0.2);
    const a = w.archers[0];
    const b = w.blades[0];
    deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'swipe', damage: 3, knockback: 1, heavy: true }), launch: LAUNCH.vy } as never);
    let entered = 0;
    w.run(1.2, undefined, () => {
      // the blade overlaps it from the safe (−x) side, in the air beside it
      b.pos = { x: a.pos.x - 0.3, y: a.pos.y, z: a.pos.z };
      if (hazardAt(w.sim.physics, a.pos)) entered++;
    });
    console.log(`B3': steps inside the kill volume ${entered}; alive ${a.alive()}; final x ${a.pos.x.toFixed(2)}`);
    expect(entered).toBe(0);
    expect(a.alive()).toBe(true);
  });

  it("S': a leg sweep on an AIRBORNE archer is an ordinary flinch: no knockdown, its fall speed kept", () => {
    const w = arena([archerSpawn(1000, at(0, 6, 6), PI)], at(0, 0, 0), { player: 'stub' });
    const a = w.archers[0];
    w.step();
    w.run(0.3);
    const vy = a.vel.y;
    expect(vy).toBeLessThan(0);
    deliverHit(w.ctx(), a, makeHit(w.player, a, { kind: 'legSweep', damage: 2, knockback: 2 }));
    expect(a.knockdown().state).toBeNull();
    expect(a.vel.y).toBeLessThanOrEqual(vy + 1e-9);
  });

  it('S2: a first launcher hit on an archer that is already FALLING does not reverse its fall', () => {
    const w = arena([archerSpawn(997, at(0, 6, 6), PI)], at(0, 0, 0), { player: 'stub' });
    const a = w.archers[0];
    w.step();
    w.run(0.2);
    expect(a.vel.y).toBeLessThan(0);
    deliverHit(w.ctx(), a, { ...makeHit(w.player, a, { kind: 'swipe', damage: 3, knockback: 1, heavy: true }), launch: LAUNCH.vy } as never);
    expect(a.vel.y).toBeLessThanOrEqual(0);
    expect(a.view().anim).not.toBe('launched');
  });
});

describe('determinism and cost', () => {
  const scenario = () => {
    const w = arena([archerSpawn(830, at(-6, 0, 20), PI), archerSpawn(831, at(6, 0, 24), PI), bladeSpawn(832, at(0, 0, 8), PI)], at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    w.run(8, (t) => w.input(Math.floor(t * 2) % 2 ? ['left'] : ['right']));
    return JSON.stringify({ log: w.log.map((e) => [e.type, e.time, e.p]), pos: w.archers.map((a) => a.pos) });
  };
  it('two runs are identical', () => {
    expect(scenario()).toBe(scenario());
  });

  it('per-step cost with 8 archers alert (prints; asserted only with RN_BENCH=1)', () => {
    const spawns = Array.from({ length: 8 }, (_, i) => archerSpawn(840 + i, at(-21 + i * 6, 0, 18 + (i % 3) * 3), PI, { groupId: 1 + (i % 4) }));
    const w = arena(spawns, at(0, 0, 0));
    w.run(0.1);
    w.alertAll();
    const n = 600;
    const t0 = performance.now();
    w.run(n * FIXED_DT, (t) => w.input(Math.floor(t) % 2 ? ['left'] : ['right']));
    const ms = (performance.now() - t0) / n;
    const searches = w.archers.reduce((s, a) => s + a.debug().searches, 0);
    console.log(`8 archers alert: ${ms.toFixed(3)} ms / step (whole sim incl. player + arrows), ${(searches / n).toFixed(2)} position searches / step`);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.RN_BENCH === '1') expect(ms).toBeLessThan(2);
  });
});

void dist3;
void ArcherActor;
