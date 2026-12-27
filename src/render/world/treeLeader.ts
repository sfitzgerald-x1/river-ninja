import { MathUtils, type BufferGeometry } from 'three';

/** The nature kit was exported with the bottom of its trunk squeezed down
 * to 12% of its width, then swelling back out under the lowest branches.
 * The planted bole now runs through that entire section. Tuck the old core
 * (and just the inner ends of its boughs) inside it, not the crown. Work
 * in normalized kit coordinates, before either the garden or Forest scales
 * the tree. The outer branches, sprays, UVs and leaf geometry don't move. */
export function tuckPine(g:BufferGeometry) {
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),r=Math.hypot(x,z);
    if(r>.1 || y>.92) continue;
    const fork=MathUtils.smoothstep(r,.066,.1);
    const k=.045+.955*Math.max(fork,MathUtils.smoothstep(y,.81,.92));
    p.setXYZ(i,k*x,y,k*z);
  }
  g.computeVertexNormals();
  return g;
}
