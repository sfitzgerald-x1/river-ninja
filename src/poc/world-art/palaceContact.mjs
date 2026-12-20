// node src/poc/world-art/palaceContact.mjs on the assembled Journey head.
// Drop first on every eave in isolation, then wherever a player fits in situ.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as T from 'three';

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false}});
const load=path=>server.ssrLoadModule(`/src/${path}.ts`);
const [{PhysicsWorld},{buildJourney},{palaceDrops},{Forms}]=await Promise.all([
  'core/physics','world/index','poc/world-art/palaceDrops','render/world/forms',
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
  const wings=pieces('palace-terrace');
  assert.equal(wings.length,4);
  // A pitched lintel could pierce the crown's floor or leave the outer
  // corners hanging over air even if all drops on the top were clean.
  const roof=new Forms();
  roof.palaceCourt=true;roof.palaceCrowned=crowns.length>0;
  for(const s of level.solids) if(s.tag==='seal-lintel'||(s.tag==='gatehouse-lintel'&&s.group===102)) roof.solid(s);
  for(const s of wings) roof.solid(s);
  const seats=roof.mesh(new T.MeshBasicMaterial()),ray=new T.Raycaster();
  ray.ray.direction.set(0,-1,0);
  for(const {box:{min:a,max:b},id,tag} of [...crowns,...wings]) {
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
  for(const s of [...pieces('crimson-pavilion'),...pieces('gatehouse-lintel'),...pieces('gatehouse')]) forms.solid(s);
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
  assert.ok(triangles<85_000,`Journey ${seed}: ${triangles} facade triangles`);
  console.log({seed,galleries:walks.length,triangles,drops,obstructed,landed,shared,maxGap});
  geo.dispose();
}
