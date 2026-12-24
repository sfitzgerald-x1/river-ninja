// A wave down a wall (wallWave.ts): real reds, real player and combat kit, a flat floor with 8 m walls.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { createCombatKit } from '../combat';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import { inPicture } from '../shared/perception';
import { COMBAT } from '../shared/tuning';
import { NinjaActor, prepareNav } from './index';
import { at, flatLevel, setupReal, solid, type World } from './testkit';
import { chooseDescent, headAt, WALL_WAVE, WallWave, type DescentPoint } from './wallWave';

const GROUP = 90, IDS = [6001, 6002, 6003, 6004, 6005, 6006], TOP = 8;
/** On the top, by the height of his feet alone (nothing of the wave's own record). */
const HOPPED = TOP + 0.05;
const every = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const north = (xs: number[]): DescentPoint[] => xs.map((x) => ({ top: at(x, TOP, 20.5), floor: at(x, 0, 17.5), yaw: Math.PI }));
const south = (xs: number[]): DescentPoint[] => xs.map((x) => ({ top: at(x, TOP, -20.5), floor: at(x, 0, -17.5), yaw: 0 }));
const east = (zs: number[]): DescentPoint[] => zs.map((z) => ({ top: at(20.5, TOP, z), floor: at(17.5, 0, z), yaw: -Math.PI / 2 }));
const ALONG = every(-17.5, 17.5, 2.5);

/** Three walls round a floor; the group is a battle, so it shares a turn. */
const court = (battle = true): Level => ({
  ...flatLevel([solid(box3(-20, 0, 20, 19, TOP, 21)), solid(box3(20, 0, -19, 21, TOP, 19)), solid(box3(-20, 0, -21, 19, TOP, -20))]),
  ...(battle ? { battles: [{ groupId: GROUP, gap: 0.4 }] } : {}),
});

/** What the game hands over: a camera behind and above him, a little upward, with its projection. `run`: the way he runs, in the world. */
function look(w: World, yaw: number, run?: Vec3): InputState {
  const s = scriptedInput([], [], [], yaw), f = forwardFromYaw(yaw), p = w.player.pos, pitch = 0.15;
  s.cameraPitch = pitch;
  s.cameraPos = { x: p.x - f.x * 4, y: p.y + 2.2, z: p.z - f.z * 4 };
  s.aimDir = { x: f.x * Math.cos(pitch), y: Math.sin(pitch), z: f.z * Math.cos(pitch) };
  s.fovY = Math.PI / 3;
  s.aspect = 16 / 9;
  // (contract.ts moveDirWorld, the other way round: forward = f, right = (−f.z, 0, f.x))
  if (run) s.move = { x: -f.z * run.x + f.x * run.z, y: f.x * run.x + f.z * run.z };
  return s;
}

interface Left { id: number; time: number; seen: boolean }
/** A world, a wave, and what is seen of it from outside: who hopped off when and whether in the picture, and when his feet touched the floor. */
function fixture(points: DescentPoint[], playerAt: Vec3 = at(0, 0, 0)) {
  const level = court(), w = setupReal([], playerAt, level) as unknown as World;
  const shuriken = createCombatKit().shuriken;
  const wave = new WallWave({ groupId: GROUP, ids: IDS, points }, (s) => new NinjaActor(s, { shuriken }, level));
  const left: Left[] = [], landed = new Map<number, number>();
  const chosen: { point: DescentPoint; dist: number; seen: boolean }[] = [];
  const step = (input: InputState) => {
    w.player.health.hp = w.player.health.max;
    const ctx = w.sim.context(input, FIXED_DT), t = w.sim.time, he = { ...w.player.pos }, fresh = wave.members.length === 0;
    wave.step(ctx);
    if (fresh) for (const m of wave.members) chosen.push({ point: m.point, dist: Math.min(distXZ(m.point.top, he), distXZ(m.point.floor, he)), seen: inPicture(ctx, headAt(m.point.top)) });
    const seen = new Map(wave.members.map((m) => [m.ninja.id, inPicture(ctx, headAt(m.ninja.pos))]));
    w.step(input);
    for (const { ninja: n } of wave.members) {
      if (!left.some((l) => l.id === n.id) && n.pos.y > HOPPED) left.push({ id: n.id, time: t, seen: seen.get(n.id)! });
      if (!landed.has(n.id) && n.pos.y < 1 && n.view().grounded) landed.set(n.id, t);
    }
  };
  const told = () => w.events('enemyTelegraph', (e) => IDS.includes(e.enemyId as number));
  /** s since they stood up (before that: −1) */
  const since = () => (wave.state().signAt === null ? -1 : w.sim.time - wave.state().signAt!);
  /** Steps until `until`, `max` s at the most. */
  const go = (input: () => InputState, until: () => boolean, max = 12) => {
    for (let i = 0; i < max * 60 && !until(); i++) step(input());
    expect(until(), 'it came to that').toBe(true);
  };
  return { w, wave, step, go, left, landed, chosen, told, since, shuriken };
}

describe('a wave down a wall', () => {
  it('20 waves while he turns and runs: all in his picture, from 12 m or more, and no warning sooner than 3 s after the sign', () => {
    // GUARDS chooseDescent: `fit.sort(… b.seen …)`, `front <= WALL_WAVE.minFront` (the south wall lies behind him);
    // GUARDS sign: `if (!seen && now < m.signAt! + WALL_WAVE.signMaxWait - EPS) return`, `if (now < this.signOver(m) - EPS) return`;
    // GUARDS drive: `if (ctx.time < m.quietTo - EPS) turn?.hold(n.id, m.quietTo)`
    let warnings = 0;
    for (let k = 0; k < 20; k++) {
      const f = fixture([...south(ALONG), ...north(ALONG), ...east(ALONG)], at(3, 0, 0)), t0 = k * 0.37;
      // his look swings between the two walls and he runs round the middle, 3 m from it
      const input = () => {
        const t = f.w.sim.time + t0, p = f.w.player.pos, r = Math.hypot(p.x, p.z) || 1, out = { x: p.x / r, z: p.z / r };
        const d = { x: -out.z + out.x * (3 - r), z: out.x + out.z * (3 - r) }, l = Math.hypot(d.x, d.z);
        return look(f.w, Math.PI / 4 + (Math.PI / 6) * Math.sin((2 * Math.PI * t) / 5), { x: d.x / l, y: 0, z: d.z / l });
      };
      f.go(input, () => f.since() >= 9, 12);
      const first = f.told()[0], signAt = f.wave.state().signAt!;
      expect(f.chosen.length, `wave ${k}`).toBe(WALL_WAVE.waveSize);
      expect(f.chosen.filter((c) => !c.seen || c.dist < 12), `wave ${k}: chosen in his picture, 12 m off`).toEqual([]);
      expect(f.left.length, `wave ${k}: all come down`).toBe(6);
      expect(f.left.filter((l) => !l.seen), `wave ${k}: come down outside his picture`).toEqual([]);
      expect(Math.min(...f.left.map((l) => l.time - signAt)), `wave ${k}: the sign`).toBeGreaterThanOrEqual(2 - 1e-6);
      if (first) expect(first.time - signAt, `wave ${k}: first warning`).toBeGreaterThanOrEqual(3 - 1e-6);
      warnings += f.told().length;
    }
    expect(warnings, 'they do attack').toBeGreaterThan(0);
  }, 60_000);

  it('points too near, behind him, or on top of one another are not chosen', () => {
    const choose = (points: DescentPoint[], playerAt: Vec3) => {
      const { w } = fixture(points, playerAt);
      return chooseDescent(w.sim.context(look(w, 0), FIXED_DT), points, 6);
    };
    // GUARDS chooseDescent: `< WALL_WAVE.minDescentDist) return []` (the points straight ahead lie 9.5 m from him)
    const near = at(0, 0, 8), got = choose(north(ALONG), near);
    expect(got?.length).toBe(6);
    for (const p of got!) expect(Math.min(distXZ(p.top, near), distXZ(p.floor, near))).toBeGreaterThanOrEqual(12);
    // GUARDS chooseDescent: `if (front <= WALL_WAVE.minFront) return []`
    expect(choose(south(ALONG), at(0, 0, 0))).toBeNull();
    // GUARDS chooseDescent: `>= WALL_WAVE.minSpacing`
    expect(choose(north([0, 0, 0, 0.5, 0.5, 0.5, 1, 1]), at(0, 0, 0))).toBeNull();
  });

  it('the sign outside his picture counts from 0.5 s in it, and waits 4 s at the most', () => {
    const AWAY = (70 * Math.PI) / 180, points = north(every(-6, 4, 2));
    const run = (yaw: (since: number) => number) => {
      const f = fixture(points);
      f.go(() => look(f.w, yaw(f.since())), () => f.left.length === 6, 8);
      return { f, times: f.left.map((l) => l.time - f.wave.state().signAt!) };
    };
    // GUARDS sign: `m.seenSince === m.signAt` (seen from the first step: the 2 s alone)
    for (const t of run(() => 0).times) expect(Math.abs(t - 2)).toBeLessThan(0.04);
    // GUARDS sign: `now - m.seenSince >= WALL_WAVE.inPictureHold - EPS` (he looks there after 1 s: 1 + 0.5 + 2)
    const late = run((s) => (s >= 1 - 1e-6 ? 0 : AWAY));
    expect(late.f.chosen.some((c) => c.seen), 'they stood up outside it').toBe(false);
    for (const t of late.times) {
      expect(t).toBeGreaterThanOrEqual(3.5 - 1e-6);
      expect(t).toBeLessThan(3.56);
    }
    // GUARDS signOver: `m.signAt! + WALL_WAVE.signMaxWait` (he never looks)
    const never = run(() => AWAY);
    expect(never.f.left.some((l) => l.seen)).toBe(false);
    for (const t of never.times) expect(Math.abs(t - 4)).toBeLessThan(0.04);
  }, 30_000);

  it('a blow on the wall top lands, and starts nobody early', () => {
    // GUARDS drive: `setStandsBy(ctx.physics, n.id, false)` (left standing by, he would turn the blow)
    const f = fixture(north(ALONG)), input = () => look(f.w, 0);
    f.go(input, () => f.since() >= 1.2);
    const n = f.wave.members[0].ninja, hp = n.hp();
    const r = deliverHit(f.w.ctx(), n, makeHit(f.w.player, n, { kind: 'swipe', damage: 10, knockback: 0 }));
    expect(r.applied).toBe(true);
    expect(n.hp()).toBe(hp - 10);
    f.go(input, () => f.landed.size === 6);
    const signAt = f.wave.state().signAt!;
    for (const l of f.left) expect(l.time - signAt).toBeGreaterThanOrEqual(2 - 1e-6);
  }, 30_000);

  it('a shuriken of the player hits one who is coming down, hurts him, and can kill him', () => {
    // GUARDS drive: `setStandsBy(ctx.physics, n.id, false)`, and outward(), which moves him and shields him from nothing
    for (const kills of [false, true]) {
      const f = fixture(north(ALONG)), input = () => look(f.w, 0);
      f.go(input, () => f.wave.members.length > 0);
      const n = f.wave.members[0].ninja;
      f.go(input, () => f.left.some((l) => l.id === n.id) && n.pos.y < 6);
      expect(n.pos.y, 'in the middle of it').toBeGreaterThan(3);
      if (kills) n.health.hp = 1;
      const hp = n.hp(), ctx = f.w.ctx(), flies = 2.5 / COMBAT.shurikenSpeed;
      // the player's own star, a moment before it arrives: from his side of the wall, at where the red's chest will be
      const from = at(n.pos.x, n.pos.y + 1, n.pos.z - 2.5), drop = n.vel.y * flies, l = Math.hypot(drop, 2.5), v = COMBAT.shurikenSpeed / l;
      throwShuriken(ctx, f.shuriken, { ownerId: f.w.player.id, faction: 'player', pos: from, vel: at(0, drop * v, 2.5 * v), damage: COMBAT.shurikenDamage, hitKind: 'shuriken' });
      f.go(input, () => n.hp() < hp, 0.25);
      expect(n.pos.y, 'struck in the air').toBeGreaterThan(0.5);
      expect(f.w.events('hit', (e) => e.targetId === n.id && e.kind === 'shuriken')).toHaveLength(1);
      expect(n.alive()).toBe(!kills);
      if (!kills) {
        expect(n.hp()).toBe(hp - COMBAT.shurikenDamage);
        f.go(input, () => f.landed.has(n.id), 3);
      }
    }
  }, 30_000);

  it('no warning within 1 s of his feet touching the floor, with the player right beside the spot', () => {
    // GUARDS drive: `m.quietTo = Math.max(ctx.time, this.signOver(m)) + WALL_WAVE.landingQuiet` and the hold told again until then
    const f = fixture(north(ALONG)), input = () => look(f.w, 0);
    f.go(input, () => f.left.length > 0);
    const spot = f.wave.members[0].point.floor;
    const beside = () => {
      Object.assign(f.w.player.pos, { x: spot.x, y: 0, z: spot.z - 1.6 });
      return input();
    };
    f.go(beside, () => f.since() >= 8);
    expect(f.landed.size).toBe(6);
    for (const e of f.told()) expect(e.time - f.landed.get(e.p.enemyId as number)!, `${String(e.p.enemyId)}`).toBeGreaterThanOrEqual(1 - 1e-6);
    // (and the quiet ends: he does begin something)
    expect(f.told().length).toBeGreaterThan(0);
    expect(f.told()[0].time - Math.min(...f.landed.values())).toBeLessThan(4);
  }, 30_000);

  it('a group without a shared turn is refused, not sent down without its quiet', () => {
    // GUARDS step: `if (!squadFor(ctx.physics, groupId).turn) throw`
    const level = court(false), w = setupReal([], at(0, 0, 0), level) as unknown as World;
    const wave = new WallWave({ groupId: GROUP, ids: IDS, points: north(ALONG) }, (s) => new NinjaActor(s, { shuriken: createCombatKit().shuriken }, level));
    expect(() => wave.step(w.sim.context(look(w, 0), FIXED_DT))).toThrow(/shared turn/);
  });

  it('8 m wall and 18 m wall both take 1.5 to 2.5 s from leaving the top to touching the floor (Lead 3aed0ee3)', () => {
    // GUARDS outward(): descentDuration clamped to [WALL_WAVE.descentMin, WALL_WAVE.descentMax]
    for (const h of [8, 18]) {
      const level: Level = {
        ...flatLevel([solid(box3(-20, 0, 20, 19, h, 21))]),
        battles: [{ groupId: GROUP, gap: 0.4 }],
      };
      const pts: DescentPoint[] = ALONG.map((x) => ({ top: at(x, h, 20.5), floor: at(x, 0, 17.5), yaw: Math.PI }));
      const w = setupReal([], at(0, 0, 0), level) as unknown as World;
      const shuriken = createCombatKit().shuriken;
      const wave = new WallWave({ groupId: GROUP, ids: IDS, points: pts }, (s) => new NinjaActor(s, { shuriken }, level));
      for (let i = 0; i < 60 * 10 && wave.state().phase !== 'down'; i++) {
        const inp = look(w, 0);
        if (h === 18) { inp.cameraPitch = 0.5; inp.aimDir = { x: 0, y: Math.sin(0.5), z: Math.cos(0.5) }; }
        wave.step(w.sim.context(inp, FIXED_DT));
        w.step(inp);
      }
      expect(wave.members.length, `h=${h}`).toBe(6);
      for (const m of wave.members) {
        expect(m.leftAt, `h=${h} left`).not.toBeNull();
        expect(m.landedAt, `h=${h} landed`).not.toBeNull();
        const dur = m.landedAt! - m.leftAt!;
        expect(dur, `h=${h} m=${m.ninja.id}: ${dur.toFixed(2)} s`).toBeGreaterThanOrEqual(WALL_WAVE.descentMin - 0.05);
        expect(dur, `h=${h} m=${m.ninja.id}: ${dur.toFixed(2)} s`).toBeLessThanOrEqual(WALL_WAVE.descentMax + 0.05);
      }
    }
  }, 30_000);

  it('holds the wave standing on a 60 m slideTop wall top for the full 2 s sign with small groundHeight cost, then leaps and lands cleanly (Garrison 4170fd79, 85b9119c)', () => {
    // GUARDS drive() slideTop sign hold + standing view + ninja.ts pinnedOnWall (skips offTrunkTop during sign) + sign() leap without physics grounded
    const wall = { ...solid(box3(-30, 0, 20, 30, 11, 21)), slideTop: true };
    const level: Level = { ...flatLevel([wall]), battles: [{ groupId: GROUP, gap: 0.4 }] };
    prepareNav(level); // (as the real game does at level load, so the count below measures per-step cost alone)
    const pts: DescentPoint[] = ALONG.map((x) => ({ top: at(x, 11, 20.5), floor: at(x, 0, 17.5), yaw: Math.PI }));
    const w = setupReal([], at(0, 0, 0), level) as unknown as World;
    const shuriken = createCombatKit().shuriken;
    const wave = new WallWave({ groupId: GROUP, ids: IDS, points: pts }, (s) => new NinjaActor(s, { shuriken }, level));
    let sawStanding = false;
    let maxGhPerStep = 0;
    const origGh = w.sim.physics.groundHeight.bind(w.sim.physics);
    let ghCalls = 0;
    w.sim.physics.groundHeight = (...args) => { ghCalls++; return origGh(...args); };
    for (let i = 0; i < 60 * 8 && wave.state().phase !== 'down'; i++) {
      const inp = look(w, 0);
      ghCalls = 0;
      wave.step(w.sim.context(inp, FIXED_DT));
      w.step(inp);
      if (ghCalls > maxGhPerStep) maxGhPerStep = ghCalls;
      if (i === 60) {
        // 1.0 s into the 2.0 s sign: every red is still on the slideTop wall top and looks standing
        expect(wave.state().phase).toBe('sign');
        for (const m of wave.members) {
          expect(m.ninja.pos.y).toBeCloseTo(11, 2);
          const v = m.ninja.view();
          expect(v.grounded).toBe(true);
          expect(v.anim).not.toBe('fall');
        }
        sawStanding = true;
      }
    }
    expect(maxGhPerStep, 'groundHeight calls/step during 6-red sign + coming on 60 m slideTop wall').toBeLessThan(80);
    expect(sawStanding).toBe(true);
    expect(wave.state().phase).toBe('down');
    for (const m of wave.members) {
      expect(m.leftAt! - wave.state().signAt!).toBeGreaterThanOrEqual(WALL_WAVE.signTime - 0.05);
      expect(m.landedAt! - m.leftAt!).toBeGreaterThanOrEqual(WALL_WAVE.descentMin - 0.05);
      expect(m.landedAt! - m.leftAt!).toBeLessThanOrEqual(WALL_WAVE.descentMax + 0.05);
    }
  }, 30_000);

  it('struck in sign or in coming while still on a slideTop top: thrown off onto the garden side or fallen, never alive behind the wall (Lead 54c284c7)', () => {
    // GUARDS drive(): a blow drops pinnedOnWall so he is thrown off, and outward/knockback brings him down on the garden side (z < 20) or fallen
    for (const when of ['sign', 'coming'] as const) {
      const wall = { ...solid(box3(-30, 0, 20, 30, 11, 21)), slideTop: true };
      const level: Level = { ...flatLevel([wall]), battles: [{ groupId: GROUP, gap: 0.4 }] };
      const pts: DescentPoint[] = ALONG.map((x) => ({ top: at(x, 11, 20.5), floor: at(x, 0, 17.5), yaw: Math.PI }));
      const w = setupReal([], at(0, 0, 0), level) as unknown as World;
      const shuriken = createCombatKit().shuriken;
      const wave = new WallWave({ groupId: GROUP, ids: IDS, points: pts }, (s) => new NinjaActor(s, { shuriken }, level));
      let struck = false;
      for (let i = 0; i < 60 * 9 && wave.state().phase !== 'down'; i++) {
        const inp = look(w, 0);
        wave.step(w.sim.context(inp, FIXED_DT));
        if (!struck && wave.members.length > 0 && wave.members[0].phase === when && (when === 'sign' ? i === 40 : wave.members[0].ninja.pos.y > 11 - WALL_WAVE.offTop)) {
          const target = wave.members[0].ninja;
          // Strike from slightly behind the wall top (knocking toward garden side z < 20)
          deliverHit(w.sim.context(inp, FIXED_DT), target, makeHit({ id: w.player.id, pos: at(target.pos.x, target.pos.y, 21.5) }, target, { kind: 'shuriken', damage: 1, knockback: 3 }));
          struck = true;
        }
        w.step(inp);
      }
      expect(struck, when).toBe(true);
      const m = wave.members[0];
      expect(m.phase === 'down' || m.phase === 'dead', `${when}: settled`).toBe(true);
      if (m.ninja.alive()) expect(m.ninja.pos.z, `${when}: on garden side, never behind outer wall`).toBeLessThan(20);
    }
  }, 30_000);

  it('across 20 waves on a slideTop wall, every member is down or dead within 4 s of his sign ending (Lead 54c284c7)', () => {
    // GUARDS drive() + outward(): no red is ever left standing on the wall top
    const wall = { ...solid(box3(-30, 0, 20, 30, 11, 21)), slideTop: true };
    const level: Level = { ...flatLevel([wall]), battles: [{ groupId: GROUP, gap: 0.4 }] };
    const pts: DescentPoint[] = ALONG.map((x) => ({ top: at(x, 11, 20.5), floor: at(x, 0, 17.5), yaw: Math.PI }));
    for (let k = 0; k < 20; k++) {
      const w = setupReal([], at((k % 5) * 2 - 4, 0, 0), level) as unknown as World;
      const shuriken = createCombatKit().shuriken;
      const wave = new WallWave({ groupId: GROUP, ids: IDS, points: pts }, (s) => new NinjaActor(s, { shuriken }, level));
      for (let i = 0; i < 60 * 7 && wave.state().phase !== 'down'; i++) {
        const inp = look(w, 0);
        wave.step(w.sim.context(inp, FIXED_DT));
        w.step(inp);
      }
      const signEnd = (wave.state().signAt ?? 0) + WALL_WAVE.signTime;
      for (const m of wave.members) {
        expect(m.phase === 'down' || m.phase === 'dead', `wave ${k} id ${m.ninja.id}`).toBe(true);
        if (m.landedAt !== null) expect(m.landedAt - signEnd, `wave ${k} id ${m.ninja.id}`).toBeLessThanOrEqual(4);
      }
    }
  }, 60_000);
});
