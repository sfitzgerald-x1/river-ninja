import * as T from 'three';
import type { Solid } from '../../core/contract';
import { PAGODA } from '../../world/journey/palace/courtPagoda';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { WatchBrush, type Point } from './watchBrush';

const ink='#241e26', cedar='#603730', red='#973724', brass='#c68a43';
const seconds=1.2;
const ease=(x:number)=>T.MathUtils.smoothstep(x,0,1);

/** A gilt maple in a broken circle, painted on the wood, never an open grille. */
function crest(b:WatchBrush,y:number,r:number,z:number) {
  const point=(a:number,length:number):Point=>[Math.sin(a)*r*length,y+Math.cos(a)*r*length,z];
  for(let i=0;i<24;i++) if(i!==11 && i!==12) {
    const a=i*Math.PI/12,c=a+Math.PI/12;
    b.face(brass,1,point(a,.91),point(c,.91),point(c,1),point(a,1));
  }
  const root:Point=[0,y-r*.24,z];
  for(let i=-2;i<=2;i++) {
    const a=i*.94;
    const tip=point(a,.83-.065*Math.abs(i));
    b.face('#bd5229',1,root,point(a+.39,.35),tip);
    b.face('#f3b351',1,root,tip,point(a-.39,.35));
  }
  b.face(brass,1,[-.21*r,y-.92*r,z],[.04*r,y-.24*r,z],[-.04*r,y-.24*r,z]);
}

// Local +Z is the outside face. The only relief is in the paint: even the
// frame and the metal plates are less than 3 cm proud of the closed slab.
function screen(b:WatchBrush,w:number,h:number,d:number,emblem:boolean) {
  const z=d/2;
  // A millimetre of overlap on the dark backing closes even the centre
  // joint after the local and world positions are rounded to Float32.
  b.beam(ink,[0,0,0],[0,h,0],w+.002,d);
  const paint=(color:string,x:number,y:number,width:number,height:number,depth:number,light=1)=>{
    const l=x-width/2,r=x+width/2,v=z+depth;
    b.face(color,light,[l,y,v],[r,y,v],[r,y+height,v],[l,y+height,v]);
  };
  const pitch=(w-.16)/6;
  for(let i=0;i<6;i++) paint(emblem?'#733126':cedar,(i-2.5)*pitch,.16,pitch-.012,h-.32,.005,b.random.range(.76,1.14));
  for(const sign of [-1,1]) {
    paint(red,sign*(w/2-.071),.09,.092,h-.18,.009);
    paint(brass,sign*(w/2-.135),.45,.022,h-.9,.012);
  }
  for(const top of [false,true]) {
    paint(red,0,top?h-.29:.13,w-.05,.16,.012);
    paint(ink,0,top?h-.84:.69,w,.15,.015);
    paint(brass,0,top?h-.86:.82,w-.22,.028,.018);
    for(const sign of [-1,1]) paint(brass,sign*(w/2-.11),top?h-.8:.73,.115,.07,.019);
  }
  if(emblem) crest(b,h*.51,w*.36,z+.022);
  else {
    for(let j=-2;j<=2;j++) paint(ink,j*pitch,.85,.043,h-1.7,.011);
    for(const y of [1.12,h-1.16]) paint('#94502c',0,y,w-.27,.045,.014);
  }
}

/** The Lady waits at the north-east corner, NOT the centre of a side.
 * Draw from all four corners towards the middle; fold out over empty air
 * and take the bundles up as the four ceiling boards slide under the eave.
 * One ink batch, one shadow caster, and no invisible parking meshes. */
export function pagodaScreens(solids:readonly Solid[],material:T.Material) {
  const b=new WatchBrush(true), [cx,cz]=GARDEN_PLAN.pagoda;
  const joints:((t:number)=>void)[]=[];
  // Articulate runs of vertices from their original local coordinates. No
  // per-frame allocations and no uploads while shut or completely stowed.
  function joint(start:number,x:number,y:number,z:number,nx:number,nz:number) {
    const end=b.vertexCount;
    return (u:number,v:number,out:number,cos=1,sin=0,sx=1,sy=1,sz=1)=>{
      for(let i=start*3;i<end*3;i+=3) {
        const a=local[i]*sx,c=local[i+2]*sz;
        const along=u+a*cos-c*sin,depth=out+a*sin+c*cos;
        xyz[i]=x+nz*along+nx*depth;
        xyz[i+1]=y+v+local[i+1]*sy;
        xyz[i+2]=z-nx*along+nz*depth;
      }
    };
  }
  const leaves=solids.filter(s=>s.tag===PAGODA.door.tag).sort((a,b)=>a.box.min.z-b.box.min.z);
  for(const [i,{box:{min,max}}] of leaves.entries()) {
    const start=b.vertexCount,w=max.z-min.z,h=max.y-min.y;
    screen(b,w,h,max.x-min.x-.032,true);
    const move=joint(start,(min.x+max.x)/2,min.y,(min.z+max.z)/2,1,0);
    // Pocket doors: the north return is narrower than a full leaf. Nest
    // the hidden half inside it, keeping the meeting edge at full speed.
    joints.push(t=>{
      const gap=ease(t),width=1-Math.max(0,gap-.55);
      move((i?-1:1)*w*(gap+(width-1)/2),0,-.008,1,0,width);
    });
  }
  for(const {tag,box:{min,max}} of solids) if(tag===PAGODA.shutter.tag) {
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
    const dx=max.x-min.x,dz=max.z-min.z,h=max.y-min.y;
    const nx=dx<dz?Math.sign(x-cx):0,nz=dx<dz?0:Math.sign(z-cz);
    const span=Math.max(dx,dz),d=Math.min(dx,dz);
    if(h<=PAGODA.shutter.thick+.001) {
      const start=b.vertexCount;
      b.beam('#394553',[-span/2,0,0],[span/2,0,0],d,h);
      const n=Math.ceil(span/.5);
      for(let j=0;j<n;j++) {
        const u=span*((j+.5)/n-.5);
        const v=h/2+.008;
        b.face('#242c3a',1,[u-.024,v,-d/2],[u-.024,v,d/2],[u+.024,v,d/2],[u+.024,v,-d/2]);
      }
      const move=joint(start,x,(min.y+max.y)/2,z,nx,nz);
      joints.push(t=>move(0,0,-d*ease((t-.48)/.52)));
      continue;
    }
    const pitch=span/8;
    for(let j=-4;j<4;j++) {
      const start=b.vertexCount;
      screen(b,pitch,h,d,j===-4||j===3||j===-1||j===0);
      const move=joint(start,x,min.y,z,nx,nz);
      joints.push(t=>{
        const fold=ease(t/.8),stow=ease((t-.68)/.32);
        const cos=1-.89*fold,sin=Math.sqrt(1-cos*cos);
        move((j+.5)*pitch*cos,h*stow,pitch*sin*(1-stow)/2,
          cos,j%2?-sin:sin,1-stow,1-stow,1-stow);
      });
    }
  }
  const geometry=b.geometry(),pos=geometry.getAttribute('position') as T.BufferAttribute;
  const xyz=pos.array,local=xyz.slice();
  // Ordinary stained wood, not the lamp finish used by the watch brush.
  const color=geometry.getAttribute('color');
  for(let i=0;i<color.count;i++) color.setW(i,0);
  pos.setUsage(T.DynamicDrawUsage);
  const mesh=new T.Mesh(geometry,material);
  mesh.name='Maple folding shutters';
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.renderOrder=-1;
  let time=0,opening=false;
  function pose() {
    mesh.visible=time<seconds;
    if(!mesh.visible) return;
    for(const move of joints) move(time/seconds);
    pos.needsUpdate=true;
  }
  pose();
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius+=2.5; // the outer hinge at full fold
  return {
    mesh,
    get light() { return ease(time/.54); },
    setOpen(open:boolean|'closing') {
      opening=open===true;
      if(open===false && time) { time=0;pose(); }
    },
    update(dt:number) {
      const t=time+(opening?dt:-dt);
      const next=t<1e-8?0:t>seconds-1e-8?seconds:t;
      if(next!==time) { time=next;pose(); }
    },
  };
}
