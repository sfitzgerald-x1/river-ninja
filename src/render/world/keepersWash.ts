import * as T from 'three';
import type { Level } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { gardenPaths } from '../../world/journey/palace/gardenPartsData';
import { doorPlaces } from '../../world/journey/palace/gardenDoorsData';
import { palaceLift } from '../../world/journey/palace/courtData';
import { gardenPath, sealJoints } from './gardenPath';
import { winterGravel } from './gardenGravel';

export function dressGarden(level:Level,ground:T.ShaderMaterial,forms:T.ShaderMaterial) {
  const lift=palaceLift(level), [x,z]=GARDEN_PLAN.pagoda;
  const origin=new T.Vector3(x,GARDEN_PLAN.floor+lift,z);
  const light={value:1};
  for(const material of [ground,forms]) {
    material.uniforms.pagodaLight=light;
    material.defines.KEEPERS=1;
    material.uniforms.pagodaFoot={value:origin};
  }
  const {x0,x1,z0,z1}=GARDEN_PLAN.terrace.floor;
  forms.uniforms.terraceEdges={value:new T.Vector4(x0,z0,x1,z1)};
  Object.assign(ground.uniforms,gardenPath(gardenPaths()));
  if(level.solids.some(s=>s.tag==='garden-set-rock')) {
    ground.defines.RAKED_GRAVEL=1;
    Object.assign(ground.uniforms,winterGravel().wash());
  }
  return lift;
}

function gateFace(group:2|3) {
  const {at:[x,z]}=GARDEN_PLAN.doors.places.find(p=>p.group===group)!;
  return `vec2(${x.toFixed(3)},${z.toFixed(3)})`;
}

// The season map ends at the garden wall, not the backs of the rooms.
// Use the full roof footprints (including the passages before the hinges),
// with 1 mm for interpolated edges. Leave the decks above them exposed.
const gateRoofs=doorPlaces().map(({group,room:{x0,x1,z0,z1}})=>{
  const {high,stone}=GARDEN_PLAN.doors;
  const ceiling=group===4?stone.axle+stone.mouth:high;
  const centre=`vec2(${((x0+x1)/2).toFixed(3)},${((z0+z1)/2).toFixed(3)})`;
  const half=`vec2(${((x1-x0)/2+.001).toFixed(3)},${((z1-z0)/2+.001).toFixed(3)})`;
  return `(height<${ceiling.toFixed(3)} && all(lessThanEqual(abs(p.xz-${centre}),${half})))`;
}).join(' ||\n      ');

// Pagoda-local light, on the actual snow and stair. Combat marks and
// footprints still follow the walking field; there is no extra depth pass.
export const keepersWash=`
#ifdef KEEPERS
  uniform vec3 pagodaFoot;
  uniform float pagodaLight;
  #ifdef TERRAIN
    uniform vec4 gardenRect;
    uniform sampler2D gardenPaving;
    ${sealJoints}
    #ifdef RAKED_GRAVEL
      uniform sampler2D rakeBed;
      uniform vec4 rakeBounds;
      float rake(inout vec3 ink,inout float depth,vec2 point,float grain,float pool,float contact) {
        vec2 uv=(point-rakeBounds.xy)/rakeBounds.zw;
        if(any(greaterThan(abs(uv-.5),vec2(.5)))) return 0.;
        vec2 bed=texture2D(rakeBed,uv).rg;
        float cover=smoothstep(.46,.54,bed.r);
        float ripple=bed.g-.5;
        float moss=smoothstep(.76,.91,bed.r+.1*grain);
        vec3 grit=vec3(.48,.436,.384)*(.95+1.55*ripple+.4*grain+.33*pool);
        vec3 tuft=vec3(.13,.18,.052)*(.91+1.25*grain+pool);
        ink=mix(ink,mix(grit,tuft,moss)*(.42+.58*contact),cover);
        float frost=smoothstep(-.16,.18,grain+.52*pool-.25*ripple);
        depth*=mix(1.,(.06+.32*frost)*(1.-.87*moss),cover);
        return cover;
      }
    #endif
  #endif
  bool underGateRoof(vec3 p) {
    float height=p.y-pagodaFoot.y;
    return height>=-.05 && (${gateRoofs});
  }
  bool indoors(vec3 q) {
    return q.y>=-.05 && q.y<9.39 &&
      all(lessThanEqual(abs(q.xz), q.y<4.74 ? vec2(5.92,4.85) : vec2(5.18,4.24)));
  }
  vec3 cedarFloor(vec3 pos,float grain) {
    float row=floor(pos.z*2.);
    vec2 q=vec2(pos.x*.23+fract(row*.382),pos.z*2.);
    float cut=min(.17,fwidth(q.y));
    vec2 edge=abs(fract(q)-.5);
    float seam=1.-smoothstep(.477-cut,.5,max(edge.y,edge.x-.014));
    float fibre=texture2D(field,vec2(.08*pos.x,pos.z*1.6)).g;
    float tone=.62+.32*fibre+.25*fract(9.7*row)+.45*grain;
    return vec3(.34,.161,.073)*tone*(.38+.62*seam);
  }
  vec3 curtainLight(vec3 base, vec3 v, float grain) {
    #ifndef TERRAIN
      // The lit paper, including the screens and all five ranks of corner
      // lanterns, shares finish 5 with other lamps. Confine dusk to the tower.
      if(abs(finish-5.)<.5 && abs(v.x)<9.41 && abs(v.z)<8.01 && v.y>0.) {
        vec3 unlit=mix(vec3(.034,.043,.064),vec3(.14,.153,.164),tint.g);
        if(tint.g<.08) unlit=vec3(.096,.013,.012); // unlit vermilion silk
        base=mix(unlit*(.91+.36*grain),base,pagodaLight);
      }
    #endif
    // Pool light on the actual roots and dark wood; the paper lamps
    // stay lit when the pagoda dims. Petals continue over the path.
    vec2 binding=v.xz+pagodaFoot.xz-vec2(${GARDEN_PLAN.berserkerGate.x.toFixed(2)},${GARDEN_PLAN.berserkerGate.z.toFixed(2)});
    #ifdef TERRAIN
      vec2 garden=v.xz+pagodaFoot.xz;
      vec2 autumn=garden-${gateFace(3)},summer=garden-${gateFace(2)};
      // The east room lies outside the field's snow border. Stain its
      // actual ground rather than laying planks through the spawn floor.
      if(binding.x>.0 && binding.x<${(GARDEN_PLAN.berserkerGate.back-GARDEN_PLAN.berserkerGate.x).toFixed(2)} && abs(binding.y)<${GARDEN_PLAN.berserkerGate.half.toFixed(2)}) {
        float shade=smoothstep(.0,4.,binding.x);
        base=cedarFloor(v,grain)*(.84-.59*shade);
      }
      if(abs(binding.x+5.5)<7. && abs(binding.y)<8.) {
        float noise=texture2D(field,binding*.14).r-.5;
        float reach=length(binding*vec2(.91,1.2))+2.9*noise+grain;
        float cover=(1.-smoothstep(3.7,10.1,reach))*smoothstep(-1.5,0.,-binding.x);
        base=mix(base,vec3(.81,.32,.35)*(.85+.57*grain+.51*noise),cover);
      } else if(abs(autumn.x)<7. && abs(autumn.y-1.5)<8.) {
        vec2 q=autumn;
        float noise=texture2D(field,q*.18).r-.5;
        float cover=1.-smoothstep(3.1,8.,length(q*vec2(1.26,.86))+noise*2.6+grain);
        float hall=1.-smoothstep(-.6,.15,q.y);
        cover=max(cover,hall*(1.-smoothstep(2.8,3.,abs(q.x))));
        base=mix(base,vec3(.52,.087,.017)*(.77+.48*grain+noise*.38)*(1.-.56*hall),cover);
      } else if(abs(summer.x)<6. && abs(summer.y-3.)<4.) {
        vec2 q=summer;
        float wet=1.-smoothstep(1.5,5.8,length(vec2(abs(q.x)-3.,q.y))+grain);
        base=mix(base,vec3(.09,.135,.048)*(.52+grain),wet*smoothstep(1.3,2.6,abs(q.x)));
      }
    #else
      if(abs(binding.x+3.)<4. && abs(binding.y)<7.) {
        vec3 d=vec3(binding.x+.14,v.y-1.98,abs(binding.y)-3.79);
        float glow=max(0.,1./(.43+dot(d,d)*9.)-.072);
        base+=vec3(1.,.53,.136)*glow*(.77+.36*grain);
      }
    #endif
    if(v.x< -6. || v.x>10.5 || abs(v.z)>5. || v.y>9.39 || v.y<-.04) return base;
    vec3 q=v-vec3(5.92,0.,2.67);
    float z=abs(q.z);
    if(q.x>=0. && q.y<.1) {
      float cone=1.-smoothstep(1.0,1.42+.15*q.x,z+grain*.23);
      float spill=cone*(1.-smoothstep(0.,4.1,q.x));
      return mix(base,vec3(1.45,.66,.16)*(.9+.47*grain),spill*.77*pagodaLight);
    }
    vec3 d=vec3(q.x,q.y-2.75,z-1.61);
    float door=max(0.,1.-dot(d,d)*.28);
    float light=door*door*(.46+1./(.38+dot(d,d)*12.));
    if(q.x<0.) {
      float well=1.-smoothstep(.87,2.15,z);
      float high=smoothstep(.3,5.8,q.y)*(1.-smoothstep(6.,9.,q.y));
      float shaft=well*(1.-smoothstep(-7.5,-1.,q.x));
      // Window light leaves a cool separation between cedar risers and
      // pale treads even when the three paper lamps have gone out.
      base=mix(base*vec3(.55,.68,.82)+vec3(.012,.019,.029),
               base*vec3(.91,.75,.59)*(.59+.41*high),pagodaLight);
      light+=shaft*(.065+high*high*1.36);
      // Three paper shades on the north wall above the cedar flight.
      vec3 s=v-vec3(4.1,3.66,3.83);
      vec3 t=v-vec3(.7,5.7,3.83);
      vec3 u=v-vec3(-2.8,7.82,3.83);
      float nearLamp=min(dot(s,s),min(dot(t,t),dot(u,u)));
      light+=max(0.,1./(.17+nearLamp*3.4)-.055);
      if(abs(finish-5.)<.5) {
        light+=.19;
        if(tint.g>.62 && tint.r>.93) light+=1.4;
      }
    }
    return base+vec3(1.,.44,.081)*light*pagodaLight*(.92+.5*grain);
  }
  #ifndef TERRAIN
  uniform vec4 terraceEdges;
  vec3 stonePaving(vec3 v,vec3 normal,float grain,float pool) {
    vec3 stone=tint.rgb*(.81+.32*grain+.23*pool);
    if(normal.y<.9) return stone*.76;
    vec2 q=(v.xz-terraceEdges.xy)/vec2(2.125,1.125);
    q.x+=.5*mod(floor(q.y),2.);
    vec2 gap=(.5-abs(fract(q)-.5))*vec2(2.125,1.125);
    float cut=min(gap.x,gap.y)+.008*grain;
    float width=min(.07,fwidth(cut));
    float joint=smoothstep(.001,.014+width,cut);
    float face=fract(dot(floor(q),vec2(.391,.723)));
    stone*=(.92+.15*face)*(.6+.4*joint);
    vec2 rim=min(v.xz-terraceEdges.xy,terraceEdges.zw-v.xz);
    float edge=min(rim.x,rim.y);
    if(edge>=0.) {
      float moss=1.-smoothstep(.03,.43,edge+.37*grain+.27*pool);
      stone=mix(stone,vec3(.124,.177,.043),moss*(.52+.41*(1.-joint)));
      // Scattered ochre leaves, caught in the seams and against the rail.
      vec2 cell=v.xz*2.4;
      vec3 seed=texture2D(field,(floor(cell)+.5)/127.).rgb;
      vec2 leaf=fract(cell)-.5-.66*(seed.rg-.5);
      leaf=mat2(.8,.6,-.6,.8)*leaf;
      float fleck=1.-smoothstep(.084,.14,abs(leaf.x)+2.3*abs(leaf.y));
      stone=mix(stone,mix(vec3(.20,.25,.046),vec3(.69,.275,.026),seed.g),fleck*smoothstep(.58,.72,seed.b+.16*moss));
    }
    return stone;
  }
  vec3 blockFace(vec3 v,vec3 normal,float grain,float pool) {
    float u=abs(normal.z)>.65?v.x:v.z;
    float bed=v.y*1.34+.01*grain;
    float run=u*.54+.45*floor(bed)+.012*pool;
    vec2 st=vec2(run,bed);
    vec2 gap=(.5-abs(fract(st)-.5))*vec2(1.85,.745);
    float cut=min(gap.x,gap.y);
    float joint=smoothstep(.004,.037+min(.07,fwidth(cut)),cut);
    float tone=fract(dot(floor(st),vec2(.359,.681)));
    return vec3(.23,.257,.269)*(.65+.45*tone+.45*grain+.25*pool)*(.47+.53*joint);
  }
  #endif
#endif
`;
