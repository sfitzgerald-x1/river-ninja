import * as T from 'three';
import type { Backdrop } from '../../core/contract';
import { snowAt } from '../../core/snow';

/** Validate once via core. The shader interpolates the same linear altitude
 * band per fragment so cliff faces and tall crowns don't cross in steps. */
export function snowBand(backdrop:Backdrop) {
  const s=backdrop.snow;
  if(s && snowAt({backdrop},s.full)===1) return new T.Vector2(s.line,1/(s.full-s.line));
}

export const snowGLSL=`
  uniform vec2 snowBand;
  float snowAt(float y) { return clamp((y-snowBand.x)*snowBand.y,0.,1.); }
`;

// Sprays are double-sided, often with smoothed or decorative normals. Use
// the visible side of the actual bent blade, not abs(normal.y): a player
// looking up from underneath should still see the dark brush silhouette.
export function frost(material:T.MeshLambertMaterial | T.MeshBasicMaterial,backdrop:Backdrop) {
  const band=snowBand(backdrop);
  if(!band) return;
  const shade=material.onBeforeCompile.bind(material);
  material.defines={...material.defines,FROST:1};
  material.onBeforeCompile=(shader,renderer)=>{
    shade(shader,renderer);
    if (material.defines?.INK_CANE_DRIFT) {
      // Mixed warm and winter stands share both distance batches. Blue is
      // a pose selector, green remains available for sight-line fading.
      shader.vertexShader=`attribute vec3 loadedTip, loadedWash;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          bool laden=instanceColor.b>.5;
          transformed=laden ? loadedTip : position;
          vColor.rgb=laden ? loadedWash : color.rgb;`);
      // Reserve white along the clumps even when seen from underneath.
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight=mix(outgoingLight,vec3(.81,.9,1.),.86*smoothstep(.4,.78,vColor.b));
        #include <opaque_fragment>`);
    }
    shader.uniforms.snowBand={value:band};
    shader.vertexShader=`varying vec3 snowPos;\n${shader.vertexShader}`.replace('#include <project_vertex>',`
      snowPos=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>`);
    shader.fragmentShader=`varying vec3 snowPos;\n${snowGLSL}\n${shader.fragmentShader}`
      .replace('#include <alphatest_fragment>',`
        float up=normalize(cross(dFdx(snowPos),dFdy(snowPos))).y;
        #include <alphatest_fragment>`)
      .replace('#include <opaque_fragment>',`
        #ifdef INK_BLOOM
          // Catch snow across entire sprays, not every individual cutout.
          // Their drooping lower edges retain the rose underpainting.
          float cap=smoothstep(.35,.74,vSpray+.39*(wet.r-.5)+.23*(wet.g-.5)+.09*up);
          float load=snowAt(snowPos.y);
          vec3 pink=outgoingLight*vec3(1.,.75,.84);
          vec3 snow=mix(vec3(.49,.61,.76),vec3(1.,.99,.965),cap);
          outgoingLight=mix(outgoingLight,mix(pink,snow,cap),load);
        #else
        #ifdef INK_NEEDLE
          // Reuse the loaded pine's existing pooled ink, not another sampler.
          float tuft=clamp(.41+1.72*(wet.r-.5)+.88*(wet.g-.5)+.23*inkPos.y,0.,1.);
        #else
          float tuft=smoothstep(.025,.31,diffuseColor.g);
        #endif
        float drift=smoothstep(.06,.61,up)*smoothstep(.09,.76,tuft+.13*up);
        // Preserve the loose needle strokes, with cooler ink in the hollows.
        float paper=smoothstep(.29,1.,.84*tuft+.26*up);
        vec3 ice=mix(vec3(.24,.345,.48),vec3(.98,.975,.93),paper);
        outgoingLight=mix(outgoingLight,ice,.92*snowAt(snowPos.y)*drift);
        #endif
        #include <opaque_fragment>`);
  };
}
