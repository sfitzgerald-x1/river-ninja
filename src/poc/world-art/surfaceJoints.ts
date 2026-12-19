import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { Forms, rockJoints } from '../../render/world/forms';
import { SwingGate } from '../../render/world/gate';
import { Village } from '../../render/world/village';
import { journeyStudy } from './journey';
import { inspect, type Surface } from './planes.mjs';
import { bole, Stem } from '../../render/world/stems';
import { stemSurface } from './stemSurface';
import { TRUNK_COLUMN_HEIGHT } from '../../world/trunks';

// Pick overlapping caps BEFORE fitting so a broken or missing fit can't
// silently remove its own test case. Solid ids vary with terrain seed.
function cliffPair(solids:Solid[]) {
  const cliffs=solids.filter(s=>s.tag==='cliff'&&s.shape==='cylinder');
  for(const [i,s] of cliffs.entries()) {
    const {min:a,max:b}=s.box;
    for(let j=0;j<i;j++) {
      const {min:c,max:d}=cliffs[j].box;
      const span=Math.min(b.x-a.x,b.z-a.z)+Math.min(d.x-c.x,d.z-c.z);
      if(b.y===d.y&&Math.hypot(a.x+b.x-c.x-d.x,a.z+b.z-c.z-d.z)<span) return [cliffs[j],s];
    }
  }
  throw Error('Missing overlapping cliff caps');
}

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
  forms.gateOpenings.push(fort.gate!);
  forms.tollJambs(fort.gate!);
  add('jambs',forms.geometry());
  const gate=new SwingGate(fort.gate!,fort,material);
  gate.closed=true;
  for(const [i,leaf] of gate.leaves.entries()) {
    leaf.updateMatrix();
    add(`gate#${i}`,leaf.geometry.applyMatrix4(leaf.matrix));
  }

  // Include the whole A1 camp (101) and toll bridge (2001), not just the
  // planks: inspect must see contacts across independently emitted meshes.
  const pair=cliffPair(level.solids),fitted=rockJoints(level.solids);
  for(const s of level.solids) {
    if(!pair.includes(s)&&s.group!==101&&s.group!==2001&&s.tag!=='gatehouse-roof'&&s.tag!=='gatehouse') continue;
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
  for(const prefix of ['gate#','bridge#','beam#','palisade#','wall-post#','gatehouse-roof#','village-facades-','village-tiles#']) {
    if(!pieces.some(p=>p.name.startsWith(prefix))) throw Error(`Missing joint fixture: ${prefix}`);
  }
  if(pieces.filter(p=>p.name.startsWith('crate#')&&p.box.max.y-p.box.min.y>3).length<2)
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
