import type { River } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';

// Match the authored courses, not altitude (the palace moves vertically) or
// object identity (prebuilt levels reconstitute the points). Ice is terrain.
export function gardenWater(r: River) {
  if (r.leg !== 4 || r.flow !== 0) return '';
  const { stream, shallow, border } = GARDEN_PLAN;
  const oval = ({x,z,rx,rz}: {x:number;z:number;rx:number;rz:number}) => {
    const half = Math.max(.1, rx-rz);
    return r.points.length === 2 && r.points.every((p,i) =>
      Math.abs(p.x - (x + (i ? half : -half))) < .001 && Math.abs(p.y-z) < .001);
  };
  // Share spring's existing surface petals on the east arm. No additional
  // drifting particle emitters, shader programs, samplers or reflection pass.
  if (oval(shallow) || oval(border.pool) || (r.points.length===border.line.length && border.line.every(([x,z],i) =>
    Math.abs(r.points[i].x-x)<.001 && Math.abs(r.points[i].y-z)<.001))) return spring;
  if (oval(stream.basin) || (r.points.length === stream.line.length && stream.line.every(([x,z],i) =>
    Math.abs(r.points[i].x-x) < .001 && Math.abs(r.points[i].y-z) < .001))) return summer;
  return '';
}

// Paint the submerged stones in world space so the stream and basin meet
// without changing grain. The ripple displaces the bed, not the reflection.
const summer = `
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
  vec3 jade=mix(vec3(.036,.25,.247),vec3(.25,.56,.474),.48+brush.r);
  tint=mix(jade,image,.26+.30*glancing);
  vec2 cell=p.xz*.72;
  vec2 id=floor(cell);
  vec2 bud=fract(id*vec2(.1031,.11369));
  bud+=dot(bud,bud.yx+19.19);
  bud=fract(vec2(bud.x*bud.y,bud.x+bud.y));
  float turn=bud.x*6.283+.6*sin(time*.78+bud.y*8.);
  vec2 drift=vec2(sin(time*.42+bud.y*9.),cos(time*.64+bud.x*8.));
  vec2 q=fract(cell)-.5-(bud-.5)*.52-drift*vec2(.13,.065);
  q=mat2(cos(turn),sin(turn),-sin(turn),cos(turn))*q;
  float d=length(q*vec2(15.,26.))+.3*max(0.,q.x*16.-abs(q.y)*71.);
  float aa=clamp(fwidth(d),.04,.55);
  float petal=(1.-smoothstep(1.-aa,1.+aa,d))*smoothstep(.25,.29,bud.y);
  tint=mix(tint,mix(vec3(.96,.34,.47),vec3(1.,.82,.78),bud.x),petal);
`;
