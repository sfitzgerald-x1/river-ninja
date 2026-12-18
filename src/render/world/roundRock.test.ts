import * as T from 'three';
import {it,expect} from 'vitest';
import {box3} from '../../core/math';
import {PhysicsWorld} from '../../core/physics';
import {BODY_SIZE,type CharacterView} from '../../core/contract';
import {InkWorldRenderer} from './index';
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

it('holds the landed footprint on pond rock 902 through 6.5 and 12 m chase zooms',()=>{
  // Seed 1, assembly 3ce30a9c. Stand near the edge, where pulling the
  // camera back used to roll the entire support out from under the player.
  const box=box3(16.488,20.895,-40.922,18.943,24.652,-38.466);
  const forms=new Forms(),world=new InkWorldRenderer(),camera=new T.PerspectiveCamera();
  forms.solid({id:902,tag:'rock',material:'rock',shape:'cylinder',box});
  const texture=new T.Texture(),mat=washMaterial(texture,makeTestLevel().backdrop);
  world['formMaterial']=mat;
  const mesh=forms.mesh(mat),{position:p,color:c}=mesh.geometry.attributes,rest=p.clone();
  const bounds=new T.Box3().setFromObject(mesh),foot=BODY_SIZE.player.radius;
  const player={kind:'player',pos:{x:box.max.x+.1,y:24.653,z:-39.694}} as CharacterView;
  const other={kind:'ninja',pos:{x:0,y:0,z:0}} as CharacterView;
  // Mirror the vertex displacement before clipping triangles, not a raycast
  // against the undeformed CPU geometry. Pin the shader's distance source.
  expect(mat.vertexShader).toContain('smoothstep(7.5,15.,distance(rockFocus,p))');
  const focus:T.Vector3=mat.uniforms.rockFocus.value;
  const support=()=>{
    const v=new T.Vector3();
    for(let i=0;i<p.count;i++) {
      v.fromBufferAttribute(rest,i);
      const roll=T.MathUtils.smoothstep(v.distanceTo(focus),7.5,15)/96;
      const dx=(255*c.getY(i)-128)*roll,dz=(255*c.getZ(i)-128)*roll;
      p.setXYZ(i,v.x+dx,v.y-.47*(dx*dx+dz*dz),v.z+dz);
    }
    return footprint(mesh,foot,bounds)(player.pos.x,player.pos.z);
  };
  const heights=[6.5,12].map(zoom=>{
    camera.position.copy(player.pos);camera.position.z+=zoom;
    world.update(camera,0,0,[other,player]);
    expect(mat.uniforms.rockFocus.value).toBe(focus);
    return support();
  });
  expect(Math.abs(heights[0]-player.pos.y)).toBeLessThan(.052);
  expect(heights[1]).toBe(heights[0]);
  // Without actors, the same 12 m camera is a positive control for the bug.
  world.update(camera,0,0);
  expect(support()).toBeLessThan(player.pos.y-.15);
  mesh.geometry.dispose();world.dispose();texture.dispose();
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
    for(let i=4;i<p.count && p.getY(i-4)===0;i+=8) roll.push(p.getY(i));
    expect(Math.max(...roll)-Math.min(...roll)).toBeGreaterThan(.33);
    g.dispose();
  }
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
      if(stone) expect(highest-lowest).toBeGreaterThan(.072);
      g.dispose();
    }
  }
});

it('rolls both landform tags into a pale asymmetric crown without moving their blocking footprint',()=>{
  const field=new Heightfield(terrainFromFn(-5,-5,.5,21,21,(x,z)=>.07*x-.03*z));
  for(const tag of ['rock','outcrop']) for(const [id,r,h] of [[901,1,1.7],[902,1.25,3.8],[917,.65,.8]]) {
    const f=new Forms(),s={id,tag,shape:'cylinder' as const,material:'rock' as const,box:box3(-r,-.2,-r,r,h,r)};
    f.solid(s,field);
    const g=f.geometry(),{position:p,color:c}=g.attributes;
    let widest=0,crest=0,low=Infinity,high=0,foot=Infinity,light=0,dark=1;
    for(let i=0;i<p.count;i++) {
      // Reconstruct the far endpoint from the actual packed bytes. Every
      // intermediate shoulder lies on the segment between these endpoints.
      expect(Math.round(c.getW(i)*255)).toBe(32);
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i);
      const d=Math.hypot(x+(c.getY(i)*255-128)/96,z+(c.getZ(i)*255-128)/96);
      widest=Math.max(widest,d,Math.hypot(x,z));
      if(y<h-.06) {
        if(y<0) {foot=Math.min(foot,y);dark=Math.min(dark,c.getX(i));}
        continue;
      }
      light=Math.max(light,c.getX(i));crest=Math.max(crest,d);
      if(Math.hypot(x,z)>r-.001) {low=Math.min(low,d);high=Math.max(high,d);}
    }
    expect(foot).toBeLessThan(-.1);expect(light-dark).toBeGreaterThan(.8);
    expect(widest).toBeCloseTo(r,4);expect(crest).toBeLessThan(.85*r);
    expect(high-low).toBeGreaterThan(.07*r);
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
