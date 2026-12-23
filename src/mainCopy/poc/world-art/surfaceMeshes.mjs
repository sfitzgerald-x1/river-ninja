// Static opaque receivers only. Water, VFX, moving leaves, grass, mist and
// reeds have no rigid face. Use the renderer's builders, not collision proxies.
import * as T from 'three';
import { Heightfield } from '../../core/terrain';
import { outcrops, rockJoints } from '../../render/world/forms';
import { escarpments } from '../../render/world/escarpment';
import { sakuraCamp } from '../../render/world/campfire';
import { Waymarks } from '../../render/world/waymarks';
import { vines, vineRoutes } from '../../render/world/vines';
import { Grove } from '../../render/world/grove';
import { StemBatches } from '../../render/world/stems';
import { tollCrossing } from '../../render/world/toll';
import { Village, runFaces, villageDecor, villageSolid } from '../../render/world/village';
import { bellMarker, FortRites } from '../../render/world/shrine';
import { SwingGate } from '../../render/world/gate';
import { isPortalPost } from '../../render/world/portal';
import { WalkingPaths } from '../../render/world/paths';
import { journeyStudy } from './journey';
import { stemSurface } from './stemSurface';

export function surfaces(level,winter) {
  const pieces=[], ground=new Heightfield(level.terrain),mat=new T.ShaderMaterial();
  function add(name,geo) {
    if(!geo.attributes.position.count) return false;
    geo.computeBoundingBox();
    pieces.push({name,geo,box:geo.boundingBox});
    return true;
  }
  const {walls,hanging}=vineRoutes(level.solids,level.zones);
  const posts=walls.filter(isPortalPost),lanterns=walls.filter(s=>s.tag==='toro');
  const paths=new WalkingPaths(level.paths,level.solids),toll=tollCrossing(level);
  const f=new Waymarks(!!level.backdrop.snow);
  f.dressForest(walls,level.paths);
  f.palaceCourt=walls.some(s=>s.tag==='palace-tower');
  f.palaceCrowned=walls.some(s=>s.tag==='palace-crown');
  f.sunkenCourt=walls.some(s=>s.tag==='ronin-terrace');
  for(const fort of level.forts) if(fort.gate) {
    f.gateOpenings.push(fort.gate);
    if(toll&&fort.id===1) {f.tollJambs(fort.gate);add('jambs#1',f.geometry());}
    const door=new SwingGate(fort.gate,fort,mat);door.closed=true;
    for(const [i,leaf] of door.leaves.entries()) {
      leaf.updateMatrix();add(`gate#${fort.id}.${i}`,leaf.geometry.applyMatrix4(leaf.matrix));
    }
  }
  const rites=new T.Group();
  new FortRites(rites,level,mat);
  for(const [i,m] of rites.children.entries()) if(m.isMesh&&!m.isInstancedMesh) {
    m.updateMatrix();add(`${m.name}#${i}`,m.geometry.applyMatrix4(m.matrix));
  }
  const camp=sakuraCamp(level.decor);
  for(const [i,fall] of (level.falls??[]).entries()) {
    f.spillBanks(fall,ground);add(`banks#${i}`,f.geometry());
  }
  for(const [i,face] of escarpments(level,paths).faces.entries()) {
    f.escarpment(face,ground);add(`scarp#${i}`,f.geometry());
  }
  for(const patch of outcrops(walls)) {
    f.outcropDetail(patch,ground,'bank');add(`scree#${patch[0].id}`,f.geometry());
    if(patch.some(s=>s.leg===2)) {
      f.outcropDetail(patch,ground,'chips');add(`chips#${patch[0].id}`,f.geometry());
    }
  }
  for(const [i,z] of level.zones.entries()) if(z.kind==='climb'&&z.tag!=='vine') {
    f.ladder(z);add(`ladder#${i}`,f.geometry());
  }
  for(const s of runFaces(walls)) {
    f.runCrest(s);add(`run-crest#${s.id}`,f.geometry());
  }
  const fitted=rockJoints(walls);
  for(const s of walls) if(s.tag!=='trunk'&&!villageSolid(s)) {
    f.solid(fitted.get(s)??s,ground);
    if(!add(`${s.tag}#${s.id}`,f.geometry())) throw Error(`missing solid ${s.id}`);
  }
  for(const s of hanging) add(`vine#${s.id}`,vines([s],walls));
  for(const d of level.decor) {
    if(villageDecor(d)||bellMarker(d)||['grass','reeds','mist','maple','pine','bamboo'].includes(d.kind)) continue;
    if(d.kind==='blossom') {
      if(d.scale<1.65) continue;
      const trunk=walls.find(s=>s.tag==='trunk'&&Math.abs(s.box.min.x+s.box.max.x-2*d.pos.x)<.004&&Math.abs(s.box.min.z+s.box.max.z-2*d.pos.z)<.004);
      f.cherry(d,trunk?(trunk.box.max.x-trunk.box.min.x)/2:.344*d.scale,ground,d===camp?.tree);
    } else if(d.kind==='routeMarker') {
      if(d.scale>0&&['banner','flags','chalk'].includes(d.tag)) f.marker(d,walls);
    } else if(d.kind==='rock'&&d.tag==='path-edge') continue;
    else f.decor(d,ground,d.tag==='brazier'?walls:d.tag==='toro'?lanterns:posts,toll && (d.kind==='torii'?Math.hypot(d.pos.x-toll.bridge.box.max.x,d.pos.z-toll.z)<2:toll.camp(d)));
    add(`${d.tag??d.kind}#${d.id}`,f.geometry());
  }
  for(const d of paths.stones(level,ground)) {
    f.decor(d,ground);add(`road#${d.id}`,f.geometry());
  }
  // Use exact transformed stem templates. Include every solid trunk and any
  // decorative trunk with a substantial face (at least 25 cm across).
  const grove=new Grove(level,paths,camp?.tree.pos,camp?.fire.pos);
  const stems=grove.stems.filter(s=>s.collidable||s.box.max.x-s.box.min.x>=.25);
  // Tall and young canes have the same batch name but different templates.
  const batches=new StemBatches(stems,mat,new T.Vector3(1,1,1));
  const slots=[...new Set(stems.map(s=>s.batch))].sort();
  const near=batches.meshes.filter(m=>m.name.endsWith('-near'));
  for(const [i,s] of stems.entries()) {
    const g=near[slots.indexOf(s.batch)].geometry;
    add(`${s.collidable?'trunk':'stem'}#${i}`,stemSurface(g,s));
  }
  // Audit the same stamps the player sees, not a second Forms box at each
  // house. Retain the seasonal fixture on levels without a hamlet.
  const village=walls.some(villageSolid)?level:journeyStudy(winter);
  // A complete journey exceeds the kit's 250 m camera range. Pack each
  // leg separately but check all of them in the same world-space sweep.
  const legs=new Set(village.solids.filter(villageSolid).map(s=>s.leg));
  for(const leg of legs) {
    const solids=village.solids.filter(s=>s.leg===leg),decor=village.decor.filter(d=>d.leg===leg);
    const kit=new Village({...village,solids,decor},mat,[]),eye=new T.PerspectiveCamera(120,1,.01,500);
    const bounds=new T.Box3();
    for(const s of solids.filter(villageSolid)) bounds.union(s.box);
    bounds.getCenter(eye.position);eye.position.y=bounds.max.y+100;
    eye.rotation.x=-Math.PI/2;kit.update(eye,0);
    for(const m of kit.meshes) if(m.name!=='village-shadow') {
      if(m.count!==m.instanceMatrix.count) throw Error(`village fixture culled ${m.name} on leg ${leg}`);
      for(let i=0;i<m.count;i++) {
        const matrix=new T.Matrix4();m.getMatrixAt(i,matrix);
        add(`${m.name}#${leg??0}.${i}`,m.geometry.clone().applyMatrix4(matrix));
      }
    }
  }
  if(new Set(pieces.map(p=>p.name)).size!==pieces.length) throw Error('non-unique surface identity');
  if(stems.filter(s=>s.collidable).length!==walls.filter(s=>s.tag==='trunk').length) throw Error('missing solid stem');
  return pieces;
}
