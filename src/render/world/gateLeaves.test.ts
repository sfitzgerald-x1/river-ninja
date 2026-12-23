import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { mapleLeaves } from './leaves';
import { cherryDrifts, gateLeaves } from './gateLeaves';
import { ground as groundMesh } from './ground';

it('gathers pink petals on the two sloping maze shoulders, not the running line',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-6,-16,1,13,33,(x,z)=>x*.1-z*.07);
  level.paths=[{id:'sakura-maze',surface:'earth',width:3.6,points:[-14,14].map(z=>({x:0,y:0,z}))}];
  level.decor=[{kind:'blossom',id:1,tag:'sakura-maze',seed:2,yaw:0,scale:1,pos:{x:3,y:.3,z:0}}];
  const ground=new Heightfield(level.terrain),wind=mapleLeaves(level);
  wind.update(new T.Vector3(0,2,0),0);
  let left=0,right=0;
  const m=new T.Matrix4();
  for(let i=0;i<wind.mesh.count;i++) {
    wind.mesh.getMatrixAt(i,m);
    const e=m.elements,x=e[12],z=e[14];
    expect(e[3]).toBe(1);expect(e[1]).toBe(0);expect(e[10]).toBe(0);
    expect(e[8]).toBeGreaterThan(.32);
    expect(e[13]).toBeCloseTo(ground.height(x,z)+.01,5);
    expect(Math.abs(x)).toBeGreaterThan(.92);expect(Math.abs(x)).toBeLessThan(2.67);
    if(x<0) left++;else right++;
  }
  expect(Math.min(left,right)).toBeGreaterThan(220);
  level.decor[0].tag='glade';expect(cherryDrifts(level,ground)).toHaveLength(0);
  level.decor[0].tag='sakura-maze';level.paths[0].id='grove';expect(cherryDrifts(level,ground)).toHaveLength(0);
  wind.mesh.dispose();wind.mesh.geometry.dispose();wind.mesh.material.dispose();
});

it('banks leaves at the Thousand Gates, against their posts and on steps in the same wind draw', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(-5, -14, 1, 11, 30, (x, z) => .18 * z + .025 * x * z + .12 * x * Math.min(z + 7, 0));
  const ground = new Heightfield(level.terrain);
  level.decor = [{ kind: 'torii', id: 1, tag: 'tunnel', yaw: 0, seed: 1, pos: { x: 0, y: 0, z: 0 }, scale: 1 }];
  level.paths = [{ id: 'thousand-gates-paving', surface: 'stone', width: 2.6,
    points: [-11, 0, 11].map(z => ({ x: 0, y: ground.height(0, z), z })) }];
  level.solids = [
    { id: 1, leg: 3, material: 'wood', tag: 'torii-post', box: box3(1.9, -1, -.2, 2.3, 5, .2) },
    { id: 2, leg: 3, material: 'stone', tag: 'temple-step', box: box3(-2, 0, 12, 2, 3, 12.65) },
  ];
  const floor = groundMesh(level.terrain, new T.MeshBasicMaterial());
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  const { mesh, update } = mapleLeaves(level);
  const eye = new T.Vector3(0, 2, 0), m = new T.Matrix4();
  update(eye, 0);
  let air = 0, needles = 0, steps = 0, posts = 0, edge = 0, lane = 0, error = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    const e = m.elements, [x, y, z] = e.slice(12);
    if (e[1] > 0) { air++; if (e[3] === 4) needles++; continue; }
    if (z > 12) {
      steps++;
      expect(y).toBeCloseTo(3.01, 2);
      expect(Math.abs(x) + e[0]).toBeLessThan(2);
      expect(Math.abs(z - 12.325) + e[0]).toBeLessThan(.325);
      continue;
    }
    if (Math.hypot(x - 2.1, z) < .6) posts++;
    if (Math.abs(Math.abs(x) - 1.3) < .45) edge++;
    if (Math.abs(x) < .45) lane++;
    for (const dx of [-e[0], 0, e[0]]) for (const dz of [-e[0], 0, e[0]]) {
      const height = y - (dx * e[5] + dz * e[2]) / e[9];
      ray.ray.origin.set(x + dx, 10, z + dz);
      const gap = height - ray.intersectObject(floor, false)[0].point.y;
      error = Math.max(error, Math.abs(gap - .01));
    }
  }
  expect(error).toBeLessThan(.01); // above the triangles and never over 2 cm clear
  expect(edge).toBeGreaterThan(5 * lane);
  expect(lane).toBeGreaterThan(0);
  expect(posts).toBeGreaterThan(10);
  expect(steps).toBe(12);
  expect(air).toBeGreaterThan(70);
  expect(needles).toBeGreaterThan(0);
  const buffer = mesh.instanceMatrix.array;
  update(eye.set(180, 20, 0), 1);
  expect(mesh.visible).toBe(false);
  update(eye.set(0, 2, 4), 2);
  expect(mesh.instanceMatrix.array).toBe(buffer);
  mesh.dispose(); mesh.material.dispose(); mesh.geometry.dispose();
  floor.geometry.dispose(); floor.material.dispose();
});

it('rejects tread litter where rising ground covers any part of a card', () => {
  const level = makeTestLevel();
  // Every centre is at x <= .12, clear of the bank. Only the outer
  // parts of the uphill cards intersect it, so a centre check won't do.
  level.terrain = terrainFromFn(-4, -5, .5, 17, 21, x => .88 + x);
  level.decor = [{ kind: 'torii', id: 1, tag: 'tunnel', yaw: 0, seed: 1, pos: { x: 0, y: 1, z: -3 }, scale: 1 }];
  level.paths = [{ id: 'thousand-gates-paving', surface: 'stone', width: 2.6,
    points: [{ x: 0, y: 1, z: -4 }, { x: 0, y: 1, z: -3 }] }];
  level.solids = [{ id: 1782, leg: 3, material: 'stone', tag: 'temple-step', box: box3(-.25, 0, 2, .25, 1, 2.65) }];
  const floor = groundMesh(level.terrain, new T.MeshBasicMaterial(), level.solids);
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0));
  let kept = 0;
  for (const { pos, buf } of gateLeaves(level, new Heightfield(level.terrain))) {
    if (pos.z < 2) continue;
    for (let i = 0; i < buf.length; i += 16) {
      kept++;
      const r = buf[i], x = buf[i + 12], y = buf[i + 13], z = buf[i + 14];
      for (const dx of [-r, 0, r]) for (const dz of [-r, 0, r]) {
        ray.ray.origin.set(x + dx, 5, z + dz);
        expect(y).toBeGreaterThan(ray.intersectObject(floor, false)[0].point.y);
      }
      expect(y).toBeCloseTo(1.01, 2);
    }
  }
  expect(kept).toBeGreaterThan(0);
  expect(kept).toBeLessThan(12);
  floor.geometry.dispose(); floor.material.dispose();
});
