// THE UNSTUCK NET (the Lead's pick fc778d7c: "a fall must never end or strand a run"). A body wedged where it can make no
// progress — airborne in place (a V crease), or boxed in on the ground with three headings tried — is returned to safe
// ground within 2.5 s, with no damage, by the deep-water return's path; ordinary play never triggers it.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { GateController } from '../../core/gates';
import { buildAscent } from '../../world/ascent/build';
import { buildJourney } from '../../world/ascent/journey';
import { jz } from '../../world/stretch'; // the stretch: an OLD z (as pinned here) → the journey's z
import { createPlayer, type Player } from './index';
import { FOOT_HEIGHTS, FOOT_NX, FOOT_NZ, FOOT_STEP, FOOT_TREADS, FOOT_X0, FOOT_Z0 } from './stairFootFixture.data';
import { inp, rig, type InputSpec } from './testkit';

/** Journey seed 1, built ONCE for the whole file (CI on a slow runner timed out building it per case — the captain on
 *  #408); every use gets its own copy. */
let journey1Cache: Level | null = null;
const journey1 = (): Level => structuredClone((journey1Cache ??= buildJourney(1)));
/** The live-level rows' explicit timeout (CI's runner is slow; the default 30 s is not enough there). */
const LIVE_MS = 180_000;

type P = Player & { unstuckReturns: number };
const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid =>
  ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', ...extra }) as Solid;
const lv = (solids: Solid[], extra: (l: Level) => void = () => {}) => (l: Level) => {
  l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
  extra(l);
};

/**
 * THE OLD POND STAIRS' FOOT, as a FIXTURE (the Lead, d1772c41: the live level no longer has the trap — #402 made the foot
 * posts round — so the pins of the user's bug must not depend on it): journey seed 1's terrain there, baked
 * (stairFootFixture.data.ts), its treads, and main-before-#402's colliders: the square foot posts #436 / #438
 * (x −41.16…−39.44 / −36.56…−34.84, z −78.70…−77.94, y 13.34…19.48) and the shrine walls #160 / #161 running to z −78.
 */
function stairFoot(): Level {
  const L = journey1();
  const at = (x: number, z: number) => {
    const i = Math.max(0, Math.min(FOOT_NX - 1, Math.round((x - FOOT_X0) / FOOT_STEP))), j = Math.max(0, Math.min(FOOT_NZ - 1, Math.round((z - FOOT_Z0) / FOOT_STEP)));
    return FOOT_HEIGHTS[j * FOOT_NX + i];
  };
  L.terrain = terrainFromFn(FOOT_X0, FOOT_Z0, FOOT_STEP, FOOT_NX, FOOT_NZ, at);
  L.rivers = []; L.zones = []; L.decor = []; L.forts = []; L.checkpoints = []; L.spawns.enemies = [];
  L.solids = [
    ...FOOT_TREADS.map((b, k) => S(9000 + k, b[0], b[1], b[2], b[3], b[4], b[5], { tag: 'temple-step' })),
    S(436, -41.16, 13.34, -78.7, -39.44, 19.48, -77.94, { tag: 'wall-post' }), S(438, -36.56, 13.34, -78.7, -34.84, 19.48, -77.94, { tag: 'wall-post' }),
    S(160, -41.1, 13.4, -92, -39.5, 19.42, -78, { tag: 'shrine-wall' }), S(161, -36.5, 13.4, -92, -34.9, 19.42, -78, { tag: 'shrine-wall' }),
  ];
  L.spawns.player = { x: -38, y: 14, z: -88 };
  L.bounds = box3(FOOT_X0, -10, FOOT_Z0, FOOT_X0 + (FOOT_NX - 1) * FOOT_STEP, 80, FOOT_Z0 + (FOOT_NZ - 1) * FOOT_STEP);
  return L;
}

/** A real level, a player placed at `at`; `script(k)` for up to `secs`; the returns, hp and where he ends. */
function onLevel(L: Level, at: { x: number; y: number; z: number }, script: (k: number) => InputSpec, secs: number) {
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { ...at }, yaw: 0 }) as P;
  sim.add(p);
  p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
  const hp0 = p.health.hp;
  let returnedAt = -1;
  for (let k = 0; k < Math.round(secs / FIXED_DT); k++) {
    sim.step(inp(script(k)), FIXED_DT);
    if (p.unstuckReturns > 0 && returnedAt < 0) returnedAt = (k + 1) * FIXED_DT;
  }
  return { p, returnedAt, hp0, sim };
}
/** Push in turn toward +z, +x, −z, −x (0.3 s each) — a player trying every way out. */
const turnAbout = (k: number): InputSpec => ({ yaw: (Math.floor(k / 18) % 4) * (Math.PI / 2), down: ['forward'] as Action[] });

describe('the unstuck net: a wedged body is returned to safe ground', () => {
  it('the user\'s spot: the Pond stairs\' foot on the journey (seed 1, airborne in a V crease) — returned within 2.5 s, no damage', { timeout: LIVE_MS }, () => {
    const r = onLevel(stairFoot(), { x: -34.7, y: 15.51, z: -77.8 }, () => ({}), 4); // (the measured crease: airborne in place; the world coder's (−34.5, 15.81, −77.75) traps only a body ARRIVING pressed into post #438)
    expect(r.returnedAt, 'returned').toBeGreaterThan(0);
    expect(r.returnedAt).toBeLessThanOrEqual(2.5);
    expect(r.p.health.hp, 'no damage').toBe(r.hp0);
    expect(Math.hypot(r.p.pos.x + 34.7, r.p.pos.z + 77.8), 'moved off the crease').toBeGreaterThan(0.3);
    expect(r.p.body.grounded, 'on ground').toBe(true);
  });
  it('every return emits GameEvents.playerReturned with its reason (unstuck, water, hazard) at the pose', { timeout: LIVE_MS }, () => {
    // unstuck
    const u = onLevel(stairFoot(), { x: -34.7, y: 15.51, z: -77.8 }, () => ({}), 0);
    const seen: { pos: { x: number; y: number; z: number }; reason: string }[] = [];
    u.sim.events.on('playerReturned', (e) => seen.push(e));
    for (let k = 0; k < 180; k++) u.sim.step(inp({}), FIXED_DT);
    expect(seen.map((e) => e.reason)).toEqual(['unstuck']);
    expect(Math.hypot(seen[0].pos.x - u.p.pos.x, seen[0].pos.z - u.p.pos.z)).toBeLessThan(0.05);
    // water and a kill volume (a road with deep water, then with a kill volume)
    for (const kind of ['deepWater', 'killVolume'] as const) {
      const road = (l: Level) => {
        l.terrain = terrainFromFn(-40, -20, 1, 81, 141, () => 0); l.rivers = []; l.solids = []; l.decor = []; l.forts = []; l.spawns.enemies = [];
        l.zones = [{ id: 701, kind, box: box3(-40, -2, 82.6, 40, 3, 90) } as never];
        l.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: 2 } }]; l.bounds = box3(-60, -30, -30, 60, 60, 140);
      };
      const r = rig({ x: 0, y: 0, z: 10 }, { level: road });
      const got: string[] = []; r.sim.events.on('playerReturned', (e) => got.push(e.reason));
      r.run(10, {});
      r.p.teleport({ x: 0, y: 0, z: 85 }, r.sim.context(inp({}), 1 / 60));
      r.run(20, {});
      expect(got, kind).toEqual([kind === 'deepWater' ? 'water' : 'hazard']);
    }
  });
  it('the village flight\'s pocket (a body placed inside the gate post, grounded and boxed in) — pushing every way, returned within 2.5 s', { timeout: LIVE_MS }, () => {
    const r = onLevel(journey1(), { x: 24.64, y: 67.89, z: jz(718.3) }, turnAbout, 4);
    expect(r.returnedAt, 'returned').toBeGreaterThan(0);
    expect(r.returnedAt).toBeLessThanOrEqual(2.5);
    expect(r.p.health.hp).toBe(r.hp0);
  });
  it('today\'s great stair (buildAscent seed 1): a body placed sliding on the face west of seal post #397 — returned within 2.5 s', { timeout: LIVE_MS }, () => {
    const r = onLevel(buildAscent(1), { x: 38.0, y: 53.95, z: 155.18 }, () => ({}), 4);
    // (if this body slides off by itself it is not stuck — either way it must not stay there)
    const off = Math.hypot(r.p.pos.x - 38.0, r.p.pos.z - 155.18) > 0.3 || Math.abs(r.p.pos.y - 53.95) > 0.3;
    expect(off, `still at the slide after 4 s (returns ${r.p.unstuckReturns})`).toBe(true);
    if (r.p.unstuckReturns > 0) expect(r.returnedAt).toBeLessThanOrEqual(2.5);
    expect(r.p.health.hp).toBe(r.hp0);
  });
});

describe('the unstuck net never fires in ordinary play', () => {
  it('standing idle 10 s', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    r.run(600, {});
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('pushing into a wall on flat ground 10 s (one heading)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1, -10, 0, 1, 10, 4, 2)]) });
    r.run(600, { yaw: 0, down: ['forward'] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('pushing into a flat wall, then turning: he moves', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1, -10, 0, 1, 10, 4, 2)]) });
    for (let k = 0; k < 600; k++) r.step(turnAbout(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a 10 s wall slide down a tall face', () => {
    const r = rig({ x: 0, y: 60, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 80, 2)]), settle: 0 });
    r.run(600, { yaw: 0, down: ['forward'] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a ledge hang held 10 s', () => {
    const r = rig({ x: 0, y: 0, z: 9.3 }, { level: lv([S(1, -3, 0, 10, 3, 3, 11)]) });
    r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
    expect(r.p.motor.mode).toBe('ledgeHang');
    r.run(600, {});
    expect(r.p.motor.mode).toBe('ledgeHang');
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a climb, holding still on the face 10 s', () => {
    const r = rig({ x: 0, y: 0, z: 1.0 }, { level: lv([S(1, -3, 0, 2, 3, 12, 3, { climbable: true })]) });
    for (let k = 0; k < 120 && r.p.motor.mode !== 'climb'; k++) r.step({ yaw: 0, down: ['forward', 'jump'], pressed: k === 2 ? ['jump'] : [] });
    expect(r.p.motor.mode).toBe('climb');
    r.run(600, {});
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('swimming in place 10 s', () => {
    const river = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (_x, z) => (z > 5 ? -3 : 0));
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
    };
    const r = rig({ x: 0, y: -1, z: 20 }, { level: lv([], river) });
    r.run(40, {});
    expect(r.p.motor.mode).toBe('swim');
    r.run(600, {});
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a long ordinary run (7200 ticks of running, jumping, turning on the test level) never returns him', () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    for (let k = 0; k < 7200; k++) r.step({ yaw: Math.sin(k / 240) * 3, down: ['forward', ...(k % 300 < 150 ? ['sprint'] : [])] as Action[], pressed: k % 97 === 0 ? ['jump'] : k % 211 === 0 ? ['dodge'] : [] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
});

describe('in a sealed fort the return stays inside the seal box', () => {
  it('the Ronin\'s sealed court: last safe ground and shore outside, the return pose is inside his box', { timeout: LIVE_MS }, () => {
    const L = journey1();
    const f = L.forts.find((q) => q.id === 3)!;
    const box = f.sealInside ?? f.courtyard;
    const sim = new Sim(L);
    const gc = new GateController(sim, { swing: false });
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const p = createPlayer({ spawn: { x: cx, y: 60, z: cz }, yaw: 0 });
    sim.add(p);
    p.respawn({ x: cx, y: sim.physics.groundHeight(cx, cz, 70).y, z: cz }, sim.context(emptyInput(), FIXED_DT));
    sim.events.emit('bossEngaged', { enemyId: 999_999, fortId: f.id, name: 'Ronin' } as never);
    for (let k = 0; k < 120; k++) { sim.step(emptyInput(), FIXED_DT); gc.step(); }
    expect(sim.physics.dynamicSolids().some((s) => s.group === f.id), 'his court is sealed').toBe(true);
    // the last safe ground and the shore OUTSIDE (on his approach): a plain return would take him out of the fight
    const out = { x: 41, y: sim.physics.groundHeight(41, 480, 70).y, z: 480 };
    const m = p.body as unknown as { lastSafe: { x: number; y: number; z: number }; shore: { x: number; y: number; z: number } };
    m.lastSafe = { ...out }; m.shore = { ...out };
    // ... and the checkpoint he last reached outside too: the last resort is never a checkpoint outside a sealed fight
    (p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { ...out };
    const pose = (p as unknown as { unstuckPose(ctx: unknown): { x: number; y: number; z: number } | null }).unstuckPose(sim.context(emptyInput(), FIXED_DT));
    expect(pose, 'a pose').not.toBeNull();
    expect(pose!.x >= box.min.x && pose!.x <= box.max.x && pose!.z >= box.min.z && pose!.z <= box.max.z, `inside his seal box: (${pose!.x.toFixed(2)}, ${pose!.z.toFixed(2)})`).toBe(true);
  });
});


/** The second, MODE-INDEPENDENT test (the Lead, 8e99d5fd): trying to leave (≥ 3 heading quadrants, ≥ 2 of jump / dodge /
 *  let-go) for 3.0 s and nothing moves him (< 0.3 m) → returned, whatever the mode. */
const mash = (k: number): InputSpec => {
  const qn = Math.floor(k / 18) % 4; // a heading quadrant every 0.3 s
  const esc = k % 40 === 5 ? ['jump'] : k % 40 === 18 ? ['dodge'] : k % 40 === 31 ? ['sneak'] : [];
  return { yaw: 0, move: [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }][qn], down: [] as Action[], pressed: esc as Action[] };
};
function hangRig(ceiling = false) {
  const r = rig({ x: 0, y: 0, z: 9.3 }, { level: lv([S(1, -3, 0, 10, 3, 3, 11), ...(ceiling ? [S(2, -3, 4.6, 8.5, 3, 5.6, 12)] : [])]) });
  r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
  r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
  expect(r.p.motor.mode).toBe('ledgeHang');
  return r;
}
describe('the net\'s second test: trying to leave and nothing moves him (any mode)', () => {
  it('a STUCK hang (its release blocked: a test-only stub of the hang step) with key-mashing → returned at 3.0 s, no damage', () => {
    const r = hangRig();
    // a hang that will not release, mantle or jump away: every hang step only holds him (the trap the net must not miss)
    (r.p.motor as unknown as { ledgeHangStep: (k: unknown) => void }).ledgeHangStep = function (this: { vel: { x: number; y: number; z: number }; grounded: boolean }) {
      this.vel.x = this.vel.y = this.vel.z = 0;
      this.grounded = false;
    };
    const hp0 = r.p.health.hp, at = { ...r.p.pos };
    let back = -1;
    for (let k = 0; k < 300 && back < 0; k++) { r.step(mash(k)); if ((r.p as P).unstuckReturns > 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
    expect(back).toBeGreaterThanOrEqual(3.0 - FIXED_DT - 1e-6); // (the 3.0 s window includes the step before the mashing began)
    expect(back).toBeLessThanOrEqual(3.0 + 2 * FIXED_DT);
    expect(r.p.health.hp, 'no damage').toBe(hp0);
    expect(r.p.motor.mode, 'no longer in the hang').not.toBe('ledgeHang');
    expect(Math.hypot(r.p.pos.x - at.x, r.p.pos.y - at.y, r.p.pos.z - at.z), 'moved off the stuck hang').toBeGreaterThan(0.3);
  });
  it('the same stub, idle or ONE direction held 10 s: never (he is not trying every way out)', () => {
    for (const spec of [{}, { move: { x: 0, y: -1 } }, { move: { x: 1, y: 0 } }] as InputSpec[]) {
      const r = hangRig();
      (r.p.motor as unknown as { ledgeHangStep: () => void }).ledgeHangStep = function (this: { vel: { x: number; y: number; z: number }; grounded: boolean }) { this.vel.x = this.vel.y = this.vel.z = 0; this.grounded = false; };
      r.run(600, spec);
      expect((r.p as P).unstuckReturns, JSON.stringify(spec)).toBe(0);
    }
  });
  it('a normal hang 10 s: held back, pushing left and right in turn (2 quadrants; this motor has no shimmy): 0 returns', () => {
    const a = hangRig(true); a.run(600, { move: { x: 0, y: -1 } }); expect(a.p.motor.mode).toBe('ledgeHang'); expect((a.p as P).unstuckReturns).toBe(0);
    const b = hangRig(true); for (let k = 0; k < 600; k++) b.step({ move: { x: k % 60 < 30 ? 1 : -1, y: 0 } }); expect(b.p.motor.mode).toBe('ledgeHang'); expect((b.p as P).unstuckReturns).toBe(0);
  });
  it('MASHING on a NORMAL hang: let-go / the mantle move him — 0 returns', () => {
    const r = hangRig();
    for (let k = 0; k < 600; k++) r.step(mash(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a climb 10 s with one direction held (up): 0; a wall slide down a tall face with one direction: 0', () => {
    const c = rig({ x: 0, y: 0, z: 1.0 }, { level: lv([S(1, -3, 0, 2, 3, 40, 3, { climbable: true })]) });
    for (let k = 0; k < 120 && c.p.motor.mode !== 'climb'; k++) c.step({ yaw: 0, down: ['forward', 'jump'], pressed: k === 2 ? ['jump'] : [] });
    expect(c.p.motor.mode).toBe('climb');
    c.run(600, { yaw: 0, down: ['forward'] });
    expect((c.p as P).unstuckReturns).toBe(0);
    const w = rig({ x: 0, y: 60, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 80, 2)]), settle: 0 });
    w.run(600, { yaw: 0, move: { x: 1, y: 0 }, down: ['forward'] });
    expect((w.p as P).unstuckReturns).toBe(0);
  });
  it('swimming 10 s: idle, one direction held, and MASHING (he moves): 0 returns', () => {
    const river = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (_x, z) => (z > 5 ? -3 : 0));
      l.rivers = [{ points: [{ x: -60, y: 20 }, { x: 60, y: 20 }], widths: [30, 30], surfaceY: [0, 0], flow: 0 }];
    };
    for (const f of [() => ({}), () => ({ move: { x: 1, y: 0 } }), mash] as ((k: number) => InputSpec)[]) {
      const r = rig({ x: 0, y: -1, z: 20 }, { level: lv([], river) });
      r.run(40, {});
      expect(r.p.motor.mode).toBe('swim');
      for (let k = 0; k < 600; k++) r.step(f(k));
      expect((r.p as P).unstuckReturns).toBe(0);
    }
  });
  it('mashing on open flat ground 10 s (he moves): 0 returns', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    for (let k = 0; k < 600; k++) r.step(mash(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
});

/** The Lead's 8789395e: A RETURN MUST ACTUALLY MOVE HIM — a trail of safe poses; the return goes ≥ 1.0 m (plan) from the
 *  stuck spot or not at all; boxed in on the ground needs ALL FOUR quadrants. */
describe('the return moves him: the trail, ≥ 1.0 m, four quadrants', () => {
  // a U pocket exactly one body wide (0.72 m), its mouth open to −z: walls x ±0.36…±1.36, back z 0.5…1.5
  const U = [S(1, -1.36, 0, -3, -0.36, 14, 1.5), S(2, 0.36, 0, -3, 1.36, 14, 1.5), S(3, -1.36, 0, 0.5, 1.36, 14, 1.5)]; // (14 m: no climbing out)
  const pushes = (qs: number[]) => (k: number): InputSpec => ({ yaw: qs[Math.floor(k / 18) % qs.length] * (Math.PI / 2), down: ['forward'] as Action[] });
  function intoPocket() {
    const r = rig({ x: 0, y: 0, z: -6 }, { level: lv(U) });
    r.run(150, { yaw: 0, down: ['forward'] }); // walk in to the back wall
    expect(r.p.pos.z, 'at the back of the pocket').toBeGreaterThan(-0.1);
    return r;
  }
  it('the U pocket, pushing only its three walls (+z, +x, −x) 10 s: 0 returns (the fourth side is open)', () => {
    const r = intoPocket();
    for (let k = 0; k < 600; k++) r.step(pushes([0, 1, 3])(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a CLOSED pocket (its mouth shut behind him), all four quadrants tried: returned ONCE, ≥ 1.0 m away, onto his trail', () => {
    const r = intoPocket();
    const at = { ...r.p.pos };
    r.sim.physics.setDynamicSolids([S(9, -0.36, 0, -1.2, 0.36, 14, -0.27)]); // the mouth shut 0.1 m behind his back
    const seen: string[] = []; let to = { x: 0, y: 0, z: 0 };
    r.sim.events.on('playerReturned', (e) => { seen.push(e.reason); to = { ...e.pos }; });
    let back = -1;
    for (let k = 0; k < 600; k++) { r.step(pushes([0, 1, 2, 3])(k)); if ((r.p as P).unstuckReturns > 0 && back < 0) back = (k + 1) * FIXED_DT; }
    // (after the return the pushes go on: out on the open ground he walks about freely, and is never returned again)
    expect(back, 'returned').toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(2.5);
    expect((r.p as P).unstuckReturns, 'once').toBe(1);
    expect(seen, 'one event per actual move').toEqual(['unstuck']);
    expect(Math.hypot(to.x - at.x, to.z - at.z), 'moved ≥ 1.0 m').toBeGreaterThanOrEqual(1.0 - 1e-6);
    expect(to.z, 'onto the trail he walked in by (outside the shut mouth)').toBeLessThan(-1.2);
    expect(Math.abs(to.x), 'on his trail (x 0)').toBeLessThan(0.05);
  });
  it('wedged where every trail pose is within 1.0 m: falls back to the shore / anchor — and with nothing ≥ 1.0 m away, never fires', () => {
    // a closed one-body box from the start: no trail beyond his own spot
    const box = [S(1, -1.36, 0, -1.36, -0.36, 14, 1.36), S(2, 0.36, 0, -1.36, 1.36, 14, 1.36), S(3, -0.36, 0, 0.36, 0.36, 14, 1.36), S(4, -0.36, 0, -1.36, 0.36, 14, -0.36)];
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv(box), settle: 2 });
    // (the shore follows him onto any walkable ground — it is his own spot here; the checkpoint anchor is 8.5 m off)
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 6, y: 0, z: 6 };
    let back = -1, to = { x: 0, y: 0, z: 0 };
    r.sim.events.on('playerReturned', (e) => { to = { ...e.pos }; });
    for (let k = 0; k < 300 && back < 0; k++) { r.step(pushes([0, 1, 2, 3])(k)); if ((r.p as P).unstuckReturns > 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
    expect(Math.hypot(to.x - 6, to.z - 6), `at the checkpoint anchor (${to.x.toFixed(2)}, ${to.z.toFixed(2)})`).toBeLessThan(1.0);
    // the same box with the shore, the checkpoint AND the spawn all inside it: nothing ≥ 1.0 m validates — no return, no event
    // (and everything outside the box is a kill volume, so no ring round the anchors finds ground beyond its walls)
    const kv = (id: number, x0: number, z0: number, x1: number, z1: number) => ({ id, kind: 'killVolume', box: box3(x0, -2, z0, x1, 20, z1) }) as never;
    const q = rig({ x: 0, y: 0, z: 0 }, { level: lv(box, (l) => { l.spawns.player = { x: 0, y: 0, z: 0 }; l.zones = [kv(801, -40, -40, -1.36, 40), kv(802, 1.36, -40, 40, 40), kv(803, -1.36, -40, 1.36, -1.36), kv(804, -1.36, 1.36, 1.36, 40)]; }), settle: 2 });
    (q.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 0, y: 0, z: 0 };
    const seen: string[] = []; q.sim.events.on('playerReturned', (e) => seen.push(e.reason));
    for (let k = 0; k < 360; k++) q.step(pushes([0, 1, 2, 3])(k));
    expect((q.p as P).unstuckReturns).toBe(0);
    expect(seen).toEqual([]);
  });
  it('the trail is kept consistent with a seal (the real GateController): sealed in, no pose outside his box; outside, none inside a sealed box', { timeout: LIVE_MS }, () => {
    const L = journey1();
    const f = L.forts.find((q) => q.id === 3)!;
    const box = f.sealInside ?? f.courtyard;
    const sim = new Sim(L);
    const gc = new GateController(sim, { swing: false });
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const p = createPlayer({ spawn: { x: cx, y: 60, z: cz }, yaw: 0 });
    sim.add(p);
    p.respawn({ x: cx, y: sim.physics.groundHeight(cx, cz, 70).y, z: cz }, sim.context(emptyInput(), FIXED_DT));
    sim.events.emit('bossEngaged', { enemyId: 999_999, fortId: f.id, name: 'Ronin' } as never);
    for (let k = 0; k < 120; k++) { sim.step(emptyInput(), FIXED_DT); gc.step(); }
    expect(sim.physics.dynamicSolids().some((s) => s.group === f.id), 'his court is sealed').toBe(true);
    const T = p as unknown as { trail: { x: number; y: number; z: number }[] };
    const inB = (v: { x: number; z: number }) => v.x >= box.min.x && v.x <= box.max.x && v.z >= box.min.z && v.z <= box.max.z;
    T.trail = [{ x: 41, y: 52, z: 480 }, { x: 41, y: 52, z: 484 }, { x: cx + 2, y: 52, z: cz }];
    sim.step(emptyInput(), FIXED_DT); gc.step();
    expect(T.trail.length, 'kept the pose inside').toBeGreaterThan(0);
    expect(T.trail.every(inB), `sealed in: ${JSON.stringify(T.trail)}`).toBe(true);
    // outside his sealed box (teleported out onto his approach, the seal still up): poses inside it are dropped
    p.teleport({ x: 41, y: sim.physics.groundHeight(41, 480, 70).y, z: 480 }, sim.context(emptyInput(), FIXED_DT));
    T.trail = [{ x: cx, y: 52, z: cz }, { x: 41, y: 52, z: 478 }];
    sim.step(emptyInput(), FIXED_DT); gc.step();
    if (sim.physics.dynamicSolids().some((s) => s.group === f.id)) expect(T.trail.some(inB), `outside: ${JSON.stringify(T.trail)}`).toBe(false);
  });
});

/** The Lead's d98b8f4a: the THIRD test, CONFINED (a bouncing body), and (b′) a jump in a blocked-mantle hang lets go. */
const mash4 = (k: number): InputSpec => {
  const qn = Math.floor(k / 20) % 4; // every stick quadrant, 0.33 s each, round and round
  return { yaw: 0, move: [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }][qn], down: (k % 30 < 12 ? ['jump'] : []) as Action[], pressed: (k % 30 === 0 ? ['jump'] : k % 90 === 45 ? ['dodge'] : []) as Action[] };
};
describe('the net\'s third test: CONFINED (bouncing in place)', () => {
  it('the reviewer\'s 12 m pocket (0.72 m wide), mouth shut behind him, mashing every way: returned ONCE by 8.1 s, onto his trail outside', () => {
    const U = [S(1, -1.36, 0, -3, -0.36, 12, 1.5), S(2, 0.36, 0, -3, 1.36, 12, 1.5), S(3, -1.36, 0, 0.5, 1.36, 12, 1.5)];
    const r = rig({ x: 0, y: 0, z: -7 }, { level: lv(U) });
    r.run(180, { yaw: 0, down: ['forward'] });
    r.sim.physics.setDynamicSolids([S(9, -0.36, 0, -1.6, 0.36, 12, -0.4)]);
    let to = { x: 0, y: 0, z: 0 }; r.sim.events.on('playerReturned', (e) => { to = { ...e.pos }; });
    let back = -1;
    for (let k = 0; k < 600; k++) { r.step(mash4(k)); if ((r.p as P).unstuckReturns > 0 && back < 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
    expect(back).toBeLessThanOrEqual(8.1 + 1e-6);
    expect((r.p as P).unstuckReturns, 'once').toBe(1);
    expect(to.z, 'onto his trail outside the shut mouth').toBeLessThan(-1.6);
  });
  it('a 3 m pocket: he mantles out — 0 returns', () => {
    const U = [S(1, -1.36, 0, -3, -0.36, 3, 1.5), S(2, 0.36, 0, -3, 1.36, 3, 1.5), S(3, -1.36, 0, 0.5, 1.36, 3, 1.5)];
    const r = rig({ x: 0, y: 0, z: -7 }, { level: lv(U) });
    r.run(180, { yaw: 0, down: ['forward'] });
    r.sim.physics.setDynamicSolids([S(9, -0.36, 0, -1.6, 0.36, 3, -0.4)]);
    for (let k = 0; k < 600; k++) r.step(mash4(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('a wall-kick loop between two 14 m faces 1.2 m apart (closed ends), mashing: returned', () => {
    const C = [S(1, -1.6, 0, -3, -0.6, 14, 3), S(2, 0.6, 0, -3, 1.6, 14, 3), S(3, -0.6, 0, -1.0, 0.6, 14, -0.6), S(4, -0.6, 0, 0.6, 0.6, 14, 1.0)];
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv(C), settle: 2 });
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 6, y: 0, z: 6 };
    let back = -1;
    for (let k = 0; k < 720 && back < 0; k++) { r.step(mash4(k)); if ((r.p as P).unstuckReturns > 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
  });
  // LEGITIMATE play with four-direction mashing and jump / dodge presses, 10 s each: never returned
  const legit: [string, Solid[], { x: number; y: number; z: number }, ((l: Level) => void) | undefined][] = [
    ['standing on a 0.8 m pillar top (2 m tall)', [S(1, -0.4, 0, -0.4, 0.4, 2, 0.4)], { x: 0, y: 2, z: 0 }, undefined],
    ['in a 1.5 m dead-end alcove (3 m walls)', [S(1, -1.75, 0, -3, -0.75, 3, 1.5), S(2, 0.75, 0, -3, 1.75, 3, 1.5), S(3, -1.75, 0, 0.5, 1.75, 3, 1.5)], { x: 0, y: 0, z: -0.3 }, undefined],
    ['on a watchtower\'s 2 m top (6 m up)', [S(1, -1, 0, -1, 1, 6, 1)], { x: 0, y: 6, z: 0 }, undefined],
  ];
  for (const [name, solids, at, extra] of legit) it(`legitimate: ${name}, mashing 10 s: 0 returns`, () => {
    const r = rig(at, { level: lv(solids, extra), settle: 4 });
    for (let k = 0; k < 600; k++) r.step(mash4(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: treading water in a 2 m pool, mashing 10 s: 0 returns', () => {
    const pool = (l: Level) => {
      l.terrain = terrainFromFn(-60, -60, 1, 121, 121, (x, z) => (Math.abs(x) < 1 && Math.abs(z) < 1 ? -3 : 0));
      l.rivers = [{ points: [{ x: -1, y: 0 }, { x: 1, y: 0 }], widths: [2, 2], surfaceY: [0, 0], flow: 0 }];
    };
    const r = rig({ x: 0, y: -1, z: 0 }, { level: lv([], pool), settle: 30 });
    for (let k = 0; k < 600; k++) r.step(mash4(k));
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: hanging by choice 10 s (no escape presses), and attacking in place with all four directions: 0 returns', { timeout: LIVE_MS }, () => {
    const h = hangRig(true); h.run(600, {}); expect((h.p as P).unstuckReturns).toBe(0);
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    for (let k = 0; k < 600; k++) r.step({ yaw: 0, move: [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }][Math.floor(k / 20) % 4], pressed: (k % 12 === 0 ? ['attack'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
});

describe('(b′) a jump in a hang whose mantle is BLOCKED lets go, and that ledge is not re-grabbed until he lands / swims / moves 1 m', () => {
  // Built fixture (replaces the old footbridge #187 coordinates removed by #733): a ledge at y = 3.0 (face z = 10) with an
  // overhanging lintel at y = 3.3..4.5 right in front of the face (z = 8.8..10.0). ledgeAhead finds free room on top (z = 10.75)
  // so he grabs ledgeHang, while tryMantle's vertical rise in front of the face is blocked by the lintel.
  function blockedHang(floorY = 0) {
    // Lintel sits 0.45 m in front of the rim (z = 8.4..9.55) so the rim itself is free for ledgeAhead, while
    // tryMantle's vertical rise in front of the face hits the lintel (exercises the blocked-mantle let-go fallback).
    const solids = [S(1, -3, 0, 10, 3, 3, 12), S(2, -3, 3.3, 8.4, 3, 4.5, 9.55)];
    if (floorY > 0) solids.push(S(3, -3, 0, 7, 3, floorY, 10));
    const r = rig({ x: 0, y: floorY, z: 9.3 }, { level: lv(solids) });
    let hung = false;
    for (let k = 0; k < 80 && !hung; k++) {
      r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: k === 1 ? ['jump'] : [] });
      hung = r.p.motor.mode === 'ledgeHang';
    }
    return { r, hung };
  }
  it('a blocked hang over open ground (replaces #187 east end): jump → lets go and stays off, mashing included', () => {
    const { r, hung } = blockedHang(0);
    expect(hung, 'a hang on the blocked ledge').toBe(true);
    const ledge = (r.p.body as unknown as { ledge: { solid: { id: number } } }).ledge.solid.id;
    r.run(12, {}); // (past ledgeHangMin)
    r.step({ pressed: ['jump'] });
    expect(r.p.motor.mode, `let go of #${ledge}`).not.toBe('ledgeHang');
    let rehung = 0;
    for (let k = 0; k < 240; k++) {
      r.step({ down: ['forward', 'jump'], pressed: k % 12 === 0 ? ['jump'] : [] });
      if (r.p.motor.mode === 'ledgeHang' && (r.p.body as unknown as { ledge: { solid: { id: number } } }).ledge.solid.id === ledge) rehung++;
    }
    expect(rehung, 'never back on that blocked ledge while mashing').toBe(0);
    expect(r.p.unstuckReturns).toBe(0);
  });
  it('a hang whose mantle is FREE: a jump mantles as today', () => {
    const r = rig({ x: 0, y: 0, z: 9.3 }, { level: lv([S(1, -3, 0, 10, 3, 3, 11)]) });
    r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
    r.run(12, {});
    r.step({ pressed: ['jump'] });
    expect(r.p.motor.mode).toBe('mantle');
  });
  it('a blocked hang stays a REST while he presses nothing (10 s)', { timeout: LIVE_MS }, () => {
    const r = hangRig(true); // (a ceiling over the ledge: the mantle is blocked)
    r.run(600, {});
    expect(r.p.motor.mode).toBe('ledgeHang');
  });
});

/** The Lead's 139ce8da: CONFINED OFF THE GROUND — the user's stair-foot loop (W held into post #438, jump mashed). */
describe('CONFINED off the ground: the user\'s stair-foot loop', () => {
  const loopScript = (yaw: number, per = 10) => (k: number): InputSpec => k < 60 ? { yaw, move: { x: 0, y: 1 } } : { yaw, move: { x: 0, y: 1 }, down: ['jump'] as Action[], pressed: ((k - 60) % per === 0 ? ['jump'] : (k - 60) % (per * 3) === 5 ? ['dodge'] : []) as Action[] };
  function atCrease(netOn: boolean) {
    const sim = new Sim(stairFoot());
    const p = createPlayer({ spawn: { x: -31, y: 20, z: -77.8 }, yaw: -Math.PI / 2 }) as P;
    sim.add(p);
    if (!netOn) (p as unknown as { unstuck: () => boolean }).unstuck = () => false;
    p.respawn({ x: -31.0, y: sim.physics.terrain.height(-31.0, -77.8) + 0.6, z: -77.8 }, sim.context(emptyInput(), FIXED_DT));
    for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
    return { sim, p };
  }
  it('THE BUG (net off, a pin; the OLD foot as a fixture): slide down the cut toward post #438 holding W, mash jump: he stays in the V the whole 10 s', () => {
    const { sim, p } = atCrease(false);
    const f = loopScript(-Math.PI / 2); const T: { x: number; z: number; g: boolean }[] = [];
    for (let k = 0; k < 660; k++) { sim.step(inp(f(k)), FIXED_DT); T.push({ x: p.pos.x, z: p.pos.z, g: p.body.grounded && p.body.mode === 'ground' }); }
    const w = T.slice(60); const xs = w.map((t) => t.x), zs = w.map((t) => t.z);
    const box = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    expect(box, 'never leaves a 2 m box in 10 s').toBeLessThan(2.0);
    expect(w.filter((t) => t.g).length / w.length, 'on walkable ground under 20 %').toBeLessThan(0.2);
    expect(Math.abs(w[w.length - 1].x + 34.49), 'against #438\'s east face').toBeLessThan(0.3);
  });
  it('the same script with the net: returned ONCE by 8.1 s of mashing onto his trail (the cut he slid down)', () => {
    const { sim, p } = atCrease(true);
    let to = { x: 0, y: 0, z: 0 }; sim.events.on('playerReturned', (e) => { to = { ...e.pos }; });
    const f = loopScript(-Math.PI / 2); let back = -1;
    for (let k = 0; k < 660; k++) { sim.step(inp(f(k)), FIXED_DT); if (p.unstuckReturns > 0 && back < 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
    expect(back - 1.0, 'by 8.1 s of the mashing (60 ticks of slide-in first)').toBeLessThanOrEqual(8.1 + 1e-6);
    expect(p.unstuckReturns, 'once').toBe(1);
    expect(Math.hypot(to.x + 34.49, to.z + 77.8), 'moved ≥ 1.0 m').toBeGreaterThanOrEqual(1.0);
  });
  it('the mirrored script at the WEST post #436 (the old foot, a fixture; from the west cut, facing +X): returned once by 8.1 s of mashing', { timeout: LIVE_MS }, () => {
    const sim = new Sim(stairFoot());
    const p = createPlayer({ spawn: { x: -44.2, y: 20, z: -78.4 }, yaw: Math.PI / 2 }) as P;
    sim.add(p);
    p.respawn({ x: -44.2, y: sim.physics.terrain.height(-44.2, -78.4) + 0.6, z: -78.4 }, sim.context(emptyInput(), FIXED_DT));
    for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
    const f = loopScript(Math.PI / 2); let back = -1;
    for (let k = 0; k < 660; k++) { sim.step(inp(f(k)), FIXED_DT); if (p.unstuckReturns > 0 && back < 0) back = (k + 1) * FIXED_DT; }
    expect(back, 'returned').toBeGreaterThan(0);
    expect(back - 1.0).toBeLessThanOrEqual(8.1 + 1e-6);
    expect(p.unstuckReturns).toBe(1);
  });
  // LEGITIMATE, 12 s each: 0 returns
  it('legitimate: a kick-pair ascent between two 14 m faces 3 m apart (W and jump, turning at each face)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1, -2.5, 0, -10, -1.5, 14, 10), S(2, 1.5, 0, -10, 2.5, 14, 10)]), settle: 4 });
    for (let k = 0; k < 720; k++) r.step({ yaw: Math.floor(k / 25) % 2 ? Math.PI / 2 : -Math.PI / 2, move: { x: 0, y: 1 }, down: ['jump'] as Action[], pressed: (k % 25 === 2 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: a wall-run chain along a long wall (sprint, jump, kick off and on)', () => {
    const r = rig({ x: 0, y: 0, z: -40 }, { level: lv([S(1, 1.0, 0, -50, 2.0, 6, 50)]), settle: 4 });
    for (let k = 0; k < 720; k++) r.step({ yaw: 0.25, move: { x: 0, y: 1 }, down: ['sprint', ...(k % 60 < 40 ? ['jump'] : [])] as Action[], pressed: (k % 60 === 1 || k % 60 === 35 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: a wall slide down an 8 m face, a jump at the bottom, then on along the wall (12 s)', () => {
    const r = rig({ x: 0, y: 8, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 9, 2)]), settle: 0 });
    let jumped = false;
    for (let k = 0; k < 720; k++) {
      const atFoot = r.p.motor.mode === 'ground' && !jumped;
      if (atFoot) jumped = true;
      r.step(jumped && !atFoot ? { yaw: Math.PI / 2, move: { x: 0, y: 1 } } : { yaw: 0, move: { x: 0, y: 1 }, pressed: (atFoot ? ['jump'] : []) as Action[] });
    }
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('W held into a PLAIN wall with jump mashed 12 s (the same wallSlide → ground → air loop): NOT returned — he can walk away (7 of 8 headings open)', () => {
    const r = rig({ x: 0, y: 8, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 9, 2)]), settle: 0 });
    for (let k = 0; k < 720; k++) r.step({ yaw: 0, move: { x: 0, y: 1 }, down: ['jump'] as Action[], pressed: (r.p.motor.mode === 'ground' && k % 20 === 0 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('the same into a 90° INSIDE CORNER of two 9 m walls, 12 s: NOT returned (5 of 8 headings open)', () => {
    const r = rig({ x: 0, y: 8, z: 0.6 }, { level: lv([S(1, -10, 0, 1, 10, 9, 2), S(2, 0.95, 0, -10, 2, 9, 2)]), settle: 0 });
    for (let k = 0; k < 720; k++) r.step({ yaw: Math.PI / 4, move: { x: 0, y: 1 }, down: ['jump'] as Action[], pressed: (r.p.motor.mode === 'ground' && k % 20 === 0 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('the enclosure probe: a plain wall 7 of 8 open, a 90° corner 5, the V at #438 and at #436 on main under 5, a closed 0.72 m pocket 0', { timeout: LIVE_MS }, () => {
    const open = (L: Level, x: number, z: number) => {
      const sim = new Sim(L); const p = createPlayer({ spawn: { x, y: 0, z }, yaw: 0 }); sim.add(p);
      return (p as unknown as { openHeadings(ctx: unknown, s: { x: number; y: number; z: number }): number }).openHeadings(sim.context(emptyInput(), FIXED_DT), { x, y: sim.physics.groundHeight(x, z, 60).y, z });
    };
    const flatL = (solids: Solid[]) => { const r = rig({ x: 0, y: 0, z: -20 }, { level: lv(solids) }); return r.sim.level; };
    expect(open(flatL([S(1, -10, 0, 0.36, 10, 6, 1.36)]), 0, 0)).toBe(7);
    expect(open(flatL([S(1, -10, 0, 0.36, 10, 6, 1.36), S(2, 0.36, 0, -10, 1.36, 6, 1.36)]), 0, 0)).toBe(5);
    expect(open(flatL([S(1, -1.36, 0, -3, -0.36, 12, 1.5), S(2, 0.36, 0, -3, 1.36, 12, 1.5), S(3, -1.36, 0, 0.5, 1.36, 12, 1.5), S(4, -0.36, 0, -1.6, 0.36, 12, -0.4)]), 0, 0.1)).toBe(0);
    expect(open(stairFoot(), -34.49, -78.65)).toBeLessThan(5);
    expect(open(stairFoot(), -41.51, -78.44)).toBeLessThan(5);
  });
  // the reviewer's TERRAIN NOTCH (r52b): a corner of angle θ with 10 m cliffs, walked into, then the user's script
  const notchLv = (deg: number) => (l: Level) => {
    const n = Math.round(24 / 0.05) + 1;
    l.terrain = terrainFromFn(-12, -12, 0.05, n, n, (x, z) => (Math.hypot(x, z) > 11 ? 10 : Math.abs(Math.atan2(x, -z)) <= (deg * Math.PI) / 360 + 1e-9 || Math.hypot(x, z) < 1e-6 ? 0 : 10));
    l.rivers = []; l.zones = []; l.solids = []; l.checkpoints = []; l.spawns.enemies = []; l.forts = []; l.decor = [];
  };
  for (const deg of [90, 120, 135, 150, 165]) it(`a ${deg}° TERRAIN notch: ≥ 5 of 8 open, and the user's script 12 s is NOT returned`, () => {
    const r0 = rig({ x: 0, y: 0, z: -2.5 }, { yaw: 0, level: notchLv(deg), settle: 10 });
    for (let k = 0; k < 90; k++) r0.step({ yaw: 0, down: ['forward'] });
    expect((r0.p as unknown as { openHeadings(c: unknown, s: unknown): number }).openHeadings(r0.sim.context(emptyInput(), FIXED_DT), { ...r0.p.pos })).toBeGreaterThanOrEqual(5);
    const r = rig({ x: 0, y: 0, z: -2.5 }, { yaw: 0, level: notchLv(deg), settle: 10 });
    for (let k = 0; k < 720; k++) r.step({ yaw: 0, down: ['forward'] as Action[], pressed: (k % 30 === 0 ? ['dodge'] : k % 10 === 0 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: repeated wall kicks up a 3.5 m chimney that ends in a mantle', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1, -1.6, 0, -1.5, -0.6, 3.5, 1.5), S(2, 0.6, 0, -1.5, 1.6, 3.5, 1.5), S(3, -0.6, 0, 1.0, 0.6, 3.5, 1.5)]), settle: 4 });
    for (let k = 0; k < 720; k++) r.step({ yaw: 0, move: { x: Math.floor(k / 20) % 2 ? 0.7 : -0.7, y: 0.7 }, down: ['jump'] as Action[], pressed: (k % 20 === 2 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
  it('legitimate: jumping on the spot on flat ground with W held into a wall 12 s (grounded > 20 %)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([S(1, -10, 0, 0.6, 10, 2.2, 1.6)]) });
    for (let k = 0; k < 720; k++) r.step({ yaw: 0, move: { x: 0, y: 1 }, pressed: (k % 30 === 0 ? ['jump'] : []) as Action[] });
    expect((r.p as P).unstuckReturns).toBe(0);
  });
});

describe('the net\'s windows start afresh on a respawn / teleport', () => {
  it('respawned to the same spot 16 times, walking (and jumping) a different way from it each time: 0 returns', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]) });
    for (let h = 0; h < 16; h++) {
      r.p.respawn({ x: 0, y: 0, z: 0 }, r.sim.context(emptyInput(), FIXED_DT));
      for (let k = 0; k < 90; k++) r.step({ yaw: (h * Math.PI) / 8, move: { x: 0, y: 1 }, down: (h % 2 ? ['jump'] : []) as Action[], pressed: (h % 2 && k % 20 === 0 ? ['jump'] : []) as Action[] });
    }
    expect((r.p as P).unstuckReturns).toBe(0);
  });
});

describe('the reviewer\'s two should-fixes (57d47714)', () => {
  it('with an EMPTY trail the return never rises: on the Pond cut east of the stairs, the pose is ≤ his stuck height + 0.4 and ≥ 1.0 m away', { timeout: LIVE_MS }, () => {
    for (const [x, z] of [[-33.6, -79.3], [-33.0, -80.6], [-31.6, -79.6]] as [number, number][]) {
      const sim = new Sim(journey1());
      const p = createPlayer({ spawn: { x, y: sim.physics.groundHeight(x, z, 40).y, z }, yaw: Math.PI / 2 }) as P;
      sim.add(p);
      for (let k = 0; k < 60; k++) sim.step(inp({ yaw: Math.PI / 2, down: ['forward'] as Action[] }), FIXED_DT);
      (p as unknown as { trail: unknown[] }).trail = []; // (a respawn onto the cut's slope clears it)
      const at = { ...p.pos };
      const pose = (p as unknown as { unstuckPose(ctx: unknown): { x: number; y: number; z: number } | null }).unstuckPose(sim.context(emptyInput(), FIXED_DT));
      if (!pose) continue; // (no return at all is allowed: nothing ≥ 1.0 m away and no higher validates)
      expect(pose.y, `from (${x}, ${z}): at ${at.y.toFixed(2)}`).toBeLessThanOrEqual(at.y + 0.4 + 1e-6);
      expect(Math.hypot(pose.x - at.x, pose.z - at.z)).toBeGreaterThanOrEqual(1.0 - 1e-6);
    }
  });
  it('a blocked hang with ground 0.38 m under the hang (replaces #187 spot −32.15, −55.51): W + jump mashed 4 s — one hang, one let-go, no re-grab', () => {
    const solids = [S(1, -3, 0, 10, 3, 3, 12), S(2, -3, 3.3, 8.4, 3, 4.5, 9.55), S(3, -3, 0, 7, 3, 0.92, 10)];
    const r = rig({ x: 0, y: 0.92, z: 9.3 }, { level: lv(solids) });
    for (let k = 0; k < 80 && r.p.motor.mode !== 'ledgeHang'; k++) {
      r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: k === 1 ? ['jump'] : [] });
    }
    expect(r.p.motor.mode, 'a hang').toBe('ledgeHang');
    r.run(30, {});
    let hangs = 0, letGos = 0, last = 'ledgeHang';
    for (let k = 0; k < 240; k++) {
      r.step({ down: ['forward'], pressed: k % 10 === 0 ? ['jump'] : [] });
      const m = r.p.motor.mode as string;
      if (m === 'ledgeHang' && last !== 'ledgeHang') hangs++;
      if (m !== 'ledgeHang' && last === 'ledgeHang') letGos++;
      last = m;
    }
    expect(letGos, 'one let-go').toBe(1);
    expect(hangs, 'no re-grab').toBe(0);
  });
});

describe('the level fix (#402) from the motor\'s side, on the LIVE level', () => {
  it('at the Pond stairs\' foot on current main the user\'s script is NOT held at either post, and the net does not fire', { timeout: LIVE_MS }, () => {
    for (const [x, z, yaw] of [[-31.0, -77.8, -Math.PI / 2], [-31.8, -78.4, -Math.PI / 2], [-44.2, -78.4, Math.PI / 2], [-44.2, -77.8, Math.PI / 2]] as [number, number, number][]) {
      const sim = new Sim(journey1());
      const p = createPlayer({ spawn: { x, y: 20, z }, yaw }) as P;
      sim.add(p);
      p.respawn({ x, y: sim.physics.terrain.height(x, z) + 0.6, z }, sim.context(emptyInput(), FIXED_DT));
      for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
      const post = x > -38 ? { x: -36.06, z: -78.32 } : { x: -39.94, z: -78.32 };
      let stay = 0, best = 0;
      for (let k = 0; k < 660; k++) {
        sim.step(inp(k < 60 ? { yaw, move: { x: 0, y: 1 } } : { yaw, move: { x: 0, y: 1 }, down: ['jump'] as Action[], pressed: ((k - 60) % 10 === 0 ? ['jump'] : (k - 60) % 30 === 5 ? ['dodge'] : []) as Action[] }), FIXED_DT);
        if (k >= 60 && Math.hypot(p.pos.x - post.x, p.pos.z - post.z) < 1.5) { stay++; best = Math.max(best, stay); } else stay = 0;
      }
      expect(best * FIXED_DT, `from (${x}, ${z}): longest stay within 1.5 m of the post`).toBeLessThan(4);
      expect(p.unstuckReturns, `from (${x}, ${z})`).toBe(0);
    }
  });
});

describe('the net and the gate nudge together', () => {
  it('while the gate asks (a gateNudge every step for 10 s) the net never fires — mashing every way, in a pocket the nudge carries him out of, and on open ground', () => {
    const U = [S(1, -1.36, 0, -3, -0.36, 12, 1.5), S(2, 0.36, 0, -3, 1.36, 12, 1.5), S(3, -1.36, 0, 0.5, 1.36, 12, 1.5)];
    for (const [solids, at, dir] of [[U, { x: 0, y: 0, z: 0.1 }, { x: 0, z: -1 }], [[], { x: 0, y: 0, z: 0 }, { x: 1, z: 0 }]] as [Solid[], { x: number; y: number; z: number }, { x: number; z: number }][]) {
      const r = rig(at, { level: lv(solids), settle: 4 });
      for (let k = 0; k < 600; k++) {
        r.sim.events.emit('gateNudge' as never, { fortId: 1, actorId: r.p.id, dir: { x: dir.x, y: 0, z: dir.z }, minClear: 2 } as never);
        r.step(mash4(k));
      }
      expect((r.p as P).unstuckReturns).toBe(0);
    }
  });
});

/** Sol's review of #408 (the captain, c17188d8): five motor findings, one regression row each. */
describe('review #408: the net never saves a death, never crosses a closed gate, never fires on a gate carry or on open ground, allocates nothing per step', () => {
  // the closed pocket (a U one body wide, its mouth shut behind him): the first test's "boxed in" return at ≤ 2.5 s
  const U = [S(1, -1.36, 0, -3, -0.36, 14, 1.5), S(2, 0.36, 0, -3, 1.36, 14, 1.5), S(3, -1.36, 0, 0.5, 1.36, 14, 1.5)];
  const pushes4 = (k: number): InputSpec => ({ yaw: (Math.floor(k / 18) % 4) * (Math.PI / 2), down: ['forward'] as Action[] });
  function shutIn(mouthTag?: string) {
    const r = rig({ x: 0, y: 0, z: -6 }, { level: lv(U) });
    r.run(150, { yaw: 0, down: ['forward'] });
    r.sim.physics.setDynamicSolids([S(9, -0.36, 0, -1.2, 0.36, 14, -0.27, mouthTag ? { tag: mouthTag } : {})]);
    return r;
  }
  /** The tick (1-based, after the shut) the net returns him in the untagged closed pocket. */
  function returnTick(): number {
    const r = shutIn();
    for (let k = 0; k < 600; k++) { r.step(pushes4(k)); if ((r.p as P).unstuckReturns > 0) return k + 1; }
    return -1;
  }

  it('(1) a kill volume that activates on the very tick the net would return him wins: at 1 HP he dies (no unstuck); with HP to spare it is a hazard return', () => {
    const T = returnTick();
    expect(T, 'the pocket returns him').toBeGreaterThan(0);
    for (const hp of [1, 3]) {
      const r = shutIn();
      const seen: string[] = []; let died = 0;
      r.sim.events.on('playerReturned', (e) => seen.push(e.reason));
      r.sim.events.on('playerDied', () => died++);
      for (let k = 0; k < T - 1; k++) r.step(pushes4(k));
      expect((r.p as P).unstuckReturns, 'not yet').toBe(0);
      r.p.health.hp = hp;
      // the kill volume appears round him on the tick the window matures (replace level.zones: physics re-indexes it)
      r.sim.level.zones = [{ id: 901, kind: 'killVolume', box: box3(-2, -2, -2, 2, 20, 2) } as never];
      r.step(pushes4(T - 1));
      expect((r.p as P).unstuckReturns, 'the net did not fire').toBe(0);
      expect(seen.includes('unstuck'), 'no unstuck event').toBe(false);
      if (hp === 1) { expect(r.p.alive(), 'the hazard killed him').toBe(false); expect(died).toBe(1); }
      else expect(seen, 'the hazard returned him').toEqual(['hazard']);
    }
  });

  it('(2a) a CLOSED GATE between him and his trail: the pocket\'s mouth tagged `gate` — the trail drops every pose beyond it, and no return goes through it', () => {
    const r = shutIn('gate');
    r.step({ yaw: 0 });
    // the trail keeps nothing beyond the gate the step it closes (he walked in by those poses)
    const trail = (r.p as unknown as { trail: { z: number }[] }).trail;
    expect(trail.every((v) => v.z > -0.27), `no trail pose beyond the closed gate (${trail.map((v) => v.z.toFixed(2)).join(' ')})`).toBe(true);
    const tos: { x: number; z: number }[] = [];
    r.sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') tos.push({ x: e.pos.x, z: e.pos.z }); });
    for (let k = 0; k < 600; k++) r.step(pushes4(k));
    // no trail pose, fallback or LAST RESORT through it (Sol, #408 round 2: the checkpoint beyond a shut gate is refused too)
    for (const to of tos) expect(to.z, `returned to (${to.x.toFixed(2)}, ${to.z.toFixed(2)}): never through the gate`).toBeGreaterThan(-0.27);
  });

  it('(2a′) the same gated pocket: never through its 14 m back or side walls (the captain, 016d446a), and the checkpoint BEYOND THE SHUT GATE is refused as a last resort too (Sol, #408 round 2) — with nothing valid he stays, no event', () => {
    const r = shutIn('gate');
    const tos: { x: number; y: number; z: number }[] = [];
    r.sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') tos.push({ ...e.pos }); });
    for (let k = 0; k < 600; k++) r.step(pushes4(k));
    // inside the pocket nothing is ≥ 1.0 m away, every ring point is behind a wall, the checkpoint and the spawn are beyond
    // the shut gate: no return at all (5818514b: a ring point behind the back wall; bb21677a: the checkpoint through the gate)
    expect(tos.map((t) => `(${t.x.toFixed(2)}, ${t.z.toFixed(2)})`), 'no return through any wall or the gate').toEqual([]);
    expect(Math.abs(r.p.pos.x) < 0.36 && r.p.pos.z > -0.27 && r.p.pos.z < 0.5, `still in the pocket (${r.p.pos.x.toFixed(2)}, ${r.p.pos.z.toFixed(2)})`).toBe(true);
  });

  it('the last resort has NO height cap: a closed box, no trail, the checkpoint on a block 3 m above him — used', () => {
    const box = [S(1, -1.36, 0, -1.36, -0.36, 14, 1.36), S(2, 0.36, 0, -1.36, 1.36, 14, 1.36), S(3, -0.36, 0, 0.36, 0.36, 14, 1.36), S(4, -0.36, 0, -1.36, 0.36, 14, -0.36), S(5, 5, 0, 5, 9, 3, 9)];
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv(box), settle: 2 });
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 7, y: 3, z: 7 };
    let to = { x: 0, y: 0, z: 0 };
    r.sim.events.on('playerReturned', (e) => { to = { ...e.pos }; });
    for (let k = 0; k < 300 && (r.p as P).unstuckReturns === 0; k++) r.step(pushes4(k));
    expect((r.p as P).unstuckReturns, 'returned').toBe(1);
    expect(Math.hypot(to.x - 7, to.z - 7) < 0.05 && Math.abs(to.y - 3) < 0.05, `onto the checkpoint 3 m up (${to.x.toFixed(2)}, ${to.y.toFixed(2)}, ${to.z.toFixed(2)})`).toBe(true);
  });

  it('(2a″) a closed one-body box (14 m walls all round), no trail: the rings round the checkpoint are all behind its walls — refused; the checkpoint pose ITSELF is where he goes', () => {
    const box = [S(1, -1.36, 0, -1.36, -0.36, 14, 1.36), S(2, 0.36, 0, -1.36, 1.36, 14, 1.36), S(3, -0.36, 0, 0.36, 0.36, 14, 1.36), S(4, -0.36, 0, -1.36, 0.36, 14, -0.36)];
    const r = rig({ x: 0, y: 0, z: 0 }, { level: lv(box), settle: 2 });
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 6, y: 0, z: 6 };
    let to = { x: 0, y: 0, z: 0 };
    r.sim.events.on('playerReturned', (e) => { to = { ...e.pos }; });
    for (let k = 0; k < 300 && (r.p as P).unstuckReturns === 0; k++) r.step(pushes4(k));
    expect((r.p as P).unstuckReturns, 'returned').toBe(1);
    expect(Math.hypot(to.x - 6, to.z - 6), `to the checkpoint itself, not a ring point behind the box's walls (${to.x.toFixed(2)}, ${to.z.toFixed(2)})`).toBeLessThan(0.05);
  });

  it('(2b) OUTSIDE a sealed court, a stored shore / anchor inside it is never a return pose', () => {
    const court = box3(-3, -1, 4, 3, 8, 10);
    const fort = { id: 7, name: 'test fort', bounds: box3(-4, -1, 3, 4, 9, 11), courtyard: court, entrances: [], bossSpawnId: -1 } as never;
    const r = rig({ x: 0, y: 0, z: 7 }, { level: lv([], (l) => { l.forts = [fort]; l.spawns.player = { x: 0, y: 0, z: 7 }; }), settle: 4 });
    r.run(150, { yaw: Math.PI, down: ['forward'] }); // walk out of the court, south
    expect(r.p.pos.z, 'outside the court').toBeLessThan(2);
    const at = { ...r.p.pos };
    // the court seals behind him (its gate solid, the controller's tag and group), and he is boxed in where he stands
    r.sim.physics.setDynamicSolids([
      S(20, -3, 0, 3.5, 3, 5, 4, { tag: 'gate', group: 7 }),
      S(21, at.x - 1.36, 0, at.z - 1.36, at.x - 0.36, 14, at.z + 1.36), S(22, at.x + 0.36, 0, at.z - 1.36, at.x + 1.36, 14, at.z + 1.36),
      S(23, at.x - 0.36, 0, at.z + 0.36, at.x + 0.36, 14, at.z + 1.36), S(24, at.x - 0.36, 0, at.z - 1.36, at.x + 0.36, 14, at.z - 0.36),
    ]);
    // the stale shore, the checkpoint and the spawn all inside the sealed court; no trail
    const body = r.p.body as unknown as { shore: { x: number; y: number; z: number } };
    body.shore = { x: 0, y: 0, z: 7 };
    (r.p as unknown as { respawnPoint: { x: number; y: number; z: number } }).respawnPoint = { x: 0, y: 0, z: 7 };
    (r.p as unknown as { trail: unknown[] }).trail.length = 0;
    const tos: { x: number; z: number }[] = [];
    r.sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') tos.push({ x: e.pos.x, z: e.pos.z }); });
    for (let k = 0; k < 360; k++) r.step(pushes4(k));
    for (const to of tos) {
      const inCourt = to.x >= court.min.x && to.x <= court.max.x && to.z >= court.min.z && to.z <= court.max.z;
      expect(inCourt, `returned to (${to.x.toFixed(2)}, ${to.z.toFixed(2)}): never inside the sealed court`).toBe(false);
    }
  });

  it('(3) a gate nudge that starts on the very tick a window matures: no return that tick, and every window restarts', () => {
    const T = returnTick();
    const r = shutIn();
    for (let k = 0; k < T - 1; k++) r.step(pushes4(k));
    r.sim.events.emit('gateNudge' as never, { fortId: 1, actorId: r.p.id, dir: { x: 0, y: 0, z: -1 }, minClear: 2 } as never);
    r.step(pushes4(T - 1));
    expect((r.p as P).unstuckReturns, 'not on the carried tick').toBe(0);
    // the windows restarted: no return for (almost) a full window after it
    let back = -1;
    for (let k = T; k < T + 240 && back < 0; k++) { r.step(pushes4(k)); if ((r.p as P).unstuckReturns > 0) back = (k - T + 1) * FIXED_DT; }
    expect(back < 0 || back >= 1.95, `the next return only after a fresh window (${back.toFixed(2)} s after the nudge)`).toBe(true);
  });

  it('(4) ordinary footwork on OPEN ground — short taps every way, stationary hops, crouch taps — 12 s each: 0 returns, though it stays inside a 1 m disc', () => {
    const Q = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    const scripts: ((k: number) => InputSpec)[] = [
      (k) => ({ yaw: 0, move: k % 10 < 4 ? Q[Math.floor(k / 10) % 4] : { x: 0, y: 0 }, pressed: (k % 24 === 0 ? ['jump'] : []) as Action[] }), // taps + hops
      (k) => ({ yaw: 0, move: k % 8 < 3 ? Q[Math.floor(k / 8) % 4] : { x: 0, y: 0 }, pressed: (k % 20 === 0 ? ['sneak'] : k % 45 === 0 ? ['jump'] : []) as Action[] }), // taps + crouch + hops
      (k) => ({ yaw: 0, move: Q[Math.floor(k / 6) % 4], pressed: (k % 30 === 0 ? ['jump'] : []) as Action[] }), // wiggle every way, hopping
    ];
    for (const sc of scripts) {
      const r = rig({ x: 0, y: 0, z: 0 }, { level: lv([]), settle: 4 });
      let far = 0;
      for (let k = 0; k < 720; k++) { r.step(sc(k)); far = Math.max(far, Math.hypot(r.p.pos.x, r.p.pos.z)); }
      expect((r.p as P).unstuckReturns, `open ground (furthest ${far.toFixed(2)} m)`).toBe(0);
    }
  });

  it('(6) detection allocates nothing per step: its sample ring, scratch and trail anchor are the same objects after 20 s of mashing in a pocket', () => {
    const r = shutIn();
    const pr = r.p as unknown as { ring: { x: Float64Array; n: number }; qtScratch: Float64Array; trailPrev: object; probeStart: object; stuckWin: { qt: Float64Array; qd: Float64Array } };
    const before = [pr.ring, pr.ring.x, pr.qtScratch, pr.trailPrev, pr.probeStart, pr.stuckWin.qt, pr.stuckWin.qd];
    for (let k = 0; k < 1200; k++) r.step(mash4(k));
    const after = [pr.ring, pr.ring.x, pr.qtScratch, pr.trailPrev, pr.probeStart, pr.stuckWin.qt, pr.stuckWin.qd];
    after.forEach((o, i) => expect(o === before[i], `buffer ${i} reused`).toBe(true));
    expect((r.p as unknown as { tryWin?: unknown }).tryWin, 'no per-step sample arrays').toBeUndefined();
  });
});
