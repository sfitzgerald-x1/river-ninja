// The real seed-one Watch after the lookouts have fallen. The player holds a
// mark (not one of the seventeen counted players); all three AI, collision,
// battle activation, warning lanes, damage and recovery run at 60 Hz.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BODY_SIZE, FIXED_DT as dt, type Actor, type Level } from '../../core/contract';
import { distXZ, norm3, sub3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent';
import { WATCH_V2 as W, WATCH_V2_TAGS as tags } from '../../world/journey/watchV2';
import { arena } from '../archer/testkit';
import { squadFor } from '../enemies';
import { Battles } from '../enemies/battle';
import { THROW_CHEST_Y } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import { inPicture } from '../shared/perception';
import { yawToward } from '../shared/targeting';
import { jumpArc } from '../shared/kinematics';
import { AMBUSH, HEAVY, MOVE } from '../shared/tuning';
import { TURN } from '../shared/turn';
import { Gallery, watchGallery } from './gallery';
import { HeavyActor } from './heavy';

const LONG = 180_000, group = 245, y = W.gallery.y;
const at = (x: number, z: number, height: number = y): Vec3 => ({ x: W.x + x, y: height, z: W.z + z });
const middle = at(0, 0), court = at(0, -4), lip = at(0, -9.7), stair = at(0, -12.7, 77);
let level: Level;
beforeAll(() => {
  level = buildJourney(1);
  for (const { tag, box: { min, max } } of level.solids) if (tag === tags.post && Math.abs(min.y - y) < 0.01)
    pillars.push({ x: (min.x + max.x) / 2, y, z: (min.z + max.z) / 2 });
}, LONG);

function stage() {
  const roster = level.spawns.enemies.filter(e => e.groupId === group && (e.class === 'heavy' || e.class === 'wanderer'));
  const w = arena(roster, court, { level, player: 'stub' });
  const b = new Battles(level), g = watchGallery(w.ctx(), group)!;
  expect(g).toBeInstanceOf(Gallery);
  const knights = w.enemies.filter((a): a is HeavyActor => a instanceof HeavyActor);
  const ronin = w.enemies.find(a => a.id === g.keeper)!;
  expect(knights.map(k => k.id)).toEqual([g.first, g.second]);
  const tick = (p: Vec3, face: Vec3 = middle, heal = true) => {
    if (heal) w.player.heal?.(99);
    Object.assign(w.player.pos, p);
    Object.assign(w.player.vel, { x: 0, y: 0, z: 0 });
    const input = w.input(), yaw = yawToward(p, face);
    const pivot = { ...p, y: p.y + 1.45 }, back = { x: -4 * Math.sin(yaw), y: 0.95, z: -4 * Math.cos(yaw) };
    const cam = (t: number) => ({ x: p.x + t * back.x, y: pivot.y + t * back.y, z: p.z + t * back.z });
    const wall = w.sim.physics.raycast(pivot, cam(1));
    input.cameraPos = cam(wall ? Math.max(0.05, wall.t - 0.05) : 1);
    input.aimDir = norm3(sub3({ ...face, y: face.y + 1 }, input.cameraPos));
    input.cameraYaw = yaw;
    input.fovY = Math.PI / 3;
    input.aspect = 16 / 9;
    const ctx = w.sim.step(input, dt);
    if (ctx.time === 0) w.alertAll(); // the stair lookouts have already raised the alarm
    b.step(w.ctx());
    for (const a of w.enemies) if (a.pos.y < y - 0.01 || distXZ(middle, a.pos) > W.gallery.r - Math.SQRT1_2 + 1e-5)
      throw new Error(`#${a.id} left the gallery at ${ctx.time}: ${JSON.stringify(a.pos)}`);
    return ctx;
  };
  const turn = () => squadFor(w.sim.physics, group).turn!;
  const launch = (a: Actor, kind: 'fire' | 'shuriken', from?: Vec3) => ({
    ...makeHit(w.player, a, { kind, damage: 10, knockback: 0 }),
    ...(from && { thrown: true, thrownFrom: { ...from, y: from.y + THROW_CHEST_Y } }),
  });
  return { w, g, turn, knights, ronin, tick, launch };
}

// A conservative *continuous* clear lane for EVERY radius r in [2,5.8].
// Tangent until sqrt(5.8²-L²), then slightly inward to end on r=5.8.
// In the latter range the inward component is at most L/(2*5.8), so even
// the closest point on the entire line misses the well. Either sign works.
const inner = 2, outer = 5.8, pad = BODY_SIZE.player.radius * Math.SQRT2;
const length = (MOVE.dodgeSpeedStart + MOVE.dodgeSpeedEnd) * MOVE.dodgeTime / 2 + MOVE.dodgeSpeedStart * dt;
// Add the live bodies. Cache the clear static chords; the only thing that
// changes during a warning is the three centres. Two tangent/chord directions
// first, then alternatives through the gaps, always inside the roof ring.
function escapes(p: Vec3) {
  const r = distXZ(p, middle), x = (p.x - W.x) / r, z = (p.z - W.z) / r;
  const chord = Math.acos(Math.min(0, (outer ** 2 - r ** 2 - length ** 2) / (2 * r * length)));
  const lanes: { dx: number; dz: number }[] = [];
  for (let i = -1; i < 48; i++) for (const sign of [-1, 1]) {
    const angle = sign * (i < 0 ? chord : Math.PI * i / 48);
    const c = Math.cos(angle), s = Math.sin(angle), t = Math.max(0, Math.min(length, -r * c));
    if (Math.hypot(r + t * c, t * s) < W.well.r + pad || Math.hypot(r + length * c, length * s) > W.roof.r + 1e-6 - pad) continue;
    const dx = c * x - s * z, dz = c * z + s * x;
    if (Math.hypot(r + length * c, length * s) > outer && pillars.some(q => !clear(q, dx, dz, W.posts.r + pad))) continue;
    lanes.push({ dx, dz });
  }
  function clear(q: Vec3, dx: number, dz: number, radius: number, start = 0, end = length) {
    const u = q.x - p.x, v = q.z - p.z, t = Math.max(start, Math.min(end, dx * u + dz * v));
    return (u - t * dx) ** 2 + (v - t * dz) ** 2 >= radius ** 2 - 1e-6;
  }
  return (actors: Actor[]) => {
    const gap = (a: Actor) => BODY_SIZE.player.radius + (a instanceof HeavyActor ? 0.5 : 0.4);
    if (actors.some(a => distXZ(a.pos, p) < gap(a) - 1e-6)) return; // not a stand
    // separation.ts: the invulnerable part passes through bodies. The first
    // two steps and the tail must both be free; do not count a roll through
    // the spare even during that interval.
    const open = lanes.some(d => actors.every(a => {
      if (a instanceof HeavyActor && distXZ(a.pos, middle) > outer) return clear(a.pos, d.dx, d.dz, gap(a));
      return clear(a.pos, d.dx, d.dz, gap(a), 0, first) && clear(a.pos, d.dx, d.dz, gap(a), tail);
    }));
    if (!open) throw new Error(`no roll from ${JSON.stringify(p)}`);
  };
}
const first = Math.ceil(MOVE.dodgeIFrameStart / dt) * dt * MOVE.dodgeSpeedStart;
const tail = MOVE.dodgeIFrameEnd * (MOVE.dodgeSpeedStart + (MOVE.dodgeSpeedEnd - MOVE.dodgeSpeedStart) * MOVE.dodgeIFrameEnd / (2 * MOVE.dodgeTime));
const pillars: Vec3[] = [];

describe('Watch: two gallery places, still one Watch turn', () => {
  it('the live Watch still binds the knights to a real floor and roof', () => {
    const { g } = stage(); // fails if either knight, the keeper, floor or roof went missing
    const courses = level.solids.filter(s => s.tag === tags.roof && s.shape === 'cylinder');
    const r = Math.max(...courses.map(s => (s.box.max.x - s.box.min.x) / 2));
    const eaves = Math.min(...courses.map(s => s.box.min.y));
    console.log('[gallery: seed 1] floor radius, roof radius, eaves y (m)', g.radius, r, eaves);
    expect(g.radius).toBeCloseTo(W.gallery.r, 5);
    expect(r).toBeCloseTo(W.roof.r, 5);
    expect(eaves).toBeCloseTo(W.roof.eaves, 5);
    expect(g.target(at(r - 0.01, 0, eaves))).toBe(false);
    expect(g.target(at(r + 0.01, 0, eaves))).toBe(true);
  }, LONG);

  it('a full roll fits from every bearing between well and posts, not over the lip', () => {
    expect(pillars).toHaveLength(8);
    for (const q of pillars) expect(distXZ(q, middle) - W.posts.r).toBeGreaterThan(outer + pad);
    const tangent = Math.sqrt(outer ** 2 - length ** 2);
    expect(inner).toBeGreaterThan(W.well.r + pad);
    expect(tangent * Math.sqrt(1 - (length / (2 * outer)) ** 2)).toBeGreaterThan(inner);
  });

  it('90 s: both walk in, take turns alongside the ronin, visible warnings, a clear roll each warning step and a second between enemies', () => {
    const { w, g, tick, knights, turn } = stage();
    // Count old gallery scans vs cached slot reads on the same calls (not
    // other AI's perception/steering). Only the Gallery sees this proxy.
    const roster = w.ctx().actors;
    let reads = 0, scans = 0, maxReads = 0, maxScans = 0, totalReads = 0, totalScans = 0;
    const counted = new Proxy(roster, { get(arr, key, recv) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(arr, key, recv);
    } });
    const guard = g.guarded.bind(g), press = g.press.bind(g);
    vi.spyOn(g, 'guarded').mockImplementation(ctx => {
      scans++; // old ronin .some
      return guard({ ...ctx, actors: counted });
    });
    vi.spyOn(g, 'press').mockImplementation((ctx, id, d) => {
      scans++; // old keeper .some
      const allow = press({ ...ctx, actors: counted }, id, d);
      // In this row the keeper lives and the player stays on the court.
      if (allow) scans++; // lower bound: don't count a relief still blocked by a body
      return allow;
    });
    const entered = new Set<number>(), told = new Set<number>(), parked = new Set<number>();
    const due = new Map<number, number>();
    const samples = Array.from({ length: 20 * 48 }, (_, i) => {
      const r = inner + Math.floor(i / 48) * 0.2, a = i * Math.PI / 24;
      return escapes(at(r * Math.sin(a), r * Math.cos(a)));
    });
    let last = -Infinity, by = -1, hits = 0, rolls = 0, peak = 0, until = -1, cursor = 0;
    for (let i = 0; i < 90 * 60; i++) {
      const p = at(1.2 * Math.sin(i / 240), -4);
      const ctx = tick(p, knights[Math.floor(i / 180) % 2].pos);
      if (i > 0) {
        maxReads = Math.max(maxReads, reads);
        maxScans = Math.max(maxScans, scans);
        totalReads += reads; totalScans += scans;
      }
      reads = scans = 0;
      const near = w.enemies.filter(a => distXZ(a.pos, p) <= 6);
      peak = Math.max(peak, near.length);
      if (near.filter(a => a instanceof HeavyActor).length > 1) throw new Error(`two knights at ${ctx.time}`);
      for (const k of knights) {
        if (k.view().untargetable) entered.add(k.id);
        const flank = g.flank(k.pos);
        if (distXZ(k.pos, flank) < 0.4 && Math.cos(k.yaw - yawToward(k.pos, p)) > 0.95) parked.add(k.id);
      }
      for (; cursor < w.log.length; cursor++) {
        const e = w.log[cursor];
        if (e.type === 'enemyTelegraph') {
          const id = Number(e.p.enemyId), q = e.p.pos as Vec3;
          if (id !== g.keeper) expect(entered.has(id)).toBe(true);
          expect(turn().current()).toBe(id);
          for (const h of [0.15, id === g.keeper ? 1.6 : 1.95]) expect(inPicture(ctx, { ...q, y: q.y + h })).toBe(true);
          told.add(id);
          until = e.time + Number(e.p.duration);
          due.set(id, until);
        } else if (e.type === 'hit' && e.p.targetId === w.player.id) {
          const id = Number(e.p.attackerId);
          expect(e.time + 1e-6).toBeGreaterThanOrEqual(due.get(id) ?? Infinity);
          if (id !== by) expect(e.time - last).toBeGreaterThanOrEqual(1 - 1e-6);
          last = e.time; by = id; hits++;
        }
      }
      if (ctx.time <= until) {
        escapes(p)(w.enemies);
        for (const check of samples) check(w.enemies);
        rolls++;
      }
    }
    console.log('[gallery]', { peak, rolls, hits, warned: [...told], entrances: [...entered], flanks: [...parked] });
    console.log('[gallery roster, after bind]', { steps: 5399, oldSearchesAtLeast: totalScans, oldPeakAtLeast: maxScans,
      cachedSlotReads: totalReads, peakSlotReads: maxReads });
    expect(maxScans).toBeGreaterThanOrEqual(3);
    expect(maxReads).toBeLessThanOrEqual(9);
    expect(peak).toBe(2);
    expect(told.size).toBe(3);
    expect(parked.size).toBe(2);
    expect(hits).toBeGreaterThan(0);
    expect(rolls).toBeGreaterThan(0);
    expect(turn().stats.clashes).toBe(0);
  }, LONG);

  it('an unused place rotates after six seconds, never borrows the keeper’s, and cannot grant a warning', () => {
    const { w, g, tick, turn, knights } = stage();
    tick(court);
    const denied = new Set<number>();
    const granted = new Map<number, number>();
    const press = g.press.bind(g);
    vi.spyOn(g, 'press').mockImplementation((ctx, id, d) => {
      const yes = press(ctx, id, d);
      if (yes && !granted.has(id)) granted.set(id, ctx.time);
      return yes;
    });
    for (let i = 0; i < 17 * 60; i++) {
      turn().setBladesHold(true);
      tick(court);
      for (const k of knights) if (distXZ(k.pos, court) < 6) denied.add(k.id);
    }
    console.log('[gallery: Watch refuses all blades] first pressure times (s)', [...granted]);
    expect(granted.size).toBe(2);
    const [start, next] = [...granted.values()];
    expect(next - start).toBeGreaterThanOrEqual(TURN.pressFor - 1e-6);
    expect(denied.size).toBe(2);
    expect(w.events('enemyTelegraph')).toHaveLength(0);
    expect(TURN.pressFor).toBe(6);
    const ctx = { ...w.ctx(), time: 0, player: null }, places = stage().g;
    expect(places.press(ctx, g.first, 9)).toBe(true);
    for (let n = 0; n <= 6 * 60; n++) {
      const time = ctx.time + n * dt, t = { ...ctx, time };
      expect(places.press(t, g.first, 9)).toBe(true);
      expect(places.press(t, g.second, 9)).toBe(false);
    }
    ctx.time += 6 + dt;
    expect(places.press(ctx, g.first, 9)).toBe(false);
    expect(places.press(ctx, g.second, 9)).toBe(true);
    console.log('[gallery: waiting relief] handoff on first step after expiry (s)', ctx.time);
    const after = { ...ctx, time: ctx.time + dt, actors: ctx.actors.filter(a => a.id !== g.keeper) };
    expect(places.press(after, g.first, 9) && places.press(after, g.second, 9)).toBe(true);
    expect(g.ready(ctx, g.second, 0, null)).toBe(true);
    expect(g.ready(ctx, g.second, 0, { seconds: 4 })).toBe(false);
    expect(g.ready(ctx, g.second, 4, { seconds: 4 })).toBe(true);
  }, LONG);

  it('the outer ring admits the held double jump and its drop, never a throw from the roof', () => {
    // Same 60 Hz jump convention as the motor. Shoot over the left knight's
    // back, before admission: the ordinary armour still counts, not his front.
    const apex = at(-4, 8.5, y + jumpArc(MOVE.jumpSpeed).apex + jumpArc(MOVE.doubleJumpSpeed).apex);
    expect(distXZ(apex, middle)).toBeGreaterThan(W.roof.r + BODY_SIZE.player.radius);
    expect(apex.y).toBeGreaterThan(W.roof.eaves);
    const { w, g, knights: [k], launch } = stage();
    Object.assign(w.player.pos, apex);
    expect(deliverHit(w.ctx(), k, launch(k, 'shuriken', apex)).damage).toBeCloseTo(10 * HEAVY.shurikenTaken);
    const drop = stage(), left = drop.knights[0];
    Object.assign(drop.w.player.pos, apex);
    const hit = makeHit(drop.w.player, left, { kind: 'drop', damage: 20, heavy: true, knockback: 0 });
    expect(drop.g.unanswered(drop.w.ctx(), hit, left.pos)).toBe(false);
    drop.w.player.pos.y = y;
    expect(deliverHit(drop.w.ctx(), left, hit).damage).toBeCloseTo(20 * HEAVY.damageTaken * AMBUSH.damageMul);
    // watchV2.test.ts walks all the way up these courses from the gallery.
    for (const origin of [at(0, 0, W.roof.peak), at(0, 8, W.roof.eaves + W.roof.first)]) {
      expect(g.target(origin)).toBe(false);
      expect(deliverHit(w.ctx(), k, launch(k, 'shuriken', origin)).deflected).toBe(true);
    }
  }, LONG);

  it('rebinds all three slots on a same-array, same-size resume', () => {
    const { w, g, knights, ronin } = stage();
    const c = w.ctx();
    expect(g.guarded(c)).toBe(true);
    const fresh = stage();
    for (const a of [...knights, ronin]) {
      const b = fresh.w.enemies.find(x => x.id === a.id)!;
      c.actors[c.actors.indexOf(a)] = b;
      vi.spyOn(b, 'alive').mockReturnValue(false);
    }
    expect(g.guarded(c)).toBe(false);
    expect(g.ready(c, g.second, 0, { seconds: 4 })).toBe(true);
    expect(g.press(c, g.first, 9) && g.press(c, g.second, 9)).toBe(true);
  }, LONG);

  it('with no knights present the solo ronin and a non-Watch heavy are unchanged step for step', () => {
    const absent = (e: Level['spawns']['enemies'][number]) => e.groupId !== group || e.class !== 'heavy';
    const solo = { ...level, spawns: { ...level.spawns, enemies: level.spawns.enemies.filter(absent) } };
    const run = (map: Level, who: 'heavy' | 'wanderer') => {
      const sp = solo.spawns.enemies.find(e => e.class === who && (who === 'heavy' || e.groupId === group))!;
      const w = arena([sp], who === 'heavy' ? { ...sp.pos, z: sp.pos.z - 4 } : court, { level: map, player: 'stub' });
      const frames: string[] = [];
      for (let i = 0; i < 600; i++) {
        w.player.heal?.(99);
        w.step();
        if (!i) w.alertAll();
        frames.push(JSON.stringify([w.enemies[0].view(), w.player.hp(), w.log.splice(0)]));
      }
      return frames;
    };
    for (const cls of ['heavy', 'wanderer'] as const) expect(run(level, cls)).toEqual(run(solo, cls));
  }, LONG);

  it('30 s below: no hearts or attrition; every star and fire turned visibly; return wakes no new fight', () => {
    const { w, g, tick, launch, knights } = stage();
    // Descend while a knight is actually pressing at the lip. A fixed
    // tenth second can fall in the handoff between the two knights.
    const nearLip = () => knights.some(k => distXZ(k.pos, lip) < 6);
    for (let i = 0; i < 600 && !nearLip(); i++) tick(lip);
    expect(nearLip(), `knights at ${JSON.stringify(knights.map(k => k.pos))}`).toBe(true);
    console.log('[gallery: lured to lip] seconds, ranges', w.sim.time, knights.map(k => distXZ(k.pos, lip)));
    for (let i = 0; i < 180; i++) tick(stair);
    // Start the wait with room to heal, not a full bar masking a free heart.
    deliverHit(w.ctx(), w.player, makeHit(knights[0], w.player, { kind: 'enemySlash', damage: 1, knockback: 0 }));
    expect(w.player.hp()).toBeLessThan(w.player.maxHp());
    const hp = w.enemies.map(a => a.hp()), playerHp = w.player.hp(), atLog = w.log.length;
    for (let i = 0; i < 30 * 60; i++) {
      tick(stair, middle, false);
      if (i % 60 === 0) for (const a of w.enemies) {
        for (const h of [launch(a, 'shuriken', stair), launch(a, 'fire', stair), launch(a, 'fire')])
          expect(deliverHit(w.ctx(), a, h).deflected).toBe(true);
        expect(a.awareness()).toBe('alert');
      }
    }
    const events = w.log.slice(atLog);
    for (const a of w.enemies) {
      const blocks = events.filter(e => e.type === 'deflect' && e.p.guard === true && e.p.targetId === a.id);
      const stars = blocks.filter(e => e.p.kind === 'shuriken').length;
      const fires = blocks.filter(e => e.p.kind === 'fire').length;
      console.log('[gallery: 30 s below] id, visible star/fire guards, hp', a.id, stars, fires, a.hp());
      expect(stars).toBe(30);
      expect(fires).toBe(60);
    }
    expect(events.some(e => e.type === 'heal' || e.type === 'enemyTelegraph')).toBe(false);
    expect(w.enemies.map(a => a.hp())).toEqual(hp);
    expect(w.player.hp()).toBe(playerHp);
    for (const a of w.enemies) {
      expect(Math.cos(a.yaw - yawToward(a.pos, stair))).toBeGreaterThan(0.9);
      if (a instanceof HeavyActor) expect(distXZ(a.pos, g.flank(a.pos))).toBeLessThan(0.6);
      // Release point, not the player's position when the projectile arrives.
      expect(g.unanswered(w.ctx(), launch(a, 'fire', court))).toBe(false);
      Object.assign(w.player.pos, court);
      expect(deliverHit(w.ctx(), a, launch(a, 'shuriken', stair)).deflected).toBe(true);
      expect(g.unanswered(w.ctx(), launch(a, 'fire'))).toBe(false);
      Object.assign(w.player.pos, stair);
    }
    for (let i = 0; i < 600; i++) tick(court, knights[Math.floor(i / 180) % 2].pos);
    expect(w.log.slice(atLog).some(e => e.type === 'enemyTelegraph')).toBe(true);
    for (let i = 0; i < 360; i++) tick(at(13, 0, W.ground)); // jumped off the east rim
  }, LONG);

  it.each([[-11.2, 77.30], [-11.9, 77]])('meets a blade at the stair head (z offset %s, y %s) but never goes down', (z, h) => {
    const { w, g, tick, knights } = stage(), ledge = at(0, z, h);
    const rim = at(0, -9.9);
    expect(w.sim.physics.groundHeight(ledge.x, ledge.z, h + 0.05).y).toBeCloseTo(h);
    for (let i = 0; i < 180; i++) tick(stair);
    const k = knights[0];
    Object.assign(k.pos, rim);
    const start = w.log.length;
    for (let i = 0; i < 180; i++) {
      tick(ledge, rim);
      if (w.log.slice(start).some(e => e.type === 'hit' && e.p.attackerId === k.id)) break;
    }
    const after = w.log.slice(start);
    expect(after.some(e => e.type === 'enemyTelegraph' && e.p.enemyId === k.id)).toBe(true);
    expect(after.some(e => e.type === 'hit' && e.p.attackerId === k.id)).toBe(true);
    const blade = makeHit(w.player, k, { kind: 'swipe', damage: 10, knockback: 0 });
    expect(g.unanswered(w.ctx(), blade, k.pos)).toBe(false);
    expect(g.unanswered(w.ctx(), blade, g.flank(k.pos))).toBe(true);
  }, LONG);
});
