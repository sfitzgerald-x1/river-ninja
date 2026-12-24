import type { Material, Mesh, Object3D } from 'three';
import type { Level } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';
import { courtStands } from '../../world/journey/palace/templeCourt';
import type { Sight } from '../ink/sight';
import type { GardenSeasons } from './gardenSeasons';
import { gardenWoods } from './gardenWoods';
import type { GardenForest } from './gardenCrowns';

// Loaded only when the court stands. The columns are the source of truth
// for both built and serialized levels; no decoration twins or new solids.
export function plantCourt(level:Level,_ground:Heightfield,_ink:Material,sight:Sight,root:Object3D,
                           _rubble:Mesh[],_field?:GardenSeasons,kit?:GardenForest) {
  if(!courtStands(level)) return;
  return gardenWoods(level,sight,root,kit);
}
