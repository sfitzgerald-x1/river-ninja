import { expect, it } from 'vitest';
import * as T from 'three';
import type { CharacterView, Level } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { SnowTracks } from './snowTracks';

function setup(y = 2) {
  const level = {
    terrain: terrainFromFn(-8, -8, 1, 17, 17, () => y), solids: [], zones: [], rivers: [],
    backdrop: { snow: { line: 0, full: 1 }, sunDir: { x: -.2, y: .38, z: .9 } },
  } as unknown as Level;
  const scene = new T.Scene();
  const tracks = new SnowTracks(level, scene);
  const eye = { x: 0, y: 4, z: 0 };
  const move = (t: number, z: number, anim: CharacterView['anim']) => {
    const v = { id: 3, kind: 'ninja', hp: 2, grounded: true, pos: { x: 0, y, z }, yaw: 0, anim, animProgress: .5 } as CharacterView;
    tracks.update(eye, t, 1/60, [v]);
  };
  return { mesh: tracks.mesh, move, scene };
}

it.each(['dodge', 'slide', 'slideAttack'] as const)('caps just the foremost %s stamp, without another quad', anim => {
  const { mesh, move } = setup();
  move(0, 0, anim);
  move(.05, .62, anim); // three stamps in this frame, newest first
  const g = mesh.geometry, pressure = g.getAttribute('pressure');
  expect(g.instanceCount).toBe(4);
  move(.1, .62, 'idle');
  expect(g.instanceCount).toBe(4);
  expect([0,1,2,3].map(i => pressure.getW(i))).toEqual([1,-1,1,1]);
  expect(g.getAttribute('origin').getZ(1)).toBeCloseTo(.62);
  move(47, .62, 'idle');
  expect(g.instanceCount).toBe(0);
});

it('keeps a neutral gutter around each snow imprint and a lit and shaded lip on both banks', () => {
  const { mesh } = setup();
  const { data, width, height } = mesh.material.uniforms.brush.value.image;
  expect([width, height]).toEqual([192, 96]);
  const relief = (x: number, y: number) => data[4 * (width*y + x) + 3] - 128;
  for (const y of [0,47,48,95]) for (let x=0; x<width; x++) expect(relief(x,y)).toBe(0);
  for (const x of [0,95,96,191]) for (let y=0; y<height; y++) expect(relief(x,y)).toBe(0);
  for (const x of [96,144]) {
    const bank = Array.from({length:48}, (_,i) => relief(x+i,24));
    expect(Math.min(...bank)).toBeLessThan(-45);
    expect(Math.max(...bank)).toBeGreaterThan(45);
  }
});

it('leaves neither a drag nor a boot print below the snow line', () => {
  const { mesh, move, scene } = setup(-1);
  move(0, 0, 'slide');
  scene.userData.snowContacts = new Map([[3,[{x:0,z:0,yaw:0,side:1}]]]);
  move(.3, 0, 'idle');
  expect(mesh.geometry.instanceCount).toBe(0);
});
