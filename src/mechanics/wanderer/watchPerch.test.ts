// WATCH RONIN UNSTANDABLE-SPOT PURSUIT & PERCH THROW (Mechanics Lead 436c2b4b):
// Verifies on the real Watch v2 (buildJourney(1)) that when the player stands on any of the 14 narrow collapse walk
// steps or either low pocket under flights 2 & 4, #2156 walks/leaps to the nearest standable LOS node (under way <= 4 s,
// closing in every 4 s) and opens a warning within 3 s of arrival using his existing perch shuriken throw; crossing the
// collapse at a walk loses <= 2 hearts; stepping off the narrow walk onto a floor switches back to his blade (no throw).
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { dist3, distXZ, norm3, sub3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { arena, flatLevel } from '../archer/testkit';
import { Battles } from '../enemies/battle';
import { yawToward } from '../shared/targeting';
import { MOVE } from '../shared/tuning';
import { buildJourney } from '../../world/ascent';
import { WATCH_V2 as W, watchV2Walk } from '../../world/journey/watchV2';
import { watchV2BayPosts, watchV2GalleryBox } from '../../world/journey/watchV2Fight';
import type { WandererLeaper } from './leap';
import { WandererActor } from './wanderer';

const LONG = 180_000;
const MARK = { low: { x: 106.2, y: 68.5, z: 523.4 }, high: { x: 97.8, y: 73.0, z: 515.5 } };
const RAD = Math.PI / 180;
const around = (a: number, r: number, y: number): Vec3 => ({ x: W.x - Math.sin(a * RAD) * r, y, z: W.z + Math.cos(a * RAD) * r });

const POCKETS: readonly { name: string; pt: Vec3 }[] = [
  { name: 'pocket-flight2', pt: { x: 107.38, y: 54.98, z: 505.15 } },
  { name: 'pocket-flight4', pt: { x: 108.58, y: 63.98, z: 522.35 } },
];

let L: Level;
let ph: PhysicsWorld;
let walkSteps: Vec3[];
let galAt: Vec3;

beforeAll(() => {
  L = buildJourney(1);
  ph = new PhysicsWorld(L);
  L.battles!.find((b) => b.groupId === 245)!.wandererLeaps = { id: 2156, marks: [MARK] };
  const gBox = watchV2GalleryBox();
  galAt = { x: (gBox.min.x + gBox.max.x) / 2 - 2, y: 77.6, z: (gBox.min.z + gBox.max.z) / 2 };
  const Q = W.broken.walk;
  walkSteps = watchV2Walk().steps.map((p, j) => {
    const q = around(Q.a0 + ((Q.a1 - Q.a0) * j) / (Q.n - 1), Q.line, p.y);
    return { ...q, y: ph.groundHeight(q.x, q.z, p.y + MOVE.stepHeight).y };
  });
}, LONG);

function makeWatchStage() {
  const sp = L.spawns.enemies.find((e) => e.id === 2156)!;
  const w = arena([sp], galAt, { level: L, player: 'stub' });
  const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
  const b = new Battles(L);
  const step = (at: Vec3, heal = true) => {
    if (heal) w.player.heal?.(99);
    Object.assign(w.player.pos, at);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    const yaw = yawToward(at, r.pos);
    const pivot = { x: at.x, y: at.y + 1.5, z: at.z };
    const wantCam = { x: at.x - Math.sin(yaw) * 4, y: at.y + 2.4, z: at.z - Math.cos(yaw) * 4 };
    const hit = w.ctx().physics.raycast(pivot, wantCam);
    const camPos = hit
      ? {
          x: pivot.x + (wantCam.x - pivot.x) * Math.max(0.1, hit.t - 0.1),
          y: pivot.y + (wantCam.y - pivot.y) * Math.max(0.1, hit.t - 0.1),
          z: pivot.z + (wantCam.z - pivot.z) * Math.max(0.1, hit.t - 0.1),
        }
      : wantCam;
    const look = norm3(sub3({ x: r.pos.x, y: r.pos.y + 0.9, z: r.pos.z }, camPos));
    const inp = w.input([], []);
    inp.cameraYaw = Math.atan2(look.x, look.z);
    inp.cameraPos = camPos;
    inp.aimDir = look;
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    w.sim.step(inp, FIXED_DT);
    b.step(w.ctx());
  };
  step(galAt);
  r.notice(w.ctx(), { ...galAt }, 'group');
  for (let i = 0; i < 20; i++) step(galAt);
  return { w, r, b, step };
}

describe('Watch ronin unstandable-spot pursuit & perch throw (436c2b4b / eed06448)', () => {
  it('1. all 14 narrow collapse walk steps & both low pockets: under way <= 4 s, closes >= 8 m every 4 s, warns within 3 s of arrival, throw lands (hits >= 1), and search cost <= 620 q/step & <= 150 steps', () => {
    const spots: { name: string; pt: Vec3 }[] = [
      ...walkSteps.map((pt, i) => ({ name: `walk[${i}]`, pt })),
      ...POCKETS,
    ];
    type PlanStep = { kind: 'walk'; pt: Vec3 } | { kind: 'leap'; from: Vec3; to: Vec3 };
    const remainingMeters = (pos: Vec3, lp: WandererLeaper | null, fallbackGoal: Vec3): number => {
      const priv = lp as unknown as { plan: PlanStep[] | null; planIdx: number } | null;
      if (!priv?.plan || priv.planIdx >= priv.plan.length) return dist3(pos, fallbackGoal);
      let rem = 0;
      let cur = pos;
      for (let k = priv.planIdx; k < priv.plan.length; k++) {
        const s = priv.plan[k];
        if (s.kind === 'walk') {
          rem += dist3(cur, s.pt);
          cur = s.pt;
        } else if (k === priv.planIdx && lp?.airborne()) {
          rem += dist3(cur, s.to);
          cur = s.to;
        } else {
          rem += dist3(cur, s.from) + dist3(s.from, s.to);
          cur = s.to;
        }
      }
      return rem;
    };

    const rows: string[] = [];
    const results: { name: string; movedAt: number; arriveAt: number; warnAt: number; afterArrive: number; hits: number; windowDrops: number[]; maxQ: number; maxSteps: number }[] = [];
    let worstQ = 0, worstSteps = 0;
    for (const { name, pt } of spots) {
      const { w, r, step } = makeWatchStage();
      const startPos = { ...r.pos };
      const t0 = w.sim.time;
      const tells0 = w.events('enemyTelegraph', (e) => e.enemyId === 2156).length;
      const throws0 = w.events('throw', (e) => e.ownerId === 2156).length;
      const hits0 = w.events('hit', (e) => e.targetId === w.player.id).length;
      let movedAt = -1, arriveAt = -1, warnAt = -1, warnKind = '';
      let firstHitAt = -1;
      let lastWinT = -1, lastWinRem = Infinity;
      let minDrop = Infinity;
      const windowDrops: number[] = [];

      // Run 30 s (or up to arriveAt + 5 s for lower pockets that take ~23 s to reach) so at least 1-2 throws fly and land
      const maxTicks = Math.round(32 / FIXED_DT);
      for (let i = 0; i < maxTicks; i++) {
        step(pt);
        const dt = w.sim.time - t0;
        const lp = (r as unknown as { leaper: WandererLeaper | null }).leaper;
        if (movedAt < 0 && distXZ(r.pos, startPos) > 1) movedAt = dt;
        const held = lp?.holdingUnstandable();
        if (arriveAt < 0 && held) arriveAt = dt;

        // Per-4s-window remaining path length check while traveling (starts once plan is active)
        const priv = lp as unknown as { plan: PlanStep[] | null } | null;
        if (arriveAt < 0 && priv?.plan) {
          if (lastWinT < 0) {
            lastWinT = dt;
            lastWinRem = remainingMeters(r.pos, lp, pt);
          } else if (dt - lastWinT >= 4.0 - 1e-6) {
            const curRem = remainingMeters(r.pos, lp, pt);
            const drop = lastWinRem - curRem;
            windowDrops.push(drop);
            if (drop < minDrop) minDrop = drop;
            lastWinT = dt;
            lastWinRem = curRem;
          }
        }

        const tells = w.events('enemyTelegraph', (e) => e.enemyId === 2156);
        if (warnAt < 0 && tells.length > tells0) {
          warnAt = dt;
          warnKind = String((tells[tells.length - 1] as { kind?: string }).kind ?? r.debug().action);
        }
        const hitsNow = w.events('hit', (e) => e.targetId === w.player.id).length - hits0;
        if (firstHitAt < 0 && hitsNow >= 1) firstHitAt = dt;
        if (arriveAt >= 0 && warnAt >= 0 && dt >= Math.max(30, arriveAt + 5)) break;
      }

      const throws = w.events('throw', (e) => e.ownerId === 2156).length - throws0;
      const hits = w.events('hit', (e) => e.targetId === w.player.id).length - hits0;
      const lp = (r as unknown as { leaper: WandererLeaper | null }).leaper;
      const st = lp!.searchStats();
      if (st.maxQueriesStep > worstQ) worstQ = st.maxQueriesStep;
      if (st.maxStepsSearch > worstSteps) worstSteps = st.maxStepsSearch;

      const afterArrive = arriveAt >= 0 ? warnAt - arriveAt : 0;
      const dropsStr = windowDrops.length ? windowDrops.map((d) => d.toFixed(1)).join(',') : 'arrived<4s';
      rows.push(`${name}: moved=${movedAt.toFixed(2)}s travel=${arriveAt.toFixed(2)}s warn=${warnAt.toFixed(2)}s (+${afterArrive.toFixed(2)}s ${warnKind}) throws=${throws} hits=${hits} firstHit=${firstHitAt.toFixed(2)}s drops=[${dropsStr}] q=${st.maxQueriesStep} steps=${st.maxStepsSearch} endD=${dist3(r.pos, pt).toFixed(2)}m`);
      results.push({ name, movedAt, arriveAt, warnAt, afterArrive, hits, windowDrops, maxQ: st.maxQueriesStep, maxSteps: st.maxStepsSearch });
    }
    console.log(`[watch-perch] 16/16 spots (worst maxQueriesStep=${worstQ}, worst maxStepsSearch=${worstSteps}):\n  ${rows.join('\n  ')}`);
    for (const res of results) {
      expect(res.movedAt, `${res.name}: under way within 4 s`).toBeGreaterThanOrEqual(0);
      expect(res.movedAt, `${res.name}: under way within 4 s`).toBeLessThanOrEqual(4.05);
      expect(res.arriveAt, `${res.name}: reached nearest standable spot`).toBeGreaterThan(0);
      expect(res.warnAt, `${res.name}: opened warning`).toBeGreaterThan(0);
      expect(res.afterArrive, `${res.name}: warning within 3 s of arrival`).toBeLessThanOrEqual(3.0);
      expect(res.hits, `${res.name}: at least the first throw landed on stationary player`).toBeGreaterThanOrEqual(1);
      for (const drop of res.windowDrops) {
        expect(drop, `${res.name}: every 4 s travel window shortened remaining way by >= 8 m`).toBeGreaterThanOrEqual(8.0);
      }
      // Ceiling raised from 600 to 620 for the watchtower stair guard (Mobile timed worst step at 0.8–1.05 ms; +20 queries ≈ 0.015 ms).
      // Measured peaks (main a90ad288 -> guard ac663b30c): walk[0..13] 510..536 -> 539..559, pocket-flight2 594 -> 604, pocket-flight4 545 -> 553.
      expect(res.maxQ, `${res.name}: maxQueriesStep <= 620`).toBeLessThanOrEqual(620);
      expect(res.maxSteps, `${res.name}: maxStepsSearch <= 150`).toBeLessThanOrEqual(150);
    }
  }, LONG);

  it('2. crossing the 14 narrow collapse steps at a walk loses at most 2 hearts', () => {
    const posts = watchV2BayPosts();
    const cases: readonly [string, number][] = [
      ['from-gallery-3.8s', 3.8],
      ['from-bay4-3.8s', 3.8],
      ['from-bay5-3.8s', 3.8],
      ['from-bay4-slow6s', 6.0],
      ['from-bay5-slow6s', 6.0],
    ];
    const summary: string[] = [];
    for (const [name, dur] of cases) {
      const { w, step } = makeWatchStage();
      if (name.includes('bay4')) for (let i = 0; i < Math.round(12 / FIXED_DT); i++) step(posts[3].red, true);
      if (name.includes('bay5')) for (let i = 0; i < Math.round(9 / FIXED_DT); i++) step(posts[4].red, true);
      const hp0 = w.player.hp();
      const ticks = Math.round(dur / FIXED_DT);
      for (let i = 0; i < ticks; i++) {
        const idx = Math.min(walkSteps.length - 1, Math.floor((i / ticks) * walkSteps.length));
        step(walkSteps[idx], false);
      }
      const lost = hp0 - w.player.hp();
      summary.push(`${name}: ${lost} hearts (${hp0}->${w.player.hp()})`);
      expect(lost, `${name}: crossing lost <= 2 hearts`).toBeLessThanOrEqual(2);
    }
    console.log(`[watch-crossing] ${summary.join(' | ')}`);
  }, LONG);

  it('3. stepping off the narrow walk onto Lookout 4 floor switches back to the blade (no point-blank throw)', () => {
    const posts = watchV2BayPosts();
    const { w, r, step } = makeWatchStage();
    // Wait until ronin reaches Lookout 4 holding for walk[0]
    for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
      step(walkSteps[0], true);
      if ((r as unknown as { leaper: WandererLeaper | null }).leaper?.holdingUnstandable()) break;
    }
    expect((r as unknown as { leaper: WandererLeaper | null }).leaper?.holdingUnstandable()).not.toBeNull();
    // Player steps off the narrow walk onto Lookout 4's standable floor
    const tellsBefore = w.events('enemyTelegraph', (e) => e.enemyId === 2156).length;
    let nextAction = 'none';
    for (let i = 0; i < Math.round(8 / FIXED_DT); i++) {
      step(posts[3].red, true);
      const tells = w.events('enemyTelegraph', (e) => e.enemyId === 2156);
      if (tells.length > tellsBefore) {
        nextAction = r.debug().action;
        break;
      }
    }
    expect((r as unknown as { leaper: WandererLeaper | null }).leaper?.holdingUnstandable(), 'unstandable hold cleared on floor').toBeNull();
    expect(nextAction, 'uses blade cut/draw on standable floor, not throwTell').toMatch(/cutTell|drawTell/);
  }, LONG);

  it('4. Watch foot shrine #95 small quiet box silences thrown stars at the shrine itself, while flight 1 (dy=4.5 m) and above are live', () => {
    const sh = L.checkpoints!.find((c) => c.id === 95)!;
    expect(sh, 'Watch foot shrine #95 exists').toBeDefined();
    const { w, r } = makeWatchStage();
    const sheltered = (pt: Vec3): boolean => (r as unknown as { sheltered(ctx: ReturnType<typeof w.ctx>, at: Vec3): boolean }).sheltered(w.ctx(), pt);
    // Inside shrine #95's small quiet box (119..125, 49..55, 517..525) -> sheltered (no throw)
    expect(sheltered({ ...sh.pos }), 'at shrine #95 (dy=0): no throw').toBe(true);
    // On flight 1 (dy=4.5 m, outside the small quiet box) & 7 m above -> live (throw allowed)
    expect(sheltered({ x: sh.pos.x - 4, y: sh.pos.y + 4.5, z: sh.pos.z - 2 }), 'flight 1 step (dy=4.5 m): live, throw allowed').toBe(false);
    expect(sheltered({ x: sh.pos.x - 4, y: sh.pos.y + 7.0, z: sh.pos.z - 2 }), 'at dy=7.0 m: throw allowed').toBe(false);
  });

  it('5. Watch gallery containment: stays on gallery facing player while either knight lives, then pursues down the stair once the last knight falls', () => {
    const sp = L.spawns.enemies.find((e) => e.id === 2156)!;
    const knightSpawns = L.spawns.enemies.filter((e) => e.groupId === 245 && e.class === 'heavy');
    expect(knightSpawns.length, 'group 245 has two gallery knights').toBeGreaterThanOrEqual(2);
    const posts = watchV2BayPosts();
    const bay5 = posts[4].red;
    const w = arena([sp, ...knightSpawns], galAt, { level: L, player: 'stub' });
    const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
    const knights = w.enemies.filter((e) => knightSpawns.some((k) => k.id === e.id));
    const b = new Battles(L);
    const step = (at: Vec3) => {
      w.player.heal?.(99);
      Object.assign(w.player.pos, at);
      Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
      const yaw = yawToward(at, r.pos);
      const inp = w.input([], []);
      inp.cameraYaw = yaw;
      inp.cameraPos = { x: at.x - Math.sin(yaw) * 4, y: at.y + 2.4, z: at.z - Math.cos(yaw) * 4 };
      inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      inp.fovY = Math.PI / 3;
      inp.aspect = 16 / 9;
      w.sim.step(inp, FIXED_DT);
      b.step(w.ctx());
    };
    const fellKnight = (k: (typeof knights)[number]) => {
      // Put player on the gallery beside the knight so gallery unanswered-stair guard does not deflect the lethal blow
      Object.assign(w.player.pos, galAt);
      const ctx = w.ctx();
      for (let i = 0; i < 10 && k.alive(); i++) {
        k.receiveHit({ attackerId: w.player.id, damage: 9999, kind: 'heavy', pos: { ...k.pos }, knockback: { x: 0, y: 0, z: 0 }, heavy: true }, ctx);
      }
      expect(k.alive(), `knight #${k.id} felled`).toBe(false);
    };

    step(galAt);
    r.notice(w.ctx(), { ...galAt }, 'group');
    for (let i = 0; i < 20; i++) step(galAt);

    // Phase A: both knights alive, player retreats down to bay 5 for 30 s -> ronin stays on gallery, alert, facing player, no warnings
    const warnsBefore = w.events('enemyTelegraph', (e) => e.enemyId === 2156).length;
    for (let i = 0; i < Math.round(30 / FIXED_DT); i++) step(bay5);
    expect(r.pos.y, 'stays on gallery with 2 knights alive').toBeGreaterThanOrEqual(76.5);
    expect(r.awareness(), 'remains alert after 30 s').toBe('alert');
    expect(w.events('enemyTelegraph', (e) => e.enemyId === 2156).length, 'no warnings while player is off gallery').toBe(warnsBefore);

    // Phase B: one knight falls, one survives -> ronin still stays on gallery
    fellKnight(knights[0]);
    for (let i = 0; i < Math.round(4 / FIXED_DT); i++) step(bay5);
    expect(r.pos.y, 'stays on gallery while 1 knight still lives').toBeGreaterThanOrEqual(76.5);

    // Phase C: last knight falls -> previous pursuit rule resumes and ronin descends toward bay 5
    for (const k of knights.slice(1)) fellKnight(k);
    let descended = false;
    for (let i = 0; i < Math.round(14 / FIXED_DT); i++) {
      step(bay5);
      if (r.pos.y < 76.5) { descended = true; break; }
    }
    expect(descended, 'ronin pursues down the stair after last knight falls').toBe(true);
  }, LONG);

  it('6. stair guardrail (watch-guard + openRail) lets ronin throw and hit; garden-hall-rail and plain walls still block', () => {
    const runCase = (barrier: { tag?: string; openRail?: boolean }): { throws: number; hits: number } => {
      const fl = flatLevel([
        // Elevated perch for player (unreachable without stair -> triggers perch throw)
        { id: 99002, box: { min: { x: -2, y: 0, z: 9.5 }, max: { x: 2, y: 4, z: 12.5 } }, material: 'stone' },
        // Solid squarely across eye/chest line between ronin (0, 0..1.7, 0) and player (0, 4..5.5, 11)
        { id: 99003, box: { min: { x: -6, y: 0, z: 5 }, max: { x: 6, y: 7, z: 6 } }, material: 'wood', ...barrier },
      ]);
      const sp = { ...L.spawns.enemies.find((e) => e.id === 2156)!, pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 901 };
      const playerAt: Vec3 = { x: 0, y: 4, z: 9.9 };
      const w = arena([sp], playerAt, { level: fl, player: 'stub' });
      const r = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
      r.notice(w.ctx(), playerAt, 'group');
      for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
        w.player.heal?.(99);
        Object.assign(w.player.pos, playerAt);
        Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
        const yaw = yawToward(playerAt, r.pos);
        const inp = w.input([], []);
        inp.cameraYaw = yaw;
        inp.cameraPos = { x: playerAt.x - Math.sin(yaw) * 3, y: playerAt.y + 1.8, z: playerAt.z - Math.cos(yaw) * 3 };
        inp.aimDir = { x: Math.sin(yaw), y: -0.25, z: Math.cos(yaw) };
        inp.fovY = Math.PI / 3;
        inp.aspect = 16 / 9;
        w.sim.step(inp, FIXED_DT);
      }
      return {
        throws: w.events('enemyTelegraph', (e) => e.enemyId === sp.id && e.kind === 'throw').length,
        hits: w.events('hit', (h) => h.attackerId === sp.id && h.targetId === w.player.id).length,
      };
    };
    const guard = runCase({ tag: 'watch-guard', openRail: true });
    expect(guard.throws, 'watch-guard + openRail: ronin throws through it').toBeGreaterThanOrEqual(1);
    expect(guard.hits, 'watch-guard + openRail: thrown star arrives through it').toBeGreaterThanOrEqual(1);
    const hall = runCase({ tag: 'garden-hall-rail', openRail: true });
    expect(hall.throws, 'garden-hall-rail + openRail: still blocks throw').toBe(0);
    expect(hall.hits, 'garden-hall-rail + openRail: no hit').toBe(0);
    const wall = runCase({});
    expect(wall.throws, 'plain wall: still blocks throw').toBe(0);
    expect(wall.hits, 'plain wall: no hit').toBe(0);
  }, LONG);
});
