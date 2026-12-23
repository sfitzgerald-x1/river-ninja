// node src/poc/world-art/palaceContact.mjs on the assembled Journey head.
// Drop first on every eave in isolation, then wherever a player fits in situ.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as T from 'three';

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false}});
const load=path=>server.ssrLoadModule(`/src/${path}.ts`);
const [{PhysicsWorld},{buildJourney},{palaceDrops},{Forms},{WalkingPaths},{palaceRim},{SwingGate}]=await Promise.all([
  'core/physics','world/index','poc/world-art/palaceDrops','render/world/forms','render/world/paths','render/world/palaceRim','render/world/gate',
].map(load)).finally(()=>server.close());

for(const seed of [1,42]) {
  const level=buildJourney(seed), physics=new PhysicsWorld(level);
  const pieces=tag=>level.solids.filter(s=>s.tag===tag && s.group===102);
  const towers=pieces('palace-tower'),crowns=pieces('palace-crown'),walks=pieces('palace-gallery');
  // Do not silently skip the seat or drop check for a missing piece.
  assert.equal(towers.length,2);
  const north=Math.max(...walks.map(s=>s.box.max.z));
  assert.ok(towers.every(s=>s.box.max.z<north));
  if(seed===1) assert.deepEqual(walks.map(s=>s.id),[1981,1982,1983,1984]);
  assert.equal(crowns.length,2);
  assert.equal(walks.length,4);
  const wings=pieces('palace-terrace'),returns=pieces('palace-wall'),lanterns=pieces('plinth');
  assert.equal(wings.length,4);
  assert.equal(returns.length,3);
  assert.equal(lanterns.length,4);
  // A pitched lintel could pierce the crown's floor or leave the outer
  // corners hanging over air even if all drops on the top were clean.
  const roof=new Forms();
  roof.palaceCourt=true;roof.palaceCrowned=crowns.length>0;
  for(const s of level.solids) if(s.tag==='seal-lintel'||(s.tag==='gatehouse-lintel'&&s.group===102)) roof.solid(s);
  const caps=[...wings,...returns,...lanterns];
  for(const s of caps) roof.solid(s);
  const seats=roof.mesh(new T.MeshBasicMaterial()),ray=new T.Raycaster();
  ray.ray.direction.set(0,-1,0);
  for(const {box:{min:a,max:b},id,tag} of [...crowns,...caps]) {
    const y=tag==='palace-crown'?a.y:b.y;
    for(let i=0;i<=50;i++) for(let j=0;j<=20;j++) {
      ray.ray.origin.set(a.x+(b.x-a.x)*(i+.01)/50.02,y+2,a.z+(b.z-a.z)*(j+.01)/20.02);
      const top=ray.intersectObject(seats,false)[0]?.point.y;
      assert.ok(Math.abs(top-y)<.00005,`${tag} #${id} surface at ${top}, expected ${y}`);
    }
  }
  seats.geometry.dispose();seats.material.dispose();
  const forms=new Forms();
  forms.palaceCourt=true;forms.palaceCrowned=crowns.length>0;
  for(const s of [...pieces('crimson-pavilion'),...pieces('gatehouse-lintel'),...pieces('gatehouse'),...caps]) forms.solid(s);
  // The rock spine reaches into the east gallery. In the isolated pass
  // remove that obstruction too, leaving the full authored XZ bounds.
  const terrain={...level.terrain,heights:new Float32Array(level.terrain.heights.length)};
  let drops=0,obstructed=0,landed=0,shared=0,maxGap=0;
  for(const s of [...towers,...crowns,...walks]) {
    forms.solid(s);
    const isolated=new PhysicsWorld({...level,terrain,solids:[s]});
    const solo=palaceDrops(s,isolated),live=palaceDrops(s,physics);
    assert.ok(live.reachableTrim<.30);
    assert.ok(s.tag==='palace-tower'?live.rings.length>=2:live.rings.length===1);
    for(const [i,ring] of live.rings.entries()) {
      const alone=solo.rings[i];
      assert.ok(ring.drops>50);
      assert.equal(alone.landed,ring.drops);
      assert.equal(alone.shared,0);
      if(s.tag==='palace-gallery') assert.ok(ring.reach<.00005,`gallery #${s.id} overhang`);
      assert.ok(ring.landed>ring.shared);
      assert.equal(ring.landed+ring.obstructed,ring.drops);
      maxGap=Math.max(maxGap,ring.maxGap,alone.maxGap);
      assert.ok(maxGap<=.05,`feet ${maxGap} m from ${s.tag} #${s.id}`);
      drops+=ring.drops;obstructed+=ring.obstructed;landed+=ring.landed;shared+=ring.shared;
    }
  }
  const geo=forms.geometry(),triangles=geo.index.count/3;
  // The two retired tower sites are the same width as the front towers.
  // Check the entire façade, not just tower tags: keep eaves can enter the
  // west site even though the pavilion itself stands half a metre clear.
  const p=geo.attributes.position,index=geo.index,face=new T.Triangle();
  for(const {box:{min,max}} of towers) {
    const site=new T.Box3(new T.Vector3(min.x,min.y,north),new T.Vector3(max.x,max.y+3.64,north+max.z-min.z)).expandByScalar(-.00005);
    for(let i=0;i<index.count;i+=3) {
      face.a.fromBufferAttribute(p,index.getX(i));
      face.b.fromBufferAttribute(p,index.getX(i+1));
      face.c.fromBufferAttribute(p,index.getX(i+2));
      assert.ok(!site.intersectsTriangle(face),`triangle ${i/3} in removed tower at ${min.x}`);
    }
  }
  // The dressing has its own batches but shares the façade budget. Test
  // every fan against the final grade and the painted walk, not the route.
  const paths=new WalkingPaths(level.paths,level.solids);
  const court=level.forts.find(f=>f.id===2);
  const {faces,clumps}=palaceRim(court.bounds,physics.terrain,paths);
  const front=level.paths.find(p=>p.id==='court-approach');
  if(front && front.points.every(p=>p.x===front.points[0].x)) {
    const {min,max}=court.gate,axis=(court.bounds.min.x+court.bounds.max.x)/2;
    const mid=s=>(s.box.min.x+s.box.max.x)/2;
    assert.equal(front.points[0].x,axis);
    assert.equal((min.x+max.x)/2,axis);
    const south=walks.filter(s=>s.box.max.z<min.z);
    assert.equal(south.length,2);
    assert.equal(mid(south[0])+mid(south[1]),axis*2);
    const bridge=level.solids.find(s=>s.tag==='bridge' && mid(s)===axis &&
      s.box.min.z>=front.points[0].z && s.box.max.z<=min.z);
    assert.ok(bridge);
    const torii=level.decor.find(d=>d.kind==='torii' && d.pos.x===axis && d.pos.z<bridge.box.min.z && d.pos.z>bridge.box.min.z-10);
    assert.ok(torii);
    const posts=level.solids.filter(s=>s.tag==='torii-post' && Math.abs(s.box.min.z+s.box.max.z-2*torii.pos.z)<.001);
    assert.equal(posts.length,2);
    assert.equal(mid(posts[0])+mid(posts[1]),axis*2);
    assert.ok(front.points[0].z<torii.pos.z,'straight must start before the torii');
    for(const post of posts) assert.ok(!paths.overlaps(mid(post),torii.pos.z,.4),'ink reaches torii post');
    // The checkpoint stays open. Its lamp is on the outer verge, not on the jog.
    const shrine=level.checkpoints.find(p=>p.name==='Spur shrine');
    const lamp=level.decor.find(d=>d.tag==='resume-shrine' && Math.hypot(d.pos.x-shrine.pos.x,d.pos.z-shrine.pos.z)<1.21);
    assert.ok(lamp && !paths.overlaps(lamp.pos.x,lamp.pos.z,.6));
    const stand=new Forms();stand.decor(lamp,physics.terrain);
    const marker=stand.geometry();marker.computeBoundingBox();
    assert.ok(Math.abs(marker.boundingBox.min.y-physics.terrain.height(lamp.pos.x,lamp.pos.z))<.001,'floating shrine lamp');
    marker.dispose();
    // No second portal or notched masonry at the former opening. Check
    // through the actual mounted leaves as well as the static silhouette.
    const mat=new T.MeshBasicMaterial(),door=new SwingGate(court.gate,court,mat);
    const wall=new T.Mesh(geo,mat);
    door.closed=true;
    for(const leaf of door.leaves) leaf.updateMatrixWorld();
    ray.ray.direction.set(0,0,1);
    for(let i=0;i<20;i++) for(let j=0;j<20;j++) {
      ray.ray.origin.set(min.x+(i+.5)*(max.x-min.x)/20,min.y+(j+.5)*(max.y-min.y)/20,min.z-3);
      ray.far=4;
      assert.equal(ray.intersectObject(wall,false).length,0,'blocked open arch');
      assert.ok(ray.intersectObjects(door.leaves,false).length,'hole in shut leaves');
      ray.ray.origin.x-=10;
      assert.ok(ray.intersectObject(wall,false).length,'old arch still open');
    }
    for(const leaf of door.leaves) leaf.geometry.dispose();
    door.impact.geometry.dispose();door.impact.material.dispose();mat.dispose();
  }
  assert.ok(faces.length>=2 && clumps.length>=16);
  for(const face of faces) forms.escarpment(face,physics.terrain);
  for(const {leaves} of clumps) {
    const p=leaves.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i);
      assert.ok(!paths.overlaps(x,z,0),'scrub over path');
      // Each low-detail ivy stroke has six vertices, starting at its root.
      if(i%6===0) assert.ok(p.getY(i)<physics.terrain.height(x,z)-.05,'exposed root');
    }
    forms.litter(leaves,true);
  }
  const rim=forms.geometry(),dressing=rim.index.count/3;
  assert.ok(triangles+dressing<85_000,`Journey ${seed}: ${triangles+dressing} palace triangles`);
  rim.dispose();
  console.log({seed,galleries:walks.length,seatRays:(crowns.length+caps.length)*51*21,triangles,dressing,drops,obstructed,landed,shared,maxGap});
  geo.dispose();
}
