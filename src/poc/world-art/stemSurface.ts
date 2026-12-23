import type { BufferGeometry } from 'three';
import type { Stem } from '../../render/world/stems';
import { TRUNK_COLUMN_HEIGHT } from '../../world/trunks';

/** Bake the bark vertex shader (pigment.ts) before CPU inspection or atlas
 * rendering. The shared position buffer only contains the legacy sleeve. */
export function stemSurface(template: BufferGeometry, stem: Stem) {
  const geometry = template.clone();
  if (stem.profile) {
    const {position, straight, forks} = geometry.attributes;
    const height = stem.transform.elements[5];
    for (let i=0; i<position.count; i++) {
      const x = stem.profile===1 ? straight.getX(i) : stem.profile===2 ? forks.getX(i) : forks.getZ(i);
      const z = stem.profile===1 ? straight.getY(i) : stem.profile===2 ? forks.getY(i) : forks.getW(i);
      let y = position.getY(i);
      if (y>0 && y<=1) {
        const lift=stem.sightline ? .7 : 0;
        const h = straight.getZ(i), shoulder = stem.soil+(TRUNK_COLUMN_HEIGHT+lift)/height;
        y = h>=0 ? stem.soil+(h>=1.5 ? h+lift : h)/height : shoulder-h*(1-shoulder);
      }
      position.setXYZ(i,x,y,z);
    }
  }
  return geometry.applyMatrix4(stem.transform);
}
