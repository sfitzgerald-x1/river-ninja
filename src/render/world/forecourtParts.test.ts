import { ShaderMaterial } from 'three';
import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { forecourt } from './forecourt';
import { courtFloor } from './courtFloor';

const solid = (id: number, tag: string, x: number, top: number): Solid => ({ id, tag, material: 'stone', box: box3(x - 0.6, 78, 916, x + 0.6, top, 917.5) }) as Solid;
const court = (...solids: Solid[]) => forecourt({ solids } as unknown as Level);

it('the torii, the bell and the lamps before the Shogun’s hall are drawn with and without the basin; a level without them has none', () => {
  const piers = [solid(1, 'forecourt-gate-pier', -3.6, 84), solid(2, 'forecourt-gate-pier', 3.6, 84)];
  const rest = [solid(3, 'forecourt-bell-dome', -15, 80.2), solid(4, 'lantern-post', 9, 80)];
  const bare = court(...piers, ...rest)!;
  expect([...bare.handled].map((s) => s.id).sort()).toEqual([1, 2, 3, 4]);
  expect(court(...piers, ...rest, solid(5, 'forecourt-basin', 0, 78.9))!.handled.size).toBe(5);
  expect(court(solid(6, 'lantern-post', 9, 80))).toBeUndefined();
});

it('anchors the west drift to the drawn patio, not the hall props or levels without paving', () => {
  const terrain = new ShaderMaterial(), props = new ShaderMaterial();
  const level = makeTestLevel();
  level.solids.push({ id: 1, material: 'roof', tag: 'temple-hall', box: box3(-19, 98.6, 935, 19, 99.2, 961) });
  const flags = { id: 2, kind: 'paving' as const, tag: 'forecourt-patio', box: box3(-12, 89.98, 921, 12, 90.02, 935) };
  courtFloor(level, terrain, props);
  expect(terrain.defines.FORECOURT_DRIFT).toBeUndefined();
  courtFloor({ ...level, drawn: [flags] }, terrain, props);
  expect(terrain.defines.FORECOURT_DRIFT).toBe(1);
  expect(terrain.uniforms.westFlags.value.toArray()).toEqual([-12, 90.02, 921]);
  expect(props.defines.FORECOURT_DRIFT).toBeUndefined();
  terrain.dispose(); props.dispose();
});
