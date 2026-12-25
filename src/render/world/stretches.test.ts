import * as T from 'three';
import { it, vi } from 'vitest';
import { buildRiverValley } from '../../world';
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

it('matches every scalar forest draw and stem across 1500 frames',async()=>{
  const level=buildRiverValley();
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
  const root=level.spawns.player;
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
    const t=frame%300;
    const h=t<200?2:t<255?30:130;
    const z=Math.min(t,160)/6+[0,5,100,300,50][Math.floor(frame/300)];
    const jump=frame===470 ? 5 : frame===475 ? 300 : 0;
    camera.position.set(root.x+jump,root.y+h,root.z+z);
    camera.rotation.set(h>115?-.83:-.12,t<120?frame*.009:t<165?1:frame*.89,0,'YXZ');
    const view=t%74<5?camera.position:camera;
    const changed=old.grove.update(view);
    if(next.grove.update(view)!==changed) throw Error('reuse');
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
  kit.dispose();
},180000);
