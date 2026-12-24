import * as T from 'three';
import type { Brush, Ring } from './model';
import { orderedFade, type Washes } from './paint';

// Paper Vow. A single socket batch for the hood, body and katana; the
// translucent vapor is a separate draw so it never occludes the figure.
const [ink, shade, dye, light, bone, fire, eye, seal, brass, ash] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const palette = [
  '101d29',
  '233947',
  '237b82',
  '85dcda',
  'f5edcd',
  '57ffe5',
  'e4fffc',
  'a03626',
  'e3b46d',
  'bacfc6',
].map((hex) => new T.Color('#' + hex).convertLinearToSRGB());
function stroke(b: Brush, color: number, points: Ring[], line = 0, depth = false) {
  b.loft(color, points, 8, line, depth ? [0, 0, 1] : [0, 1, 0]);
}

function mask(b: Brush) {
  b.joint = 'hood';
  b.loft(
    bone,
    [
      [0, -0.24, 0, 0.02],
      [0, -0.15, 0, 0.239, 0.205],
      [0, 0.03, -0.015, 0.254, 0.241],
      [0, 0.17, -0.051, 0.221, 0.221],
      [0, 0.26, -0.1, 0.132, 0.155],
      [0.038, 0.29, -0.17, 0.006],
    ],
    22,
    0.012,
  );
  b.oval(ink, 0, 0, 0.085, 0.216, 0.221, 0.167, 0.006, 20);
  for (const s of [-1, 1]) {
    b.loft(
      ash,
      [
        [s * 0.1, 0.204, 0.067, 0.055],
        [s * 0.197, 0.11, 0.076, 0.056, 0.104],
        [s * 0.232, -0.11, 0.06, 0.056, 0.142],
        [s * 0.307, -0.265, 0.022, 0.082, 0.144],
        [s * 0.415, -0.335, -0.136, 0.001],
      ],
      12,
      0.008,
    );
    stroke(b, fire, [
      [s * 0.012, -0.022, 0.26, 0.001],
      [s * 0.082, -0.006, 0.255, 0.024, 0.009],
      [s * 0.187, 0.047, 0.202, 0.001],
    ]);
    stroke(b, eye, [
      [s * 0.017, -0.023, 0.27, 0.001],
      [s * 0.087, -0.003, 0.265, 0.012],
      [s * 0.169, 0.032, 0.224, 0.001],
    ]);
  }
  // A folded talisman sealed over the face.
  b.loft(
    bone,
    [
      [0.017, -0.112, 0.297, 0.061, 0.005],
      [-0.003, 0.083, 0.273, 0.066, 0.006],
      [-0.019, 0.248, 0.13, 0.073, 0.008],
    ],
    8,
    0.004,
    [1, 0, 0],
    true,
  );
  b.plate(seal, 0.007, -0.08, 0.299, 0.039, 0.063, 0.004, 1, 0);
  for (let i = 0; i < 5; i++) {
    const y = 0.004 + i * 0.03,
      z = y < 0.085 ? 0.299 - 0.123 * y : 0.288 - 0.86 * (y - 0.085);
    stroke(b, ink, [
      [-0.052 + 0.013 * (i % 3), y, z, 0.002],
      [0.008, y + 0.01, z, 0.007],
      [0.044, y - 0.001, z, 0.001],
    ]);
  }
  stroke(
    b,
    ink,
    [
      [0.018, 0.003, 0.303, 0.001],
      [-0.017, 0.1, 0.241, 0.007],
      [0.014, 0.203, 0.181, 0.001],
    ],
    0,
    true,
  );
  // The candle of the dead floats free of the head.
  b.joint = 'neck';
  b.loft(
    dye,
    [
      [0, -1, 0, 0.02],
      [0, -0.42, 0, 0.86],
      [0, 0.38, 0, 1],
      [0.34, 1, 0, 0.62],
      [1.07, 1.67, 0, 0.26],
      [1.17, 2.63, 0, 0.001],
    ],
    14,
    0.044,
  );
  b.loft(
    fire,
    [
      [0, -0.87, 0.48, 0.001],
      [-0.06, -0.21, 0.52, 0.74],
      [0.04, 0.52, 0.49, 0.65],
      [0.8, 1.33, 0.39, 0.21],
      [1, 1.82, 0.31, 0.001],
    ],
    12,
    0,
  );
  b.oval(eye, -0.15, -0.1, 1, 0.42, 0.52, 0.25, 0);
  stroke(
    b,
    light,
    [
      [-0.59, -0.48, 0.2, 0.03],
      [-1.1, 0.22, 0.3, 0.14],
      [-0.75, 1.57, 0.2, 0.001],
    ],
    0,
    true,
  );
}

function streamers(b: Brush, veil: boolean) {
  b.joint = 'chest';
  for (let i = 0; i < 5; i++) {
    const h = i * 0.084,
      s = i % 2 ? -1 : 1;
    const path: Ring[] = [
      [0.104 * s, 1.275, -0.084, 0.055],
      [s * 0.323, 1.32 - h * 0.4, -0.249, 0.066, 0.052],
      [s * 0.528, 1.25 - h, -0.47, 0.067, 0.021],
      [s * 0.49, 0.902 - h * 1.65, -0.63, 0.041, 0.015],
      [s * (0.695 - 0.07 * (i % 3)), 0.63 - h * 1.55, -0.775, 0.001],
    ];
    if (veil)
      stroke(
        b,
        i % 2 ? fire : light,
        path.map(([x, y, z, r], j) => [x * 1.12, y - 0.054, z + 0.012, r * 0.52, 0.016 * j]),
      );
    else stroke(b, i % 2 ? shade : bone, path, 0.004);
  }
}

function mantle(b: Brush) {
  streamers(b, false);
  b.loft(
    shade,
    [
      [0, 0.655, 0, 0.11, 0.077],
      [0, 0.832, 0, 0.16, 0.142],
      [0, 1.02, 0, 0.209, 0.159],
      [0, 1.157, 0, 0.31, 0.171],
      [0, 1.26, 0, 0.093, 0.109],
    ],
    18,
    0.012,
  );
  for (const s of [-1, 1]) {
    stroke(
      b,
      light,
      [
        [s * 0.204, 1.187, 0.11, 0.025],
        [s * 0.067, 1.05, 0.17, 0.022],
        [s * -0.102, 0.838, 0.12, 0.011],
      ],
      0.003,
    );
    b.loft(
      ink,
      [
        [s * 0.204, 1.219, 0, 0.06],
        [s * 0.281, 1.159, 0.01, 0.131, 0.17],
        [s * 0.34, 1.049, 0, 0.129, 0.161],
        [s * 0.417, 0.98, -0.068, 0.003],
      ],
      12,
      0.008,
    );
  }
  b.plate(ink, 0, 0.792, 0, 0.211, 0.139, 0.169, 0.914, 0.007);
  b.plate(dye, 0, 0.822, 0, 0.218, 0.054, 0.179, 0.981, 0.002);
  b.oval(brass, 0, 0.849, 0.178, 0.047, 0.047, 0.012, 0.004);
  for (let i = 0; i < 3; i++) {
    const y = 1.174 + i * 0.052;
    stroke(
      b,
      [shade, bone, ink][i],
      [
        [-0.313, y + 0.051, -0.069, 0.022],
        [-0.252, y, 0.095, 0.074],
        [-0.037, y - 0.031, 0.175, 0.077],
        [0.196, y + 0.029, 0.139, 0.079],
        [0.313, y + 0.105, -0.057, 0.014],
      ],
      0.006,
    );
  }
  for (let j = 0; j < 15; j++) {
    const u = j / 7 - 1;
    b.oval(
      j % 4 === 3 ? brass : ink,
      u * 0.261,
      0.952 + u * u * 0.262,
      0.219 - u * u * 0.03,
      0.029,
      0.032,
      0.027,
      0.003,
      8,
    );
  }
  b.oval(brass, 0, 0.916, 0.253, 0.05, 0.058, 0.039, 0.004);
  stroke(b, ink, [
    [-0.045, 0.91, 0.281, 0.004],
    [0, 0.91, 0.294, 0.007],
    [0.045, 0.91, 0.281, 0.004],
  ]);
  b.joint = 'hips';
  for (let k = 0; k < 4; k++) {
    const q = k * 0.081 - 0.119;
    b.loft(
      k % 2 ? shade : ink,
      [
        [q, 0.815, 0.065, 0.091],
        [q + 0.027, 0.688, 0.082, 0.081],
        [q + 0.115, 0.538 + 0.03 * k, 0.029, 0.057],
        [q + 0.226, 0.326 + 0.06 * k, -0.123, 0.001],
      ],
      8,
      0.005,
    );
  }
  for (const s of [-1, 1])
    for (let j = 0; j < 3; j++) {
      const x = 0.194 + j * 0.04;
      b.loft(
        j % 2 ? ash : bone,
        [
          [s * 0.16, 0.888, 0, 0.061],
          [s * x, 0.663, -0.001, 0.062],
          [s * (x + j * 0.06), 0.551 - j * 0.058, 0.026, 0.06],
          [s * (x + j * 0.071), 0.207 + j * 0.064, -0.019, 0.001],
        ],
        8,
        0.004,
      );
    }
}

// The hilt is local +Z, guard at +.146, point curving away from the
// luminous +Y cutting edge. Both faces have the same bevel, never a decal.
export const wispPoint = [0, -0.059, 1.064] as const;
export const wispGrip = { R: 0.068, L: -0.092 } as const;
export function katana(b: Brush, cowl = false) {
  b.joint = 'sword';
  b.loft(
    ink,
    [
      [0, 0, -0.215, 0.001],
      [0, 0, -0.208, 0.028],
      [0, 0, 0.152, 0.027],
    ],
    10,
    0.004,
  );
  for (const z of [-0.199, -0.011, 0.128])
    b.loft(
      brass,
      [
        [0, 0, z, 0.032],
        [0, 0, z + 0.015, 0.032],
      ],
      10,
      0.003,
    );
  b.loft(
    brass,
    [
      [0, 0, 0.139, 0.031],
      [0, 0, 0.145, 0.075],
      [0, 0, 0.161, 0.077],
      [0, 0, 0.166, 0.032],
    ],
    16,
    0.005,
  );
  b.loft(
    dye,
    [
      [0, 0, 0.164, 0.042, 0.021],
      [0, -0.003, 0.59, 0.042, 0.02],
      [0, -0.031, 0.957, 0.035, 0.017],
      [...wispPoint, 0.001],
    ],
    12,
    0.006,
    [0, 1, 0],
  );
  b.loft(
    fire,
    [
      [0, 0.028, 0.166, 0.023, 0.021],
      [0, 0.025, 0.59, 0.023, 0.021],
      [0, -0.01, 0.957, 0.02, 0.017],
      [...wispPoint, 0.001],
    ],
    10,
    0,
    [0, 1, 0],
  );
  b.loft(
    eye,
    [
      [0, 0.046, 0.166, 0.006, 0.009],
      [0, 0.043, 0.59, 0.006, 0.009],
      [0, 0.006, 0.957, 0.006, 0.009],
      [...wispPoint, 0.001],
    ],
    8,
    0,
    [0, 1, 0],
  );
  for (const side of ['R', 'L'] as const) {
    // The palm frames follow the two hilt sockets. Wrapped fingers stop
    // before the guard, with a visible gap between the two gloves.
    b.joint = side === 'R' ? 'sword' : 'offhand';
    const z = side === 'R' ? wispGrip.R : 0,
      s = side === 'R' ? -1 : 1;
    b.oval(ink, 0, 0, z, 0.069, 0.065, 0.065, 0.005);
    for (let i = -1; i <= 1; i++) b.oval(shade, s * 0.029, 0.021, z + i * 0.029, 0.042, 0.039, 0.017, 0.002, 8);
    b.oval(ash, s * 0.008, 0.056, z + 0.031, 0.04, 0.014, 0.014, 0, 8);
    if (cowl) continue; // Its open hands and long bell sleeves are separate sockets.
    b.joint = side === 'R' ? 'upperR' : 'upperL';
    b.loft(
      ash,
      [
        [0, 0, 0, 0.048],
        [0, 0.25, 0, 0.09],
        [0, 0.8, 0, 0.107],
        [0, 1.09, 0, 0.082],
        [0, 1.17, 0, 0.005],
      ],
      12,
      0.007,
    );
    b.joint = side === 'R' ? 'armR' : 'armL';
    b.loft(
      ash,
      [
        [0, -0.12, 0, 0.041],
        [0, 0.1, 0, 0.093],
        [0, 0.5, 0, 0.086],
        [0, 0.69, 0, 0.068],
        [0, 0.79, 0, 0.033],
      ],
      12,
      0.007,
    );
    b.loft(
      ink,
      [
        [0, 0.59, 0, 0.074],
        [0, 0.72, 0, 0.073],
        [0, 1, 0, 0.047],
      ],
      12,
      0.005,
    );
    for (const y of [0.68, 0.8])
      b.loft(
        y === 0.68 ? dye : light,
        [
          [0, y, 0, 0.074],
          [0, y + 0.06, 0, 0.071],
        ],
        12,
        0,
      );
  }
}

export function paperVow(b: Brush) {
  mantle(b);
  mask(b);
  katana(b);
}

export function vapor(b: Brush) {
  streamers(b, true);
  b.joint = 'hips';
  const path: Ring[] = [
    [0, 0.859, 0, 0.18, 0.134],
    [0.035, 0.684, -0.05, 0.227, 0.163],
    [0.143, 0.495, -0.162, 0.193, 0.112],
    [0.39, 0.289, -0.25, 0.142, 0.09],
    [0.641, 0.226, -0.335, 0.091, 0.063],
    [0.841, 0.368, -0.41, 0.046],
    [0.804, 0.567, -0.54, 0.002],
  ];
  const curve = new T.CatmullRomCurve3(path.map(([x, y, z]) => new T.Vector3(x, y, z)));
  const rings: Ring[] = curve.getPoints(24).map(({ x, y, z }, i) => {
    const j = Math.floor(i / 4),
      a = path[j],
      b = path[j + 1] ?? a,
      t = i / 4 - j;
    return [x, y, z, T.MathUtils.lerp(a[3], b[3], t), T.MathUtils.lerp(a[4] ?? a[3], b[4] ?? b[3], t)];
  });
  b.loft(dye, rings, 12, 0, [1, -0.58, 0]);
  for (let j = 0; j < 6; j++) {
    const q = j * 0.054 - 0.12;
    stroke(
      b,
      [ink, dye, light, eye, light, fire][j],
      rings.map(([x, y, z, r], k) => [
        x + q + 0.046 * Math.sin(k / 4 + j),
        y + k * q * 0.073,
        z + 0.081 + j * 0.016,
        r * (j === 0 ? 0.54 : 0.25),
        r * 0.17,
      ]),
      0,
      true,
    );
  }
}

export function spectralPaint(wash: Washes, matrices: T.Matrix4[], pass: 'body' | 'line' | 'veil') {
  const veil = pass === 'veil',
    line = pass === 'line';
  return new T.ShaderMaterial({
    transparent: veil,
    depthWrite: !veil,
    side: line ? T.BackSide : T.FrontSide,
    fog: true,
    uniforms: { ...wash, palette: { value: palette }, sockets: { value: matrices } },
    defines: { ...(line ? { HULL: 1 } : {}), ...(veil ? { VEIL: 1 } : {}) },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform mat4 sockets[${matrices.length}];
      uniform vec2 updraft;
      uniform float lineWeight;
      attribute vec3 swatch;
      varying vec3 n,rest; varying float code; varying vec2 st;
      void main(){
        mat4 joint=sockets[int(swatch.x+.5)];
        n=normalMatrix*mat3(joint)*normal; rest=position; st=uv; code=swatch.y;
        vec3 p=position;
        // Only the body sockets billow. The identical rigid sword matrix
        // drives its hilt, both cutting bevels and the world-space VFX tip.
        if(swatch.x<1.5){
          float wind=smoothstep(.14,.75,-p.z);
          p.y+=wind*(.072*sin(4.1*p.x+updraft.y*2.77+p.y)+.28*updraft.x);
          p.x+=wind*.044*cos(updraft.y*2.2+4.*p.z);
          p.z-=wind*.68*updraft.x;
          #ifdef VEIL
            p.x+=.037*sin(updraft.y*2.65+10.*p.y)*(1.-smoothstep(.1,.82,p.y));
            p.y+=.045*sin(updraft.y*3.+6.*p.x)*(1.-smoothstep(.1,.88,p.y));
          #endif
        }
        #ifdef HULL
          p+=normal*swatch.z*lineWeight*(1.+.28*sin(position.x*87.+position.y*49.));
        #endif
        vec4 mvPosition=modelViewMatrix*joint*vec4(p,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 n,rest; varying float code; varying vec2 st;
      uniform vec3 palette[10]; uniform sampler2D brush;
      uniform float impact,fade,charge,presence;
      void main(){
        ${orderedFade}
        vec4 mark=texture2D(brush,vec2(rest.x*.92+rest.y*.23+rest.z*.38,rest.y*.54),-1.25);
        if(presence<1. && mark.b*.53+mark.r*.47>presence)discard;
        float tooth=mark.r-.49;
        vec3 c=palette[int(code+.5)];
        float a=1.;
        #ifdef HULL
          c=vec3(.035,.054,.105)+.06*tooth;
        #else
          float k=dot(normalize(n),normalize(vec3(-.46,.78,.36)))+.31*tooth;
          float shadow=smoothstep(.04,.15,k);
          if(abs(code-5.5)>.6){
            c*=.65+.27*shadow+.11*k+.12*tooth;
            c+=.046*mark.b*shadow+.047*step(.78,k);
            c+=vec3(.027,.084,.116)*smoothstep(.56,.96,1.-abs(normalize(n).z));
          }
          c+=charge*vec3(.05,.37,.32)*step(1.5,code)*step(code,3.5);
          c=mix(c,vec3(1.,.35,.12),impact*.78);
          #ifdef VEIL
            a=.29+.56*smoothstep(.06,.93,rest.y)+.29*tooth;
            a*=1.-.67*smoothstep(.65,1.,st.y);
            if(mark.b>.91 && st.y>.58)discard;
          #endif
        #endif
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(c,0.,1.),a));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
