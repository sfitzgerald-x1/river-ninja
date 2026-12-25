import * as T from 'three';
import { it, vi } from 'vitest';
import { buildJourney } from '../../world/ascent';
import { ascentJourneyDraft } from '../../world/relief.draft';
import { Heightfield } from '../../core/terrain';
import type { CharacterView } from '../../core/contract';
import { Grove } from './grove';
import { StemBatches } from './stems';
import { readForest } from './nature';
import { stubForestAssets } from './forestTestKit';
import { scalarView, scalarCards, scalarForest, scalarBark } from './stretches.testkit';

function compare(a:T.InstancedMesh[],b:T.InstancedMesh[],frame:number) {
  if(a.length!==b.length) throw Error('mesh count');
  for(let i=0;i<a.length;i++) {
    const m=a[i],n=b[i];
    if(m.name!==n.name || m.visible!==n.visible || !Object.is(m.count,n.count))
      throw Error(`frame ${frame} mesh ${i} ${m.name} counts ${m.count} vs ${n.count}`);
    for(const key of ['instanceMatrix','instanceColor'] as const) {
      const x=m[key],y=n[key];
      if(!x || !y) {
        if(x!==y) throw Error(key);
        continue;
      }
      for(let k=0;k<m.count*x.itemSize;k++) if(!Object.is(x.array[k],y.array[k]))
        throw Error(`frame ${frame} ${m.name} ${key}[${k}] ${x.array[k]} vs ${y.array[k]}`);
    }
  }
}

// The map he plays, along its own path, with him running through the canes: bent ones change between two pictures.
it('matches on the journey, from the first forest to the last, with him brushing through',async()=>{
  const level=buildJourney(1),ground=new Heightfield(level.terrain);
  const path:T.Vector3[]=[];
  for(const p of ascentJourneyDraft().paths) for(const [x,,z] of p.points) {
    const last=path.at(-1);
    if(!last || Math.hypot(last.x-x,last.z-z)<=60) path.push(new T.Vector3(x,0,z));
  }
  const lengths=path.map((p,i)=>i ? p.distanceTo(path[i-1]) : 0),whole=lengths.reduce((a,b)=>a+b,0);
  const along=(d:number,out:T.Vector3)=>{
    let i=1;
    while(i<path.length-1 && d>lengths[i]) d-=lengths[i++];
    return out.lerpVectors(path[i-1],path[i],Math.min(1,d/lengths[i]));
  };
  const runner=new T.Vector3(),before0=new T.Vector3();
  let bent=0;
  const sun=new T.Vector3().copy(level.backdrop.sunDir);
  function plant(scalar:boolean) {
    const grove=new Grove(level);
    const bark=new StemBatches(grove.stems,new T.MeshBasicMaterial(),sun);
    if(scalar) {
      grove['selectView']=scalarView;
      grove['selectCards']=scalarCards;
      bark.update=scalarBark;
    }
    return {grove,bark,meshes:[...grove.meshes,...bark.meshes]};
  }
  const old=plant(true),next=plant(false);
  const camera=new T.PerspectiveCamera(60,16/9,.1,800);
  const counts=[0,0,0,0,0,0,0,0],frames=[0,0,0,0];
  const kit=await (async()=>{
    await stubForestAssets();
    try { return await readForest(); } finally { vi.unstubAllGlobals(); }
  })();
  for(let frame=0;frame<1500;frame++) {
    if(frame===200) {
      for(const w of [old,next]) {
        w.meshes.push(...w.grove.install(kit));
        if(w.grove.crestMesh) w.meshes.push(w.grove.crestMesh);
      }
      old.grove['forest']!.update=scalarForest;
    }
    // 15 stretches of 100 pictures at 10 m/s, spread over the whole path; he weaves off it into the canes
    const leg=Math.floor(frame/100),k=frame%100;
    before0.copy(runner);
    along(leg*whole/15+k/6,runner);
    runner.x+=3*Math.sin(k/9); runner.z+=3*Math.cos(k/11);
    runner.y=ground.height(runner.x,runner.z);
    const turn=k<50?k*.012:k<65?.6:k*.7;
    camera.position.set(runner.x-6*Math.sin(turn),runner.y+(k===80?130:k>85?30:2.4),runner.z-6*Math.cos(turn));
    camera.rotation.set(k===80?-.83:-.12,turn+Math.PI,0,'YXZ');
    const him={id:1,kind:'player',pos:{x:runner.x,y:runner.y,z:runner.z},vel:{x:(runner.x-before0.x)*60,y:0,z:(runner.z-before0.z)*60},
      yaw:turn,height:1.8,radius:.35,hp:10,maxHp:10,anim:'run',animTime:k/60,grounded:true,targetId:null,telegraph:null} as unknown as CharacterView;
    const was=next.grove.canes.length?Array.from(next.grove.stems.filter(q=>q.bamboo).slice(0,4000),q=>q.transform.elements[4]):[];
    const changed=old.grove.update(camera,1/60,[him],1/60);
    if(next.grove.update(camera,1/60,[him],1/60)!==changed) throw Error('reuse');
    if(was.length && next.grove.stems.filter(q=>q.bamboo).slice(0,4000).some((q,n)=>q.transform.elements[4]!==was[n])) bent++;
    old.bark.update(camera.position);
    next.bark.update(camera.position);
    const a=old.grove.stems,b=next.grove.stems;
    if(a.length!==b.length) throw Error('stem count');
    for(let i=0;i<a.length;i++) {
      if(a[i].visible!==b[i].visible || a[i].detailed!==b[i].detailed)
        throw Error(`frame ${frame} stem ${i} visible ${a[i].visible} vs ${b[i].visible}, detailed ${a[i].detailed} vs ${b[i].detailed}`);
    }
    compare(old.meshes,next.meshes,frame);
    const ranges=(w:typeof old)=>[w.grove['visibleStems'],w.grove['crowns'],w.grove['forest']?.['entries'],w.bark['range']];
    const before=ranges(old),after=ranges(next);
    for(let i=0;i<4;i++) if(before[i] && (changed || i===3)) {
      counts[2*i]+=before[i]!.count;
      counts[2*i+1]+=after[i]!.singles;
      frames[i]++;
    }
  }
  console.log('view/cards/forest/bark per update',counts.map((n,i)=>Math.round(n/frames[i>>1])),frames);
  console.log(`canes bent in ${bent} pictures, ${next.grove.stems.length} stems, ${next.meshes.length} meshes`);
  if(bent<20) throw Error('nobody brushed a cane: nothing was tested');
  kit.dispose();
},600000);
