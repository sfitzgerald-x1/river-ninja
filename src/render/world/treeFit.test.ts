import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { buildJourney } from '../../world';
import { stubForestAssets } from './forestTestKit';
import { Grove } from './grove';
import { readForest } from './nature';
import { groundLimit, WallGrid } from './treeFit';

it('matches heightfield extrema at clipped patch edges and interior grid corners', () => {
  const field = new Heightfield(terrainFromFn(-3, -3, 1.5, 5, 5, (x,z) => Math.sin(3*x-z) + x*z));
  for (const [x0,x1,z0,z1] of [[-.9,-.1,.1,.7], [-2.8,2.1,-2.2,1.7], [1.5,4,-5,0], [3,3,3,3]]) {
    const points = (a:number,b:number) => [a,b,...[-3,-1.5,0,1.5,3].filter(v=>v>a && v<b)];
    const samples = points(x0,x1).flatMap(x=>points(z0,z1).map(z=>field.height(x,z)));
    expect(groundLimit(field,x0,x1,z0,z1,true)).toBeCloseTo(Math.max(...samples),10);
    expect(groundLimit(field,x0,x1,z0,z1,false)).toBeCloseTo(Math.min(...samples),10);
  }
});

it('finds the end of a long wall across cell boundaries exactly once', () => {
  const wall = { id: 1, material: 'wood' as const, box: box3(-90, 0, -18, -1, 7, -15) };
  const grid = new WallGrid([wall, { ...wall, id: 2, box: box3(-4, 0, -17, 2, 1, -14) }]);
  expect(grid.near(-10, 0, -16, 1)).toEqual([wall]);
  expect(grid.near(9, 0, -16, 1)).toEqual([]);
  expect(grid.near(9, 0, -16, 1.5)).toEqual([wall]);
});

it('keeps a full crown from every viewing direction on the built Journey', async () => {
  const level = buildJourney(1);
  const grove = new Grove({ ...level, zones: [], decor: level.decor.filter(d =>
    ['maple', 'pine', 'blossom'].includes(d.kind) && d.tag !== 'shrub') });
  await stubForestAssets();
  const kit = await readForest(undefined, level.backdrop, false, grove.fade).finally(() => vi.unstubAllGlobals());
  const meshes = grove.install(kit);
  // Measure the installed leaves, not decor radii or the trunk's collision box.
  // Union all three sprays of each tree before measuring the narrowest view.
  const axes = Array.from({ length: 12 }, (_, i) => [Math.cos(i*Math.PI/12), Math.sin(i*Math.PI/12)]);
  const trees = new Map(grove.trees.map(tree => [tree.stem, {
    tree, high: -Infinity, low: axes.map(() => Infinity), highSide: axes.map(() => -Infinity),
  }]));
  const v = new T.Vector3();
  for (const { rows, near } of grove['forest']!['batches']) for (const mesh of near.meshes) {
    if (Array.isArray(mesh.material) || !mesh.material.alphaTest) continue;
    const p = mesh.geometry.attributes.position;
    for (const { stem, matrix } of rows) {
      const a = trees.get(stem)!;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(matrix);
        a.high = Math.max(a.high, v.y);
        for (let j = 0; j < axes.length; j++) {
          const q = v.x*axes[j][0] + v.z*axes[j][1];
          a.low[j] = Math.min(a.low[j], q);
          a.highSide[j] = Math.max(a.highSide[j], q);
        }
      }
    }
  }
  const failures: string[] = [];
  let drawn = 0, omitted = 0;
  for (const [stem, a] of trees) {
    if (!stem.active && !stem.collidable) {
      omitted++;
      continue;
    }
    if (stem.active && Number.isFinite(a.high)) drawn++;
    const [x, y, z] = a.tree.matrix.elements.slice(12, 15);
    const width = Math.min(...a.highSide.map((q, j) => q - a.low[j]));
    const ratio = width / (a.high - y);
    // Intact broadleaf crowns typically measure .66; the slender gate pine .476.
    const minimum = a.tree.kind === 'pine' ? .45 : .52;
    if (!stem.active || !Number.isFinite(ratio) || ratio < minimum)
      failures.push(`${a.tree.kind} at (${x}, ${z}): ${ratio}`);
  }
  for (const mesh of meshes) mesh.dispose();
  kit.dispose();
  // Seed 1 has 1,344 visible kit trees and 91 unbacked cliff placements
  // without room for a whole crown. Don't let pruning hide a regression.
  expect(drawn).toBeGreaterThanOrEqual(1344);
  expect(omitted).toBeLessThanOrEqual(91);
  expect(failures).toEqual([]);
});
