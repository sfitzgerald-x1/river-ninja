import type { Brush, Ring } from './model';
import { katanaBow } from './dimensions';

const { sin, cos, PI } = Math;
const [moss, pine, wrap, straw, cord, lacquer, linen, obi, silk, seam] = [70, 71, 72, 73, 74, 75, 76, 77, 78, 79];
const [ivory, steel, bronze] = [4, 5, 11];

// Warp and weft spiral in opposite directions. Swap the top fibre at
// each crossing and let the weave wash out below pixel resolution.
export const wandererWash = `
  if(k==${moss}.) col=mix(vec3(.057,.126,.075),vec3(.352,.443,.213),v)+.22*stain+.07*fibre;
  if(k==${pine}.) col=mix(vec3(.023,.061,.041),vec3(.152,.267,.151),v)+.12*stain;
  if(k==${wrap}. || k==${cord}.) col=mix(vec3(.018,.053,.033),vec3(.09,.224,.112),v);
  if(k==${seam}.) col=mix(vec3(.028,.062,.032),vec3(.184,.278,.125),v);
  if(k==${lacquer}.) col=mix(vec3(.15,.055,.033),vec3(.53,.20,.107),v)+.13*fibre;
  if(k==${linen}.) col=mix(vec3(.62,.44,.286),vec3(1.,.893,.674),v)+.09*fibre;
  if(k==${obi}.) col=mix(vec3(.67,.327,.061),vec3(1.,.777,.277),v)+.18*stain;
  if(k==${silk}.) col=mix(vec3(.25,.145,.053),vec3(.961,.69,.331),v)+.11*fibre;
  if(k==${straw}.) {
    float radius=length(rest.xz);
    vec2 reeds=18.*st.x+vec2(1.,-1.)*(radius*5.25+.085*fibre+.11*stain);
    vec2 f=fract(reeds);
    float lane=mod(floor(reeds.x)+floor(reeds.y),2.);
    float t=mix(f.x,f.y,lane);
    float weave=.41*smoothstep(.01,.15,t)-.19*t+.084*lane-.322;
    float strength=1.-smoothstep(.18,.84,length(fwidth(reeds)));
    col=mix(vec3(.64,.349,.119),vec3(1.,.836,.49),.32+.68*v)+.14*stain+.16*fibre+weave*strength;
  }
  if(gardenDye>=3.) {
    bool warm=gardenDye==3.;
    float L=clamp(.37+.76*v+.15*stain+.12*fibre,0.,1.);
    vec3 snow=warm?vec3(1.,.964,.863):vec3(.97,.989,1.);
    vec3 fold=warm?vec3(.507,.535,.55):vec3(.322,.437,.58);
    if(k==${moss}.) col=mix(fold,snow,L)+.13*stain;
    if(k==${pine}.) col=mix(vec3(.036,.038,.058),warm?vec3(.252,.247,.249):vec3(.209,.29,.362),L);
    if(k==${wrap}. || k==${cord}. || k==${obi}. || k==${seam}. || k==${lacquer}.) col=ink;
    if(k==${linen}.) col=mix(vec3(.2,.238,.27),fold,L);
    if(k==${silk}.) col=mix(fold,snow,L);
    if(k==${straw}.) {
      // Keep the weave through the bleaching wash and ink the outer brim.
      col=mix(mix(fold,snow,L),col,warm?.25:.0525)+.31*(col.g-.65);
      if(length(rest.xz)>.76) col=mix(col,ink,.8);
    }
  }
`;

function kasa(b: Brush) {
  b.joint = 'hood';
  b.oval(wrap, 0, -0.018, 0.036, 0.366, 0.336, 0.354, 0.011, 20);
  b.loft(
    pine,
    [
      [0, -0.35, 0.044, 0.062],
      [0, -0.299, 0.067, 0.193, 0.201],
      [0, -0.196, 0.063, 0.314, 0.302],
      [0, -0.116, 0.051, 0.35, 0.339],
    ],
    20,
    0.004,
  );
  b.loft(
    ivory,
    [
      [-0.194, -0.114, 0.351, 0.001],
      [-0.144, -0.101, 0.373, 0.021, 0.012],
      [-0.084, -0.086, 0.389, 0.029, 0.012],
      [0.012, -0.057, 0.394, 0.022, 0.012],
      [0.098, -0.03, 0.386, 0.001],
    ],
    7,
    0,
    [0, 1, 0],
  );
  // A deep umber under-brim keeps the face in shadow on snow.
  b.loft(
    silk,
    [
      [0, 0.13, 0, 0.001],
      [0, 0.104, 0, 0.91],
      [0, 0.127, 0, 0.962],
    ],
    40,
    0.008,
  );
  b.loft(
    straw,
    [
      [0, 0.113, 0, 0.971],
      [0, 0.16, 0, 0.884],
      [0, 0.45, 0, 0.32],
      [0, 0.58, 0, 0.096],
      [0, 0.657, 0, 0.009],
      [0, 0.657, 0, 0],
    ],
    40,
    0.011,
  );
  for (let i = 0; i < 53; i++) {
    const a = (2 * PI * i) / 53,
      r = 1.024 + 0.112 * cos(18 * i) + 0.038 * sin(27 * i);
    const reed = (radius: number, y: number, w: number, curl: number): Ring => [
      radius * cos(a + curl),
      y,
      radius * sin(a + curl),
      w,
      w * 0.23,
    ];
    b.loft(
      i % 3 ? straw : silk,
      [
        reed(0.845, 0.171, 0.047, 0),
        reed(0.954, 0.118, 0.04, 0.018),
        reed(r, 0.07 + 0.056 * sin(i * 17), 0.001, 0.076 * sin(i * 9)),
      ],
      4,
      0.002,
      [-sin(a), 0, cos(a)],
    );
  }
  const tie: Ring[] = [];
  for (let j = 0; j <= 28; j++) {
    const a = (2 * PI * j) / 28;
    tie.push([0.38 * cos(a), 0.424 + 0.009 * sin(a * 2), 0.38 * sin(a), 0.027]);
  }
  b.loft(wrap, tie, 7, 0.005, [0, 1, 0]);
  b.oval(pine, 0.366, 0.433, 0.115, 0.074, 0.055, 0.071, 0.004, 8);
  for (const s of [-1, 1])
    b.loft(
      cord,
      [
        [0.36, 0.44, 0.113, 0.023],
        [0.52, 0.473 + 0.053 * s, 0.049, 0.035, 0.012],
        [0.69, 0.48 + 0.06 * s, -0.14, 0.041, 0.013],
        [0.838, 0.43 + 0.031 * s, -0.39, 0.024, 0.009],
        [0.99, 0.412 + 0.091 * s, -0.58, 0.001],
      ],
      6,
      0.005,
      [0, 1, 0],
    );
}

function kimono(b: Brush) {
  b.joint = 'neck';
  b.plate(wrap, 0, -0.159, 0, 0.186, 0.298, 0.19, 0.92, 0.004);
  b.joint = 'chest';
  b.loft(
    moss,
    [
      [0, -0.129, 0, 0.15, 0.111],
      [0, 0.051, 0, 0.196, 0.153],
      [0, 0.208, 0.012, 0.231, 0.171],
      [0, 0.32, 0.004, 0.237, 0.149],
      [0, 0.401, 0, 0.151, 0.119],
      [0, 0.404, 0, 0.027],
    ],
    16,
    0.01,
  );
  for (const s of [-1, 1]) {
    b.loft(
      linen,
      [
        [s * 0.102, 0.418, 0.005, 0.022],
        [s * 0.11, 0.365, 0.104, 0.029, 0.02],
        [0, 0.224, 0.181, 0.022, 0.014],
        [-s * 0.023, 0.193, 0.173, 0.004],
      ],
      7,
      0.003,
    );
    const lapel: Ring[] = [
      [s * 0.144, 0.412, 0, 0.046],
      [s * 0.145, 0.337, 0.114, 0.05, 0.029],
      [s * 0.056, 0.207, 0.177, 0.048, 0.023],
      [-s * 0.104, 0.077, 0.138, 0.041, 0.02],
      [-s * 0.161, 0.023, 0.084, 0.018],
    ];
    if (s < 0) lapel.splice(3, 2, [0, 0.159, 0.166, 0.018]);
    b.loft(seam, lapel, 9, 0.004);
  }
  b.joint = 'hips';
  b.loft(
    moss,
    [
      [0, -0.174, 0, 0.14, 0.117],
      [0, -0.17, 0, 0.285, 0.207],
      [0, -0.064, 0, 0.249, 0.187],
      [0, 0.061, 0, 0.177, 0.154],
    ],
    16,
    0.009,
  );
  b.plate(obi, 0, 0.014, 0, 0.222, 0.096, 0.192, 0.96, 0.006);
  b.oval(obi, 0.064, 0.066, 0.186, 0.054, 0.053, 0.04, 0.005, 8);
  for (const s of [-1, 1])
    b.loft(
      obi,
      [
        [0.066, 0.075, 0.189, 0.025],
        [0.064 + s * 0.022, 0.003, 0.222, 0.037, 0.017],
        [0.061 + s * 0.044, -0.083, 0.245, 0.04, 0.014],
        [0.042 + s * 0.067, -0.212 - 0.047 * s, 0.272, 0.041, 0.009],
      ],
      7,
      0.004,
    );
}

function limbs(b: Brush) {
  for (const side of ['L', 'R'] as const) {
    b.joint = `upper${side}`;
    b.loft(
      moss,
      [
        [0, -0.082, 0, 0.013],
        [0, -0.033, 0, 0.098],
        [0, 0.049, 0, 0.108],
        [0, 0.139, 0, 0.097],
        [0, 0.255, 0, 0.139],
        [0, 0.293, 0, 0.151],
        [0, 0.295, 0, 0.132],
      ],
      14,
      0.009,
    );
    b.loft(
      seam,
      [
        [0, 0.264, 0, 0.129],
        [0, 0.293, 0, 0.137],
        [0, 0.294, 0, 0.001],
      ],
      14,
      0.004,
    );
    b.joint = `thigh${side}`;
    // Knife pleats open into the hem; each trouser leg travels with its own knee.
    b.lame(pine, 36, (u, t, lip) => {
      const a = u * 2 * PI,
        r = 0.099 + 0.089 * t + 0.029 * sin(9 * a) * (0.5 + t * 0.5) - lip;
      return [r * cos(a), -0.048 + 0.514 * t + 0.009 * t * sin(9 * a), -r * sin(a)];
    });
    b.loft(
      pine,
      [
        [0, 0.34, 0, 0.124],
        [0, 0.429, 0, 0.163],
        [0, 0.478, 0, 0.112],
        [0, 0.49, 0, 0.03],
      ],
      14,
      0.007,
    );
    for (const arm of [true, false]) {
      b.joint = arm ? `arm${side}` : `shin${side}`;
      const start = arm ? -0.01 : 0.019,
        end = arm ? 0.316 : 0.397;
      const radius = arm ? 0.076 : 0.092;
      b.loft(
        linen,
        [
          [0, start, 0, radius],
          [0, end, 0, radius * 0.63],
        ],
        10,
        0.004,
      );
      for (let i = 0; i < 5; i++) {
        const band: Ring[] = [];
        for (let j = 0; j <= 10; j++) {
          const a = (j * PI) / 5,
            t = (i + 0.5) / 5,
            r = radius * (1.015 - 0.37 * t);
          band.push([cos(a) * r, start + (end - start) * t + 0.017 * sin(a + i), sin(a) * r, 0.006, 0.003]);
        }
        b.loft(silk, band, 4, 0.001, [0, 1, 0]);
      }
    }
    b.joint = `arm${side}`;
    b.oval(wrap, 0, 0.359, 0, 0.078, 0.11, 0.075, 0.005, 9);
    b.joint = `boot${side}`;
    // Follow the UAL ankle's 0.535 rad pitch.
    const shoe = (z: number, down: number, w: number, h: number): Ring => [
      0,
      z * 0.86 + down * 0.51,
      down * 0.86 - z * 0.51,
      w,
      h,
    ];
    b.loft(
      wrap,
      [
        shoe(-0.075, 0.038, 0.012, 0.02),
        shoe(-0.047, 0.007, 0.074, 0.089),
        shoe(0.058, 0.029, 0.079, 0.068),
        shoe(0.157, 0.064, 0.081, 0.039),
        shoe(0.221, 0.069, 0.02, 0.019),
      ],
      10,
      0.005,
    );
    b.loft(
      silk,
      [
        shoe(-0.091, 0.093, 0.01, 0.01),
        shoe(-0.06, 0.093, 0.081, 0.018),
        shoe(0.125, 0.093, 0.091, 0.018),
        shoe(0.196, 0.093, 0.079, 0.017),
        shoe(0.233, 0.093, 0.001, 0.001),
      ],
      10,
      0.003,
    );
    for (const s of [-1, 1])
      b.loft(
        obi,
        [
          [s * 0.078, 0.065, 0.037, 0.015],
          [s * 0.066, 0.089, -0.052, 0.015],
          [0, 0.168, -0.068, 0.014],
          [0, 0.2, -0.034, 0.009],
        ],
        6,
        0.002,
        [1, 0, 0],
      );
  }
}

function katana(b: Brush) {
  // The grip stays visible in the spare arrow slot with the steel hidden.
  b.joint = 'arrow';
  b.loft(
    wrap,
    [
      [0, 0, -0.224, 0.033],
      [0, 0, 0.12, 0.036],
    ],
    9,
    0.004,
  );
  for (let i = 0; i < 5; i++) {
    const z = -0.192 + i * 0.064;
    b.loft(
      linen,
      [
        [0, 0, z - 0.02, 0.024],
        [0, 0, z, 0.038],
        [0, 0, z + 0.02, 0.024],
      ],
      6,
      0,
    );
  }
  b.loft(
    bronze,
    [
      [0, 0, -0.247, 0.001],
      [0, 0, -0.239, 0.039],
      [0, 0, -0.214, 0.039],
    ],
    10,
    0.003,
  );
  b.loft(
    bronze,
    [
      [0, 0, 0.103, 0.03],
      [0, 0, 0.116, 0.104],
      [0, 0, 0.139, 0.104],
      [0, 0, 0.155, 0.029],
    ],
    18,
    0.005,
  );
  b.joint = 'sword';
  const flat: Ring[] = [],
    edge: Ring[] = [],
    saya: Ring[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10,
      z = 0.155 + 0.904 * t,
      y = katanaBow(t),
      w = i === 10 ? 0.001 : 0.038 - 0.014 * t;
    flat.push([0, y, z, w, 0.014]);
    edge.push([0, y + w * 0.81, z, w * 0.28, 0.008]);
    saya.push([0, y, z, 0.052 - t * 0.017, 0.04 - t * 0.012]);
  }
  b.loft(steel, flat, 6, 0.006, [0, 1, 0]);
  b.loft(ivory, edge, 5, 0, [0, 1, 0]);
  b.joint = 'bow';
  b.loft(lacquer, saya, 9, 0.005, [0, 1, 0]);
  b.loft(
    bronze,
    [
      [0, 0, 0.147, 0.054],
      [0, 0, 0.183, 0.055],
    ],
    10,
    0.003,
  );
  b.loft(
    bronze,
    [
      [0, -0.111, 1.03, 0.039],
      [0, -0.128, 1.08, 0.037],
      [0, -0.131, 1.09, 0.001],
    ],
    10,
    0.003,
  );
}

export function wanderer(b: Brush) {
  kasa(b);
  kimono(b);
  limbs(b);
  katana(b);
  return b.geometry();
}
