import {expect, it} from 'vitest';
import {ascent} from '../../poc/world-art/ascent';
import type {Decor, DecorKind, Level} from '../../core/contract';
import {makeTestLevel} from '../../core/testLevel';
import {Heightfield} from '../../core/terrain';
import {paint} from './paint';

function trace(level: Level, decor: Decor[], preview: boolean) {
  const strokes: number[][] = [];
  const record = (...args: number[]) => strokes.push(args);
  const noop = () => {};
  const c = {canvas:{width:256,height:256}, fillRect:noop, scale:noop, translate:noop, rotate:noop,
    beginPath:noop, closePath:noop, ellipse:record, lineTo:record, fill:noop, save:noop, restore:noop};
  paint(c as unknown as CanvasRenderingContext2D, {...level, decor}, preview);
  return strokes;
}

it('appends the route without reseeding the shoulder rocks, shrine or torii path',()=>{
  const level=ascent();
  // Original fixture through the shrine bell (046d36c). IDs seed the outcrops.
  expect(level.solids.slice(-6,-2).map(s=>[s.tag,s.id])).toEqual(
    [4923,4924,4925,4926].map(id=>['rock',id]));
  const bell=level.decor.findIndex(d=>d.tag==='shrine-bell');
  expect(level.decor[bell]).toMatchObject({id:4927,seed:10257});
  const legacy=level.decor.slice(0,bell+1);
  expect(legacy).toHaveLength(3777);
  expect(level.decor.slice(bell+1).map(d=>d.kind)).toEqual(Array(6).fill('routeMarker'));
  for(const preview of [true,false]) {
    const before=trace(level,legacy,preview), after=trace(level,level.decor,preview);
    expect(before).toHaveLength(preview ? 14228 : 89468);
    // Compare all dabs and brush vertices, including those after the bell.
    expect(after.findIndex((v,i)=>v.some((n,j)=>n!==before[i]?.[j]))).toBe(-1);
    expect(after.length).toBe(before.length);
  }
});

it.each([true, false])('markers do not alter subsequent seeded ground washes (preview: %s)', preview => {
  const level = makeTestLevel();
  const pos = {...level.spawns.player};
  pos.y = new Heightfield(level.terrain).height(pos.x, pos.z);
  const item = (kind: DecorKind, y = pos.y): Decor => ({kind, id:1, pos:{...pos, y}, yaw:0, scale:1, seed:5});
  const sample=(decor: Decor[])=>trace(level,decor,preview);
  const props = [item('banner'), item('torii')];
  const marker = 'routeMarker';
  expect(sample([props[0]])).toHaveLength(preview ? 1 : 21);
  expect(sample([item(marker), item(marker, pos.y+5), item('mist'), ...props])).toEqual(sample(props));
});
