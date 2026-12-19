import * as T from 'three';
import {it,expect} from 'vitest';
import {box3} from '../../core/math';
import {PhysicsWorld} from '../../core/physics';
import {BODY_SIZE} from '../../core/contract';
import {washMaterial} from './pigment';
import {ground} from './ground';
import {Heightfield,terrainFromFn} from '../../core/terrain';
import {makeTestLevel} from '../../core/testLevel';
import {Forms,outcrops} from './forms';
import {fracturedRock} from './boulder';
import {walkStudy} from '../../poc/world-art/walk';

// Maximum height on the triangle clipped to the player's square. A ray grid
// misses narrow sprays and the last millimetre of a graze at the corner.
function footprint(mesh:T.Mesh, foot:number, bounds:T.Box3) {
  const {index,attributes:{position:p}}=mesh.geometry;
  const faces:{tri:T.Vector3[];min:T.Vector3;max:T.Vector3}[]=[];
  for(let k=0;k<index!.count;k+=3) {
    const tri=[0,1,2].map(i=>new T.Vector3().fromBufferAttribute(p,index!.getX(k+i)));
    const box=new T.Box3().setFromPoints(tri);
    if(bounds.intersectsBox(box)) faces.push({tri,min:box.min,max:box.max});
  }
  faces.sort((a,b)=>b.max.y-a.max.y);
  return (x:number,z:number)=>{
    let top=-Infinity;
    for(const {tri,min,max} of faces) {
      if(max.y<=top) break;
      if(max.x<x-foot || min.x>x+foot || max.z<z-foot || min.z>z+foot) continue;
      let polygon=tri;
      for(const axis of ['x','z'] as const) for(const sign of [-1,1]) {
        const cut=(axis==='x'?x:z)+sign*foot;
        const clipped:T.Vector3[]=[];
        for(let i=0;i<polygon.length;i++) {
          const a=polygon[i],b=polygon[(i+1)%polygon.length];
          const da=(a[axis]-cut)*sign,db=(b[axis]-cut)*sign;
          if(da<=0) clipped.push(a);
          if((da<=0)!==(db<=0)) clipped.push(a.clone().lerp(b,da/(da-db)));
        }
        polygon=clipped;
      }
      for(const v of polygon) top=Math.max(top,v.y);
    }
    return top;
  };
}

it('supports the full player footprint even when only its outside corner catches a rock',()=>{
  const level=walkStudy(false,true),field=new Heightfield(level.terrain);
  const material=new T.MeshBasicMaterial(),ray=new T.Raycaster();
  ray.ray.direction.set(0,-1,0);
  const size=BODY_SIZE.player,foot=size.radius;
  const drop=(physics:PhysicsWorld,x:number,z:number,from:number)=>{
    const body={pos:{x,y:from,z},vel:{x:0,y:-8,z:0},...size};
    for(let i=0;i<90;i++) {
      const c=physics.moveAndCollide(body,1/60);
      if(c.grounded || body.vel.y===0) return {y:body.pos.y,solid:c.groundSolid,grounded:c.grounded};
    }
    throw new Error('unresolved drop');
  };
  const rocks=level.solids.filter(s=>s.shape==='cylinder' && s.material==='rock');
  const f=new Forms(),groups=outcrops(level.solids);
  expect(groups).toHaveLength(1);
  for(const s of rocks) f.solid(s,field);
  const stone=f.mesh(material);
  f.outcropDetail(groups[0],field);
  const detail=f.mesh(material);
  // The reviewed 13-piece bank cost ~25,200 triangles, ~21,000 in dressing.
  const dressing=detail.geometry.index!.count/3;
  expect(dressing).toBeGreaterThan(0);
  expect(dressing).toBeLessThan(1800);
  expect(stone.geometry.index!.count/3+dressing).toBeLessThan(10000);
  const tor=[ground(level.terrain,material,level.solids),stone,detail];
  expect(rocks).toHaveLength(13);
  const physicsAll=new PhysicsWorld(level);
  const bounds=new T.Box3().setFromObject(stone).expandByScalar(2*foot);
  bounds.expandByPoint(new T.Vector3(-7.95-foot,0,77.115+foot));
  bounds.max.y=Infinity;
  const surfaces=tor.map(mesh=>footprint(mesh,foot,bounds));
  const visible=(x:number,z:number)=>Math.max(...surfaces.map(surface=>surface(x,z)));
  const low=drop(physicsAll,-7.10,68.50,5);
  expect(low.grounded).toBe(true);
  expect(low.solid?.id).toBe(89);
  expect(low.y).toBeCloseTo(1.635,3);
  expect(Math.abs(visible(-7.10,68.50)-low.y)).toBeLessThan(.052);
  const at=drop(physicsAll,-7.95,77.115,8);
  const support=visible(-7.95,77.115);
  expect(Math.abs(at.y-support),`reported landing on ${at.solid?.id??'terrain'}`).toBeLessThan(.052);
  expect(at.solid).toBeNull();
  expect(at.grounded).toBe(true);
  expect(field.height(-9,74)).toBeGreaterThan(5);
  // Exercise the original 93 even if the outcrop budget skips it. Its
  // overhanging strand used to reach y=1.902 above rock 89's lower landing.
  const base=walkStudy(false,false).terrain;
  const y=new Heightfield(base).height(-6.69,69.48);
  const old93={id:93,material:'rock' as const,tag:'outcrop',shape:'cylinder' as const,
    box:box3(-7.23,y-.62,68.94,-6.15,y+1.35,70.02)};
  f.moss(old93,field);
  const strand=f.mesh(material);
  expect(footprint(strand,foot,bounds)(-7.10,68.50)).toBeLessThan(low.y+.052);
  strand.geometry.dispose();
  for(const mesh of tor) mesh.geometry.dispose();

  // Drop against the whole bank AND each solid without the lifted shoulder:
  // neighbours cannot hide a bad rim, or project above a lower landing.
  // A square foot first touches the disc at its nearest corner, or along a
  // side on the cardinal axes. Sweep inward from a 1 mm overlap.
  for(const s of rocks) {
    const {min,max}=s.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2,r=(max.x-min.x)/2;
    expect(max.y-field.height(x,z)).toBeLessThan(1.5);
    const physics=new PhysicsWorld({...level,terrain:base,solids:[s]});
    const forms=new Forms();forms.solid(s,field);const mesh=forms.mesh(material);
    for(let j=0;j<64;j++) for(const inset of [.001,.02,.08]) {
      const a=j*Math.PI/32,dx=Math.cos(a),dz=Math.sin(a);
      const px=x+(r-inset)*dx,pz=z+(r-inset)*dz;
      const tx=px+(Math.abs(dx)<1e-8?0:Math.sign(dx)*foot);
      const tz=pz+(Math.abs(dz)<1e-8?0:Math.sign(dz)*foot);
      const landing=drop(physicsAll,tx,tz,5);
      const difference=Math.abs(visible(tx,tz)-landing.y);
      expect(landing.grounded).toBe(true);
      expect(difference,`bank ${s.id} landing=${landing.solid?.id} x=${tx} z=${tz}`).toBeLessThan(.052);
      const hit=drop(physics,tx,tz,max.y+1);
      expect(hit.solid).toBe(s);
      expect(hit.grounded).toBe(true);
      ray.ray.origin.set(px,max.y+1,pz);
      const top=ray.intersectObject(mesh)[0]?.point.y??-Infinity;
      expect(Math.abs(hit.y-top),`${s.id} angle=${j} inset=${inset}`).toBeLessThan(.052);
    }
    mesh.geometry.dispose();
  }
  material.dispose();
});

it('supports both ninjas on one static pond bank and every crown and rim on its own',()=>{
  // Seed 1, assembly 3ce30a9c. The two ninjas must share one rendered
  // surface, even when the player is on the opposite shore.
  const rocks=[
    [901,box3(12.167,20.968,-42.123,14.163,22.716,-40.127)],
    [902,box3(16.488,20.895,-40.922,18.943,24.652,-38.466)],
    [917,box3(13.8,21.276,-41.916,15.088,22.067,-40.628)],
    [919,box3(16.994,21.296,-38.977,18.811,23.746,-37.16)],
    [920,box3(15.768,21.31,-39.384,17.406,23.377,-37.747)],
  ] as const;
  const texture=new T.Texture(),mat=washMaterial(texture,makeTestLevel().backdrop);
  expect(mat.uniforms).not.toHaveProperty('rockFocus');
  expect(mat.vertexShader).not.toMatch(/rockFocus|distance\(cameraPosition,p\)/);
  const bank=new Forms(),foot=BODY_SIZE.ninja.radius;
  for(const [id,box] of rocks) {
    const s={id,box,tag:'rock',material:'rock' as const,shape:'cylinder' as const};
    bank.solid(s);
    const single=new Forms();single.solid(s);
    const mesh=single.mesh(mat),support=footprint(mesh,foot,new T.Box3().setFromObject(mesh));
    const {min,max}=box,cx=(min.x+max.x)/2,cz=(min.z+max.z)/2;
    const r=Math.min(max.x-min.x,max.z-min.z)/2;
    let worst=0;
    // Crown, shoulder, rim and a corner overlapping by just 1 mm.
    const samples=[[0,0],[.5*r,0],[r-.25,0],[r,0],[r-.001,foot],[r-.000036,foot]];
    for(let i=0;i<64;i++) {
      const a=i*Math.PI/32,dx=Math.cos(a),dz=Math.sin(a);
      for(const [d,offset] of samples) {
        const x=cx+d*dx+(Math.abs(dx)<1e-8?0:Math.sign(dx)*offset);
        const z=cz+d*dz+(Math.abs(dz)<1e-8?0:Math.sign(dz)*offset);
        worst=Math.max(worst,Math.abs(support(x,z)-(max.y+.001)));
      }
    }
    expect(worst,`rock ${id}`).toBeLessThan(.03);
    mesh.geometry.dispose();
  }
  const mesh=bank.mesh(mat),bounds=new T.Box3().setFromObject(mesh);
  const ninja=footprint(mesh,foot,bounds),player=footprint(mesh,BODY_SIZE.player.radius,bounds);
  expect(Math.abs(ninja(13.165,-40.027)-22.717)).toBeLessThan(.03);
  expect(Math.abs(ninja(17.7155,-38.366)-24.653)).toBeLessThan(.03);
  expect(Math.abs(player(19.043,-39.694)-24.653)).toBeLessThan(.03);
  mesh.geometry.dispose();mat.dispose();texture.dispose();
});

it('keeps whole skirt facets below 44 cm over the seed-42 hollow and only culls flakes',()=>{
  // Rock 943 sits on a crease at z=104. Before the supporting plane, the
  // triangle spanning the crease exceeded 50 cm despite every vertex passing.
  const field=new Heightfield({originX:64,originZ:100,cellSize:2,cols:4,rows:4,heights:[
    35.262,35.191,34.594,33.6,
    35.282,35.233,34.85,34.253,
    46.128,35.255,35.106,34.509,
    46.131,46.131,46.131,46.14,
  ]});
  const rock={id:943,material:'rock' as const,tag:'outcrop',shape:'cylinder' as const,
    box:box3(66.978,34.892,103.342,67.786,35.961,104.149)};
  const f=new Forms();
  for(const pass of ['bank','chips'] as const) {
    f.outcropDetail([rock],field,pass);
    const g=f.geometry(),{position:p,color}=g.attributes,idx=g.index!;
    const verts=[new T.Vector3(),new T.Vector3(),new T.Vector3()],v=new T.Vector3();
    let peak=-Infinity;
    for(let k=0;k<idx.count;k+=3) {
      if(color.array[idx.getX(k)*4+3]!==9) continue; // shale, not hanging moss
      for(let j=0;j<3;j++) verts[j].fromBufferAttribute(p,idx.getX(k+j));
      for(let a=0;a<=16;a++) for(let b=0;b<=16-a;b++) {
        v.copy(verts[0]).multiplyScalar(1-(a+b)/16).addScaledVector(verts[1],a/16).addScaledVector(verts[2],b/16);
        peak=Math.max(peak,v.y-field.height(v.x,v.z));
      }
    }
    expect(peak).toBeLessThanOrEqual(pass==='bank'?.44:.036);
    if(pass==='bank') expect(peak).toBeGreaterThan(.1);
    g.dispose();
  }
});

it('shares detail transitively across tile seams but not with stepping stones or distant banks',()=>{
  const rock=(x:number)=>({id:x,material:'rock' as const,shape:'cylinder' as const,tag:'rock',
    box:box3(x-.6,0,0,x+.6,1,1.2)});
  const connected=[rock(63),rock(64),rock(65)],single=rock(67);
  expect(outcrops([...connected,{...rock(66),tag:'stepping-stone'},single])).toEqual([connected,[single]]);
});

it('starts the low shoulder at least a third of a metre below the high cheek on each crest profile',()=>{
  for(const seed of [84,85,86]) {
    const g=fracturedRock(1,2,seed),p=g.attributes.position;
    const roll=[];
    for(let i=2;i<p.count && p.getY(i-2)===0;i+=5) roll.push(p.getY(i));
    expect(Math.max(...roll)-Math.min(...roll)).toBeGreaterThan(.33);
    g.dispose();
  }
});

it('cuts a deep asymmetric flank into the actual silhouette, not just the mineral wash',()=>{
  const mat=new T.MeshBasicMaterial({side:T.DoubleSide}), ray=new T.Raycaster();
  for(const seed of [901,902,917,919,920]) {
    const mesh=new T.Mesh(fracturedRock(1,2,seed),mat);
    for(const y of [.35,1.2]) {
      const radii=[];
      for(let i=0;i<64;i++) {
        const a=i*Math.PI/32;
        ray.ray.direction.set(-Math.cos(a),0,-Math.sin(a));
        ray.ray.origin.copy(ray.ray.direction).multiplyScalar(-2).setY(y);
        radii.push(2-ray.intersectObject(mesh)[0].distance);
      }
      expect(Math.max(...radii)-Math.min(...radii),`${seed} at ${y}`).toBeGreaterThan(.065);
      expect(Math.max(...radii)).toBeLessThanOrEqual(1.00001);
    }
    mesh.geometry.dispose();
  }
  mat.dispose();
});

it('keeps every exposed study flank and all trailing moss inside the cylinder',()=>{
  const level=walkStudy(false,true), field=new Heightfield(level.terrain);
  const rocks=level.solids.filter(s=>s.shape==='cylinder' && s.material==='rock');
  expect(rocks.map(s=>s.id)).toEqual(expect.arrayContaining([85,89]));
  for(const s of rocks) {
    const {min,max}=s.box, cx=(min.x+max.x)/2,cz=(min.z+max.z)/2,r=Math.min(max.x-min.x,max.z-min.z)/2;
    for(const stone of [true,false]) {
      const f=new Forms();
      if(stone) f.solid(s,field); else f.moss(s,field);
      const g=f.geometry(), p=g.attributes.position;
      let excess=0, lowest=Infinity, highest=-Infinity;
      for(let i=0;i<p.count;i++) {
        const x=p.getX(i),y=p.getY(i),z=p.getZ(i),d=Math.hypot(x-cx,z-cz);
        if(!stone || y>=field.height(x,z)) excess=Math.max(excess,d-r);
        if(stone && y>=max.y-.05 && d>r-.1) {
          lowest=Math.min(lowest,y); highest=Math.max(highest,y);
        }
      }
      expect(excess,`${s.id} ${stone?'stone':'moss'}`).toBeLessThan(.00001);
      if(stone) {
        expect(highest-lowest).toBeGreaterThan(.04);
        expect(Math.max(max.y-lowest,highest-max.y)).toBeLessThan(.03);
      }
      g.dispose();
    }
  }
});

it('bakes pale asymmetric crowns and dark feet inside the blocking footprint for both tags',()=>{
  const field=new Heightfield(terrainFromFn(-5,-5,.5,21,21,(x,z)=>.07*x-.03*z));
  for(const tag of ['rock','outcrop']) for(const [id,r,h] of [[901,1,1.7],[902,1.25,3.8],[917,.65,.8]]) {
    const f=new Forms(),s={id,tag,shape:'cylinder' as const,material:'rock' as const,box:box3(-r,-.2,-r,r,h,r)};
    f.solid(s,field);
    const g=f.geometry(),{position:p,color:c}=g.attributes;
    let widest=0,low=Infinity,high=-Infinity,foot=Infinity,light=0,dark=1;
    for(let i=0;i<p.count;i++) {
      expect(Math.round(c.getW(i)*255)).toBe(32); // dry mineral nib
      const d=Math.hypot(p.getX(i),p.getZ(i)),y=p.getY(i);
      widest=Math.max(widest,d);
      if(y<h-.06) {
        if(y<0) {foot=Math.min(foot,y);dark=Math.min(dark,c.getX(i));}
        continue;
      }
      light=Math.max(light,c.getX(i));
      if(d>r-.001) {low=Math.min(low,y);high=Math.max(high,y);}
    }
    expect(foot).toBeLessThan(-.1);expect(light-dark).toBeGreaterThan(.6);
    expect(widest).toBeCloseTo(r,4);
    expect(high-low).toBeGreaterThan(.04);
    g.dispose();
  }
});

it('leaves a bare dressed rim, with broken moss patches inset from the collision circle',()=>{
  const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.47*x+.28*z));
  const ray=new T.Raycaster(),mat=new T.MeshBasicMaterial({side:T.DoubleSide});
  ray.ray.direction.set(0,-1,0); ray.far=1.06;
  for(const radius of [.46,.92,1.785,2.4]) for(const id of [85,86,93,160]) {
    const f=new Forms(), h=1.16;
    const rock={id,tag:'rock',material:'rock' as const,shape:'cylinder' as const,box:box3(-radius,-.62,-radius,radius,h,radius)};
    f.moss(rock,field);f.scree(rock,field);
    const g=f.geometry(),p=g.attributes.position;
    const sectors=new Set<number>();
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
      if(y<h-.06) continue;
      expect(Math.hypot(x,z)).toBeLessThan(radius-.01);
      expect(y-h).toBeLessThan(.032);
      if(y>h) sectors.add(Math.floor(Math.atan2(x,z)*12/Math.PI));
    }
    expect(sectors.size).toBeGreaterThan(0);
    expect(sectors.size).toBeLessThan(13);
    f.solid(rock);
    const hull=f.mesh(mat),growth=new T.Mesh(g,mat);
    // The dressed cap must support the inner disc, never the air outside.
    for(let i=0;i<96;i++) {
      const a=i*Math.PI/48;
      for(const r of [radius-.1,radius+.0001]) {
        ray.ray.origin.set(Math.sin(a)*r,h+1,Math.cos(a)*r);
        const hit=ray.intersectObjects([growth,hull])[0];
        if(r>radius) expect(hit).toBeUndefined();
        else expect(Math.abs(hit.point.y-h)).toBeLessThan(.05);
      }
    }
    hull.geometry.dispose();g.dispose();
  }
  mat.dispose();
});

it('cuts the tilt below the landing plane only on unassigned forest-road outcrops',()=>{
  const stone={id:23,material:'rock' as const,tag:'rock',shape:'cylinder' as const,box:box3(-2,-.3,-2,2,4,2)};
  const sample=(id:string,x:number)=>{
    const f=new Forms();
    f.dressForest([stone],[{leg:2,id,width:3,surface:'earth',points:[{x,y:0,z:-10},{x,y:0,z:10}]}]);
    f.solid(stone);
    const g=f.geometry(),p=g.attributes.position,c=g.attributes.color.array;
    const rim:number[]=[],flank:number[]=[],finishes=new Set<number>();
    for(let i=0;i<p.count;i++) {
      const finish=c[4*i+3];finishes.add(finish);
      if(finish<32) continue;
      if(finish===34 && p.getY(i)>stone.box.max.y) throw Error('raised forest stone');
      const radius=Math.hypot(p.getX(i),p.getZ(i));
      if(Math.abs(radius-2)<.0001 && p.getY(i)>3.75) rim.push(p.getY(i));
      if(p.getY(i)>.1 && p.getY(i)<3.75) flank.push(radius);
    }
    if(finishes.has(34)) {
      const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.07*x-.03*z));
      for(const pass of ['bank','chips'] as const) f.outcropDetail([stone],field,pass);
      const skirt=f.geometry(), colors=skirt.attributes.color.array;
      expect(colors.some((v,i)=>i%4===3 && (v===9 || v===12))).toBe(false); // no loose shale or basalt
      skirt.dispose();
    }
    g.dispose();return {rim,flank,finishes};
  };
  const bank=sample('forest-road',9),bare=sample('toll-road',9);
  expect(bare.finishes).toEqual(new Set([32]));
  expect(sample('forest-road',26).finishes).toEqual(bare.finishes);
  expect(bank.finishes).toEqual(new Set([34,10]));
  expect(bank.rim.length).toBeGreaterThan(100);
  expect(Math.max(...bank.rim)-Math.min(...bank.rim)).toBeGreaterThan(.055);
  expect(bank.rim.every(y=>y<=4 && y>=3.93999)).toBe(true);
  expect(Math.max(...bank.flank)-Math.min(...bank.flank)).toBeGreaterThan(.2);
  expect(bank.flank.every(r=>Math.abs(r-2)<.12)).toBe(true);
});

it('keeps natural crowns chipped within 10 cm, irregular flanks within 12 cm and the foot below grade',()=>{
  const field=new Heightfield(terrainFromFn(-6,-6,.5,25,25,(x,z)=>.61*x+.29*z));
  const mat=new T.MeshBasicMaterial(),ray=new T.Raycaster();
  for(const radius of [.46,.92,1.785,2.4]) for(const id of [85,86,93,160]) {
    const f=new Forms(),h=3.1;
    f.solid({id,tag:'outcrop',material:'rock',shape:'cylinder',box:box3(-radius,-.62,-radius,radius,h,radius)},field);
    const mesh=f.mesh(mat),p=mesh.geometry.attributes.position;
    mesh.geometry.computeBoundingBox();
    const foot=mesh.geometry.boundingBox!.min.y;
    let narrow=radius,wide=0;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i),r=Math.hypot(x,z);
      if(y>h-.3) expect(r).toBeLessThanOrEqual(radius+.00001);
      if(y>h-.05 && r>radius*.5) narrow=Math.min(r,narrow);
      expect(y).toBeLessThan(h+.05);
      if(y===foot) expect(y).toBeLessThan(field.height(x,z)-.07);
      wide=Math.max(wide,r);
    }
    expect(narrow).toBeLessThan(radius-.015);
    expect(wide).toBeLessThanOrEqual(radius+.00001);
    for(let j=0;j<96;j++) {
      const a=j*Math.PI/48,x=Math.cos(a),z=Math.sin(a);
      ray.ray.direction.set(-x,0,-z);
      for(const y of [.03,.53,1.17,2.7,h-.3,h-.051]) {
        ray.ray.origin.set(x*(radius+1),y,z*(radius+1));
        const hit=ray.intersectObject(mesh)[0];
        expect(Math.abs(hit.distance-1)).toBeLessThan(.12);
      }
    }
    mesh.geometry.dispose();
  }
  mat.dispose();
});

it('retains exact stepping-stone contacts including the narrow axis and top rim',()=>{
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-5,-5,1,11,11,()=>0);
  const mat=new T.MeshBasicMaterial(),ray=new T.Raycaster(),f=new Forms();
  for(const [w,d,h] of [[1.84,1.84,1.16],[3.57,4.12,4.08],[6,.92,.73]]) {
    const rock={id:85,tag:'stepping-stone',material:'rock' as const,shape:'cylinder' as const,box:box3(-w/2,-.62,-d/2,w/2,h,d/2)};
    level.solids=[rock];
    const physics=new PhysicsWorld(level), radius=Math.min(w,d)/2;
    f.solid(rock); const mesh=f.mesh(mat);
    for(let i=0;i<96;i++) {
      const a=i*Math.PI/48, x=Math.cos(a),z=Math.sin(a);
      ray.ray.direction.set(0,-1,0);
      for(const r of [radius*.99999,radius+.005]) {
        const origin=ray.ray.origin.set(x*r,h+1,z*r);
        const hit=physics.raycast(origin,{x:x*r,y:.03,z:z*r});
        const top=ray.intersectObject(mesh)[0];
        if(r>radius) {expect(hit).toBeFalsy();expect(top).toBeUndefined();}
        else expect(top?.point.y).toBeCloseTo(hit!.point.y,5);
      }
      ray.ray.direction.set(-x,0,-z);
      for(const t of [.01,.29,.56,.89,.99]) {
        ray.ray.origin.set(x*(radius+1),h*t,z*(radius+1));
        const hit=ray.intersectObject(mesh)[0];
        expect(Math.abs(hit.distance-1)).toBeLessThan(.04);
      }
    }
    mesh.geometry.dispose();
    const field=new Heightfield(level.terrain);
    const natural={...rock,tag:'rock'};
    f.moss(natural,field);f.scree(natural,field);
    const growth=f.geometry(),p=growth.attributes.position;
    expect(p.count).toBeGreaterThan(36);
    for(let i=0;i<p.count;i++) {
      const r=Math.hypot(p.getX(i),p.getZ(i));
      if(p.getY(i)>h*.85) expect(r).toBeGreaterThan(radius*.53);
    }
    growth.dispose();
  }
  mat.dispose();
});
