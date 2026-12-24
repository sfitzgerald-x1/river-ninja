import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { Forms } from './forms';
import { cherryLamp } from './cherryLamp';

it.each([[1,0], [-1,0], [0,1], [0,-1]])('keeps the lamp closed and clear facing %i,%i', (dx, dz) => {
  const f = new Forms(), origin = new Vector3(73, 4.5, -126);
  cherryLamp(f, origin.x, origin.y, origin.z, dx, dz);
  const g = f.geometry(), index = g.getIndex()!;
  expect(index.count / 3).toBe(200);
  const outward = (p: Vector3) => p.x*dx + p.z*dz;
  const vertices = Array.from({ length: g.attributes.position.count }, (_, i) => {
    const p = new Vector3().fromBufferAttribute(g.attributes.position, i).sub(origin);
    expect(outward(p)).toBeGreaterThanOrEqual(-.09);
    expect(Math.abs(p.z*dx - p.x*dz)).toBeLessThanOrEqual(.24);
    return p;
  });
  expect(Math.max(...vertices.map(p => p.y))).toBeCloseTo(.70, 4);
  const shade = vertices.filter(p => outward(p) > .2 && p.y < .4);
  expect(Math.min(...shade.map(p => p.y))).toBeCloseTo(-.17, 4);
  const extent = shade.map(outward);
  expect(Math.max(...extent) - Math.min(...extent)).toBeCloseTo(.35, 4);

  // Weld coincident colour seams and require one reverse edge for every edge.
  const edges = new Set<string>();
  for (let i = 0; i < index.count; i += 3) {
    const tri = [0,1,2].map(j => vertices[index.getX(i+j)]);
    const [a,b,c] = tri;
    expect(b.clone().sub(a).cross(c.clone().sub(a)).lengthSq()).toBeGreaterThan(1e-12);
    const keys = tri.map(p => p.toArray().join(','));
    for (let j = 0; j < 3; j++) edges.add(keys[j] + '/' + keys[(j+1)%3]);
  }
  expect(edges.size).toBe(index.count);
  for (const edge of edges) expect(edges.has(edge.split('/').reverse().join('/'))).toBe(true);
  g.dispose();
});
