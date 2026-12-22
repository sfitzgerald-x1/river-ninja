// A crossing that needs Phase (`Level.crossings`; the user: "we should find a way to hint at using phaze though so players
// dont get stuck"). Drawn only from its record, never from numbers of its own:
//  - THE SPRAY (`curtain`): the river breaking on rocks and thrown up across the gap. It catches whoever touches it, so it
//    must look as if it would throw him back: burst after burst shooting up, each breaking into drops as others rise. It
//    never thins or pauses (a player would wait for an opening): a sheet of racing water behind the bursts is whole over the
//    entire box, always. Caught (`playerReturned` from it): the water crashes where he touched it and falls on it.
//  - THE TRAIL: pale blue wisps up the jump's arc, a hoop where the step is taken and the level streak it makes. It flares
//    at once (never fades in: he has half a second) while the simulation names this crossing in `crossingReady`. Hidden for
//    a player on the far side.
//  - THE GHOST (`hint` stage 2): a pale ninja making the jump and the step along the trail, every 3 s.
import * as T from 'three';
import type { CharacterView, Crossing, GameEvents, Level } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';

/** The solid sheet reaches this far over the curtain's top (its ragged crown starts there), and this far past each end. */
export const SHEET_OVER = 3.4, SHEET_PAST = 1.4;
/** Seconds between the ghost's jumps; how long the flare takes to go once the moment has passed; the crash. */
export const GHOST_EVERY = 3, FLARE_OUT = 0.15, CRASH = 1.1;
/** The trail is not drawn from farther than this, nor the spray from farther than that (m). */
const TRAIL_SEEN = 70, SPRAY_SEEN = 220;
const WISPS = 22, STREAKS = 9, GHOSTS = 5, MARKS = WISPS + STREAKS + 3 + GHOSTS;

const NOISE = `float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
uniform vec3 fogColor; uniform float fogK; /* (colours are written as they should look; the renderer works in linear light and converts on its way out) */ vec4 seen(vec3 c, float a){ return linearToOutputTexel(vec4(mix(pow(c, vec3(2.2)), fogColor, fogK), a)); }`;
const rnd = (i: number) => Math.abs(Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1;
const unit = (v: number) => Math.min(1, Math.max(0, v));

/** Whole (alpha 1) over the curtain's box, at every moment: see SHEET_OVER and the check in the study page. */
const SHEET = `uniform float t,H,W; varying vec2 p; ${NOISE}
  void main(){ float h = p.y, x = p.x + .9*(n2(vec2(p.x*.3, h*.1 - t*1.2))-.5), lean = x + .16*sin(h*.7 - t*2.);
    float run = n2(vec2(lean*2.6, h*.17 - t*3.4)), fine = n2(vec2(lean*9., h*.5 - t*8.));
    float top = H + ${SHEET_OVER.toFixed(1)} + 1.6*n2(vec2(x*.7, t*1.3)), d = (top - h)/3., spk = n2(p*vec2(9.,7.) - vec2(0.,t*26.));
    float a = smoothstep(spk-.10, spk+.10, d*1.2);
    float out_ = abs(p.x) - W; if (out_ > 0.) a *= smoothstep(-.02, .22, ${SHEET_PAST.toFixed(1)}*(.25+.75*n2(vec2(h*.7 - t*5., 2.))) * (.55+.45*spk) - out_);
    if (a < .02) discard; float tone = run*.6 + fine*.4;
    vec3 c = mix(vec3(.17,.26,.33), vec3(.42,.56,.63), smoothstep(.27,.50,tone)); c = mix(c, vec3(.80,.88,.90), smoothstep(.56,.72,tone));
    float foot = smoothstep(6.,.5,h); c = mix(c, vec3(.11,.17,.22), foot*.75); c = mix(c, vec3(.96), foot*smoothstep(.50,.62, n2(vec2(x*1.3, h*.5 - t*2.6))*.6 + fine*.4)); // dark at the foot, and boiling
    gl_FragColor = seen(c, a); }`;
/** What stands on the other side, as dark soft ink on the water's face (the captain: else the curtain reads as the end of the
 *  world): the snapped half of the bridge, the rock it juts from, and a lantern's glow. Each pixel follows its own line of sight
 *  to where they really are, so it moves as they would. PAINTED on the whole sheet, never a hole in it, with the water racing over
 *  it all. In the crossing's own frame: a = along it from the curtain, s = across it, y = height over the lip. */
const FAR_V = 'uniform vec3 mid, ahead; uniform float lip; varying vec3 q; varying vec2 u; void main(){ vec4 w = modelMatrix*vec4(position,1.); vec3 d = w.xyz - mid; u = uv*2.-1.; q = vec3(dot(d.xz,ahead.xz), d.x*ahead.z - d.z*ahead.x, w.y - lip); gl_Position = projectionMatrix*viewMatrix*w; }';
const FAR = `uniform float t, lip, reach, deep, half_; uniform vec3 mid, ahead, lamp; uniform float lit; varying vec3 q; varying vec2 u; ${NOISE}
  void main(){ vec3 c0 = cameraPosition - mid, e = vec3(dot(c0.xz,ahead.xz), c0.x*ahead.z - c0.z*ahead.x, cameraPosition.y - lip), d = q - e; if (d.x < .01) discard;
    float wob = .16*(n2(vec2(q.y*1.1, q.z*.8 - t*2.6))-.5) + .34*(n2(q.yz*vec2(3.1,2.6) + 7.)-.5), ink = 0., wood = 0.;
    vec3 f = e + d*(deep - e.x)/d.x; float out_ = max(0., abs(f.y) - half_), rim = 2.6*(n2(vec2(f.y*.42, 3.))-.42)*smoothstep(0.,2.5,out_) + .7*(n2(vec2(f.y*1.9, 8.))-.5)*smoothstep(0.,.8,out_); // the rock under its bank, darkest by the bridge
    float crag = n2(vec2(f.y*.9 + f.z*.35, f.z*.30))*.6 + n2(vec2(f.y*2.7 - f.z*.8, f.z*.9))*.4; ink = max(ink, smoothstep(.12,-.30, f.z - rim + wob)*mix(.95,.40,smoothstep(1.,9.,abs(f.y)))*smoothstep(-9.5,-3.,f.z)*(.42 + .75*smoothstep(.34,.60,crag)));
    vec3 b = e + d*(reach - e.x)/d.x; float side = half_ - abs(b.y + wob); float board = h2(vec2(floor((b.y + 40.)*1.6), 4.)); wood = max(wood, smoothstep(.18,.40,board)*smoothstep(-.12,.24,side)*smoothstep(-.62-.7*board,-.22-.5*board,b.z + wob*1.6)*smoothstep(.34,.06,b.z + wob)); // the deck's snapped end, board by board
    if (d.z < -1e-3) { vec3 g = e + d*(-e.z)/d.z; float snap = reach + 2.*max(0., .62 - h2(vec2(floor((g.y + 40.)*1.6), 4.))); wood = max(wood, smoothstep(-.12,.24, half_ - abs(g.y + wob))*smoothstep(snap - .1, snap + .5, g.x + wob*2.)*step(g.x, deep + 1.5)); }
    vec3 l = lamp - e, r = normalize(d); float near_ = length(cross(r, l)), ahead_ = step(0., dot(r, l)); vec3 k = e + d*(lamp.x - e.x)/d.x; // the lantern: its post and roof, and its glow
    ink = max(ink, lit*.85*max(smoothstep(.20,.12,abs(k.y-lamp.y))*step(k.z,lamp.z)*step(lamp.z-1.2,k.z), smoothstep(.52,.40,abs(k.y-lamp.y) + max(0.,k.z-lamp.z-.30)*1.3)*step(lamp.z+.26,k.z)));
    float glow = lit*ahead_*(1.1*exp(-near_*near_/.20) + .62*exp(-near_*near_/2.6));
    float run = n2(vec2(q.y*1.7, q.z*.20 - t*3.1))*.6 + n2(vec2(q.y*6., q.z*.55 - t*7.))*.4, over_ = mix(.38, 1., smoothstep(.62,.36,run)); // water racing up over it, all the time
    float soft = 1. - smoothstep(.45, 1., length(u)), a = max(max(min(1.,ink)*.88*over_, wood*.96*mix(over_,1.,.32)), min(1.,glow)*mix(.65,1.,over_))*soft; if (a < .01) discard;
    gl_FragColor = seen(mix(vec3(.10,.15,.20), mix(vec3(.98,.60,.22), vec3(1.,.90,.62), smoothstep(.5,1.1,glow)), clamp(glow*1.5,0.,1.)), a); }`;
const PLANE = 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }';
/** One burst: shoots up off its rock, spreads, breaks into drops at its crown and falls apart while others are rising. Its
 *  shaded side and the shade under its crown give it a body; its crown is the white. */
const BURST = `varying vec2 q; varying vec3 b; ${NOISE}
  void main(){ float a = b.x, seed = b.y, v = q.y, wide = .13 + .87*pow(v,.85), s = q.x/wide; if (abs(s) > 1.) discard;
    float up = 1.-pow(1.-min(1.,a*1.75),2.4), reach = (.70 + .34*n2(vec2(s*3.4+seed*31.,seed*7.)) + .20*(n2(vec2(s*15.+seed*11.,seed*3.))-.5)) * (1. - .42*s*s) * up;
    float d = reach - v; if (d < -.02) discard;
    float spk = n2(vec2(q.x*b.z*15., v*b.z*17. - a*b.z*13.))*.62 + n2(vec2(q.x*b.z*37., v*b.z*40. - a*b.z*22.))*.38;
    float whole = smoothstep(-.02,.30,d) * (1. - smoothstep(.72,1.,abs(s))*.75) * (1.-smoothstep(.50,1.,a)*.95);
    float alpha = smoothstep(spk-.10, spk+.10, whole*1.22 - .05); if (alpha < .02) discard;
    float run = n2(vec2(s*19.+seed*53., v*2.2 - a*5.5)), fine = n2(vec2(s*62.+seed*17., v*5. - a*11.)), tone = run*.55 + fine*.45;
    float body = smoothstep(.10,.42,d), side = smoothstep(-.1,.75, s + .35*(run-.5));
    vec3 c = mix(vec3(.64,.75,.80), vec3(.985,.99,.985), smoothstep(.22,.44, tone + .32*(1.-body)));
    c = mix(c, vec3(.44,.57,.64), body*side*.78);                                  // its shaded side
    c = mix(c, vec3(.68,.78,.83), body*smoothstep(.40,.62,tone)*(1.-side)*.45);    // folds on its lit side
    c = mix(c, vec3(.19,.28,.35), smoothstep(.33,.22,tone)*body*.9);               // strands of ink racing up it
    gl_FragColor = seen(c, alpha); }`;
const BURST_V = `attribute vec4 at; attribute vec3 how; uniform float t; varying vec2 q; varying vec3 b; void main(){ float k = t/how.y + how.z, a = fract(k), j = fract(sin(floor(k)*12.9 + how.z*78.)*4375.5);
    q = vec2(position.x*2., position.y+.5); b = vec3(a, fract(how.z*7.7 + j), how.x*.09); gl_Position = projectionMatrix*modelViewMatrix*vec4(at.x + (j-.5)*2.6 + q.x*at.w*.5, at.y + q.y*how.x, at.z, 1.); }`;
/** Loose drops, small and many, thrown up and out of it. */
const DROP_V = `attribute vec4 seed; uniform float t,H,W; varying vec2 u; varying float r; void main(){ float life = 1.1 + .9*seed.y, a = fract(t/life + seed.x), s = a*life; r = seed.w;
    vec3 v = vec3((seed.z-.5)*8., 9. + 13.*fract(seed.w*3.3), -.4 + 3.4*fract(seed.z*9.1)*fract(seed.x*5.3)), c = vec3((fract(seed.x*7.3+seed.y)-.5)*2.*W, 1. + (H-6.)*fract(seed.y*5.7), .5) + v*s - vec3(0,.5*17.*s*s,0), vel = v - vec3(0,17.*s,0);
    vec4 m = modelViewMatrix*vec4(c,1.); vec2 d = normalize((modelViewMatrix*vec4(vel,0.)).xy + 1e-4); float wide = .012 + .034*pow(seed.w,3.), len = wide*1.2 + .009*length(vel);
    m.xy += d*position.y*len*2. + vec2(d.y,-d.x)*position.x*wide*2.; u = position.xy*2.; gl_Position = projectionMatrix*m; }`;
const DROP = `varying vec2 u; varying float r; ${NOISE} void main(){ if (dot(u,u) > 1.) discard; gl_FragColor = seen(fract(r*13.) < .24 ? vec3(.50,.62,.69) : vec3(.985), 1.); }`;
/** The crash where he touched it: a ragged burst round a dark mouth, heavier below, coming down as it breaks. `k` 0..1. */
const CRASH_F = `uniform float k; varying vec2 p; ${NOISE}
  void main(){ float out_ = 1.-pow(1.-min(1.,k*3.6),3.), fall = max(0.,k-.22); vec2 q = p + .10*(vec2(n2(p*4.+k*3.), n2(p*4.+9.))-.5); q.y += 1.7*fall*fall; q.y /= 1. + 1.1*fall; float r = length(q*vec2(1.,.9)), th = atan(q.y,q.x);
    float reach = out_*(.40 + .50*n2(vec2(cos(th)*2.3+7., sin(th)*2.3+3.)) + .34*(n2(vec2(cos(th)*7.+2., sin(th)*7.+k*2.))-.5)), d = reach - r; if (d < -.03) discard;
    float spk = n2(q*24. - vec2(0.,k*8.))*.6 + n2(q*57.)*.4, whole = smoothstep(-.03,.26,d)*(1.-smoothstep(.40,1.,k)); float a = smoothstep(spk-.1,spk+.1,whole*1.25-.05); if (a < .02) discard;
    float fold = n2(q*vec2(6.,6.) + vec2(0.,-k*9.))*.6 + n2(q*17.)*.4, mouth = smoothstep(.36,.06,r + .16*(fold-.5))*(1.-smoothstep(.10,.42,k));
    vec3 c = mix(vec3(.985), vec3(.60,.71,.77), smoothstep(.46,.62,fold)*smoothstep(.04,.3,d)); c = mix(c, vec3(.27,.38,.46), smoothstep(.64,.74,fold)*smoothstep(.08,.3,d)); c = mix(c, vec3(.10,.16,.21), mouth);
    gl_FragColor = seen(c, a); }`;
/** ...and the water that throws him back: a heavy mass of it arcing from there to where he is set down, breaking over it. */
const THROW_V = `attribute vec4 seed; uniform vec3 from,to; uniform float k; varying vec2 u; varying float r; void main(){ r = seed.w; float s = clamp((k*2.9 - .6*seed.x)/.95, 0., 1.), big = .10 + .42*seed.w*seed.w; vec3 j = (seed.xyz-.5)*vec3(1.6,1.4,1.6), e = to + vec3((seed.z-.5)*3.4, .1, (seed.y-.5)*3.4);
    vec3 c = mix(from + j, e, s) + vec3(0., (3.2+2.4*seed.y)*s*(1.-s), 0.), vel = e - from + vec3(0., (3.2+2.4*seed.y)*(1.-2.*s), 0.); vec4 m = modelViewMatrix*vec4(c,1.); vec2 d = normalize((modelViewMatrix*vec4(vel,0.)).xy + 1e-4);
    float shown = step(.001,s)*step(s,.999), len = big*2.3; m.xy += (d*position.y*len*2. + vec2(d.y,-d.x)*position.x*big*2.)*shown; u = position.xy*2.; gl_Position = projectionMatrix*m; }`;
const THROW = `varying vec2 u; varying float r; ${NOISE} void main(){ float l = length(u*vec2(1.,1.) + .5*(vec2(n2(u*3.+r*40.), n2(u*3.+r*70.))-.5)), spk = n2(u*vec2(9.,5.)+r*30.); float a = smoothstep(spk-.12,spk+.12,(1.-l)*2.3); if (a < .03) discard; float fold = n2(u*vec2(5.,2.)+r*17.);
    gl_FragColor = seen(mix(vec3(.985), mix(vec3(.64,.75,.80), vec3(.30,.42,.50), smoothstep(.62,.8,fold)), smoothstep(.45,.6,fold)), a); }`;
const PLANK_V = `attribute vec4 seed; uniform float t,W; varying float lit; void main(){ float life = 2.2 + .7*seed.y, k = t/life + seed.x, a = fract(k), s = a*life, j = fract(sin(floor(k)*7.7+seed.x*31.)*917.3);
    float A = s*(2.+3.*seed.z) + seed.x*9., B = s*(3.-5.*seed.w) + seed.y*7.; mat3 R = mat3(cos(A),0.,-sin(A),0.,1.,0.,sin(A),0.,cos(A))*mat3(cos(B),sin(B),0.,-sin(B),cos(B),0.,0.,0.,1.);
    vec3 c = vec3((j-.5)*1.7*W, 1. + 18.5*s - 5.*s*s, .05 + .12*seed.z); lit = .5 + .5*(R*normal).y; gl_Position = projectionMatrix*modelViewMatrix*vec4(c + R*(position*vec3(.3,1.+.7*seed.w,.08)), 1.); }`;
const PLANK = `varying float lit; ${NOISE} void main(){ gl_FragColor = seen(mix(vec3(.17,.075,.06), vec3(.42,.20,.15), smoothstep(.35,.75,lit)), 1.); }`;
/** The rocks it breaks on, broken and uneven, wet, sunk in heaps of foam that boil along the foot. Drawn only: nothing in the gorge is
 *  solid, and none comes near the decks. Both write their depth: the ink pass would draw the water's straight edge through them. */
const LUMP_V = `attribute vec4 seed; uniform float t,W; varying vec3 at; varying vec4 sd;
  float bump(vec3 p, float k){ return fract(sin(dot(floor(p*53.+.5), vec3(12.99,78.23,37.72)) + k*91.7)*4375.85); }`;
const ROCK_V = `${LUMP_V}
  void main(){ sd = seed; float big = pow(seed.y,2.2), A = seed.w*6.3; vec3 q = position*(.62 + .62*bump(position,seed.x)); q *= vec3(.8+1.5*seed.z, .7+2.3*big, .7+.9*seed.x); q.xy += q.y*vec2(.55*(seed.w-.5), 0.);
    q.xz = mat2(cos(A),-sin(A),sin(A),cos(A))*q.xz; float home = (floor(seed.x*11.)+.5)/11.; vec3 c = vec3((home-.5)*2.*W + (seed.z-.5)*4.6, -.25, .25 + 1.1*seed.w); vec4 w = modelMatrix*vec4(q + c, 1.); at = w.xyz; sd.x = q.y + c.y; gl_Position = projectionMatrix*viewMatrix*w; }`;
const ROCK = `uniform float t; varying vec3 at; varying vec4 sd; ${NOISE} void main(){ vec3 n = normalize(cross(dFdx(at), dFdy(at))); if (dot(n, cameraPosition - at) < 0.) n = -n; float l = dot(n, normalize(vec3(.35,.85,.4))) + .35*(n2(at.xz*2.1 + at.y*1.7)-.5);
    vec3 c = mix(vec3(.07,.085,.10), vec3(.30,.34,.37), smoothstep(-.1,.75,l)); c = mix(c, vec3(.66,.75,.79), smoothstep(.72,.95,l)*smoothstep(.45,.6,n2(at.xz*3.3 + 5.)));
    float wash = sd.x - .35 - .9*n2(vec2(at.x*1.3 + at.z*1.3 + t*.9, t*1.7)); c = mix(vec3(.90,.94,.95), c, smoothstep(-.25,.18,wash)); gl_FragColor = seen(c, 1.); }`;
const FOAM_V = `${LUMP_V} varying vec3 n;
  void main(){ sd = seed; float k = t*(.75+.5*seed.y) + seed.x*9., a = fract(k), j = fract(sin(floor(k)*12.9 + seed.z*78.)*4375.5), up = sin(3.1416*a); vec3 q = position*(.80 + .34*bump(position,seed.z + j)); q *= vec3(.40+.75*seed.w, (.15+.80*j)*up, .40+.45*seed.y);
    vec3 c = vec3((fract(seed.x*7.3 + seed.y + j*.13)-.5)*2.*(W+.8), -.05, .15 + 1.7*seed.z*seed.z + .6*a); vec4 w = modelMatrix*vec4(q + c, 1.); at = w.xyz; n = position; gl_Position = projectionMatrix*viewMatrix*w; }`;
const FOAM = `uniform float t; varying vec3 at, n; varying vec4 sd; ${NOISE} void main(){ vec2 g = vec2(at.x + at.z, at.y*1.4 - t*.8) + sd.x*30.; float froth = n2(g*4.3)*.55 + n2(g*12.)*.45, l = normalize(n).y + 1.1*(froth-.5);
    if (froth < .30 + .22*smoothstep(.35,-.05,normalize(n).y)) discard; vec3 c = mix(vec3(.52,.65,.72), vec3(.985), smoothstep(-.10,.30,l)); gl_FragColor = seen(c, 1.); }`; // (torn, not whole: heaps of bubbles, never blocks to stand on)
/** Every mark of the trail and the ghost: a camera-facing quad, long along its own direction. */
const MARK_V = `attribute vec4 at; attribute vec4 way; attribute vec4 look; varying vec2 u; varying vec4 l; void main(){ l = look; u = position.xy*2.; vec4 m = modelViewMatrix*vec4(at.xyz,1.); vec2 d = (modelViewMatrix*vec4(way.xyz,0.)).xy; float n = length(d);
    vec2 e = n > 1e-3 ? d/n : vec2(0.,1.); float len = look.x > 2.5 || look.x < .5 ? at.w : max(way.w, at.w*n); m.xy += e*position.y*len*2. + vec2(e.y,-e.x)*position.x*way.w*2.; gl_Position = projectionMatrix*m; }`;
/** look: kind (0 wisp, 1 streak, 2 hoop, 3 star, 4 ghost), alpha, flare 0..1, stride. Deep blue round a white heart: it
 *  must show on white water and on dark rock alike. */
const MARK = `varying vec2 u; varying vec4 l; ${NOISE}
  float cap(vec2 p, vec2 a, vec2 b, float r){ vec2 q = p-a, e = b-a; return length(q - e*clamp(dot(q,e)/dot(e,e),0.,1.)) - r; }
  void main(){ float a = 0., heart = 0.; vec3 blue = mix(vec3(.05,.50,.98), vec3(.02,.60,1.), l.z);
    if (l.x < .5) { float r = length(u); a = pow(max(0.,1.-r),1.5)*1.5; heart = smoothstep(.45,.1,r); }
    else if (l.x < 1.5) { float r = length(u*vec2(1.,1.)); a = pow(max(0.,1.-r),1.1)*1.5; heart = smoothstep(.5,.12,abs(u.x)+.35*abs(u.y)); }
    else if (l.x < 2.5) { float r = length(u), w = mix(.07,.15,l.z), e = abs(r-.8), th = atan(u.y,u.x); a = smoothstep(w*1.8,w*.4,e)*(.62+.38*n2(vec2(th*4.,l.w))); heart = smoothstep(w*.75,w*.2,e); }
    else if (l.x < 3.5) { vec2 k = abs(u); float r = length(u); a = max(0.,1.-r)*smoothstep(.16,.0,min(k.x,k.y)*(1.+2.*r)) + pow(max(0.,1.-r*1.8),2.); heart = a; }
    else { vec2 p = u*vec2(.62,1.); float g = l.w; // head, body, a runner's arms and legs, his scarf
      float d = min(length(p-vec2(0.,.74))-.13, cap(p, vec2(0.,.52), vec2(-.03,.05), .15)); d = min(d, cap(p, vec2(-.03,.0), vec2(.26*g,-.42), .085)); d = min(d, cap(p, vec2(.26*g,-.42), vec2(.26*g-.14,-.84), .07));
      d = min(d, cap(p, vec2(-.03,.0), vec2(-.24*g,-.42), .085)); d = min(d, cap(p, vec2(-.24*g,-.42), vec2(-.24*g-.2,-.76), .07)); d = min(d, cap(p, vec2(0.,.44), vec2(-.26*g,.12), .06)); d = min(d, cap(p, vec2(0.,.44), vec2(.26*g,.14), .06));
      d = min(d, cap(p, vec2(-.06,.58), vec2(-.52,.50+.08*g), .045)); d -= .035; a = smoothstep(.05,-.01,d); heart = smoothstep(.0,-.045,d); }
    a = min(1.,a)*l.y; if (a < .01) discard; vec3 c = l.x > 3.5 ? mix(vec3(.02,.06,.34), vec3(.72,.91,1.), heart) : mix(mix(vec3(.03,.07,.36), blue, smoothstep(.30,.62,a/max(.01,l.y))), vec3(.97,1.,1.), heart); // indigo round azure round white: seen on white water and on dark
    gl_FragColor = seen(c, a); }`;

interface Built {
  c: Crossing; spray?: T.Group; far?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>; crash?: T.Mesh; thrown?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>; trail: T.Mesh; at: Float32Array; way: Float32Array; look: Float32Array; marks: number;
  /** The rise with its length so far at each point. */
  path: { p: T.Vector3; d: number }[]; long: number;
  /** Across the gap in XZ from the near side to the far side, and the curtain's thickness along it. */
  over: T.Vector3; mid: T.Vector3; thick: number;
  flareAt: number; crashAt: number; stage: 0 | 1 | 2; stageAt: number;
}
const inXZ = (b: Box3, p: Vec3, by = 0) => p.x >= b.min.x - by && p.x <= b.max.x + by && p.z >= b.min.z - by && p.z <= b.max.z + by;
const middle = (b: Box3) => new T.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);

export class CrossingFx {
  private list: readonly Crossing[] = []; private lamps: Level['decor'] = [];
  private built: Built[] = [];
  private scene?: T.Scene;
  private uniforms = { t: { value: 0 }, fogColor: { value: new T.Color('#d8dedd') }, fogK: { value: 0 } };
  private v = new T.Vector3(); private w = new T.Vector3(); private basis = new T.Matrix4();
  private static up = new T.Vector3(0, 1, 0);

  /** Built with the level, hidden: its programs are compiled at load, never in the frame it is first seen. */
  /** `decor`: the level's; the nearest stone lantern on each bank glows through the water. */
  setCrossings(list: readonly Crossing[] = [], decor: Level['decor'] = []) { this.dispose(); this.list = list; this.lamps = list.length ? decor.filter(d => d.kind === 'stoneLantern') : []; this.build(); }
  init(scene: T.Scene) { this.dispose(); this.scene = scene; this.build(); }
  dispose() {
    for (const b of this.built) for (const o of [b.spray, b.trail, b.thrown]) o?.traverse(m => { if (m instanceof T.Mesh) { m.geometry.dispose(); (m.material as T.Material).dispose(); } }), o?.removeFromParent();
    this.built.length = 0;
  }
  /** Every hint and flare is dropped (a run's start, a respawn). */
  reset() { for (const b of this.built) { b.stage = 0; b.flareAt = b.crashAt = NaN; } }
  hint(e: GameEvents['hint'], now: number) { this.build(); for (const b of this.built) if (b.c.id === e.id) { if (e.stage === 2 && b.stage !== 2) b.stageAt = now; b.stage = e.stage; } }
  /** The player was returned from `from` to `to`: true if a curtain caught him there (its water crashes on him and throws him
   *  back). */
  caught(from: Vec3, to: Vec3, now: number): boolean {
    this.build();
    for (const b of this.built) {
      const k = b.c.curtain; if (!k || !b.crash || !inXZ(k, from, 1.5) || from.y > k.max.y + 1.5 || from.y < k.min.y + 1) continue;
      b.crashAt = now; b.crash.userData.from = { x: from.x, y: from.y + 0.9, z: from.z };
      const u = b.thrown!.material.uniforms; u.from.value.set(from.x, from.y + 0.9, from.z); u.to.value.set(to.x, to.y, to.z); return true;
    }
    return false;
  }

  private material(fragmentShader: string, vertexShader: string, more: Record<string, T.IUniform> = {}) {
    return new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, vertexShader, fragmentShader, uniforms: { ...this.uniforms, ...more } });
  }
  private build() {
    if (!this.scene || this.built.length === this.list.length) return;
    for (const c of this.list) {
      const near = middle(c.near), k = c.curtain, over = middle(c.landing).sub(near).setY(0);
      // The curtain's thin side faces the crossing.
      if (k) { const along = k.max.x - k.min.x > k.max.z - k.min.z; over.set(along ? 0 : Math.sign(over.x) || 1, 0, along ? Math.sign(over.z) || 1 : 0); } else if (over.lengthSq() > 0) over.normalize(); else over.set(0, 0, 1);
      const mid = k ? middle(k) : middle(c.landing).add(near).multiplyScalar(0.5), path: Built['path'] = [];
      let long = 0; for (const q of c.rise) { const p = new T.Vector3(q.x, q.y + 0.95, q.z); if (path.length) long += p.distanceTo(path[path.length - 1].p); path.push({ p, d: long }); }
      const g = new T.InstancedBufferGeometry(), pl = new T.PlaneGeometry(1, 1), at = new Float32Array(MARKS * 4), way = new Float32Array(MARKS * 4), look = new Float32Array(MARKS * 4);
      g.index = pl.index; g.setAttribute('position', pl.attributes.position);
      for (const [n, a] of [['at', at], ['way', way], ['look', look]] as const) g.setAttribute(n, new T.InstancedBufferAttribute(a, 4).setUsage(T.DynamicDrawUsage));
      const trail = new T.Mesh(g, this.material(MARK, MARK_V)); trail.name = 'Crossing trail'; trail.frustumCulled = false; trail.renderOrder = 4.8; trail.visible = false; this.scene.add(trail);
      const b: Built = { c, trail, at, way, look, marks: 0, path, long, over, mid, thick: k ? Math.min(k.max.x - k.min.x, k.max.z - k.min.z) : 0, flareAt: NaN, crashAt: NaN, stage: 0, stageAt: 0 };
      if (k) this.spray(b, k);
      this.built.push(b);
    }
  }
  /** In the group's own frame: x along the curtain, y up from the water, z toward the camera from the curtain's near face. */
  private spray(b: Built, k: Box3) {
    const H = k.max.y - k.min.y, W = Math.max(k.max.x - k.min.x, k.max.z - k.min.z) / 2, group = b.spray = new T.Group(), size = { H: { value: H }, W: { value: W } };
    group.name = 'Crossing spray';
    const add = (g: T.BufferGeometry, m: T.Material, order: number, z = 0) => { const o = new T.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.position.z = z; group.add(o); return o; };
    const quads = (n: number, attrs: [string, number, (i: number) => number[]][], base: T.BufferGeometry = new T.PlaneGeometry(1, 1)) => {
      const g = new T.InstancedBufferGeometry(); g.index = base.index; for (const a of Object.keys(base.attributes)) g.setAttribute(a, base.attributes[a]);
      for (const [name, width, f] of attrs) { const s = new Float32Array(n * width); for (let i = 0; i < n; i++) s.set(f(i), i * width); g.setAttribute(name, new T.InstancedBufferAttribute(s, width)); }
      g.instanceCount = n; return g;
    };
    const tall = H + SHEET_OVER + 1.7, sheet = add(new T.PlaneGeometry(2 * (W + SHEET_PAST), tall).translate(0, tall / 2, 0), this.material(SHEET, PLANE, size), 4.1); sheet.name = 'Crossing sheet';
    // It hides what stands behind it from the ink pass too, which traces the scene's depth: no far bank drawn through it.
    (sheet.material as T.Material).depthWrite = true;
    // Three ranks: the tallest at the back over the curtain's top, the lowest in front, all off rocks along its foot.
    [[0.9, 0.95, 1.24, 0.06], [0.85, 0.68, 0.98, 0.2], [0.75, 0.42, 0.72, 0.36]].forEach(([perM, lo, hi, z], row) => {
      const n = Math.min(44, Math.ceil(perM * 2 * W));
      const how = (i: number) => { const h = H * (lo + (hi - lo) * rnd(i + row * 50)); return { h, w: h * (0.42 + 0.16 * rnd(i * 5 + row)) }; };
      add(quads(n, [['at', 4, i => [((i * 0.618 + row * 0.31) % 1 - 0.5) * 2 * Math.max(1, W - 1.5), -0.8, 0.14 * rnd(i * 3 + row), how(i).w]], ['how', 3, i => [how(i).h, 1.15 + 0.55 * rnd(i * 7 + row), rnd(i * 11 + row * 17)]]]), this.material(BURST, BURST_V), 4.2 + row * 0.1, z);
    });
    const box = new T.BoxGeometry(1, 1, 1), seeds = (o: number) => (i: number) => [rnd(4 * i + o), rnd(4 * i + 1 + o), rnd(4 * i + 2 + o), rnd(4 * i + 3 + o)];
    add(quads(Math.min(9, Math.ceil(W / 2.5)), [['seed', 4, seeds(900)]], box), this.material(PLANK, PLANK_V, size), 4.25); // (between its ranks: flung about IN it, never out at him)
    // (before it, at the foot alone)
    for (const [n, o, at_, mat] of [[Math.ceil(W * 2.2), 400, new T.IcosahedronGeometry(1, 0), this.material(ROCK, ROCK_V, size)], [Math.ceil(W * 11), 600, new T.IcosahedronGeometry(1, 2), this.material(FOAM, FOAM_V, size)]] as const) { mat.depthWrite = true; add(quads(n, [['seed', 4, seeds(o)]], at_), mat, 4.43); }
    add(quads(Math.min(2400, Math.ceil(70 * 2 * W)), [['seed', 4, seeds(0)]]), this.material(DROP, DROP_V, size), 4.6);
    // (its own quad on the water's face, over the drops and under the trail)
    b.far = add(new T.PlaneGeometry(2 * Math.min(W, 13), 15).translate(0, b.c.lipY - k.min.y + 0.6, 0), this.material(FAR, FAR_V, { mid: { value: b.mid }, ahead: { value: new T.Vector3() }, lip: { value: b.c.lipY }, reach: { value: 0 }, deep: { value: 0 }, half_: { value: 0 }, lamp: { value: new T.Vector3() }, lit: { value: 0 } }), 4.65, 0.45) as Built['far']; b.far!.name = 'Crossing far bank';
    b.crash = add(new T.PlaneGeometry(2, 2), this.material(CRASH_F, PLANE, { k: { value: 1 } }), 4.7, 0.6); b.crash.name = 'Crossing crash'; b.crash.visible = false;
    const thrown = b.thrown = new T.Mesh(quads(130, [['seed', 4, seeds(2000)]]), this.material(THROW, THROW_V, { k: { value: 1 }, from: { value: new T.Vector3() }, to: { value: new T.Vector3() } }));
    thrown.name = 'Crossing throw'; thrown.visible = false; thrown.frustumCulled = false; thrown.renderOrder = 7.5; this.scene!.add(thrown);
    group.visible = false; this.scene!.add(group);
  }

  /** `player`: his view this frame (his feet as drawn). */
  update(time: number, camera: T.Camera, player?: CharacterView) {
    if (!this.scene || !this.list.length) return;
    this.build(); this.uniforms.t.value = time % 4096;
    const eye = camera.position, fog = this.scene.fog as T.Fog | T.FogExp2 | null;
    for (const b of this.built) {
      const far = Math.hypot(eye.x - b.mid.x, eye.z - b.mid.z);
      if (b.spray) {
        b.spray.visible = far < SPRAY_SEEN;
        if (b.spray.visible) {
          if (fog) { this.uniforms.fogColor.value.copy(fog.color); this.uniforms.fogK.value = 0.9 * ('far' in fog ? unit((far - fog.near) / Math.max(1, fog.far - fog.near)) : 1 - Math.exp(-((fog.density * far) ** 2))); }
          // Its layers build toward whoever looks, from either bank.
          const side = (eye.x - b.mid.x) * b.over.x + (eye.z - b.mid.z) * b.over.z < 0 ? -1 : 1, z = this.v.copy(b.over).multiplyScalar(side), x = this.w.crossVectors(CrossingFx.up, z);
          this.basis.makeBasis(x, CrossingFx.up, z); b.spray.quaternion.setFromRotationMatrix(this.basis);
          b.spray.position.set(b.mid.x, b.c.curtain!.min.y, b.mid.z).addScaledVector(z, b.thick / 2);
          this.farBank(b, z);
          const k = (time - b.crashAt) / CRASH, crash = b.crash!; crash.visible = b.thrown!.visible = k >= 0 && k < 1; b.thrown!.material.uniforms.k.value = k;
          if (crash.visible) {
            const f = crash.userData.from as Vec3; (crash.material as T.ShaderMaterial).uniforms.k.value = k;
            crash.position.set((f.x - b.mid.x) * x.x + (f.z - b.mid.z) * x.z, f.y - b.c.curtain!.min.y, 0.6); crash.scale.setScalar(5.6);
          }
        }
      }
      this.marks(b, time, player, far);
    }
  }
  /** The half of the bridge across from him, in the crossing's own frame (`FAR`). `toHim`: from the curtain toward the camera. */
  private farBank(b: Built, toHim: T.Vector3) {
    const u = b.far!.material.uniforms, ahead = u.ahead.value as T.Vector3; if (ahead.dot(toHim) < -0.5) return; ahead.copy(toHim).negate();
    const box = toHim.dot(b.over) < 0 ? b.c.landing : b.c.near, a = (x: number, z: number) => (x - b.mid.x) * ahead.x + (z - b.mid.z) * ahead.z, s = (x: number, z: number) => (x - b.mid.x) * ahead.z - (z - b.mid.z) * ahead.x;
    const p = a(box.min.x, box.min.z), q = a(box.max.x, box.max.z), c = middle(box); u.reach.value = Math.min(p, q); u.deep.value = Math.max(p, q) - 1.5; // (a half rests that far on its bank)
    u.half_.value = Math.abs(s(box.max.x, box.max.z) - s(box.min.x, box.min.z)) / 2;
    let best = 26; u.lit.value = 0;
    for (const { pos } of this.lamps) { const l = a(pos.x, pos.z), d = Math.hypot(pos.x - c.x, pos.z - c.z); if (l > u.reach.value && d < best) { best = d; u.lit.value = 1; (u.lamp.value as T.Vector3).set(l, s(pos.x, pos.z), pos.y + 1.25 - b.c.lipY); } }
  }
  /** On or beyond the dividing plane (`Crossing`: square to rise[0] → step.to in XZ, through the curtain's centre, or the
   *  step's): from there the trail would point him back into the spray. */
  private beyond(b: Built, p: Vec3) {
    const { rise: [a], step: { from, to }, curtain } = b.c, x = curtain ? b.mid.x : (from.x + to.x) / 2, z = curtain ? b.mid.z : (from.z + to.z) / 2;
    return (p.x - x) * (to.x - a.x) + (p.z - z) * (to.z - a.z) >= 0;
  }
  private along(b: Built, d: number, out: T.Vector3) {
    const q = b.path; let i = 1; while (i < q.length - 1 && q[i].d < d) i++;
    return out.copy(q[i - 1].p).lerp(q[i].p, unit((d - q[i - 1].d) / Math.max(1e-6, q[i].d - q[i - 1].d)));
  }
  private put(b: Built, p: T.Vector3, len: number, dir: T.Vector3 | undefined, wide: number, kind: number, alpha: number, flare = 0, pose = 0) {
    if (alpha <= 0.01 || b.marks >= MARKS) return;
    const i = b.marks++ * 4; b.at.set([p.x, p.y, p.z, len], i); b.way.set([dir?.x ?? 0, dir?.y ?? 0, dir?.z ?? 0, wide], i); b.look.set([kind, alpha, flare, pose], i);
  }
  private marks(b: Built, time: number, player: CharacterView | undefined, far: number) {
    b.marks = 0; const { from, to } = b.c.step, p = this.v, grow = Math.min(2.2, Math.max(1, far / 17)); // (as large from the bank as from the edge)
    if (player && player.hp > 0 && far < TRAIL_SEEN && b.path.length > 1 && !this.beyond(b, player.pos)) {
      const now = player.crossingReady === b.c.id; if (now) b.flareAt = time;
      const flare = now ? 1 : unit(1 - (time - b.flareAt) / FLARE_OUT) || 0, dir = this.w.set(to.x - from.x, to.y - from.y, to.z - from.z), step = dir.length(); dir.normalize();
      for (let i = 0; i < WISPS; i++) { // drifting up the arc, brighter toward its top
        const u = (i / WISPS + time * 0.16) % 1; this.along(b, u * b.long, p); p.x += 0.08 * Math.sin(i * 7 + time); p.y += 0.1 * Math.sin(i * 5 + time * 3);
        const s = (0.2 + 0.14 * rnd(i) + 0.1 * u) * grow; this.put(b, p, s, undefined, s, 0, (0.6 + 0.4 * u) * Math.min(1, 8 * u, 12 * (1 - u) + 0.3), flare);
      }
      for (let i = 0; i < STREAKS; i++) { // the step itself: level, fast, the brightest part
        const u = (i / STREAKS + time * 1.1) % 1; p.set(from.x, from.y + 0.95, from.z).addScaledVector(dir, u * step);
        this.put(b, p, 0.6 + 0.4 * flare, dir, (0.17 + 0.15 * flare) * grow, 1, (0.8 + 0.3 * flare) * Math.min(1, 6 * u, 6 * (1 - u)), flare);
      }
      p.set(from.x, from.y + 0.95, from.z); const hoop = (0.85 + 0.3 * flare) * Math.min(1.5, grow); // where to press
      this.put(b, p, hoop, undefined, hoop, 2, 0.75 + 0.25 * flare, flare, 3 * time);
      if (flare > 0) { this.put(b, p, 2.1 * flare, undefined, 2.1 * flare, 3, flare, flare); p.set(to.x, to.y + 0.95, to.z); this.put(b, p, 0.9, undefined, 0.9, 2, 0.9 * flare, flare, 1); }
      if (b.stage === 2) this.ghost(b, time, dir, step);
    }
    const g = b.trail.geometry as T.InstancedBufferGeometry; b.trail.visible = b.marks > 0; g.instanceCount = b.marks;
    if (b.marks) for (const n of ['at', 'way', 'look']) (g.getAttribute(n) as T.InstancedBufferAttribute).needsUpdate = true;
  }
  /** Where the ghost's middle is `s` seconds into its jump, or false between jumps: up the arc, the step in a flash, down. */
  private ghostAt(b: Built, s: number, dir: T.Vector3, step: number, out: T.Vector3): boolean {
    const rise = b.long / 10, dash = 0.13, { from, to } = b.c.step, drop = Math.max(0.2, to.y - b.c.lipY), fall = Math.sqrt(2 * drop / 24);
    if (s < 0 || s > rise + dash + fall) return false;
    if (s < rise) { this.along(b, s * 10, out); return true; }
    out.set(from.x, from.y + 0.95, from.z).addScaledVector(dir, step * Math.min(1, (s - rise) / dash));
    if (s > rise + dash) { const f = s - rise - dash; out.y -= 12 * f * f; out.addScaledVector(b.over, 9 * f); }
    return true;
  }
  private ghost(b: Built, time: number, dir: T.Vector3, step: number) {
    const s = Math.max(0, time - b.stageAt) % GHOST_EVERY, p = this.v;
    for (let i = GHOSTS - 1; i >= 0; i--) if (this.ghostAt(b, s - i * 0.045, dir, step, p)) this.put(b, p, 1.25, undefined, 0.8, 4, i ? 0.42 * (1 - i / GHOSTS) : 1, 0, Math.sin((s - i * 0.045) * 11));
  }
}
