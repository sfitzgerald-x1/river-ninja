// THE GARDEN'S DRAWING IS LOADED LATE (gardenBundle.ts): the game goes on in the meantime and tells the drawing things only once. Three that got lost: the doors' leaves, a gate that stands open, the map of the seasons.
import * as T from 'three';
import { expect, it } from 'vitest';
import type { GameEvents, Level, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import main from '../../game/main.ts?raw';
import { InkWorldRenderer } from './index';

const solid = (id: number, tag: string): Solid => ({ id, tag, material: 'wood', box: box3(id, 0, 0, id + 1, 3, 1) });

/** The renderer with a drawing that arrives when told, and `build` in place of the scene. */
function lateWorld(build: (l: Level, events?: EventBus<GameEvents>) => void) {
  let arrive!: (art: never) => void;
  class Probe extends InkWorldRenderer {
    protected override loadGarden = () => new Promise<never>((r) => (arrive = r));
  }
  const world = new Probe();
  (world as unknown as { buildScene: (...a: unknown[]) => void }).buildScene = (l, _art, _scene, _renderer, events) => build(l as Level, events as EventBus<GameEvents>);
  const level = makeTestLevel();
  level.solids = [solid(9001, 'temple-gatehouse')];
  return { world, level, arrive: () => arrive({} as never) };
}

it('draws the doors that are taken out of the level right after `init`, and leaves the level as it is by then', async () => {
  let drawn: Solid[] | null = null;
  const { world, level, arrive } = lateWorld((l) => void (drawn = [...l.solids]));
  level.solids.push(solid(9002, 'garden-door-2'));
  world.init(level, new T.Scene(), {} as T.WebGLRenderer);
  level.solids.splice(level.solids.length - 1);
  level.solids.push(solid(9003, 'put in while it loads'));
  const now = level.solids;
  expect(drawn, 'nothing is drawn before its file is there').toBeNull();
  arrive();
  await world.gardenChunk;
  expect(drawn!.map((s) => s.id), 'as the level stood at the call').toEqual([9001, 9002]);
  expect(level.solids, 'the same list as before the drawing').toBe(now);
  expect(level.solids.map((s) => s.id)).toEqual([9001, 9003]);
});

it('tells the bars what happened to the gates while they were not drawn yet: once, in order, and to nobody else', async () => {
  const events = new EventBus<GameEvents>(), bars: string[] = [], sound: string[] = [];
  const { world, level, arrive } = lateWorld((_l, bus) => void bus!.on('barredGateShut', (e) => bars.push(`${e.gateId} ${e.state}`)));
  events.on('barredGateShut', (e) => sound.push(`${e.gateId} ${e.state}`));
  const tell = (gateId: number, state: GameEvents['barredGateShut']['state']) => events.emit('barredGateShut', { gateId, pos: { x: 0, y: 0, z: 0 }, state, restored: true });
  world.init(level, new T.Scene(), {} as T.WebGLRenderer, events);
  tell(4, 'shut');
  tell(4, 'open');
  arrive();
  await world.gardenChunk;
  expect(bars, 'what they missed').toEqual(['4 shut', '4 open']);
  tell(4, 'shut');
  expect(bars, 'and from then on as it happens').toEqual(['4 shut', '4 open', '4 shut']);
  expect(sound, 'who listened all along hears nothing twice').toEqual(['4 shut', '4 open', '4 shut']);
});

it('the game asks for the map of the seasons once the drawing stands, before the shaders are warmed up (or it snows in all four)', () => {
  const stands = main.indexOf('awaitGardenChunk(gardenChunk'), warm = main.indexOf('warmUp(', stands);
  expect(stands).toBeGreaterThan(0);
  expect(warm).toBeGreaterThan(stands);
  expect(main.slice(stands, warm)).toMatch(/^(?!\s*\/\/).*setGardenSeasons\?\.\(world\.gardenSeasons\?\.\(\)\)/m);
});
