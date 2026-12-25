import * as T from 'three';

// The grove's camera-facing ribbons are absent from the sun map. Project
// resting culms along sunlight once. RG stores depth toward the sun times
// coverage, and coverage, so filtering preserves depth at a feathered edge.
export function caneShade(roots:Float32Array,sun:T.Vector3){
  const horizontal=Math.hypot(sun.x,sun.z);
  if(!roots.length || horizontal<.1 || sun.y<=0) return;
  const x=sun.x/horizontal,z=sun.z/horizontal,slope=sun.y/horizontal;
  const projection=new T.Matrix4().set(z,0,-x,0,-x*slope,1,-z*slope,0,x,0,z,0,0,0,0,1);
  const p=new T.Vector3(),box=new T.Box3(),bounds=new T.Box3();
  for(let i=0;i<roots.length;i+=4){
    bounds.expandByPoint(p.fromArray(roots,i));
    box.expandByPoint(p.applyMatrix4(projection));
  }
  box.expandByScalar(3);
  box.max.y+=13;
  const size=box.getSize(new T.Vector3());
  const w=Math.min(768,Math.ceil(size.x*4)),h=Math.min(512,Math.ceil(size.y*3));
  const data=new Uint8Array(2*w*h);
  projection.setPosition(-box.min.x,-box.min.y,-box.min.z);
  projection.premultiply(new T.Matrix4().makeScale(1/size.x,1/size.y,1/size.z));
  for(let i=0;i<roots.length;i+=4){
    p.fromArray(roots,i).applyMatrix4(projection);
    const r=roots[i+3],height=6.6+5.8*((r*17.3)%1);
    const lean=(z*((97.1*r)%1-.5)-x*((43.2*r)%1-.5))*1.55;
    const bottom=p.y*h-.5,span=height*h/size.y;
    for(let j=Math.ceil(bottom);j<=bottom+span;j++){
      const t=(j-bottom)/span,centre=(p.x+lean*t/size.x)*w-.5;
      // The low sun looks through many rows. Keep the stalks permeable
      // and let the broad upper sprays cluster the gaps in projection.
      const crown=t**6;
      const radius=Math.max(1.2,(.33+.10*r+.94*crown)*w/size.x);
      for(let k=Math.max(0,Math.ceil(centre-radius));k<w && k<=centre+radius;k++){
        const at=2*(j*w+k),weight=(1-((k-centre)/radius)**2)**2;
        const opacity=weight*(.038+.052*r+.20*crown);
        const old=data[at+1]/255;
        const cover=old+opacity*(1-old);
        const depth=old?data[at]/(255*old):p.z;
        // Combine overlapping silhouettes with the sunward stem in front.
        data[at]=Math.round(255*(depth*old+opacity*(p.z-old*Math.min(p.z,depth))));
        data[at+1]=Math.round(255*cover);
      }
    }
  }
  const texture=new T.DataTexture(data,w,h,T.RGFormat);
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return {texture,projection,range:size.z,bounds:bounds.expandByScalar(85)};
}
