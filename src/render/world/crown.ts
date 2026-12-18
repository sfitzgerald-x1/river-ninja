import * as T from 'three';

// The shader is already at the final pose before the CPU can switch index
// buffers. Allow for Grove's one-metre snapshot interval and float precision.
export const crownWidth = 14, crownEnd = 86;
export const crownCut = (crownEnd+2)**2;

// The shipped kit has independent two-triangle blossom/leaf cards. Keep one
// actual dab per clump, with the same UV, wash, orientation and depth. Fold
// the others to their own centres; no pixels are blended, dithered or sorted.
function petals(g:T.BufferGeometry, target:T.BufferAttribute) {
  const p=g.attributes.position, index=g.index!;
  const clusters=new Map<number,number[]>();
  const centre=new T.Vector3(),v=new T.Vector3();
  for(let i=0;i<index.count;i+=6) {
    centre.set(0,0,0);
    for(let j=i;j<i+6;j++) centre.add(v.fromBufferAttribute(p,index.getX(j)));
    centre.multiplyScalar(1/6);
    const key=cell(centre,13);
    const cards=clusters.get(key)??[];
    cards.push(i);clusters.set(key,cards);
    for(let j=i;j<i+6;j++) target.setXYZ(index.getX(j),centre.x,centre.y,centre.z);
  }
  for(const cards of clusters.values()) {
    const i=cards[0], scale=Math.min(1.68,Math.pow(cards.length,.23));
    centre.fromBufferAttribute(target,index.getX(i));
    for(let j=i;j<i+6;j++) {
      const k=index.getX(j);
      v.fromBufferAttribute(p,k).sub(centre).multiplyScalar(scale).add(centre);
      target.setXYZ(k,v.x,v.y,v.z);
    }
  }
}

function cell(v:T.Vector3,res:number) {
  return Math.round(v.x*res)+256*Math.round(v.y*res)+65536*Math.round(v.z*res);
}

// Collapse adjacent bark vertices onto an existing knot, not a grid corner.
function twigs(g:T.BufferGeometry,target:T.BufferAttribute) {
  const p=g.attributes.position,knots=new Map<number,number>(),v=new T.Vector3();
  for(let i=0;i<p.count;i++) {
    v.fromBufferAttribute(p,i);
    // Pin the 40–41% graft to the leader, including its thin cut ring.
    if (v.y<.44) {
      target.setXYZ(i,v.x,v.y,v.z);
      continue;
    }
    const key=cell(v,21);
    const k=knots.get(key)??i;knots.set(key,k);
    target.setXYZ(i,p.getX(k),p.getY(k),p.getZ(k));
  }
}

/** Same vertex buffers on both sides of the handoff. The distant index
 * omits only triangles whose endpoints have already met in the vertex shader. */
export function reduceCrown(g:T.BufferGeometry,leaf:boolean) {
  const p=g.attributes.position, index=g.index!;
  const target=new T.BufferAttribute(new Float32Array(p.count*3),3);
  if(leaf) petals(g,target);else twigs(g,target);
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
