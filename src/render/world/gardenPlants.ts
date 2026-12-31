import { DynamicDrawUsage, type BufferAttribute, type Material, type Mesh, type Object3D, type Scene, type Vector3 } from 'three';
import type { CharacterView, Level } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';
import { courtStands } from '../../world/journey/palace/courtData';
import type { Sight } from '../ink/sight';
import type { FoliageFade } from './foliageFade';
import type { BodyCover } from './bodyCover';
import type { GardenSeasons } from './gardenSeasons';
import { gardenWoods } from './gardenWoods';
import type { GardenShake } from './gardenShake';
import { Forms } from './forms';
import { plantBanks } from './gardenBanks';
import { plantBeds } from './gardenBeds';
import { cherryMoss } from './cherryMoss';
import type { GardenForest } from './gardenCrowns';

// Loaded only when the court stands. The columns are the source of truth
// for both built and serialized levels; no decoration twins or new solids.
export function* plantCourt(level:Level,ground:Heightfield,ink:Material,sight:Sight,fade:FoliageFade,root:Object3D,
                           rubble:Mesh[],field?:GardenSeasons,kit?:GardenForest,cover?:BodyCover,shake?:GardenShake):Generator<void,((eye:Vector3,dt?:number,actors?:readonly CharacterView[])=>void)|undefined,void> {
  if(!courtStands(level)) return;
  const update=yield* gardenWoods(level,fade,root,kit,cover,shake);
  if(!update||!field) return update;
  const tall=new Forms(),low=new Forms();
  const sway=plantBeds(ground,tall,low,field,shake);
  yield;
  plantBanks(level,ground,low,field);
  yield;
  cherryMoss(level,ground,low);
  yield;
  const screen=tall.mesh(ink),beds=low.mesh(ink);
  yield;
  if(shake) {
    shake.cane=screen.geometry; shake.bush=beds.geometry;
    for(const {geometry} of [screen,beds]) (geometry.attributes.position as BufferAttribute).setUsage(DynamicDrawUsage);
  }
  screen.name='Seasonal wall screens';beds.name='Seasonal understory';
  screen.receiveShadow=screen.castShadow=beds.receiveShadow=true;
  sight.staticBatch(screen,tall.props);
  // Both layers sit inside the perimeter walls. From the distant approach
  // only the crowns above the coping need to survive the detail cutoff.
  screen.geometry.computeBoundingSphere();
  beds.geometry.computeBoundingSphere();
  rubble.push(beds,screen);
  root.add(screen,beds);
  if(!sway) return update;
  const pos=screen.geometry.attributes.position as BufferAttribute;
  pos.setUsage(DynamicDrawUsage);
  return (eye:Vector3,dt=0,actors?:readonly CharacterView[])=>{
    update(eye);
    sway(pos,eye,dt,actors,root.parent as Scene);
  };
}
