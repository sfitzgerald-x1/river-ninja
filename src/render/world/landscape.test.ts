import * as T from 'three';
import { expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld, solidOverlaps } from '../../core/physics';
import { walkStudy } from '../../poc/world-art/walk';
import { terrainFromFn, Heightfield } from '../../core/terrain';
import { Forms } from './forms';
import { buildRiverValley } from '../../world';
import { mountains, mist, surveyDensity, surveyFog } from './sky';
import { makeTestLevel } from '../../core/testLevel';
import { vineRoutes, vines } from './vines';

it('supports the entire physics shoulder of the jumpable 1.16 m outcrop in the walking study',()=>{
  const level=walkStudy(false), physics=new PhysicsWorld(level);
  const rock=level.solids.find(s=>s.tag==='outcrop')!, {min,max}=rock.box;
  const f=new Forms(); f.solid(rock);
  const mesh=f.mesh(new T.MeshBasicMaterial()), ray=new T.Raycaster(new T.Vector3(), new T.Vector3(0,-1,0));
  for(const u of [.001,.12,.23,.5,.77,.88,.999]) for(const v of [.001,.12,.23,.5,.77,.88,.999]) {
    const x=min.x+u*(max.x-min.x), z=min.z+v*(max.z-min.z);
    const support=physics.raycast(ray.ray.origin.set(x,max.y+1,z),{x,y:min.y,z});
    expect(support?.solid).toBe(rock);
    expect(ray.intersectObject(mesh)[0]?.point.y).toBeCloseTo(support!.point.y,5);
  }
  mesh.geometry.dispose(); mesh.material.dispose();
});

it('chips the four bank corners below foot level and anchors root and fern sprays in the soil',()=>{
  const level=walkStudy(false), field=new Heightfield(level.terrain);
  const f=new Forms();
  for(const rock of level.solids.filter(s=>s.tag==='outcrop'||s.tag==='rock')) {
    const {min,max}=rock.box;
    f.solid(rock);
    const g=f.geometry(), p=g.attributes.position;
    for(const x of [min.x,max.x]) for(const z of [min.z,max.z]) {
      let recessed=false;
      for(let i=0;i<p.count;i++) {
        const dx=(p.getX(i)-x)*(x===min.x ? 1:-1), dz=(p.getZ(i)-z)*(z===min.z ? 1:-1);
        if(dx>.01 && dx<.04 && dz>.01 && dz<.04 && p.getY(i)<max.y-.1) recessed=true;
      }
      expect(recessed).toBe(true);
    }
    f.moss(rock,field);
    const detail=f.geometry(), {position:q,color}=detail.attributes;
    let root=false,fern=false;
    for(let i=0;i<q.count;i++) {
      const y=q.getY(i)-field.height(q.getX(i),q.getZ(i));
      if(y<0 && Math.round(color.getW(i)*255)===3) root=true;
      if(y>.2 && y<.52 && Math.round(color.getW(i)*255)===10) fern=true;
    }
    expect(root && fern).toBe(true);
    g.dispose();detail.dispose();
  }
});

it.each(['runnable','grab'])('keeps both %s planes flush and selects the cliff bedding wash',tag=>{
  for(const [w,d] of [[9,1.2],[1.2,9]]) {
    const f=new Forms();
    f.solid({id:10,box:box3(0,-.6,0,w,3.2,d),material:'rock',tag});
    const g=f.geometry(), {position:p,color:c}=g.attributes;
    expect(p.count).toBe(8);
    for(let i=0;i<p.count;i++) {
      expect(Math.round(c.getW(i)*255)).toBe(11);
      expect(Math.abs(p.getX(i)-w/2)).toBeCloseTo(w/2,5);
      expect(Math.abs(p.getZ(i)-d/2)).toBeCloseTo(d/2,5);
      expect(Math.abs(p.getY(i)-1.3)).toBeCloseTo(1.9,5);
    }
    g.dispose();
  }
});

it.each(['rock','cliff','cut-wall'])('gives %s a fractured, patinated crown without a box cap', tag=>{
  const f=new Forms();
  f.solid({id:10,box:box3(0,-.6,0,3,3.2,2),material:'rock',tag});
  const g=f.geometry(), {position:p,color:c}=g.attributes;
  const rim=new Set<number>();
  for(let i=0;i<p.count;i++) {
    expect(Math.round(c.getW(i)*255)).toBe(9);
    if(Math.abs(p.getY(i)-3.2)<.001 && p.getZ(i)<.01) rim.add(Math.round(p.getZ(i)*1000));
  }
  expect(rim.size).toBeGreaterThan(3);
  g.dispose();
});

it('keeps shoulder moss off the landing centre and off pond stones',()=>{
  const f=new Forms(), rock={id:77,tag:'rock',box:box3(-1,0,-1,1,2,1),material:'rock' as const};
  f.moss(rock);
  const g=f.geometry(), p=g.attributes.position;
  expect(p.count).toBeGreaterThan(40);
  for(let i=0;i<p.count;i++) {
    const outside=Math.max(Math.abs(p.getX(i)),Math.abs(p.getZ(i)));
    expect(outside).toBeGreaterThan(.76); expect(outside).toBeLessThan(1.53);
    expect(p.getY(i)).toBeLessThan(2.38);
  }
  f.moss({...rock,group:2003});
  const pond=f.geometry(); expect(pond.attributes.position.count).toBe(0);
  pond.dispose(); g.dispose();
});

it('breaks the slot rim into shards without losing any landing, seam or kick contact',()=>{
  // From the bend into the narrow slot: both axes, a 5 cm overlap and a short last step.
  const level=makeTestLevel();
  level.terrain=terrainFromFn(20,60,2,20,20,()=>30);
  level.solids=[box3(27,33.39,74.42,31.05,39.8,76.92),box3(36,33.6,78,39.7,42,82.05),
    box3(36,34,82,39.7,42.4,86.05),box3(36,34.4,86,39.7,42.8,88)].map((box,id)=>
    ({box,id:id+1,group:9101,material:'rock',tag:'runnable'}));
  const physics=new PhysicsWorld(level), f=new Forms();
  for(const s of level.solids) {f.solid(s);f.moss(s);}
  const mesh=f.mesh(new T.MeshBasicMaterial()), {position:p,color:c}=mesh.geometry.attributes;
  const chips=new Set<number>(), crest:number[]=[];
  for(let i=0;i<p.count;i++) {
    expect(Math.round(c.getW(i)*255)).toBe(14);
    if(p.getY(i)!==42) continue;
    const end=p.getZ(i)<78.001 || p.getZ(i)>82.049;
    const side=p.getX(i)<36.001 || p.getX(i)>39.699;
    if(!side) chips.add(c.getX(i));
    if(side || end) crest.push(c.getZ(i));
    if(side && end) expect(c.getY(i)).toBe(0); // no ink fault pinned to a square corner
  }
  expect(chips.size).toBeGreaterThan(6);
  // Both sides of the painted crown transition must occur at the same
  // physical height; a uniform cap would trace the collider all over again.
  expect(Math.min(...crest)).toBeLessThan(.4);
  expect(Math.max(...crest)).toBeGreaterThan(.6);
  const ray=new T.Raycaster(), to=new T.Vector3();
  let worst=0;
  function probe(x:number,y:number,z:number,dx:number,dy:number,dz:number) {
    ray.ray.origin.set(x,y,z);ray.ray.direction.set(dx,dy,dz);
    const hit=physics.raycast(ray.ray.origin,ray.ray.at(12,to));
    const visible=ray.intersectObject(mesh)[0];
    if(!hit?.solid || !visible) throw Error(`gap at ${x},${y},${z}`);
    worst=Math.max(worst,visible.point.distanceTo(hit.point));
  }
  const samples=[.0001,.002,.01,.025,.05,.17,.27,.4,.5,.69,.81,.95,.975,.99,.998,.9999];
  for(const {box:{min,max}} of level.solids) for(const u of samples) for(const v of samples) {
    const x=min.x+u*(max.x-min.x), z=min.z+v*(max.z-min.z), y=min.y+v*(max.y-min.y);
    probe(x,44,z,0,-1,0);
    const along=min.z+u*(max.z-min.z);
    probe(min.x-1,y,along,1,0,0);probe(max.x+1,y,along,-1,0,0);
    // Above the previous landing, aim at the exposed riser itself.
    // Below it, start outside the complete run rather than inside stone.
    const exposed=min.z===82 && y>42 || min.z===86 && y>42.4;
    probe(x,y,exposed ? min.z-.2 : min.z<78 ? 73 : 77,0,0,1);
    probe(x,y,min.z<78 ? 77 : 89,0,0,-1);
  }
  expect(worst).toBeLessThan(.00001);
  mesh.geometry.dispose();mesh.material.dispose();
});

it('beds talus splinters with the parent stone, not on the kick wall or in the air',()=>{
  const field=new Heightfield(terrainFromFn(-2,-2,1,5,5,(x,z)=>.23*x-.1*z));
  for(let seed=1;seed<=12;seed++) {
    const forms=new Forms();
    forms.decor({kind:'rock',tag:'talus',id:seed,seed,yaw:seed,scale:.38,pos:{x:0,y:0,z:0}},field);
    const g=forms.geometry(), p=g.attributes.position;
    expect(p.count).toBeGreaterThan(80);
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i);
      expect(Math.hypot(x,z)).toBeLessThan(.43);
      expect(p.getY(i)-field.height(x,z)).toBeLessThan(.136);
    }
    g.dispose();
  }
});

it('layers three receding folds beyond the closed Journey gate without touching the other ridges',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-150,-460,2,151,676,()=>0);
  level.bounds=box3(-150,-40,-460,150,160,890);
  level.solids=[{id:1,material:'wood',tag:'gatehouse',group:1300,box:box3(57,16,-435,67,21,-433)}];
  const before=mountains(level);
  level.solids.push({id:2,material:'stone',tag:'plinth',leg:4,box:box3(0,70,800,1,71,801)});
  const after=mountains(level);
  expect(after.length).toBe(before.length);
  const peaks=[0,0,0];
  for(const [k,belt] of after.entries()) {
    const p=belt.geometry.attributes.position, q=before[k].geometry.attributes.position;
    if(k>0) expect(p.count).toBe(q.count);
    for(let i=0;i<q.count;i++) if(p.getX(i)!==q.getX(i)||p.getY(i)!==q.getY(i)||p.getZ(i)!==q.getZ(i))
      throw Error('changed an existing belt');
    for(let i=q.count;i<p.count;i++) {
      const setback=level.terrain.originZ-p.getZ(i);
      if(!(setback>0)) throw Error('ridge crossed the playable boundary');
      if(Math.abs(p.getX(i)-66)>35) continue;
      const band=setback<30 ? 0 : setback<75 ? 1 : 2;
      peaks[band]=Math.max(peaks[band],p.getY(i));
    }
  }
  expect(peaks[0]).toBeGreaterThan(60);
  expect(peaks[1]).toBeGreaterThan(peaks[0]);
  expect(peaks[2]).toBeGreaterThan(peaks[1]);
  for(const mesh of [...before,...after]) { mesh.geometry.dispose();mesh.material.dispose(); }
});

it('recesses only the distant peaks behind the marked drop and keeps the mist outside play',()=>{
  const level=makeTestLevel(), field=new T.Texture();
  level.decor=[];level.rivers=[];level.zones=[];
  const before=mountains(level), z=level.bounds.max.z;
  level.zones.push({kind:'killVolume',id:1,tag:'hilltop edge',box:box3(-62,12,z-7,62,64,z+2)});
  const after=mountains(level), clouds=mist(level,field), m=new T.Matrix4();
  let changed=0;
  after.forEach((belt,k)=>{
    const p=belt.geometry.attributes.position, q=before[k].geometry.attributes.position;
    for(let i=0;i<p.count;i++) if(p.getY(i)!==q.getY(i)) {
      if(p.getZ(i)<=z || p.getY(i)>q.getY(i)) throw Error('displaced a peak outside the pass');
      changed++;
    }
  });
  expect(changed).toBeGreaterThan(0);
  expect(clouds.count).toBeGreaterThan(0);
  for(let i=0;i<clouds.count;i++) {
    clouds.getMatrixAt(i,m);
    expect(m.elements[14]-m.elements[10]).toBeGreaterThan(z);
  }
  for(const mesh of [...before,...after,clouds]) { mesh.geometry.dispose();mesh.material.dispose(); }
  clouds.dispose();field.dispose();
});

it('marks only the lit forest glass for distance fading',()=>{
  for(const tag of ['forest-lantern-lit','forest-lantern-dark','ronin','ordinary']) {
    const f=new Forms();
    f.decor({id:1,kind:'stoneLantern',tag,pos:{x:0,y:0,z:0},scale:1,seed:3,yaw:0});
    const g=f.geometry(), {position,color}=g.attributes;
    let panes=0, lamps=0;
    for(let i=0;i<position.count;i++) {
      const finish=Math.round(color.getW(i)*255);
      if(finish===5) lamps++;
      if(finish!==64) continue;
      panes++;
      expect(Math.abs(position.getY(i)-1.59)).toBeCloseTo(.265);
      expect(Math.abs(position.getX(i))).toBeCloseTo(.205);
      expect(Math.abs(position.getZ(i))).toBeCloseTo(.205);
    }
    // Eight welded corners per pane.
    expect(panes).toBe(tag==='forest-lantern-lit'?8:0);
    expect(lamps).toBe(tag==='ronin'||tag==='ordinary'?8:0);
    g.dispose();
  }
});

it('keeps lantern light on actual panes, never floating a glow above an empty clearing',()=>{
  const level=makeTestLevel(), field=new T.Texture();
  const pos={x:-13,y:17,z:52}, radius=6;
  const before=mist(level,field);
  level.hunts=[{id:1,bounds:[pos,{...pos,x:3},{...pos,z:20}],trails:[],glades:[{pos,radius}]}];
  const after=mist(level,field);
  expect(after.count).toBe(before.count);
  expect(after.instanceMatrix.array).toEqual(before.instanceMatrix.array);
  expect(after.instanceColor!.array).toEqual(before.instanceColor!.array);
  expect(after.material.depthTest).toBe(true);
  expect(after.material.depthWrite).toBe(false);
  for(const cloud of [before,after]) { cloud.geometry.dispose();cloud.material.dispose();cloud.dispose(); }
  field.dispose();
});

it('backs both Journey summit shoulders with the existing belt beyond the playable field',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-150,-460,2,151,676,()=>0);
  level.bounds=box3(-150,-40,-460,150,160,890);
  const before=mountains(level);
  level.decor.push({id:1000,seed:1,kind:'blossom',tag:'snow-sakura',leg:4,pos:{x:-3,y:69,z:773},yaw:0,scale:1});
  const after=mountains(level), peaks=[0,0];
  expect(after.length).toBe(before.length);
  after.forEach((belt,k)=>{
    const p=belt.geometry.attributes.position,q=before[k].geometry.attributes.position;
    expect(p.count).toBe(q.count);
    for(let i=0;i<p.count;i++) if(p.getY(i)!==q.getY(i)) {
      if(k!==0 || p.getZ(i)<=level.bounds.max.z) throw Error('changed a ridge outside the summit backdrop');
      const side=p.getX(i)>0 ? 1 : 0;
      peaks[side]=Math.max(peaks[side],p.getY(i));
    }
  });
  expect(Math.min(...peaks)).toBeGreaterThan(110);
  for(const mesh of [...before,...after]) { mesh.geometry.dispose();mesh.material.dispose(); }
});

it('drapes the ends of run walls, never the central banner or landing',()=>{
  for(const alongX of [true,false]) {
    const w=alongX ? 4 : .7, d=alongX ? .7 : 4;
    const forms=new Forms();
    forms.moss({id:135,material:'rock',tag:'runnable',box:box3(-w,0,-d,w,4,d)});
    const g=forms.geometry(), p=g.attributes.position;
    const draped=new Set<number>();
    for(let i=0;i<p.count;i++) {
      const along=alongX?p.getX(i):p.getZ(i);
      expect(Math.abs(along)).toBeGreaterThan(1);
      if(p.getY(i)<3) draped.add(Math.sign(along));
    }
    expect(draped.size).toBe(2);
    g.dispose();
  }
});

it('keeps playable boulder tops flush, including the four collision corners', () => {
  const mat = new T.MeshBasicMaterial();
  for (const [w,h,d] of [[2,2.4,3],[1.5,.5,1.5],[11,1.85,.8]]) {
    const f = new Forms();
    f.solid({ id:89, box:box3(0,0,0,w,h,d), material:'rock', tag:'rock' });
    const mesh = f.mesh(mat), ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0,-1,0));
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i)).toBeGreaterThanOrEqual(-.1);
      expect(pos.getX(i)).toBeLessThanOrEqual(w+.1);
      expect(pos.getZ(i)).toBeGreaterThanOrEqual(-.1);
      expect(pos.getZ(i)).toBeLessThanOrEqual(d+.1);
    }
    for (const x of [.001,.123,.5,.999]) for (const z of [.001,.26,.5,.999]) {
      ray.ray.origin.set(x*w,h+1,z*d);
      expect(ray.intersectObject(mesh)[0].distance).toBeCloseTo(1,5);
    }
    mesh.geometry.dispose();
  }
  mat.dispose();
});

it.each([90,93])('keeps rock %i within 4 cm at every face, including corner approaches', id => {
  const f=new Forms(), box=box3(-1,-.6,-1.5,1,1.8,1.5);
  f.solid({id,box,material:'rock',tag:'rock'});
  const material=new T.MeshBasicMaterial(), mesh=f.mesh(material), ray=new T.Raycaster();
  for (const sign of [-1,1]) for (const axis of ['x','z'] as const) {
    const along=axis==='x'?'z':'x';
    const face=box.max[axis]*sign;
    ray.ray.direction.set(0,0,0)[axis]=-sign;
    for (let i=0;i<=16;i++) for (let j=0;j<=10;j++) {
      ray.ray.origin[axis]=face+sign;
      ray.ray.origin[along]=box.max[along]*(i/8-1);
      ray.ray.origin.y=.005+j*.179;
      const hit=ray.intersectObject(mesh)[0];
      expect(Math.abs(hit.distance-1)).toBeLessThan(.04);
    }
  }
  mesh.geometry.dispose(); material.dispose();
});

it('caps spalls at ankle height throughout physics-clear player footprints beside vault rock 93', () => {
  const rock={id:93,box:box3(-1.5,-.6,-1.5,1.5,1.1,1.5),material:'rock' as const,tag:'rock'};
  const field=new Heightfield(terrainFromFn(-6,-6,1,13,13,(x,z)=>x*.09-z*.1));
  const f=new Forms(); f.scree(rock,field);
  const g=f.geometry(), p=g.attributes.position;
  let samples=0;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i),ground=field.height(x,z);
    const dx=Math.abs(x)>1.5?Math.sign(x)*.35:0, dz=Math.abs(z)>1.5?Math.sign(z)*.35:0;
    const feet=box3(x+dx-.35,ground,z+dz-.35,x+dx+.35,ground+1.8,z+dz+.35);
    if(solidOverlaps(rock,feet)) continue;
    samples++;
    expect(p.getY(i)-ground).toBeLessThan(.15);
  }
  expect(samples).toBeGreaterThan(50);
  g.dispose();
});

it('keeps loose stones below 14 cm on valley hillsides, including the reported 2618 footprint', () => {
  const level=buildRiverValley(), field=new Heightfield(level.terrain), f=new Forms();
  const rocks=level.decor.filter(d=>d.kind==='rock');
  // Also replay the old position when level revisions move or renumber that decor.
  rocks.push({kind:'rock', id:2618, seed:20731942, yaw:.246, scale:2.424, pos:{x:166.319,y:55.308,z:-246.359}});
  for(const d of rocks) f.decor(d,field);
  const g=f.geometry(), p=g.attributes.position, index=g.index!;
  let highest=0;
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3(), center=new T.Vector3();
  for(let i=0;i<index.count;i+=3) {
    a.fromBufferAttribute(p,index.getX(i)); b.fromBufferAttribute(p,index.getX(i+1)); c.fromBufferAttribute(p,index.getX(i+2));
    for(const v of [a,b,c,center.copy(a).add(b).add(c).divideScalar(3)]) highest=Math.max(highest,v.y-field.height(v.x,v.z));
  }
  expect(highest).toBeGreaterThan(.01);
  expect(highest).toBeLessThan(.14);
  g.dispose();
});

it('buries the outer shard at the gorge vault on the original valley grade',()=>{
  const level=buildRiverValley(), field=new Heightfield(level.terrain);
  const rock=level.solids.find(s=>s.tag==='rock' && s.box.min.x===-21 && Math.abs(s.box.min.z-169.6)<.01)!;
  const f=new Forms(); f.scree(rock,field);
  const g=f.geometry(), p=g.attributes.position;
  let worst=-Infinity, checked=0;
  for(const x of [rock.box.min.x,rock.box.max.x]) for(const z of [rock.box.min.z,rock.box.max.z]) {
    const y=field.height(x,z);
    if(y>rock.box.max.y-.2 || y<rock.box.min.y-.12) continue;
    const base=(checked++*4+3)*34;
    const offsets=Array.from({length:34},(_,j)=>p.getY(base+j)-field.height(p.getX(base+j),p.getZ(base+j)));
    worst=Math.max(worst,Math.min(...offsets));
  }
  expect(checked).toBeGreaterThan(0);
  expect(worst).toBeLessThan(-.118);
  g.dispose();
});

it.each(['rock','outcrop'])('embeds each %s corner shard on its own downhill footprint',tag=>{
  const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.48*x-.27*z+.05*x*z));
  const f=new Forms();
  f.scree({id:160,box:box3(-1,-2,-1,1,2,1),material:'rock',tag},field);
  const g=f.geometry(), p=g.attributes.position;
  // Four fans of four loose, 34-vertex shale pieces precede the side chips.
  // Check each piece independently: a buried neighbour can mask a floater.
  expect(p.count).toBeGreaterThanOrEqual(16*34);
  for(let j=0;j<16;j++) {
    const offsets=Array.from({length:34},(_,k)=>{
      const i=j*34+k;
      return p.getY(i)-field.height(p.getX(i),p.getZ(i));
    });
    expect(Math.min(...offsets),`shard ${j}`).toBeLessThan(-.05);
    expect(Math.max(...offsets)).toBeGreaterThan(.035);
    expect(Math.max(...offsets)).toBeLessThanOrEqual(.13501);
  }
  g.dispose();
});

it('embeds each piece of scree in sloped terrain', () => {
  const terrain = new Heightfield(terrainFromFn(-8,-8,1,20,20,(x,z) => x*.34-z*.12));
  const f = new Forms();
  f.scree({ id:77, box:box3(-3,-4,-3,3,4,3), material:'rock', tag:'cliff' },terrain);
  const g = f.geometry(), p = g.attributes.position;
  expect(p.count).toBeGreaterThan(0);
  for (let i=0; i<p.count; i+=12) {
    const offsets = Array.from({length:12},(_,j) => p.getY(i+j) - terrain.height(p.getX(i+j),p.getZ(i+j)));
    expect(Math.min(...offsets)).toBeLessThan(0);
    expect(Math.max(...offsets)).toBeGreaterThan(0);
  }
  g.dispose();
});

it('routes thin vine solids as single winding lines, not timber, anchors or duplicate zones', () => {
  const solid = { id:31, material:'vine' as const, climbable:true, box:box3(0,0,0,3,7,.16) };
  const wall = { id:32, material:'stone' as const, box:box3(-1,-1,-2,4,8,0) };
  const zone = { id:33, kind:'climb' as const, tag:'vine', box:box3(-.1,0,-.1,3.1,7,.8) };
  const adjacent = { ...zone, id:34, box:box3(3,0,0,6,7,.8) };
  const only = vineRoutes([solid,wall], []);
  expect(only.hanging).toEqual([solid]);
  expect(only.walls).toEqual([wall]);
  expect(vineRoutes([solid,wall],[zone,adjacent]).hanging).toEqual([solid,adjacent]);
  const g = vines(only.hanging,only.walls);
  g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeGreaterThan(6.95);
  expect(g.boundingBox!.min.y).toBeLessThan(.05);
  const p = g.attributes.position, c = g.attributes.color;
  let leaves = 0;
  for (let i = 0; i < p.count; i++) if (c.getY(i) > c.getX(i) && p.getZ(i) > 0) leaves++;
  expect(leaves).toBeGreaterThan(150);
  expect(leaves).toBeLessThan(500);
  // At each height one narrow line of bark, not parallel hanging strands.
  const rows = Array.from({length:28},()=>[] as number[]);
  for(let i=0;i<p.count;i++) if(c.getX(i)>c.getY(i)) {
    rows[Math.max(0,Math.min(27,Math.floor(p.getY(i)*4)))].push(p.getX(i));
  }
  for(const row of rows) {
    expect(row.length).toBeGreaterThan(0);
    expect(Math.max(...row)-Math.min(...row)).toBeLessThan(.48);
  }
  const far = vines(only.hanging,only.walls,false);
  expect(far.index!.count).toBeLessThan(g.index!.count*.86);
  // Each distant point must be an actual near point, including both ends
  // of every strand and the tips of the leaves attached to it.
  const xyz = (a: T.BufferAttribute | T.InterleavedBufferAttribute, i: number) => `${a.getX(i)},${a.getY(i)},${a.getZ(i)}`;
  const nearPoints = new Set(Array.from({length:p.count}, (_,i) => xyz(p,i)));
  const q = far.attributes.position;
  expect(Array.from({length:q.count}, (_,i) => nearPoints.has(xyz(q,i))).every(Boolean)).toBe(true);
  far.dispose(); g.dispose();
});

it.each(['x','z'] as const)('anchors vine stems against either %s wall and reaches the bottom', axis => {
  for (const sign of [-1,1]) {
    const box = axis === 'x' ? box3(0,0,0,.8,15,3) : box3(0,0,0,3,15,.8);
    const wall = box3(-3,-1,-3,6,15,6);
    if (sign < 0) wall.max[axis] = 0; else wall.min[axis] = .8;
    const g = vines([{id:2,kind:'climb',tag:'vine',box}], [{id:4,box:wall,material:'rock'}]);
    g.computeBoundingBox();
    const {min,max} = g.boundingBox!;
    expect(min.y).toBeLessThan(.05);
    expect(max.y).toBeGreaterThan(14.95);
    const p = g.attributes.position;
    expect(axis === 'x' ? p.getX(0) : p.getZ(0)).toBeCloseTo(sign < 0 ? 0 : .8, 0);
    const center = g.boundingBox!.getCenter(new T.Vector3());
    expect((center[axis]-.4)*sign).toBeGreaterThan(0);
    g.dispose();
  }
});

it('respects viewer fog until reset, then restores gameplay density on descent', () => {
  const base = .00408, fog = new T.FogExp2('#fff', base), update = surveyFog(fog);
  fog.density = base*.12;
  update(560);
  update(150);
  expect(fog.density).toBe(base*.12);
  fog.density = base;
  update(560);
  expect(fog.density).toBe(surveyDensity(base,560));
  update(3);
  expect(fog.density).toBe(base);
});

it('thins survey mist without compounding it or affecting normal camera heights', () => {
  const base = .00408;
  expect(surveyDensity(base,560)).toBeCloseTo(base*.12,4);
  expect(surveyDensity(base,3,true)).toBe(base*.12);
  expect(surveyDensity(base,560,false)).toBe(base);
  for (const h of [-8,3,25,65]) expect(surveyDensity(base,h)).toBe(base);
  let last = base;
  for (let h=75; h<600; h++) {
    const next = surveyDensity(base,h);
    expect(next).toBeLessThanOrEqual(last);
    last = next;
  }
});
