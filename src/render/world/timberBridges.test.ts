import { Raycaster, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
import { buildJourney } from '../../world';
import { WOOD_BRIDGES, WOOD_BRIDGE_TAGS as tag } from '../../world/journey/woodBridge';
import { timberBridges } from './timberBridges';

it.each([1,2,3])('fits all four spans to the saved walking surfaces, rails and lamps (seed %i)',seed=>{
  const level=buildJourney(seed), saved=parsePrebuilt(prebuiltJson(level)).solids;
  const built=timberBridges(level.solids), {spans,parts}=timberBridges(saved);
  expect(spans.map(s=>s.group)).toEqual([2601,2602,2603,2604]);
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  for(const [i,spec] of WOOD_BRIDGES.entries()) {
    const old=saved.find(spec.match)!, group=saved.filter(s=>s.group===spec.group);
    expect([old,...group].every(s=>parts.has(s))).toBe(true);
    const axis=spec.axis, across=axis==='x'?'z':'x';
    const [wood,paper,light]=spans[i].meshes;
    expect(light.geometry.attributes.position.count).toBe(spec.posts!.lampCorners.length*4);
    const piers=spec.oldRails?saved.filter(s=>s.group===old.group && s.tag==='pillar'):[];
    if(spec.oldRails) expect(saved.filter(s=>s.group===old.group).every(s=>parts.has(s))).toBe(true);
    const deck=spec.rise?group.filter(s=>s.tag===tag.deck):[old];
    const solids=[...group,...piers,...deck];
    let worst=0,inside=0;
    for(const [j,mesh] of [wood,paper,light].entries()) {
      const pos=mesh.geometry.attributes.position;
      expect(pos.array.every(Number.isFinite)).toBe(true);
      const reference=built.spans[i].meshes[j].geometry.attributes.position;
      expect(pos.count).toBe(reference.count);
      expect(pos.array.every((n,k)=>n===reference.array[k])).toBe(true);
      for(let k=0;k<pos.count;k++) {
        const p=new Vector3().fromBufferAttribute(pos,k);
        let gap=Infinity;
        for(const {box:{min:a,max:b}} of solids) gap=Math.min(gap,Math.max(0,a.x-p.x,p.x-b.x,a.y-p.y,p.y-b.y,a.z-p.z,p.z-b.z));
        worst=Math.max(worst,gap);
        if(p[across]>old.box.min[across]+.0001 && p[across]<old.box.max[across]-.0001) {
          const tread=deck.find(({box:b})=>p[axis]>=b.min[axis]-.0001 && p[axis]<=b.max[axis]+.0001);
          if(tread) inside=Math.max(inside,p.y-tread.box.max.y);
        }
      }
    }
    expect(worst,spec.name).toBeLessThan(.15);
    expect(inside,spec.name).toBeLessThan(.07);
    // Raycast the actual drawn top down the centre, just inside both edges,
    // and along the railing and post centres, including both ends of each step.
    let error=0;
    for(const s of solids) {
      if(s.tag==='pillar') continue;
      const {min:a,max:b}=s.box;
      const tread=deck.includes(s);
      // At the first/last rail a vertical ray can otherwise hit the lamp
      // roof overhanging the joint instead. Test below it at the handrail.
      const inset=s.tag===tag.rail?.08/(b[axis]-a[axis]):.02;
      for(const u of (tread||s.tag===tag.rail?[inset,.5,1-inset]:[.5])) for(const v of (tread?[.01,.5,.99]:[.5])) {
        const p=ray.ray.origin;
        p[axis]=a[axis]+u*(b[axis]-a[axis]);p[across]=a[across]+v*(b[across]-a[across]);p.y=b.y+1;
        const hit=ray.intersectObject(wood)[0];
        expect(hit,`${spec.name} ${s.id}`).toBeDefined();
        const gap=Math.abs(hit.point.y-b.y);
        expect(gap,`${spec.name} ${s.tag} ${s.id} at ${p.x},${p.z}`).toBeLessThan(.15);
        error=Math.max(error,gap);
      }
    }
    expect(error,spec.name).toBeLessThan(.15);
    if(seed===1) console.log(spec.name,{worst,inside,error});
  }
  expect([...parts].every(s=>s.group===2001 || WOOD_BRIDGES.some(spec=>spec.group===s.group||spec.match(s)))).toBe(true);
  for(const span of [...spans,...built.spans]) for(const m of span.meshes) {m.geometry.dispose();m.material.dispose();}
  if(seed===1) {
    const hamlet=saved.filter(s=>s.group===2601||WOOD_BRIDGES[0].match(s));
    for(const kind of ['bridge',tag.deck,tag.rail,tag.lamp,tag.post]) {
      const missing=hamlet.find(s=>s.tag===kind);
      expect(timberBridges(hamlet.filter(s=>s!==missing)).parts.size).toBe(0);
    }
    expect(timberBridges(saved.filter(s=>!s.tag?.startsWith('wood-bridge-'))).spans).toHaveLength(0);
  }
},120000);
