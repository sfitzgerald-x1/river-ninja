import { GARDEN_PLAN as p, type Rect } from '../../world/journey/palace/gardenPlan';

// Keep the landing of each wave and the full nine metres in front of
// every house clear in BOTH planting batches, including winter's turn.
const {descentClear:w,descentDeep:d,doors,berserkerGate:g,ruin}=p;
const [x,z]=ruin.at,half=doors.wide/2;
export const clearings:Rect[]=[
  {x0:g.x-9,x1:g.back,z0:g.front.z0,z1:g.front.z1},
  ...doors.places.map(({at:[x,z],into})=>into==='+x'
    ? {x0:x-doors.deep,x1:x+9,z0:z-half,z1:z+half}
    : {x0:x-half,x1:x+half,z0:z-doors.deep,z1:z+9}),
  ...p.descents.map(({at:[x,z],into})=>into==='+x'
    ? {x0:x,x1:x+d,z0:z-w,z1:z+w}
    : {x0:x-w,x1:x+w,z0:into==='-z'?z-d:z,z1:into==='-z'?z:z+d}),
  {x0:x-ruin.r,x1:x+ruin.r,z0:z-ruin.r,z1:z+ruin.r},ruin.rubble,
  ...p.walk.stairs.map(s=>s.rect),
];
