import { expect, it } from 'vitest';
import * as T from 'three';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { sakuraCamp } from './campfire';
import { gateBridge } from './forms';
import { huntFloor, plantFloor, snowFloor } from './forestFloor';
import { ground } from './ground';
import { Grove, treeKey } from './grove';
import { WalkingPaths } from './paths';

it.each([1, 42])('buries the downhill edge of every Journey bamboo foot (seed %i)', seed => {
  const level = buildJourney(seed), camp = sakuraCamp(level.decor);
  const paths = new WalkingPaths(level.paths, level.solids);
  const grove = new Grove({ ...level, zones: [], decor: level.decor.filter(d => d.kind === 'bamboo') },
    paths, camp?.tree.pos, camp?.fire.pos);
  // The bent shaft is pinned at local y=0. Take the whole footprint from the
  // final instance, not the decor centre (which can predate a terrain cut).
  const field = new Heightfield(level.terrain);
  const cliffs = new Set(level.decor.filter(d => d.kind==='bamboo' && d.tag?.split(' ').includes('slope') &&
    field.slopeDeg(d.pos.x,d.pos.z)>65).map(d => treeKey(d.pos.x,d.pos.z)));
  const feet = grove.stems.filter(s => s.bamboo && s.active).map(stem => {
    const foot = new T.Box3(new T.Vector3(-.5,0,-.5), new T.Vector3(.5,0,.5)).applyMatrix4(stem.transform);
    // On bare cliff even a buried end reads as a dangling point (#9114).
    const m = stem.transform.elements;
    return { foot, cliff: !stem.collidable && cliffs.has(treeKey(m[12],m[14])) };
  });
  for (const mesh of grove.meshes) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
  // Coverage guard only: the valley has as few as 3,765 Grove canes. Every foot must still be buried.
  expect(feet.length).toBeGreaterThan(3500);
  expect(exposedFeet(level, feet)).toEqual([]);
});

it.each([1, 2, 3])('buries every valley thicket foot off the bare cliffs (seed %i)', seed => {
  const level = buildJourney(seed), field = new Heightfield(level.terrain);
  const hunt = huntFloor(level)!;
  const paths = new WalkingPaths(level.paths, level.solids, snowFloor(level, hunt));
  const { roots } = plantFloor(level, hunt, field, paths);
  // The lower ring never bends. Enclose its camera-facing ribbon at every yaw,
  // using the shader's unthinned half-width and actual depth below the root.
  const shader = Object.values(import.meta.glob('./forestCanes.ts', {query:'?raw', import:'default', eager:true}))[0] as string;
  const [, depth] = shader.match(/if\(t<0\.\) p\.y-=([\d.]+);/)!.map(Number);
  const [, thin, thick] = shader.match(/mix\((\.\d+),(\.\d+),r\)\*\(1\.-max\(t,0\.\)/)!.map(Number);
  const feet = [];
  for (let i=0; i<roots.length; i+=4) {
    const x=roots[i], y=roots[i+1]-depth, z=roots[i+2], r=thin+(thick-thin)*roots[i+3];
    const foot = new T.Box3(new T.Vector3(x-r,y,z-r), new T.Vector3(x+r,y,z+r));
    feet.push({ foot, cliff: field.slopeDeg(x,z)>65 });
  }
  const exposed = exposedFeet(level, feet);
  console.info(`Thickets seed ${seed}: ${exposed.length} exposed of ${feet.length}`);
  expect(feet.length).toBeGreaterThan(7000);
  expect(exposed).toEqual([]);
});

function exposedFeet(level: ReturnType<typeof buildJourney>, samples: {foot:T.Box3; cliff:boolean}[]) {
  const crossing = gateBridge(level);
  const floor = ground(level.terrain, new T.MeshBasicMaterial(), crossing?.solids ?? level.solids,
    undefined, undefined, undefined, crossing?.deck);
  const { originX, originZ, cols, rows, cellSize } = level.terrain;
  const col = (x: number) => Math.floor((x-originX)/cellSize);
  const row = (z: number) => Math.floor((z-originZ)/cellSize);
  const cells = new Map<number, T.Box3[]>();
  const exposed = new Set<T.Box3>();
  floor.geometry.computeBoundingBox();
  for (const {foot, cliff} of samples) {
    if (cliff || col(foot.min.x)<0 || row(foot.min.z)<0 ||
      col(foot.max.x)>=cols-1 || row(foot.max.z)>=rows-1) exposed.add(foot);
    foot.min.y = Math.min(foot.min.y, floor.geometry.boundingBox!.min.y);
    for (let j=row(foot.min.z); j<=row(foot.max.z); j++) for (let i=col(foot.min.x); i<=col(foot.max.x); i++) {
      const key = j*cols+i;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push(foot);
    }
  }

  // Each stitched triangle belongs to one original grid cell. A triangle
  // touching the column below the foot exposes it, even between ring vertices.
  const { index, attributes: { position } } = floor.geometry;
  const tri = new T.Triangle(), center = new T.Vector3();
  for (let i=0; i<index!.count; i+=3) {
    tri.setFromAttributeAndIndices(position, index!.getX(i), index!.getX(i+1), index!.getX(i+2));
    tri.getMidpoint(center);
    const feet = cells.get(row(center.z)*cols+col(center.x));
    if (feet) for (const foot of feet) if (foot.intersectsTriangle(tri)) exposed.add(foot);
  }
  floor.geometry.dispose(); floor.material.dispose();
  return [...exposed].map(foot => [(foot.min.x+foot.max.x)/2, foot.max.y, (foot.min.z+foot.max.z)/2]);
}
