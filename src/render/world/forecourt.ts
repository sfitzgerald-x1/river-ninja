import * as T from 'three';
import type { Level, Solid, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Forms } from './forms';

// The Last Watch. Bake the study's fittings into one welded wash mesh;
// props replace their generic solid art, never the underlying collision.
const ink='#191921', iron='#3d4248', slate='#535963', stone='#7e8284', brass='#cb9450', gold='#fac066';
const sides=[-1,1];
const drum=new T.CylinderGeometry(1,1,1,10), cap=new T.CylinderGeometry(.2,1,1,8);
const petal=new T.IcosahedronGeometry(1);

class Fittings extends Forms {
  private flower(x:number,y:number,z:number,r:number) {
    for(let i=0;i<14;i++) {
      const a=i*Math.PI/7;
      this.add(petal,gold,x+Math.sin(a)*r*.59,y+Math.cos(a)*r*.59,z,r*.18,r*.43,.025,-a);
    }
    this.add(petal,brass,x,y,z-.02,r*.28,r*.28,.05);
  }

  basin(x:number,y:number,z:number) {
    this.origin.set(x,y,z);
    this.box(slate,0,.12,0,1.6,.24,1);
    this.box(stone,0,.445,0,1.35,.45,.85);
    this.box('#b5afa0',0,.74,0,1.59,.19,.99);
    for(const s of sides) {
      this.box(iron,.74*s,.85,0,.12,.1,1);
      this.box(iron,0,.85,.445*s,1.36,.1,.11);
    }
    this.box(ink,0,.844,0,1.365,.032,.785);
    this.flower(0,.45,-.44,.19);
  }

  lamp(x:number,y:number,z:number) {
    this.origin.set(x,y,z);
    this.add(drum,stone,0,.105,0,.335,.21,.335);
    this.add(drum,ink,0,.59,0,.104,.84,.104);
    this.add(drum,brass,0,.89,0,.13,.075,.13);
    this.add(drum,ink,0,1,0,.31,.14,.31);
    this.add(drum,'#ffac52',0,1.39,0,.26,.69,.26);
    this.add(drum,'#ffdb83',0,1.43,0,.274,.38,.274);
    for(let k=0;k<6;k++) {
      const a=k*Math.PI/3;
      this.box('#40282b',.269*Math.cos(a),1.4,.269*Math.sin(a),.032,.74,.032);
    }
    for(const h of [1.1,1.68]) this.add(drum,iron,0,h,0,.295,.055,.295);
    this.add(cap,ink,0,1.84,0,.44,.248,.44);
    this.add(cap,'#e4ebec',0,1.905,0,.36,.166,.36);
    this.add(petal,brass,0,1.98,0,.077,.1,.077);
  }
}

// One additive batch: amber paper lamps, the basin's quiet reflection and
// its water. VFX owns the ink rising, the flash and the player's feedback.
function lights(points:number[]) {
  const g=new T.InstancedBufferGeometry(), plane=new T.PlaneGeometry();
  g.setIndex(plane.index);
  g.setAttribute('position',plane.attributes.position);
  g.setAttribute('source',new T.InstancedBufferAttribute(new Float32Array(points),4));
  g.instanceCount=points.length/4;
  const bounds=new T.Box3();
  for(let i=0;i<points.length;i+=4) bounds.expandByPoint(new T.Vector3().fromArray(points,i));
  g.boundingSphere=bounds.expandByScalar(2).getBoundingSphere(new T.Sphere());
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{water:{value:1}},
    vertexShader:`
      attribute vec4 source;
      varying vec3 brush;
      void main(){
        brush=vec3(position.xy*2.,source.w);
        vec4 p=modelViewMatrix*vec4(source.xyz,1.);
        if(source.w<0.) p+=modelViewMatrix*vec4(position.x*1.36,0.,-position.y*.78,0.);
        else p.xy+=position.xy*source.w;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 brush;
      uniform float water;
      void main(){
        float r=length(brush.xy);
        float k=max(0.,1.-r);
        vec3 col=vec3(1.,.37,.057)*.54*k*k;
        if(brush.z<0.) col=vec3(.093,.38,.35)*(.69+.23*cos(r*20.))*water;
        else if(brush.z>2.) col=vec3(.43,.83,.64)*k*k*.42*water;
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(g,m);
  mesh.name='Pilgrim lights';
  return mesh;
}

export function forecourt(level:Level, events?:EventBus<GameEvents>, eventTime?:()=>number) {
  const basin=level.solids.find(s=>s.tag==='forecourt-basin');
  if(!basin) return;
  const art=new Fittings(true), handled=new Set<Solid>(), points:number[]=[];
  for(const s of level.solids) {
    const {min,max}=s.box, x=(min.x+max.x)/2, z=(min.z+max.z)/2;
    if(s===basin) {
      art.basin(x,max.y-.9,z);
      points.push(x,max.y-.036,z,-1,x,max.y+.045,z,2.6);
    } else if(s.tag==='lantern-post') {
      art.lamp(x,max.y-2,z);
      points.push(x,max.y-.6,z,1.85);
    } else continue;
    handled.add(s);
  }
  const glow=lights(points);
  const water=glow.material.uniforms.water;
  let now=0, heal=-Infinity;
  const off=events?.on('gateHeal',()=>{heal=eventTime?.()??now;});
  return {handled,art,glow,off,update(t:number){
    now=t;
    const age=t-heal;
    water.value=1-T.MathUtils.smoothstep(age,0,.18)+T.MathUtils.smoothstep(age,1.2,2.4);
  }};
}
