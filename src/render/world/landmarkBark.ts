import * as T from 'three';
import { boughShade } from './boughShade';
import { createInkMaterial } from '../ink';
import { crownEnd, crownWidth, reduceCrown, thinMaple } from './crown';
import type { FoliageFade } from './foliageFade';

// Across the transported ring, along the limb, pressure. Two transverse
// coordinates avoid a discontinuity where a cylindrical UV wraps around.
export function fibre(out:number[],angle:number,length:number,radius:number,pressure:number) {
  const scale=Math.sqrt(radius);
  out.push(scale*Math.cos(angle),scale*Math.sin(angle),length,pressure);
}

/** Same paper space and longitudinal dry strokes on hand wood and sprigs.
 * Keep the planted positions for depth passes; only move the colour skin. */
export function landmarkInk(graft:boolean, collar:T.Vector3, cherry=true) {
  const ink=createInkMaterial({color:'#ffffff',vertexColors:true,nature:'bark',scale:.85,
    side:graft?T.DoubleSide:T.FrontSide});
  ink.defines={...ink.defines,INK_LANDMARK:1};
  if(graft) Object.assign(ink.defines,{INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth});
  if(cherry) ink.defines.INK_CHERRY_COLLAR=1;
  const old=ink.onBeforeCompile;
  ink.onBeforeCompile=(shader,renderer)=>{
    old.call(ink,shader,renderer);
    shader.uniforms.collar={value:collar};
    shader.vertexShader=`attribute vec4 fibre;
      varying vec4 vFibre;
      #ifndef USE_INSTANCING
        attribute vec3 relief;
      #endif
    `+shader.vertexShader.replace('#include <project_vertex>',`
      vFibre=fibre;
      #ifdef USE_INSTANCING
        inkPos=(instanceMatrix*vec4(position,1.)).xyz;
      #else
        transformed+=relief;
        inkPos=transformed;
      #endif
      #include <project_vertex>`);
    // The kit adds a golden glint to ordinary twig cutouts. These two
    // grafts are broad enough to carry the same dry ink as the parents.
    shader.fragmentShader=boughShade+'varying vec4 vFibre; uniform vec3 collar;\n'+shader.fragmentShader
      .replace('outgoingLight+=vec3(.036,.018,.009)*bristle;', '')
      .replace('#include <opaque_fragment>',`
      float flow=vFibre.z*.14;
      vec2 stria=vFibre.xy+vec2(.025*sin(7.*flow+vFibre.y),.015*cos(12.*flow+vFibre.x));
      float cut=texture2D(inkMap,vec2(flow,1.72*stria.x+.66*stria.y)).g;
      float edge=texture2D(inkMap,vec2(.81*flow,1.34*stria.y-.61*stria.x)).g;
      float dry=smoothstep(.24,.69,cut*.63+edge*.37);
      float rib=sin(37.*stria.x+3.*flow+sin(22.*stria.y));
      float stroke=sin(74.*stria.y+2.*flow+rib);
      float pigment=.4+1.25*dry+.26*rib+.18*stroke;
      #ifdef INK_CROWN_END
        // Cut the hard white glint on the underside of the three
        // sheared sockets. The brown below still takes the sky light.
        outgoingLight=mix(outgoingLight, diffuseColor.rgb*.63, .32);
      #endif
      outgoingLight*=mix(1.,max(.23,pigment),vFibre.w);
      #ifdef INK_CHERRY_COLLAR
        // At the bifurcation both surfaces sample the same continuous
        // flutes and light, not the two unrelated section normals.
        vec3 q=inkPos-collar;
        vec2 dir=q.xz/max(.01,length(q.xz));
        float u=atan(dir.y,dir.x+.00001)+.34-.08*q.y;
        float pressure=smoothstep(-1.32,-.25,q.y)*(1.-smoothstep(.87,2.53,q.y+.14*sin(4.*u)));
        float flute=.51*cos(8.*u+.38*q.y)+.34*sin(13.*u-.4*q.y)+.15*sin(21.*u+1.3*q.y);
        float crack=sin(37.*u+.46*sin(6.*u+q.y)+.18*q.y);
        float ridge=sin(19.*u+.67*sin(q.y+u*8.));
        float depth=clamp(.88+.58*flute+.39*ridge+.34*crack,.15,1.68);
        float hair=texture2D(inkMap,vec2(.12*q.y,4.7*dir.x+3.4*dir.y)).g;
        vec3 sharedWash=vec3(.047,.024,.022)*(.88+.37*dir.x-.1*dir.y)*depth*(.31+.82*bristle+.68*hair);
        // Maintain a warm floor in the shaded elbows, including where
        // the directional shadow cascades cross the underside of a limb.
        vec3 umber=vec3(.046,.026,.021)*(.82+.31*dir.x)*max(.42,pigment);
        outgoingLight=mix(outgoingLight,umber,.54*smoothstep(.45,1.75,q.y));
        outgoingLight=mix(outgoingLight,sharedWash,pressure);
      #endif
      vec3 canopy=inkPos-collar;
      #ifdef INK_CHERRY_COLLAR
        const float dense=1.;
      #else
        const float dense=0.;
        // The den's first fork starts 4 m above the soil, well under
        // the higher three grafts. Its canopy spans twice the distance.
        canopy=(canopy-vec3(0.,4.,0.))*vec3(.69,.48,.69);
      #endif
      outgoingLight*=underCrown(canopy,(normal*mat3(viewMatrix)).y,dense);
      #include <opaque_fragment>`);
    // Keep the silhouette but don't trace the inside of the crotch as a
    // second outline. The scene's depth coverage and Bayer cut are untouched.
    if(cherry) shader.fragmentShader=shader.fragmentShader.replace('#include <colorspace_fragment>',`
      #ifdef INK_TREE_DOOR
        if(groveInkPass) gl_FragColor.a*=1.-.7*pressure;
      #endif
      #include <colorspace_fragment>`);
  };
  return ink;
}

/** These two crowns already have a separate colour draw from joined
 * hardwoods. Keep its indices, placement, fade and original shadow proxy. */
export function landmarkSprig(source:T.BufferGeometry,cherry:boolean,fade:FoliageFade,collar=new T.Vector3()) {
  const ink=landmarkInk(true,collar,cherry);
  fade.bindTree(ink);
  const bark=new T.Color(cherry?'#573d39':'#684b39');
  const geometry=source.clone(),{position,uv}=geometry.attributes;
  const grain:number[]=[],rgb:number[]=[],centre=new T.Vector3(),v=new T.Vector3();
  // branchBrush makes six-point sections. Bury the open end INSIDE
  // the parent instead of showing its rim on the underside of the fork.
  for(let i=0;i<position.count;i+=6) {
    const along=uv.getY(i);
    centre.set(0,0,0);
    for(let j=i;j<i+6;j++) centre.add(v.fromBufferAttribute(position,j));
    centre.multiplyScalar(1/6);
    for(let j=i;j<i+6;j++) {
      const a=uv.getX(j)*2*Math.PI;
      const radius=v.fromBufferAttribute(position,j).distanceTo(centre)*36;
      fibre(grain,a,along*6,radius,.88-.4*along);
      const tone=.94+.31*Math.sin(a*2+along*2)+.17*Math.cos(a);
      rgb.push(tone*bark.r,tone*bark.g,tone*bark.b);
      if(along===0 || along===1) v.copy(centre);
      if(cherry && i<=18) {
        const taper=[0,.38,.58,.82][i/6];
        v.x*=taper; v.z*=taper;
      } else if(i===6) {
        // Set the first elbow back into the shoulder on the long,
        // sheared grafts. Don't disturb a single blossoming knot.
        v.x*=.62; v.z*=.62;
      }
      position.setXYZ(j,v.x,v.y,v.z);
    }
  }
  // Re-apply the same collapse to the moved ring vertices. Slots which
  // used to coincide must still meet exactly at the far handoff.
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geometry.setAttribute('fibre',new T.Float32BufferAttribute(grain,4));
  geometry.computeVertexNormals();
  const far=reduceCrown(geometry,false);
  thinMaple(geometry,far,false);
  source.addEventListener('dispose',()=>{geometry.dispose();far.dispose();ink.dispose();});
  return {ink,geometry,far};
}
