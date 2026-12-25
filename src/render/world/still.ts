import type * as T from 'three';

/** Fix the world matrices of meshes that never move again. Three recomposes and
 * multiplies every object on every scene pass, hidden ones included. Call this
 * once they are in the scene: a later transform or reparenting will not show.
 * Visibility, layers, materials and instance matrices all stay live. */
export function holdStill(meshes:Iterable<T.Object3D>) {
  for(const mesh of meshes) {
    mesh.updateWorldMatrix(true,false);
    mesh.matrixAutoUpdate=mesh.matrixWorldAutoUpdate=false;
  }
}
