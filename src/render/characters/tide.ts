import type { Brush, Ring } from './model';

// The mirror and the pinned hair must also read from behind the caster.
const { sin, cos, PI } = Math;
const silk = 60, braid = 61, lining = 62, ink = 80, jade = 81, silver = 82, pearl = 83;
const glass = 84, inlay = 85;
export const mirrorHeight = 0.349;

function hoop(b: Brush, colour: number, x: number, y: number, z: number, r: number, w: number, aspect = 1) {
  const path: Ring[] = [];
  for (let i = 0; i <= 32; i++) {
    const a = PI * i / 16;
    path.push([x + cos(a) * r, y + sin(a) * r * aspect, z, w]);
  }
  b.loft(colour, path, 6, 0.001, [0, 0, 1]);
}

function crown(b: Brush) {
  b.joint = 'hood';
  b.oval(ink, 0, 0.016, 0.02, 0.174, 0.224, 0.164, 0.006, 20);
  b.oval(ink, 0, -0.013, 0.115, 0.138, 0.178, 0.103, 0.003, 20);
  b.loft(ink, [[0,.109,0,.147],[0,.242,-.03,.17],[0,.342,-.04,.096],[0,.464,-.058,.122],
    [0,.517,-.032,.082],[0,.556,0,.003]], 18, .007);
  b.oval(jade, 0,.34,-.04,.109,.036,.106,.002);
  b.oval(pearl, 0,.54,-.024,.031,.032,.03,.002);
  for (const s of [-1, 1]) {
    b.loft(pearl, [[s*.012,-.002,.221,.002],[s*.06,.013,.218,.016,.007],[s*.103,.039,.193,.001]], 9, 0, [0,1,0]);
    b.loft(ink, [[s*.055,.178,.11,.05],[s*.122,.127,.13,.067],[s*.15,.026,.105,.038],
      [s*.159,-.17,.105,.028],[s*.189,-.359,.072,.004]], 12,.004);
    b.loft(ink, [[s*.09,.12,-.045,.091],[s*.17,-.06,-.09,.103],[s*.21,-.39,-.12,.095],
      [s*.28,-.65,-.08,.037],[s*.39,-.81,0,.001]], 12,.004);
    b.loft(silver, [[0,.088,.189,.024],[s*.14,.163,.161,.031],[s*.23,.225,.109,.035],
      [s*.285,.398,.067,.005]], 8,.004,[0,0,1]);
    for (let i = 0; i < 3; i++) {
      const x = s * (.55 - .068 * i), y = .22 + .127 * i, z = .07 - i * .098;
      b.loft(silver, [[s*.04,.162+i*.028,-.012,.016],[x*.78,y*.81+.039,z*.6,.013],[x,y,z,.006]], 7,.002);
      b.oval(i === 1 ? pearl : jade, x,y,z,.039,.039,.039,.003,8);
      if (i === 0) {
        b.loft(silver, [[x,y,z,.006],[x,.012,z,.004]], 6,0);
        b.oval(pearl, x,-.037,z,.022,.072,.018,.002,8);
      }
    }
  }
  hoop(b, silver, 0,.286,.148,.091,.017,1.28);
  b.oval(pearl, 0,.131,.206,.04);
  // A comb above the long fall of hair, with the same crescent as the hand mirror.
  b.loft(ink, [[0,.15,-.084,.117],[0,.02,-.143,.154,.092],[0,-.31,-.216,.179,.07],
    [0,-.62,-.25,.131,.045],[.106,-.9,-.27,.074,.018],[.021,-1.12,-.32,.001]], 16,.006);
  hoop(b, silver, 0,.144,-.21,.087,.016);
  b.oval(jade, 0,.144,-.211,.063,.063,.022,.002);
  b.oval(pearl, 0,.144,-.232,.023);
}

function gown(b: Brush) {
  b.joint = 'neck';
  b.oval(lining, 0,-.02,0,.22,.17,.21,.006);
  b.joint = 'chest';
  b.loft(silk, [[0,-.14,0,.144,.11],[0,.04,0,.163,.129],[0,.19,0,.202,.15],
    [0,.28,0,.204,.139],[0,.331,0,.13,.11],[0,.44,0,.079]], 18,.005);
  for (const s of [-1,1]) {
    const z = s > 0 ? .033 : 0;
    b.loft(silk, [[s*.034,.383,-.142,.046],[s*.124,.363,-.038,.075,.065],
      [s*.147,.296,.095,.083,.059],[s*.088,.206,.139+z,.081,.046],[-s*.055,.072,.125+z,.058,.035],
      [-s*.133,.016,.041,.016]], 12,.004);
    b.loft(braid, [[s*.117,.401,-.03,.018],[s*.11,.355,.116,.022],[s*.038,.255,.168+z,.021],
      [-s*.101,.116,.14+z,.017],[-s*.15,.049,.053,.003]], 8,0);
  }
  b.joint = 'hips';
  b.loft(lining, [[0,-.018,0,.18,.153],[0,.117,0,.161,.143],[0,.159,0,.14,.121]], 22,.004);
  for (const s of [-1,1]) {
    const path: Ring[] = [];
    for (let j = 0; j <= 24; j++) {
      const a = j * PI / 12;
      path.push([.17*sin(a),.066+.045*s+.012*sin(2*a),.147*cos(a),.023,.021]);
    }
    b.loft(braid,path,7,.003,[0,1,0]);
    hoop(b,silver,0,.065,s*.17,.058,.012);
    b.oval(pearl,0,.065,s*.17,.036,.036,.021,.002);
  }
  // Pearl-edged overlapping gores, longest over the heels. All the layers
  // bind to the same twelve simulated seams, including the silver edging.
  b.joint = 'topString';
  b.loft(lining, [[0,.154,0,.142,.108],[0,-.04,0,.22,.19],[0,-.33,0,.318,.29],
    [0,-.58,0,.37,.32],[0,-.58,0,.36,-.31],[0,-.2,0,.28,-.21]], 24,.004);
  for (let i = 0; i < 12; i++) {
    const a = i*PI/6, x = sin(a), z = cos(a), length = .692-.043*z+.037*cos(3*a);
    b.loft(i%4 === 2 ? lining : silk, [[x*.127,.109,z*.112,.08,.022],[x*.22,-.034,z*.19,.087,.018],
      [x*.31,-.267,z*.286,.111,.028],[x*.343,-.49,z*.312,.124,.039],
      [x*.39,-length+.05,z*.347,.123,.03],[x*.41+.03*z,-length,z*.36,.075,.015],
      [x*.43+.079*z,-length-.044,z*.37,.002]], 10,.005,[z,0,-x]);
    b.loft(braid, [[x*.326,-.395,z*.33,.002],[x*.418,-length+.1,z*.361,.012],
      [x*.429+.079*z,-length+.015,z*.37,.002]], 6,0,[z,0,-x]);
  }
  // A pleated apron, the outside corners swept high enough to expose the
  // dark under-skirt between the two differently weighted front folds.
  const rows = [0,.12,.24,.41,.59,.78,.92,.965,1];
  const apron = rows.map((t): Ring => [0,-t,0,1,1]);
  for (const [start,end,c] of [[0,6,silk],[6,7,braid],[7,8,lining]]) {
    b.loft(c,apron.slice(start,end+1),32,.003,[1,0,0],false,(p,i,u) => {
      const t = rows[start+i], x = cos(2*PI*u), fold = sin(8*x+1.3*t);
      p.x = x*(.091+.151*t)+.052*t*sin(4*t);
      p.y = .015 - t*.78 + t*t*(.105*x*x+.036*fold-.051*x);
      p.z = .168+.302*t-.122*t*x*x+.065*fold*t+sin(2*PI*u)*.022;
    });
  }
}

// Cut on the bias. Three deep channels run down a widening bell; continue
// the exact same pleats around the silver binding and up inside the mouth.
function gathers(b: Brush, s: number) {
  const rows = [0,.07,.16,.27,.42,.57,.72,.84,.94,.977,1,.994,.94,.8,.65];
  const seams = rows.map((t, i): Ring => [0,-t,0,1,1]);
  function band(colour: number, start: number, end: number) {
    b.loft(colour, seams.slice(start, end + 1), 40, .004, [1,0,0], false, (p, i, u) => {
      const n = start+i, t = rows[n], rim = n > 10 ? .9 : 1;
      const x = cos(2*PI*u), z = sin(2*PI*u);
      const pleat = sin(8.6*x + .8*t + .4*s);
      const sweep = .21*t*t + .042*sin(PI*t);
      p.x = s*sweep + rim*x*(.051 + .082*Math.sqrt(t) + .132*t*t);
      p.y = .034 - t*(1.07 + .025*s) + t*t*(.10*x*x + .077*s*x + .034*pleat + .054*z);
      p.z = -.036 - .087*t + .07*sin(2*PI*t)*t + rim*z*(.061 + .066*t + .055*t*pleat);
    });
  }
  band(silk,0,8);
  band(braid,8,9);
  band(lining,9,14);
}

function sleeves(b: Brush) {
  for (const s of [-1,1]) {
    const side = s < 0 ? 'R' : 'L';
    b.joint = `thigh${side}`;
    b.loft(lining, [[0,0,0,.09],[0,.22,0,.12],[0,.424,0,.065]], 10,.004);
    b.joint = `shin${side}`;
    b.loft(lining, [[0,-.04,0,.068],[0,.15,0,.079],[0,.43,0,.042]], 10,.004);
    b.joint = `boot${side}`;
    b.loft(ink, [[0,-.053,0,.014],[0,.01,0,.068],[0,.14,-.028,.064,.047],[0,.21,-.05,.031],[0,.232,-.047,.001]], 10,.004);
    b.joint = `upper${side}`;
    b.loft(silk, [[0,-.06,0,.024],[0,.026,0,.096],[0,.147,0,.091],[0,.28,0,.078],[0,.35,0,.056]], 12,.004);
    b.joint = `arm${side}`;
    b.loft(silk, [[0,0,-.062,.057],[0,-.014,.05,.103],[0,-.03,.18,.116],[0,0,.294,.071]], 12,.005);
    // The spare arrow sockets are plumb at the wrists, even while casting.
    b.joint = s < 0 ? 'bottomString' : 'arrow';
    gathers(b, s);
  }
  b.joint = 'sword';
  b.oval(ink,0,0,.042,.056,.034,.078,.002,10);
  for (let i=-2; i<=2; i++) {
    const h = .173-.012*Math.abs(i);
    b.loft(lining, [[i*.018,0,.057,.014],[i*.022,.009,h-.048,.013],[i*.026,.041,h-.015,.009],[i*.025,.053,h,.002]], 6,.001);
  }
  b.joint = 'offhand';
  b.oval(ink,0,0,0,.061,.072,.059,.003,9);
  for (let i=-1; i<=2; i++) b.oval(lining,0,.027*i-.016,.043,.051,.016,.022,.001,7);
}

export function tideMirror(b: Brush) {
  crown(b);
  gown(b);
  sleeves(b);
  b.joint = 'bow';
  b.loft(silver, [[0,-.137,.042,.009],[0,-.104,.042,.021],[0,.198,.042,.025]], 9,.003);
  b.oval(ink,0,mirrorHeight,.042,.243,.243,.049,.006,28);
  for (const s of [-1,1]) {
    const z = .042+s*.064;
    b.oval(glass,0,mirrorHeight,.042+s*.039,.192,.192,.026,.002,24);
    hoop(b,silver,0,mirrorHeight,z,.218,.019);
    hoop(b,inlay,0,mirrorHeight,z,.133,.01);
    b.oval(inlay,0,mirrorHeight,z,.051,.051,.023,.002);
    for (let i=0; i<8; i++) {
      const a = i*PI/4;
      b.oval(i%2 ? jade : inlay,.216*cos(a),mirrorHeight+.216*sin(a),z,.022,.022,.022,.001,7);
    }
  }
}

export const tideWash = `
  float fold = clamp(.23+.74*v+.22*stain+.24*fibre,0.,1.);
  if(k==60.) {
    // Borrow light from the sky across the shoulders and the crests of
    // the pleats. Keep a deep wash in the valleys and a black outer stroke.
    float sky=smoothstep(-.88,-.06,rest.y+.11*stain);
    float selvedge=1.-smoothstep(.08,.55,grazing+.20*fibre);
    col=mix(vec3(.012,.115,.19),vec3(.072,.74,.76),fold);
    col+=vec3(.023,.175,.165)*sky;
    col=mix(col,vec3(.45,.96,.94),selvedge*(.32+.22*fold));
  }
  if(k==61.) col=mix(vec3(.31,.78,.78),vec3(.92,1.,1.),fold);
  if(k==62.) col=mix(vec3(.013,.027,.084),vec3(.057,.17,.19),v);
  if(k==80.) col=mix(vec3(.012,.009,.03),vec3(.115,.112,.157),v);
  if(k==81.) col=mix(vec3(.012,.195,.25),vec3(.061,.68,.61),v);
  if(k==82.) col=mix(vec3(.43,.58,.62),vec3(.97,.998,1.),v);
  if(k==83.) { finishInk(vec3(.57,1.,.964));return; }
  // Both faces share mirror-local coordinates. Keep the silver rim and
  // the pearls in her crown independent of the broken silvering.
  if(k==${glass}. || k==${inlay}.) {
    vec2 q=(rest.xy-vec2(0.,${mirrorHeight}))/.192;
    float radius=length(q);
    vec3 lake=mix(vec3(.012,.23,.29),vec3(.065,.78,.74),v)+.08*stain;
    vec3 face=k==${inlay}. ? vec3(.57,1.,.964) : lake;
    if(tideGlass.x>0.) {
      float sweep=radius+1.42*tideGlass.x-1.14;
      float crest=1.-smoothstep(.0,.18,abs(sweep));
      vec3 lit=mix(vec3(.93,1.,1.),vec3(.07,.93,.92),smoothstep(.22,.97,radius));
      face=mix(face,lit,smoothstep(-.13,.09,sweep));
      face+=vec3(.52,.24,.22)*crest;
    } else if(tideGlass.y>0.) {
      // Two crooked fractures across the pearl, with a short fork.
      // The outer ends seal first; the centre is the last to clear.
      float a=q.x+.47*q.y-.14*abs(4.*abs(q.y-.12)-.84)+.07;
      float b=q.y-.32*q.x+.31*abs(q.x+.26)-.12;
      float fork=max(abs(q.y+.73*q.x-.26),.38-q.x);
      float seam=min(min(abs(a),abs(b)),fork);
      float crack=1.-smoothstep(.025,.062,seam);
      float edge=1.-smoothstep(.065,.10,seam);
      vec3 slate=vec3(.15,.19,.22)+.17*v+.09*sign(a*b)+.12*grain;
      slate=mix(slate,vec3(.73,.84,.84),edge);
      slate=mix(slate,carbon,crack);
      float broken=1.-smoothstep(1.35*tideGlass.y-.32,1.35*tideGlass.y+.04,radius);
      face=mix(face,slate,max(broken,tideGlass.y));
    }
    finishInk(face);return;
  }
`;
