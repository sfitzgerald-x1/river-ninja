import * as T from 'three';
import type { Joint } from './model';

// The shoulder's cut-out fibres return early, before the main cloth wash.
export const blossomFur = `
  if(gardenDye==1.) {
    float load=clamp(.15+.44*patches+.23*tips+sun+.35*(split-.5),0.,1.);
    tuft=mix(vec3(.071,.038,.063),vec3(.99,.654,.663),load);
    finishInk(mix(tuft,vec3(1.,.81,.8),.86*flick)+.072*(clump.a-.5));
    return;
  }
`;

// Paint the existing ink channels before paper grain and edge pooling. Never
// use a whole-body tint: it would affect eyes, blade edges and attack cues.
export const gardenWash = (joints: readonly Joint[]) => `
  if(gardenDye==1.) {
    float socket=floor(dye.x+.5);
    float L=clamp(.27+.78*v+.21*stain+.11*fibre,0.,1.);
    vec3 plum=vec3(.183,.052,.108), rose=vec3(.88,.285,.467);
    vec3 blush=vec3(1.,.743,.747);
    if(k==66. || k==67.) {
      col=mix(plum,rose,.87*L);
      if(socket==${joints.indexOf('bow')}.) {
        float drag=smoothstep(.04,.88,st.y+.33*stain+.16*fibre);
        col=mix(mix(plum,vec3(.40,.109,.23),L),k==66.?rose:blush,.1+.65*drag);
      } else if(socket==${joints.indexOf('hips')}. || socket==${joints.indexOf('chest')}.) col=mix(plum,rose,L);
    }
    if(k==68. && socket!=${joints.indexOf('topString')}.) col=mix(rose,blush,L);
    if(k==69.) col=mix(vec3(.055,.024,.039),vec3(.51,.14,.27),L);
    if(k==21.) col=mix(vec3(.49,.091,.21),blush,L);
    // The cleavers and the breeches share a pigment. Only dye the latter.
    if(k==30. && (socket==${joints.indexOf('thighL')}. || socket==${joints.indexOf('thighR')}.))
      col=mix(vec3(.066,.04,.055),vec3(.43,.14,.245),L);
  }
`;

// A soft, broken pool of ink on the snow, parented to the actor's feet.
export function snowShadow(brush: T.Texture) {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { brush: { value: brush }, coverage: { value: 1 } },
    vertexShader: `varying vec2 at;
      void main(){
        at=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `uniform sampler2D brush;
      uniform float coverage;
      varying vec2 at;
      void main(){
        float grain=texture2D(brush,at*1.27).a-.5;
        float pool=length(at*2.-1.)+.21*grain;
        float ink=(1.-smoothstep(.24,.99,pool))*(.46+.39*grain);
        gl_FragColor=vec4(.008,.012,.022,ink*coverage);
      }`,
  });
  const shadow = new T.Mesh(new T.PlaneGeometry(1.94, 1.22), material);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = .019;
  return shadow;
}
