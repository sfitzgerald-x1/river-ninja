import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';
import type { CaneSpring } from './bamboo';

const sprays=4, blades=48;

/** The player looks down the road, not into the canopy. Shed a fan of
 * folded, backlit leaves through the gap at shoulder and eye height. One
 * dormant instance batch, shared even if both banks spring at once. */
export function ambushRustle(events: EventBus<GameEvents>, canes: readonly CaneSpring[]) {
  const leaf=new T.BufferGeometry();
  leaf.setAttribute('position',new T.Float32BufferAttribute([
    -.22,0,0, -.04,.075,0, .205,-.036,0, -.025,-.067,0, -.03,0,.039,
  ],3));
  leaf.setIndex([0,1,4,1,2,4,2,3,4,3,0,4]);
  leaf.setAttribute('color',new T.Float32BufferAttribute([
    .025,.078,.02, .14,.28,.045, .78,.68,.19, .99,.91,.45, .43,.63,.097,
  ],3));
  const mesh=new T.InstancedMesh(leaf,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),sprays*blades);
  mesh.name='ambush-leaves'; mesh.visible=false; mesh.count=0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const bursts=Array.from({length:sprays},()=>({p:new T.Vector3(),age:0,duration:0,phase:0}));
  const pose=new T.Object3D();
  let head=0;
  const off=events.on('ambush',({groupId,pos,duration})=>{
    if(!(duration>0)) return;
    for(let i=0;i<canes.length;i++) canes[i].rustle(pos,duration);
    const b=bursts[head++%sprays];
    b.p.copy(pos); b.age=0; b.duration=duration; b.phase=groupId*2.4;
  });
  // One simulation clock for the leaves and the additive shaft motion.
  // Contact pressure keeps using the renderer's frame step, even in hit-stop.
  let last:number|undefined;
  function update(time:number) {
    const dt=last===undefined ? 0 : Math.max(0,time-last);
    last=time;
    mesh.count=0;
    for(let j=0;j<sprays;j++) {
      const b=bursts[j];
      if(b.age>=b.duration) continue;
      const u=(b.age+=dt)/b.duration;
      if(u>=1-1e-8) continue;
      for(let i=0;i<blades;i++) {
        const t=(u-.29*(i%5)/4)/.71;
        if(t<=0 || t>=1) continue;
        const a=i*2.4+b.phase, r=.51+.18*(i%6)+2.04*t;
        pose.position.set(b.p.x+r*Math.cos(a),b.p.y+1.68+.21*(i%8)+.18*Math.sin(5*t)-1.37*t*t,b.p.z+r*Math.sin(a));
        pose.rotation.set(8*t+a,a+4*t,6*t+a);
        pose.scale.setScalar((1+.18*(i%4))*T.MathUtils.smoothstep(t,0,.12)*(1-T.MathUtils.smoothstep(t,.72,1)));
        pose.updateMatrix(); mesh.setMatrixAt(mesh.count++,pose.matrix);
      }
    }
    mesh.visible=mesh.count>0;
    if(mesh.visible) { mesh.instanceMatrix.needsUpdate=true; mesh.computeBoundingSphere(); }
    return dt;
  }
  // Geometry/material/instance disposal belongs to the world root.
  return {mesh,update,off};
}
