// node src/poc/world-art/palaceContact.mjs on the assembled Journey head.
// Also checks any future crowns before they can reintroduce a hanging boot.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false}});
const load=path=>server.ssrLoadModule(`/src/${path}.ts`);
const [{PhysicsWorld},{buildJourney},{palaceDrops}]=await Promise.all([
  'core/physics','world/index','poc/world-art/palaceDrops',
].map(load)).finally(()=>server.close());

for(const seed of [1,42]) {
  const level=buildJourney(seed), physics=new PhysicsWorld(level);
  const towers=level.solids.filter(s=>s.tag==='palace-tower');
  const crowns=level.solids.filter(s=>s.tag==='palace-crown');
  assert.equal(towers.length,2,`Journey ${seed}: expected both palace towers`);
  for(const s of [...towers,...crowns]) {
    const {rings,reachableTrim}=palaceDrops(s,physics);
    assert.equal(rings.length,s.tag==='palace-tower'?2:1);
    assert.ok(reachableTrim<.30);
    for(const ring of rings) {
      console.log(seed,s.id,s.tag,JSON.stringify(ring));
      assert.ok(ring.drops>50);
      assert.equal(ring.landed,ring.drops);
      assert.ok(ring.maxGap<=.05,`feet ${ring.maxGap} m from ${s.tag} #${s.id}`);
    }
  }
}
