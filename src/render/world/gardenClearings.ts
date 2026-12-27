import { GARDEN_PLAN as p, type P2, type Rect } from '../../world/journey/palace/gardenPlan';
import { MAPLE_HALL } from '../../world/journey/palace/mapleHallData';

// Both planting batches test rectangles. Bound each bend separately.
function corridor(line:readonly P2[],r:number):Rect[] {
  return line.slice(1).map(([x,z],i)=>{
    const [u,v]=line[i];
    return {x0:Math.min(x,u)-r,x1:Math.max(x,u)+r,z0:Math.min(z,v)-r,z1:Math.max(z,v)+r};
  });
}

// Keep the landing of each wave and the full nine metres in front of
// every house clear in BOTH planting batches, including winter's turn.
const {descentClear:w,descentDeep:d,doors,berserkerGate:g,tower,lane,border,stream}=p;
const [x,z]=tower.at,half=doors.wide/2;
export const clearings:Rect[]=[
  MAPLE_HALL,
  {x0:g.x-9,x1:g.back,z0:g.front.z0,z1:g.front.z1},
  ...doors.places.map(({at:[x,z],into})=>into==='+x'
    ? {x0:x-doors.deep,x1:x+9,z0:z-half,z1:z+half}
    : {x0:x-half,x1:x+half,z0:z-doors.deep,z1:z+9}),
  ...p.descents.map(({at:[x,z],into})=>into==='+x'
    ? {x0:x,x1:x+d,z0:z-w,z1:z+w}
    : {x0:x-w,x1:x+w,z0:into==='-z'?z-d:z,z1:into==='-z'?z:z+d}),
  {x0:x-tower.ring,x1:x+tower.ring,z0:z-tower.ring,z1:z+tower.ring},
  ...p.tiers.stairs.map(({rect})=>({...rect,x0:rect.x0-2,x1:rect.x1+2})),
  ...corridor(lane.line,lane.half),
  ...corridor(border.line,border.wide/2),border.cascade,border.bridge,
  ...corridor(stream.line,stream.wide/2),
  ...[border.pool,stream.basin].map(({x,z,rx,rz})=>({x0:x-rx,x1:x+rx,z0:z-rz,z1:z+rz})),
];
