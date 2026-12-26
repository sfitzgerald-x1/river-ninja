import { gardenGLSL } from './gardenSeasons';
import { keepersWash } from './keepersWash';

/** The garden's own passages of the wash in pigment.ts, as they stand in it. Without a court none of its defines is
 * set, so the preprocessor drops them all: they come with the rest of the garden instead (gardenBundle.ts). */
export const gardenPigment={
  seasons:gardenGLSL,
  keepers:keepersWash,
  /** seasonal soil under the paving, shadow and frost */
  soil:`
            // Let paving, shadow, contact ink and frost all land over the
            // seasonal soil, retaining the fine tooth of the existing wash.
            if(season.a<1.) {
              float clump=smoothstep(-.12,.2,stain+.65*grain+.36*pool);
              float moss=smoothstep(.26,.68,clump+.37*(dry.g-dry.b)+.76*marks);
              vec3 turf=season.r*mix(vec3(.139,.223,.052),vec3(.044,.106,.047),moss)
                       +season.g*mix(vec3(.55,.234,.048),vec3(.214,.092,.038),moss)
                       +season.b*mix(vec3(.39,.525,.165),vec3(.169,.298,.117),moss);
              turf*=.68+.52*dry.r+.43*grain+.27*pool-.36*marks;
              // Break up the drifts with patches of open moss; leave the
              // larger, individually folded leaves to the moving tree batch.
              #ifdef PACKED_PETALS
                float dabs=texture2D(field,.5*(p.xz*.185+.024*fine.r)).a;
              #else
                float dabs=texture2D(gardenStrokes,p.xz*.185+.024*fine.r).r;
              #endif
              vec3 fallen=season.r*vec3(.53,.42,.079)+season.g*vec3(1.,.35,.014)+season.b*vec3(.95,.54,.59);
              turf+=fallen*(dabs*(1.18-.75*clump)+.23*flecks);
              col+=.94*(1.-slope)*(1.-road)*(turf-(1.-season.a)*col);
            }
`,
  /** paving, cover stones and laid blocks, ahead of the ordinary rock */
  stone:`
          if(finish< -7.5) {
            paperInk=stonePaving(p,N,grain,pool);
          } else if(finish< -6.5) {
            // The cover's baked patina follows the dipping beds and shaded
            // face. Ordinary bank and crossing stones keep their own wash.
            vec2 stain=texture2D(field,.32*p.xz+vec2(.19,-.23)*p.y).rg;
            float height=clamp((p.y-pagodaFoot.y)*.52,0.,1.);
            float moss=smoothstep(.52,.79,.49*N.y+.48*height+.84*(stain.g-.5)+.72*grain+.44*pool);
            float bed=1.;
            if(tint.b>.6) {
              moss=smoothstep(.46,.92,tint.g+.21*N.y+.63*(stain.g-.5)+.55*grain+.31*pool);
              bed=.38+1.12*tint.r;
            }
            vec3 rock=mix(vec3(.108,.117,.139)*bed,vec3(.144,.181,.044),moss);
            paperInk=rock*(.39+.47*stain.r+.53*level+.47*pool+.63*grain);
          } else if(finish< -5.5) {
            paperInk=blockFace(p-pagodaFoot,N,grain,pool);
            nib=.64;
          } else
`,
  /** the slate cliffs outside its three walls */
  slate:`
            // The four-season garden has no lake retaining wall. Outside its
            // north, east and west walls the steep ground is natural slate.
            // Do not carry the old island's masonry or cornice onto it.
            vec2 courtUV=(p.xz-gardenBounds.xy)*gardenBounds.zw;
            // The outer spurs start just south of the terrace. Keep snow
            // on their flat tops, and break it where rock reaches the lip.
            if(p.z>820. && (courtUV.y>1. || courtUV.x<0. || courtUV.x>1.)) {
              float crag=rockFace*(1.-smoothstep(.62,.8,plane.y));
              // The recessed shoulders are mostly snow-painted, although
              // they lean toward the gorge. Carry faults across that lip
              // before the grade levels out, not across a flat snowfield.
              float lip=smoothstep(.51,.69,N.y)*max(surfaceMix.b,1.-smoothstep(.945,.99,plane.y));
              #ifdef WALKING_PATHS
                lip*=1.-mask;
              #endif
              // One oblique projection across all three sides: tilted beds
              // climb the flanks, then slip where they hit a cross fault.
              float along=p.x+.83*p.z;
              float dip=p.y+.41*p.x-.32*p.z;
              vec3 drag=texture2D(field,vec2(along-.21*p.y,dip*.55)*.013).rgb;
              float fold=along-.31*p.y+2.7*sin(.21*along+.041*p.y)+1.3*sin(.36*p.x-.18*p.z);
              float strike=.086*fold+.63*drag.r+.044*grain;
              float split=fract(strike);
              float scour=lip*smoothstep(.22,.56,drag.g+.32*sin(.75*fold)+.27*grain);
              crag=max(crag,scour)*smoothstep(820.,834.,p.z);
              float bed=.078*dip+.44*floor(strike)+.51*abs(split-.34)
                       +.32*sin(.113*along)+.78*drag.r+.074*pool;
              float seam=fract(bed);
              vec3 wash=texture2D(field,vec2(.034*fold,.026*dip)).rgb;
              float brush=wash.g+.35*grain+.22*pool;
              float joint=min(split,1.-split);
              float cleft=min(joint,.8*min(seam,1.-seam)+.12*(wash.r-.4));
              float dry=smoothstep(.32,.65,brush+.25*drag.b);
              float crack=1.-smoothstep(.002,.024+.054*dry,cleft);
              float side=smoothstep(.05,.33,split+.07*grain);
              float facet=.34*side+.29*seam+.35*level+.24*(drag.g-.5)+.16*grain;
              vec3 slate=mix(vec3(.016,.029,.044),vec3(.18,.242,.281),smoothstep(.33,.79,facet));
              slate*=.72+.29*dry+.21*wash.r-.52*wash.b;
              slate*=1.-.88*crack;
              paperInk=mix(paperInk,slate,crag);
              // Ledges take a torn white lip. The snow hangs farther down
              // the upturned facets and skips over the vertical fractures.
              float catchment=.36*plane.y+.63*drag.g+.35*wash.r+.13*grain;
              float ledge=smoothstep(.68,.84,seam+.19*dry)*(1.-smoothstep(.95,.995,seam));
              float rim=ledge*smoothstep(.46,.77,catchment)*smoothstep(.02,.13,joint);
              float dust=smoothstep(.81,1.05,catchment+.12*dry-.35*crack);
              depth=mix(depth,snow*max(.97*rim,.87*dust)*(1.-.93*scour),crag);
              sunlitRim=crag*rim*(1.-scour);
            }
`,
  /** paths, cedar boards and the pagoda light, over the finished colour */
  floor:`
          vec3 tower=p-pagodaFoot;
          #ifdef TERRAIN
            #if defined(GARDEN_LIGHT) && defined(FROST) && defined(RAKED_GRAVEL)
              // The comb already caught powder between its teeth. Keep the
              // snow's paper protection but use the raked wash and its shadow,
              // not a solid drift or the darker lighting for exposed earth.
              if(newLook && gravel>0.) {
                vec3 sand=col*mix(vec3(1.),shadow,.71);
                gl_FragColor.rgb=mix(gl_FragColor.rgb,sand,gravel);
              }
            #endif
            vec2 gardenUV=(p.xz-gardenRect.xy)/gardenRect.zw;
            if(all(lessThan(abs(gardenUV-.5),vec2(.5))) && abs(tower.y)<.6) {
              vec3 plate=texture2D(gardenPaving,gardenUV).rgb;
              if(plate.b>.04) {
                float stepEdge=plate.b+.28*grain+.13*pool;
                vec3 stone=vec3(.31,.296,.251)*(.96+.36*pool+.49*grain);
                stone*=.46+.54*smoothstep(.45,.71,stepEdge);
                gl_FragColor.rgb=mix(gl_FragColor.rgb,stone*shadow*ground.r,smoothstep(.32,.51,stepEdge));
              }
              float edge=plate.r+.24*grain+.12*pool;
              float laid=smoothstep(.39,.61,edge);
              vec3 flags=flagstones(p.xz,fine.rg,grain);
              fitSeal(flags,p.xz,fine.g);
              flags*=vec3(.79,.72,.67);
              flags*=mix(.64,1.,smoothstep(.58,.76,edge))*(.9+.18*grain+.32*pool);
              gl_FragColor.rgb=mix(gl_FragColor.rgb,flags*shadow*ground.r,.92*laid);
              gl_FragColor.rgb+=vec3(.88,.34,.066)*plate.g;
            }
            if(indoors(tower)) gl_FragColor.rgb=cedarFloor(tower,grain);
          #elif defined(FROST) && defined(WELDED)
            #ifdef GARDEN_LIGHT
              // Green strokes in the summer beds (culms, leaves, moss).
              // Keep their joints dark without a white rim on every stalk.
              if(newLook && abs(finish-5.)<.5 && season.r>0.) {
                float leaf=season.r*smoothstep(.01,.055,tint.g-max(tint.r,tint.b));
                vec3 ink=gl_FragColor.rgb;
                gl_FragColor.rgb=mix(ink,.53*ink+.13*ink.g,leaf);
              }
            #endif
            if(plank>.5 && N.y>.9) {
              if(indoors(tower)) gl_FragColor.rgb=cedarFloor(tower,grain);
              else if(abs(tower.y-4.765)<.01 && abs(tower.x)<9.41 && abs(tower.z)<8.01) {
                float board=tower.z*2.;
                float width=max(.001,fwidth(board));
                float seam=1.-smoothstep(.0,.024+width,.5-abs(fract(board)-.5));
                gl_FragColor.rgb*=1.-.39*seam*.024/(.024+width);
              }
            }
          #endif
          gl_FragColor.rgb=curtainLight(gl_FragColor.rgb,tower,grain);
`,
};
