import * as T from 'three';
import type { Backdrop } from '../../core/contract';
import { snowAt } from '../../core/snow';

/** Validate once via core. The shader interpolates the same linear altitude
 * band per fragment so cliff faces and tall crowns don't cross in steps. */
export function snowBand(backdrop:Backdrop) {
  const s=backdrop.snow;
  if(s && snowAt({backdrop},s.full)===1) return new T.Vector2(s.line,1/(s.full-s.line));
}

// Use the same pass on the close sprays and their distant silhouette.
export function frost(material:T.MeshLambertMaterial | T.MeshBasicMaterial,backdrop:Backdrop) {
  const band=snowBand(backdrop);
  if(!band) return;
  const shade=material.onBeforeCompile.bind(material);
  material.defines={...material.defines,FROST:1};
  material.onBeforeCompile=(shader,renderer)=>{
    shade(shader,renderer);
    shader.uniforms.snowBand={value:band};
    shader.vertexShader=`varying float frostHeight;\n${shader.vertexShader}`.replace('#include <project_vertex>',`
      frostHeight=(modelMatrix*instanceMatrix*vec4(transformed,1.)).y;
      #include <project_vertex>`);
    shader.fragmentShader=`varying float frostHeight; uniform vec2 snowBand;\n${shader.fragmentShader}`.replace('#include <opaque_fragment>',`
      float snow=clamp((frostHeight-snowBand.x)*snowBand.y,0.,1.);
      float drift=smoothstep(.03,.33,diffuseColor.g);
      outgoingLight=mix(outgoingLight,vec3(.71,.8,.87)*(.65+.46*drift),snow*(.39+.55*drift));
      #include <opaque_fragment>`);
  };
}
