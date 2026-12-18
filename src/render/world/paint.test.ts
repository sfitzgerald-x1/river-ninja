import {expect, it} from 'vitest';
import type {Decor, DecorKind} from '../../core/contract';
import {makeTestLevel} from '../../core/testLevel';
import {Heightfield} from '../../core/terrain';
import {paint} from './paint';

it.each([true, false])('markers do not alter subsequent seeded ground washes (preview: %s)', preview => {
  const level = makeTestLevel();
  const pos = {...level.spawns.player};
  pos.y = new Heightfield(level.terrain).height(pos.x, pos.z);
  const item = (kind: DecorKind, y = pos.y): Decor => ({kind, id:1, pos:{...pos, y}, yaw:0, scale:1, seed:5});
  function trace(decor: Decor[]) {
    const strokes: number[][] = [];
    const trace = (...args: number[]) => strokes.push(args);
    const noop = () => {};
    const c = {canvas:{width:256,height:256}, fillRect:noop, scale:noop, translate:noop, rotate:noop,
      beginPath:noop, closePath:noop, ellipse:trace, lineTo:trace, fill:noop, save:noop, restore:noop};
    paint(c as unknown as CanvasRenderingContext2D, {...level, solids:[], decor}, preview);
    return strokes;
  }
  const props = [item('banner'), item('torii')];
  const marker = 'routeMarker' as DecorKind;
  expect(trace([props[0]])).toHaveLength(preview ? 1 : 21);
  expect(trace([item(marker), item(marker, pos.y+5), item('mist'), ...props])).toEqual(trace(props));
});
