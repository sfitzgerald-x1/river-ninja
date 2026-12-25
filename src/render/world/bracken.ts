import * as T from 'three';
import {Rng} from '../../core/math';
import type {Heightfield} from '../../core/terrain';
import type {Stem} from './stems';
import type {WalkingPaths} from './paths';
import type {Level} from '../../core/contract';
import {clock,inBower,stands,verge} from './dawn';

// Three fern fans, seed grass. Draw once on paper; at play each tuft is one stroke.
function makeFern(){
 const stamp=document.createElement('canvas');stamp.width=1024;stamp.height=192;
 const c=stamp.getContext('2d')!,r=new Rng(44);
 function blade(x:number,y:number,X:number,Y:number,w:number,bow:number,ink:string){
  const dx=X-x,dy=Y-y,len=Math.max(1,Math.hypot(dx,dy));
  const a=-dy/len,b=dx/len;
  const m=x+dx*.57+bow*a,n=y+dy*.57+bow*b;
  c.fillStyle=ink;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(m+a*w,n+b*w,X,Y);c.quadraticCurveTo(m-a*w,n-b*w,x,y);c.fill();
 }
 for(let k=0;k<4;k++){
  c.save();c.translate(256*k+128,0);
  const green = ['#3e6716','#658f19','#94c12f','#c2dd44','#e4ec79'];
  for(let j=0;j<72;j++){
    let dx=r.range(-114,114),h=(k<3?70:155)*r.range(.25,1.04)*(1-.5*Math.abs(dx)/115);
    blade(dx*.22,195,dx,186-h, r.range(2,7),dx*.23,green[r.int(0,3)]);
  }
  for(let j=0;j<(k===3?0:7);j++){
    let a=(j-3)*.36+r.range(-.15,.15),b=Math.sin(a),u=Math.cos(a);
    const reach=r.range(96,161),X=b*113,H=reach*u+28,arc=b*b*56;
    let x=0,y=191;
    for(let i=1;i<=12;i++){
      const t=i/12,xx=t*X, yy=192-t*H-arc*4*t*(1-t), l=Math.hypot(xx-x,yy-y),dx=(xx-x)/l,dy=(yy-y)/l;
      c.beginPath();c.moveTo(x,y);c.lineTo(xx,yy);c.lineWidth=3-t*2;c.strokeStyle=green[2];c.stroke();
      const size=(1.25-t)*20+6;
      for(const s of [-1,1]){
        const endx=xx+dx*size*.71-s*dy*size,endy=yy+dy*size*.71+s*dx*size;
        blade(xx,yy,endx,endy,2.7+size*.24,-s*6,green[Math.min(4,Math.floor(1.8*t)+r.int(0,1)+(s===1?1:0))]);
      }x=xx;y=yy;
    }
  }
  c.restore();
 }
 const tex=new T.CanvasTexture(stamp);tex.colorSpace=T.SRGBColorSpace;return tex;
}
export function bracken(stems:Stem[],ground:Heightfield,path:WalkingPaths,wash:T.ShaderMaterial,level:Level){
 const r=new Rng(604),marks:number[]=[];
 const area=new T.Box2();
 for(const {bamboo,transform:{elements:e}} of stems) if(bamboo && inBower(e[12],e[14])) area.expandByPoint(new T.Vector2(e[12],e[14]));
 if(area.isEmpty()) area.expandByPoint(new T.Vector2());
 area.expandByScalar(2);
 const size=area.getSize(new T.Vector2()),w=Math.ceil(size.x*5),h=Math.ceil(size.y*5);
 const ink=new Uint8Array(w*h);
 const fires=level.decor.filter(d=>d.kind==='campfire'&&inBower(d.pos.x,d.pos.z));
 const posts=level.spawns.enemies.filter(e=>inBower(e.pos.x,e.pos.z));
 const draw=(x:number,z:number,s:number)=>{
  const y=ground.height(x,z);if(y<1.35||path.overlaps(x,z,.73*s)||ground.slopeDeg(x,z)>39)return;
  if(fires.some(({pos})=>(pos.x-x)**2+(pos.z-z)**2<36))return;
  if(posts.some(({pos})=>(pos.x-x)**2+(pos.z-z)**2<9))return;
  marks.push(x,y-.084*s,z,s);
 };
 for(const stem of stems){
  const m=stem.transform.elements,x=m[12],z=m[14];
  if(!stem.bamboo||!inBower(x,z)) continue;
  const px=(x-area.min.x)*5,py=(z-area.min.y)*5;
  for(let i=Math.floor(py)-4;i<py+5;i++)for(let j=Math.floor(px)-5;j<=px+5;j++){
    const q=((px-j-.5)*.8)**2+(py-i-.5)**2;
    ink[j+w*i]=Math.max(ink[j+w*i],Math.round(255*Math.exp(-q*.42)));
  }
  if(r.chance(.76))draw(x+r.range(-.18,.18),z+r.range(-.18,.18),r.range(.28,.69));
 }
 verge(level,.29,(x,z,nx,nz,edge)=>{
  const d=(edge+r.range(.55,6.7))*(r.chance(.5)?1:-1);
  for(let k=0;k<6;k++) draw(x+d*nx+r.range(-.86,.86),z+d*nz+r.range(-.82,.82),r.range(.27,.88));
 });
 // Behind the left-hand stone edging, where the first shelf breaks away.
 for(let n=0;n<770;n++){
   const z=r.range(-432,-391),x=62-.061*(425+z)+r.range(2.14,4.45);
   const s=r.range(.17,.68)*(.87+.29*Math.cos(z*1.56));
   const y=ground.height(x,z);if(path.overlaps(x,z,.73*s)||y<2.3)continue;
   marks.push(x,y-.056,z,s);
 }
 // Small feathered collars on the trail side. Use actual touching feet and
 // reserve the swept width of a leaning blade, not only the base of the fan.
 const edge=new Rng(672);
 for(const stem of stems){
   const m=stem.transform.elements,x=m[12],z=m[14];
   if(!stem.bamboo || z< -436 || z> -361 || Math.abs(x-60)>10) continue;
   for(let i=0;i<6;i++){
     const a=edge.range(0,6.28),d=edge.range(.13,.36);
     draw(x+d*Math.cos(a),z+d*Math.sin(a),edge.range(.19,.43));
   }
 }
 // The first right bank widens at the stone lip; run short broken clumps
 // to the stones, with room to see the path between their fronds.
 for(let i=0;i<108;i++){
   const z=edge.range(-432,-409), x=62-.061*(425+z)-edge.range(1.97,4.12);
   for(let j=0;j<5;j++) draw(x+edge.range(-.28,.28),z+edge.range(-.46,.46),edge.range(.24,.61));
 }
 wash.uniforms.reedArea={value:new T.Vector4(area.min.x,area.min.y,w/5,h/5)};
 const pressure=new T.DataTexture(ink,w,h,T.RedFormat);pressure.minFilter=pressure.magFilter=T.LinearFilter;pressure.needsUpdate=true;wash.uniforms.reedRoots={value:pressure};
 const g=new T.InstancedBufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,1,0,0,1,1,0,-1,1,0],3));g.setIndex([0,1,2,2,3,0]);
 const tex=makeFern();const mat=new T.ShaderMaterial({uniforms:{atlas:{value:tex},clock},vertexShader:`attribute vec4 fern;uniform float clock;varying vec2 paint; varying float sun;
 void main(){vec3 p=fern.xyz; vec4 q=modelViewMatrix*vec4(p,1.);float h=fract(p.x*1.3+p.z*4.58);
 float f=smoothstep(1.,2.,-q.z)*(1.-smoothstep(21.,42.,length(q.xyz)));
 q.x+=f*fern.w*(position.x*.70+position.y*.061*sin(p.x+p.z*.44-clock*2.));q.y+=f*fern.w*position.y;
 gl_Position=projectionMatrix*q;paint=vec2((.51+.475*position.x+floor(min(3.9,h*5.)))*.25,position.y);sun=.08+(.82+.39*sin(p.z*1.4+p.x+.86*h))*position.y;}
 `,fragmentShader:`uniform sampler2D atlas;varying vec2 paint; varying float sun;void main(){vec4 d=texture2D(atlas,paint);if(d.a<.42||paint.y<.076+.023*sin(paint.x*305.))discard;gl_FragColor=vec4(d.rgb*sun,.32);
 #include <colorspace_fragment>
 }`});mat.addEventListener('dispose',()=>{tex.dispose();pressure.dispose()});
 return stands(g,mat,'fern',marks,'Underpainting');
}
