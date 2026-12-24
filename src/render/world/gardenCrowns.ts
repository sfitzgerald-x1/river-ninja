import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GardenKind } from '../../world/journey/palace/gardenBig';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { bigTrunkRadius, type BigTree } from '../../world/journey/palace/gardenLayouts';
import type { readForest } from './nature';
import { gardenBole, ginkgo, pondCherry, seatCrown, snowyFork } from './gardenSpecimens';
import { branchBrush, sprig } from './sprig';
import { sakura, sakuraFork } from './sakura';
import { plantGeometry } from './trees';

export type GardenForest=Awaited<ReturnType<typeof readForest>>;
const heights:Record<GardenKind,number>={summerWood:10.7,summer:9,cedar:12.1,red:10,gold:10,den:10,ginkgo:11.15,
  cherry:8.6,trail:7.8,wall:8,great:11.5,weeping:7.25,pine:9.3,giantPine:12,bare:9.42,elder:13};
const root=plan.trunk;
function wallTree(t:BigTree) {
  const {x0,x1,z0,z1}=plan.bounds;
  return Math.min(t.x-x0,x1-t.x,t.z-z0,z1-t.z)<=8;
}
export function gardenHeight(t:BigTree) {
  const natural=heights[t.kind]*(1+.65*(t.scale-1.12));
  return wallTree(t) ? Math.min(13,Math.max(natural,10.6+1.9*((t.seed*37)%107)/107+.45*Math.sin(t.yaw))) : natural;
}

// The Journey's three grafts meet above a single bole. Keep the broad
// lateral arms of the den tree, but on the garden's smaller scale.
function hardwood(t:BigTree,seed:number) {
  const pink=t.season==='spring',light=t.kind==='summerWood';
  const graft=sprig(seed,pink,light);
  const limbs=[0,-1,1].map(side=>{
    const rise=side?(pink?4.9:5.3)+.47*side:pink?8:9.1;
    const spread=(pink?10.7:11.8)*(side?.68:1)*(t.kind==='den'&&side?1.25:1);
    const m=new T.Matrix4().makeRotationY(side*2.17).scale(new T.Vector3(spread,rise,spread));
    m.elements[4]=side*(pink?3.95:3.37);
    return m.setPosition(-.405*m.elements[4],-.405*rise,0);
  });
  const fork=(g:T.BufferGeometry)=>mergeGeometries(limbs.map(m=>g.clone().applyMatrix4(m)))!;
  return {branch:fork(graft.branch),leaf:fork(graft.leaf)};
}

function crown(t:BigTree,kit:GardenForest,variant:number):{branch:T.BufferGeometry;leaf?:T.BufferGeometry} {
  const {kind}=t,seed=712+variant*37;
  switch(kind) {
    case 'weeping': return pondCherry(712);
    case 'ginkgo': return ginkgo(seed);
    case 'bare': case 'elder': return {branch:snowyFork(seed)};
    case 'cedar': {
      const branch=plantGeometry('cedar',variant,true).translate(0,-2.9,0);
      // Keep the downward sprays whole; clamping them at head height
      // produces long, horizontal slivers across the lowest tier.
      const {position:p,uv}=branch.attributes;
      for(let i=0;i<p.count;i++) {
        const y=p.getY(i),d=Math.hypot(p.getX(i),p.getZ(i));
        const lift=1.55*Math.min(1,d)*T.MathUtils.clamp(1-y/6,0,1);
        // Long horizontal cards read as lines when viewed edge-on. Bend
        // both their tips down away from the branch along the midrib.
        const dip=uv.getX(i)>.13 ? .145*d*d : 0;
        const h=y+lift-dip;
        // Roll the lip upward smoothly; no two outer tips share a floor.
        p.setY(i, d>1 && h<1.35 ? .23+1.12*Math.exp((h-1.35)/1.12) : h);
      }
      return {branch};
    }
    case 'pine': case 'giantPine': {
      const name=kind==='pine'?'Pine':'GiantPine',parts=kit.variants.get(`${name}_${1+variant}`)!;
      const branch=parts.find(p=>!p.material.alphaTest)!.geometry.clone();
      const leaf=parts.find(p=>p.material.alphaTest)!.geometry.clone();
      branch.computeBoundingBox();
      const dy=-branch.boundingBox!.min.y;
      return {branch:branch.translate(0,dy,0),leaf:leaf.translate(0,dy,0)};
    }
    case 'trail': case 'wall': {
      const {branch,leaf}=sakura(seed,kind==='wall');
      // No skirt around the feet in a walkable garden. The separate root
      // sprays have no connecting bough; discard their quads before fitting.
      const p=leaf.attributes.position;
      const count=p.count-2*4*(83+51+(kind==='wall'?85:0));
      leaf.setIndex(Array.from(leaf.index!.array.slice(0,count/4*6)));
      for(const [name,a] of Object.entries(leaf.attributes))
        leaf.setAttribute(name,new T.BufferAttribute(a.array.slice(0,count*a.itemSize),a.itemSize));
      for(const g of [branch,leaf]) {
        g.translate(0,-sakuraFork,0).scale(10,10,10);
        // Raise whole drooping sprays with their branches, not all the
        // lowest vertices to the same height along a horizontal ledge.
        const p=g.attributes.position;
        for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)+1.52*Math.min(1,Math.hypot(p.getX(i),p.getZ(i))));
      }
      return {branch,leaf};
    }
    default: return hardwood(t,seed);
  }
}

// Keep low fans beside the rail. Narrow the crown as a whole on the
// path-facing side: bending individual leaf cards up creates pink streaks.
function besideWalk(t:BigTree,g:T.BufferGeometry) {
  const {decks,stairs}=plan.walk;
  const p=g.attributes.position,r=bigTrunkRadius(t)+.11;
  if(t.kind==='weeping') {
    // This tree leans lengthwise above the pond. Preserve the whole reach
    // of its trailing branches beyond the corner of the deck.
    const lip=Math.max(...decks.map(b=>b.z1))-t.z+.09;
    for(let i=0;i<p.count;i++) {
      const u=p.getX(i),v=p.getZ(i);
      if(u>r&&v<0) p.setZ(i,T.MathUtils.lerp(v,lip*Math.tanh(v/lip),T.MathUtils.smoothstep(u,r,2)));
    }
    return;
  }
  for(const b of [...decks,...stairs.map(s=>s.rect)]) {
    const dx=Math.max(b.x0-t.x,t.x-b.x1),dz=Math.max(b.z0-t.z,t.z-b.z1);
    const alongX=dx>dz,room=Math.max(dx,dz)-.08;
    if(room>t.width*.72||room<=r) continue;
    const sign=alongX?(t.x<b.x0?1:-1):(t.z<b.z0?1:-1);
    for(let i=0;i<p.count;i++) {
      const a=sign*(alongX?p.getX(i):p.getZ(i));
      if(a<=r) continue;
      const k=room-r;
      const value=sign*(r+k*Math.tanh((a-r)/k));
      if(alongX) p.setX(i,value); else p.setZ(i,value);
    }
  }
}

// The two inside cherries carry long leaders. Rise inside the rail first,
// then fork outward into distinct bunches with daylight between them. Same
// brush, atlas, lens test and draw as their lower, untouched blossom.
function highBoughs(t:BigTree) {
  const {decks,top}=plan.walk;
  const lanes=decks.filter(b=>b.x0<t.x&&t.x<b.x1);
  if(t.season!=='spring'||t.kind!=='cherry'||!lanes.some(b=>b.z1<t.z)||!lanes.some(b=>b.z0>t.z)) return;
  const {stroke,tuft,rng,finish}=branchBrush(t.seed,true);
  for(const b of lanes) {
    const z=(b.z0+b.z1)/2-t.z,edge=z>0?b.z0-t.z:b.z1-t.z;
    const y=top-plan.floor+4.4+rng.range(0,.48),dx=rng.range(-1.45,1.45);
    const base=new T.Vector3(0,root-.09,0),fork=new T.Vector3(dx*.38,y-.24,edge*.68);
    const tip=new T.Vector3(dx,y+.35,z+.85*Math.sign(z));
    const knots=[base,new T.Vector3(-dx*.3,4.8,edge*.22),fork,new T.Vector3(dx*.84,y+.16,z*.84),tip];
    stroke(knots,.177,true);
    const leader=new T.CatmullRomCurve3(knots).getPoints(12);
    for(let i=0;i<7;i++) {
      const start=leader[6+i],side=i%2?1:-1;
      const bud=start.clone().add(new T.Vector3(side*rng.range(.78,1.7),rng.range(-.16,.5),rng.range(-.33,.66)));
      stroke([start,start.clone().lerp(bud,.56).add(new T.Vector3(0,.18,.16)),bud],.056);
      tuft(bud,rng.range(0,6.28),rng.range(.82,1.19),57,.64);
    }
    tuft(tip,dx,1.12,75,.7);
  }
  return finish();
}

// Bring the skirt up gradually rather than clipping the hanging ends in a
// horizontal plane. The cherry can hang over the pond, never over its bridge.
export function clearSkirt(t:BigTree,g:T.BufferGeometry) {
  if(t.season==='spring') besideWalk(t,g);
  const p=g.attributes.position,r=bigTrunkRadius(t)+.096;
  const {shallow:s,littleBridge:b}=plan;
  const top=wallTree(t)?gardenHeight(t):0;
  const [ax,az]=b.from,dx=b.to[0]-ax,dz=b.to[1]-az;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i),h=p.getY(i);
    // Keep the first forks down in the screen rather than stretching the
    // bare length of trunk with the crown. The leader still reaches the coping.
    if(top && h>root) {
      const f=(h-root)/(top-root);
      p.setY(i,root+(h-root)*(.52+.48*f));
    }
    if(h>3.4||Math.hypot(x,z)<=r) continue;
    if(t.kind==='weeping') {
      const u=t.x+x,v=t.z+z;
      if(((u-s.x)/s.rx)**2+((v-s.z)/s.rz)**2<.87 &&
        Math.abs((u-ax)*dz-(v-az)*dx)>Math.hypot(dx,dz)*(b.wide/2+.45)) continue;
    }
    p.setY(i,Math.max(h,root+.18+.22*Math.max(0,h-root)));
  }
}

/** Local, turned but not yet translated. The full tree uses the kit's own
 * cutout maps. A separate opaque batch carries wood and snow in all seasons. */
export function nearCrown(t:BigTree,kit:GardenForest,variant:number) {
  const r=bigTrunkRadius(t);
  let {branch,leaf}=crown(t,kit,variant);
  const size=new T.Box3();
  for(const g of [branch,leaf]) if(g) {g.computeBoundingBox();size.union(g.boundingBox!);}
  const span=size.getSize(new T.Vector3()),w=t.width/Math.max(span.x,span.z),h=(gardenHeight(t)-root)/size.max.y;
  const lead=t.kind==='weeping'?new T.Vector3(-.15,0,.82):new T.Vector3();
  const bole=gardenBole(t.seed,r,root,lead,t.season==='winter').rotateY(t.yaw);
  const foot=bole.attributes.position;
  for(let i=0;i<foot.count;i++) if(foot.getY(i)===0) foot.setY(i,-.12);
  for(const g of [branch,leaf]) if(g) {
    g.scale(w,h,w);
    if(g===branch) seatCrown(branch,r,1);
    g.rotateY(t.yaw).translate(0,root,0);
    clearSkirt(t,g);
  }
  const high=highBoughs(t);
  if(high&&leaf) {
    branch=mergeGeometries([branch,high.branch])!;
    leaf=mergeGeometries([leaf,high.leaf])!;
  }
  if(!branch.attributes.color) {
    const a=new T.Float32BufferAttribute(new Float32Array(3*branch.attributes.position.count),3);
    const c=new T.Color('#452f30');
    for(let i=0;i<a.count;i++) a.setXYZ(i,c.r,c.g,c.b);
    branch.setAttribute('color',a);
  }
  for(const attr of Object.keys(branch.attributes)) if(!['position','normal','color','uv'].includes(attr)) branch.deleteAttribute(attr);
  // Cedar's curved fans need the native atlas. On wood sample its solid gutter.
  for(const g of [branch,bole]) if(g===bole||t.kind!=='cedar') {
    const uv=new Float32Array(g.attributes.position.count*2).fill(.04);
    g.setAttribute('uv',new T.BufferAttribute(uv,2));
  }
  return {wood:mergeGeometries([bole,branch])!,leaf};
}
