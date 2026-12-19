import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { box3, boxesOverlap } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { Forms, naturalRock, rockJoints } from '../../render/world/forms';
import { SwingGate } from '../../render/world/gate';
import { tollCrossing } from '../../render/world/toll';
import { vines } from '../../render/world/vines';
import { Village } from '../../render/world/village';
import { journeyStudy } from './journey';
import { inspect, type Surface } from './planes.mjs';
import { bole, Stem } from '../../render/world/stems';
import { stemSurface } from './stemSurface';
import { TRUNK_COLUMN_HEIGHT } from '../../world/trunks';

// Re-cut levels have rectangular cliff blocks, not the old overlapping
// discs. Keep the circular-cap regression independent of level generation.
const cliffPair:Solid[]=[0,1.3].map((x,i)=>({id:922+i,tag:'cliff',material:'rock',shape:'cylinder',
  box:box3(x-1,0,-1,x+1,2,1)}));

/** CPU subset of surfaceSweep. Borrow the levels already built by the toll
 * and gate suites; no extra world builds, canvas, renderer or browser. */
export function jointConflicts(level:Level) {
  const pieces:Surface[]=[];
  function add(name:string,geo:T.BufferGeometry) {
    if(!geo.attributes.position.count) throw Error(`Empty joint fixture: ${name}`);
    geo.computeBoundingBox();
    pieces.push({name,geo,box:geo.boundingBox!});
  }
  const ground=new Heightfield(level.terrain),forms=new Forms(!!level.backdrop.snow);
  const material=new T.ShaderMaterial();
  const fort=level.forts.find(f=>f.id===1)!;
  for(const f of level.forts) if(f.gate) {
    forms.gateOpenings.push(f.gate);
    if(f===fort) {
      forms.tollJambs(f.gate);
      add('jambs',forms.geometry());
    }
    const gate=new SwingGate(f.gate,f,material);
    gate.closed=true;
    for(const [i,leaf] of gate.leaves.entries()) {
      leaf.updateMatrix();
      add(`gate#${f.id}.${i}`,leaf.geometry.applyMatrix4(leaf.matrix));
    }
  }
  const site=tollCrossing(level);
  for(const d of level.decor) if(site?.camp(d) && (d.kind==='banner'||d.tag==='bandit-tent'||d.kind==='campfire')) {
    forms.decor(d,ground,[],true);
    add(`${d.tag??d.kind}#${d.id}`,forms.geometry());
  }

  const caps=new Forms(),seated=rockJoints(cliffPair);
  for(const s of cliffPair) {
    caps.solid(seated.get(s)??s);
    add(`disc#${s.id}`,caps.geometry());
  }
  // Check the actual cliffs and bank stones too. Include every bridge:
  // plank lengths depend on seeded solid IDs. Keep the entire A1 camp
  // (101) and toll crossing (2001) for contacts across separate meshes.
  const fitted=rockJoints(level.solids);
  // A post can clear the solid and still coincide with a drawn rail or
  // the underside of a plaster base. Include both owners, not just the
  // camp's timber posts. Check that each kind still has a real joint.
  const posts=level.solids.filter(s=>s.tag==='wall-post');
  for(const tag of ['shrine-wall','temple-wall']) {
    if(!level.solids.some(w=>w.tag===tag && posts.some(p=>p.group===w.group && boxesOverlap(w.box,p.box))))
      throw Error(`Missing ${tag} post joint`);
  }
  if(!level.solids.some(naturalRock)) throw Error('Missing bank rocks');
  for(const s of level.solids) {
    if(!naturalRock(s)&&s.tag!=='cliff'&&s.tag!=='bridge'&&s.group!==101&&s.group!==2001&&
      s.tag!=='gatehouse-roof'&&s.tag!=='gatehouse'&&s.tag!=='wall-post'&&
      s.tag!=='shrine-wall'&&s.tag!=='temple-wall') continue;
    if(s.material==='vine') {
      add(`vine#${s.id}`,vines([s],level.solids.filter(w=>w.material!=='vine')));
      continue;
    }
    forms.solid(fitted.get(s)??s,ground);
    add(`${s.tag}#${s.id}`,forms.geometry());
  }

  // Sample one packed house with its porch and roof courses from the
  // seasonal village fixture; the ascent itself doesn't place houses.
  const winter=level.backdrop.seed===42,study=journeyStudy(winter);
  const house=study.solids.find(s=>s.tag===(winter?'lodging':'teahouse'))!;
  const village=new Village({...study,decor:[],solids:study.solids.filter(s=>s.group===house.group)},material,[]);
  const eye=new T.PerspectiveCamera(100,1,.01,500);
  eye.position.set(0,55,90);eye.lookAt(0,35,0);village.update(eye,0);
  for(const mesh of village.meshes) if(mesh.name!=='village-shadow') {
    for(let i=0;i<mesh.count;i++) {
      const matrix=new T.Matrix4();mesh.getMatrixAt(i,matrix);
      add(`${mesh.name}#${i}`,mesh.geometry.clone().applyMatrix4(matrix));
    }
  }
  for(const prefix of ['cliff#','gate#','bridge#','beam#','palisade#','wall-post#','gatehouse-roof#','village-facades-','village-tiles#']) {
    if(!pieces.some(p=>p.name.startsWith(prefix))) throw Error(`Missing joint fixture: ${prefix}`);
  }
  if(!fort.gate) for(const tag of ['arch-springer','fallen-section','rubble','fort-parapet','merlons','hall-pier',
    'hall-wall','well','vine','barricade','bandit-tent','campfire','banner']) {
    if(!pieces.some(p=>p.name.startsWith(`${tag}#`))) throw Error(`Missing A1 ruin: ${tag}`);
  }
  if(pieces.filter(p=>/^(crate|hall-pier|hall-wall)#/.test(p.name)&&p.box.max.y-p.box.min.y>3).length<2)
    throw Error('Missing A1 kick decks');
  // Exercise every shader profile even on older levels with tall columns.
  // Keep the synthetic stems separate from the world geometry.
  const conflicts = inspect(pieces);
  for (const forked of [true,false]) {
    const template = bole(forked), profiles = new Set<number>();
    for (const d of level.decor) {
      if (d.kind!=='blossom' && d.kind!=='maple' && d.kind!=='pine') continue;
      const stem = new Stem({id:d.id,tag:'trunk',material:'wood',shape:'cylinder',box:{
        min:{x:-.28,y:-.6,z:-.28},max:{x:.28,y:TRUNK_COLUMN_HEIGHT,z:.28},
      }},true);
      if (forked) stem.fork(d.yaw);
      stem.grow(d.seed,0,d.yaw,d.scale);
      if (profiles.has(stem.profile)) continue;
      profiles.add(stem.profile);
      const geo = stemSurface(template,stem);
      geo.computeBoundingBox();
      const name = `${forked?'hardwood':'pine'}#${stem.profile}`;
      conflicts.push(...inspect([{name,geo,box:geo.boundingBox!}]));
      if (profiles.size===3) break;
    }
    if (profiles.size!==3 || profiles.has(0)) throw Error('Missing seeded stem profile');
  }
  return conflicts;
}
