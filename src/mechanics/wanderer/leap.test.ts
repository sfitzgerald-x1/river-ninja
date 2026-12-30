// WATCH RONIN LEAPS & MULTI-FLOOR STAIR CHASE (`Battle.wandererLeaps`; Captain f625173c / 8c5226c5, Mechanics Lead f5e405c3).
import { describe, expect, it } from 'vitest';
import type { Battle, EnemySpawn, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { arena, flatLevel, solid } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { yawToward } from '../shared/targeting';
import { WANDERER_LEAP, WandererLeaper } from './leap';
import { WandererActor } from './wanderer';
import { buildJourney } from '../../world/ascent';
import { watchV2Flights } from '../../world/journey/watchV2';
import { watchV2BayPosts, watchV2GalleryBox } from '../../world/journey/watchV2Fight';

const G = 88;
const R_ID = 8801;
const P = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
let watchJourney: Level | null = null;
const getWatchJourney = (): Level => (watchJourney ??= buildJourney(1));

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

  it('5. hurt / staggered / felled in crouch or in flight: star or blade hurts & cancels crouch without warping, resumes chase after stagger; felled in crouch or mid-flight falls by physics with nothing left running', () => {
    const reachPhase = (phase: 'crouch' | 'air') => {
      const f = startFight(makeLevel({ wandererLeaps: { id: R_ID, marks: [MARK] } }), P(0, 0, 2), P(0, 4.5, 14));
      for (let i = 0; i < Math.round(8 / FIXED_DT); i++) {
        f.step(P(0, 0, 2));
        const a = f.r.view().anim;
        if (phase === 'crouch' && a === 'crouch') return f;
        if (phase === 'air' && (a === 'jump' || a === 'fall')) return f;
      }
      throw new Error(`never reached ${phase}`);
    };

    // 5a. Shuriken in crouch: hurts, cancels crouch without warp, then resumes chase & reaches lower deck
    const fStar = reachPhase('crouch');
    const starBefore = { pos: { ...fStar.r.pos }, hp: fStar.r.hp() };
    const starRes = fStar.r.receiveHit({
      attackerId: fStar.w.player.id,
      damage: 15,
      heavy: false,
      kind: 'shuriken',
      pos: { ...fStar.r.pos },
      knockback: { x: 0, y: 0, z: 2 },
    }, fStar.w.ctx());
    expect(starRes.applied && starRes.damage > 0, 'shuriken hurts in crouch').toBe(true);
    expect(fStar.r.hp()).toBeLessThan(starBefore.hp);
    const lpStar = (fStar.r as unknown as { leaper: WandererLeaper }).leaper;
    expect(lpStar.crouching(), 'leap crouch called off').toBe(false);
    expect(distXZ(fStar.r.pos, starBefore.pos), 'no warp on crouch cancel').toBeLessThan(0.5);
    let resumedAfterStar = false;
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      fStar.step(P(0, 0, 2));
      if (fStar.r.pos.y < 1 && fStar.r.view().grounded) { resumedAfterStar = true; break; }
    }
    expect(resumedAfterStar, 'resumes chase & leaps down after shuriken interrupt').toBe(true);

    // 5b. Heavy blade in crouch: hurts + staggers without warp, then resumes chase after stagger ends
    const fBlade = reachPhase('crouch');
    const bladeBefore = { pos: { ...fBlade.r.pos }, hp: fBlade.r.hp() };
    const bladeRes = fBlade.r.receiveHit({
      attackerId: fBlade.w.player.id,
      damage: 25,
      heavy: true,
      kind: 'heavy',
      pos: { ...fBlade.r.pos },
      knockback: { x: 0, y: 0, z: 3 },
    }, fBlade.w.ctx());
    expect(bladeRes.applied && bladeRes.staggered, 'heavy blade staggers in crouch').toBe(true);
    expect(fBlade.r.hp()).toBeLessThan(bladeBefore.hp);
    expect(distXZ(fBlade.r.pos, bladeBefore.pos), 'no warp on blade stagger').toBeLessThan(0.5);
    let resumedAfterStagger = false;
    for (let i = 0; i < Math.round(15 / FIXED_DT); i++) {
      fBlade.step(P(0, 0, 2));
      if (fBlade.r.pos.y < 1 && fBlade.r.view().grounded) { resumedAfterStagger = true; break; }
    }
    expect(resumedAfterStagger, 'resumes chase after stagger').toBe(true);

    // 5c. Felled in crouch: dead, leaper idle, rests on physics floor
    const fKillCrouch = reachPhase('crouch');
    fKillCrouch.r.receiveHit({ attackerId: fKillCrouch.w.player.id, damage: 999, heavy: true, kind: 'heavy', pos: { ...fKillCrouch.r.pos }, knockback: { x: 0, y: 0, z: 1 } }, fKillCrouch.w.ctx());
    const lpKC = (fKillCrouch.r as unknown as { leaper: WandererLeaper }).leaper;
    expect(fKillCrouch.r.alive()).toBe(false);
    expect(lpKC.inMotion(), 'nothing left running after crouch death').toBe(false);
    for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) fKillCrouch.step(P(0, 0, 2));
    expect(fKillCrouch.r.view().grounded, 'crouch-felled body rests on floor').toBe(true);
    expect(lpKC.inMotion()).toBe(false);

    // 5d. Felled mid-flight (airborne): dead, leaper idle, falls by physics to ground
    const fKillAir = reachPhase('air');
    for (let i = 0; i < 16; i++) fKillAir.step(P(0, 0, 2)); // mid-arc directly over the z = 8..12 gap
    expect(fKillAir.r.view().grounded).toBe(false);
    fKillAir.r.receiveHit({ attackerId: fKillAir.w.player.id, damage: 999, heavy: true, kind: 'heavy', pos: { ...fKillAir.r.pos }, knockback: { x: 0, y: 0, z: 0 } }, fKillAir.w.ctx());
    const lpKA = (fKillAir.r as unknown as { leaper: WandererLeaper }).leaper;
    expect(fKillAir.r.alive()).toBe(false);
    expect(lpKA.inMotion(), 'nothing left running after airborne death').toBe(false);
    for (let i = 0; i < Math.round(2.5 / FIXED_DT); i++) fKillAir.step(P(0, 0, 2));
    expect(fKillAir.r.view().grounded, 'mid-flight felled body falls to ground by physics').toBe(true);
    expect(fKillAir.r.pos.y, 'dropped to ground level').toBeLessThan(1);
    expect(lpKA.inMotion()).toBe(false);
  });

  it('6. unreachable fallback & real Watch full-tower reachability: unreachable target falls back instead of freezing; 0 failed plans from Watch gallery to every landing & intact flight step', () => {
    // 6a. Unreachable floating island: search fails cleanly and stepChase returns false (does not freeze ronin)
    const islandSolids = [
      solid(box3(-6, 0, 12, 6, 4.5, 18), 'stone'),
      solid(box3(-3, 7, -2, 3, 8, 4), 'stone'), // isolated floating platform at y = 8, no stair, no mark
    ];
    const lIso = makeLevel({ wandererLeaps: { id: R_ID, marks: [MARK] } }, islandSolids);
    const fIso = startFight(lIso, P(0, 8, 1), P(0, 4.5, 15));
    for (let i = 0; i < Math.round(2.6 / FIXED_DT); i++) fIso.step(P(0, 8, 1));
    const lpIso = (fIso.r as unknown as { leaper: WandererLeaper }).leaper;
    expect(lpIso.searchStats().searches, 'ran a search for unreachable island').toBeGreaterThanOrEqual(1);
    // Once search exhausts, leaper yields back to normal wanderer behavior (returns false on subsequent chase check)
    const tookOver = lpIso.stepChase(fIso.w.ctx(), (fIso.r as unknown as { leapHost: () => Parameters<WandererLeaper['stepChase']>[1] }).leapHost(), [MARK], P(0, 8, 1));
    expect(tookOver, 'failed search hands back control instead of standing frozen').toBe(false);

    // 6b. Real Watch (buildJourney(1)): every landing (1-6) and every intact flight's standing places reachable from gallery
    const WATCH_MARK = { low: P(106.2, 68.5, 523.4), high: P(97.8, 73.0, 515.5) };
    const L = getWatchJourney();
    const bSpec = L.battles!.find((b) => b.groupId === 245)!;
    bSpec.wandererLeaps = { id: 2156, marks: [WATCH_MARK] };
    const sp = L.spawns.enemies.find((e) => e.id === 2156)!;
    const gBox = watchV2GalleryBox();
    const galAt = P((gBox.min.x + gBox.max.x) / 2 - 2, 77.6, (gBox.min.z + gBox.max.z) / 2);
    const w = arena([sp], galAt, { level: L });
    const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
    w.sim.step(w.input([], []), FIXED_DT);
    const host = (r as unknown as { leapHost: () => Parameters<WandererLeaper['canReach']>[1] }).leapHost();
    const posts = watchV2BayPosts();
    const spots: { name: string; pt: Vec3 }[] = posts.map((bp, i) => ({ name: `landing-${i + 1}`, pt: bp.red }));
    const flights = watchV2Flights();
    flights.forEach(({ steps }, k) => {
      if (k === 4) return; // broken 5th flight (collapsed by design)
      // Sample start, middle, and end standing treads of each intact flight
      for (const idx of [Math.min(2, steps.length - 1), Math.floor(steps.length / 2), Math.max(0, steps.length - 2)]) {
        spots.push({ name: `flight-${k + 1}-step-${idx}`, pt: steps[idx] });
      }
    });
    const activeLeaper = new WandererLeaper();
    const failed: string[] = [];
    for (const s of spots) {
      if (!activeLeaper.canReach(w.ctx(), host, [WATCH_MARK], s.pt)) failed.push(s.name);
    }
    console.log(`[watch-reach] checked=${spots.length} failed=${failed.length}`, failed);
    expect(failed.length, `unreachable Watch standing spots: ${failed.join(', ')}`).toBe(0);
  }, 120_000);

  it('7. search cost as counts (no wall-clock bar): max physics queries/step & max steps/search bounded across 3 live Watch traces + player walking down the whole stair', () => {
    const WATCH_MARK = { low: P(106.2, 68.5, 523.4), high: P(97.8, 73.0, 515.5) };
    const L = getWatchJourney();
    const bSpec = L.battles!.find((b) => b.groupId === 245)!;
    bSpec.wandererLeaps = { id: 2156, marks: [WATCH_MARK] };
    const sp = L.spawns.enemies.find((e) => e.id === 2156)!;
    const gBox = watchV2GalleryBox();
    const galAt = P((gBox.min.x + gBox.max.x) / 2 - 2, 77.6, (gBox.min.z + gBox.max.z) / 2);
    const posts = watchV2BayPosts();

    const measure = (label: string, run: (step: (at: Vec3) => void, r: WandererActor, w: ReturnType<typeof arena>) => void) => {
      const w = arena([sp], galAt, { level: L });
      const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
      const b = new Battles(L);
      const step = (at: Vec3) => {
        w.player.heal?.(99);
        Object.assign(w.player.pos, at);
        Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
        (w.player as unknown as { grounded: boolean }).grounded = true;
        const yaw = yawToward(w.player.pos, r.pos);
        const inp = w.input([], []);
        inp.cameraYaw = yaw;
        inp.cameraPos = { x: at.x - Math.sin(yaw) * 4, y: at.y + 2.4, z: at.z - Math.cos(yaw) * 4 };
        inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
        inp.fovY = Math.PI / 3;
        inp.aspect = 16 / 9;
        w.sim.step(inp, FIXED_DT);
        b.step(w.ctx());
      };
      step(galAt);
      r.notice(w.ctx(), { ...galAt }, 'group');
      for (let i = 0; i < 20; i++) step(galAt);
      run(step, r, w);
      const st = (r as unknown as { leaper: WandererLeaper }).leaper.searchStats();
      console.log(`[watch-cost] ${label}:`, st);
      // Ceiling raised from 600 to 620 alongside watchPerch.test.ts for the watchtower stair guard (same tower search).
      // Measured peaks (main a90ad288 -> guard ac663b30c): gal->bay5 527 -> 537, gal->bay1->gal 526 -> 529, player-walks-whole-stair 565 -> 565.
      expect(st.maxQueriesStep, `${label} maxQueriesStep <= 620`).toBeLessThanOrEqual(620);
      expect(st.maxStepsSearch, `${label} maxStepsSearch <= 150`).toBeLessThanOrEqual(150);
      return st;
    };

    // Trace 1: gallery -> bay 5
    measure('gal->bay5', (step, r) => {
      for (let i = 0; i < Math.round(12 / FIXED_DT) && Math.abs(r.pos.y - posts[4].red.y) > 0.6; i++) step(posts[4].red);
      expect(Math.abs(r.pos.y - posts[4].red.y)).toBeLessThan(1.5);
    });

    // Trace 2 & 3: gallery -> bay 1, then bay 1 -> gallery
    measure('gal->bay1->gal', (step, r) => {
      for (let i = 0; i < Math.round(25 / FIXED_DT) && Math.abs(r.pos.y - posts[0].red.y) > 0.6; i++) step(posts[0].red);
      expect(Math.abs(r.pos.y - posts[0].red.y)).toBeLessThan(1.5);
      for (let i = 0; i < Math.round(25 / FIXED_DT) && Math.abs(r.pos.y - galAt.y) > 0.6; i++) step(galAt);
      expect(Math.abs(r.pos.y - galAt.y)).toBeLessThan(1.5);
    });

    // Trace 4: player walking continuously down the entire spiral stair (flight 6 -> bay 5 -> bay 4 -> flights 4..1)
    const flights = watchV2Flights();
    const walkDown: Vec3[] = [
      ...flights[5].steps.slice().reverse(),
      posts[4].red,
      posts[3].red,
      ...flights[3].steps.slice().reverse(),
      posts[2].red,
      ...flights[2].steps.slice().reverse(),
      posts[1].red,
      ...flights[1].steps.slice().reverse(),
      posts[0].red,
    ];
    measure('player-walks-whole-stair', (step, r) => {
      const totalTicks = Math.round(28 / FIXED_DT);
      for (let i = 0; i < totalTicks; i++) {
        const idx = Math.min(walkDown.length - 1, Math.floor((i / Math.round(18 / FIXED_DT)) * walkDown.length));
        step(walkDown[idx]);
      }
      expect(r.pos.y, 'ronin followed player down the tower').toBeLessThan(65);
    });
  }, 120_000);

  it('8. jam-close cure: Garrison 8 move-on cases (20 s flight 3/4 -> 37 s bay 5/4/1/gallery) + stake-jam + dead-end reopen', () => {
    const L = buildJourney(1);
    const sp = L.spawns.enemies.find((e) => e.id === 2156)!;
    const gBox = watchV2GalleryBox();
    const galAt: Vec3 = { x: (gBox.min.x + gBox.max.x) * 0.5, y: gBox.min.y, z: gBox.max.z - 2.0 };
    const flights = watchV2Flights();
    const posts = watchV2BayPosts();
    const f3Mid = flights[2].steps[Math.floor(flights[2].steps.length / 2)];
    const f4Mid = flights[3].steps[Math.floor(flights[3].steps.length / 2)];
    const dests: readonly [string, Vec3][] = [
      ['bay5', posts[4].red],
      ['bay4', posts[3].red],
      ['bay1', posts[0].red],
      ['gallery', galAt],
    ];
    let worstReaskQ = 0;
    for (const [fName, holdAt] of [['f3-mid', f3Mid], ['f4-mid', f4Mid]] as const) {
      for (const [dName, nextAt] of dests) {
        const w = arena([sp], holdAt, { level: L, player: 'stub' });
        const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
        const b = new Battles(L);
        const step = (pAt: Vec3) => {
          w.player.heal?.(99);
          Object.assign(w.player.pos, pAt);
          Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
          (w.player as unknown as { grounded: boolean }).grounded = true;
          const yaw = yawToward(w.player.pos, r.pos);
          const inp = w.input([], []);
          inp.cameraYaw = yaw;
          const eye = { x: pAt.x, y: pAt.y + 1.5, z: pAt.z };
          const wantCam = { x: pAt.x - Math.sin(yaw) * 4, y: pAt.y + 2.4, z: pAt.z - Math.cos(yaw) * 4 };
          const hit = w.sim.physics.raycast(eye, wantCam);
          const t = hit ? Math.max(0.15, hit.t - 0.1) : 1;
          inp.cameraPos = { x: eye.x + (wantCam.x - eye.x) * t, y: eye.y + (wantCam.y - eye.y) * t, z: eye.z + (wantCam.z - eye.z) * t };
          const dx = r.pos.x - inp.cameraPos.x, dy = (r.pos.y + 1.0) - inp.cameraPos.y, dz = r.pos.z - inp.cameraPos.z;
          const len = Math.hypot(dx, dy, dz) || 1;
          inp.aimDir = { x: dx / len, y: dy / len, z: dz / len };
          inp.fovY = Math.PI / 3;
          inp.aspect = 16 / 9;
          w.sim.step(inp, FIXED_DT);
          b.step(w.ctx());
        };
        step(holdAt);
        r.notice(w.ctx(), { ...holdAt }, 'group');
        let closedAt = -1;
        let closedKey = '';
        let prevClosed = 0;
        const track = () => {
          const lp = (r as unknown as { leaper: WandererLeaper | null }).leaper as unknown as { closedCells: Map<string, number> } | null;
          if (lp) {
            if (lp.closedCells.size > prevClosed && closedAt < 0) {
              closedAt = w.sim.time;
              closedKey = [...lp.closedCells.keys()][0] ?? '';
            }
            prevClosed = lp.closedCells.size;
          }
        };
        // 20 s at flight 3 / 4 middle
        for (let i = 0; i < Math.round(20 / FIXED_DT); i++) { step(holdAt); track(); }
        const warnsBefore = w.events('enemyTelegraph', (e) => e.enemyId === sp.id).length;
        const hitsBefore = w.events('hit', (h) => h.attackerId === sp.id && h.targetId === w.player.id).length;
        // 37 s at new destination (bay 5 / 4 / 1 / gallery)
        for (let i = 0; i < Math.round(37 / FIXED_DT); i++) { step(nextAt); track(); }
        const warnsAfter = w.events('enemyTelegraph', (e) => e.enemyId === sp.id).length - warnsBefore;
        const hitsAfter = w.events('hit', (h) => h.attackerId === sp.id && h.targetId === w.player.id).length - hitsBefore;
        const st = (r as unknown as { leaper: WandererLeaper }).leaper.searchStats();
        if (st.maxQueriesStep > worstReaskQ) worstReaskQ = st.maxQueriesStep;
        console.log(`[GARRISON-8] ${fName}->${dName}: closedAt=${closedAt>=0?closedAt.toFixed(2)+'s':'none'} key=${closedKey||'-'} endPos=(${r.pos.x.toFixed(1)},${r.pos.y.toFixed(1)},${r.pos.z.toFixed(1)}) warns=${warnsAfter} hits=${hitsAfter} maxQ=${st.maxQueriesStep}`);
        expect(warnsAfter, `${fName}->${dName}: warns at new place`).toBeGreaterThanOrEqual(1);
        expect(hitsAfter, `${fName}->${dName}: hits at new place`).toBeGreaterThanOrEqual(1);
        expect(st.maxQueriesStep, `${fName}->${dName}: maxQueriesStep <= 620`).toBeLessThanOrEqual(620);
      }
    }
    console.log(`[GARRISON-8-WORST] maxQueriesStep=${worstReaskQ}`);

    // Dead-end case (Captain rule 4): closing every adjacent cell around start leaves no way -> holds his post (holdingUnstandable, plan=null)
    // and hands straight to combat()/throw instead of walking in place.
    const w2 = arena([sp], galAt, { level: L, player: 'stub' });
    const r2 = w2.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
    const lp2 = new WandererLeaper();
    const lp2Priv = lp2 as unknown as {
      closedCells: Map<string, number>;
      stepSearch: (ctx: ReturnType<typeof w2.ctx>, host: WandererActor, marks: readonly unknown[], at: Vec3) => void;
      plan: unknown[] | null;
    };
    const c = WANDERER_LEAP.cell;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (dx === 0 && dz === 0) continue;
        const kx = Math.round((r2.pos.x + dx * c) / c);
        const kz = Math.round((r2.pos.z + dz * c) / c);
        const ky = Math.round(r2.pos.y / 1.2);
        lp2Priv.closedCells.set(`${kx},${kz},${ky}`, 999);
      }
    }
    expect(lp2Priv.closedCells.size, 'all 8 neighbours pre-closed').toBe(8);
    lp2Priv.stepSearch(w2.ctx(), r2, [], { x: galAt.x, y: galAt.y, z: galAt.z - 2 });
    expect(lp2Priv.plan, 'no walk plan created when trapped (no walking in place)').toBeNull();
    expect(lp2.holdingUnstandable(), 'holds post/perch so combat() throws instead of walking in place').not.toBeNull();
  }, 120_000);
});
