import * as T from 'three';
import { expect, it } from 'vitest';
import type { LevelPath, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { Forms, gateBridge } from './forms';
import { bridgeBorders } from './gateBridge';
import { bridgeWindGap, gateLeaves } from './gateLeaves';
import { mapleLeaves } from './leaves';
import { ground } from './ground';

const half = 8.5 / 2, dx = half / Math.sqrt(5);
const path: LevelPath = { leg: 3, id: 'stream-bridge', surface: 'boards', width: 2.8,
  points: [{ x: 33 - dx, y: 42, z: 340 - 2 * dx }, { x: 33 + dx, y: 42, z: 340 + 2 * dx }] };
const slice: Solid = { id: 17, leg: 3, tag: 'bridge-slice', material: 'wood',
  box: box3(31.75, 41.68, 335.37, 32.38, 42, 335.62) };

it('batches the stream crossing once and leaves other bridges and legacy maps alone', () => {
  const legacy = { ...slice, id: 19, tag: 'bridge' };
  const rail = { ...slice, id: 20, tag: 'bridge-rail' };
  const solids = [slice, rail, legacy, { ...slice, id: 18, box: box3(31.4, 41.68, 340, 34.7, 42, 340.25) }];
  expect(gateBridge({ paths: [path], solids })?.solids).toEqual([legacy]);
  expect(solids).toHaveLength(4);
  expect(gateBridge({ paths: [path], solids: [legacy] })).toBeUndefined();
  expect(gateBridge({ solids })).toBeUndefined();
});

it.each(['fork-rail','bridge-rail'])('draws the far-bank crossing once with %s without taking the stream rails or any other deck', tag => {
  const deck: LevelPath = { ...path, id:'fork-footbridge', points:[90.4,74.2].map(x=>({x,y:56,z:416.5})) };
  const plank: Solid = { ...slice, id:31, tag:'bridge', box:box3(74.2,55.68,414.9,90.4,56,418.1) };
  const rails = [-1,1].map(side=>{
    const z=416.5+side*1.61;
    return { ...slice,id:33+side,tag,box:box3(74.32,55.68,z-.15,90.28,56.933,z+.15) };
  });
  const oldRail={ ...slice, id:20, tag:'bridge-rail' }, unrelated={ ...slice, id:21, tag:'bridge' };
  const paths=[deck,path], solids=[plank,...rails,oldRail,slice,unrelated];
  const stream=gateBridge({paths,solids})!;
  expect(stream.solids).toEqual([plank,...rails,unrelated]);
  const fork=gateBridge({paths,solids:stream.solids},'fork-footbridge')!;
  expect(fork).toMatchObject({deck,slice:plank,sill:false,solids:[unrelated]});
  expect(gateBridge({paths:[deck],solids},'fork-footbridge')?.solids).toEqual([oldRail,slice,unrelated]);
  expect(gateBridge({paths,solids:rails},'fork-footbridge')).toBeUndefined();
  const forms=new Forms();
  forms.streamBridge(fork.deck,fork.slice);
  const mesh=forms.mesh(new T.MeshBasicMaterial());
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  const height=(x:number,z:number)=>{
    ray.ray.origin.set(x,58,416.5+z);
    return ray.intersectObject(mesh)[0].point.y-56;
  };
  for(const side of [-1,1]) {
    for(const x of [74.201,74.6,83.3,89.95,90.399]) expect(height(x,side*1.399)).toBeCloseTo(0,4);
    for(let j=0;j<10;j++) expect(height(74.44+(j+.5)*1.572,side*1.61)).toBeCloseTo(.933,4);
  }
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('replaces the step proxies on this crossing only, without mutating collision', () => {
  const sill: Solid = { ...slice, id: 21, tag: 'bridge-sill', material: 'stone' };
  const other: Solid = { ...sill, id: 22, leg: 2 };
  const solids = [sill, slice, other], original = structuredClone(solids);
  expect(gateBridge({ paths: [path], solids })).toMatchObject({ sill: true, solids: [other] });
  expect(solids).toEqual(original);
});

it('draws the last 60 cm flat and the next metre as one unbroken 17 cm fall', () => {
  const forms = new Forms();
  forms.streamBridge(path, slice, undefined, true);
  const mesh = forms.mesh(new T.MeshBasicMaterial());
  mesh.geometry.translate(-33, -42, -340).rotateY(-Math.atan2(4, 8));
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  for (const end of [-1, 1]) for (const u of [-.599, -.31, -.001, .001, .07, .38, .71, .98, .999]) {
    for (const x of [-1.399, -1.004, -.61, -.2, .03, .96, 1.399]) {
      ray.ray.origin.set(x, 2, end * (half + u));
      expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(-.17 * Math.max(0, u), 4);
    }
  }
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('keeps the break in leaf fall where the stone path crosses the slices', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(25, 332, 1, 17, 17, () => 41.5);
  level.paths = [{ ...path, id: 'thousand-gates-paving', surface: 'stone' }];
  level.decor = [{ kind: 'torii', id: 1, tag: 'tunnel', yaw: 0, seed: 1, pos: path.points[0], scale: 1 }];
  const floor = new Heightfield(level.terrain);
  level.solids = [];
  expect(gateLeaves(level, floor).length).toBeGreaterThan(0);
  level.paths.push(path);
  level.solids = Array.from({ length: 33 }, (_, i) => {
    const z = 336 + i / 4, x = 33 + (z - 340) / 2;
    return { ...slice, id: i, box: box3(x - .3, 41.68, z, x + .3, 42, z + .25) };
  });
  expect(gateLeaves(level, floor)).toHaveLength(0);
});

it('fits the drawn paving at both ends without grading the gameplay heightfield', () => {
  const data = terrainFromFn(25, 332, 2, 9, 9, (x, z) => 42 + (2 * (x - 33) - (z - 340)) * .09);
  const original = data.heights.slice();
  const deck = { ...path, points: path.points.map((p, i) => ({ ...p, y: p.y + i * .367 })) };
  const mesh = ground(data, new T.MeshBasicMaterial(), [], undefined, undefined, undefined, deck);
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  for (const p of deck.points) for (let i = -14; i <= 14; i++) {
    const d = .1 * i / Math.sqrt(5);
    ray.ray.origin.set(p.x + 2 * d, 44, p.z - d);
    const gap = p.y - ray.intersectObject(mesh)[0].point.y;
    expect(gap).toBeCloseTo(0, 4);
  }
  expect(data.heights).toEqual(original);
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('returns the stone footing only at a high bank and keeps the lane clear', () => {
  const terrain = new Heightfield(terrainFromFn(25, 332, 1, 17, 17, (x,z) =>
    42 + .14 * (2 * (x - 33) - (z - 340)) / (1.4 * Math.sqrt(5))));
  const deck = { ...path, points: path.points.map((p, i) => ({ ...p, y: p.y + i * .367 })) };
  const forms = new Forms();
  forms.streamBridge(deck, slice, terrain);
  const mesh = forms.mesh(new T.MeshBasicMaterial());
  mesh.geometry.translate(-33, -42, -340).rotateY(-Math.atan2(4, 8));
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  const hits = (x: number, z: number) => {
    ray.ray.origin.set(x, 1, z);
    return ray.intersectObject(mesh);
  };
  for (const z of [-half - .22, -half + .22]) {
    expect(hits(1.53, z).some(hit => Math.abs(hit.point.y - .16) < .0001)).toBe(true);
  }
  expect(hits(1.39, -half + .001)[0].point.y).toBeCloseTo(0, 4);
  expect(hits(-1.53, -half - .22)).toHaveLength(0);
  expect(hits(1.53, half + .22)).toHaveLength(0);
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('keeps the legacy wind when only the path matches or the sill belongs to another leg', () => {
  const level = makeTestLevel();
  level.paths = [path];
  level.solids = [{ ...slice, tag: 'bridge' }];
  expect(bridgeWindGap(level)).toBeUndefined();
  level.solids.push({ ...slice, id: 18, tag: 'bridge-sill', leg: 2 });
  expect(bridgeWindGap(level)).toBeUndefined();
});

it('keeps even wind from nearby crowns off the boards throughout its fall', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(25, 332, 1, 17, 17, () => 42);
  level.paths = [path];
  level.solids = [slice, { ...slice, id: 18, tag: 'bridge-sill', material: 'stone' }];
  level.decor = [33, 34, 35].map((x, id) => ({ kind: 'maple', id, seed: id, yaw: 0, scale: 1, pos: { x, y: 42, z: 340 } }));
  const { mesh, update } = mapleLeaves(level);
  update(new T.Vector3(33, 43, 340), 0);
  expect(mesh.count).toBeGreaterThan(0);
  const m = new T.Matrix4();
  let flying=0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const [r, air] = m.elements;
    if (air) flying++;
    for (let j=0; j<(air ? 32 : 1); j++) {
      const a=j*Math.PI/16, reach=air ? 3.25 : 0;
      const x = m.elements[12] - 33 + reach*Math.cos(a), z = m.elements[14] - 340 + reach*Math.sin(a);
      expect(Math.abs(x + 2 * z) / Math.sqrt(5) > half + r ||
        Math.abs(2 * x - z) / Math.sqrt(5) > path.width / 2 + r).toBe(true);
    }
  }
  expect(flying).toBeGreaterThan(0);
  mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose();
});

it('follows the paving on both banks, including when the far approach bends', () => {
  const { x, z } = path.points[1], d = 1 / Math.sqrt(5);
  const paving: LevelPath = { ...path, surface: 'stone', points: [...path.points,
    { x: x + 2.4*d, y: 42, z: z + 3.8*d }] };
  const { bridgeAxis, bridgeEdges } = bridgeBorders(path, paving);
  expect(bridgeAxis.value.toArray()).toEqual([33, 340, expect.closeTo(d), expect.closeTo(2*d)]);
  expect(bridgeEdges.value.toArray()).toEqual([expect.closeTo(half), 1.4, expect.closeTo(0), expect.closeTo(.2)]);
});

it.each([0, .37, -.37])('meets both banks with flush dressed stone and a 2.8 m open lane (rise %s m)', rise => {
  const forms = new Forms();
  const points = path.points.map((p, i) => ({ ...p, y: p.y + (i - .5) * rise }));
  forms.streamBridge({ ...path, points }, slice);
  const mesh = forms.mesh(new T.MeshBasicMaterial());
  // Measure in the road frame, not its much larger world-space bounding box.
  const g = mesh.geometry.translate(-33, -42, -340).rotateY(-Math.atan2(4, 8));
  const edge = path.width / 2;
  g.computeBoundingBox();
  for (const [face, sign] of [['min', -1], ['max', 1]] as const) {
    expect(g.boundingBox![face].z).toBeCloseTo(sign * half, 4);
  }
  const p = g.attributes.position;
  let nearest = Infinity;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) - p.getZ(i) * rise / (2 * half) > .003) nearest = Math.min(nearest, Math.abs(p.getX(i)));
  }
  expect(nearest).toBeCloseTo(1.4485, 4);
  expect(g.boundingBox!.min.y).toBeLessThan(-1.14 - Math.abs(rise) / 2);

  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  const height = (x: number, z: number) => {
    ray.ray.origin.set(x, 2, z);
    return ray.intersectObject(mesh)[0].point.y - z * rise / (2 * half);
  };
  for (const end of [-1, 1]) {
    // Span the field, recessed keys and edge stones of the 46 cm sill.
    for (const u of [.001, .049, .067, .23, .42, .456]) for (let i = -14; i <= 14; i++) {
      expect(height(i * .0999, end * (half-u))).toBeCloseTo(0, 4);
    }
    for (let i = 0; i <= 40; i++) {
      const z = T.MathUtils.lerp(-half+.001, half-.001, i/40);
      for (const x of [edge-.001, .37]) {
        const y = height(end*x, z);
        expect(y).toBeGreaterThan(-.009);
        expect(y).toBeLessThan(.003);
      }
    }
    // Same rail axis, top and five bays as the Journey collision proxy.
    const x = end*1.61;
    for (let j = 0; j <= 5; j++) {
      const z = -4.01 + j*1.604;
      expect(height(x+.0001, z)).toBeCloseTo(j === 0 || j === 5 ? 1.433 : 1.3392, 3);
      if (j < 5) expect(height(x, z+.802)).toBeCloseTo(.933, 4);
    }
  }
  // Both low sides need a full-width footing, including the mortar
  // behind the open joints in each alternating course.
  ray.ray.direction.set(0, 0, 1);
  for (const end of [-1, 1]) for (const y of [-.3, -.7, -1.14]) {
    ray.ray.direction.z = -end;
    for (let i = -13; i <= 13; i++) {
      ray.ray.origin.set(i / 10, y + end * rise / 2, end * (half + 1));
      expect(ray.intersectObject(mesh)[0].distance).toBeLessThan(1.03);
    }
  }
  g.dispose();
  mesh.material.dispose();
});
