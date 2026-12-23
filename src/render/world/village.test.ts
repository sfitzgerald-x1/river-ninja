import { expect, it } from 'vitest';
import * as T from 'three';
import { box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { journeyStudy } from '../../poc/world-art/journey';
import { campfires } from './campfire';
import { masonry, stoneCrossing } from './collapsedBridge';
import { homes } from './hamlet';
import { Forms } from './forms';
import { Grove } from './grove';
import { paddies, plantRice, terraceWash } from './paddies';
import { runFaces, Village, villageSolid } from './village';

it('seats village stone lamps at grade, with the light in the chamber and snow on the shade',()=>{
  const level=journeyStudy(true);
  level.solids=[];
  level.decor=[{id:1,leg:4,kind:'stoneLantern',tag:'village-lamp',pos:{x:3,y:64,z:650},yaw:.4,scale:1,seed:7}];
  const material=new T.ShaderMaterial({defines:{FROST:1},side:T.DoubleSide});
  const village=new Village(level,material,[]),eye=new T.PerspectiveCamera(80,1,.01,250);
  eye.position.set(3,65.5,646);eye.lookAt(3,65,650);village.update(eye,0);
  expect(village.meshes.map(m=>m.name)).toEqual(['village-facades-4']);
  const [mesh]=village.meshes,transform=new T.Matrix4();
  mesh.getMatrixAt(0,transform);
  const {position,color}=mesh.geometry.attributes;
  const floor=new T.Box3(),rim=new T.Box3(),p=new T.Vector3();
  for(let i=0;i<position.count;i++) {
    p.fromBufferAttribute(position,i).applyMatrix4(transform);
    floor.expandByPoint(p);
    if(color.getW(i)*255>=16) rim.expandByPoint(p);
  }
  expect(floor.min.y).toBeCloseTo(64,4);
  expect(rim.max.y).toBeGreaterThan(66);
  const post=new T.Raycaster(new T.Vector3(3,64.75,649),new T.Vector3(0,0,1));
  expect(post.intersectObject(mesh,false)[0].distance).toBeCloseTo(.78,2);
  expect(village.lights[0].position.y).toBeCloseTo(65.59,4);
  mesh.geometry.dispose();mesh.dispose();material.dispose();
});

it('draws one shale shell per pass wall and packs deck-relative chalk with its visible instance',()=>{
  const level=journeyStudy(false),material=new T.ShaderMaterial({side:T.DoubleSide});
  const wall=box3(15.6,43,428,16.8,63,471);
  level.solids=[{id:1,leg:3,material:'rock',tag:'runnable',box:box3(24,43.633,406.3,44,47.867,408.4)},
    {id:2,leg:3,material:'stone',tag:'runnable',box:wall},
    {id:3,leg:3,material:'rock',tag:'run-rock',box:box3(15.6,43,428,16.8,63,471)}];
  level.decor=[{id:1,leg:3,kind:'routeMarker',tag:'banner',pos:{x:15.55,y:51.6,z:433},yaw:-1.57,scale:1,seed:1},
    {id:2,leg:3,kind:'routeMarker',tag:'banner',pos:{x:27,y:44.882,z:406.25},yaw:3.14,scale:1,seed:2}];
  expect(level.solids.every(villageSolid)).toBe(true);
  expect(runFaces(level.solids)).toHaveLength(2);
  const village=new Village(level,material,[]),eye=new T.PerspectiveCamera(90,1,.01,250);
  const face=village.meshes.find(m=>m.name==='village-run-rock')!;
  const transform=new T.Matrix4();
  for(const z of [390,428,390]) {
    eye.position.set(14,52,z);eye.lookAt(14,52,z+10);village.update(eye,0);
    expect(face.count).toBe(z===390?2:1);
    for(let i=0;i<face.count;i++) {
      face.getMatrixAt(i,transform);
      const kick=transform.elements[14]>420;
      expect(transform.elements[13]+face.instanceColor!.getZ(i)).toBeCloseTo(kick?51.6:44.882,4);
      expect(face.instanceColor!.getY(i)).toBe(0); // not a ghost prop
    }
    const ray=new T.Raycaster(new T.Vector3(14,51.6,434),new T.Vector3(1,0,0));
    expect(ray.intersectObject(face,false)[0].point.x).toBeCloseTo(15.6,4);
  }
  for(const mesh of village.meshes) { mesh.geometry.dispose();mesh.dispose(); }
  material.dispose();
});

it('keeps both winter gorge strokes at banner height even when the wall bases differ',()=>{
  const level=journeyStudy(false),material=new T.ShaderMaterial({side:T.DoubleSide});
  level.solids=[{id:1,leg:4,material:'rock',tag:'run-rock',box:box3(51.8,69.5,764,53,86.5,816)},
    {id:2,leg:4,material:'rock',tag:'run-rock',box:box3(57,68,776,58.2,86.5,816)}];
  level.decor=[{id:1,leg:3,kind:'routeMarker',tag:'banner',pos:{x:53.05,y:81,z:779},yaw:1.57,scale:1,seed:1},
    {id:2,leg:4,kind:'routeMarker',tag:'banner',pos:{x:53.05,y:78.6,z:779},yaw:1.57,scale:1,seed:2},
    {id:3,leg:4,kind:'routeMarker',tag:'banner',pos:{x:56.95,y:78.6,z:793},yaw:-1.57,scale:1,seed:3}];
  const village=new Village(level,material,[]),eye=new T.PerspectiveCamera(80,1,.01,250);
  eye.position.set(55,80,766);eye.lookAt(55,79,790);village.update(eye,0);
  const face=village.meshes.find(m=>m.name==='village-run-rock')!;
  expect(face.count).toBe(2);
  const matrix=new T.Matrix4();
  for(let i=0;i<face.count;i++) {
    face.getMatrixAt(i,matrix);
    expect(matrix.elements[13]+face.instanceColor!.getZ(i)).toBeCloseTo(78.6,4);
  }
  for(const m of village.meshes) { m.geometry.dispose();m.dispose(); }
  material.dispose();
});

it('turns both snapped rope ends into the gap without changing post height or deck width',()=>{
  const level=journeyStudy(false),material=new T.ShaderMaterial({side:T.DoubleSide});
  level.decor=[];
  level.solids=[{id:1,leg:3,material:'wood',tag:'broken-bridge',box:box3(0,-.44,0,1.3,.03,1.2)},
    {id:2,leg:3,material:'wood',tag:'broken-bridge-post',box:box3(0,-.4,-.55,.3,1.15,-.25)},
    {id:3,leg:3,material:'wood',tag:'broken-bridge',box:box3(0,-.44,8,1.3,.03,11.6)},
    {id:4,leg:3,material:'wood',tag:'broken-bridge-post',box:box3(1,-.4,11.6,1.3,.55,11.9)}];
  const village=new Village(level,material,[]),eye=new T.PerspectiveCamera(90,1,.01,250);
  eye.position.set(0,15,5);eye.lookAt(0,0,5);village.update(eye,0);
  const posts=village.meshes.find(m=>m.name==='village-facades-3')!;
  const matrix=new T.Matrix4(),p=new T.Vector3(),position=posts.geometry.attributes.position;
  posts.getMatrixAt(0,matrix);
  const ends=[new T.Box3(),new T.Box3()];
  for(let i=0;i<position.count;i++) {
    p.fromBufferAttribute(position,i).applyMatrix4(matrix);
    if(p.y<-.5) ends[Number(p.x>.65)].expandByPoint(p);
  }
  expect(ends[0].min.z).toBeGreaterThan(1.2);expect(ends[0].max.z).toBeLessThan(1.5);
  expect(ends[1].max.z).toBeLessThan(8);expect(ends[1].min.z).toBeGreaterThan(7.7);
  for(const end of ends) expect(end.min.y).toBeLessThan(-1);
  const deck=village.meshes.find(m=>m.name==='village-broken-bridge')!;
  for(const [x,z,y] of [[.15,-.4,1.15],[1.15,11.75,.55],[1.29,.01,.03],[.01,11.59,.03]]) {
    const ray=new T.Raycaster(new T.Vector3(x,2,z),new T.Vector3(0,-1,0));
    expect(ray.intersectObject(y>.1?posts:deck,false)[0].point.y).toBeCloseTo(y,4);
  }
  for(const mesh of village.meshes) { mesh.geometry.dispose();mesh.dispose(); }
  material.dispose();
});

it('hangs snapped planks below the western lip, without drawing a platform',()=>{
  const remnant=new Forms();
  remnant.decor({kind:'bridge',tag:'broken-bridge-hanging',pos:{x:62,y:75,z:691},yaw:Math.PI/2,scale:1,seed:1,id:1,leg:4});
  const g=remnant.geometry();g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeLessThan(74.81);
  expect(g.boundingBox!.max.x).toBeLessThan(62.25);
  expect(g.boundingBox!.min.y).toBeLessThan(71);
  g.dispose();
});

it.each([1.6,25])('repeats boards across a %s m sound span along X',length=>{
  const span=new Forms();
  span.solid({id:2,leg:4,group:9640,tag:'bridge-span',material:'wood',box:box3(0,-.47,-2,length,0,2)});
  const deck=span.geometry(), v=deck.attributes.position;
  const xs=new Set<number>();
  for(let i=0;i<v.count;i++) if(Math.abs(v.getY(i))<.0001 && Math.abs(v.getZ(i))>1.99) xs.add(v.getX(i));
  expect(xs.size).toBe(2*Math.ceil(length/.35));
  deck.dispose();
});

it('turns matching snapped ends across the gorge and only splinters the two gap faces',()=>{
  const level=journeyStudy(true),material=new T.ShaderMaterial({side:T.DoubleSide});
  level.decor=[];
  level.solids=[
    {id:1,leg:4,tag:'bridge-span',material:'wood',box:box3(0,-.47,-2,6,0,2)},
    {id:2,leg:4,tag:'broken-bridge',material:'wood',box:box3(6,-.47,-2,8.4,0,2)},
    {id:3,leg:4,tag:'broken-bridge',material:'wood',box:box3(36.4,-.47,-2,38.8,0,2)},
    {id:4,leg:4,tag:'bridge-span',material:'wood',box:box3(38.8,-.47,-2,44.8,0,2)},
  ];
  const village=new Village(level,material,[]),eye=new T.PerspectiveCamera(90,1,.01,250);
  eye.position.set(22,32,0);eye.lookAt(22,0,0);village.update(eye,0);
  const ends=village.meshes.find(m=>m.name==='village-snapped-end')!;
  expect(ends.count).toBe(2);
  const m=new T.Matrix4(),p=new T.Vector3();
  for(let i=0;i<2;i++) {
    ends.getMatrixAt(i,m);
    const west=m.elements[12]<22;
    expect(p.set(0,0,.5).applyMatrix4(m).x).toBeCloseTo(west?8.4:36.4,4);
    for(const z of [-1.99,1.99]) {
      const ray=new T.Raycaster(new T.Vector3(west?8.39:36.41,2,z),new T.Vector3(0,-1,0));
      expect(ray.intersectObject(ends,false)[0].point.y).toBeCloseTo(0,4);
      ray.ray.origin.x=west?8.41:36.39;
      expect(ray.intersectObject(ends,false)).toHaveLength(0);
    }
  }
  for(const mesh of village.meshes) { mesh.geometry.dispose();mesh.dispose(); }
  material.dispose();
});

it.each([0,1.5])('leaves both stone leaps empty and follows a platform raised %s m',up=>{
  const span=(id:number,x:number,end:number,y=0)=>({id,leg:4,group:9640,material:'stone' as const,
    tag:'bridge-span',box:box3(x,y-.6,-2,end,y,2)});
  const island=span(1,77.5,82.5,up),east=span(2,96.5,103.5),west=span(3,56.5,63.5);
  const pillar={...span(4,79.25,80.75),tag:'bridge-pillar',box:box3(79.25,-15,-.75,80.75,up-.6,.75)};
  const solids=[island,east,pillar,west];
  const gorge=stoneCrossing([...solids,{...island,group:101}])!;
  expect(gorge.faces.size).toBe(4);
  expect([gorge.west,gorge.east,gorge.island,gorge.pillar]).toEqual([west,east,island,pillar]);
  for(const [deck,side] of [[west,1],[island,-1],[island,1],[east,-1]] as const) {
    const x=side>0?deck.box.max.x:deck.box.min.x, y=deck.box.max.y;
    const slip={...deck,tag:'bridge-crumble',box:box3(x+(side<0?-.4:0),y-.9,-2,x+(side>0?.4:0),y-.3,2)};
    expect(stoneCrossing([slip,...solids])!.faces.get(slip)).toBe(side);
    const g=masonry(slip,side), {position,rim}=g.attributes;
    for(let i=0;i<position.count;i++) {
      const out=position.getX(i)*side+.2;
      if(out>.401 || position.getY(i)>.601-Math.max(0,out)*.6 || rim.getX(i)!==1)
        throw new Error(`unbroken ledge at ${x}, ${out}`);
    }
    g.dispose();
  }
  expect(stoneCrossing(solids.filter(s=>s!==pillar))).toBeUndefined();
  expect(solids.some(villageSolid)).toBe(false);
  const pieces=new Forms();
  for(const s of solids) pieces.gorgeStone(s,gorge.faces.get(s)!);
  const mesh=pieces.mesh(new T.MeshBasicMaterial());
  const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0));
  for(const z of [-1.5,0,1.5]) {
    for(const s of [west,island,east]) {
      const {min,max}=s.box;
      for(const x of [min.x+.1,(min.x+max.x)/2,max.x-.1]) {
        ray.ray.origin.set(x,3,z);
        expect(ray.intersectObject(mesh,false)[0].point.y).toBeCloseTo(max.y,2);
      }
    }
  }
  const p=mesh.geometry.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),z=p.getZ(i);
    const deck=[west,island,east].find(({box:{min,max}})=>x>=min.x && x<=max.x);
    if(!deck) throw new Error(`stone in jump gap at ${x}, ${z}`);
    const rail=deck!==island && Math.abs(z)>=2;
    if(Math.abs(z)>(rail?2.301:2) || p.getY(i)>deck.box.max.y+(rail?.261:.004))
      throw new Error(`stone obstructs run or protrudes from deck at ${x}, ${p.getY(i)}, ${z}`);
  }
  ray.ray.origin.set(75,-10,0); ray.ray.direction.set(1,0,0);
  expect(ray.intersectObject(mesh,false)[0].point.x).toBeCloseTo(pillar.box.min.x,1);
  mesh.geometry.dispose(); mesh.material.dispose();
});

function study(snow=false) {
  const level=journeyStudy(snow);
  const material=new T.ShaderMaterial({side:T.DoubleSide,defines:snow?{FROST:1}:{}});
  const kit=new Village(level,material);
  const camera=new T.PerspectiveCamera(100,2,.1,600);
  camera.position.set(0,level.spawns.player.y+33,9);
  camera.lookAt(0,level.spawns.player.y,9);
  kit.update(camera,0);
  return {level,kit,material,camera};
}

it.each([false,true])('grounds every house, keeps clear eaves and carries each walk and kick on its exact box (snow %s)',snow=>{
  const {level,kit,material}=study(snow);
  const ground=new Heightfield(level.terrain);
  const ray=new T.Raycaster(),p=new T.Vector3(),m=new T.Matrix4();
  let error=0,planes=0,tops=0;
  const probe=(target:T.Mesh,x:number,y:number,z:number,axis:'x'|'y'|'z',sign:number)=>{
    p.set(x,y,z);
    ray.ray.origin.copy(p);ray.ray.origin[axis]+=sign*.1;
    ray.ray.direction.setScalar(0);ray.ray.direction[axis]=-sign;
    const hit=ray.intersectObject(target,false)[0];
    if(!hit) throw new Error(`unsupported ${target.name} at ${p.toArray()}`);
    error=Math.max(error,p.distanceTo(hit.point));
  };
  for(const s of level.solids) {
    const {min:a,max:b}=s.box;
    if(homes.includes(s.tag!)) {
      const courses=level.solids.filter(r=>r.group===s.group&&r.tag==='village-roof');
      expect(courses.length).toBeGreaterThanOrEqual(4);
      for(const x of [a.x,b.x]) for(const z of [a.z,b.z]) expect(a.y).toBeLessThanOrEqual(ground.height(x,z));
      let y=b.y;
      for(const r of courses) {
        const {min, max}=r.box;
        expect(min.y).toBeCloseTo(y);
        for(const x of [min.x,max.x]) for(const z of [min.z,max.z]) expect(min.y-ground.height(x,z)).toBeGreaterThanOrEqual(2.2);
        y=max.y;
      }
    }
    if(!['village-roof','porch','village-fence','broken-bridge','broken-stair','well','waterwheel','run-rock','run-plaster'].includes(s.tag!)) continue;
    if(s.tag==='porch'&&b.y-a.y>.7) {
      const piers=kit.meshes.filter(m=>m.name.startsWith('village-facades-'));
      for(let i=0;i<=8;i++) for(let j=0;j<=8;j++) {
        ray.ray.origin.set(T.MathUtils.lerp(a.x+.001,b.x-.001,i/8),b.y+.01,T.MathUtils.lerp(a.z+.001,b.z-.001,j/8));
        ray.ray.direction.set(0,-1,0);
        const hit=ray.intersectObjects(piers,false)[0];
        if(!hit) throw new Error(`unsupported abutment at ${ray.ray.origin.toArray()}`);
        error=Math.max(error,Math.abs(hit.point.y-b.y));tops++;
      }
      continue;
    }
    const key=s.tag==='village-roof' ? level.solids.some(t=>t.group===s.group&&t.tag==='farm-thatch')?'straw':'tiles':s.tag==='waterwheel'?'mill-frame':s.tag;
    const mesh=kit.meshes.find(g=>g.name===`village-${key}`)!;
    const target=new T.Mesh(mesh.geometry,material);target.name=mesh.name;
    let matched=false;
    for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,m);
      if(p.setFromMatrixPosition(m).distanceTo(new T.Vector3((a.x+b.x)*.5,a.y,(a.z+b.z)*.5))<.0001) {
        matched=true;target.matrixWorld.copy(m);break;
      }
    }
    expect(matched,s.tag).toBe(true);
    const at=(l:number,h:number,n:number)=>T.MathUtils.lerp(l+.001,h-.001,n/8);
    for(let i=0;i<=8;i++) for(let j=0;j<=8;j++) {
      probe(target,at(a.x,b.x,i),b.y,at(a.z,b.z,j),'y',1);tops++;
      if(s.tag?.startsWith('run-')) for(const sign of [-1,1]) {
        probe(target,sign<0?a.x:b.x,at(a.y,b.y,i),at(a.z,b.z,j),'x',sign);
        probe(target,at(a.x,b.x,j),at(a.y,b.y,i),sign<0?a.z:b.z,'z',sign);
        planes+=2;
      }
    }
  }
  // A landing test against the porch alone misses low trim on the house.
  const pieces=kit.meshes.filter(m=>m.visible&&m.name!=='village-shadow');
  // A porch tag also forms the buried pier below each broken bridge.
  // Probe only exposed house decks here, not the inside of a bridge slab.
  for(const s of level.solids.filter(s=>s.tag==='porch'&&level.solids.some(h=>h.group===s.group&&homes.includes(h.tag!)))) {
    const {min:a,max:b}=s.box;
    for(let i=0;i<=6;i++) for(let j=0;j<=6;j++) {
      const x=T.MathUtils.lerp(a.x+.002,b.x-.002,i/6),z=T.MathUtils.lerp(a.z+.002,b.z-.002,j/6);
      ray.ray.origin.set(x,b.y+.18,z);ray.ray.direction.set(0,-1,0);
      expect(ray.intersectObjects(pieces,false)[0]?.point.y).toBeCloseTo(b.y,5);
    }
  }
  expect(error).toBeLessThan(.00001);
  expect(planes).toBe(648);expect(tops).toBeGreaterThan(3800);
});

it('carries the brook and court crossings on flush boards, with only shallow seams and pegs',()=>{
  const material=new T.MeshBasicMaterial({side:T.DoubleSide});
  const ray=new T.Raycaster();ray.ray.direction.set(0,-1,0);
  for(const [w,d] of [[3.6,6.23],[7.26,13.024],[13.024,4]]) {
    const f=new Forms();
    f.solid({id:201,material:'wood',leg:2,tag:'bridge',box:box3(0,0,0,w,.32,d)});
    const g=f.geometry(),mesh=new T.Mesh(g,material);
    let error=0;
    for(let i=0;i<=34;i++) for(let j=0;j<=40;j++) {
      ray.ray.origin.set(.02+(w-.04)*i/34,1,.02+(d-.04)*j/40);
      const hit=ray.intersectObject(mesh,false)[0];
      if(!hit) throw new Error(`unsupported crossing at ${ray.ray.origin.toArray()}`);
      error=Math.max(error,Math.abs(hit.point.y-.32));
    }
    expect(error).toBeLessThan(.013);
    g.dispose();
  }
  material.dispose();
});

it('keeps the whole kit within 16 draws and 300k triangles including shadows, water and smoke before culling',()=>{
  const {level,kit,material,camera}=study();
  expect(level.chunks?.[0].leg).toBe(2);
  expect(level.solids.every(s=>s.leg===level.chunks![0].leg)).toBe(true);
  expect(kit.meshes.every(m=>m.material===material)).toBe(true);
  const field=new T.Texture();
  const smoke=campfires(kit.smoke,field)!;
  smoke.update(camera.position,0);
  expect(smoke.lamp.intensity).toBe(0);
  const wet=terraceWash(paddies(level),field,level.backdrop)!;
  let triangles=wet.geometry.index!.count/3;
  for(const mesh of [...kit.meshes,smoke.mesh]) triangles+=mesh.geometry.index!.count/3*mesh.instanceMatrix.count;
  expect(kit.meshes.length+2).toBeLessThanOrEqual(16);
  expect(triangles).toBeLessThanOrEqual(300000);
  const lamps=kit.lights.slice();expect(lamps).toHaveLength(2);
  camera.position.set(0,16,4);kit.update(camera,1);
  expect(lamps[0].intensity).toBeGreaterThan(0);
  camera.position.x=600;kit.update(camera,2);
  expect(lamps.every(l=>l.intensity===0)).toBe(true);
  expect(kit.meshes.every(m=>!m.visible&&!m.count)).toBe(true);
  camera.position.x=0;kit.update(camera,3);
  expect(kit.lights[0]).toBe(lamps[0]);expect(lamps[0].intensity).toBeGreaterThan(0);
});

it('uses the rice itself for stealth cover, with no duplicate dry grass or reeds',()=>{
  const {level,kit}=study();
  const grove=new Grove(level);
  expect(grove.meshes.some(m=>/^(cover|reeds)-/.test(m.name))).toBe(false);
  const rice=kit.meshes.find(m=>m.name==='village-rice')!;
  rice.geometry.computeBoundingBox();
  const tip=rice.geometry.boundingBox!.max.y;
  const m=new T.Matrix4(),p=new T.Vector3();
  let n=0;
  for(let i=0;i<rice.count;i++) {
    rice.getMatrixAt(i,m);p.setFromMatrixPosition(m);
    const zone=level.zones.find(({box:{min,max}})=>p.x>=min.x&&p.x<=max.x&&p.z>=min.z&&p.z<=max.z);
    if(!zone) continue;
    expect(Math.abs(p.y+tip*m.elements[5]-zone.box.max.y)).toBeLessThan(.09);
    n++;
  }
  expect(n).toBeGreaterThan(200);
});

it('fills a dry cross-bund with visible cover without doubling up the wet rows',()=>{
  const level=journeyStudy();
  const {heights,cols,originX,originZ}=level.terrain;
  for(let x=19;x<=23;x++) for(let z=10;z<=12;z++) heights[(z-originZ)*cols+x-originX]=14.55;
  const eye=new T.Vector3(21,14.55,11), grove=new Grove(level);
  const kit=new Village(level,new T.ShaderMaterial());
  const camera=new T.PerspectiveCamera(100,2,.1,600);
  camera.position.set(21,28,11);camera.lookAt(eye);
  kit.update(camera,0);grove.update(eye);
  const p=new T.Vector3(), m=new T.Matrix4(), shoots:T.Vector3[]=[], blades:T.Vector3[]=[];
  for(const mesh of kit.meshes) if(mesh.name==='village-rice') for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);shoots.push(new T.Vector3().setFromMatrixPosition(m));
  }
  // Drape bakes multiple clumps into one patch. Inspect the visible blades,
  // not its instance origin, which could be centred over an empty strip.
  for(const mesh of grove.meshes) if(mesh.visible&&mesh.name.startsWith('cover-')) {
    const a=mesh.geometry.attributes.position;
    for(let i=0;i<mesh.count;i++) {
      mesh.getMatrixAt(i,m);
      for(let j=0;j<a.count;j++) {
        p.fromBufferAttribute(a,j).applyMatrix4(m);
        if(p.y>eye.y+.24) blades.push(p.clone());
      }
    }
  }
  const near=(points:T.Vector3[],x:number,z:number,r=1)=>points.some(p=>(p.x-x)**2+(p.z-z)**2<r*r);
  expect(near(shoots,21,11)).toBe(false);
  expect(near(blades,21,11)).toBe(true);
  for(let x=19;x<=23;x+=.5) for(let z=10;z<=12;z+=.5) expect(near(blades,x,z),`${x},${z}`).toBe(true);
  for(const [x,z] of [[21,8.5],[21,15],[28,11],[35,11]]) {
    expect(near(shoots,x,z)).toBe(true);
    // The adjacent strip starts just 1 m from the first wet row; its blade
    // tips can fan out over the bank, but must not reach the row itself.
    expect(near(blades,x,z,.55),`${x},${z}`).toBe(false);
  }
});

it('keeps visible cover when a paddy marker belongs to a different leg',()=>{
  const level=journeyStudy();
  // Decorative path clearance must not erase an authored hiding place.
  level.paths=[{id:'bund',surface:'earth',width:2.5,points:[{x:18,y:14,z:14},{x:24,y:14,z:14}]}];
  const marker=level.decor.find(d=>d.tag==='paddy')!;
  marker.leg=3;
  expect(paddies(level).size).toBe(2);
  expect(plantRice(level).cover.has(level.zones[0])).toBe(false);
  const grove=new Grove(level),eye=new T.Vector3(21,14,14);
  grove.update(eye);
  const clumps=grove.meshes.filter(m=>m.name.startsWith('cover-')&&m.visible);
  const m=new T.Matrix4(),p=new T.Vector3();
  let nearest=Infinity;
  for(const mesh of clumps) for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,m);p.setFromMatrixPosition(m);
    nearest=Math.min(nearest,p.distanceTo(eye));
  }
  expect(nearest).toBeLessThan(1);
});

it('steps down to the mill race with level beds and a dry bund around each plot',()=>{
  const level=journeyStudy(),terrain=new Heightfield(level.terrain);
  const plots=plantRice(level).cover;
  expect(plots.size).toBe(3);
  let previous=Infinity;
  for(const {box:{min,max}} of [...plots.keys()].reverse()) {
    const y=level.rivers.find(r=>r.points[0].x===(min.x+max.x)/2)!.surfaceY[0];
    expect(y).toBeLessThan(previous);
    previous=y;
    for(let x=min.x-1;x<=max.x+1;x++) for(let z=min.z-1;z<=max.z+1;z++) {
      const h=terrain.height(x,z);
      if(x<min.x||x>max.x||z<min.z||z>max.z) expect(h).toBeGreaterThan(y);
      else expect(y-h).toBeCloseTo(.18,4);
    }
  }
});

it('merges only marked terraces on their own leg, preserving the three receiving planes',()=>{
  const {level}=study();
  level.chunks!.push({id:'other',leg:4,bounds:box3(-100,0,-100,100,100,100)});
  level.rivers.push({...level.rivers[1],leg:4});
  const plots=paddies(level);
  expect(plots.size).toBe(3);
  const wet=terraceWash(plots,new T.Texture(),level.backdrop)!;
  const ray=new T.Raycaster();ray.ray.direction.set(0,-1,0);
  for(const r of plots) {
    expect(r.leg).toBe(2);
    for(const {x,y:z} of r.points) {
      ray.ray.origin.set(x,90,z);
      expect(ray.intersectObject(wet,false)[0].point.y).toBeCloseTo(r.surfaceY[0],4);
    }
  }
});
