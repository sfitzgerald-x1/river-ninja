import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contract';
import { shrineFog, shrineWeight } from './cemetery/fog';
import { WispTells } from '../vfx/wispTells';
import type { Batch } from '../vfx/ink';
import { buildJourney } from '../../world/ascent/journey';
import { cemetery, cemeteryPiece, cemeterySolids } from './cemetery';
import { Brush } from './cemetery/brush';

const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const down=new T.Vector3(0,-1,0);

describe('The Hollow Ronin — full-field memorials',()=>{
  it('does not match ordinary trunks on levels without the cemetery',()=>{
    const box={min:{x:20,y:52,z:500.25},max:{x:21.5,y:53.8,z:501.75}};
    expect(cemeterySolids([{id:1,tag:'trunk',material:'wood',box}])).toBeUndefined();
  });
  it('fades in at the last stairs and out past the rear pass and above the valley',()=>{
    const at=(z:number,x=41,y=55)=>shrineWeight({x,y,z});
    expect([at(454),at(500,6),at(501),at(544),at(500,84),at(500,6,72)]).toEqual([0,1,1,0,0,0]);
    expect(at(470)).toBeGreaterThan(at(461));
    expect(at(470)).toBeLessThan(at(480));
    expect(at(532)).toBeLessThan(at(524));
  });
  it('keeps pooled wash under the tells and protects live bodies, including full court diagonals',()=>{
    const level=buildJourney(1), terrain=new Heightfield(level.terrain), field=new T.Texture();
    // The winter tree requests its own banks even without any court solids.
    const decor=level.decor.filter(d=>d.tag!=='mourners-tree');
    expect(shrineFog({...level,solids:[],decor},terrain,field)).toBeUndefined();
    const events=new EventBus<GameEvents>();
    const fog=shrineFog(level,terrain,field,events)!;
    const {mesh}=fog, {guards,count}=mesh.material.uniforms;
    expect(mesh.renderOrder).toBeLessThan(0); // before lamps, wards and every warning batch
    expect(mesh.material).toMatchObject({transparent:true,depthWrite:false,depthTest:true});
    expect(mesh.material.blending).toBe(T.CustomBlending); // no foreground replay
    expect(mesh.geometry.instanceCount*mesh.geometry.index!.count/3).toBeLessThan(14000);
    const {anchor,shape}=mesh.geometry.attributes;
    // Only the courtyard banks ease over low steps and cover. Test the full
    // solid footprints, including the part of the plinth outside the arena.
    const {FIRST_COURT,LEDGES}=mesh.material.defines;
    const ledges:T.Vector4[]=mesh.material.uniforms.ledges.value;
    const boss=level.spawns.enemies.find(e=>e.boss==='hollowRonin')!;
    const court=level.forts.find(f=>f.bossSpawnId===boss.id)!.bounds;
    const low=level.solids.filter(({box:{min,max},tag})=>
      min.x>=court.min.x && max.x<=court.max.x && min.z>=court.min.z && max.z<=court.max.z &&
      (tag==='plinth' || tag==='ronin-stair' || tag==='ronin-terrace' ||
       tag==='grave' || (tag==='temple-wall' && max.y<53)));
    expect(low.filter(s=>s.tag==='ronin-stair')).toHaveLength(6);
    expect(low.filter(s=>s.tag==='ronin-terrace')).toHaveLength(3);
    expect(low.some(s=>s.tag==='plinth')).toBe(true);
    expect(low.filter(s=>s.tag==='grave')).toHaveLength(8);
    expect(LEDGES).toBe(low.length);
    for(const {box:{min,max}} of low) expect(ledges).toContainEqual(
      new T.Vector4((min.x+max.x)/2,(min.z+max.z)/2,(max.x-min.x)/2,(max.z-min.z)/2));
    let graves=0,stairs=0,inside=0;
    for(let i=0;i<anchor.count;i++) {
      const x=anchor.getX(i),z=anchor.getZ(i);
      expect(anchor.getY(i)).toBeCloseTo(terrain.height(x,z),4);
      expect(shape.getY(i)*1.1).toBeLessThan(1.8);
      expect(i>=Number(FIRST_COURT)).toBe(x>=court.min.x && z>=court.min.z);
      if(x<25) graves++;
      else if(z<489) stairs++;
      else if(x>30) inside++;
    }
    expect(Math.min(graves,stairs,inside)).toBeGreaterThan(0);
    const eye={x:31,y:55,z:490};
    fog.update({...eye,x:20},.1);
    expect(mesh.material.uniforms.edgeWeight.value).toBe(0);
    fog.update({...eye,x:25},.2);
    expect(mesh.material.uniforms.edgeWeight.value).toBeCloseTo(.5);
    const threats=[7.5,10,30,45].map(d=>({hp:1,pos:{x:31,y:52,z:490+d}}));
    fog.update(eye,1,[...threats,{pos:eye,hp:0},{pos:{...eye,z:130},hp:5}]);
    expect(mesh.visible).toBe(true);expect(count.value).toBe(threats.length);
    expect(mesh.material.uniforms.edgeWeight.value).toBe(1);
    expect(guards.value[2].toArray()).toEqual([0,-2,30,1.25]);
    const a={x:46,y:52,z:515}, b={...a,z:506.2};
    const strike={ownerId:20,kind:'wispStrike' as const,a,b,radius:1.5,halfWidth:.35,duration:1.15,startTime:1};
    events.emit('groundTell',strike);
    events.emit('groundTell',{ownerId:21,kind:'wispRise',a,radius:1,duration:1.2});
    events.emit('groundTell',{ownerId:22,kind:'cutWedge',a,radius:2.6,duration:.6});
    events.emit('teleport',{actorId:22,from:a,to:b,phase:'vanish',duration:.3});
    fog.update(eye,1.1,threats);
    expect(count.value).toBe(threats.length+10);
    const lane:T.Vector4[]=guards.value.slice(threats.length,threats.length+7);
    for(let z=b.z;z<=a.z;z+=.1)
      expect(lane.some(p=>Math.hypot(p.z+eye.z-z,.35)<p.w)).toBe(true);
    fog.update(eye,2,Array(guards.value.length+1).fill(threats[0]));
    expect(mesh.visible).toBe(false);
    fog.update(eye,3.2);expect(mesh.visible).toBe(true);expect(count.value).toBe(0);
    fog.off();events.emit('groundTell',{...strike,startTime:3.2});
    fog.update(eye,3.3);expect(count.value).toBe(0);
    fog.update({...eye,z:19},4);expect(mesh.visible).toBe(false);
    mesh.geometry.dispose();mesh.material.dispose();field.dispose();
  },30000);
  describe('warning clearance lifetime',()=>{
    const a={x:46,y:52,z:515}, b={...a,z:506.2}, eye={x:31,y:55,z:490};
    const charge={kind:'wispStrike',ownerId:20,tellId:3,a,b,duration:1.15,startTime:10} as const;
    const cut={kind:'cutWedge',ownerId:22,a,duration:.6} as const;
    const portal={actorId:22,from:a,to:b,phase:'vanish',duration:.3} as const;
    let level:ReturnType<typeof buildJourney>;
    function replay(cleanup:(fn:()=>void)=>void,eventTime?:()=>number) {
      level??=buildJourney(1);
      const events=new EventBus<GameEvents>(), field=new T.Texture();
      const fog=shrineFog(level,new Heightfield(level.terrain),field,events,eventTime)!;
      const {mesh}=fog;
      cleanup(()=>{fog.off();mesh.geometry.dispose();mesh.material.dispose();field.dispose();});
      function at(t:number) {
        fog.update(eye,t);
        return mesh.visible ? mesh.material.uniforms.count.value : 'overflow';
      }
      expect(at(10)).toBe(0);
      const radii=()=>mesh.material.uniforms.guards.value.slice(0,mesh.material.uniforms.count.value).map((g:T.Vector4)=>g.w);
      return {events,at,radii};
    }
    const rise={kind:'wispRise',ownerId:20,tellId:3,a,startTime:10,duration:1.2,radius:1} as const;
    for(const {label,tell,cancel,next,expected} of [
      {label:'100 ms render gap after a cancelled charge',tell:charge,cancel:10.1,next:10.2,expected:7},
      {label:'rise at its natural cap (11.34 s)',tell:rise,cancel:11.15,next:11.34-10/60,expected:1},
      {label:'uncancelled rise',tell:rise,cancel:undefined,next:11.25,expected:1},
    ]) it(`follows real WispTells stamps: ${label}`,({onTestFinished})=>{
      let eventTime=10, stamps=0;
      const {events,at}=replay(onTestFinished,()=>eventTime);
      const vfx=new WispTells();
      const batch={add(){stamps++;}} as unknown as Batch;
      events.on('groundTell',e=>vfx.start(e,eventTime));
      events.on('groundTellCancel',e=>vfx.cancel(e.ownerId,e.tellId,eventTime));
      events.emit('groundTell',tell);
      expect(at(10.09)).toBe(expected);
      vfx.draw(10.09,batch);
      if(cancel!==undefined) {
        eventTime=cancel;
        events.emit('groundTellCancel',{ownerId:tell.ownerId,tellId:tell.tellId});
      }
      let lastStamp=-1,lastGuard=-1;
      for(let frame=0;frame<24;frame++) {
        const t=next+frame/60;
        const count=at(t);
        stamps=0;
        vfx.draw(t,batch);
        if(tell===rise && cancel!==undefined && frame===10) {
          expect(t).toBe(11.34);
          expect(stamps).toBe(45);
        }
        if(stamps) {
          lastStamp=frame;
          expect(count,`${stamps} stamps at ${t}`).toBe(expected);
        }
        if(count) lastGuard=frame;
      }
      expect(lastStamp).toBeGreaterThan(0);
      expect(lastGuard-lastStamp).toBeLessThanOrEqual(1);
    },30000);
    it('releases the whole cancelled charge after the 250 ms wisp fade, not sibling tells',({onTestFinished})=>{
      const {events,at,radii}=replay(onTestFinished);
      events.emit('groundTell',charge);
      events.emit('groundTell',{...charge,kind:'wispRise',tellId:4});
      events.emit('groundTell',{...charge,kind:'wispRise',ownerId:21});
      expect(at(10.1)).toBe(9);
      const full=radii();
      events.emit('groundTellCancel',{ownerId:20,tellId:3});
      // Without a step clock both renderers fall back to the previous frame (10.1).
      expect(at(10.116)).toBe(9);
      events.emit('groundTellCancel',{ownerId:20,tellId:3}); // cannot restart the fade
      expect(at(10.349)).toBe(9);
      expect(radii()).toEqual(full);
      expect(at(10.351)).toBe(2);
    },30000);
    it('caps a late rise cancellation at the natural end of its fade',({onTestFinished})=>{
      const {events,at}=replay(onTestFinished);
      events.emit('groundTell',{kind:'wispRise',ownerId:20,tellId:3,a,startTime:10,duration:1});
      expect(at(10.95)).toBe(1);
      events.emit('groundTellCancel',{ownerId:20,tellId:3});
      expect(at(11.139)).toBe(1);
      expect(at(11.141)).toBe(0);
    },30000);
    it('clears the cancelled portal and its own cut immediately, including default portal zero',({onTestFinished})=>{
      const {events,at}=replay(onTestFinished);
      events.emit('teleport',portal);
      events.emit('groundTell',{...cut,portalId:0});
      events.emit('teleport',{...portal,portalId:1});
      events.emit('groundTell',{...cut,portalId:1});
      events.emit('groundTell',{...cut,ownerId:23});
      expect(at(10.1)).toBe(5);
      events.emit('teleportCancelled',{actorId:22,pos:b,reason:'blocked'});
      expect(at(10.1)).toBe(3);
      events.emit('teleportCancelled',{actorId:22,pos:b,reason:'feint',portalId:1});
      expect(at(10.1)).toBe(1);
    },30000);
    for(const reset of ['playerRespawn','runStart','runEnd'] as const)
      it(`clears marks and overflow on ${reset} with a forward clock`,({onTestFinished})=>{
        const {events,at}=replay(onTestFinished);
        for(let i=0;i<50;i++) events.emit('groundTell',{...cut,ownerId:i});
        expect(at(10.1)).toBe('overflow');
        if(reset==='playerRespawn') events.emit(reset,{pos:b});
        else if(reset==='runStart') events.emit(reset,{at:1});
        else events.emit(reset,{rank:null,result:{time:10,kills:0,bosses:0,completed:false,at:1}});
        expect(at(10.11)).toBe(0);
        events.emit('teleport',portal);
        expect(at(10.12)).toBe(1);
      },30000);
  });
  for(const seed of [1,2,3,42]) it(`seats every visible foot and top on Journey ${seed}`,()=>{
    const level=buildJourney(seed),field=new Heightfield(level.terrain);
    const pieces=cemeterySolids(level.solids)!;
    const count=(tag:string)=>Array.from(pieces).filter(s=>s.tag===tag).length;
    expect(['haka','cemetery-lantern','jizo','trunk'].map(count)).toEqual([79,17,14,3]);
    expect(count('cemetery-wall')).toBe(level.solids.filter(s=>s.tag==='cemetery-wall').length);
    const brush=new Brush(field);
    let grave=0,probes=0,worst=-Infinity;
    for(const s of pieces) {
      cemeteryPiece(brush,s,grave);
      if(s.tag==='haka') grave++;
      const geometry=brush.finish(),mesh=new T.Mesh(geometry,material);
      const {min,max}=s.box,w=max.x-min.x,d=max.z-min.z;
      const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
      // Trace the actual cap, then the lowest surface of the foot. On a
      // trunk, include the column top under the non-colliding crown.
      const samples=[[x,z]];
      if(s.tag==='cemetery-wall') {
        for(let j=.5;j<Math.max(w,d);j++) samples.push([w>d?min.x+j:x,d>w?min.z+j:z]);
      } else if(s.tag==='haka') {
        for(const a of [-.46,.46]) for(const b of [-.46,.46]) samples.push([x+a*w,z+b*d]);
      }
      for(const [u,v] of samples) {
        const ray=new T.Raycaster(new T.Vector3(u,max.y+15,v),down);
        const hits=ray.intersectObject(mesh);
        const cap=hits.find(hit=>Math.abs(hit.point.y-max.y)<.001);
        expect(cap,`${s.tag} ${s.id} at (${u}, ${v}) lacks its solid top`).toBeDefined();
        const gap=hits.at(-1)!.point.y-field.height(u,v);
        expect(gap,`${s.tag} ${s.id} at (${u}, ${v}) foot`).toBeLessThan(-.05);
        worst=Math.max(worst,gap);
        probes++;
      }
      geometry.dispose();
    }
    const {markers,floor,lamps}=cemetery(pieces,field);
    const triangles=(markers.index!.count+floor.index!.count+lamps.geometry.index!.count)/3;
    // No more geometry than the approved full-field visual study.
    expect(triangles).toBeLessThanOrEqual(66293);
    for(const g of [markers,floor]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeLessThanOrEqual(26.45);
      expect(g.boundingBox!.min.x).toBeGreaterThanOrEqual(-13.5);
      expect(g.boundingBox!.max.z).toBeLessThanOrEqual(522);
      expect(g.boundingBox!.min.z).toBeGreaterThanOrEqual(481);
      g.dispose();
    }
    lamps.geometry.dispose();lamps.material.dispose();
    console.log(`Journey ${seed}: ${pieces.size} solids, ${probes} top/foot rays, least burial ${(-worst).toFixed(3)} m, ${triangles} triangles`);
  },60000);
});
