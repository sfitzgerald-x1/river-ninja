// Cinematic entrances (bossEntrance.ts). The first three groups are the Mechanics Lead's required rows (garden-battle.md, 3):
// nobody is hurt during one, Berserk keeps its time, and the Space that skipped it does not make him jump.
import { describe, expect, it, vi } from 'vitest';
import type { HitInfo, InputState, Level, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, dist3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { TrainingDummy } from '../mechanics/shared/testing/stubs';
import { BossEntrance, clearCamera, type BossEntranceSpec } from './bossEntrance';
import { parseSave, serializeSave, type RunSave } from './runSave';

const spec = (over: Partial<BossEntranceSpec> = {}): BossEntranceSpec => ({
  id: 'keeper',
  keeperId: 7,
  camPos: { x: 4, y: 1.5, z: 6 },
  lookAt: { x: 0, y: 1.8, z: 12 },
  duration: 2.5,
  ...over,
});

/** Flat, empty ground at y 0, 80 m square, with these solids on it. */
function flatLevel(solids: Solid[] = []): Level {
  return {
    ...makeTestLevel(),
    bounds: box3(-40, -5, -40, 40, 40, 40),
    terrain: terrainFromFn(-40, -40, 2, 41, 41, () => 0),
    solids,
    zones: [],
    rivers: [],
    decor: [],
    forts: [],
    checkpoints: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
  };
}

/** The real player with the real combat kit, settled on his feet. */
function world() {
  const sim = new Sim(flatLevel());
  const kit = createCombatKit();
  const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0.4, combat: kit.combat });
  sim.add(player);
  for (let i = 0; i < 30; i++) sim.step(emptyInput(), FIXED_DT);
  return { sim, kit, player };
}

/** One fixed step as the caller's loop runs it: no sim step while an entrance plays, nor in the step it ends in. */
function frame(sim: Sim, entrance: BossEntrance, input: InputState = emptyInput(), tap = false) {
  const r = entrance.step(FIXED_DT, input, tap);
  if (!entrance.active && !r.ended) sim.step(entrance.filterInput(input), FIXED_DT);
  return r;
}
/** Play the entrance under way to its end; how many steps it took. */
function playOut(sim: Sim, entrance: BossEntrance): number {
  let n = 0;
  while (entrance.active) {
    frame(sim, entrance);
    if (++n > 1000) throw new Error('the entrance never ends');
  }
  return n;
}

/** Hits the player and is hit himself, in every single step. */
class Brawler extends TrainingDummy {
  update(ctx: SimContext): void {
    super.update(ctx);
    const blow = (attackerId: number, kind: HitInfo['kind'], pos: Vec3): HitInfo => ({ attackerId, kind, damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { ...pos }, heavy: false });
    if (ctx.player) ctx.player.receiveHit(blow(this.id, 'enemySlash', ctx.player.pos), ctx);
    this.receiveHit(blow(ctx.player?.id ?? 0, 'swipe', this.pos), ctx);
  }
}

describe('nobody takes or deals damage during an entrance', () => {
  it('the health of both is the same from onStart to onEnd, and changes on either side of it', () => {
    const { sim, player } = world();
    const enemy = new Brawler({ id: 50, pos: { x: 0, y: 0, z: 3 }, hp: 10_000 });
    sim.add(enemy);
    const health = () => [player.hp(), enemy.hp()];
    const at: { start?: number[]; end?: number[] } = {};
    const entrance = new BossEntrance({ hooks: { onStart: () => (at.start = health()), onEnd: () => (at.end = health()) } });

    const whole = health();
    frame(sim, entrance);
    const struck = health();
    expect(struck[0]).toBeLessThan(whole[0]); // (they do fight)
    expect(struck[1]).toBeLessThan(whole[1]);

    const time = sim.time;
    entrance.trigger(spec());
    while (entrance.active) {
      frame(sim, entrance);
      expect(health()).toEqual(struck);
    }
    expect(at).toEqual({ start: struck, end: struck });
    expect(sim.time).toBe(time);

    frame(sim, entrance);
    expect(enemy.hp()).toBeLessThan(struck[1]);
  });
});

describe('time stands still for the player', () => {
  it('Berserk has as much time left after a 2.5 s entrance as before it, and he stands where he stood', () => {
    const { sim, kit, player } = world();
    kit.combat.grantAbility('berserk');
    const left = () => kit.combat.hud().abilities?.find((a) => a.id === 'berserk')?.active ?? 0;
    const entrance = new BossEntrance();
    frame(sim, entrance, scriptedInput([], ['ability1']));
    for (let i = 1; i < Math.round(2 / FIXED_DT); i++) frame(sim, entrance);
    expect(Math.abs(left() - 3)).toBeLessThan(0.05);

    const before = { left: left(), pos: { ...player.pos }, yaw: player.yaw };
    entrance.trigger(spec({ duration: 2.5 }));
    expect(playOut(sim, entrance)).toBe(Math.round(2.5 / FIXED_DT));
    expect(Math.abs(left() - 3)).toBeLessThan(0.05);
    expect({ left: left(), pos: { ...player.pos }, yaw: player.yaw }).toEqual(before);
  });

  it('while it plays his input is empty but for the camera', () => {
    const entrance = new BossEntrance();
    const input = { ...scriptedInput(['forward', 'attack'], ['jump', 'dodge'], [], 0.7), cameraPos: { x: 1, y: 2, z: 3 }, fovY: 1, aspect: 1.5 };
    expect(entrance.filterInput(input)).toBe(input);
    entrance.trigger(spec());
    const f = entrance.filterInput(input);
    expect(f.move).toEqual({ x: 0, y: 0 });
    expect([...Object.values(f.down), ...Object.values(f.pressed), ...Object.values(f.released)].some(Boolean)).toBe(false);
    expect([f.cameraPos, f.aimDir, f.cameraYaw, f.fovY, f.aspect]).toEqual([input.cameraPos, input.aimDir, 0.7, 1, 1.5]);
  });
});

describe('the Space that skips it is no jump', () => {
  it('held on, he stays on the ground; let go and pressed again, he jumps', () => {
    const { sim, player } = world();
    const entrance = new BossEntrance({ seen: ['keeper'] });
    entrance.trigger(spec({ duration: 2 }));
    for (let i = 0; i < 50; i++) frame(sim, entrance); // past SKIP_GUARD_S (0.8 s)
    expect(entrance.active).toBe(true);

    const y0 = player.pos.y;
    const press = () => scriptedInput([], ['jump']); // (down and pressed)
    expect(frame(sim, entrance, press())).toEqual({ skipped: true, ended: true });
    // even if the caller did step the sim with the very input that skipped it
    sim.step(entrance.filterInput(press()), FIXED_DT);
    for (let i = 0; i < 40; i++) {
      frame(sim, entrance, scriptedInput(['jump']));
      expect(player.pos.y).toBeCloseTo(y0, 4);
      expect(player.motor.grounded).toBe(true);
    }

    frame(sim, entrance, scriptedInput([], [], ['jump']));
    expect(player.motor.grounded).toBe(true);
    frame(sim, entrance, press());
    for (let i = 0; i < 6; i++) frame(sim, entrance, scriptedInput(['jump']));
    expect(player.motor.grounded).toBe(false);
    expect(player.pos.y).toBeGreaterThan(0.2);
  });
});

describe('watching it once, then skipping it', () => {
  const hooks = () => ({ onStart: vi.fn(), onStep: vi.fn(), onSkip: vi.fn(), onEnd: vi.fn() });

  it('the first viewing cannot be skipped, by Space, a tap or requestSkip', () => {
    const h = hooks();
    const entrance = new BossEntrance({ hooks: h });
    const s = spec({ duration: 0.5 });
    entrance.trigger(s);
    entrance.trigger(s); // (the same one again: once)
    expect(entrance.skippable).toBe(false);
    expect(entrance.requestSkip()).toBe(false);
    expect(entrance.step(0.1, scriptedInput([], ['jump']), true)).toEqual({ skipped: false, ended: false });
    expect(entrance.progress).toBeCloseTo(0.2);
    expect(entrance.hudView()).toEqual({ progress: entrance.progress, skippable: false });
    expect(entrance.seenIds()).toEqual([]);

    let last = { skipped: false, ended: false };
    for (let i = 0; i < 4; i++) last = entrance.step(0.1, emptyInput());
    expect(last).toEqual({ skipped: false, ended: true });
    expect([entrance.active, entrance.current, entrance.progress]).toEqual([false, null, 0]);
    expect(entrance.seenIds()).toEqual(['keeper']);
    expect(h.onStart).toHaveBeenCalledTimes(1);
    expect(h.onStep).toHaveBeenCalledTimes(5);
    expect(h.onStep.mock.calls[4][1]).toBeCloseTo(1);
    expect(h.onSkip).not.toHaveBeenCalled();
    expect(h.onEnd.mock.calls).toEqual([[s, false]]);
    expect(entrance.step(0.1, emptyInput())).toEqual({ skipped: false, ended: false });
  });

  it('the second one ends on a tap after 0.8 s lockout: onSkip, then onEnd, and the lettering is gone', () => {
    const h = hooks();
    const entrance = new BossEntrance({ seen: ['keeper', 'another', 'keeper'], hooks: h, skipHint: 'Tap' });
    const s = spec({ duration: 2 });
    entrance.trigger(s);
    entrance.step(FIXED_DT, emptyInput());
    expect(entrance.skippable, 'locked during first 0.8 s').toBe(false);
    expect(entrance.step(0.4, emptyInput(), true)).toEqual({ skipped: false, ended: false });
    entrance.step(0.45, emptyInput()); // elapsed >= 0.8 s
    expect(entrance.skippable).toBe(true);
    expect(entrance.hudView()?.skipHint).toBe('Tap');
    expect(entrance.hudView('Space')?.skipHint).toBe('Space');

    expect(entrance.step(FIXED_DT, emptyInput(), true)).toEqual({ skipped: true, ended: true });
    expect(h.onSkip.mock.calls).toEqual([[s]]);
    expect(h.onEnd.mock.calls).toEqual([[s, true]]);
    expect(h.onSkip.mock.invocationCallOrder[0]).toBeLessThan(h.onEnd.mock.invocationCallOrder[0]);
    expect(entrance.hudView()).toBeNull();
    expect(entrance.seenIds()).toEqual(['another', 'keeper']);
    // no Space was in it, so none is swallowed
    const jump = scriptedInput([], ['jump']);
    expect(entrance.filterInput(jump)).toBe(jump);
  });
  it('jolt shakes only when motion is allowed', () => {
    const e = new BossEntrance({ jolt: { at: 0.4, duration: 0.1, amount: 0.25 } });
    const s = spec({ duration: 1 });
    const cam = { position: { x: 0, y: 2, z: -5 }, target: { x: 0, y: 1.5, z: 0 } };
    e.trigger(s);
    e.step(0.45, emptyInput()); // progress = 0.45, mid-jolt
    e.applyCamera(cam, null);
    const joltedY = cam.position.y;
    const still = new BossEntrance({ reducedMotion: true, jolt: { at: 0.4, duration: 0.1, amount: 0.25 } });
    const camStill = { position: { x: 0, y: 2, z: -5 }, target: { x: 0, y: 1.5, z: 0 } };
    still.trigger(s);
    still.step(0.45, emptyInput());
    still.applyCamera(camStill, null);
    expect(Math.abs(joltedY - camStill.position.y)).toBeGreaterThan(0.01);
  });
  it('a beat given to trigger() is for that entrance alone; the next one, which had to wait, has the constructor\'s', () => {
    const eyeY = (of: BossEntrance): number => {
      const cam = { position: { x: 0, y: 2, z: -5 }, target: { x: 0, y: 1.5, z: 0 } };
      of.applyCamera(cam, null);
      return cam.position.y;
    };
    const bare = new BossEntrance();
    bare.trigger(spec({ duration: 1 }));
    bare.step(0.45, emptyInput());
    const still = eyeY(bare);
    const e = new BossEntrance({ jolt: { at: 0.4, duration: 0.1, amount: 0.25 } });
    e.trigger(spec({ id: 'quiet', duration: 1 }), { jolt: null });
    e.trigger(spec({ id: 'loud', duration: 1 }));
    e.step(0.45, emptyInput());
    expect(eyeY(e)).toBeCloseTo(still, 9);
    expect(e.step(0.55, emptyInput()).ended).toBe(true);
    e.step(0.45, emptyInput());
    expect(e.current?.id).toBe('loud');
    expect(Math.abs(eyeY(e) - still)).toBeGreaterThan(0.01);
  });
});

describe('the camera', () => {
  const wall: Solid = { id: 1, box: box3(-5, 0, 4, 5, 6, 5), material: 'stone' };
  const lookAt = { x: 0, y: 1.8, z: 0 };

  it('a wall in the way holds the eye in front of it', () => {
    const want = { x: 0, y: 1.5, z: 10 };
    expect(clearCamera(new PhysicsWorld(flatLevel()), lookAt, want)).toEqual(want);
    const eye = clearCamera(new PhysicsWorld(flatLevel([wall])), lookAt, want);
    expect(eye.z).toBeLessThan(4 - 0.3);
    expect(eye.z).toBeGreaterThan(3);
    // however near the wall, it keeps 0.8 m from what it looks at
    const near = { x: 0, y: 1.8, z: 3.2 };
    expect(dist3(near, clearCamera(new PhysicsWorld(flatLevel([wall])), near, { x: 0, y: 1.8, z: 10 }))).toBeCloseTo(0.8);
  });

  it('it stays over the ground, and inside the bounds', () => {
    const physics = new PhysicsWorld(flatLevel());
    expect(clearCamera(physics, lookAt, { x: 0, y: 0.1, z: 8 }).y).toBeCloseTo(0.4);
    expect(clearCamera(physics, lookAt, { x: 0, y: -3, z: 8 }).y).toBeGreaterThanOrEqual(0.4 - 1e-9);
    const bounds = box3(-10, -5, -10, 10, 20, 10);
    expect(clearCamera(physics, lookAt, { x: 14, y: 2, z: 30 }, { bounds })).toEqual({ x: 9.5, y: 2, z: 9.5 });
    expect(clearCamera(null, lookAt, { x: 14, y: 2, z: -30 }, { bounds })).toEqual({ x: 9.5, y: 2, z: -9.5 });
  });

  const player = { position: { x: 0, y: 3, z: -6 }, target: { x: 0, y: 1.4, z: 0 } };
  const rig = () => ({ yaw: 0.3, pitch: -0.2, distance: 6.5, position: { ...player.position }, target: { ...player.target } });

  it('glides out, holds the shot and glides back to the very camera it left', () => {
    const entrance = new BossEntrance();
    const s = spec({ duration: 2 });
    const cam = rig();
    entrance.trigger(s);
    entrance.applyCamera(cam, null);
    expect(dist3(cam.position, player.position)).toBeCloseTo(0);

    entrance.step(0.2, emptyInput()); // (half of the glide)
    entrance.applyCamera(cam, null);
    expect(dist3(cam.position, player.position)).toBeGreaterThan(1);
    expect(dist3(cam.position, s.camPos)).toBeGreaterThan(1);

    entrance.step(0.8, emptyInput());
    entrance.applyCamera(cam, null);
    expect(dist3(cam.position, s.camPos)).toBeLessThan(0.5); // (it drifts a little)
    expect(cam.target).toEqual(s.lookAt);

    entrance.step(0.99, emptyInput());
    entrance.applyCamera(cam, null);
    expect(dist3(cam.position, player.position)).toBeLessThan(0.1);
    expect(entrance.step(0.1, emptyInput()).ended).toBe(true);
    entrance.applyCamera(cam, null);
    expect(cam).toEqual(rig()); // (yaw, pitch and distance too)

    // given back once: from then on the camera is the player's own
    cam.position.x = 9;
    entrance.applyCamera(cam, null);
    expect(cam.position.x).toBe(9);
  });

  it('a skip gives it back at once', () => {
    const entrance = new BossEntrance({ seen: ['keeper'] });
    const cam = rig();
    entrance.trigger(spec());
    entrance.step(1, emptyInput());
    entrance.applyCamera(cam, null);
    entrance.step(FIXED_DT, emptyInput(), true);
    entrance.applyCamera(cam, null);
    // (taken at the first frame drawn, which was here a second in)
    expect(cam).toEqual(rig());
  });

  it('with reduced motion it cuts there and back', () => {
    const entrance = new BossEntrance({ reducedMotion: true });
    const s = spec({ duration: 2 });
    const cam = rig();
    entrance.trigger(s);
    entrance.step(0.1, emptyInput());
    expect(entrance.progress).toBeCloseTo(0.05);
    entrance.applyCamera(cam, null);
    expect([cam.position, cam.target]).toEqual([s.camPos, s.lookAt]);
    entrance.step(1.85, emptyInput());
    expect(entrance.progress).toBeGreaterThan(0.95);
    entrance.applyCamera(cam, null);
    expect([cam.position, cam.target]).toEqual([s.camPos, s.lookAt]);
    entrance.step(0.1, emptyInput());
    entrance.applyCamera(cam, null);
    expect(cam).toEqual(rig());
  });
});

describe('canStart', () => {
  it('while it says false the entrance waits, and time runs on', () => {
    let safe = false;
    const onStart = vi.fn();
    const entrance = new BossEntrance({ hooks: { canStart: () => safe, onStart } });
    const s = spec();
    entrance.trigger(s);
    entrance.trigger(s);
    for (let i = 0; i < 10; i++) expect(entrance.step(FIXED_DT, emptyInput())).toEqual({ skipped: false, ended: false });
    expect([entrance.active, entrance.hudView()]).toEqual([false, null]);
    expect(onStart).not.toHaveBeenCalled();

    safe = true;
    entrance.step(FIXED_DT, emptyInput());
    expect(entrance.active).toBe(true);
    expect(onStart.mock.calls).toEqual([[s]]);
  });
});

describe('RunSave.seenEntrances', () => {
  const KEY = { level: 'ascent', seed: 3 };
  const save = (over: Partial<RunSave> = {}): RunSave => ({
    v: 1, ...KEY, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0, ...over,
  });
  /** What is read back of a stored save whose list is this. */
  const read = (seenEntrances: unknown) => parseSave(JSON.stringify({ ...save(), seenEntrances }), KEY);

  it('comes back sorted, each once', () => {
    expect(parseSave(serializeSave(save({ seenEntrances: ['b', 'a', 'b'] })), KEY)?.seenEntrances).toEqual(['a', 'b']);
  });
  it('what is damaged in it is passed over, and never costs the run', () => {
    expect(read(['b', 3, '', null, 'a', {}])?.seenEntrances).toEqual(['a', 'b']);
    for (const bad of ['a', 5, null, {}, [], [1, '']]) {
      const s = read(bad);
      expect(s).not.toBeNull();
      expect(s).not.toHaveProperty('seenEntrances');
    }
  });
  it('an empty list is not written', () => {
    expect(serializeSave(save({ seenEntrances: [] }))).toBe(serializeSave(save()));
    expect(serializeSave(save({ seenEntrances: ['a'] }))).toContain('"seenEntrances":["a"]');
  });
});

describe('BossEntrance multi-shot (shots?)', () => {
  const summer = (): BossEntranceSpec => spec({
    id: 'summer-tower',
    duration: 3.0,
    shots: [
      { until: 0.8, camPos: [{ x: 10, y: 2, z: 0 }], lookAt: [{ x: 10, y: 2, z: 10 }], fov: 51 },
      {
        until: 2.5,
        camPos: [{ x: 20, y: 1, z: 20 }, { x: 20, y: 6, z: 20 }, { x: 20, y: 11, z: 20 }],
        lookAt: [{ x: 30, y: 2, z: 30 }, { x: 30, y: 7, z: 30 }, { x: 30, y: 12, z: 30 }],
        fov: 50,
      },
    ],
  });

  it('hard cuts at shot boundaries, interpolates evenly within a shot, applies per-shot fov, and returns behind the player facing the last lookAt with original fov', () => {
    const e = new BossEntrance();
    // Player target at (0, 1.5, 0), camera initially behind looking +Z (yaw = 0) at (0, 2.5, -5)
    const cam = { position: { x: 0, y: 2.5, z: -5 }, target: { x: 0, y: 1.5, z: 0 }, yaw: 0, fov: 60 };
    e.trigger(summer());

    // Shot 1 (0..0.8 s): single point holds still, fov 51
    e.step(0.4, emptyInput());
    e.applyCamera(cam, null);
    expect(cam.position).toEqual({ x: 10, y: 2, z: 0 });
    expect(cam.target).toEqual({ x: 10, y: 2, z: 10 });
    expect(cam.fov).toBe(51);

    // Hard cut right at 0.8 s -> start of shot 2, fov 50
    e.step(0.4, emptyInput()); // elapsed = 0.8
    e.applyCamera(cam, null);
    expect(cam.position.x).toBeCloseTo(20, 5);
    expect(cam.position.y).toBeCloseTo(1, 5);
    expect(cam.target.y).toBeCloseTo(2, 5);
    expect(cam.fov).toBe(50);

    // Midpoint of shot 2 (0.8 + 0.85 = 1.65 s) -> middle point (20, 6, 20) -> (30, 7, 30)
    e.step(0.85, emptyInput()); // elapsed = 1.65
    e.applyCamera(cam, null);
    expect(cam.position.y).toBeCloseTo(6, 5);
    expect(cam.target.y).toBeCloseTo(7, 5);

    // Return leg (2.5..3.0 s): midway back at 2.75 s
    e.step(1.1, emptyInput()); // elapsed = 2.75
    e.applyCamera(cam, null);
    expect(cam.target.x).toBeGreaterThan(0);
    expect(cam.target.x).toBeLessThan(30);

    // Finished at 3.0 s: camera sits behind (0, 1.5, 0) at distance 5, looking toward (30, 12, 30) (yaw = pi/4), original fov 60 restored
    expect(e.step(0.25, emptyInput()).ended).toBe(true);
    e.applyCamera(cam, null);
    const wantYaw = Math.atan2(30, 30);
    expect(cam.yaw).toBeCloseTo(wantYaw, 5);
    expect(cam.fov).toBe(60);
    expect(cam.target).toEqual({ x: 0, y: 1.5, z: 0 });
    expect(cam.position.x).toBeCloseTo(-Math.sin(wantYaw) * 5, 5);
    expect(cam.position.y).toBeCloseTo(2.5, 5);
    expect(cam.position.z).toBeCloseTo(-Math.cos(wantYaw) * 5, 5);
  });

  it('skipping a seen multi-shot entrance produces the exact same end camera behind the player looking at the last lookAt', () => {
    const e = new BossEntrance({ seen: ['summer-tower'] });
    const cam = { position: { x: 0, y: 2.5, z: -5 }, target: { x: 0, y: 1.5, z: 0 }, yaw: 0 };
    e.trigger(summer());
    e.step(0.85, emptyInput()); // past SKIP_GUARD_S (0.8 s)
    e.applyCamera(cam, null);
    const skip = emptyInput();
    skip.pressed.jump = true;
    expect(e.step(0.05, skip).skipped).toBe(true);
    e.applyCamera(cam, null);
    const wantYaw = Math.atan2(30, 30);
    expect(cam.yaw).toBeCloseTo(wantYaw, 5);
    expect(cam.target).toEqual({ x: 0, y: 1.5, z: 0 });
    expect(cam.position.x).toBeCloseTo(-Math.sin(wantYaw) * 5, 5);
    expect(cam.position.z).toBeCloseTo(-Math.cos(wantYaw) * 5, 5);
  });

  it('absent shots leaves single-shot entrances step-for-step unchanged (never touches yaw)', () => {
    const e = new BossEntrance();
    const cam = { position: { x: 0, y: 2.5, z: -5 }, target: { x: 0, y: 1.5, z: 0 }, yaw: 0.7 };
    e.trigger(spec({ duration: 1 }));
    e.step(0.5, emptyInput());
    e.applyCamera(cam, null);
    e.step(0.5, emptyInput());
    e.applyCamera(cam, null);
    expect(cam.position).toEqual({ x: 0, y: 2.5, z: -5 });
    expect(cam.target).toEqual({ x: 0, y: 1.5, z: 0 });
    expect(cam.yaw).toBe(0.7);
  });

  it('cinematic flag (`entrance.active`): true during entrance, false on natural end, after Space skip, and after cancel (death)', () => {
    const e = new BossEntrance();
    const s = spec({ id: 'cin-test', duration: 1.0, skipFirst: true });
    const cam = { position: { x: 0, y: 2, z: 0 }, target: { x: 0, y: 1, z: 5 }, yaw: 0, fov: 60 };
    const stageCam: { userData: { cinematic?: boolean } } = { userData: {} };
    const sync = () => { stageCam.userData.cinematic = e.active; };
    sync();
    expect(stageCam.userData.cinematic).toBe(false);
    // Natural end
    e.trigger(s);
    sync();
    expect(stageCam.userData.cinematic).toBe(true);
    e.step(0.5, emptyInput());
    e.applyCamera(cam, null);
    sync();
    expect(stageCam.userData.cinematic).toBe(true);
    e.step(0.6, emptyInput());
    sync();
    expect(stageCam.userData.cinematic).toBe(false);
    // Space skip (after 0.8 s lockout with fresh press)
    e.trigger(s);
    sync();
    expect(stageCam.userData.cinematic).toBe(true);
    e.step(0.85, emptyInput());
    const skip = emptyInput();
    skip.pressed.jump = true;
    e.step(0.05, skip);
    sync();
    expect(stageCam.userData.cinematic).toBe(false);
    // Cancel (death mid-entrance via abort)
    e.trigger(s);
    sync();
    expect(stageCam.userData.cinematic).toBe(true);
    e.abort();
    sync();
    expect(stageCam.userData.cinematic).toBe(false);
  });

  it('0.8 s lockout & held-jump guard (Captain 09826063): jump on call frame, jump held from before, and early tap never skip; mid-fight noSkip never skips at all', () => {
    const e = new BossEntrance({ seen: ['keeper', 'mid'] });
    // 1. Seen hands-free entrance: jump on call frame, held continuously past 0.8 s, never skips until released and pressed anew
    e.trigger(spec({ id: 'keeper', duration: 2.5 }));
    expect(e.step(0.05, scriptedInput(['jump'], ['jump'])).skipped, 'jump on frame 0 ignored').toBe(false);
    expect(e.step(0.5, scriptedInput(['jump'])).skipped, 'held jump before 0.8 s ignored').toBe(false);
    expect(e.step(0.5, scriptedInput(['jump'], ['jump'])).skipped, 'held jump past 0.8 s without release ignored').toBe(false);
    expect(e.active).toBe(true);
    // Release, then fresh press -> skips!
    e.step(0.05, emptyInput());
    expect(e.step(0.05, scriptedInput(['jump'], ['jump'])).skipped, 'fresh press after release past 0.8 s skips').toBe(true);
    expect(e.active).toBe(false);
    // 2. Mid-fight entrance (`noSkip: true`): never skippable by Space, held Space, tap, or requestSkip even when seen and past 0.8 s
    e.trigger(spec({ id: 'mid', duration: 2.9 }), { noSkip: true });
    e.step(1.2, emptyInput());
    expect(e.skippable).toBe(false);
    expect(e.hudView()?.skipHint).toBeUndefined();
    expect(e.requestSkip()).toBe(false);
    expect(e.step(0.1, scriptedInput(['jump'], ['jump']), true)).toEqual({ skipped: false, ended: false });
    expect(e.active).toBe(true);
  });
});
