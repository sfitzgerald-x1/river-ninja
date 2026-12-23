import * as T from 'three';

// The shader is already at the final pose before the CPU can switch index
// buffers. Allow for Grove's one-metre snapshot interval and float precision.
export const crownWidth = 14, crownEnd = 34;
export const crownCut = (crownEnd+2)**2;

// The shipped kit has independent two-triangle blossom/leaf cards. Keep one
// actual dab per clump, with the same UV, wash, orientation and depth. Fold
// the others to their own centres; no pixels are blended, dithered or sorted.
function petals(g:T.BufferGeometry, target:T.BufferAttribute, resolution:number, fullCherry=false) {
  const p=g.attributes.position, index=g.index!;
  const clusters=new Map<number,number[]>();
  const centre=new T.Vector3(),v=new T.Vector3(),origin=new T.Vector3();
  for(let i=0;i<index.count;i+=6) {
    centre.set(0,0,0);
    for(let j=i;j<i+6;j++) centre.add(v.fromBufferAttribute(p,index.getX(j)));
    centre.multiplyScalar(1/6);
    const key=cell(centre,resolution);
    const cards=clusters.get(key)??[];
    cards.push(i);clusters.set(key,cards);
    for(let j=i;j<i+6;j++) target.setXYZ(index.getX(j),centre.x,centre.y,centre.z);
  }
  for(const cards of clusters.values()) {
    // A random first leaf can be edge-on from the trail. Keep the dab
    // with the most vertical coverage and centre it on the whole cluster.
    // Limit enlargement: the remaining scatter must still read as leaves.
    let best=cards[0],height=-1;
    centre.set(0,0,0);
    for(const i of cards) {
      const a=index.getX(i);
      centre.add(v.fromBufferAttribute(target,a));
      const dy=Math.hypot(p.getY(index.getX(i+1))-p.getY(a),p.getY(index.getX(i+2))-p.getY(a));
      if(dy>height) { best=i; height=dy; }
    }
    centre.multiplyScalar(1/cards.length);
    const scale=Math.min(2.35,Math.pow(cards.length,.34));
    // Low maze cherries compress a whole spray into one upright dab.
    // Spread it sideways, not upwards. Leave single petals and the small
    // root sprays alone so the ground stays clear around the trunk.
    const spread=fullCherry && centre.y>.15 ? 1+Math.min(.65,.13*(cards.length-1)) : 1;
    origin.fromBufferAttribute(target,index.getX(best));
    for(let j=best;j<best+6;j++) {
      const k=index.getX(j);
      v.fromBufferAttribute(p,k).sub(origin).multiplyScalar(scale);
      v.x*=spread; v.z*=spread;
      v.add(centre);
      target.setXYZ(k,v.x,v.y,v.z);
    }
  }
}

function cell(v:T.Vector3,res:number) {
  return Math.round(v.x*res)+256*Math.round(v.y*res)+65536*Math.round(v.z*res);
}

// Six vertices per ring. Collapse groups of three spans to their endpoints
// and pair adjacent facets. The single-span summer bud folds into its wrist.
// UV.y starts at zero on each stroke, so never cross a fork.
function twigs(g:T.BufferGeometry,target:T.BufferAttribute, collar:number) {
  const {position:p,uv}=g.attributes;
  let step=0;
  for(let i=0;i<p.count;i+=6) {
    step=!uv || uv.getY(i)===0 ? 0 : step+1;
    const offset=p.count%6===0 ? (Math.round(step/3)*3-step)*6 : 0;
    for(let j=i;j<Math.min(i+6,p.count);j++) {
      const k=p.getY(j)<collar || j+offset>=p.count ? j : j-(j%2)+offset;
      target.setXYZ(j,p.getX(k),p.getY(k),p.getZ(k));
    }
  }
}

/** Same vertex buffers on both sides of the handoff. The distant index
 * omits only triangles whose endpoints have already met in the vertex shader. */
export function reduceCrown(g:T.BufferGeometry,leaf:boolean,
  {fullCherry, summer}: {fullCherry?:boolean; summer?:boolean} = {}) {
  const p=g.attributes.position, index=g.index!;
  const target=new T.BufferAttribute(new Float32Array(p.count*3),3);
  // The low cherry is a whole tree per instance, not a single scion.
  // Collapse even the low limbs, retaining their ends at the original fork.
  if(leaf) petals(g,target,fullCherry ? 10 : summer ? 9 : 17,fullCherry);
  else twigs(g,target,fullCherry ? 0 : .44);
  g.setAttribute('crownTarget',target);
  // The shared frustum bound must contain the expanded outer cards too.
  if(leaf) {
    if(!g.boundingSphere) g.computeBoundingSphere();
    const point=new T.Vector3();
    for(let i=0;i<target.count;i++) g.boundingSphere!.expandByPoint(point.fromBufferAttribute(target,i));
  }
  const reduced=new T.BufferGeometry(),indices:number[]=[];
  for(const name in g.attributes) reduced.setAttribute(name,g.attributes[name]);
  const same=(a:number,b:number)=>target.getX(a)===target.getX(b) && target.getY(a)===target.getY(b) && target.getZ(a)===target.getZ(b);
  for(let i=0;i<index.count;i+=3) {
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    if(!same(a,b)&&!same(b,c)&&!same(c,a)) indices.push(a,b,c);
  }
  return reduced.setIndex(indices);
}

/** Depth passes have no colour shader to morph the crown. Draw the very
 * same final 3-D pose directly, with the original cutout UVs and map. */
export function crownShadow(reduced:T.BufferGeometry) {
  const shadow=new T.BufferGeometry();
  shadow.setAttribute('position',reduced.attributes.crownTarget);
  shadow.setAttribute('uv',reduced.attributes.uv);
  return shadow.setIndex(reduced.index);
}
