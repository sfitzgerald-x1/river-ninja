// A wash on the walkable heightfield, not a water plane. Keep the ice in
// world space, including its cracks: the only moving stroke is the sky sheen.
export const iceWash=`
  #ifdef LAKE_ICE
    varying vec2 freeze; // coverage and distance from either shoreline
    uniform vec3 winterCherry; // centre in XZ, scale (0 without an island)
    uniform vec2 islandY; // level of the ice, height of the island
    vec2 floe(vec2 uv) {
      vec2 cell=floor(uv), f=fract(uv);
      float first=8., next=8.;
      for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
        vec2 k=vec2(float(i),float(j));
        vec3 h=fract((cell+k).xyx*vec3(.1031,.103,.0973));
        h+=dot(h,h.yzx+33.33);
        vec2 offset=.12+.76*fract((h.xx+h.yz)*h.zy);
        vec2 v=k+offset-f;
        float dist=dot(v,v);
        next=min(next,max(first,dist)); first=min(first,dist);
      }
      return vec2(sqrt(next)-sqrt(first),first);
    }
    vec3 lake(vec3 paper, vec2 pos, float height, vec3 eye, float pool, vec3 dry, float grain, float aa) {
      float pressure=pool+.29*grain+.33*(dry.r-.5);
      float edge=smoothstep(.16,.93,freeze.x+.74*pressure);
      // Stretch the ink sheet's split bristles along the prevailing wind.
      // Explicit mip inside the ice-only branch; no sampling on dry ground.
      vec2 wind=pos*mat2(.068,.017,-.033,.127);
      vec3 brush=textureLod(field,wind+.031*pressure,max(0.,log2(aa*76.+.001))).rgb;
      float deep=smoothstep(.07,.94,freeze.y+.37*pressure);
      vec2 q=pos+vec2(.47*pressure,.24*grain+.18*pool+.12*(brush.g-.5));
      vec2 cut=floe(q*mat2(.19,.047,-.071,.255));
      // Let the fine nib peter out before the cracks become subpixel.
      float width=.007+.004*dry.r;
      float split=(1.-smoothstep(.0,width+aa*.22,cut.x))*width/(width+.11*aa);
      float vein=(1.-smoothstep(.008,.053+.17*aa,cut.x))*smoothstep(-.16,.22,pressure);
      float skim=1.-smoothstep(.09,.69,abs(eye.y));
      float haze=smoothstep(-.22,.22,pressure+.61*(brush.r-.5)+.18*cut.y);
      vec3 slate=mix(vec3(.19,.255,.28),vec3(.047,.079,.11),deep);
      vec3 celadon=mix(vec3(.56,.69,.64),vec3(.22,.35,.345),deep);
      vec3 glass=mix(slate,celadon,haze);
      glass=mix(glass,vec3(.67,.71,.73),skim*(.21-.12*deep));
      // A blurred upside-down pink brush mass, distorted by the frozen
      // surface. No extra camera or sharp mirror on opaque, abraded ice.
      if(winterCherry.z>0.) {
        vec2 delta=(winterCherry.xy-pos)/winterCherry.z;
        vec2 ray=normalize(eye.xz+vec2(.0001));
        float along=dot(delta,ray);
        vec2 view=vec2(dot(delta,vec2(ray.y,-ray.x)),along*abs(eye.y)-5.2*length(eye.xz));
        float tint=(1.-smoothstep(1.4,5.5,length(view)+1.7*pressure))*smoothstep(0.,2.,along);
        glass=mix(glass,vec3(.64,.39,.44),tint*.22);
        glass*=.83+.17*smoothstep(2.,7.,length(delta));
      }
      glass*=1.-.46*vein;
      float broken=smoothstep(.18,.59,brush.g+.84*pressure);
      glass+=vec3(.88,.94,.96)*split*(.17+.94*broken);
      float blown=.69*brush.b+.76*(brush.r-.5)+.37*(brush.g-.5);
      float frost=smoothstep(.13,.49,blown+.71*pressure+.22*vein+.23*(1.-deep));
      vec3 wash=mix(paper,glass,edge*(1.-(.88-.29*deep)*frost));
      // A fractured basalt belt follows the actual mound, not a second
      // raised ring of meshes. Snow covers the summit and settles in seams.
      float radius=distance(pos,winterCherry.xy);
      if(winterCherry.z>0. && radius<6.5) {
        float h=(height-islandY.x)/islandY.y;
        vec2 shelf=floe(q*vec2(.91,1.17)+.39*pressure);
        float bank=1.-smoothstep(4.,6.5,radius);
        float facet=smoothstep(.009,.15,shelf.x);
        float rock=clamp(.26+.56*facet+.36*pool+.44*grain-.43*shelf.y,.0,1.);
        vec3 slateBed=mix(vec3(.009,.014,.022),vec3(.14,.18,.21),rock*rock);
        float cornice=h+.34*pressure+.19*(1.-facet)+.28*(shelf.y-.3);
        float snow=smoothstep(.56,.78,cornice);
        float flank=smoothstep(.012,.085,h+.04*pressure);
        float lead=bank*(1.-smoothstep(.05,.47,freeze.y+.26*pressure));
        vec3 thin=glass*.24+vec3(.012,.026,.032)+split*.51;
        wash=mix(wash,thin,lead);
        wash=mix(wash,mix(slateBed,paper,snow),bank*flank);
      }
      return wash;
    }
  #endif
`;
