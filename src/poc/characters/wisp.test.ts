import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { maquette, wisps } from './wisp';

// Compare the actual solid silhouettes, not the wide translucent wake or the
// loose outline. The extents are staging constraints, not combat hitboxes.
function silhouette(root: T.Group) {
  root.updateMatrixWorld();
  const box = new T.Box3();
  const point = new T.Vector3();
  root.traverse((part) => {
    if (!(part instanceof T.Mesh) || part.material.transparent || part.material.side !== T.FrontSide) return;
    const vertices = part.geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      box.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(part.matrixWorld));
    }
  });
  return box;
}

describe.each(wisps)('%s study', (style) => {
  it('hovers clear of the ground and extends a distinct cutting silhouette', () => {
    const brush = new T.Texture();
    const idle = maquette(style, false, brush);
    const cut = maquette(style, true, brush);
    for (const t of [0, Math.PI / 2.68 / 2, (3 * Math.PI) / 2.68 / 2]) {
      idle.pose(t);
      cut.pose(t);
      const rest = silhouette(idle.root);
      const strike = silhouette(cut.root);
      for (const box of [rest, strike]) {
        expect(box.min.y).toBeGreaterThan(0);
        expect(box.max.y).toBeLessThan(1.9);
      }
      expect(strike.min.x).toBeLessThan(rest.min.x - 0.1);
    }
  });
});
