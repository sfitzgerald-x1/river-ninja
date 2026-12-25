import type { River } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';

// Match the authored courses, not altitude (the palace moves vertically) or
// object identity (prebuilt levels reconstitute the points). Ice is terrain.
function course(r: River) {
  if (r.leg !== 4 || r.flow !== 0) return '';
  const { stream, shallow, border } = GARDEN_PLAN;
  const oval = ({x,z,rx,rz}: {x:number;z:number;rx:number;rz:number}) => {
    const half = Math.max(.1, rx-rz);
    return r.points.length === 2 && r.points.every((p,i) =>
      Math.abs(p.x - (x + (i ? half : -half))) < .001 && Math.abs(p.y-z) < .001);
  };
  // Share spring's existing surface petals on the east arm. No additional
  // drifting particle emitters, shader programs, samplers or reflection pass.
  if (oval(shallow)) return 'lake';
  if (oval(border.pool)) return 'pool';
  // Terrain can subdivide a reach for variable-width zones. All authored
  // bends must still occur, in order, even when extra samples separate them.
  const follows=(line:readonly (readonly [number,number])[])=>{
    let i=0;
    for(const p of r.points) {
      const [x,z]=line[i];
      if(Math.abs(p.x-x)<.001 && Math.abs(p.y-z)<.001 && ++i===line.length) return true;
    }
    return false;
  };
  if (follows(border.line)) return 'arm';
  // The ground extends the original brook one more reach, to the middle
  // of the crossing. Its last strip and the border overlap at the same Y.
  // Match the shared upstream course even when terrain adds more reaches.
  if (oval(stream.basin)) return 'basin';
  if (follows(stream.line)) return 'stream';
  return '';
}

export function gardenWater(r:River) {
  const part=course(r);
  return !part?'':part==='stream'||part==='basin'?summer:spring;
}

// Older levels and partial studies may contain just the lake or a single
// brook. Never replace one of those with the full palace water network.
export function joinedCourses(still:readonly River[]) {
  const parts=still.filter(r=>{const k=course(r);return k && k!=='lake';});
  const names=new Set(parts.map(course));
  if(!names.has('stream') || !names.has('arm') || !parts.every(r=>r.surfaceY[0]===parts[0].surfaceY[0])) return;
  return parts;
}

// Paint the submerged stones in world space so the stream and basin meet
// without changing grain. The ripple displaces the bed, not the reflection.
const bedWash = `
  vec2 bed=p.xz+vec2(brush.g,ripple)*.035;
  vec3 patina=texture2D(field,bed*.19).rgb;
  vec3 moss=mix(vec3(.028,.088,.052),vec3(.19,.34,.145),smoothstep(.31,.7,patina.r));
  vec2 grid=mat2(.8,.6,-.6,.8)*bed*vec2(2.6,3.4);
  grid+=.22*sin(grid.yx*1.34)+.41*(patina.rg-.5);
  vec3 fleck=fract(floor(grid).xyx*vec3(.1031,.103,.0973));
  fleck+=dot(fleck,fleck.yzx+33.33);
  fleck=fract((fleck.xxy+fleck.yzz)*fleck.zyx);
  float radius=.11+.25*fleck.z;
  vec2 q=(fract(grid)-.5-(fleck.xy-.5)*(.83-1.65*radius))/radius;
  q.x+=q.y*(fleck.y-.5)*.6;
  float d=length(q)+.24*(patina.g-.5);
  float aa=clamp(fwidth(d),.045,.35);
  vec3 pebble=mix(vec3(.081,.13,.097),vec3(.36,.38,.26),fleck.x);
  pebble*=.76+.32*clamp(q.y-q.x,-1.,1.);
  pebble+=.13*smoothstep(.51,.89,q.y-q.x)*smoothstep(.59,.82,d);
  float nearBed=1.-smoothstep(8.,23.,distance(p,cameraPosition));
  float cluster=smoothstep(.18,.52,patina.r+.33*(fleck.y-.5));
  moss=mix(moss,pebble,(1.-smoothstep(1.-aa,1.+aa,d))*nearBed*cluster);
  tint=mix(moss,image,.12+.35*glancing*glancing)+vec3(.012,.053,.057);
`;

// Petals ride the surface in a slow crosswind. Each drifts about its own
// centre, staying inside its cell even when the wind reverses.
const spring = `
  vec3 jade=mix(vec3(.012,.13,.135),vec3(.17,.56,.48),.47+brush.r+.16*ripple);
  tint=mix(jade,image,.15+.22*glancing);
  // A single petal distance per pixel. Windrows leave channels of bare water.
  vec2 cell=p.xz*3.25;
  vec2 id=floor(cell);
  vec2 bud=fract(id*vec2(.1031,.11369));
  bud+=dot(bud,bud.yx+19.19);
  bud=fract(vec2(bud.x*bud.y,bud.x+bud.y));
  float turn=bud.x*6.283+.6*sin(time*.78+bud.y*8.);
  vec2 drift=vec2(sin(time*.42+bud.y*9.),cos(time*.64+bud.x*8.));
  vec2 q=fract(cell)-.5-(bud-.5)*.45-drift*vec2(.098,.061);
  q=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q;
  float d=length(q*vec2(5.9,10.))+.3*max(0.,q.x*6.-abs(q.y)*25.);
  float aa=clamp(fwidth(d),.04,.55);
  float strand=.52+.22*sin(p.x*.92+p.z*1.7+1.2*sin(p.x*.54))+.19*sin(p.z*4.1-p.x*.79);
  float petal=(1.-smoothstep(1.-aa,1.+aa,d))*smoothstep(strand-.04,strand+.04,bud.y);
  tint=mix(tint,mix(vec3(1.,.19,.37),vec3(1.,.84,.79),bud.x),petal);
`;

// A single world-space wash. Keep spring's drift, but leave an open
// channel of blue-grey water between the two green, pebbled pools.
export const joinedWash=`
  // Looking straight down, favour the river ink over the square
  // silhouettes of buildings in the low-resolution reflection.
  image=mix(vec3(.17,.23,.25),image,smoothstep(.4,.72,glancing));
  float calm=vBank.y;
  vec2 drift=vec2(time*.064,0.);
  float down=texture2D(field,vec2(-p.z,p.x+.4*p.z)*vec2(.09,1.3)+drift).r;
  float across=texture2D(field,p.xz*vec2(.09,1.3)+drift).r;
  float streak=mix(down,across,smoothstep(855.,859.4,p.z));
  vec3 current=mix(vec3(.055,.122,.155),vec3(.22,.31,.36),.43+brush.r*.38+streak*.24);
  current=mix(current,image,.14+glancing*.17)+.12*smoothstep(.66,.87,streak);
  { ${bedWash} }
  tint=mix(current,tint,calm);
  vec3 baseWash=tint;
  { ${spring} }
  tint=mix(baseWash,tint,smoothstep(855.,859.4,p.z)*(.55-.26*calm));
`;

// Fallback for levels with only the older brook.
const summer = `
  if(p.z<859.4) { ${bedWash} }
  if(p.z>855.) {
    vec3 brook=tint;
    ${spring}
    tint=mix(brook,tint,smoothstep(855.,859.4,p.z));
  }
`;
