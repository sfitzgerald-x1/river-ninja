import { armourSockets, quadrant } from './waistPanels';
import type { Brush, Ring } from './model';
import { masterPointZ, masterSwordScale } from './dimensions';

const { PI, cos, sin, abs } = Math;
const sides = [-1, 1];
const ink = 0,
  black = 3,
  leaf = 41;
export const lacquer = 40;
// Additional swatches confined to the temple costume. The two sides of
// the crescent, the mask and the cords all share the same ink batch.
export const gilt = 45,
  laced = 46,
  iron = 47,
  eye = 48,
  plume = 49,
  crest = 50,
  breast = 51,
  steel = 52,
  stroke = 53,
  ember = 54,
  rags = 55;

function kabuto(b: Brush) {
  b.joint = 'hood';
  b.oval(black, 0, 0.23, 0, 0.535, 0.52, 0.526, 0.012, 18);
  b.oval(black, 0, 0.206, 0.235, 0.459, 0.394, 0.376, 0.004, 16);
  // Ribbed bowl with a stepped nape guard. The temple flaps kick out
  // clear of the face, leaving a wedge of unbroken black for each eye.
  b.oval(gilt, 0, 0.554, 0, 0.59, 0.433, 0.55, 0.01, 20);
  for (let j = 0; j < 16; j++) {
    const a = (j * PI) / 8,
      rib: Ring[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i * 0.247;
      rib.push([0.598 * sin(a) * cos(t), 0.552 + 0.437 * sin(t), 0.56 * cos(a) * cos(t), 0.029]);
    }
    b.loft(black, rib, 5, 0, [cos(a), 0, -sin(a)]);
  }
  for (let i = 0; i < 3; i++)
    b.lame(i === 1 ? iron : gilt, 28, (u, v, lip) => {
      const a = 0.89 + 4.503 * u,
        f = (i + 1 - v * 1.17) / 3,
        flare = 0.61 + 0.32 * f - lip;
      return [sin(a) * flare, 0.57 - 0.75 * f + 0.114 * cos(a), cos(a) * (0.64 + 0.26 * f - lip) - 0.053];
    });
  for (const s of sides) {
    // The edge under the peak slopes sharply down to the nose. Eyes are
    // inset geometry, not camera-facing decals: hidden from the rear.
    const brow: Ring[] = [],
      eyes: Ring[] = [],
      ridge: Ring[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10,
        x = 0.044 + t * 0.391,
        z = 0.649 - 0.894 * x * x;
      eyes.push([s * x, 0.19 + 0.179 * t * t, z, 0.002 + 0.053 * sin(PI * t), 0.021]);
      brow.push([
        s * (0.02 + 0.581 * t),
        0.283 + 0.224 * t - 0.043 * t * t,
        0.662 - 0.352 * t * t,
        0.008 + 0.069 * sin(PI * t),
        0.057,
      ]);
      ridge.push([s * (0.02 + 0.589 * t), 0.32 + 0.195 * t, 0.703 - 0.354 * t * t, 0.03 + 0.026 * sin(PI * t), 0.039]);
    }
    b.loft(eye, eyes, 6, 0, [0, 1, 0]);
    b.loft(black, brow, 8, 0.004, [0, 1, 0]);
    b.loft(gilt, ridge, 6, 0.003, [0, 1, 0]);
    // Swept cheek ridges, descending fangs and a pointed chin plate.
    b.loft(
      lacquer,
      [
        [s * 0.05, 0.107, 0.612, 0.028],
        [s * 0.216, 0.107, 0.583, 0.088],
        [s * 0.416, 0.213, 0.412, 0.094],
        [s * 0.542, 0.344, 0.305, 0.005],
      ],
      7,
      0.005,
      [0, 1, 0],
    );
    b.loft(
      leaf,
      [
        [s * 0.436, 0.212, 0.495, 0.002],
        [s * 0.324, 0.114, 0.567, 0.024],
        [s * 0.168, 0.059, 0.638, 0.014],
        [s * 0.105, -0.012, 0.66, 0.002],
      ],
      5,
      0,
      [0, 1, 0],
    );
    b.loft(
      gilt,
      [
        [s * 0.288, 0.12, 0.556, 0.016],
        [s * 0.251, 0.058, 0.601, 0.055],
        [s * 0.226, -0.04, 0.629, 0.034],
        [s * 0.153, -0.126, 0.672, 0.002],
      ],
      6,
      0.002,
    );
    b.loft(
      lacquer,
      [
        [s * 0.396, 0.049, 0.394, 0.054],
        [s * 0.247, -0.11, 0.524, 0.097],
        [0, -0.19, 0.56, 0.069],
      ],
      7,
      0.006,
      [0, 1, 0],
    );
    // Draw the crescent in one long sweep, broad at the turn, sharp
    // tips cutting back in over the open sky. The guide holds its flat.
    const horn: Ring[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28,
        a = t * 2.59,
        w = 0.095 * (1 - t) + 0.202 * sin(PI * t ** 1.55);
      horn.push([
        s * 1.302 * sin(a),
        0.542 + 0.699 * (1 - cos(a)) + 0.09 * t,
        0.68 - 0.569 * t * t,
        0.003 + 0.375 * w,
        0.002 + w,
      ]);
    }
    b.loft(crest, horn, 10, 0.011, [0, 0, 1]);
  }
  b.loft(
    gilt,
    [
      [0, 0.008, 0.722, 0.006],
      [0, 0.073, 0.677, 0.093, 0.08],
      [0, 0.22, 0.607, 0.053, 0.089],
      [0, 0.328, 0.593, 0.005],
    ],
    6,
    0.004,
  );
  b.loft(
    leaf,
    [
      [0, 0.41, 0.64, 0.094],
      [0, 0.69, 0.593, 0.109],
      [0, 0.944, 0.397, 0.073],
      [0, 1.083, 0.182, 0.004],
    ],
    6,
    0.006,
  );
  b.loft(
    black,
    [
      [0, 0.298, 0.707, 0.002],
      [0, 0.53, 0.696, 0.205, 0.096],
      [0, 0.797, 0.66, 0.002],
    ],
    6,
    0.003,
  );
  b.loft(
    gilt,
    [
      [0, 0.37, 0.769, 0.002],
      [0, 0.54, 0.769, 0.14, 0.066],
      [0, 0.72, 0.742, 0.002],
    ],
    6,
    0,
  );
}

function skirt(b: Brush) {
  b.joint = 'hips';
  // Fold the lining under the seat, not across the moving front seams.
  // The rear hem bears his weight on the garden stone (0.345 m / 0.32).
  b.loft(black, [
    [0, -1.058, -.36, .001], [0, -1.052, -.36, .38, .31],
    [0, -.7, -.36, .51, .36], [0, -.115, -.27, .72, .41],
    [0, .087, -.27, .001],
  ], 14, 0);
  // Eight independent fans of sliding lames. Shorten the two side
  // panels to expose the knee as it passes the supporting leg.
  for (let j = 0; j < 8; j++) {
    const a = (j * PI) / 4;
    const count = j % 4 === 0 ? 4 : 3;
    // Split axial fans on the middle column, preserving stitch coordinates.
    const halves = j % 2 ? 1 : 2;
    for (let h = 0; h < halves; h++) {
      const mid = a + ((h + .5) / halves - .5) * .756;
      b.joint = armourSockets[quadrant(sin(mid), cos(mid))];
      const steps = 8 / halves;
      const waist = b.vertices + 3 * (steps + 1);
      for (let i = 0; i < count; i++)
        b.lame(i === count - 1 ? laced : iron, steps, (u, v, lip) => {
          const f = (i + 1 - 1.19 * v) / count,
            t = a + (u - 0.5) * 0.756,
            r = 1 + 0.057 * (1 - v) - lip;
          return [
            sin(t) * (0.952 + 0.442 * f) * r,
            0.04 - f * (1.096 - 0.365 * abs(sin(a))) + 0.068 * (2 * u - 1) ** 2,
            cos(t) * (0.762 + 0.343 * f) * r,
          ];
        }, h / halves, (h + 1) / halves);
      b.fasten(waist, steps, .95, .064);
    }
  }
  b.joint = 'hips';
  b.plate(ink, 0, -0.104, 0, 1.03, 0.241, 0.799, 0.96, 0.011);
  b.plate(leaf, 0, -0.077, 0, 1.047, 0.038, 0.811, 0.99, 0);
  for (const s of sides) b.oval(gilt, 0, 0.004, s * 0.803, 0.189, 0.132, 0.058, 0.006, 8);
}

function cuirass(b: Brush) {
  b.joint = 'chest';
  b.oval(lacquer, 0, 0.34, 0, 1.032, 0.668, 0.744, 0.01, 18);
  b.plate(black, 0, -0.294, 0, 0.839, 0.538, 0.63, 0.99);
  for (let i = 0; i < 4; i++)
    b.lame(i === 0 ? iron : breast, 32, (u, v, lip) => {
      const a = u * 2 * PI,
        f = (i + 1 - 1.22 * v) / 4,
        r = 1.073 - 0.231 * f * f + 0.047 * (1 - v) - lip;
      return [r * sin(a), 0.817 - 0.89 * f - 0.127 * cos(a) ** 6, 0.763 * r * cos(a)];
    });
  for (const s of sides) {
    // Shoulder guards: swept, overlapping scales on a black under-cap.
    b.oval(lacquer, s * 0.96, 0.674, 0, 0.487, 0.333, 0.464, 0.009, 12);
    for (let i = 0; i < 4; i++)
      b.lame(i === 0 || i === 3 ? laced : iron, 20, (u, v, lip) => {
        const a = (s * PI) / 2 + (u - 0.5) * 4.77,
          f = (i + 1 - 1.26 * v) / 4,
          r = 0.451 + 0.153 * f + 0.089 * (1 - v) - lip;
        return [
          s * (0.893 + 0.181 * f) + r * sin(a),
          0.999 - 0.491 * f - 0.159 * (s * sin(a)) + 0.082 * cos(2 * a),
          r * cos(a),
        ];
      });
    b.loft(
      lacquer,
      [
        [s * 0.886, 0.691, 0, 0.556, 0.528],
        [s * 0.891, 0.873, 0, 0.581, 0.51],
        [s * 0.896, 1.027, 0, 0.481, 0.333],
        [s * 0.962, 1.086, 0, 0.003],
      ],
      16,
      0.005,
    );
    b.loft(
      leaf,
      [
        [s * 0.429, 0.828, 0.216, 0.018],
        [s * 0.728, 1.078, 0.134, 0.071],
        [s * 1.124, 1.087, 0.028, 0.047],
        [s * 1.552, 0.907, -0.172, 0.002],
      ],
      7,
      0.006,
      [0, 1, 0],
    );
    // Pendant cords framing the breastplate, not painted on the torso.
    b.oval(leaf, s * 0.657, 0.675, 0.676, 0.148, 0.13, 0.086, 0.004, 9);
    b.loft(
      black,
      [
        [s * 0.658, 0.695, 0.727, 0.081],
        [s * 0.591, 0.497, 0.782, 0.046],
        [s * 0.539, 0.313, 0.746, 0.043],
        [s * 0.553, 0.178, 0.704, 0.103],
        [s * 0.562, 0.095, 0.689, 0.002],
      ],
      8,
      0.003,
    );
    b.oval(leaf, s * 0.556, 0.343, 0.764, 0.063, 0.028, 0.064, 0, 7);
    // Torn ink lifts from behind both sode. Pinned roots and separately
    // phased tips; no simulated particles or changes to the attack trail.
    for (let i = 0; i < 6; i++) {
      const path: Ring[] = [];
      for (let k = 0; k <= 9; k++) {
        const t = k / 9,
          w = 0.112 * (1 - t * t) * (i % 2 ? 0.43 : 1) + 0.002;
        path.push([
          s * (1.073 + 0.056 * i + t * (0.464 + 0.28 * sin(2 * i)) + 0.14 * sin(t * 6)),
          0.691 - 0.052 * i + t * (0.403 + 0.224 * sin(4 * i)) + 0.08 * sin(t * 8 + i),
          -0.32 - t * (0.84 + 0.317 * i),
          w,
          w * 0.63,
        ]);
      }
      b.loft(plume, path, 5, 0, [1, 0, 0]);
    }
  }
}

// Both sockets use the same bevel and the same UVs around the section.
// At rest the steel closes to a point. During a swipe its terminal ring
// shares the ink socket's transverse axes (paint.ts), so a shrinking
// stroke cannot leave a second tip, a collar or a gap in the edge.
const joinWidth = 0.034;
const joinDepth = 0.013;
// The sword socket is the chord from the palm to the ink join. Tilt the
// grip around its centre and start with the same tangent at the guard.
// Subtracting a quadratic gives one convex edge and returns to y=0 only
// at the tip. Keep every ring in the socket plane, including the last.
const rake = 0.072;
export const templePitch = -Math.atan(rake);
const start = 0.154 * masterSwordScale * cos(templePitch);
// dy/dz at t = 1. Ink continues on this tangent, not the grip-to-tip chord.
export const templeTipSlope = rake * (1 - (2 * masterPointZ) / (masterPointZ - start));
// The penultimate section doubles as the root of the closing point.
const last = 15 / 16;
const lastZ = start + last * (masterPointZ - start);
export const lastSection = {
  y: rake * (lastZ - masterPointZ * last * last),
  z: lastZ - masterPointZ,
  width: (0.065 - 0.031 * last) / joinWidth,
  depth: (0.022 - 0.009 * last) / joinDepth,
};
export function templeBlade(b: Brush) {
  b.playerRows(steel, 10, 17, 0, (a, i) => {
    const t = i / 16;
    const z = start + t * (masterPointZ - start);
    const y = rake * (z - masterPointZ * t * t);
    const width = i === 16 ? joinWidth : 0.065 - 0.031 * t;
    const depth = i === 16 ? joinDepth : 0.022 - 0.009 * t;
    return [0 - depth * sin(a), y + width * cos(a), z];
  });
}

export function templeStroke(b: Brush) {
  // Sample one straight taper more closely towards the point. Both the
  // ivory and dark rails share the steel's section and angular stations.
  const rows: Ring[] = [];
  for (let i = 0; i < 9; i++) {
    const width = 0.89 ** i;
    rows.push([0, 0, 1 - width, width * joinWidth, width * joinDepth]);
  }
  rows.push([0, 0, 1, 0]);
  b.loft(stroke, rows, 10, 0, [0, 1, 0]);
}

export function templeArmour(b: Brush) {
  skirt(b);
  cuirass(b);
  kabuto(b);
}

// Pigments stay in display space until finishInk. UV.x runs along the
// hem on a plate and around the blade of the crest. Scratches are tied
// to those coordinates, so they cannot crawl as the shoulders rotate.
export const templeWash = `
  float splitArmour=smoothstep(.01,.2,fractureTime);
  if(k==${ember}. || k==${rags}.) {
    vec4 fibre=texture2D(brush,st*vec2(.58,1.34),-.7);
    float flare=1.-smoothstep(.22,.68,fractureTime);
    float core=abs(cos(st.x*6.283));
    vec3 coal=vec3(.046,.009,.023);
    vec3 heat=vec3(1.19,.045,.009)+vec3(.21,.38,.064)*smoothstep(.72,.99,core+.24*fibre.r);
    if(k==${rags}.) {
      if(fibre.b+.26*fibre.a<.11+.52*st.y || fractureTime<.2)discard;
      heat=mix(coal,vec3(.81,.033,.009),smoothstep(.58,1.1,core+.21*fibre.b));
    }
    finishInk(mix(coal,heat,splitArmour)*(.85+.19*sin(omen.x*7.+rest.y*8.)+.37*fibre.r+.62*flare));
    return;
  }
  if(k==${eye}.) {
    float core=smoothstep(.1,.34,st.y)*(1.-smoothstep(.72,1.,st.y));
    finishInk(vec3(1.6,.19,.018)*omen.y+mix(vec3(.32,1.06,.62),vec3(.74,.60,.21),splitArmour)*core*omen.y+charge*vec3(.28,.28,.22));
    return;
  }
  if(k==${plume}.) {
    vec4 split=texture2D(brush,st*vec2(.41,.85),-.8);
    if(omen.y<=0. || split.b+.32*split.r<.13+.57*st.y) discard;
    float red=smoothstep(.08,.47,st.y+.2*split.b)*omen.z;
    finishInk(vec3(.038,.023,.036)+.093*split.r+red*vec3(.7+.23*split.b,.014,.006));
    return;
  }
  if(k==${steel}. || k==${stroke}.) {
    // One continuous, bone-white cutting edge. The cooler flat darkens
    // into sumi along the same stroke; no second outline at the joint.
    // Signed distance in metres from the shared ring (vertex shader).
    float run=st.y;
    float bevel=cos(6.283*st.x);
    float tooth=texture2D(brush,vec2(st.x,run*.59),-1.).r-.43;
    float ha=smoothstep(.59,.76,bevel+.094*tooth);
    float tip=smoothstep(-.10,.10,run);
    vec3 steel=mix(vec3(.121,.136,.163),vec3(.434,.483,.52),smoothstep(-.54,.41,bevel));
    steel+=vec3(.161,.152,.108)*smoothstep(.52,.84,-bevel);
    steel=mix(steel,vec3(.053,.044,.057),tip);
    vec3 edge=mix(vec3(1.,.954,.811),vec3(.99,.615,.181),tip);
    finishInk(mix(steel,edge,ha)+.084*tooth);
    return;
  }
  if(k>=${gilt}. || k==${leaf}. || k==${lacquer}.) {
    vec2 uv=st+vec2(.019*sin(4.*st.y+st.x*9.),.023*st.x);
    vec4 dry=texture2D(brush,uv*vec2(1.3,.37),-1.25);
    vec4 drag=texture2D(brush,uv.yx*vec2(.58,.81),-1.3);
    float chips=dry.b+.32*drag.a+.24*drag.r;
    float fibre=.58*dry.r+.42*drag.r-.39;
    float sun=dot(N,vec3(-.44,.81,.38));
    float light=sun+.64*fibre+.42*(dry.b-.51);
    vec3 coal=vec3(.029,.021,.033);
    vec3 enamel=coal+vec3(.115,.105,.115)*(.48+.5*light+fibre);
    vec3 gold=mix(vec3(.47,.227,.039),vec3(.97,.667,.139),smoothstep(-.63,.24,light));
    gold+=vec3(.138,.242,.295)*smoothstep(.52,.72,light)+.27*fibre;
    gold=mix(gold,vec3(.256,.119,.041),.72*(1.-smoothstep(.18,.37,chips)));
    vec3 pigment=k==${lacquer}.?enamel:gold;
    if(k==${breast}.) {
      float h=st.y+.057*fibre;
      // Keep the central field dark behind both hands. Thin metal catches
      // the light down the breastbone, not in stripes across the chest.
      float ridge=abs(sin(6.283*st.x));
      float gleam=smoothstep(.49,.95,light)*.073;
      pigment=enamel+gleam*(1.-smoothstep(.24,.62,h));
      pigment*=1.-.68*smoothstep(.53,.95,h);
      pigment=mix(pigment,gold,.75*(1.-smoothstep(.021,.061,ridge+.02*fibre)));
      if(h<.071) pigment=coal;
    }
    if(k==${crest}.) {
      float bevel=abs(cos(6.283*st.x));
      pigment+=vec3(.136,.18,.182)*smoothstep(.72,.87,bevel+fibre);
      pigment*=.84+.16*smoothstep(.16,.46,bevel+fibre);
    }
    if(k==${iron}. || k==${laced}.) {
      float h=st.y+.066*fibre;
      float hem=1.-smoothstep(.145,.196,h);
      float rim=min(st.x,1.-st.x);
      float count=dye.x==0.?4.:10.;
      float gap=abs(fract(st.x*count)-.5);
      float aa=min(.31,.5*fwidth(st.x*count));
      float knot=(1.-smoothstep(.132-aa,.172+aa,gap))*(1.-smoothstep(.18,.27,abs(h-.574)));
      float cord=1.-smoothstep(.036,.082,abs(h-.56));
      float bound=k==${laced}.?1.:0.;
      vec3 plate=enamel+.041*light;
      plate=mix(plate,gold,bound*max(hem,1.-smoothstep(.013,.029,rim)));
      plate*=1.-.63*smoothstep(.63,.99,h);
      plate+=vec3(.21,.18,.14)*(1.-smoothstep(.018,.061,abs(h-.114)));
      pigment=mix(plate,coal,max(knot,cord));
      pigment+=gold*(.19+.38*bound)*knot*smoothstep(.31,.54,dry.b);
      // Close to the nape the distant blocks resolve into crossed silk
      // ties. Fade by both eye depth and projected stitch size; leave the
      // skirt, ordinary chase distance and combat silhouette untouched.
      float pitch=st.x*count*2.;
      float pixel=fwidth(pitch);
      float closeUp=smoothstep(.28,.49,gl_FragCoord.w)*(1.-smoothstep(.055,.17,pixel));
      if(dye.x>.5 && closeUp>0.) {
        float u=fract(pitch)-.5, v=h-.56;
        float taper=1.-smoothstep(.14,.235,abs(v));
        float width=.024+.026*taper;
        float edge=.45*pixel+.006;
        float stitch=abs(abs(u)-.91*abs(v));
        float silk=taper*(1.-smoothstep(width-edge,width+edge,stitch));
        float shade=taper*(1.-smoothstep(width+.018,width+.059,stitch));
        float thread=1.-smoothstep(.018,.036,abs(v));
        vec3 braid=mix(plate,coal,max(shade,thread));
        float sheen=.54+.23*bound+.15*sin(38.*v+9.*u)+.33*fibre;
        braid=mix(braid,gold*sheen,silk);
        pigment=mix(pigment,braid,closeUp);
      }
      if(h<.05) pigment=coal;
    }
    float heat=clamp(.18+.53*(1.-grazing)+.29*drag.b+.19*sin(omen.x*9.+rest.y*9.),0.,.88);
    // Red light between the plates; retain the dark knots and gilt rims.
    float seam=smoothstep(.61,.95,st.y)*(.7+.3*sin(omen.x*8.+rest.y*3.));
    pigment+=vec3(.86,.083,.009)*omen.z*(.39*(1.-grazing)+seam);
    if(splitArmour>0.) {
      float fissure=abs(rest.x+.24*rest.y+.12*sin(14.*rest.y)+.027*fibre);
      if(k==${crest}.) {
        float chip=abs(rest.x+.59+.34*rest.y+.153*abs(fract(rest.y*5.8)-.5)+.073*fibre);
        float split=1.-smoothstep(.009,.024,chip);
        pigment=mix(pigment,coal,splitArmour*(1.-smoothstep(.024,.049,chip)));
        pigment=mix(pigment,vec3(1.25,.19,.011),splitArmour*split);
      } else {
        float crack=k==${breast}.?1.-smoothstep(.13,.46,fissure):k==${laced}. || k==${iron}.?seam*.66:0.;
        pigment=mix(pigment,vec3(1.24,.107,.018),splitArmour*crack);
      }
    }
    pigment=mix(pigment,vec3(1.31,.263,.022)+.53*pigment,charge*heat*smoothstep(.05,.32,pigment.r));
    finishInk(pigment);
    return;
  }
`;

export function templeGreaves(b: Brush, side: 'L' | 'R') {
  b.joint = `shin${side}`;
  // One long flute on a dark shin rather than bands around the calf.
  b.loft(
    leaf,
    [
      [0, 0.074, -0.111, 0.002],
      [0, 0.153, -0.118, 0.015],
      [0, 0.346, -0.095, 0.002],
    ],
    6,
    0,
  );
  b.joint = `arm${side}`;
  // Black at the elbow, then one bright reverse-tapered wrist cuff.
  b.plate(gilt, 0, 0.157, 0, 0.102, 0.077, 0.097, 0.9, 0.004);
}
