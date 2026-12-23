// Static light on the actual snow and stair. No second surface over the
// ground (combat marks and footprints still follow the walking field).
export const keepersWash=`
#ifdef KEEPERS
  bool indoors(vec3 v) {
    vec2 q=abs(v.xz-vec2(-16.5,850.));
    return v.y>=67.95 && v.y<77.39 &&
      all(lessThanEqual(q, v.y<72.74 ? vec2(5.92,4.85) : vec2(5.18,4.24)));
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
    if(v.x< -22.5 || v.x> -6. || v.z<845. || v.z>855. || v.y>77.39 || v.y<67.96) return base;
    vec3 q=v-vec3(-10.58,68.,852.67);
    float z=abs(q.z);
    if(q.x>=0. && q.y<.1) {
      float cone=1.-smoothstep(1.0,1.42+.15*q.x,z+grain*.23);
      float spill=cone*(1.-smoothstep(0.,4.1,q.x));
      return mix(base,vec3(1.45,.66,.16)*(.9+.47*grain),spill*.77);
    }
    // Two pale shades frame the entrance; a second pool falls through
    // the opening above the head of the flight.
    vec3 d=vec3(q.x,q.y-2.75,z-1.61);
    float door=max(0.,1.-dot(d,d)*.28);
    float light=door*door*(.46+1./(.38+dot(d,d)*12.));
    if(q.x<0.) {
      float well=1.-smoothstep(.87,2.15,z);
      float high=smoothstep(.3,5.8,q.y)*(1.-smoothstep(6.,9.,q.y));
      float shaft=well*(1.-smoothstep(-7.5,-1.,q.x));
      base*=vec3(.91,.75,.59)*(.59+.41*high);
      light+=shaft*(.065+high*high*1.36);
      // Paper shades on the north wall cast small, overlapping pools.
      vec3 s=v-vec3(-12.4,71.66,853.83);
      vec3 t=v-vec3(-15.8,73.7,853.83);
      vec3 u=v-vec3(-19.3,75.82,853.83);
      float nearLamp=min(dot(s,s),min(dot(t,t),dot(u,u)));
      light+=max(0.,1./(.17+nearLamp*3.4)-.055);
      if(abs(finish-5.)<.5) {
        light+=.19;
        if(tint.g>.62 && tint.r>.93) light+=1.4;
      }
    }
    return base+vec3(1.,.44,.081)*light*(.92+.5*grain);
  }
  #ifndef TERRAIN
  vec3 blockFace(vec3 v,vec3 normal,float grain,float pool,bool frozen) {
    float u=abs(normal.z)>.65?v.x:v.z;
    float bed=v.y*1.34+.01*grain;
    float run=u*.54+.45*floor(bed)+.012*pool;
    vec2 st=vec2(run,bed);
    vec2 gap=(.5-abs(fract(st)-.5))*vec2(1.85,.745);
    float cut=min(gap.x,gap.y);
    float joint=smoothstep(.004,.037+min(.07,fwidth(cut)),cut);
    float tone=fract(dot(floor(st),vec2(.359,.681)));
    vec3 stone=vec3(.23,.257,.269)*(.65+.45*tone+.45*grain+.25*pool)*(.47+.53*joint);
    if(!frozen) return stone;
    // Long vertical glaze strokes leave ghost courses beneath. The short
    // pale breaks are trapped air, not the horizontal sheen of the pond.
    vec2 streaks=texture2D(field,vec2(u*.17+grain*.007,v.y*.016)).rg;
    float ridge=smoothstep(.58,.77,streaks.x+.15*pool);
    float hair=smoothstep(.65,.84,streaks.y+.27*grain);
    float vein=fract(1.38*u+.053*v.y+.03*pool+.06*streaks.x);
    float frost=.18+.37*streaks.x+.23*pool+.21*grain+.26*ridge;
    vec3 glaze=mix(vec3(.12,.21,.24),vec3(.63,.74,.76),frost);
    glaze+=.24*hair+.16*(1.-smoothstep(0.,.035,vein))*ridge;
    return mix(stone,glaze,.83+.08*ridge);
  }
  #endif
#endif
`;
