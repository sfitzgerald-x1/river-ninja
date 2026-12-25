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
  const reduced=new T.BufferGeometry();
  for(const name in g.attributes) reduced.setAttribute(name,g.attributes[name]);
  return reduced.setIndex(liveTriangles(index,target));
}

function liveTriangles(index:T.BufferAttribute,target:T.BufferAttribute) {
  const indices:number[]=[];
  const same=(a:number,b:number)=>target.getX(a)===target.getX(b) && target.getY(a)===target.getY(b) && target.getZ(a)===target.getZ(b);
  for(let i=0;i<index.count;i+=3) {
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    if(!same(a,b)&&!same(b,c)&&!same(c,a)) indices.push(a,b,c);
  }
  return indices;
}

// Keep the silhouette in the 26 axial and diagonal directions, then favour
// stamps with the most projected area from the trail. No card is enlarged,
// turned or moved to fill a gap; the small interior dabs shrink in place.
function thinLeaves(index:T.BufferAttribute,target:T.BufferAttribute,keep:number) {
  const cards:{start:number; area:number}[]=[];
  const a=new T.Vector3(),u=new T.Vector3(),v=new T.Vector3();
  for(let i=0;i<index.count;i+=6) {
    a.fromBufferAttribute(target,index.getX(i));
    u.fromBufferAttribute(target,index.getX(i+1)).sub(a);
    v.fromBufferAttribute(target,index.getX(i+2)).sub(a);
    u.cross(v);
    cards.push({start:i,area:Math.hypot(u.x,u.z)});
  }
  for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) for(let z=-1;z<=1;z++) {
    if(!x&&!y&&!z) continue;
    const axis=v.set(x,y,z);
    let best=0,high=-Infinity;
    for(let i=0;i<index.count;i++) {
      const d=a.fromBufferAttribute(target,index.getX(i)).dot(axis);
      if(d>high) { high=d;best=i; }
    }
    cards[Math.floor(best/6)].area=Infinity;
  }
  cards.sort((a,b)=>b.area-a.area);
  for(const {start} of cards.slice(keep)) {
    a.fromBufferAttribute(target,index.getX(start));
    a.lerp(v.fromBufferAttribute(target,index.getX(start+5)),.5);
    for(let j=start;j<start+6;j++) target.setXYZ(index.getX(j),a.x,a.y,a.z);
  }
}

// Leave the whole spine and socket alone. The five limbs keep their
// wrists, where the buds attach. Taper the last span into its spray.
function thinWood(uv:T.BufferAttribute,target:T.BufferAttribute) {
  for(let start=0;start<target.count;) {
    let end=start+6;
    while(end<target.count && uv.getY(end)!==0) end+=6;
    if(start!==0) {
      // Match twigs' three samples per knot. Fold the elbow into the
      // root, and the whole tip ring to one of its existing vertices.
      // A summer limb is down to one span: its first knot IS its tip.
      const last=((end-start)/6-1)/3;
      for(let j=start;j<end;j+=6) {
        const knot=Math.round((j-start)/6/3);
        for(let k=0;k<6;k++) {
          if(knot===last) target.copyAt(j+k,target,end-6);
          else if(knot===1) target.copyAt(j+k,target,start+k);
        }
      }
    }
    start=end;
  }
}

// SummerWood's broad prints already number 31-35 after clustering, so the
// shared budget would never touch them.
export const crownCards = 72, summerCards = 24;

/** For every sprig crown: maple, valley cherry and light summer wood.
 * The stable placement and shadow envelope retains the original target, so
 * take crownShadow(far) BEFORE calling this.
 * Both colour tiers approach the same lean pose before the index swap. */
export function thinMaple(near:T.BufferGeometry,far:T.BufferGeometry,leaf:boolean,keep=crownCards) {
  const target=far.getAttribute('crownTarget').clone() as T.BufferAttribute;
  if(leaf) thinLeaves(far.index!,target,keep);
  else thinWood(near.attributes.uv as T.BufferAttribute,target);
  near.setAttribute('crownTarget',target);
  far.setAttribute('crownTarget',target);
  far.setIndex(liveTriangles(near.index!,target));
}

/** Depth passes have no colour shader to morph the crown. Draw the very
 * same 3-D envelope directly, before any colour-only pruning. */
export function crownShadow(reduced:T.BufferGeometry) {
  const shadow=new T.BufferGeometry();
  shadow.setAttribute('position',reduced.attributes.crownTarget);
  shadow.setAttribute('uv',reduced.attributes.uv);
  // Never read: it only gives the light-only tier the painted tier's program key.
  if(reduced.attributes.normal) shadow.setAttribute('normal',reduced.attributes.normal);
  return shadow.setIndex(reduced.index);
}
