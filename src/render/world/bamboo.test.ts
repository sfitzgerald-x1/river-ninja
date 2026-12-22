import * as T from 'three';
import {expect, it} from 'vitest';
import type {CharacterView} from '../../core/contract';
import {box3} from '../../core/math';
import {makeTestLevel} from '../../core/testLevel';
import {buildJourney} from '../../world';
import {jz} from '../../world/stretch';
import {Sight} from '../ink/sight';
import {Grove} from './grove';
import {CaneField, CaneSpring} from './bamboo';
import {Range} from './range';
import {Stem, StemBatches} from './stems';

function body(x:number,z:number,speed:number):CharacterView {
  return { id:1,kind:'ninja',pos:{x,y:0,z},vel:{x:0,y:0,z:speed},yaw:0,anim:'run',animTime:0,
    animProgress:0,comboIndex:0,charge:0,grounded:true,wallNormal:null,climbDir:null,height:1.7,
    hp:50,maxHp:50,invulnerable:false,hitFlash:0,awareness:'alert',hidden:false,aim:null,targetId:null };
}
function cane(x=0,z=0,field?:CaneField) {
  const stem = new Stem({id:1,tag:'trunk',material:'bamboo',shape:'cylinder',box:box3(x-.09,-.6,z-.09,x+.09,5.78,z+.09)});
  const crown = new T.Matrix4().setPosition(x,0,z);
  return {stem,crown, spring:field ? field.add(stem,crown,x,z) : new CaneSpring(stem,crown)};
}

it.each([30,60,120])('lags a passing body at %i Hz and settles without crossing rest', hz => {
  function pass(speed:number) {
    const left=cane(-.1), right=cane(.1), actors=[body(0,0,speed)];
    let peak=0, peakTime=0, lastMoving=0;
    for(let i=-hz;i<=2*hz;i++) {
      const z=actors[0].pos.z=speed*i/hz;
      left.spring.update(actors,1/hz); right.spring.update(actors,1/hz);
      const shaft=right.stem.transform.elements;
      expect(left.stem.transform.elements[4]).toBeCloseTo(-shaft[4],7);
      const node=new T.Vector3(0,4.1,0).applyMatrix4(right.crown);
      const tip=new T.Vector3(0,8,0).applyMatrix4(right.crown);
      expect(node.x-.1).toBeCloseTo(shaft[4]*.465544,6);
      expect(Math.hypot(tip.x-.1-shaft[4],tip.z-shaft[6])).toBeLessThan(.008);
      expect(tip.x-.1).toBeGreaterThanOrEqual(-1e-8);
      const travel=Math.hypot(tip.x-.1,tip.z);
      if(z<=-1) expect(travel).toBeLessThan(.016);
      if(travel>peak) { peak=travel; peakTime=i/hz; }
      if(travel>.02*peak) lastMoving=i/hz;
    }
    expect(peakTime).toBeGreaterThan(.035);
    expect(peakTime).toBeLessThan(.17);
    expect(lastMoving-1.48/speed).toBeLessThan(.25);
    expect(right.spring.update([],1/hz)).toBe(false);
    expect(right.crown.equals(new T.Matrix4().setPosition(.1,0,0))).toBe(true);
    expect(right.stem.transform.elements[4]).toBe(0);
    return peak;
  }
  const walk=pass(2), sprint=pass(6.5);
  expect(sprint).toBeGreaterThan(.31);
  expect(sprint).toBeLessThan(.37);
  expect(sprint-walk).toBeGreaterThan(.05);
  expect(sprint-walk).toBeLessThan(.12);
});

it('returns monotonically to rest when a sustained load is removed',()=>{
  const {spring,crown}=cane(), actors=[body(-.1,0,6.5)];
  for(let i=0;i<60;i++) spring.update(actors,1/60);
  const tip=()=>new T.Vector3(0,8,0).applyMatrix4(crown).x;
  const peak=tip();
  let previous=peak;
  for(let i=1;i<=60;i++) {
    spring.update([],1/60);
    const x=tip();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(previous);
    if (i>=19) expect(x).toBeLessThan(.02*peak);
    previous=x;
  }
  expect(previous).toBe(0);
});

it.each([-1,1])('never crosses rest after a three-frame opposing handoff (side %i)', side => {
  const {spring,stem,crown} = cane();
  const a=body(-side*.2,0,6.5), b={...body(side*.1,.31,-6.5),id:2};
  for(let i=-16;i<=10;i++) {
    a.pos.z=i*6.5/60;
    spring.update([a],1/60);
  }
  for(let i=0;i<3;i++) {
    a.pos.z+=6.5/60;
    b.pos.z=.31-i*6.5/60;
    spring.update([a,b],1/60);
  }
  // The driver disappears under load. The previous driver has also left.
  a.pos.z+=6.5/60;
  b.presence=0;
  const offset=()=>[side*stem.transform.elements[4],side*new T.Vector3(0,8,0).applyMatrix4(crown).x];
  let last=offset();
  expect(last[0]).toBeCloseTo(.027,3);
  for(let i=0;i<60;i++) {
    spring.update([a,b],1/60);
    const next=offset();
    for(let k=0;k<2;k++) {
      expect(next[k]).toBeGreaterThanOrEqual(0);
      expect(next[k]).toBeLessThanOrEqual(last[k]);
    }
    last=next;
  }
  expect(last.every(v=>v===0)).toBe(true);
});

it('pins soil and smoothly distributes the shoulder load into the leader and its shadow',()=>{
  const {stem,spring,crown}=cane();
  const runner=body(-.1,0,6.5);
  const batch=new StemBatches([stem],new T.MeshBasicMaterial(),new T.Vector3(0,1,0));
  const [near,,shadow]=batch.meshes;
  const {position,uv}=near.geometry.attributes;
  expect(shadow.geometry.attributes.uv).toBe(uv);
  expect(shadow.geometry.attributes.position).toBe(position);
  const used=new Set(Array.from(shadow.geometry.index!.array,i=>Math.round(position.getY(i)*100)));
  const rings: {ring:number; y:number; weight:number}[]=[];
  for(let i=0;i<position.count;i++) {
    if(i>0 && position.getY(i)===position.getY(i-1)) continue;
    rings.push({y:uv.getX(i),weight:uv.getY(i),ring:Math.round(position.getY(i)*100)});
  }
  expect(rings[0].weight).toBe(0);
  expect(rings[1].weight).toBe(0);
  const fork=rings.findIndex(q=>q.ring===51);
  const caster=rings.filter(r=>used.has(r.ring));
  expect(caster.map(r=>r.ring)).toEqual([0,10,25,45,51,100]);
  expect(caster[0].weight).toBe(0);
  expect(caster[1].weight).toBe(0);
  // Bound the shadow error even under a full metre of sway. The shoulder
  // interpolates between retained nodes; the last span has the leader slope.
  for(const r of rings.slice(2,fork+1)) {
    const j=caster.findIndex(node=>node.y>=r.y),a=caster[j-1],b=caster[j];
    const w=T.MathUtils.lerp(a.weight,b.weight,(r.y-a.y)/(b.y-a.y));
    expect(Math.abs(w-r.weight)).toBeLessThan(.009);
  }
  for(let i=-16;i<=0;i++) {
    runner.pos.z=i*6.5/60;
    spring.update([runner],1/60);
  }
  const bend=stem.transform.elements[4];
  expect(rings.find(q=>q.ring===25)!.weight*bend).toBeGreaterThan(.03);
  for(let i=0;i<60;i++) spring.update([runner],1/60);
  const angle=(slope:number)=>Math.atan(slope/.85)*180/Math.PI;
  const segments=rings.slice(2,fork+1).map((r,i)=>angle(stem.transform.elements[4]*
    (r.weight-rings[i+1].weight)/(r.y-rings[i+1].y)));
  for(let i=1;i<segments.length;i++) expect(Math.abs(segments[i]-segments[i-1])).toBeLessThan(.3);
  expect(segments.at(-1)).toBeCloseTo(angle(crown.elements[4]),4);
  expect(segments.at(-2)).toBeCloseTo(angle(crown.elements[4]),4);
  const a=caster[3],b=caster[4];
  expect((b.weight-a.weight)/(b.y-a.y)*stem.transform.elements[4]).toBeCloseTo(crown.elements[4],6);
  for(const mesh of batch.meshes) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});

it('resolves multiple actors by proximity and ignores bodies outside the live stem', () => {
  const {spring,stem} = cane();
  const other = {...body(-.55,0,0),id:2}, nearest = body(.06,0,0);
  const outside = [body(1.51,0,7), {...body(.1,0,7),hp:0}, {...body(.1,0,7),presence:0},body(0,0,7)];
  outside[3].pos.y=10;
  expect(spring.update(outside,1/60)).toBe(false);
  for(let i=0;i<32;i++) spring.update([other,nearest],1/60);
  const idle = stem.transform.elements[4];
  expect(idle).toBeCloseTo(-.19,3);
  nearest.vel.z=7;
  for(let i=0;i<32;i++) spring.update([nearest,other],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(idle-.22);
  expect(spring.update([],0)).toBe(false);
});

it.each([-1,1])('holds side %i through a 4 cm sprint correction until clear of the deadband', side => {
  const {spring,stem} = cane();
  const runner = body(-side*.02,-1.3,6.5);
  const bend = () => side*stem.transform.elements[4];
  for (let i=0; i<12; i++) {
    spring.update([runner],1/60);
    runner.pos.z += 6.5/60;
  }
  expect(bend()).toBeGreaterThan(.19);
  runner.pos.x = side*.02;
  for (let i=0; i<4; i++) {
    spring.update([runner],1/60);
    runner.pos.z += 6.5/60;
    expect(bend()).toBeGreaterThan(.19);
  }
  // The threshold is a distance, not a cross product scaled by speed.
  runner.pos.x = side*.099;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(bend()).toBeGreaterThan(.26);
  runner.pos.x = side*.101;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(bend()).toBeLessThan(-.1);
});

it('retains the live driver across a 2 mm lead change, but transfers at 10 cm', () => {
  const {spring,stem} = cane();
  const left = body(-.35,0,6.5), right = {...body(.351,0,6.5),id:2};
  for (let i=0; i<12; i++) spring.update([left,right],1/60);
  expect(stem.transform.elements[4]).toBeGreaterThan(.3);
  // Fresh views in reversed order: retain by id, not reference or slot.
  for (const x of [.349,.251]) {
    right.pos.x = x;
    for (let i=0; i<12; i++) spring.update([{...right},{...left}],1/60);
    expect(stem.transform.elements[4]).toBeGreaterThan(.3);
  }
  right.pos.x = .25;
  for (let i=0; i<12; i++) spring.update([left,right],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(-.15);
});

it.each(['dead','absent','vanished','distant'])('forgets the side immediately when the driver is %s', reason => {
  const {spring,stem} = cane();
  const runner = body(-.02,0,6.5);
  for (let i=0; i<12; i++) spring.update([runner],1/60);
  const lost = body(reason==='distant' ? -1.5 : -.02,0,6.5);
  if (reason==='dead') lost.hp = 0;
  if (reason==='vanished') lost.presence = 0;
  const before = stem.transform.elements[4];
  spring.update(reason==='absent' ? [] : [lost],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(before);
  runner.pos.x = .02;
  for (let i=0; i<8; i++) spring.update([runner],1/60);
  expect(stem.transform.elements[4]).toBeLessThan(-.15);
});

it('matches exhaustive shaft and crown transforms through driver changes, rustle, pause and range exit',()=>{
  const field=new CaneField(), reference=new Range<CaneSpring>(130), eye=new T.Vector3();
  const rows=[-64.01,-4,-.02,0,.02,1.479,3.99,4,64,320].map(x=>{
    const ref=cane(x);
    reference.add(ref.spring,x,0);
    return {ref,...cane(x,0,field)};
  });
  const a=body(-.03,-4,6.5), b={...body(.03,4,-6.5),id:2};
  for (let i=0; i<300; i++) {
    // Cross on a cell seam, hold still, vanish and re-enter from the other side.
    a.pos.z=i<74 ? (i-37)*6.5/60 : 0;
    b.pos.z=-a.pos.z;
    if (i===74) a.vel.z=b.vel.z=0;
    if (i===120) a.hp=0;
    if (i===123) b.presence=0;
    if (i===125) { a.hp=5; a.pos.x=4; a.vel.z=7; }
    if (i===128) a.pos.y=10;
    if (i===131) { a.pos.y=0; a.pos.x=-64.03; }
    if (i===145) { eye.x=320; a.pos.x=320.1; }
    if (i===153) eye.x=0;
    if (i===165) eye.x=320;
    if (i===220) eye.x=0;
    if (i===129 || i===149 || i===157) for (const row of rows) {
      row.ref.spring.rustle(eye,.45); row.spring.rustle(eye,.45);
    }
    const actors=i>=160 ? [] : i%2 ? [{...a},{...b}] : [{...b},{...a}];
    const dt=i===152 ? 0 : 1/60, simDt=i>=130 && i<138 ? 0 : dt;
    reference.pick(eye);
    let changed=false;
    if (dt>0) for (let j=0; j<reference.count; j++) {
      if (reference.nearby[j].update(actors,dt,simDt)) changed=true;
    }
    expect(field.update(eye,actors,dt,simDt)).toBe(changed);
    for (const {ref,stem,crown} of rows) {
      expect(stem.transform.equals(ref.stem.transform) && crown.equals(ref.crown),`frame ${i}, x=${ref.spring.x}`).toBe(true);
    }
  }
  expect(rows.every(({spring})=>!spring.queued)).toBe(true);
});

it('visits only local candidates for 74 views and sleeps once the last load settles',()=>{
  const field=new CaneField(), eye=new T.Vector3();
  let checks=0,steps=0;
  for (let i=0; i<1560; i++) {
    const x=(i%40-20)*2, z=(Math.floor(i/40)-19)*2;
    const {spring}=cane(x,z,field);
    const offer=spring.offer, step=spring.step;
    spring.offer=function(a){checks++;offer.call(this,a);};
    spring.step=function(dt,simDt){steps++;return step.call(this,dt,simDt);};
  }
  const actors=Array.from({length:74},(_,i)=>({...body(i*5+.1,0,6.5),id:i}));
  expect(field.update(eye,actors,1/60)).toBe(true);
  expect(checks).toBeLessThan(200); // originally 1,560 × 74 = 115,440
  expect(steps).toBe(12);
  for (let i=0;i<60;i++) field.update(eye,[],1/60);
  checks=steps=0;
  expect(field.update(eye,[],1/60)).toBe(false);
  expect([checks,steps]).toEqual([0,0]);
});

it('keeps a snow-loaded tip visible when the dry crown misses the frustum',()=>{
  // Two canes in one stand. Start with both near, then move the first
  // out of near range so the snowy second cane compacts into slot zero.
  const level=makeTestLevel();
  level.solids=[]; level.zones=[]; level.paths=[];
  level.backdrop.snow={line:47,full:61};
  level.decor=[1,57].map((p,i)=>({id:i,kind:'bamboo',pos:{x:p,y:67,z:p},
    yaw:0,scale:1,seed:0,tag:'cane',leg:i===0?1:4}));
  const grove=new Grove(level);
  grove.update(new T.Vector3(29,67,29));
  const mesh=grove.meshes.find(m=>m.name.endsWith('-near') && m.geometry.hasAttribute('loadedTip'))!;
  expect(mesh.count).toBe(2);
  const matrix=new T.Matrix4();
  mesh.getMatrixAt(1,matrix);
  const dry=mesh.geometry.boundingSphere!.clone();
  dry.radius=mesh.geometry.userData.dryRadius;
  dry.applyMatrix4(matrix);

  // Aim along the most exposed tip's radius. Put the far clip plane
  // halfway from that tip to the dry sphere, without a world-space pose.
  const tips=mesh.geometry.attributes.loadedTip, p=new T.Vector3(), tip=new T.Vector3();
  let gap=-Infinity;
  for(let i=0;i<tips.count;i++) {
    p.fromBufferAttribute(tips,i).applyMatrix4(matrix);
    const distance=dry.distanceToPoint(p);
    if(distance>gap) { gap=distance; tip.copy(p); }
  }
  expect(gap).toBeGreaterThan(0);
  const camera=new T.PerspectiveCamera(60,16/9,.1,30+gap/2);
  camera.position.copy(tip).addScaledVector(tip.clone().sub(dry.center).normalize(),30);
  camera.lookAt(dry.center);
  grove.update(camera);
  expect(mesh.count).toBe(1);
  expect(mesh.instanceColor!.getZ(0)).toBe(1);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  expect(frustum.containsPoint(tip)).toBe(true);
  expect(frustum.intersectsSphere(dry)).toBe(false);
  expect(frustum.intersectsObject(mesh)).toBe(true);
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();}
});

it.each([1,42])('keeps every loaded tip inside its compacted Journey batch on seed %i', seed=>{
  const level=buildJourney(seed), grove=new Grove(level);
  expect(grove.fade.horizon).toBe(285);
  const crowns=grove.meshes.filter(m=>m.geometry.hasAttribute('loadedTip'));
  const point=new T.Vector3(),matrix=new T.Matrix4(),eye=new T.Vector3();
  const checked=new Set<string>();
  let excess=-Infinity;
  const end=jz(880,level);
  // Keep the same sample spacing through the inserted strips, including the last pose.
  for(let z=520;z<end+40;z+=40) for(let x=-60;x<=60;x+=40) {
    grove.update(eye.set(x,68,Math.min(z,end)));
    for(const mesh of crowns) {
      const tips=mesh.geometry.attributes.loadedTip;
      for(let i=0;i<mesh.count;i++) {
        if(!mesh.instanceColor!.getZ(i)) continue;
        mesh.getMatrixAt(i,matrix);
        const e=matrix.elements;
        checked.add(`${mesh.name}:${e[12]}:${e[13]}:${e[14]}`);
        for(let j=0;j<tips.count;j++) {
          point.fromBufferAttribute(tips,j).applyMatrix4(matrix);
          excess=Math.max(excess,mesh.boundingSphere!.distanceToPoint(point));
        }
      }
    }
  }
  // Every snowy placement must have been packed and tested in both LODs.
  expect(checked.size).toBeGreaterThan(0);
  expect(checked.size).toBe(2*grove.stems.filter(s=>s.frost).length);
  expect(excess).toBeLessThanOrEqual(0);
  for(const m of grove.meshes) {m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();}
});

it('pins warm crowns and near shafts to pre-#356 and the reduced far index in a mixed stand', async () => {
  const level=makeTestLevel();
  level.solids=[]; level.zones=[]; level.paths=[];
  level.backdrop.snow={line:47,full:61};
  level.decor=[.443,1,1].map((scale,i)=>({id:i,kind:'bamboo',pos:{x:i+1,y:6,z:1},yaw:.51,scale,seed:i,tag:'cane',leg:i===2?4:1}));
  const sight=new Sight(), grove=new Grove(level,undefined,undefined,undefined,undefined,sight);
  const batches=new StemBatches(grove.stems,new T.MeshBasicMaterial(),new T.Vector3(1,1,0),sight);
  // Captured on 20661ab4 with the same fixture. Include every dry vertex
  // stream, indices and first two placements; absent far tint meant zero.
  // Only the distant shaft's index changed: 8 sides and six profile rings.
  const shafts=['8729606e2f501e8cdaaf4b430a7c7cdaa955c53acb7dcda3e11b4abf322b71c5',
    '2705f3cd301b374e5b9de2f891424acae6390353df881ad03492222281eb9a8e'];
  const crowns=['e27dcbaf8aeae1da63c4a74983019b3194ec9e72ee8daebb8bb9c6a4c68b7fe6',
    '505a907c7bac9b8dd6cafe2a5ddd1b6ca4b69837f4b30e1299948c23e925b360'];
  for(const [i,z] of [2,72].entries()) {
    const eye=new T.Vector3(0,7,z);
    grove.update(eye); batches.update(eye);
    for(const mesh of [grove.meshes[i],batches.meshes[i]]) {
      expect(mesh.count).toBe(3);
      const a=mesh.geometry.attributes, bytes:number[]=[];
      for(const attr of [a.position,a.color,a.uv,a.normal,a.fanWash,mesh.geometry.index]) {
        if(attr) bytes.push(...new Uint8Array(attr.array.buffer,attr.array.byteOffset,attr.array.byteLength));
      }
      for(const attr of [mesh.instanceMatrix,mesh.instanceColor!]) {
        const data=attr.array.subarray(0,2*attr.itemSize);
        bytes.push(...new Uint8Array(data.buffer,data.byteOffset,data.byteLength));
      }
      const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
      const hex=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      expect(hex,mesh.name).toBe(mesh===grove.meshes[i]?crowns[i]:shafts[i]);
    }
  }
  sight.dispose();
  for(const mesh of [...batches.meshes,...grove.meshes]) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});

it('loads only leg-four bamboo without splitting the distance batches', () => {
  const level = makeTestLevel();
  level.solids=[]; level.zones=[]; level.paths=[];
  level.backdrop.snow={line:47,full:61};
  level.decor=([3,4] as const).map((leg,i)=>({id:i,kind:'bamboo',pos:{x:i+1,y:67,z:1},yaw:0,scale:1,seed:i,tag:'cane',leg}));
  const grove=new Grove(level);
  const batches=new StemBatches(grove.stems,new T.MeshBasicMaterial(),new T.Vector3(1,1,0));
  expect(grove.stems.map(s=>s.frost)).toEqual([false,true]);
  expect(grove.meshes.map(m=>m.name)).toEqual(['bamboo-3-near','bamboo-3-far','bamboo-horizon']);
  for(const [i,z] of [2,72].entries()) {
    const eye=new T.Vector3(0,68,z);
    grove.update(eye); batches.update(eye);
    const crown=grove.meshes[i], shaft=batches.meshes[i];
    for(const mesh of [crown,shaft]) {
      expect(mesh.count).toBe(2);
      for(let j=0;j<2;j++) {
        const x=mesh.instanceMatrix.getComponent(j,12);
        expect(mesh.instanceColor!.getZ(j)).toBe(x>1.5?1:0);
      }
    }
    const {loadedTip,loadedWash,position,color}=crown.geometry.attributes;
    expect(loadedTip.count).toBe(position.count);
    expect(loadedWash.count).toBe(color.count);
    let bowed=0,white=0;
    for(let j=0;j<position.count;j++) {
      if(position.getY(j)>loadedTip.getY(j)+.3) bowed++;
      if(loadedWash.getZ(j)>.7 && color.getZ(j)<.4) white++;
    }
    expect(bowed).toBeGreaterThan(0);
    expect(white).toBeGreaterThan(0);
  }
  for(const mesh of [...batches.meshes,...grove.meshes]) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});

it('updates decor-only shaft, crown and caster on a fixed camera without introducing solids', () => {
  const level = makeTestLevel(); level.solids=[]; level.zones=[];
  level.decor=[{id:2,kind:'bamboo',pos:{x:0,y:0,z:0},yaw:.13,scale:1,seed:425,tag:'cane'}];
  const grove=new Grove(level), eye=new T.Vector3(0,1,3);
  const batches=new StemBatches(grove.stems,new T.MeshBasicMaterial(),new T.Vector3(1,1,0));
  expect(level.solids).toHaveLength(0); expect(grove.stems).toHaveLength(1);
  const [near,,shadow]=batches.meshes;
  const rest=grove.stems[0].transform.clone();
  expect(rest.elements[0]).toBeCloseTo(.17);
  grove.update(eye); batches.update(eye);
  expect(grove.update(eye,1/60)).toBe(false);
  const actors=[body(0,0,7)];
  for(let i=0;i<6;i++) if(grove.update(eye,1/60,actors)) batches.update(eye);
  const bend=near.instanceMatrix.getComponent(0,4);
  expect(bend).toBeGreaterThan(.22);
  expect(shadow.instanceMatrix.array).toEqual(near.instanceMatrix.array);
  expect(shadow.customDepthMaterial).toBeDefined();
  const m=new T.Matrix4(); grove.meshes[0].getMatrixAt(0,m);
  expect(new T.Vector3(0,4.1,0).applyMatrix4(m).x).toBeCloseTo(.465544*bend,5);
  for(let i=0;i<120;i++) grove.update(eye,1/60);
  expect(grove.stems[0].transform.equals(rest)).toBe(true);
  for (const mesh of [...batches.meshes,...grove.meshes]) {
    mesh.dispose(); mesh.geometry.dispose(); (mesh.material as T.Material).dispose(); mesh.customDepthMaterial?.dispose();
  }
});
