import * as T from 'three';
import { pocOverlay } from '../../core/canvas';
import type { BarredGate, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createStage } from '../../core/three';
import { InkPost } from '../../render/ink';
import { InkWorldRenderer } from '../../render/world';
import { Forms } from '../../render/world/forms';
import { inkField, washMaterial } from '../../render/world/pigment';

// A cutaway test street, not the playable fortress. Keep the static kit
// identical with &bare so the timing delta is solely Level.barredGates.
const looks=['portcullis','doors','drawbridge','barricade'] as const;
const street=[16.5,5.5,-5.5,-16.5];
const floor=68;
const dark='#22222c',cedar='#762f24',brass='#d89e52',tile='#424d59';
const lamp=new T.SphereGeometry(.5,10,6), rock=new T.DodecahedronGeometry(.5);
class Arcade extends Forms {
  build() {
    for(const [i,x] of street.entries()) {
      this.origin.set(x,floor,0);
      const r=i===3?2.5:2;
      for(const s of [-1,1]) {
        const dx=s*(r+.24), mid=s*(r+5.5)/2;
        this.box('#65717c',mid,2.99,0,5.5-r,6,2.02);
        for(let j=0;j<5;j++) for(let k=0;k<3;k++) {
          const step=(5.5-r)/3;
          this.box((j+k)%3===1?'#656d74':'#4c5962',s*(r+(k+.5)*step),.35+j*.7,-1.02,step-.022,.678,.22+.027*Math.sin(k+j));
        }
        this.box('#c5bdb0',mid,4.64,-1.01,5.5-r,2.22,.108);
        this.capBox(tile,mid,3.52,-1.1,5.5-r,.17,.34);
        this.capBox(tile,mid,6.02,0,5.5-r,.29,2.73);
        this.box(cedar,dx,2.5,-1,.47,5.02,.56);
        this.box(brass,dx-s*.2,2.4,-1.31,.044,4.88,.035);
        for(const y of [.31,4.45,4.83]) this.box(dark,dx,y,-1,.53,.28,.71);
        for(let n=0;n<3;n++) this.box(cedar,dx,4.76+n*.22,-1,.72+n*.33,.21,.87+n*.31);
        this.box('#93211a',s*4.42,4.08,-1.21,1.17,3.78,.056);
        this.box(dark,s*4.42,5.88,-1.25,1.52,.105,.13);
        for(const a of [-1,1]) this.box(brass,s*4.42+a*.48,4.07,-1.26,.021,3.68,.026);
        this.box(brass,s*4.42,4.86,-1.26,.57,.57,.025,.785);
        this.box('#912622',s*4.42,4.86,-1.29,.32,.32,.025,.785);
        const lx=s*(r+.75);
        this.box(dark,lx,4.64,-1.88,.056,1.32,.056);
        this.add(lamp,'#ffac52',lx,3.87,-1.88,.59,.85,.59);
        for(let j=-2;j<=2;j++) this.box(j%2?cedar:dark,lx,3.87+j*.18,-1.88,.48,.047,.5);
        for(let k=0;k<12;k++) this.add(rock,'#485460',s*(r+.27+k*.22),.09,-1.3-.4*Math.sin(k*15),.56,.34,.43,k);
      }
      this.box(cedar,0,5.32,0,2*r+.94,.65,2.36);
      this.box(dark,0,5.1,-1.23,2*r+1.2,.19,.29);
      this.box(brass,0,5.24,-1.4,2*r+1.24,.047,.063);
      if(i) this.box('#aaa8a1',0,6.8,0,6.8,2.63,2.22);
      for(let j=-8;j<=8;j++) if(i!==0 || Math.abs(j)>2) this.box(cedar,j*.397,6.9,-1.22,.136,2.46,.19);
      if(!i) {
        // Clear both sides of the gallery door on the same court event.
        for(const s of [-1,1]) this.box('#aaa8a1',s*2.2,6.8,0,2.4,2.63,2.22);
        for(const s of [-1,1]) this.box(cedar,s*1.1,7,-1.42,.22,3.08,.52);
      }
      this.roof(8.48,8.91,4.35,1.84,brass);
      this.roof(5.51,8.27,4.8,1.14,brass,true);
      if(i===2) this.capBox('#69717a',0,-.25,-2.0,4,.50,4);
      this.origin.set(x,floor,13);
      this.box('#898e93',0,2.33,0,11.02,4.76,1.3);
      this.roof(4.86,11,2.67,1.14,brass);
      for(let j=-3;j<=3;j++) this.box(cedar,j*1.6,2.32,-.73,.21,4.78,.28);
    }
    return this;
  }
}

const params=new URLSearchParams(location.search);
const controller=new AbortController(), {signal}=controller;
const stage=createStage(document.body,signal), {scene,camera,renderer}=stage;
const level=makeTestLevel(), world=new InkWorldRenderer(), post=new InkPost(), bus=new EventBus<GameEvents>();
level.solids=[]; level.forts=[]; level.decor=[]; level.rivers=[]; level.zones=[];
level.terrain=terrainFromFn(-48,-46,.5,193,159,(x,z)=>floor+(z>0||z< -4?0:-Math.max(0,Math.min(2,4-Math.abs(x+5.5)))));
level.backdrop.snow={line:48,full:60}; level.backdrop.fog=.013;
level.paths=street.map((x,i)=>({id:`street${i}`,width:4,surface:'stone',main:true,
  points:[{x,y:floor,z:-34},{x,y:floor,z:11}]}));
const gates:BarredGate[]=street.map((x,i)=>{
  const w=i===3?2.5:2;
  return {id:i+1,look:looks[i],bar:[box3(x-w,68,0,x+w,73,.4)],court:box3(x-5,67.5,-12,x+5,71,0),groups:[11+i]};
});
gates.push({...gates[0],id:5,look:'doors',bar:[box3(15.5,73.52,-1.85,17.5,76.52,-1.44)]});
if(!params.has('bare')) level.barredGates=gates;
let time=0, last=0, paused=false, stand=0, far=false;
world.init(level,scene,renderer,bus,()=>time);
const field=inkField(level.backdrop.seed), ink=washMaterial(field,level.backdrop);
const arcade=new Arcade(true).build().mesh(ink);
arcade.receiveShadow=arcade.castShadow=true; scene.add(arcade);
stage.onResize((w,h,dpr)=>post.setSize(w,h,dpr));
const help=pocOverlay('Palace · the barred courts',[
  '1 grille · 2 doors · 3 drawbridge · 4 barricade',
  'Q all · W toggle 20 m approach · H hide help',
  'F clear courts · Space pause · R reset · E restore',
], 'left',signal);
if(params.has('clean')) help.classList.add('hidden');
function pose(index:number) {
  stand=index;
  const x=street[index-1]??0;
  camera.fov=index?(index===1?54:49):53;
  camera.position.set(index?x+(far?0:2.35):0, index===3&&!far?72.35:69.75,index?(far?-20:-9.7):-26);
  camera.lookAt(x,index===3&&!far?69.98:index===1?72.15:71.27,0);
  camera.updateProjectionMatrix();
}
function open(restored=false) {
  for(const {id,bar:[{min,max}]} of gates) bus.emit('barredGate',{gateId:id,restored,liftIn:1.2,
    pos:{x:(min.x+max.x)/2,y:(min.y+max.y)/2,z:(min.z+max.z)/2}});
}
pose(Number(params.get('stand'))||0);
window.addEventListener('keydown',e=>{
  if(e.repeat) return;
  switch(e.code) {
    case 'Digit1':case 'Digit2':case 'Digit3':case 'Digit4': pose(Number(e.code.slice(-1))); break;
    case 'KeyQ': pose(0); break;
    case 'KeyW': far=!far; pose(stand); break;
    case 'KeyF': open(); paused=false; break;
    case 'KeyR': bus.emit('runStart',{at:time}); paused=false; break;
    case 'KeyE': open(true); break;
    case 'Space': paused=!paused; break;
  }
},{signal});
renderer.setAnimationLoop(ms=>{
  const dt=paused||!last?0:Math.min(.1,(ms-last)*.001);
  last=ms; time+=dt;
  world.update(camera,time,dt,[]);
  post.render(renderer,scene,camera,time);
});
if(import.meta.hot) import.meta.hot.dispose(()=>{
  renderer.setAnimationLoop(null);controller.abort();bus.clear();
  arcade.removeFromParent();arcade.geometry.dispose();ink.dispose();field.dispose();
  world.dispose();post.dispose();renderer.dispose();
});
