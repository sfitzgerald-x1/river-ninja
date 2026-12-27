import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { PalaceBuilder } from '../../world/journey/palace/kit';
import { mapleHall as buildShell } from '../../world/journey/palace/mapleHall';
import { MAPLE_HALL as H } from '../../world/journey/palace/mapleHallData';
import { Sight } from '../ink/sight';
import { mapleHall } from './mapleHall';

// Use the real builder without rebuilding the whole journey. Exercise a
// raised court, where assuming the plan's floor would sink everything.
const level = makeTestLevel(), b = new PalaceBuilder(level);
buildShell({level, b, changed: [], removed: [], stairs: [], coped: new Set()});
const parts = b.added;
for (const {box} of parts) { box.min.y += 12; box.max.y += 12; }
const floor = parts.find(s => s.tag === 'garden-hall-boards')!.box.max.y;
const centre = (H.screens.z0 + H.screens.z1)/2;

function draw() {
  const ctx = new Proxy({createLinearGradient: () => ({addColorStop() {}})}, {
    get: (t,k) => Reflect.get(t,k) ?? (() => {}),
  });
  vi.stubGlobal('document', {createElement: () => ({getContext: () => ctx})});
  return mapleHall(parts, new T.MeshBasicMaterial(), new Sight())!;
}
afterEach(() => { vi.unstubAllGlobals(); });

it('builds both tiers with the room at load; both follow the shell to 15 cm and leave the gallery catch clear', () => {
  const {near, far, paper} = draw();
  expect(near.material).toBe(far.material);
  expect(near.geometry.attributes.sightFade.count).toBe(near.geometry.attributes.position.count);
  expect(near.geometry.index!.count/3).toBeLessThan(18000);
  expect(far.geometry.index!.count).toBeLessThan(near.geometry.index!.count*.3);
  const boxes = parts.filter(s => s.tag !== H.screens.tag).map(({box}) => new T.Box3(new T.Vector3().copy(box.min), new T.Vector3().copy(box.max)));
  const v = new T.Vector3(), center = new T.Vector3();
  const check = (mesh: T.Mesh) => {
    const {attributes:{position}, index} = mesh.geometry;
    let worst = 0, where = '';
    const measure = (p: T.Vector3) => {
      let distance = Infinity;
      for (const box of boxes) distance = Math.min(distance, box.distanceToPoint(p));
      if (distance>worst) { worst = distance; where = p.toArray().join(','); }
    };
    for (let i=0; i<position.count; i++) measure(v.fromBufferAttribute(position,i));
    for (let i=0; i<index!.count; i+=3) {
      center.set(0,0,0);
      for (let k=0; k<3; k++) center.add(v.fromBufferAttribute(position,index!.getX(i+k)));
      measure(center.multiplyScalar(1/3));
    }
    expect.soft(worst, mesh.name+' at '+where).toBeLessThanOrEqual(.1501);
  };
  paper.setOpen(true); paper.update(1);
  for (const mesh of [near, far, paper.mesh]) {
    expect(mesh.geometry.groups).toHaveLength(0);
    check(mesh);
  }
  const gallery = floor-H.boards+H.deck;
  for (const mesh of [near,far]) {
    // From the lawn, the ridge must stand well above the long center
    // eave and both ends of that eave must turn up, even at low detail.
    const ridge = (H.x0+H.x1)/2, edge = ridge+H.roof.ridge/2+H.roof.courses*H.roof.wide-.025;
    const top = (x:number,z:number) => new T.Raycaster(new T.Vector3(x,gallery+10,z),new T.Vector3(0,-1,0))
      .intersectObject(mesh)[0].point.y;
    const lip = top(edge,centre);
    expect(top(ridge,centre)-lip).toBeGreaterThan(2);
    for (const end of [H.z0-H.roof.over+.07, H.z1+H.roof.over-.07]) expect(top(edge,end)-lip).toBeGreaterThan(.42);
    for (let z=H.rail.gap[0]+.1; z<H.rail.gap[1]; z+=.25) {
      const ray = new T.Raycaster(new T.Vector3(H.x1+1,gallery+.83,z),new T.Vector3(-1,0,0),0,2);
      expect(ray.intersectObject(mesh)).toHaveLength(0);
    }
    const down = new T.Raycaster(new T.Vector3(H.x1-.05,gallery+.5,centre),new T.Vector3(0,-1,0));
    expect(down.intersectObject(mesh)[0].point.y).toBeCloseTo(gallery,1);
  }
});

it('keeps the paper opaque and shadow-free; slides for one second, revealing the painted divider, with no rebuilds', () => {
  const {paper} = draw(), {geometry, material} = paper.mesh;
  const position = geometry.getAttribute('position') as T.BufferAttribute;
  const gap = () => position.getZ(5) - position.getZ(0);
  const front = () => new T.Raycaster(new T.Vector3(H.x1+1,floor+1.5,centre),new T.Vector3(-1,0,0))
    .intersectObject(paper.mesh)[0].point.x;
  expect(paper.mesh.receiveShadow || paper.mesh.castShadow || material.transparent).toBe(false);
  expect(material.isMeshBasicMaterial).toBe(true);
  const release = vi.fn(); material.map!.addEventListener('dispose', release);
  paper.update(30);
  expect(front()).toBeCloseTo(H.front,1);
  paper.setOpen(true); paper.update(0);
  expect(gap()).toBeLessThanOrEqual(0);
  paper.update(.3);
  expect(gap()).toBeGreaterThan(2);
  expect(front()).toBeCloseTo(H.stair.x1 + H.stair.divider,1);
  for (let i=0; i<6; i++) { paper.setOpen(true); paper.update(.1); }
  expect(gap()).toBeLessThan(H.screens.z1-H.screens.z0-.03);
  paper.update(.1);
  expect(gap()).toBeCloseTo(H.screens.z1-H.screens.z0,2);
  const uploaded = position.version;
  paper.setOpen(true); paper.update(300);
  expect(position.version).toBe(uploaded);
  paper.setOpen(false);
  expect(front()).toBeCloseTo(H.front,1);
  expect(paper.mesh.geometry).toBe(geometry);
  expect(paper.mesh.material).toBe(material);
  material.dispose(); expect(release).toHaveBeenCalledOnce();
});
