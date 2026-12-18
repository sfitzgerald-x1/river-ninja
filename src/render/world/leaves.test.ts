import * as T from 'three';
import { expect, it } from 'vitest';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { mapleLeaves } from './leaves';
import { cultivar } from './nature';

it('shares the same six hardwood variants and a single bounded wind buffer', () => {
  const level = makeTestLevel();
  level.terrain = terrainFromFn(-16,-16,1,40,40,(x,z) => x*.27+z*.06);
  level.decor = Array.from({length:48},(_,i) => ({
    id:i, seed:i, scale:1, kind:'maple', yaw:0, pos:{ x:0, y:0, z:0 },
  }));
  expect(new Set(level.decor.map(d => cultivar('maple',d.seed,12))).size).toBe(6);
  const leaves = mapleLeaves(level), { mesh } = leaves;
  const eye = new T.Vector3();
  leaves.update(eye,1);
  expect(mesh.count).toBe(32*84);
  const m = new T.Matrix4();
  let grounded = 0;
  for(let i=0;i<84;i++) {
    mesh.getMatrixAt(i,m);
    if(m.elements[1] !== 0) continue;
    const [x,y,z] = m.elements.slice(12);
    expect(y - x*.27 - z*.06).toBeCloseTo(.027,5);
    grounded++;
  }
  expect(grounded).toBe(56);
  const version = mesh.instanceMatrix.version;
  leaves.update(eye,20);
  expect(mesh.instanceMatrix.version).toBe(version);
  expect(mesh.material.uniforms.time.value).toBe(20);
  leaves.update(eye.set(0,0,65),21);
  expect(mesh.visible).toBe(false);
  mesh.dispose(); mesh.material.dispose(); mesh.geometry.dispose();
});
