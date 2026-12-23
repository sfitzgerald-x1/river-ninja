import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

type Point = [number, number, number];
const ink = '#291f1d', iron = '#343335', cedar = '#523a2c', hemp = '#c69856', brass = '#b59354', red = '#a13825';
const planks = ['#715241', '#805b42', '#654739', '#765840', '#685342'];
const along = (a: Solid, b: Solid) => a.box.min.x - b.box.min.x;
const midZ = (s: Solid) => (s.box.min.z + s.box.max.z) / 2;
const midX = (s: Solid) => (s.box.min.x + s.box.max.x) / 2;

/** The summer fork uses walking boxes, not a second, interpolated arch. One
 * opaque mesh replaces the generic wood, including the posts and handlines. */
export function forkBridge(solids: readonly Solid[]) {
  const deck = solids.filter(s => s.tag === 'fork-bridge-deck').sort(along);
  if (!deck.length) return;
  const rails = solids.filter(s => s.tag === 'fork-bridge-rail').sort(along);
  const posts = solids.filter(s => s.tag === 'fork-bridge-post').sort(along);
  const start = deck[0].box.min.x, end = deck[deck.length - 1].box.max.x, centre = midZ(deck[0]);
  const rng = new Rng(233);
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const color = new T.Color();
  function quad(a: Point, b: Point, c: Point, d: Point, paint: string, k = 1) {
    const i = positions.length / 3;
    color.set(paint).multiplyScalar(k);
    for (const p of [a, b, c, d]) {
      positions.push(...p);
      colors.push(color.r, color.g, color.b);
    }
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function beam(a: number, b: number, y: number, v: number, z: number, h: number, d: number, paint: string, drift = 0, caps = true) {
    const section = (x: number, top: number, u: number): Point[] => [
      [x,top-h,u-d/2], [x,top,u-d/2], [x,top,u+d/2], [x,top-h,u+d/2],
    ];
    const l = section(a,y,z), r = section(b,v,z+drift);
    if (caps) {
      quad(l[0],l[1],l[2],l[3],paint,.7);
      quad(r[3],r[2],r[1],r[0],paint,.7);
    }
    for (let j=0; j<4; j++) quad(l[j],r[j],r[(j+1)%4],l[(j+1)%4],paint,[.76,1,.76,.45][j]);
  }
  // Open ends at internal joints: the eight paper facets, for example, share
  // only an edge, never two superimposed caps.
  function round(x: number, y: number, z: number, h: number, r: number, R: number, paint: string, cap = false) {
    const p = (i: number, height: number, radius: number): Point =>
      [x+Math.cos(i*Math.PI/4)*radius, y+height, z+Math.sin(i*Math.PI/4)*radius];
    for (let i=0; i<8; i++) quad(p(i,0,r),p(i,h,R),p(i+1,h,R),p(i+1,0,r),paint);
    if (cap) for (let i=0; i<8; i+=2) quad([x,y+h,z],p(i,h,R),p(i+1,h,R),p(i+2,h,R),paint);
  }

  // Two planks per step. Seams, nail heads and moss are pieces of the same
  // flat top, not decals. Emit only the exposed difference at each riser.
  for (const [i, s] of deck.entries()) {
    const {min:a, max:b} = s.box, y = b.y;
    const plank = (b.x-a.x)/2;
    const nearBank = Math.min(a.x-start,end-b.x) < 1.7;
    for (const x of [a.x,a.x+plank]) {
      const paint = rng.pick(planks);
      const strip = (l: number, r: number, z0: number, z1: number, c: string, k=1) =>
        quad([l,y,z0],[l,y,z1],[r,y,z1],[r,y,z0],c,k);
      const seam = x+.011, pin = x+.48*plank;
      strip(x,seam,a.z,b.z,ink);
      strip(seam,x+plank,a.z+.32,b.z-.32,paint);
      for (const side of [-1,1]) {
        const edge = side < 0 ? a.z : b.z;
        const from = (dist: number) => edge-side*dist;
        const moss = () => nearBank && rng.next()<.56 ? (rng.next()<.5?'#7d8b56':'#586036') : paint;
        strip(seam,pin-.019,edge,from(.32),moss(),.86);
        strip(pin-.019,pin+.019,edge,from(.2),paint);
        strip(pin-.019,pin+.019,from(.2),from(.238),ink);
        strip(pin-.019,pin+.019,from(.238),from(.32),moss());
        strip(pin+.019,x+plank,edge,from(.32),moss());
      }
    }
    for (const z of [a.z,b.z]) quad([a.x,y,z],[b.x,y,z],[b.x,a.y,z],[a.x,a.y,z],cedar,.8);
    quad([a.x,a.y,a.z],[b.x,a.y,a.z],[b.x,a.y,b.z],[a.x,a.y,b.z],ink);
    function endGrain(x: number, lo: number, hi: number) {
      if (lo!==hi) quad([x,lo,a.z],[x,hi,a.z],[x,hi,b.z],[x,lo,b.z],ink);
    }
    if (i===0) endGrain(a.x,a.y,y);
    else {
      const prev=deck[i-1].box;
      endGrain(a.x,prev.max.y,y);
      endGrain(a.x,prev.min.y,a.y);
    }
    if (i===deck.length-1) endGrain(b.x,a.y,y);
  }

  function lantern(x: number, top: number, z: number, side: number) {
    const lampZ=z+side*.43, y=top-.856;
    beam(x-.045,x+.045,top-.018,top-.018,z+side*.27,.095,.764,cedar);
    round(x,y+.58,lampZ,.24,.02,.02,ink);
    round(x,y-.24,lampZ,.21,.045,.018,red);
    round(x,y-.05,lampZ,.065,.035,.035,brass);
    round(x,y,lampZ,.05,.176,.18,ink);
    const radius=(k: number)=>.213*(.725+.275*Math.sin(Math.PI*k/8));
    for (let j=0; j<8; j++) {
      const tone=['#bd401e','#ef6c21','#ff942b','#ffbd4a'][Math.min(j,7-j)];
      round(x,y+.05+.062*j,lampZ,.062,radius(j),radius(j+1),tone);
    }
    round(x,y+.546,lampZ,.052,.17,.17,ink,true);
  }
  for (const side of [-1,1]) {
    const onSide = (s: Solid) => (midZ(s)-centre)*side>0;
    const [first,last] = posts.filter(onSide), line=rails.filter(onSide);
    if (!first || !last || !line.length) continue;
    const count = Math.max(2,Math.round((end-start)/2.8));
    const knots = Array.from({length:count+1},(_,i)=>{
      const post = i===0 ? first : i===count ? last : undefined;
      const x = post ? midX(post) : start+(end-start)*i/count;
      const rail = line.find(s=>s.box.max.x>=x) ?? line[line.length-1];
      const z = midZ(post ?? rail);
      const y = deck.find(s=>s.box.max.x>=x)!.box.max.y;
      const top = post?.box.max.y ?? rail.box.max.y-.035;
      const r = post ? .123 : .095;
      round(x,y-.44,z,top-y+.39,r,r*.83,cedar);
      round(x,top-.05,z,.05,r,r*.81,post?brass:'#967553',true);
      for (const k of [.19,.57,.63,.69]) round(x,y+k,z,.047,r+.004,r+.002,k===.19?iron:hemp);
      const edge = side<0 ? deck[0].box.min.z : deck[0].box.max.z;
      beam(x-.095,x+.095,y-.17,y-.17,edge-side*.08,.28,.8,cedar);
      if (i===1 || i===count-1) {
        const pier = edge-side*.25;
        beam(x-.15,x+.15,y-.38,y-.38,pier,2.9,.29,ink);
        for (const dir of [-1,1]) beam(x+dir*.07,x+dir*1.05,y-1.15,y-.31,pier,.18,.18,cedar);
        round(x,y+.48,z,.08,r+.003,r+.003,red);
        beam(x,x+.065,y+.53,y+.32,z+side*.07,.23,.065,red,side*.185);
      }
      if (post && ((i===0)===(side<0))) {
        for (const k of [.19,.145,.1]) round(x,top-k,z,.04,r+.006,r+.006,hemp);
        lantern(x,top,z,side);
      }
      return {x,y:y+.738,z};
    });
    for (let i=0; i<count; i++) {
      const a=knots[i], b=knots[i+1];
      const height=(t: number)=>a.y+(b.y-a.y)*t-.588*t*(1-t);
      for (let j=0; j<8; j++) {
        const dx=(b.x-a.x)/8, dz=(b.z-a.z)/8;
        beam(a.x+dx*j,a.x+dx*(j+1),height(j/8),height((j+1)/8),a.z+dz*j,.061,.057,hemp,dz,false);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.name='Summer fork · rope and cedar';
  return {mesh,parts:new Set([...deck,...rails,...posts])};
}
