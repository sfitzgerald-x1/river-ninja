// WATCH RONIN LEAPS & MULTI-FLOOR STAIR CHASE (`Battle.wandererLeaps`; Captain f625173c / 8c5226c5, Mechanics Lead f5e405c3).
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { arena, flatLevel, solid } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { yawToward } from '../shared/targeting';
import { WANDERER_LEAP } from './leap';
import { WandererActor } from './wanderer';

const G = 88;
const R_ID = 8801;
const P = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Two-tier broken-stair fixture:
 *  - Lower deck: x = -6..6, z = 0..8, y = 0 (ground)
 *  - Mid deck:   x = -6..6, z = 12..18, y = 4.5 (4 m gap across z = 8..12 — NO stair!)
 *  - Intact stair from mid deck (z = 18, y = 4.5) up to upper gallery (z = 26, y = 8.5): 16 steps of 0.25 m rise / 0.5 m tread
 *  - Upper gallery: x = -6..6, z = 26..34, y = 8.5 */
function brokenStairSolids(): Solid[] {
  const out: Solid[] = [
    solid(box3(-6, 0, 12, 6, 4.5, 18), 'stone'), // mid deck (y = 4.5)
    solid(box3(-6, 0, 26, 6, 8.5, 34), 'stone'), // upper gallery (y = 8.5)
  ];
  // 16 intact stair steps from z = 18 (y = 4.5) up to z = 26 (y = 8.5)
  for (let i = 0; i < 16; i++) {
    const z0 = 18 + i * 0.5, y1 = 4.5 + (i + 1) * 0.25;
    out.push(solid(box3(-2.5, 0, z0, 2.5, y1, z0 + 0.55), 'stone'));
  }
  return out;
}

const MARK = { low: P(0, 0, 6.8), high: P(0, 4.5, 13.2) };

function makeLevel(battleExtra: Partial<Battle> & { leaps?: { low: Vec3; high: Vec3 }[] } = {}, solids = brokenStairSolids()): Level {
  const battle: Battle & { leaps?: { low: Vec3; high: Vec3 }[] } = {
    groupId: G,
    gap: 0.4,
    ground: [box3(-10, -1, -4, 10, 12, 38)],
    ...battleExtra,
  };
  const l: Level = { ...flatLevel(solids), battles: [battle] };
  l.spawns = { ...l.spawns, enemies: [{ id: R_ID, kind: 'ninja', class: 'wanderer', pos: P(0, 8.5, 30), yaw: Math.PI, groupId: G }] };
  return l;
}

function startFight(level: Level, playerAt: Vec3, roninAt: Vec3 = P(0, 8.5, 30)) {
  const sp: EnemySpawn = { id: R_ID, kind: 'ninja', class: 'wanderer', pos: roninAt, yaw: Math.PI, groupId: G };
  level.spawns = { ...level.spawns, enemies: [sp] };
  const w = arena([sp], playerAt, { level });
  const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
  const b = new Battles(level);
  const step = (at = playerAt) => {
    w.player.heal?.(99);
    Object.assign(w.player.pos, at);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    (w.player as unknown as { grounded: boolean }).grounded = true;
    const yaw = yawToward(w.player.pos, r.pos);
    const inp = w.input([], []);
    inp.cameraYaw = yaw;
    inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    w.sim.step(inp, FIXED_DT);
    b.step(w.ctx());
  };
  step();
  r.notice(w.ctx(), { ...playerAt }, 'group');
  return { w, r, b, step };
}

describe('Battle.wandererLeaps (Watch ronin multi-floor stair chase & marked leaps)', () => {
  it('1. gate isolation: a battle with knight `leaps` (and no `wandererLeaps`, or another id) leaves the wanderer step-for-step identical and never leaping', () => {
    const run = (extra: Partial<Battle> & { leaps?: { low: Vec3; high: Vec3 }[] }) => {
      const f = startFight(makeLevel(extra), P(0, 0, 2), P(0, 4.5, 15));
      const trace: string[] = [];
      for (let i = 0; i < Math.round(5 / FIXED_DT); i++) {
        f.step(P(0, 0, 2));
        const v = f.r.view();
        trace.push(`${v.anim}:${f.r.pos.x.toFixed(3)},${f.r.pos.y.toFixed(3)},${f.r.pos.z.toFixed(3)}`);
      }
      return { trace, leaper: (f.r as unknown as { leaper: unknown }).leaper, endY: f.r.pos.y };
    };
    const plain = run({});
    const knightOnly = run({ leaps: [MARK] });
    const otherId = run({ wandererLeaps: { id: 9999, marks: [MARK] } });
    expect(knightOnly.leaper).toBeNull();
    expect(otherId.leaper).toBeNull();
    expect(knightOnly.trace).toEqual(plain.trace);
    expect(otherId.trace).toEqual(plain.trace);
    expect(knightOnly.endY, 'never leaps over knight marks').toBeGreaterThan(4);
  });

  it('2. gallery parity: while the player stays on the gallery, `wandererLeaps` plays step for step identically to absent', () => {
    const run = (withLeaps: boolean) => {
      const l = makeLevel(withLeaps ? { wandererLeaps: { id: R_ID, marks: [MARK] } } : {});
      const f = startFight(l, P(0, 8.5, 28), P(0, 8.5, 32));
      const trace: string[] = [];
      for (let i = 0; i < Math.round(6 / FIXED_DT); i++) {
        f.step(P(0, 8.5, 28));
        const v = f.r.view();
        trace.push(`${v.anim}:${v.hp}:${f.r.pos.x.toFixed(3)},${f.r.pos.y.toFixed(3)},${f.r.pos.z.toFixed(3)}`);
      }
      return trace;
    };
    expect(run(true)).toEqual(run(false));
  });

  it('3. intact stair + broken flight (both ways): walks intact stair down, crouches 1.0 s, leaps break with >= 2 m clearance & no landing hit, holds attacks >= 0.8 s, opens warning; then climbs & leaps back up when player returns', () => {
    const l = makeLevel({ wandererLeaps: { id: R_ID, marks: [MARK] } });
    const f = startFight(l, P(0, 0, 2), P(0, 8.5, 30));
    const startHp = f.w.player.hp();
    let sawCrouch = false, sawAir = false, landedAt = -1, firstTellAfterLand = Infinity;
    let minLandDist = Infinity, landingHit = false;
    const tellsBefore = () => f.w.events('enemyTelegraph', (e) => e.enemyId === R_ID);

    // Phase A: player at lower deck (y = 0, z = 2) — ronin starts on upper gallery (y = 8.5, z = 30)
    for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
      const hpBefore = f.w.player.hp();
      f.step(P(0, 0, 2));
      const t = f.w.sim.time, v = f.r.view();
      if (v.anim === 'crouch') sawCrouch = true;
      if (sawCrouch && (v.anim === 'jump' || v.anim === 'fall')) sawAir = true;
      if (sawAir && landedAt < 0 && f.r.pos.y < 1 && f.r.view().grounded) {
        landedAt = t;
        minLandDist = distXZ(f.r.pos, f.w.player.pos);
        if (f.w.player.hp() < hpBefore) landingHit = true;
      }
      if (landedAt >= 0) {
        const after = tellsBefore().find((e) => e.time >= landedAt - 1e-6);
        if (after) {
          firstTellAfterLand = after.time - landedAt;
          break;
        }
      }
    }
    expect(startHp).toBeGreaterThan(0);
    expect(sawCrouch, 'visible 1.0 s crouch before leap').toBe(true);
    expect(sawAir, 'parabolic airborne flight').toBe(true);
    expect(landedAt, 'reached lower deck within 25 s').toBeGreaterThan(0);
    expect(minLandDist, 'landed >= 2.0 m clear of player').toBeGreaterThanOrEqual(WANDERER_LEAP.playerClear - 0.1);
    expect(landingHit, 'no damage on landing').toBe(false);
    expect(firstTellAfterLand, 'postAttackHold >= 0.8 s after landing').toBeGreaterThanOrEqual(WANDERER_LEAP.postAttackHold - 0.05);
    expect(firstTellAfterLand, 'opens warning beside player after landing').toBeLessThan(10);

    // Phase B: player climbs back to upper gallery (y = 8.5, z = 30) — ronin leaps back up & walks intact stair up
    let backUp = false;
    for (let i = 0; i < Math.round(25 / FIXED_DT); i++) {
      f.step(P(0, 8.5, 30));
      if (f.r.pos.y > 8.0 && distXZ(f.r.pos, P(0, 8.5, 30)) < 5) {
        backUp = true;
        break;
      }
    }
    expect(backUp, 'ronin leaps back up over break and returns to upper gallery').toBe(true);
  });

  it('4. occupied landing mark slides along rim (>= 2 m clear of player); narrow < 0.9 m ledge refuses leap', () => {
    // Player standing directly on MARK.low: ronin slides sideways along rim >= 2.0 m clear and still lands
    const l = makeLevel({ wandererLeaps: { id: R_ID, marks: [MARK] } });
    const f = startFight(l, MARK.low, P(0, 4.5, 14));
    let landedDist = -1;
    for (let i = 0; i < Math.round(10 / FIXED_DT); i++) {
      f.step(MARK.low);
      if (f.r.pos.y < 1 && f.r.view().grounded) {
        landedDist = distXZ(f.r.pos, MARK.low);
        break;
      }
    }
    expect(landedDist, 'slid >= 2.0 m off occupied mark').toBeGreaterThanOrEqual(WANDERER_LEAP.playerClear - 0.15);

    // Narrow 0.5 m pillar (< 0.9 m min width): ronin refuses to leap onto it
    const narrow = [
      solid(box3(-6, 0, 12, 6, 4.5, 18), 'stone'),
      solid(box3(-0.25, 0, 6.5, 0.25, 2.0, 7.1), 'stone'), // 0.5 m wide x 0.6 m deep pillar
    ];
    const lNarrow = makeLevel({ wandererLeaps: { id: R_ID, marks: [{ low: P(0, 2.0, 6.8), high: P(0, 4.5, 13.2) }] } }, narrow);
    const f2 = startFight(lNarrow, P(0, 2.0, 6.8), P(0, 4.5, 14));
    for (let i = 0; i < Math.round(4 / FIXED_DT); i++) f2.step(P(0, 2.0, 6.8));
    expect(f2.r.pos.y, 'refused leap onto too-narrow 0.5 m pillar').toBeGreaterThan(4);
  });
});
