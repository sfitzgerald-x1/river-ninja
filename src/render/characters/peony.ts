import * as T from 'three';
import type { Brush, Ring } from './model';
import { coat, nodesOf, plume, ribbon, sleeve, tails, tassel, weave, type Span } from './peonyCloth';

// The Peony Fan: gatekeeper of the lantern pagoda. Poppy silk, a silver plume
// and one open fan in a single socket mesh. Units are metres at rig scale 1.
const { sin, cos, PI, abs, max, min } = Math;
const tau = 2 * PI;

// Her own band of swatches. Nothing else in the cast is numbered from 100.
const [silk, petal, under, tail, wine, coral, night, gilt] = [100, 101, 102, 103, 104, 105, 106, 107];
const [pearl, smoke, linen, eyes, socket, pleat, blush] = [108, 109, 110, 111, 112, 113, 114];
const [obi, rose, shell, veil, poppy, feather, cuff, mask] = [115, 116, 117, 118, 119, 120, 121, 122];

/** The fan opens about its pivot: +Y up the middle rib, +Z out of the painted face. */
export const fanSpread = 1.218;
export const fanRadius = 0.47;
/** The pink socket in the middle of the face, where her ward gathers. */
export const fanSocket = 0.285;
const wedges = 12,
  fanRoot = 0.05;

// Seven pointed lobes and a stem. The same stencil prints on both faces of
// the fan and in the cloth's own coordinates, so no decal slides or z-fights.
export const maplePrint = `
  uniform bool autumn;
  float mapleLobe(vec2 p,vec2 axis,float reach){
    float t=dot(p,axis)/reach;
    float d=abs(dot(p,vec2(axis.y,-axis.x)));
    return min(t+.035,min(.09+.32*t,.34*(1.-t))-d);
  }
  float maple(vec2 p,vec2 up){
    vec2 q=vec2(dot(p,vec2(up.y,-up.x)),dot(p,up));
    float stem=min(.024-abs(q.x+.08*q.y),min(q.y+.54,-q.y));
    q.x=abs(q.x);
    float blade=max(mapleLobe(q,vec2(0.,1.),1.),mapleLobe(q,vec2(.588,.809),.91));
    blade=max(blade,mapleLobe(q,vec2(.951,.309),.83));
    blade=max(blade,mapleLobe(q,vec2(.934,-.358),.55));
    return smoothstep(-.028,.028,max(stem,blade));
  }
`;

// Cloth keeps the shared brush. Jewels, silver, blossoms and the painted fan
// finish early instead: they are what must still read at forty metres.
export const peonyWash = `
  if(k>=100.) {
    float fold=clamp(.16+.80*v+.24*stain+.22*fibre,0.,1.);
    float rim=smoothstep(.74,1.,pool);
    vec3 plum=vec3(.286,.082,.192), soot=vec3(.085,.06,.10);
    vec3 cloth=mix(plum,vec3(.929,.204,.322),smoothstep(.02,.48,fold));
    cloth=mix(cloth,vec3(1.,.463,.408),.85*smoothstep(.68,1.,fold));
    vec3 lining=mix(vec3(.16,.045,.11),vec3(.43,.11,.25),fold);
    vec3 leaf=mix(vec3(.62,.36,.10),vec3(1.,.87,.55),fold);
    vec3 ivory=mix(vec3(.627,.608,.682),vec3(1.,.973,.894),smoothstep(.20,.56,fold));
    if(k==${mask}.) {
      // Cut on the bias. Taper the lit panel towards the chin without
      // changing the outer contour. The pleats follow the pull at the ears.
      vec2 p=vec2(abs(rest.x),-rest.y)*1000.;
      float across=p.x+.52*p.y;
      float side=smoothstep(79.,112.,across);
      float light=.42+.40*fold-.36*side+.05*stain;
      float pull=p.x+.82*p.y+.002*p.y*p.y+rest.x*48.;
      float pleat=1.-smoothstep(0.,9.,abs(pull-134.));
      float crest=1.-smoothstep(0.,5.,abs(pull-125.));
      light+=(.25*crest-.38*pleat)*smoothstep(27.,80.,p.x);
      light+=.16*(1.-smoothstep(0.,15.,abs(p.x-.19*p.y)));
      vec3 shade=autumn?vec3(.21,.053,.063):vec3(.16,.038,.114);
      vec3 dye=autumn?vec3(.73,.228,.117):vec3(.76,.115,.292);
      vec3 finish=mix(shade,dye,clamp(light,0.,1.));
      vec3 thread=vec3(1.,.762,.362);
      // One small sprig, high on the cheek rather than across the lips.
      vec2 q=(rest.xy-vec2(.061,-.051))/.021;
      if(rest.z>.06 && dot(q,q)<1.1) {
        float stitch;
        if(autumn) stitch=maple(q,vec2(.46,.888));
        else {
          float petal=cos(5.*atan(q.x,q.y+.0001));
          float r=dot(q,q);
          float edge=.38+.29*petal-.23*smoothstep(.78,1.,petal);
          stitch=1.-smoothstep(edge-.04,edge+.04,r);
          thread=vec3(1.,.76,.74);
        }
        finish=mix(finish,thread,.74*stitch);
      }
      finish=mix(finish,vec3(1.,.79,.41),smoothstep(.786,.834,st.y));
      finishInk(finish+.04*grain); return;
    }
    // Espresso in the shade of the folds, hot orange only on their ridges.
    if(autumn) {
      vec3 bark=vec3(.169,.094,.082), rust=vec3(.475,.169,.098);
      vec3 flame=vec3(.859,.349,.114), gold=vec3(.957,.706,.259);
      vec3 cream=vec3(1.,.894,.627);
      vec3 umber=vec3(.086,.046,.035);
      lining=mix(umber,bark*1.42,fold);
      leaf=mix(gold,cream,fold);
      ivory=mix(gold,cream,smoothstep(.06,.61,fold));
      cloth=mix(bark,rust,smoothstep(.08,.68,fold));
      cloth=mix(cloth,flame,.72*smoothstep(.73,1.,fold));
      if(k==${pleat}. || k==${blush}.) {
        // Register across the ribs, not once per narrow pleat. The paired
        // large leaves flank the light at the pivot of the painted arc.
        vec2 p=vec2(abs(rest.x),rest.y);
        vec3 paint=mix(umber,rust,(k==${pleat}.?.34:.6)*fold);
        if(st.y<.36) paint=mix(rust,flame,fold);
        if(st.y<.20) paint=lining;
        paint=mix(paint,leaf,maple((p-vec2(.14,.244))/.139,vec2(.42,.908)));
        paint=mix(paint,flame,maple((p-vec2(.301,.187))/.084,vec2(.89,.456)));
        if(st.y>.833) paint=leaf;
        if(st.y>.878) paint=mix(rust,flame,.62+.38*fold);
        if(st.y>.96 || length((st-vec2(.5,.918))*vec2(.23,1.))<.021) paint=cream;
        paint*=.8+.2*smoothstep(0.,.12,.5-abs(st.x-.5));
        finishInk(paint+.05*grain); return;
      }
      if(k==${tail}. || k==${petal}. || k==${under}.) {
        float across=cos(6.2831853*st.x);
        vec3 face=k==${under}.?mix(rust,flame,fold):cloth;
        col=mix(face,lining,step(.5,st.x));
        if(k==${tail}.) {
          // Unequal, windblown prints on the hanging sleeve and split train.
          vec2 p=vec2(across,st.y*5.);
          col=mix(col,leaf,maple((p-vec2(.08,2.36))/.91,vec2(-.53,-.848)));
          col=mix(col,flame,maple((p-vec2(-.26,3.42))/.54,vec2(.32,-.947)));
        }
        if(st.y>.86) col=mix(rust,flame,fold);
        if((abs(across)>.84 && abs(across)<.964 && st.y>.27) || (st.y>.824 && st.y<.86)) col=leaf;
        finishInk(col+.04*grain); return;
      }
      if(k==${cuff}.) {
        vec2 p=vec2(fract(st.x*3.)-.5,.61-st.y);
        finishInk(mix(cloth,leaf,maple(p*2.18,vec2(.34,.94)))); return;
      }
      if(k==${coral}. || k==${rose}.) { finishInk(mix(flame,gold,fold)); return; }
      if(k==${night}. || k==${obi}.) {
        col=lining;
        if(k==${obi}. && (abs(st.y-.27)<.02 || abs(st.y-.75)<.02)) col=leaf;
        finishInk(col); return;
      }
      if(k==${veil}. || k==${poppy}.) { finishInk(mix(rust,flame,fold)); return; }
      if(k==${shell}.) { finishInk(mix(flame,leaf,smoothstep(.06,.74,st.y))); return; }
      if(k==${socket}.) { finishInk(mix(gold,cream,.32+.64*charge)); return; }
    }
    if(k==${silk}. || k==${cuff}.) col=cloth;
    if(k==${wine}.) col=lining;
    if(k==${coral}.) col=mix(vec3(.80,.16,.25),vec3(1.,.53,.45),fold);
    if(k==${night}.) col=vec3(.052,.04,.068)+vec3(.17,.14,.20)*v+.05*fibre;
    if(k==${veil}.) col=mix(plum,vec3(.80,.15,.27),smoothstep(.05,.8,fold));
    if(k==${petal}. || k==${under}. || k==${tail}.) {
      // Across the flattened loft: 1 on either selvedge, the outside first.
      float edge=abs(cos(6.2831853*st.x));
      vec3 face=k==${under}.?mix(plum,vec3(.70,.13,.29),fold):cloth;
      col=mix(face,lining,step(.5,st.x));
      if(edge>.88 && edge<.962 && st.y>.3) { finishInk(leaf); return; }
    }
    if(k==${obi}.) {
      col=vec3(.052,.04,.068)+vec3(.13,.11,.17)*v;
      if(abs(st.y-.27)<.015 || abs(st.y-.75)<.015) { finishInk(leaf); return; }
      if(abs(st.y-.51)<.021) col=vec3(.93,.25,.36);
    }
    if(k==${pearl}. || k==${smoke}.) {
      float lock=.5+.5*sin(st.x*50.+rest.y*17.+3.*fibre);
      vec3 hair=mix(vec3(.627,.608,.682),vec3(1.,.973,.894),smoothstep(.22,.60,.72*fold+.36*lock));
      if(k==${smoke}.) hair=mix(vec3(.12,.085,.145),vec3(.45,.42,.51),.7*fold*lock);
      finishInk(mix(hair,soot,.8*rim)+.04*grain);
      return;
    }
    if(k==${linen}. || k==${feather}.) {
      float quill=k==${feather}.?.16*smoothstep(.75,1.,abs(sin(st.x*25.))):0.;
      finishInk(mix(ivory-quill,soot,.8*rim)+.04*grain);
      return;
    }
    if(k==${eyes}.) { finishInk(vec3(1.,.93,.90)); return; }
    if(k==${gilt}.) { finishInk(mix(leaf,soot,.5*rim)); return; }
    if(k==${socket}.) { finishInk(mix(vec3(1.,.475,.831),vec3(1.,.90,.96),.12+.45*charge*v)); return; }
    if(k==${rose}.) { finishInk(mix(vec3(.80,.27,.44),vec3(1.,.73,.70),fold)); return; }
    if(k==${poppy}.) { finishInk(mix(mix(vec3(.66,.07,.18),vec3(1.,.33,.36),fold),soot,.6*rim)); return; }
    if(k==${shell}.) {
      vec3 bloom=mix(vec3(.87,.72,.76),vec3(1.,.973,.894),smoothstep(.1,.45,fold));
      finishInk(mix(vec3(.96,.55,.60),bloom,smoothstep(.02,.34,st.y)));
      return;
    }
    if(k==${pleat}. || k==${blush}.) {
      // One wedge: st.x across the pleat, st.y from the pivot to the rim.
      vec3 paint=k==${pleat}.?mix(vec3(.68,.09,.20),vec3(.95,.21,.32),fold):mix(vec3(.66,.13,.36),vec3(.95,.38,.56),fold);
      if(st.y<.20) paint=lining;
      else if(st.y<.36) paint=mix(paint,vec3(1.,.463,.408),.55);
      vec2 seal=vec2((st.x-.5)*.075,(st.y-.73)*${(fanRadius - fanRoot).toFixed(3)});
      if(dot(seal,seal)<.00013) paint=vec3(1.,.973,.894);
      if(st.y>.835) paint=leaf;
      if(st.y>.872) paint=mix(vec3(.89,.85,.80),vec3(1.,.973,.894),smoothstep(.1,.4,fold));
      seal=vec2((st.x-.5)*.095,(st.y-.937)*${(fanRadius - fanRoot).toFixed(3)});
      if(dot(seal,seal)<.00007) paint=leaf;
      paint*=.80+.20*smoothstep(0.,.12,.5-abs(st.x-.5));
      finishInk(paint+.05*grain);
      return;
    }
  }
`;

const spot = (v: T.Vector3, w: number, d = w): Ring => [v.x, v.y, v.z, w, d];
const at = (x: number, y: number, z: number) => new T.Vector3(x, y, z);

/** Five notched petals round a gold heart, lying flat to `normal`. */
function blossom(b: Brush, color: number, c: T.Vector3, normal: T.Vector3, r: number, turn = 0) {
  const n = normal.clone().normalize();
  const e = at(0, 1, 0).addScaledVector(n, -n.y).normalize();
  const f = e.clone().cross(n);
  for (let i = 0; i < 5; i++) {
    const a = turn + (i * tau) / 5;
    const out = e.clone().multiplyScalar(cos(a)).addScaledVector(f, sin(a));
    const side = out.clone().cross(n);
    const p = (t: number, lift: number) => c.clone().addScaledVector(out, t * r).addScaledVector(n, lift * r);
    b.loft(
      color,
      [
        spot(p(0.1, 0.04), 0.1 * r, 0.05 * r),
        spot(p(0.7, 0.13), 0.36 * r, 0.09 * r),
        spot(p(1, 0.17), 0.1 * r, 0.02 * r),
      ],
      5,
      0.003,
      [side.x, side.y, side.z],
    );
  }
  const heart = (lift: number) => c.clone().addScaledVector(n, lift * r);
  b.loft(gilt, [spot(heart(0.05), 0.24 * r), spot(heart(0.2), 0.17 * r), spot(heart(0.24), 0.001)], 6, 0, [e.x, e.y, e.z]);
}

/** A bead and a bound skirt of thread, hanging from `c`. */
function tuft(b: Brush, color: number, c: T.Vector3, length: number, w = 0.013) {
  const y = c.y - length;
  b.loft(gilt, [[c.x, c.y, c.z, 0.003], [c.x, y + 0.075, c.z, 0.003]], 4, 0);
  b.loft(gilt, [[c.x, y + 0.09, c.z, 0.002], [c.x, y + 0.08, c.z, w * 0.85], [c.x, y + 0.068, c.z, w * 0.6]], 6, 0.001);
  b.loft(
    color,
    [
      [c.x, y + 0.07, c.z, w * 0.55],
      [c.x, y + 0.03, c.z, w],
      [c.x, y + 0.012, c.z, w * 0.8],
      [c.x, y, c.z, 0.001],
    ],
    6,
    0.002,
  );
}

function head(b: Brush) {
  b.joint = 'hood';
  b.oval(night, 0, 0, 0.012, 0.112, 0.14, 0.118, 0.003, 16);
  // The silver cap turns under itself at the hairline, leaving the face in shadow.
  b.loft(
    pearl,
    [
      [0, 0.0, -0.132, 0.003],
      [0, 0.01, -0.105, 0.085, 0.098],
      [0, 0.02, -0.035, 0.127, 0.136],
      [0, 0.03, 0.035, 0.13, 0.133],
      [0, 0.048, 0.076, 0.119, 0.108],
    ],
    20,
    0.006,
  );
  b.loft(smoke, [[0, 0.048, 0.076, 0.119, 0.108], [0, 0.048, 0.07, 0.1, 0.09], [0, 0.04, 0.03, 0.09, 0.08]], 20, 0);
  // Swept across the brow away from the fan, each point lower than the last.
  for (let i = 0; i < 5; i++) {
    const x = 0.05 - 0.03 * i;
    b.loft(
      i === 3 ? smoke : pearl,
      [
        [x + 0.01, 0.158, 0.07, 0.012, 0.006],
        [x - 0.008, 0.118, 0.123 - 0.007 * abs(i - 1), 0.026, 0.011],
        [x - 0.026, 0.078 - 0.004 * i, 0.13 - 0.011 * abs(i - 1), 0.021, 0.009],
        [x - 0.05, 0.036 - 0.004 * i, 0.128 - 0.012 * i, 0.001],
      ],
      7,
      0.003,
    );
  }
  for (const s of [-1, 1]) {
    // Two cut locks frame each cheek; the longer pair falls past the jaw.
    b.loft(
      pearl,
      [
        [s * 0.055, 0.15, 0.075, 0.014, 0.01],
        [s * 0.108, 0.075, 0.09, 0.026, 0.014],
        [s * 0.126, -0.03, 0.074, 0.021, 0.012],
        [s * 0.118, -0.105, 0.085, 0.015, 0.008],
        [s * 0.098, s > 0 ? -0.155 : -0.185, 0.098, 0.001],
      ],
      8,
      0.004,
    );
    b.loft(
      smoke,
      [
        [s * 0.112, 0.06, 0.05, 0.012],
        [s * 0.137, -0.05, 0.036, 0.018, 0.012],
        [s * 0.134, -0.13, 0.034, 0.011],
        [s * 0.15, -0.205, 0.04, 0.001],
      ],
      7,
      0.003,
    );
    b.loft(
      eyes,
      [
        [s * 0.014, 0.0, 0.133, 0.001],
        [s * 0.036, 0.005, 0.129, 0.0095, 0.005],
        [s * 0.06, 0.014, 0.117, 0.0085, 0.005],
        [s * 0.083, 0.029, 0.098, 0.001],
      ],
      6,
      0,
      [0, 1, 0],
    );
  }
  // A single wrap, from the chin up to the turned-in gold binding. The
  // bridge rises out of the cloth instead of a separate tube on the nose.
  // Millimetres: height, half-width, centre Z, depth, nose, rise at bridge.
  const wrap = [
    [-150, 1, 15, 1, 0, 0],
    [-130, 57, 16, 78, 0, 0],
    [-95, 90, 20, 110, 1, 0],
    [-72, 104, 20, 118, 6, 0],
    [-55, 112, 20, 122, 13, 1],
    [-29, 115, 16, 122, 12, 5],
    [-24, 115, 15, 121, 8, 8],
    [-24, 103, 12, 110, 3, 8],
  ];
  b.playerRows(mask, 24, wrap.length, .004, (a, i) => {
    const [y, w, z, d, nose, rise] = wrap[i];
    const front = -sin(a), bridge = max(0, front) ** 6;
    return [w * cos(a) / 1000, (y + rise * bridge) / 1000, (z + d * front + nose * bridge * bridge) / 1000];
  });
  b.loft(gilt, [[0, 0.052, 0.126, 0.001], [0, 0.036, 0.134, 0.0085, 0.006], [0, 0.012, 0.135, 0.001]], 6, 0.001);
  // Gathered over the free ear, then pinned with peonies.
  b.loft(
    pearl,
    [[0.03, 0.13, -0.03, 0.05, 0.03], [-0.05, 0.155, -0.045, 0.046, 0.034], [-0.11, 0.142, -0.056, 0.028]],
    9,
    0.004,
    [0, 0, 1],
  );
  b.oval(night, -0.107, 0.142, -0.056, 0.033, 0.033, 0.033, 0.002, 9);
  for (const [x, y, z] of [[-0.262, 0.262, 0.012], [-0.25, 0.185, 0.03]])
    b.loft(gilt, [[x, y, z, 0.001], [x + 0.008, y - 0.004, z, 0.0065], [-0.03, 0.115 + 0.12 * (y - 0.185), 0.075, 0.0045]], 6, 0.001);
  blossom(b, poppy, at(-0.142, 0.158, 0.028), at(-0.4, 0.14, 0.9), 0.082, 0.2);
  blossom(b, rose, at(-0.092, 0.198, 0.02), at(-0.15, 0.5, 0.85), 0.05, 0.6);
  blossom(b, gilt, at(-0.108, 0.098, 0.062), at(-0.45, -0.1, 0.88), 0.036);
  blossom(b, poppy, at(-0.135, 0.148, -0.105), at(-0.35, 0.1, -0.93), 0.074, 0.5);
  blossom(b, rose, at(-0.085, 0.09, -0.115), at(-0.1, -0.2, -0.97), 0.042);
  tuft(b, silk, at(-0.152, 0.085, 0.04), 0.23);
  b.oval(rose, 0.13, -0.012, 0.055, 0.015, 0.015, 0.015, 0.001, 7);
  tuft(b, gilt, at(0.13, -0.02, 0.055), 0.14, 0.011);
}

/** One lock of the plume. `lift` fans it off the shared curve toward the tips. */
function lock(b: Brush, color: number, curve: T.CatmullRomCurve3, lift: number, z: number, width: number, reach = 1) {
  const n = 12,
    path: Ring[] = [];
  for (let j = 0; j <= n; j++) {
    const u = (j / n) * reach;
    const p = curve.getPoint(u),
      t = curve.getTangent(u);
    const off = lift * (0.25 + 1.05 * u);
    const s = j / n;
    const w = max(0.001, width * (0.42 * (1 - s ** 4) + 0.75 * sin(PI * s ** 0.85)));
    path.push([p.x + t.y * off, p.y - t.x * off, p.z + z * min(1, 3 * u), w, max(0.001, w * 0.4)]);
  }
  b.loft(color, path, 8, 0.005, [0, 1, 0]);
}

function trunk(b: Brush) {
  b.joint = 'neck';
  b.oval(night, 0, 0, -0.01, 0.088, 0.17, 0.088, 0.002, 9);
  b.joint = 'chest';
  b.loft(
    silk,
    [
      [0, -0.05, 0, 0.116, 0.09],
      [0, 0.1, 0.002, 0.124, 0.096],
      [0, 0.22, 0.014, 0.15, 0.114],
      [0, 0.32, 0.016, 0.165, 0.104],
      [0, 0.385, 0.03, 0.128, 0.082],
      [0, 0.432, 0.042, 0.07, 0.066],
      [0, 0.445, 0.044, 0.05],
    ],
    18,
    0.007,
  );
  // The collar stands a finger off the neck and closes behind it.
  b.loft(
    silk,
    [
      [0.088, 0.418, 0.075, 0.018, 0.01],
      [0.08, 0.452, 0.015, 0.024, 0.011],
      [0, 0.462, -0.034, 0.026, 0.012],
      [-0.08, 0.452, 0.015, 0.024, 0.011],
      [-0.088, 0.418, 0.075, 0.018, 0.01],
    ],
    7,
    0.004,
    [0, 1, 0],
  );
  for (const s of [-1, 1]) {
    // Her left lies over her right.
    const z = s > 0 ? 0.008 : 0;
    b.loft(
      linen,
      [
        [s * 0.064, 0.44, 0.075, 0.013, 0.008],
        [s * 0.047, 0.375, 0.122 + z, 0.02, 0.009],
        [0, 0.27, 0.139 + z, 0.022, 0.009],
        [-s * 0.052, 0.17, 0.12 + z, 0.008],
      ],
      7,
      0.003,
    );
    b.loft(
      s > 0 ? silk : veil,
      [
        [s * 0.098, 0.425, 0.05, 0.02, 0.012],
        [s * 0.089, 0.36, 0.114 + z, 0.031, 0.013],
        [s * 0.04, 0.262, 0.139 + z, 0.036, 0.013],
        [-s * 0.032, 0.17, 0.125 + z, 0.033, 0.012],
        [-s * 0.085, 0.09, 0.09, 0.018, 0.01],
      ],
      8,
      0.005,
    );
    b.loft(
      coral,
      [
        [s * 0.128, 0.39, 0.062, 0.002],
        [s * 0.121, 0.33, 0.112 + z, 0.008, 0.006],
        [s * 0.074, 0.235, 0.137 + z, 0.009, 0.006],
        [s * 0.012, 0.155, 0.13 + z, 0.002],
      ],
      6,
      0,
    );
  }
  b.loft(
    obi,
    [
      [0, -0.074, 0, 0.12, 0.094],
      [0, -0.064, 0, 0.133, 0.106],
      [0, 0.0, 0, 0.127, 0.102],
      [0, 0.075, 0.002, 0.13, 0.104],
      [0, 0.148, 0.006, 0.146, 0.116],
      [0, 0.158, 0.006, 0.136, 0.108],
    ],
    20,
    0.007,
  );
  // A pink knot and one white bloom in front; a flat bow over the tails behind.
  for (const s of [-1, 1]) {
    b.loft(
      rose,
      [[0.012, 0.03, 0.112, 0.012], [0.012 + s * 0.042, 0.03 + 0.018 * s, 0.116, 0.022, 0.011], [0.012 + s * 0.072, 0.024 + 0.03 * s, 0.1, 0.002]],
      7,
      0.003,
      [0, 1, 0],
    );
    b.loft(
      wine,
      [
        [s * 0.012, 0.045, -0.114, 0.02, 0.014],
        [s * 0.07, 0.078, -0.138, 0.048, 0.02],
        [s * 0.135, 0.088, -0.134, 0.052, 0.018],
        [s * 0.165, 0.07, -0.12, 0.012, 0.008],
      ],
      9,
      0.005,
      [0, 1, 0],
    );
  }
  b.oval(rose, 0, 0.045, -0.134, 0.027, 0.034, 0.02, 0.003, 8);
  blossom(b, shell, at(0.012, 0.03, 0.12), at(0.05, 0.05, 1), 0.044);
  b.joint = 'hips';
  b.loft(silk, [[0, -0.11, 0, 0.115, 0.095], [0, 0, 0, 0.136, 0.108], [0, 0.09, 0, 0.12, 0.096]], 14, 0.004);
}

function skirt(b: Brush, sew: (strand: Span['strand'], draw: () => void) => void) {
  b.joint = 'topString';
  sew('coat', () => {
    // A short inner bell closes the gaps between petals, from above and below.
    const bell = (t: number, side: number): Ring => [0, 0.06 - 0.36 * t, 0, 0.12 + 0.315 * t, side * (0.094 + 0.205 * t)];
    b.loft(wine, [bell(0, 1), bell(0.3, 1), bell(0.66, 1)], 18, 0.003);
    b.loft(wine, [bell(0.66, -1), bell(0.3, -1), bell(0.05, -1)], 18, 0);
    const lengths = [1.02, 0.92, 1.08, 0.94, 1.1, 0.96, 1.16, 0.9];
    for (const inner of [true, false])
      for (let i = 0; i < 8; i++) {
        const a = ((i + (inner ? 0.5 : 0)) * tau) / 8;
        const long = lengths[inner ? (i + 3) % 8 : i] + (inner ? 0.1 : 0);
        const guide: [number, number, number] = [0.42 * cos(a), 0, -0.3 * sin(a)];
        const row = (t: number, w: number, d: number, skew = 0): Ring => [
          ...coat(a + skew, t * long, inner ? -0.012 : 0.008),
          w,
          d,
        ];
        b.loft(
          inner ? under : petal,
          [
            row(0, 0.05, 0.012),
            row(0.22, 0.082, 0.015),
            row(0.48, 0.128, 0.018),
            row(0.72, 0.15, 0.017),
            row(0.88, 0.106, 0.012, 0.03),
            row(1.05, 0.002, 0.002, 0.09),
          ],
          8,
          0.007,
          guide,
        );
        if (inner) continue;
        const normal = at(sin(a), 0.42, cos(a));
        blossom(b, shell, at(...coat(a + 0.02, 0.7 * long, 0.03)), normal, 0.05, i);
        if (i % 2) blossom(b, i % 4 === 1 ? rose : shell, at(...coat(a + 0.2, 0.52 * long, 0.03)), normal, 0.027, i);
      }
    // Knot cords over the front pleat: gold, then scarlet.
    for (const [x, length, color] of [[0.0, 0.2, gilt], [0.035, 0.15, silk]] as const) {
      b.loft(color, [[x, 0.1, 0.118, 0.005], [x, 0.04, 0.178, 0.005], [x, -0.02, 0.246, 0.005]], 5, 0.001);
      tuft(b, color, at(x, -0.018, 0.246), length, 0.015);
    }
  });
  for (const strand of tails)
    sew(strand, () => {
      const curve = new T.CatmullRomCurve3(nodesOf(strand).map((n) => at(...n)));
      const wide = [0.05, 0.072, 0.095, 0.112, 0.116, 0.1, 0.066, 0.002];
      for (const lined of [false, true])
        b.loft(
          lined ? wine : tail,
          wide.map((w, j): Ring => {
            const u = (j / 7) * (lined ? 0.9 : 1),
              p = curve.getPoint(u);
            const s = strand === tails[0] ? -1 : 1;
            return lined ? [p.x + s * 0.05 * u, p.y + 0.015 - 0.02 * u, p.z + 0.025, w * 0.9, 0.007] : [p.x, p.y, p.z, w, max(0.002, 0.015 * (1 - u))];
          }),
          9,
          0.006,
          [-1, 0, 0],
        );
    });
}

function arms(b: Brush) {
  for (const side of ['R', 'L'] as const) {
    b.joint = `upper${side}`;
    b.loft(silk, [[0, -0.06, 0, 0.022], [0, -0.022, 0, 0.068], [0, 0.08, 0, 0.074], [0, 0.2, 0, 0.063], [0, 0.29, 0, 0.056]], 12, 0.006);
    // Two courses of feathers fall down the arm from the point of the shoulder.
    for (let course = 0; course < 2; course++)
      for (let i = 0; i < 6; i++) {
        const a = ((i + course * 0.5) * tau) / 6,
          s = sin(a),
          c = cos(a);
        const long = (course ? 0.125 : 0.178) + 0.018 * cos(3 * a),
          r = course ? 0.006 : 0;
        const row = (t: number, radius: number, w: number, d: number): Ring => [s * (radius + r), -0.062 + t * (long + 0.062), c * (radius + r), w, d];
        b.loft(
          feather,
          [row(0, 0.018, 0.012, 0.006), row(0.3, 0.076, 0.044, 0.01), row(0.68, 0.094, 0.042, 0.009), row(1, 0.112, 0.001, 0.001)],
          6,
          0.005,
          [c, 0, -s],
        );
      }
    b.joint = `arm${side}`;
    b.loft(night, [[0, 0, 0.0, 0.05], [0, 0, 0.1, 0.05], [0, 0, 0.2, 0.039], [0, 0, 0.305, 0.031]], 12, 0.005);
    for (const [z, r] of [[0.165, 0.047], [0.215, 0.041], [0.265, 0.038]])
      b.loft(gilt, [[0, 0, z, r - 0.006], [0, 0, z + 0.001, r], [0, 0, z + 0.009, r], [0, 0, z + 0.01, r - 0.006]], 9, 0);
    // The cuff returns up its own inside in wine.
    const free = side === 'R';
    const lip = free ? 0.145 : 0.095,
      width = free ? 0.074 : 0.079,
      depth = free ? 0.09 : 0.082,
      sag = free ? -0.03 : -0.004;
    b.loft(cuff, [[0, 0, -0.055, 0.052], [0, 0, 0.02, 0.066], [0, sag, lip, width, depth]], 14, 0.006);
    b.loft(gilt, [[0, sag, lip, width, depth], [0, sag, lip + 0.008, width + 0.001, depth + 0.001]], 14, 0.002);
    b.loft(wine, [[0, sag, lip + 0.008, width, -depth], [0, sag, lip - 0.02, 0.064, -0.074], [0, 0, 0.02, 0.05, -0.052]], 14, 0);
  }
  // Open right hand: +Z along the fingers, +Y out of the palm.
  b.joint = 'sword';
  b.loft(
    night,
    [
      [0, 0, -0.015, 0.027, 0.023],
      [0, 0, 0.035, 0.036, 0.017],
      [0, 0.002, 0.08, 0.038, 0.014],
      [0, 0.002, 0.093, 0.03, 0.01],
    ],
    10,
    0.003,
  );
  for (let i = -1.5; i < 2; i++) {
    const long = 0.092 - 0.009 * abs(i - 0.4),
      splay = i * 0.17;
    const joint = (t: number, y: number, r: number): Ring => [i * 0.0185 + splay * t * long, y, 0.082 + t * long, r];
    b.loft(night, [joint(0, 0, 0.0095), joint(0.45, 0.004, 0.0088), joint(0.8, 0.016, 0.0072), joint(1, 0.028, 0.0015)], 6, 0.002);
  }
  b.loft(night, [[-0.026, 0, 0.022, 0.012], [-0.056, 0.007, 0.05, 0.0105], [-0.074, 0.016, 0.078, 0.002]], 6, 0.002);
  // Left fist closed round the sticks, which run along +Y.
  b.joint = 'offhand';
  b.oval(night, 0, 0, -0.004, 0.036, 0.044, 0.03, 0.003, 9);
  for (let i = 0; i < 4; i++) {
    const y = 0.031 - 0.0205 * i;
    b.loft(night, [[0.032, y, 0.004, 0.0095], [0.024, y, 0.03, 0.0105], [-0.014, y, 0.036, 0.01], [-0.034, y, 0.016, 0.004]], 6, 0.002, [0, 1, 0]);
  }
}

function sleeveDrape(b: Brush, sew: (strand: Span['strand'], draw: () => void) => void) {
  b.joint = 'bottomString';
  sew(sleeve, () => {
    const curve = new T.CatmullRomCurve3(nodesOf(sleeve).map((n) => at(...n)));
    const wide = [0.05, 0.085, 0.112, 0.118, 0.098, 0.062, 0.002];
    for (const back of [false, true])
      b.loft(
        tail,
        wide.map((w, j): Ring => {
          const u = (j / 6) * (back ? 0.86 : 1),
            p = curve.getPoint(u);
          return [p.x - (back ? 0.03 : 0), p.y, p.z - (back ? 0.05 * u : 0), w, max(0.002, 0.014 * (1 - u))];
        }),
        10,
        0.006,
        [0, 0, back ? 1 : -1],
      );
    blossom(b, shell, at(-0.024, -0.27, 0.115), at(1, 0.15, 0), 0.044);
    blossom(b, gilt, at(-0.058, -0.375, 0.115), at(1, 0.2, 0), 0.026, 0.4);
    blossom(b, shell, at(-0.088, -0.25, 0.09), at(-1, -0.1, 0), 0.04, 0.3);
  });
}

function legs(b: Brush) {
  for (const side of ['R', 'L'] as const) {
    b.joint = `thigh${side}`;
    // Keep the top of each leg under the sash, even as the hip folds into a glide.
    b.loft(wine, [[0, 0, 0, 0.038], [0, 0.09, 0, 0.061], [0, 0.19, 0, 0.072]], 13, 0.003);
    b.loft(linen, [[0, 0.17, 0, 0.064], [0, 0.22, 0, 0.073], [0, 0.34, 0, 0.066], [0, 0.42, 0, 0.056]], 13, 0.006);
    // Shin sockets point down the bone, with her front along -Z.
    b.joint = `shin${side}`;
    b.loft(night, [[0, -0.045, 0, 0.055], [0, 0.0, 0, 0.066], [0, 0.12, 0.008, 0.063], [0, 0.28, 0.004, 0.046], [0, 0.435, 0, 0.037]], 12, 0.006);
    for (const y of [-0.035, 0.355])
      b.loft(coral, [[0, y, 0, 0.045], [0, y + 0.002, 0, y < 0 ? 0.07 : 0.05], [0, y + 0.02, 0, y < 0 ? 0.074 : 0.048], [0, y + 0.022, 0, 0.04]], 12, 0.002);
    for (const s of [-1, 1]) {
      const cord: Ring[] = [];
      for (let j = 0; j <= 10; j++) {
        const t = j / 10,
          a = PI + s * (0.9 + t * tau * 1.3);
        const r = 0.071 - 0.028 * smooth(t);
        cord.push([r * sin(a), 0.03 + 0.31 * t, r * cos(a) + 0.007 * (1 - t), 0.0055, 0.004]);
      }
      b.loft(gilt, cord, 4, 0, [0, 1, 0]);
    }
    b.joint = `boot${side}`;
    // Follow the UAL ankle's 0.535 rad pitch, forward and down.
    const shoe = (z: number, down: number, w: number, h: number): Ring => [0, z * 0.86 + down * 0.51, down * 0.86 - z * 0.51, w, h];
    b.loft(
      night,
      [
        shoe(-0.07, 0.03, 0.01, 0.015),
        shoe(-0.048, 0.018, 0.042, 0.066),
        shoe(0.04, 0.036, 0.043, 0.058),
        shoe(0.12, 0.066, 0.039, 0.033),
        shoe(0.19, 0.078, 0.024, 0.018),
        shoe(0.245, 0.08, 0.002, 0.002),
      ],
      10,
      0.005,
    );
    b.loft(gilt, [shoe(0.076, 0.048, 0.043, 0.049), shoe(0.088, 0.053, 0.043, 0.046)], 10, 0);
  }
}
const smooth = (t: number) => t * t * (3 - 2 * t);

function fan(b: Brush, sew: (strand: Span['strand'], draw: () => void) => void) {
  b.joint = 'bow';
  // Alternate folds stand forward and back, deepening toward the rim.
  const fold = (i: number, r: number) => (i % 2 ? 0.017 : -0.017) * (r / fanRadius);
  const angle = (i: number) => fanSpread * ((2 * i) / wedges - 1);
  const on = (i: number, r: number, z = 0): [number, number, number] => [r * sin(angle(i)), r * cos(angle(i)), fold(i, r) + z];
  for (let i = 0; i < wedges; i++)
    for (const back of [false, true])
      b.lame(i % 2 ? blush : pleat, 2, (u, t, lip) => {
        const across = back ? 1 - u : u;
        const r = fanRoot + (fanRadius - fanRoot) * t - lip * 0.3;
        const p = on(i, r),
          q = on(i + 1, r);
        return [p[0] + (q[0] - p[0]) * across, p[1] + (q[1] - p[1]) * across, p[2] + (q[2] - p[2]) * across + (back ? -0.0025 : 0.0025)];
      });
  const rim: Ring[] = [];
  for (let i = 0; i <= wedges; i++) {
    const guard = i === 0 || i === wedges;
    const w = guard ? 0.0105 : 0.0052;
    b.loft(night, [[...on(i, 0.004), w], [...on(i, fanRadius * 0.55), w], [...on(i, fanRadius * (guard ? 1.02 : 0.99)), w * (guard ? 1 : 0.5)]], 5, 0.002);
    // Gilding on both faces of the sticks, up to the painted band.
    for (const z of [-1, 1]) b.loft(gilt, [[...on(i, 0.03, z * w * 0.8), 0.0025], [...on(i, 0.13, z * w * 0.8), 0.001]], 4, 0);
    rim.push([...on(i, fanRadius + 0.002), 0.0055]);
  }
  b.loft(night, rim, 5, 0.003, [0, 0, 1]);
  b.oval(gilt, 0, fanSocket, 0, 0.04, 0.04, 0.02, 0.002, 10);
  b.oval(socket, 0, fanSocket, 0, 0.029, 0.029, 0.03, 0, 10);
  b.loft(night, [[0, -0.128, 0, 0.002], [0, -0.122, 0, 0.013], [0, 0, 0, 0.0155], [0, 0.03, 0, 0.01]], 8, 0.003);
  b.loft(gilt, [[0, 0, -0.026, 0.001], [0, 0, -0.024, 0.017], [0, 0, 0.024, 0.017], [0, 0, 0.026, 0.001]], 9, 0.002);
  b.joint = 'arrow';
  sew(tassel, () => tuft(b, silk, at(0, 0, 0), 0.26, 0.018));
}

export function peony(b: Brush) {
  const spans: Span[] = [];
  const sew = (strand: Span['strand'], draw: () => void) => {
    const from = b.vertices;
    draw();
    spans.push({ strand, from, to: b.vertices });
  };
  head(b);
  sew(plume, () => {
    const curve = new T.CatmullRomCurve3(nodesOf(plume).map((n) => at(...n)));
    lock(b, pearl, curve, 0, 0, 0.064);
    lock(b, pearl, curve, 0.06, 0.014, 0.04, 0.95);
    lock(b, smoke, curve, -0.055, -0.012, 0.05, 0.97);
    lock(b, pearl, curve, -0.095, 0.012, 0.028, 0.88);
    lock(b, pearl, curve, 0.02, -0.03, 0.05, 0.92);
  });
  sew(ribbon, () => {
    const curve = new T.CatmullRomCurve3(nodesOf(ribbon).map((n) => at(...n)));
    const wide = [0.009, 0.02, 0.027, 0.03, 0.026, 0.017, 0.001];
    for (const s of [0, 1])
      b.loft(
        s ? coral : silk,
        wide.map((w, j): Ring => {
          const u = (j / 6) * (s ? 0.72 : 1),
            p = curve.getPoint(u);
          return [p.x, p.y - s * 0.075 * u, p.z - s * 0.03 * u, w * (s ? 0.6 : 1), 0.004];
        }),
        7,
        0.004,
        [0, 1, 0],
      );
  });
  trunk(b);
  skirt(b, sew);
  arms(b);
  sleeveDrape(b, sew);
  legs(b);
  fan(b, sew);
  return weave(b.geometry(), spans);
}
