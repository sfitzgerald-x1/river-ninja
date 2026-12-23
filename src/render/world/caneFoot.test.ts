import { expect, it } from 'vitest';
import * as T from 'three';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { sakuraCamp } from './campfire';
import { gateBridge } from './forms';
import { ground } from './ground';
import { Grove, treeKey } from './grove';
import { WalkingPaths } from './paths';

it.each([1, 42])('buries the downhill edge of every Journey bamboo foot (seed %i)', seed => {
  const level = buildJourney(seed), camp = sakuraCamp(level.decor);
  const paths = new WalkingPaths(level.paths, level.solids);
  const grove = new Grove({ ...level, zones: [], decor: level.decor.filter(d => d.kind === 'bamboo') },
    paths, camp?.tree.pos, camp?.fire.pos);
  const crossing = gateBridge(level);
  const floor = ground(level.terrain, new T.MeshBasicMaterial(), crossing?.solids ?? level.solids,
    undefined, undefined, undefined, crossing?.deck);

  // The bent shaft is pinned at local y=0. Take the whole footprint from the
  // final instance, not the decor centre (which can predate a terrain cut).
  const { originX, originZ, cols, rows, cellSize } = level.terrain;
  const field = new Heightfield(level.terrain);
  const cliffs = new Set(level.decor.filter(d => d.kind==='bamboo' && d.tag?.split(' ').includes('slope') &&
    field.slopeDeg(d.pos.x,d.pos.z)>65).map(d => treeKey(d.pos.x,d.pos.z)));
  const col = (x: number) => Math.floor((x-originX)/cellSize);
  const row = (z: number) => Math.floor((z-originZ)/cellSize);
  const cells = new Map<number, T.Box3[]>();
  const canes = grove.stems.filter(s => s.bamboo && s.active);
  const exposed = new Set<T.Box3>();
  floor.geometry.computeBoundingBox();
  for (const stem of canes) {
    const foot = new T.Box3(new T.Vector3(-.5,0,-.5), new T.Vector3(.5,0,.5)).applyMatrix4(stem.transform);
    // On bare cliff even a buried end reads as a dangling point (#9114).
    const m = stem.transform.elements;
    if ((!stem.collidable && cliffs.has(treeKey(m[12],m[14]))) || col(foot.min.x)<0 || row(foot.min.z)<0 ||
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
  for (const mesh of grove.meshes) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
  // Coverage guard only: the valley has as few as 3,765 Grove canes. Every foot must still be buried.
  expect(canes.length).toBeGreaterThan(3500);
  expect([...exposed].map(foot => foot.max.toArray())).toEqual([]);
});
