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
import { createPlayer, type Player } from './index';
import { inp, rig, type InputSpec } from './testkit';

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
  it('the user\'s spot: the Pond stairs\' foot on the journey (seed 1, airborne in a V crease) — returned within 2.5 s, no damage', () => {
    const r = onLevel(buildJourney(1), { x: -34.7, y: 15.51, z: -77.8 }, () => ({}), 4); // (the measured crease: airborne in place; the world coder's (−34.5, 15.81, −77.75) traps only a body ARRIVING pressed into post #438)
    expect(r.returnedAt, 'returned').toBeGreaterThan(0);
    expect(r.returnedAt).toBeLessThanOrEqual(2.5);
    expect(r.p.health.hp, 'no damage').toBe(r.hp0);
    expect(Math.hypot(r.p.pos.x + 34.7, r.p.pos.z + 77.8), 'moved off the crease').toBeGreaterThan(0.3);
    expect(r.p.body.grounded, 'on ground').toBe(true);
  });
  it('every return emits GameEvents.playerReturned with its reason (unstuck, water, hazard) at the pose', () => {
    // unstuck
    const u = onLevel(buildJourney(1), { x: -34.7, y: 15.51, z: -77.8 }, () => ({}), 0);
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
  it('the village flight\'s pocket (a body placed inside the gate post, grounded and boxed in) — pushing every way, returned within 2.5 s', () => {
    const r = onLevel(buildJourney(1), { x: 24.64, y: 67.89, z: 718.3 }, turnAbout, 4);
    expect(r.returnedAt, 'returned').toBeGreaterThan(0);
    expect(r.returnedAt).toBeLessThanOrEqual(2.5);
    expect(r.p.health.hp).toBe(r.hp0);
  });
  it('today\'s great stair (buildAscent seed 1): a body placed sliding on the face west of seal post #397 — returned within 2.5 s', () => {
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
  it('the Ronin\'s sealed court: last safe ground and shore outside, the return pose is inside his box', () => {
    const L = buildJourney(1);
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
    const pose = (p as unknown as { unstuckPose(ctx: unknown): { x: number; y: number; z: number } | null }).unstuckPose(sim.context(emptyInput(), FIXED_DT));
    expect(pose, 'a pose').not.toBeNull();
    expect(pose!.x >= box.min.x && pose!.x <= box.max.x && pose!.z >= box.min.z && pose!.z <= box.max.z, `inside his seal box: (${pose!.x.toFixed(2)}, ${pose!.z.toFixed(2)})`).toBe(true);
  });
});
