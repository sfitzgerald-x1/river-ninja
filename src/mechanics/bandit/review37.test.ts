// THE LATENT STALL (the lead's rn/bandit-stall): on the fort's old bridge bug he stood 13 s in `approach` at
// (18.0, 5.2, −103.6) — his route was COMPLETE, so the stall fallback ("no progress for stallTime s → stand and throw
// while the search continues") never fired. Progress is now what he is doing: following a full route, stallGain m of
// ground covered along it. Pinned by rebuilding the pre-fix planner behaviour: a complete route whose next leg his body
// cannot walk (straight across a 3 m ditch).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { BANDIT_KING } from '../shared/tuning';
import { fireField } from '../shared/fire';
import { kingSpawn } from './arena';
import { ascentCampLevel, ascentFort } from './ascent';
import { GroundPlanner } from './groundPath';
import { KING_AI } from './king';
import { at, flatLevel, setupReal, solid } from './kingkit';

vi.setConfig({ testTimeout: 60_000 });
afterEach(() => vi.restoreAllMocks());

const opts = { autoRespawn: false, check: false, henchmen: false };
const small = { ...ascentFort(), gate: undefined, courtyard: box3(-4, -2, -5, 4, 12, 4) };

// open ground, the player 40 m away (beyond the cleaver's 30 m: no throw to fall back on) with the straight way to him
// clear; a 3 m ditch to the east. The pre-fix planner behaviour: a COMPLETE route east across the ditch, then north.
// (like the bridge bug: from wherever he stands, the route's next leg is across the drop)
const bogus = () =>
  vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation((from) => (from.x < 6 ? [at(7.5, 0, from.z), at(11, 0, from.z), at(11, 0, 40), at(0, 0, 40)] : [at(0, 0, 40)]));
const level = () => ({ ...flatLevel(), terrain: terrainFromFn(-60, -60, 1, 121, 121, (x) => (x > 6 && x < 9 ? -3 : 0)), forts: [small] });

describe('the stall fallback keys on real progress along a route', () => {
  const run = () => {
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0.001, 40), level(), Math.PI, opts);
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    let far = 0;
    let back = 0; // the most he ever gained back on the player after the dead route had taken him away
    let firstStall = -1;
    for (let i = 0; i < 14 * 60; i++) {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, at(0, 0.001, 40));
      w.step();
      const d = Math.hypot(k.pos.x, k.pos.z - 40);
      far = Math.max(far, d);
      back = Math.max(back, far - d);
      if (firstStall < 0 && (k as unknown as { stallTurn?: boolean }).stallTurn) firstStall = (i + 1) * FIXED_DT;
    }
    return { far, back, firstStall };
  };
  it('a COMPLETE route whose next leg he cannot walk (across a ditch): the fallback fires after stallTime s of no progress toward the route\'s waypoints, and he leaves the dead route', () => {
    bogus();
    const r = run();
    console.log(`[review37] complete route across a ditch: the stall turn began at ${r.firstStall.toFixed(2)} s; the dead route took him up to ${r.far.toFixed(1)} m from the player; the most he gained back ${r.back.toFixed(1)} m`);
    expect(r.firstStall).toBeGreaterThan(0);
    expect(r.firstStall).toBeLessThanOrEqual(1 + 4 + 0.5); // ≤ 1 s to reach the edge + stallTime
    expect(r.back).toBeGreaterThanOrEqual(20);
  });
});

// THE REVIEWER's two items (05662d87): the fallback walk must not walk through the player's live fire, and the retry
// loop is real — a leg that stalled him is excluded from his replanning for KING_AI.legExcludeFor s.
describe('the stall fallback: live fire and the retry loop (the reviewer of 05662d87)', () => {
  // the reviewer's fixture: a 0.75 m deck beside the bench court's north exit (the REAL planner sends him onto its riser)
  const deckLevel = (extra: Parameters<typeof ascentCampLevel>[0] = {}) => ascentCampLevel({ ...extra, extraSolids: [{ ...solid(box3(-28, 0, 20.8, 14, 0.75, 28), 'wood'), id: 42996 }] });
  const boot = (lv: ReturnType<typeof ascentCampLevel>) => {
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 1), yaw: 0 }], at(0, 0, 57), lv, 0, opts);
    w.step();
    w.king().notice(w.ctx(), w.player.pos, 'hit');
    return w;
  };
  const stalling = (w: ReturnType<typeof boot>) => !!(w.king() as unknown as { stallTurn?: boolean }).stallTurn;

  it("the reviewer's deck (a 0.75 m deck beside the north exit, the REAL planner): no retry loop — he reaches fight range (the reviewer's run on 05662d87: stall turns at 6.28 s and 14.28 s, never within 37 m in 30 s)", () => {
    const w = boot(deckLevel());
    const k = w.king();
    const turns: number[] = [];
    let was = false;
    let reach = -1;
    let min = Infinity;
    for (let i = 0; i < 30 * 60 && reach < 0; i++) {
      w.player.health.hp = w.player.health.max;
      w.step();
      const s = stalling(w);
      if (s && !was) turns.push((i + 1) * FIXED_DT);
      was = s;
      const d = Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z);
      min = Math.min(min, d);
      if (d <= KING_AI.flurryStart + 0.5) reach = (i + 1) * FIXED_DT;
    }
    console.log(`[review37] the deck: stall turns at ${turns.map((t) => t.toFixed(2)).join(', ') || 'none'}; in fight range after ${reach.toFixed(2)} s (closest ${min.toFixed(1)} m)`);
    expect(reach).toBeGreaterThan(0);
    expect(reach).toBeLessThanOrEqual(30);
  });

  it("live fire on the fallback walk (lit where his fallback walk goes, as the stall turn begins): 0 ticks in fire", () => {
    // the reviewer's deck no longer stalls him (the riser rule): the stall comes from the rebuilt pre-fix planner (a
    // complete route across a 3 m ditch; the player 40 m off, the straight way open — his fallback walks it)
    const run = (mark?: { x: number; y: number; z: number }) => {
      const spy = bogus();
      const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0.001, 40), level(), Math.PI, opts);
      const k = w.king();
      w.step();
      k.notice(w.ctx(), w.player.pos, 'hit');
      const f = fireField(w.sim.physics);
      let began = 0;
      let burn = 0;
      let inTurn = 0;
      let spot = at(0, 0, 0);
      for (let i = 1; i <= 650; i++) {
        if (!began && stalling(w)) {
          began = i;
          if (mark) f.ignite(w.ctx(), { ownerId: w.player.id, faction: 'player', pos: mark, radius: 2, duration: 8, hitKind: 'fire' });
        }
        w.player.health.hp = w.player.health.max;
        Object.assign(w.player.pos, at(0, 0.001, 40));
        w.step();
        f.update(w.ctx());
        if (began && i === began + 90) spot = { ...k.pos, y: 0 };
        if (mark && f.burns(w.ctx(), k.pos, 'enemy')) {
          burn++;
          if (stalling(w)) inTurn++;
        }
      }
      spy.mockRestore();
      return { began, burn, inTurn, spot, damage: BANDIT_KING.hp - k.hp() };
    };
    const clear = run();
    const fire = run(clear.spot);
    console.log(`[review37] live fire on the fallback: the stall turn at tick ${clear.began} (with the fire: ${fire.began}); his fallback walk 1.5 s into it at (${clear.spot.x.toFixed(1)}, ${clear.spot.z.toFixed(1)}); with a 2 m fire lit there as the turn begins: ${fire.burn} ticks in it over 650 (${fire.inTurn} in the turn), ${fire.damage} HP`);
    expect(clear.began).toBeGreaterThan(0);
    expect(fire.began).toBe(clear.began);
    expect(fire.inTurn).toBe(0);
  });

  it('an excluded leg that is the ONLY way does not strand him: his walking route avoids it until it expires, a reach check never does (no immunity from it)', async () => {
    const { GroundPlanner: GP, isPartial, PENDING } = await import('./groundPath');
    const { PhysicsWorld } = await import('../../core/physics');
    const { KING_H, KING_R } = await import('./king');
    // a walled corridor 2 m wide (his body is 1.6 m: one cell column), the only way from z −8 to z +8, its ends open
    // onto walled-in yards (no way round)
    const lv = flatLevel([
      solid(box3(-1.1, 0, -6, -1.0, 4, 6), 'stone'),
      solid(box3(1.0, 0, -6, 1.1, 4, 6), 'stone'),
      solid(box3(-70, 0, -6.1, -1.0, 4, -6), 'stone'),
      solid(box3(1.0, 0, -6.1, 70, 4, -6), 'stone'),
    ]);
    const p = new GP(new PhysicsWorld(lv), KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth);
    const A = at(0, 0, -10);
    const B = at(0, 0, 3);
    const solve = (t: number, avoid: boolean) => {
      // (each call a new step: the step's sampling budget renews)
      let r = p.path(A, B, Infinity, t, avoid);
      for (let n = 1; r === PENDING && n < 400; n++) r = p.path(A, B, Infinity, t + n * 1e-4, avoid);
      return r;
    };
    const full = (r: unknown) => Array.isArray(r);
    const r0 = solve(0, true);
    expect(full(r0)).toBe(true);
    // the stall excludes the leg he could not walk: one leg inside the corridor
    const pts = [A, ...(r0 as { x: number; y: number; z: number }[])];
    const i = pts.findIndex((q, n) => n > 0 && pts[n - 1].z < -2 && q.z >= -2);
    expect(p.excludeLeg(pts[i - 1], pts[i], KING_AI.legExcludeFor)).toBe(true);
    const excluded = 1;
    const walk = solve(1, true);
    const reach = solve(1, false);
    const later = solve(KING_AI.legExcludeFor + 0.1, true);
    console.log(`[review37] the only way excluded (${excluded} leg of a one-cell corridor): his walking route ${full(walk) ? 'still crosses' : walk === null ? 'none' : isPartial(walk as never) ? 'partial (no way through)' : String(walk)}; a reach check ${full(reach) ? 'finds the route' : 'finds none'}; after ${KING_AI.legExcludeFor} s his walking route ${full(later) ? 'crosses again' : 'still blocked'}`);
    expect(full(walk)).toBe(false);
    expect(full(reach)).toBe(true);
    expect(full(later)).toBe(true);
    p.clearExcluded();
    expect(full(solve(1, true))).toBe(true);
  });

  it('meanwhile he throws: on a dead route with the player 20 m off and in sight he throws (here at once, his own choice at that range) and is never counted unreachable', () => {
    const spy = vi.spyOn(GroundPlanner.prototype, 'path').mockImplementation((from) => (from.x < 6 ? [at(7.5, 0, from.z), at(11, 0, from.z), at(11, 0, 20), at(0, 0, 20)] : [at(0, 0, 20)]));
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0.001, 20), level(), Math.PI, opts);
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    let first = -1;
    let turn = -1;
    let immune = 0;
    for (let i = 0; i < 12 * 60 && first < 0; i++) {
      w.player.health.hp = w.player.health.max;
      Object.assign(w.player.pos, at(0, 0.001, 20));
      w.step();
      if (turn < 0 && stalling(w)) turn = (i + 1) * FIXED_DT;
      if (k.cannotReach()) immune++;
      if (w.events('throw', (e) => e.ownerId === k.id).length) first = (i + 1) * FIXED_DT;
    }
    spy.mockRestore();
    console.log(`[review37] the fallback throws: his stall turn at ${turn.toFixed(2)} s, his first cleaver at ${first.toFixed(2)} s; ${immune} ticks counted unreachable`);
    expect(first).toBeGreaterThan(0);
    expect(immune).toBe(0);
  });
});

// The re-read of 24c5b122: (1) a rise onto a SOLID's top uses his body's own step-up limit (the motor's MOVE.stepHeight,
// as he passes it to moveAndCollide) plus only a numerical tolerance — the planner accepts exactly the risers his body
// climbs, checked by walking him at each; (2) an excluded leg is refused on every edge, the start's first move included.
describe('the planner and his feet agree (the re-read of 24c5b122)', () => {
  it('a ladder of risers 0.38 … 0.60 m, and 1 mm steps 0.395 … 0.410 m: wherever the planner routes, his walked body climbs (never more generous than his feet)', async () => {
    const { GroundPlanner: GP } = await import('./groundPath');
    const { PhysicsWorld } = await import('../../core/physics');
    const { KING_H, KING_R } = await import('./king');
    const { MOVE } = await import('../shared/tuning');
    const rows: string[] = [];
    let planMax = 0;
    let climbMax = 0;
    const ladder = [0.38, 0.43, 0.45, 0.6];
    for (let mm = 395; mm <= 410; mm++) ladder.push(mm / 1000);
    for (const h of ladder.sort((x, y) => x - y)) {
      const lv = flatLevel([solid(box3(-39, 0, 6.7, 39, h, 18.5), 'wood')]);
      const phys = new PhysicsWorld(lv);
      const p = new GP(phys, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth);
      const route = p.path(at(0, 0.001, 0), at(0, h + 0.001, 14), 0.12);
      const planned = Array.isArray(route);
      // his body walked straight at it, as he moves: moveAndCollide with his radius, height and the motor's step
      const body = { pos: at(0, 0.001, 0), vel: at(0, 0, 0), radius: KING_R, height: KING_H };
      let grounded = true;
      let top = body.pos.y;
      for (let i = 0; i < 180; i++) {
        body.vel.x = 0;
        body.vel.z = 9;
        body.vel.y = grounded ? -0.4 : body.vel.y - 30 / 60;
        const c = phys.moveAndCollide(body, 1 / 60, { wasGrounded: grounded, stepHeight: MOVE.stepHeight, snapDown: MOVE.snapDown });
        grounded = c.grounded;
        top = Math.max(top, body.pos.y);
      }
      const climbed = top > h - 0.05;
      rows.push(`${h.toFixed(3)} m: planner ${planned ? 'route' : 'no route'}, body ${climbed ? 'climbs' : 'stopped'}`);
      if (planned) planMax = Math.max(planMax, h);
      if (climbed) climbMax = Math.max(climbMax, h);
      // the planner is never more generous than the body: a route means he climbs it
      if (planned) expect(climbed, `${h} m: the planner routes a riser his body cannot climb`).toBe(true);
    }
    console.log(`[review37] risers: ${rows.join('; ')}`);
    console.log(`[review37] highest riser routed ${planMax.toFixed(3)} m, highest climbed ${climbMax.toFixed(3)} m: the planner refuses ${((climbMax - planMax) * 1000).toFixed(0)} mm the body could climb`);
    // the reverse may fail by at most 2 mm
    expect(climbMax - planMax).toBeLessThanOrEqual(0.002 + 1e-9);
  });

  it.each([0.45, 0.406])("the reviewer's deck lowered to %s m (beside the bench court's north exit, the real planner): no retry loop — he reaches fight range", (deckH) => {
    const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 1), yaw: 0 }], at(0, 0, 57), ascentCampLevel({ extraSolids: [{ ...solid(box3(-28, 0, 20.8, 14, deckH, 28), 'wood'), id: 42998 }] }), 0, opts);
    const k = w.king();
    w.step();
    k.notice(w.ctx(), w.player.pos, 'hit');
    const turns: number[] = [];
    let was = false;
    let reach = -1;
    for (let i = 0; i < 30 * 60 && reach < 0; i++) {
      w.player.health.hp = w.player.health.max;
      w.step();
      const s = !!(k as unknown as { stallTurn?: boolean }).stallTurn;
      if (s && !was) turns.push((i + 1) * FIXED_DT);
      was = s;
      if (Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z) <= KING_AI.flurryStart + 0.5) reach = (i + 1) * FIXED_DT;
    }
    console.log(`[review37] the ${deckH} m deck: stall turns at ${turns.map((t) => t.toFixed(2)).join(', ') || 'none'}; in fight range after ${reach.toFixed(2)} s`);
    expect(reach).toBeGreaterThan(0);
    expect(turns).toEqual([]);
  });

  it("an excluded leg is refused as the search's FIRST move (the reviewer's corridor, started on the excluded edge's near cell)", async () => {
    const { GroundPlanner: GP, PENDING } = await import('./groundPath');
    const { PhysicsWorld } = await import('../../core/physics');
    const { KING_H, KING_R } = await import('./king');
    const u = flatLevel([solid(box3(-65, 0, -65, -1.02, 6, 65), 'stone'), solid(box3(1.02, 0, -65, 65, 6, 65), 'stone')]);
    const p = new GP(new PhysicsWorld(u), KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth);
    const a = at(0, 0, -3);
    const b = at(0, 0, -1.5);
    const g = at(0, 0, 9);
    expect(Array.isArray(p.path(a, g, 0.25))).toBe(true);
    expect(p.excludeLeg(a, b, 10)).toBe(true);
    const solve = (from: typeof a, t: number, avoid: boolean) => {
      let r = p.path(from, g, 0.25, t, avoid);
      for (let n = 1; r === PENDING && n < 330; n++) r = p.path(from, g, 0.25, t + n * 0.001, avoid);
      return r;
    };
    const inner = solve(at(0, 0, -6), 1, true);
    const first = solve(a, 2, true);
    const reach = solve(at(0, 0, -6), 3, false);
    const expired = solve(at(0, 0, -6), 10.01, true);
    console.log(`[review37] first-leg exclusion: from farther back ${Array.isArray(inner) ? 'route' : 'none'}; from the near cell ${Array.isArray(first) ? `route (first move ${JSON.stringify(first[0])})` : 'none'}; a reach check ${Array.isArray(reach) ? 'route' : 'none'}; expired ${Array.isArray(expired) ? 'route' : 'none'}`);
    expect(Array.isArray(inner)).toBe(false);
    expect(Array.isArray(first)).toBe(false);
    expect(Array.isArray(reach)).toBe(true);
    expect(Array.isArray(expired)).toBe(true);
  });
});
