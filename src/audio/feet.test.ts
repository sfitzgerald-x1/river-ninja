// His steps come from his feet as they are drawn; everybody else's from the events.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnimState, CharacterView, EnemySpawn, GameEvents, Level, Solid } from '../core/contract';
import { EventBus } from '../core/events';
import { box3, v3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { FakeContext, camera, fakeBrowser } from './fakeAudio.testkit';
import { createAudio, type FootDown, type GameAudio } from './index';
import { createListener, type Cue } from './listen';
import { SOUND_NAMES, dB } from './sounds';

const ME = 1;
const STEP: readonly FootDown[] = [{ landing: false }];
const LANDS: readonly FootDown[] = [{ landing: true }, { landing: true }];

/** A plain at 0 with a brook 0.5 m deep round z = 20, a wooden deck and a stone slab. */
const level = (enemies: EnemySpawn[] = []): Level => {
  const base = makeTestLevel();
  const slab = (id: number, material: Solid['material'], x: number): Solid => ({ id, material, box: box3(x - 2, 0, -2, x + 2, 1, 2) }) as Solid;
  return {
    ...base, solids: [slab(1, 'wood', 10), slab(2, 'stone', 20)], zones: [], decor: [], paths: [], forts: [], falls: [],
    terrain: terrainFromFn(-160, -160, 4, 81, 81, () => 0),
    rivers: [{ points: [{ x: -100, y: 20 }, { x: 100, y: 20 }], widths: [6, 6], surfaceY: [0.5, 0.5], flow: 0 }],
    spawns: { ...base.spawns, enemies },
  };
};
const him = (pos: Vec3 = v3(), anim: AnimState = 'run', motorAnim?: AnimState): CharacterView => ({ id: ME, pos, anim, ...(motorAnim ? { motorAnim } : {}) }) as CharacterView;
const said = (id = ME, surface: GameEvents['footstep']['surface'] = 'terrain', run = true, pos = v3()): GameEvents['footstep'] => ({ id, pos, run, surface });

describe('how a step of his sounds', () => {
  const ears = (lv = level()) => {
    const l = createListener({ level: lv, physics: new PhysicsWorld(lv), playerId: () => ME });
    const copy = (c: Cue | null): Cue | null => c && { ...c };
    return { l, tread: (me: CharacterView) => copy(l.tread(me)), hear: (e: GameEvents['footstep']) => copy(l.hear('footstep', e)) };
  };

  it('by what he stands on now', () => {
    const { tread } = ears();
    expect(tread(him())).toMatchObject({ name: 'step-earth', own: true, owner: ME, speed: 1 });
    expect(tread(him(v3(10, 1, 0)))?.name).toBe('step-wood');
    expect(tread(him(v3(20, 1, 0)))?.name).toBe('step-stone');
    expect(tread(him(v3(10, 0.9, 0)))?.name, 'drawn a little under the deck').toBe('step-wood');
    expect(tread(him(v3(10, 0, 5)))?.name, 'beside it').toBe('step-earth');
  });

  it('water counts up to 5 cm under his feet', () => {
    const { tread } = ears();
    expect(tread(him(v3(0, 0, 20)))?.name).toBe('step-water');
    expect(tread(him(v3(0, 0.54, 20)))?.name).toBe('step-water');
    expect(tread(him(v3(0, 0.56, 20)))?.name).toBe('step-earth');
    expect(tread(him(v3(0, 0, 30)))?.name).toBe('step-earth');
  });

  it('sprint and run the same, walking 4 dB softer, sneaking 8, also under a stroke of the sword', () => {
    const { tread } = ears();
    expect(tread(him(v3(), 'run'))?.gain).toBe(1);
    expect(tread(him(v3(), 'sprint'))?.gain).toBe(1);
    expect(tread(him(v3(), 'walk'))?.gain).toBeCloseTo(dB(-4));
    expect(tread(him(v3(), 'sneak'))?.gain).toBeCloseTo(dB(-8));
    expect(tread(him(v3(), 'cast', 'sneak'))?.gain).toBeCloseTo(dB(-8));
  });

  it('told by the event alone, he sneaks as softly', () => {
    const { l, hear } = ears();
    expect(hear(said(ME, 'terrain', false))?.gain).toBeCloseTo(dB(-4));
    l.look(him(v3(), 'sneak'), false);
    expect(hear(said(ME, 'terrain', false))?.gain).toBeCloseTo(dB(-8));
    expect(hear(said(9, 'terrain', false))?.gain, 'another one walks').toBeCloseTo(dB(-7));
  });

  it('over water his events count: faster and 12 dB softer than wading. No foot does', () => {
    const { l, tread, hear } = ears();
    const wade = tread(him(v3(0, 0, 20)))!;
    for (const anim of [['waterSkim'], ['throw', 'waterSkim']] as [AnimState, AnimState?][]) {
      l.look(him(v3(0, 0.5, 20), ...anim), true);
      const skim = hear(said(ME, 'water', true, v3(0, 0.5, 20)))!;
      expect(skim).toMatchObject({ name: 'step-water', speed: 1.25, own: true });
      expect(skim.gain).toBeCloseTo(wade.gain * dB(-12));
      expect(tread(him(v3(0, 0.5, 20), ...anim))).toBeNull();
    }
    l.look(him(v3(0, 0, 20)), true);
    expect(hear(said(ME, 'water', true, v3(0, 0, 20))), 'wading, his feet tell').toBeNull();
  });

  it('whether he runs over water is asked at the step, not of the last picture', () => {
    let over = true;
    const lv = level(), l = createListener({ level: lv, physics: new PhysicsWorld(lv), playerId: () => ME, overWater: () => over });
    l.look(him(v3(0, 0, 20)), true);
    expect(l.hear('footstep', said(ME, 'water')), 'drawn wading, already over it').toMatchObject({ name: 'step-water', speed: 1.25 });
    over = false;
    l.look(him(v3(0, 0.5, 20), 'waterSkim'), true);
    expect(l.hear('footstep', said(ME, 'water')), 'drawn over it, already wading').toBeNull();
  });

  it('an enemy 3 dB softer than he; the heavy samurai and the bosses 8 dB louder', () => {
    const spawn = (id: number, more: Partial<EnemySpawn>): EnemySpawn => ({ id, kind: 'ninja', pos: v3(), yaw: 0, groupId: 1, ...more });
    const { hear } = ears(level([spawn(5, {}), spawn(6, { class: 'heavy' }), spawn(7, { kind: 'shogun' }), spawn(8, { kind: 'shogun', boss: 'banditKing' }), spawn(9, { class: 'archer' })]));
    for (const id of [5, 9, 77]) expect(hear(said(id))?.gain, `${id}`).toBeCloseTo(dB(-3));
    for (const id of [6, 7, 8]) expect(hear(said(id))?.gain, `${id}`).toBeCloseTo(dB(8));
  });

  it('asks into the same two records every time, and nothing where the physics cannot tell', () => {
    const outs = { water: new Set<unknown>(), ground: new Set<unknown>() };
    const l = createListener({
      level: level(), playerId: () => ME,
      physics: {
        raycast: () => null,
        waterAt: (_x, _z, out) => (outs.water.add(out), null),
        groundHeight: (_x, _z, _y, out) => (outs.ground.add(out), out!),
      },
    });
    for (let i = 0; i < 5; i++) l.tread(him(v3(i, 0, 0)));
    for (const s of [outs.water, outs.ground]) {
      expect(s.size).toBe(1);
      expect(s.has(undefined)).toBe(false);
    }
    const bare = createListener({ level: level(), playerId: () => ME, physics: { raycast: () => null } });
    expect(bare.tread(him(v3(10, 1, 0)))?.name).toBe('step-earth');
  });
});

describe('feet and events', () => {
  let audio: GameAudio | null = null;
  beforeEach(() => fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES));
  afterEach(() => {
    audio?.dispose();
    audio = null;
    vi.unstubAllGlobals();
  });
  async function play() {
    const lv = level();
    const events = new EventBus<GameEvents>();
    const physics = new PhysicsWorld(lv);
    const a = (audio = createAudio({ events, level: lv, physics, playerId: () => ME }));
    a.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(a.ready).toBe(true));
    const ctx = FakeContext.all[0];
    const frame = (feet?: readonly FootDown[] | null, me: CharacterView | undefined = him(), paused = false) => {
      ctx.currentTime += 4; // (the last step has ended: the fake files are 3 s long)
      a.frame(camera(), paused, me, undefined, feet);
    };
    return { a, events, physics, ctx, frame, steps: () => ctx.sources.length };
  }

  it('as many steps as feet, however many events come between', async () => {
    const { events, frame, steps, a } = await play();
    frame(null);
    for (let i = 0; i < 12; i++) {
      for (let k = 0; k < i % 4; k++) events.emit('footstep', said());
      frame(i % 3 === 0 ? STEP : i % 3 === 1 ? [] : null);
    }
    expect(steps()).toBe(4);
    expect(a.heard.filter((h) => !h.silent).map((h) => h.name)).toEqual(Array(4).fill('step-earth')); // (the wind has no files yet)
  });

  it('a landing is no step', async () => {
    const { frame, steps } = await play();
    frame(LANDS);
    expect(steps()).toBe(0);
    frame(STEP);
    expect(steps()).toBe(1);
  });

  it('nobody ever tells of his feet: the events count, as before', async () => {
    const { events, frame, steps } = await play();
    for (let i = 0; i < 5; i++) {
      frame();
      events.emit('footstep', said());
    }
    expect(steps()).toBe(5);
  });

  it.each([['null', null], ['an empty list', []]] as const)('%s for the feet silences his events for good, nobody else’s', async (_, none) => {
    const { events, frame, steps } = await play();
    frame(none);
    events.emit('footstep', said());
    frame();
    events.emit('footstep', said());
    expect(steps()).toBe(0);
    events.emit('footstep', said(9));
    expect(steps()).toBe(1);
  });

  it('feet without a view of him cannot be placed: his events go on', async () => {
    const { a, events, steps } = await play();
    a.frame(camera(), false, undefined, undefined, STEP);
    expect(steps()).toBe(0);
    events.emit('footstep', said());
    expect(steps()).toBe(1);
  });

  it('over water only the events sound, and back on land only the feet', async () => {
    const { a, events, frame, steps } = await play();
    const skim = him(v3(0, 0.5, 20), 'waterSkim');
    frame(null, skim);
    events.emit('footstep', said(ME, 'water', true, v3(0, 0.5, 20)));
    expect(steps()).toBe(1);
    expect(a.heard.at(-1)?.name).toBe('step-water');
    frame(STEP, skim);
    expect(steps()).toBe(1);
    frame(null);
    events.emit('footstep', said());
    expect(steps()).toBe(1);
    frame(STEP);
    expect(steps()).toBe(2);
  });

  it('paused, no foot sounds', async () => {
    const { frame, steps } = await play();
    frame(STEP, him(), true);
    expect(steps()).toBe(0);
  });

  it('a frame without a foot asks the physics nothing and makes no node', async () => {
    const { physics, ctx, frame } = await play();
    const water = vi.spyOn(physics, 'waterAt');
    const ground = vi.spyOn(physics, 'groundHeight');
    const nodes = ctx.nodes.length;
    for (let i = 0; i < 1000; i++) frame(i % 2 ? null : []);
    expect(water).not.toHaveBeenCalled();
    expect(ground).not.toHaveBeenCalled();
    expect(ctx.nodes).toHaveLength(nodes);
    frame(STEP);
    expect(water).toHaveBeenCalledTimes(1);
  });

  it('all dry steps follow the one choice at once, water does not', async () => {
    const { a, frame } = await play();
    const versions = () => {
      const from = a.heard.length;
      for (const x of [0, 10, 20]) frame(STEP, him(v3(x, x ? 1 : 0, 0)));
      frame(STEP, him(v3(0, 0, 20)));
      return a.heard.slice(from).filter((h) => !h.silent).map((h) => `${h.name} ${h.version}`);
    };
    expect(versions()).toEqual(['step-earth a', 'step-wood a', 'step-stone a', 'step-water a']);
    a.settings.choose('step-earth', 'b');
    expect(versions()).toEqual(['step-earth b', 'step-wood b', 'step-stone b', 'step-water a']);
  });

  it('the charged spin is one heavy swish, and each body it meets a heavy blow', async () => {
    const { a, events } = await play();
    const up = v3(0, 1, 0);
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 });
    events.emit('hit', { attackerId: ME, targetId: 9, pos: v3(), damage: 1, kind: 'spin', dir: up, killed: false, heavy: false });
    expect(a.heard.map((h) => h.name)).toEqual(['sword-swish-heavy', 'hit-body-heavy']);
  });
});
