import * as T from 'three';
import type { Joint } from './model';

// Cloth and the crossed lapel use the same dye on both troop cuts. Keep
// black outlines, masks, obi, weapon highlights and warnings on their own inks.
export const troopWash = `
  #if defined(RIVAL) && !defined(HULL)
    void troopWash(float light, out vec3 silk, out vec3 trim) {
      vec3 shade, lit;
      if (gardenDye == -1.) {
        shade=vec3(.49,.035,.22); lit=vec3(1.,.51,.73); trim=vec3(1.,.81,.83);
      } else if (gardenDye == -2.) {
        shade=vec3(.016,.15,.086); lit=vec3(.31,.69,.36); trim=vec3(.93,.90,.68);
      } else if (gardenDye == -3.) {
        shade=vec3(.56,.18,.013); lit=vec3(1.,.62,.064); trim=vec3(1.,.85,.48);
      } else {
        shade=vec3(.023,.185,.425); lit=vec3(.31,.79,.98); trim=vec3(.89,.98,1.);
      }
      silk=mix(shade,lit,light);
      trim*=.63+.37*light;
    }
  #endif
`;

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
  if(gardenDye==2.) {
    float socket=floor(dye.x+.5);
    bool helm=socket==${joints.indexOf('hood')}.;
    bool chest=socket==${joints.indexOf('chest')}.;
    bool yoke=chest && abs(rest.x)>.19 && rest.y>.11;
    vec3 bone=mix(vec3(.69,.602,.452),paper,.31+.69*v+.19*fibre);
    if(k==2. && (helm || chest || socket==${joints.indexOf('hips')}.)) col=bone;
    if(k==10.) {
      float lap=clamp(.18+.77*v+.24*stain+.16*fibre+(yoke?.085:0.),0.,1.);
      vec3 pine=vec3(.202,.362,.162);
      col=mix(vec3(.021,.078,.043),pine,lap);
      if(yoke || helm) {
        float rim=yoke?abs(rest.y-.392):min(abs(rest.y-.168),abs(rest.y-.393));
        float trim=1.-smoothstep(.003,.012,rim+.004*fibre);
        col=mix(col,bone,trim*(.78+.17*grain));
      }
      if(yoke) {
        // Twisted pairs of bone ties through the lames, front and back.
        float t=(rest.y-.16)/.07;
        float cord=abs(abs(abs(rest.x)-.32+.021*t)-.044);
        float stitch=1.-smoothstep(.004,.008,cord+.002*sin(12.*t));
        float knots=1.-smoothstep(.26,.39,abs(fract(t+.5)-.5));
        col=mix(col,bone,stitch*knots*smoothstep(.122,.155,abs(rest.z)));
      }
    }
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
