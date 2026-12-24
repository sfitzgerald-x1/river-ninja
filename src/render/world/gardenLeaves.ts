import type { Solid } from '../../core/contract';
import type { GardenGroup } from '../../world/journey/palace/gardenDoors';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';

export function leafGroup(tag?:string):GardenGroup|undefined {
  switch(tag) {
    case 'berserker-gate':return 1;
    case 'garden-door-2':return 2;
    case 'garden-door-3':return 3;
    case 'garden-door-4':return 4;
  }
}

/** Local +Z faces the garden, local +X runs along the door. The hinge is
 * 5 mm behind the face in spring to keep the open planks off the masonry.
 * Both leaves park inside the house, never out in
 * the court where he fights. Spring is the only house facing west. */
export function gardenLeaf(s:Solid,group:GardenGroup) {
  const {min,max}=s.box;
  const place=GARDEN_PLAN.doors.places.find(p=>p.group===group);
  const alongX=place?.into==='+z';
  const mid=place?place.at[alongX?0:1]:GARDEN_PLAN.berserkerGate.z;
  const high=(alongX?min.x:min.z)>=mid;
  const yaw=alongX?0:group===1?-Math.PI/2:Math.PI/2;
  const side=(high?1:-1)*(group===4?-1:1);
  const pivot=group===1?min.x+.005:max.x-.06;
  const x=alongX?(high?max.x:min.x):pivot;
  const z=alongX?max.z-.06:(high?max.z:min.z);
  return {x,z,yaw,side};
}
