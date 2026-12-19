// node src/poc/world-art/forestContact.mjs — no browser, exits nonzero on penetration.
// Keep two full Journey builds out of the fast synthetic rock tests.
import * as T from 'three';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false}});
const load=path=>server.ssrLoadModule(`/src/${path}.ts`);
const [{BODY_SIZE},{PhysicsWorld},{Heightfield},{buildJourney},{Forms,outcrops,rockJoints}]=
  await Promise.all(['core/contract','core/physics','core/terrain','world/index','render/world/forms'].map(load))
    .finally(()=>server.close());

for(const [seed,count] of [[1,2],[42,6]]) {
  const level=buildJourney(seed), field=new Heightfield(level.terrain), physics=new PhysicsWorld(level);
  const forms=new Forms(), fitted=rockJoints(level.solids);
  forms.dressForest(level.solids,level.paths);
  const material=new T.MeshBasicMaterial({side:T.DoubleSide}), ray=new T.Raycaster();
  ray.ray.direction.set(0,-1,0);
  const rocks=[];
  let crowns=0, verges=0, worstCrown=-Infinity, worstVerge=-Infinity;
  for(const patch of outcrops(level.solids)) {
    // One patch also contains a non-forest neighbour. Check each selected
    // solid and its own rubble against the complete level's physics.
    for(const s of patch) {
      forms.solid(fitted.get(s)??s,field);
      const mesh=forms.mesh(material), g=mesh.geometry, c=g.attributes.color.array;
      if(!c.some((v,i)=>i%4===3 && v===34)) {g.dispose();continue;}
      for(const pass of ['bank','chips']) forms.outcropDetail([s],field,pass);
      const skirt=forms.mesh(material);
      for(const {geometry} of [mesh,skirt]) {
        // Ignore soft growth and roots, but keep both kinds of loose stone.
        const finish=geometry.attributes.color.array;
        geometry.setIndex(Array.from(geometry.index.array).filter(i=>[34,9,12].includes(finish[i*4+3])));
      }
      const {min:a,max:b}=s.box, cx=(a.x+b.x)/2,cz=(a.z+b.z)/2,r=Math.min(b.x-a.x,b.z-a.z)/2;
      const sample=(x,z)=>{
        const terrain=field.height(x,z), y=Math.max(terrain,b.y)+.3;
        const body={...BODY_SIZE.player,pos:{x,y,z},vel:{x:0,y:-10,z:0}};
        const contact=physics.moveAndCollide(body,(y-terrain+.3)/10);
        if(!contact.grounded || (contact.groundSolid && contact.groundSolid!==s)) return;
        ray.ray.origin.set(x,y,z);
        const hit=ray.intersectObjects([mesh,skirt])[0];
        // A stance grazing the rim can rest on the cylinder while the centre
        // ray misses it. A landing inside the disc must hit the actual shell.
        if(contact.groundSolid && Math.hypot(x-cx,z-cz)<r-.0005) assert.ok(hit,`missing crown ${s.id}`);
        const excess=Math.max(terrain,hit?.point.y??-Infinity)-body.pos.y;
        if(contact.groundSolid) { crowns++;worstCrown=Math.max(worstCrown,excess); }
        else { verges++;worstVerge=Math.max(worstVerge,excess); }
        return excess;
      };
      const before=crowns, outside=verges;
      for(let i=0;i<48;i++) {
        const angle=i*Math.PI/24;
        for(const d of [.25*r,.65*r,.9*r,r-.001,r+.1,r+.36,r+.51,r+.7,r+1,r+1.3,r+1.6,r+1.9])
          sample(cx+d*Math.cos(angle),cz+d*Math.sin(angle));
      }
      assert.ok(crowns>before && verges>outside,`missing contact samples on ${s.id}`);
      if(seed===1 && s.id===23) {
        const rubble=sample(-43.165,-2.85), crown=sample(-39.154,-.605);
        console.info('review pins, metres above feet:',{rubble,crown});
        assert.ok(Number.isFinite(rubble) && Number.isFinite(crown));
      }
      rocks.push(s.id);
      g.dispose();skirt.geometry.dispose();
    }
  }
  material.dispose();
  console.info({seed,rocks,crowns,verges,worstCrown,worstVerge});
  assert.equal(rocks.length,count);
  if(seed===1) assert.ok(rocks.includes(23));
  assert.ok(Math.max(worstCrown,worstVerge)<=0,`seed ${seed}: rock protrudes above feet`);
}
