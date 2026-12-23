import * as T from 'three';
import type { Decor, Solid } from '../../core/contract';
import { Brush } from './cemetery/brush';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';

/** Permanent wax lights, not the offerings counted by the Mourners battle.
 * The bases share a detail batch; both flames share one depth-tested draw. */
export function dugoutLights(decor:readonly Decor[],field:Heightfield) {
  const candles=decor.filter(d=>d.kind==='routeMarker' && d.tag==='dugout-candle');
  if(!candles.length) return;
  const wax=new Brush(field);
  const lights=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{time:{value:0}},
    vertexShader:`uniform float time; varying vec2 q;
      void main(){
        vec3 wick=instanceMatrix[3].xyz;
        float t=time*7.6+wick.z*4.;
        q=position.xy;
        vec4 eye=viewMatrix*vec4(wick,1.);
        eye.xy+=q*vec2(2.3,2.6)*(.93+.06*sin(t)+.04*cos(t*2.3));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`varying vec2 q;
      void main(){
        float core=1.-smoothstep(.052,.089,length(q*vec2(2.65,1.)));
        float halo=pow(max(0.,1.-2.*length(q)),3.1);
        gl_FragColor=vec4(mix(vec3(1.,.32,.03),vec3(1.,.97,.68),core),min(1.,core+.81*halo));
      }`,
  }),candles.length);
  lights.name='Dugout candlelight';
  for(const [i,{pos:{x,y,z}}] of candles.entries()) {
    wax.turned(x,z,[[y-.14,.19],[y+.08,.18],[y+.1,.14]],'#575666');
    wax.turned(x,z,[[y+.1,.078],[y+.34,.064]],'#ffdf9c');
    wax.turned(x,z,[[y+.34,.02],[y+.4,.013]],'#302127');
    lights.setMatrixAt(i,new T.Matrix4().makeTranslation(x,y+.47,z));
  }
  lights.computeBoundingSphere();
  lights.boundingSphere!.radius+=1.3;
  return {lights,bases:wax.finish()};
}

// Only the stones at D5, not other (walkable) forest outcrops.
export function dugoutStone(s:Solid) {
  const {min,max}=s.box;
  return s.leg===4 && s.material==='rock' && s.tag==='outcrop' && s.shape==='cylinder' &&
    min.x> -44 && max.x< -39 && min.z>643 && max.z<654;
}

/** Carry the same mineral fault shader as the snowy banks. The high brow
 * leans out over one cheek, the opposite one rolls down into the foot.
 * One closed surface, including the snow; no level cap or separate slabs. */
export function shoulder(radius:number,h:number,id:number) {
  const r=new Rng(id*73+105),phase=r.range(0,2*Math.PI),n=23;
  const xyz:number[]=[],tint:number[]=[],index:number[]=[];
  const crown=Math.min(.34*h,.59*radius);
  const rings=[0,(h-crown)*.55,h-crown,h-crown*.56,h-crown*.19];
  const width=[.99,1,.975,.86,.53];
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n, x=Math.cos(a), z=Math.sin(a);
    const lean=Math.cos(a-phase), cut=Math.sin(a-phase);
    const ripple=.48*Math.sin(3*a+phase)+.32*Math.cos(5*a-phase)+.20*r.range(-1,1);
    for(let j=0;j<rings.length;j++) {
      const rise=.66*lean+.34*ripple;
      const y=rings[j]+crown*[0,.16,.43,.36,.16][j]*rise;
      const d=radius*width[j]+Math.min(.097,radius*.19)*((j/2-1)*.56*lean+.44*ripple);
      const t=y/h;
      xyz.push(x*d,y,z*d);
      tint.push(.5+.37*cut*width[j],.14+.43*t+.12*ripple,y/h);
      const k=i*rings.length+j,next=((i+1)%n)*rings.length+j;
      if(j) index.push(k-1,k,next-1,next-1,k,next);
      else index.push(k,next,n*rings.length+1);
      if(j===rings.length-1) index.push(k,n*rings.length,next);
    }
  }
  xyz.push(.16*radius*Math.cos(phase),h,.16*radius*Math.sin(phase),0,0,0);
  tint.push(.5,.67,1,.5,.08,0);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(tint,3));
  return g.setIndex(index);
}

/** Follow the actual floor/wall contact edges, not a rectangular border.
 * Pale overlapping drifts bury the black joint; small groups of dark stones
 * break through them. Everything sinks into the floor and fits in its outer
 * 80 cm. Leave the gap and the shuriken pedestal alone. */
export function driftFoot(field:Heightfield) {
  const r=new Rng(5043),floor=field.height(-62,648),cell=field.data.cellSize;
  const xyz:number[]=[],rgb:number[]=[],index:number[]=[];
  const slate=['#65707e','#8793a2','#525f70','#99a6b1'];
  function mound(x:number,z:number,dx:number,dz:number,length:number,depth:number,h:number,snow:boolean) {
    const n=snow?12:7,base=xyz.length/3;
    const tint=new T.Color(snow?'#f1f6ff':r.pick(slate));
    for(let j=0;j<3;j++) for(let i=0;i<n;i++) {
      const a=i*2*Math.PI/n;
      const profile=snow ? [1,.73,.34] : [1,.85,.46];
      const rad=profile[j]*r.range(snow?.88:.68,1);
      const u=length*Math.cos(a)*rad, v=depth*Math.sin(a)*rad;
      const y=j===0?-.025:h*(j===1?(snow?.22:.44):.89)*r.range(snow?.91:.7,1);
      xyz.push(x+u*dx-v*dz,floor+y,z+u*dz+v*dx);
      const k=snow ? .96+.02*j : .42+.18*j;
      rgb.push(tint.r*k,tint.g*k,tint.b*(k+.02));
      const p=base+j*n+i,q=base+j*n+(i+1)%n;
      if(j) index.push(p-n,p,q-n,q-n,p,q);
      if(j===2) index.push(p,base+3*n,q);
    }
    xyz.push(x+dx*.12*length,floor+h,z+dz*.12*length);
    rgb.push(tint.r,tint.g,tint.b);
  }
  for(let x=-70;x<=-54;x+=cell) for(let z=642;z<=654;z+=cell) {
    if(Math.abs(field.height(x,z)-floor)>.02) continue;
    for(const [dx,dz] of [[1,0],[0,1]]) {
      const cx=x+dx*cell/2,cz=z+dz*cell/2;
      if(Math.abs(field.height(cx,cz)-floor)>.02 || (cx<=-69 && Math.abs(cz-648)<1.8)) continue;
      const sign=field.height(cx-dz*.5,cz+dx*.5)>floor+.4 ? -1 : 1;
      if(field.height(cx+dz*sign*.5,cz-dx*sign*.5)<floor+.4 ||
         field.height(cx-dz*sign*.5,cz+dx*sign*.5)>floor+.02) continue;
      const bank=(u:number,v:number,l:number,d:number,h:number,snow:boolean)=>
        mound(cx+dx*u-dz*v*sign,cz+dz*u+dx*v*sign,dx,dz,l,d,h,snow);
      for(let i=0;i<3;i++) {
        const u=(i-1)*.68+r.range(-.15,.15);
        const drift=r.next();
        bank(u,.09,r.range(.49,.88),.25+.43*drift,.07+.28*drift,true);
        if(r.next()<.24) continue;
        bank(u,.28,r.range(.21,.41),r.range(.18,.31),r.range(.26,.43),false);
        for(let j=0;j<3;j++) bank(u+r.range(-.39,.39),r.range(.41,.64),r.range(.09,.21),.14,r.range(.08,.19),false);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  return g.setIndex(index);
}
