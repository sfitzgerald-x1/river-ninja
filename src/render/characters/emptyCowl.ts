import * as T from 'three';
import { Brush, type Ring } from './model';
import { orderedFade, type Washes } from './paint';

// End of the middle talon, also sampled by the swipe trail.
export const cowlTip = [0, -0.286, -0.036] as const;

const [black, slate, blue, ice, , fire, white, voidInk, gold, silver, rim, shred, halo, earth, mote] =
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const palette = ['090f20', '233654', '287fbb', '83d6ff', 'cad9dd', '57cfff', 'efffff', '020816', 'f3c372',
  '7a95ac', 'bef1ff', '182940', '389dff', '44bcff', '89e6ff'].map(hex => new T.Color('#' + hex).convertLinearToSRGB());

function hood(b: Brush) {
  b.joint = 'hood';
  b.loft(black, [
    [0, -0.43, -0.09, 0.32, 0.2], [0, -0.22, -0.06, 0.35, 0.29], [0, 0.02, -0.04, 0.309, 0.31],
    [0, 0.24, -0.07, 0.243, 0.28], [0.025, 0.336, -0.14, 0.14, 0.15], [0.21, 0.369, -0.269, 0.001],
  ], 24, 0.014);
  // A single black opening, no face planes or outlines behind the eyes.
  b.oval(voidInk, 0, -0.067, 0.136, 0.266, 0.344, 0.189, 0, 24);
  // The hood is folded forward over a deep recess. Keep a broad strip of
  // pale sky along its turn, visible even against the gate at 15 metres.
  const fold: Ring[] = [
    [-0.405, -0.407, 0.019, 0.005], [-0.296, -0.192, 0.144, 0.072], [-0.277, 0.036, 0.224, 0.062],
    [-0.222, 0.19, 0.277, 0.052], [-0.122, 0.298, 0.279, 0.067], [0.01, 0.35, 0.253, 0.069],
    [0.141, 0.288, 0.256, 0.062], [0.233, 0.175, 0.246, 0.051], [0.283, 0.022, 0.223, 0.058],
    [0.312, -0.195, 0.137, 0.072], [0.403, -0.387, 0.03, 0.004],
  ];
  b.loft(slate, fold, 12, 0.012, [0, 0, 1]);
  b.loft(rim, fold.map(([x,y,z,r]) => {
    const width = r * T.MathUtils.smoothstep(y, -0.21, 0.28);
    return [x, y + 0.022, z + r * 0.87, width * 0.61, width * (x < 0 ? 0.94 : 0.67)];
  }), 12, 0, [0,0,1]);
  for (const s of [-1, 1]) {
    const eye: Ring[] = [[s * 0.034, -0.03, 0.332, 0.002], [s * 0.091, -0.012, 0.327, 0.031], [s * 0.184, 0.049, 0.282, 0.002]];
    b.loft(fire, eye, 10, 0, [0,1,0]);
    b.loft(white, eye.map(([x,y,z,r]) => [x, y, z + 0.022, r * 0.61]), 8, 0, [0,1,0]);
  }
}

function mantle(b: Brush) {
  b.joint = 'chest';
  b.loft(black, [[0, 0.47, -0.05, 0.17], [0, 0.75, 0, 0.235, 0.173], [0, 1.01, 0, 0.296, 0.21],
    [0, 1.16, -0.035, 0.412, 0.231], [0, 1.31, -0.041, 0.222, 0.211]], 24, 0.012);
  for (const s of [-1, 1]) {
    b.loft(slate, [[s * 0.16, 1.304, -0.03, 0.08], [s * 0.301, 1.23, 0, 0.092, 0.173],
      [s * 0.42, 1.152, 0, 0.071, 0.138], [s * 0.531, 1.055, -0.073, 0.001]], 12, 0.011, [0,1,0]);
    b.loft(silver, [[s * 0.133, 1.326, -0.03, 0.002], [s * 0.36, 1.282, 0.136, 0.015],
      [s * 0.49, 1.112, 0.012, 0.001]], 7, 0, [0,1,0]);
    b.loft(slate, [[s * 0.26, 1.31, 0.08, 0.042], [s * 0.187, 1.14, 0.161, 0.076],
      [s * 0.094, 0.951, 0.197, 0.052], [s * 0.024, 0.647, 0.168, 0.002]], 8, 0.006);
    for (let i = 1; i <= 4; i++) {
      const q = i / 4;
      b.oval(gold, s * (0.03 + 0.225 * q), 0.934 + 0.34 * q ** 1.55, 0.266 - 0.077 * q, 0.028, 0.029, 0.027, 0.005, 8);
    }
  }
  b.oval(gold, 0, 0.937, 0.266, 0.059, 0.054, 0.034, 0.006);
  b.oval(white, 0, 0.938, 0.297, 0.035, 0.035, 0.021, 0);
  b.joint = 'neck';
  const tongue: Ring[] = [[0,-0.042,0,0.002], [0,0.01,0,0.069], [-0.011,0.083,0,0.055],
    [0.019,0.149,0,0.028], [0.029,0.193,0,0.014], [0.013,0.245,0,0.001]];
  b.loft(fire, tongue, 14, 0);
  b.loft(white, tongue.map(([x,y,z,r]) => [x, y * 0.74, z + r * 0.78, r * 0.51]), 10, 0);
  for (const s of [-1,1]) b.loft(ice, [[s * 0.02,-0.032,0,0.002], [s * 0.066,0.006,0,0.019],
    [s * 0.083,0.054,0,0.012], [s * 0.072,0.112,0,0.001]], 7, 0);
}

// A hooked silhouette even at rest. The thumb opposes the four scythes;
// length comes from the high arch, not from pushing the hit point out.
function talons(b: Brush, side: number) {
  b.loft(black, [[0,0.034,0,0.036], [0,-0.057,0.017,0.054,0.037],
    [0,-0.106,0.044,0.064,0.031], [0,-0.131,0.046,0.021]], 9, 0.006);
  const thumb: Ring = [-side * 0.09, -0.136, -0.071, 0.015];
  b.loft(slate, [[0,-0.037,0,0.021], [-side * 0.071,-0.081,-0.039,0.024], thumb], 7, 0.004);
  b.loft(blue, [thumb, [-side * 0.077,-0.187,-0.064,0.009], [-side * 0.05,-0.213,-0.026,0.001]], 6, 0.003);
  for (let i = -1; i <= 2; i++) {
    const x = side * i * 0.036, h = -cowlTip[1] - i * i * 0.017;
    const peak = 0.155 - 0.011 * i * i;
    const crook: Ring = [x * 1.45, -h * 0.66, peak, 0.013];
    b.loft(slate, [[x * 0.64,-0.073,0.024,0.021], [x,-0.119,0.082,0.022], crook], 7, 0.004);
    const bend: Ring = [x * 1.71, -h * 0.91, peak * 0.69, 0.011];
    b.loft(black, [crook, bend, [x * 1.81,-h * 0.97,0.041,0.007],
      [x * 1.77,-h,cowlTip[2] - 0.011 * i * i,0.001]], 7, 0.003);
    // Short split of cold light on the cutting edge, tapering before the torn point.
    b.loft(ice, [[crook[0],crook[1],peak + 0.011,0.001], [bend[0],bend[1] - 0.009,bend[2],0.006],
      [x * 1.81,-h * 0.993,0.043,0.004], [x * 1.8,-h * 0.995,0.007,0.001]], 5, 0);
  }
}

function sleeves(b: Brush) {
  for (const s of [-1, 1]) {
    b.joint = s < 0 ? 'upperR' : 'upperL';
    b.loft(black, [[0,-0.09,0,0.029], [0,0.19,0,0.118], [0,0.56,0,0.098], [0,1,0,0.086], [0,1.16,0,0.001]], 12);
    b.joint = s < 0 ? 'armR' : 'armL';
    b.loft(slate, [[0,-0.14,0,0.019], [0,0.046,0,0.084], [0,0.71,0,0.096], [0,0.95,0,0.069], [0,1.07,0,0.002]], 12);
    b.plate(black, 0, 0.51, 0, 0.108, 0.44, 0.109, 0.82, 0.005);
    b.loft(ice, [[0,0.571,0,0.109], [0,0.618,0,0.107]], 14, 0);
    b.joint = s < 0 ? 'sash' : 'arrow';
    talons(b, s);
  }
}

function shroud(b: Brush, veil: boolean) {
  b.joint = 'hips';
  // Split the robe lengthwise into independently curling, pointed strips.
  // Inner folds write depth; the long washed ends and loose threads don't.
  const count = veil ? 20 : 12;
  for (let i = 0; i < count; i++) {
    const a = i * 2 * Math.PI / count;
    const tail: Ring[] = [];
    for (let k = 0; k <= 12; k++) {
      const u = k / 12, bend = a + u ** 3 * (veil ? 1.43 : 0.86) + 0.11 * Math.sin(a * 4 + u * 8);
      const r = (veil ? 0.309 : 0.241) * (1 - 0.46 * u ** 3);
      const width = (veil ? (i % 3 ? 0.061 : 0.016) : 0.105) * (1 - u ** 2.5) + 0.001;
      const length = (veil ? 1.52 : 1.285) + Math.sin(i * 2.41) * 0.16;
      tail.push([r * Math.cos(bend), 1.131 - u * length,
        r * Math.sin(bend) * 0.79 - 0.089 * u ** 4, width, width * 0.59]);
    }
    b.loft(veil ? [ice, black, slate, blue, black, black][i % 6] : shred, tail, 7, veil ? 0 : 0.004);
    if (veil && i % 3 === 0) {
      b.loft(ice, tail.map(([x, y, z, width]) => [x + 0.046 * Math.sin(y * 14 + a), y, z + 0.051, width * 0.58]), 5, 0);
    }
  }
}

export function emptyCowl(veil: boolean) {
  const b = new Brush();
  shroud(b, veil);
  if (!veil) {
    hood(b);
    mantle(b);
    sleeves(b);
  } else {
    b.joint = 'neck';
    b.oval(halo, 0, 0.056, 0, 0.193, 0.226, 0.184, 0, 16);
    b.joint = 'hood';
    for (const s of [-1, 1]) b.oval(halo, s * 0.097, -0.008, 0.325, 0.114, 0.058, 0.067, 0);
    b.joint = 'hips';
    for (let i = 0; i < 42; i++) {
      const a = i * 2.4, r = 0.52 + 0.2 * Math.sin(i * 7);
      // No hull pass on the veil. Use the spare line weight as one phase
      // per fleck so all its vertices wrap on the same frame.
      const x = r * Math.cos(a), z = r * Math.sin(a);
      b.loft(mote, [[x, 0, z, 0.001], [x, 0.023, z, 0.012], [x, 0.059, z, 0.001]], 5, i * 0.618);
    }
    b.oval(earth, 0, 0, 0, 0.83, 0.38, 0.83, 0, 24);
  }
  return b.geometry();
}

export function cowlPaint(wash: Washes, matrices: T.Matrix4[], pass: 'body' | 'line' | 'veil', state: T.Vector4) {
  const veil = pass === 'veil', line = pass === 'line';
  return new T.ShaderMaterial({
    transparent: veil, depthWrite: !veil, side: line ? T.BackSide : T.FrontSide, fog: true,
    uniforms: { ...wash, palette: { value: palette }, sockets: { value: matrices }, cowl: { value: state } },
    defines: { ...(line ? { HULL: 1 } : {}), ...(veil ? { VEIL: 1 } : {}) },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform mat4 sockets[${matrices.length}];
      uniform vec4 cowl;
      uniform vec2 updraft;
      uniform float lineWeight;
      attribute vec3 swatch;
      varying vec3 n,rest; varying float pigment, height, alpha;
      void main(){
        mat4 joint=sockets[int(swatch.x+.5)];
        n=normalMatrix*mat3(joint)*normal; rest=position; pigment=swatch.y;
        vec3 p=position;
        float t=updraft.y;
        alpha=1.;
        if(swatch.x<.5){
          float hem=1.-smoothstep(-.24,.84,p.y);
          p.x+=hem*.063*sin(3.*t+7.*p.y+3.*p.z);
          p.z+=hem*(.063*cos(2.7*t+p.y*5.)-updraft.x*1.37);
          p.y+=hem*(.48*updraft.x+.042*sin(3.*t+p.x*5.));
          #ifdef VEIL
            alpha=(.30+.38*smoothstep(-.35,.84,position.y))*(1.-smoothstep(.83,1.,uv.y));
            if(swatch.y==${mote}.){
              float phase=fract(swatch.z+t*.39);
              p=position+vec3(.063*sin(t*4.+position.z*12.),phase*1.9-.25,.08*cos(3.*t));
              alpha=sin(phase*3.14159);
            }
          #else
            p.y+=hem*cowl.x*.128;
          #endif
        }
        if(swatch.x==2.) p.x+=sin(t*8.+p.y*28.)*.026*smoothstep(.04,.25,p.y);
        #ifdef HULL
          p+=normal*swatch.z*lineWeight*(1.+.27*sin(position.x*87.+position.y*49.));
        #endif
        vec4 local=joint*vec4(p,1.);
        #ifdef VEIL
          if(swatch.y==${earth}.){
            local.xyz=position+vec3(0.,cowl.z,0.);
            alpha=cowl.y;
          }
        #endif
        height=local.y-cowl.z;
        vec4 mvPosition=modelViewMatrix*local;
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform vec4 cowl;
      varying vec3 n,rest; varying float pigment, height, alpha;
      uniform vec3 palette[${palette.length}]; uniform sampler2D brush;
      uniform float impact,fade,charge;
      void main(){
        ${orderedFade}
        if(height<0.) discard;
        float code=floor(pigment+.5);
        vec4 mark=texture2D(brush,vec2(rest.x*.92+rest.y*.23+rest.z*.38,rest.y*.54),-1.25);
        float tooth=mark.r-.49;
        if(cowl.w<1. && mark.b*.53+mark.r*.47>cowl.w)discard;
        if(code==${shred}. && rest.y<.09*cowl.x+.24*mark.b-.31+.11*sin(37.*rest.x+16.*rest.z))discard;
        vec3 c=palette[int(code)];
        float a=alpha;
        #ifdef HULL
          c=vec3(.019,.027,.054)+.047*tooth;
        #else
          vec3 N=normalize(n);
          float k=dot(N,normalize(vec3(-.46,.78,.36)))+.31*tooth;
          float shadow=smoothstep(.04,.15,k);
          float edge=smoothstep(.45,.96,1.-abs(N.z));
          if(code==${voidInk}.){
            c=vec3(.006,.012,.032);
          }else if(abs(code-5.5)>.6 && code!=${rim}.){
            c*=.64+.29*shadow+.11*k+.12*tooth;
            c+=.042*mark.b*shadow+.048*step(.78,k);
            c+=vec3(.069,.133,.21)*edge;
          }
          c+=charge*vec3(.04,.29,.43)*(edge+step(1.5,code)*step(code,3.5));
          c=mix(c,vec3(1.,.35,.12),impact*.78);
          #ifdef VEIL
            if(code==${earth}.){
              float light=1.-smoothstep(.05,.88,length(rest.xz)+tooth*.14);
              c=mix(vec3(.055,.35,.89),vec3(.72,1.,1.),light);
              a*=light*.91;
            }else if(code==${halo}.){
              a=pow(abs(N.z),5.)*(.27+.09*charge);
              c=vec3(.17,.62,1.);
            }else if(code==${mote}.){
              c=vec3(.57,.91,1.);
            }else{
              a*=smoothstep(.02,.21,height)*(1.+.53*tooth)*(1.-.19*cowl.x);
            }
          #endif
        #endif
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),a));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
