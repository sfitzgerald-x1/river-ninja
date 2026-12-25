import * as T from 'three';

/** The ground is already drawn in 160 m blocks, in world coordinates. Specialize
 * once, not on a camera move: even a long view can show all three at once.
 * A block gets the union of all prints it can touch, including the Watch cliff. */
export function groundWashes(wash:T.ShaderMaterial, children:readonly T.Object3D[]) {
  const u=wash.uniforms;
  if(!u.newLook) return; // Today keeps the original program and texture layout.
  const full=wash.defines;
  // Last possible contribution of the Empress's back gate, the den's leaves,
  // the camp's petals and the green road. See their tests in pigment.ts.
  const end=Math.max((u.courtCentre?.value.z ?? -Infinity)+38,(u.denRoot?.value.z ?? -Infinity)+17,
    (u.cherryRoot?.value.z ?? -Infinity)+15,u.springRoad?.value.w ?? -Infinity);
  const variants=new Map<string,T.ShaderMaterial>();
  for(const mesh of children) {
    if(!(mesh instanceof T.Mesh) || mesh.material!==wash) continue;
    const g=mesh.geometry;
    if(!g.boundingBox) g.computeBoundingBox();
    const lo=g.boundingBox.min.z-1, hi=g.boundingBox.max.z+1;
    // Watch banks [418,530], shoulder [526,536]. The first temple wash
    // is the slate lip at 820, before the doors and the season field.
    const south=lo<=end, watch=hi>=418 && lo<=536;
    const roof=hi>=(u.fortressBounds?.value.y ?? Infinity), garden=hi>=820 && !!full.GARDEN_SEASONS;
    const key=[south,watch,roof,garden].map(Number).join('');
    let material=variants.get(key);
    if(!material) {
      // Keep the original's ink lease. All variants share live uniforms,
      // including the contact worker's texture swap and the nib pass flag.
      material=variants.size ? wash.clone() : wash;
      material.uniforms=u;
      material.onBeforeRender=wash.onBeforeRender;
      const d=material.defines={...full};
      if(!south) {
        delete d.DRAGON_COURT; delete d.CHERRY_FALL; delete d.DEN_MAPLE;
        d.PAST_SPRING=1;
      }
      if(!watch) delete d.WATCH_BASIN;
      if(!roof) delete d.FORTRESS_SNOW;
      if(!garden) { delete d.GARDEN_SEASONS; delete d.KEEPERS; delete d.RAKED_GRAVEL; }
      variants.set(key,material);
    }
    mesh.material=material;
  }
}
