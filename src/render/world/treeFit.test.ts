import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { buildJourney } from '../../world';
import { stubForestAssets } from './forestTestKit';
import { Grove } from './grove';
import { readForest } from './nature';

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
  for (const [stem, a] of trees) {
    if (!stem.active && !stem.collidable) continue;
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
  expect(trees.size).toBeGreaterThan(500);
  expect(failures).toEqual([]);
});
