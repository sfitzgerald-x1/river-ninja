import * as T from 'three';
import { Rng } from '../../core/math';
import { mapleDeck } from './maplePassage';
import type { DoorPlace } from '../../world/journey/palace/gardenDoors';

// In local coordinates +Z runs out through the gate, X across it. The
// ground wash carries the distant colour; these stamps never change LOD.
const petals=['#fff1dd','#ffd7d5','#fcbabf','#f7919f','#de6b85','#b04c6a'];
const green=['#b4c559','#8da947','#748f28','#566f35','#394f2a','#526f41'];
const maple=['#ffe191','#fbb84f','#e57829','#d8501a','#bc301b','#8f291b','#ae2013'];

export function gateDrift(place:DoorPlace,floor:number) {
  const {group,mid,face,leaf}=place;
  if(group===4) return;
  const spring=group===1,summer=group===2;
  // A cleft cherry petal, a pointed wet leaf, and five lobes of maple.
  const rim=spring?[[-.85,-.22],[-.21,-.78],[.77,-.61],[1,-.18],[.68,0],[1,.23],[.66,.58],[-.32,.69]]:
    summer?[[-1,0],[.07,-.43],[1,0],[.03,.43]]:
    [[-.47,0],[-.72,-.54],[-.21,-.39],[-.32,-.95],[.26,-.51],[.67,-.72],[.42,-.28],[1,0],
      [.42,.29],[.7,.76],[.24,.51],[-.32,.95],[-.21,.4],[-.72,.54]];
  const geometry=new T.InstancedBufferGeometry();
  const positions=[0,0,0],indices:number[]=[];
  for(let i=0;i<rim.length;i++) {
    positions.push(rim[i][0],0,rim[i][1]);indices.push(0,i+1,(i+1)%rim.length+1);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  const r=new Rng(7845+group),centres:number[]=[],tips:number[]=[],inks:number[]=[];
  const tint=new T.Color();
  const count=spring?4800:summer?940:2600;
  for(let i=0;i<count;i++) {
    const side=r.next()<.5?-1:1;
    let x:number,z:number,y=r.range(.006,.013);
    if(spring) {
      // Dense along the wall and banked round the trunks; the last two
      // metres are ragged streaks rather than a straight end across the path.
      z=11.93*r.next()**2.1;
      x=side*r.range(0,6.85-.2*z)+.55*Math.sin(z*1.7);
      if(i%5===0) {x=side*r.range(3.4,6.9);z=r.range(.04,2.6);}
    } else if(summer) {
      // The Guardian's wet sill is 25 mm above the court. Float just a
      // handful on each edge and leave the central 4 m clear for the squad.
      z=r.range(1.52,6.5);x=side*r.range(2.21,5.1);
      if(i<18) {x=side*r.range(2.21,2.87);z=r.range(.4,1.11);y+=.025;}
    } else {
      z=i%3===0?r.range(leaf-face+.13,-.06):10.9*r.next()**2.3;
      x=side*(z<0?2.81*(1-r.next()**1.5):r.range(0,5.9));
      if(i%7===0) {x=side*r.range(2.1,4.2);z=r.range(0,1.83);}
    }
    if(z<0) y+=mapleDeck;
    const size=spring?r.range(.048,.115):summer?r.range(.09,.195):r.range(.085,.168);
    const a=r.range(0,2*Math.PI),width=summer&&i%3!==0?.29:r.range(.67,1.07);
    const air=Math.abs(x)<3.6&&Math.abs(z)<3.4&&i%(summer?29:49)===0?r.range(.3,1):0;
    centres.push(x,y,z,air);
    tips.push(size*Math.cos(a),size*Math.sin(a),width);
    tint.set(r.pick(spring?petals:summer?green:maple));
    tint.multiplyScalar(z<0?.54:r.range(.77,1.1));
    inks.push(tint.r,tint.g,tint.b);
  }
  geometry.instanceCount=count;
  geometry.setAttribute('centre',new T.InstancedBufferAttribute(new Float32Array(centres),4));
  geometry.setAttribute('tip',new T.InstancedBufferAttribute(new Float32Array(tips),3));
  geometry.setAttribute('ink',new T.InstancedBufferAttribute(new Float32Array(inks),3));
  geometry.boundingSphere=new T.Sphere(new T.Vector3(0,0,spring?5:1),spring?10:12);
  const gust={value:0};
  const material=new T.ShaderMaterial({
    uniforms:{gust},side:T.DoubleSide,
    vertexShader:`
      attribute vec4 centre;
      attribute vec3 tip,ink;
      varying vec3 pigment;
      uniform float gust;
      void main() {
        vec3 p=centre.xyz;
        vec2 axis=tip.xy;
        if(centre.w>0. && gust>0.) {
          float phase=gust*(5.+centre.w*4.);
          vec2 wind=vec2(cos(phase),sin(phase));
          p+=centre.w*gust*vec3(.62*wind.x,.68+.34*wind.y,.67+.29*wind.y);
          axis=mat2(wind,vec2(-wind.y,wind.x))*axis;
        }
        p.xz+=position.x*axis+position.z*tip.z*vec2(-axis.y,axis.x);
        p.y+=.004*abs(position.z);
        pigment=ink*(.88+.29*position.z+.16*position.x);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 pigment;
      void main(){
        gl_FragColor=vec4(pigment,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name=['Cherry petals','Wet bamboo leaves','Maple drift'][group-1];
  mesh.position.set(spring?face:mid,floor,spring?mid:face);
  if(spring) mesh.rotation.y=-Math.PI/2;
  return {mesh,gust};
}
