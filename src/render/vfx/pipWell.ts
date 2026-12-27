// The well of a battle for a heart (the user: "There should be a well that you drink from to get the pip, and it needs to grab
// your attention"). World Art draws the well; this is its light. Which well burns, and since when: wells.ts.
//  - from `litAt` (the water is uncovered) the water glows, a soft light rises off it, and the place's own falling leaves (petals,
//    maple, powder and flakes on snow) circle up round the roof, so it is seen from anywhere in the clearing;
//  - at `drunkAt` the light runs from the water into him and goes out, the leaves let go.
// Pearl white with rose, the colour of the heart he gets: red, amber and orange warn, violet, blue and jade are enemies' or the
// shrines', gold is a boss's reward. Nothing of it lies on the ground, where the warnings are. Everything is drawn flat and without
// depth, so the ink pass does not outline it; one well in the picture costs five draw calls, one out of it none.
import * as T from 'three';
import { snowBrush } from './snow';
import type { Vec3 } from '../../core/math';

/** `pos`: its centre on the ground. Times in render seconds; a well found lit (a restore) has a `litAt` long past. */
export interface PipWell { pos: Vec3; litAt?: number; drunkAt?: number }
export type Fall = 'petal' | 'maple' | 'snow';
/** World Art's well (m over the ground, or from its middle). */
export const WELL = { water: 0.76, inner: 0.79, roof: 3.6 } as const;
/** s: the glow comes up; the last leaves have joined; the light has run into him; the leaves are gone. */
export const RISE = 0.9, GATHER = 2.6, DRINK = 1.1, SCATTER = 2.2;
const SNOW_SCATTER = 2.7, EXTRA_SNOW = 240;
const LEAVES = 190, MOTES = 44, DROPS = 72, TOP = 9.5;
const pearl = new T.Color('#fff3df'), rose = new T.Color('#e8687a'), deep = new T.Color('#a83248');
/** Winter's beacon is ice; only the heart running into him keeps its rose. */
const ice = new T.Color('#effbff'), frost = new T.Color('#8dc0e3');
const blush = new T.Color('#ffc4bd'), berry = new T.Color('#d23f5c');
const FALLS: Record<Fall, [T.Color, T.Color, T.Color, number, number]> = { // (two colours, its rim, its size, its shape)
  petal: [new T.Color('#f7c3cc'), new T.Color('#ee94a6'), new T.Color('#7c2f42'), 0.27, 0],
  maple: [new T.Color('#c92f1b'), new T.Color('#e39a26'), new T.Color('#3a0f0a'), 0.36, 1],
  snow: [new T.Color('#f6f3ec'), new T.Color('#9bbad3'), new T.Color('#6f7a87'), 0.19, 2],
};
const NOISE = /* glsl */`
  float h1(float n){return fract(sin(n)*43758.5453);} float h2(vec2 p){return h1(dot(p,vec2(127.1,311.7)));}
  float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}`;
const HEAD = /* glsl */`uniform float time, glow; uniform vec3 pearl, rose, deep;`;

/** The water: slow rings running in, brightest in the middle. */
const POOL = /* glsl */`${HEAD}${NOISE} varying vec2 at;
  void main(){ float r=length(at), a=atan(at.y,at.x); if(r>1.) discard;
    float wave=n2(vec2(a*2.2+r*3., r*7.+time*.9))*.6+n2(at*5.+time*.35)*.4, ring=smoothstep(.62,1.,sin(r*17.+time*2.4+wave*2.6)*.5+.5);
    vec3 c=mix(rose, pearl, clamp(1.15-r*.75+ring*.3,0.,1.)); float edge=smoothstep(1.,.9,r);
    gl_FragColor=vec4(c, glow*edge*(.62+.3*ring+.2*(1.-r)));
    #include <colorspace_fragment>
  }`;
/** The light rising: brushed streaks up a widening shaft; soft at its sides, gone at its top. */
const SHAFT_V = /* glsl */`varying vec2 way; varying float side; void main(){ way=vec2(uv.x,uv.y); vec4 p=modelViewMatrix*vec4(position,1.); side=abs(dot(normalize(normalMatrix*normal),normalize(-p.xyz))); gl_Position=projectionMatrix*p; }`;
const SHAFT = /* glsl */`${HEAD}${NOISE} varying vec2 way; varying float side;
  void main(){ float x=way.x*22., y=way.y*7., s=n2(vec2(x,y-time*.8))*.55+n2(vec2(x*2.7,y*.45-time*.5))*.45;
    float up=pow(1.-way.y,.8)*smoothstep(0.,.02,way.y), a=glow*up*smoothstep(.0,.65,side)*(.24+.62*smoothstep(.42,.8,s));
    gl_FragColor=vec4(mix(rose,pearl,clamp(.15+.8*pow(1.-way.y,2.)+.75*smoothstep(.4,.75,s),0.,1.)), a);
    #include <colorspace_fragment>
  }`;
/** A breath of light round it, turned to the eye: what is seen of it from the far side of the clearing. */
const HALO_V = /* glsl */`uniform vec2 size; varying vec2 at; void main(){ at=position.xy*2.; vec4 p=modelViewMatrix*vec4(0.,0.,0.,1.); p.xy+=position.xy*size; gl_Position=projectionMatrix*p; }`;
const HALO = /* glsl */`${HEAD} varying vec2 at;
  void main(){ float r=length(at); if(r>1.) discard; float k=pow(1.-r,2.1); gl_FragColor=vec4(mix(rose,pearl,k), glow*k*(.42+.08*sin(time*2.2)));
    #include <colorspace_fragment>
  }`;
/** Leaves: up round the roof, narrowing over it; each joins in its turn, and lets go when the light has gone. */
const LEAF_V = /* glsl */`uniform float time, gather, letgo, big, shape, drinking; uniform vec3 foot; attribute vec4 seed; varying vec2 at; varying float shade, alpha, flakeSeed; ${NOISE}
  void main(){ at=position.xy*2.; flakeSeed=seed.w; float h=fract(seed.x+time*(.075+.03*seed.y)), y=.55+h*${TOP.toFixed(1)}*.92, turn=seed.z*6.2832+time*(.95+.35*seed.y)+h*4.2;
    float r=mix(1.75,2.75,sin(3.1416*min(1.,h*1.15)))*(.86+.3*seed.w)*mix(1.,.55,smoothstep(.72,1.,h)); r+=letgo*(1.2+1.8*seed.y); y-=letgo*letgo*(1.4+1.6*seed.w);
    if(shape>1.5){
      // The same batch carries soft powder between the brighter individual flakes.
      shade=step(.39,seed.w);
      float size=big*(.46+.54*seed.y);
      vec3 centre=vec3(cos(turn)*r,y,sin(turn)*r);
      alpha=smoothstep(0.,.08,gather-seed.y*.92)*smoothstep(0.,.07,h)*(1.-smoothstep(.85,1.,h));
      if(drinking>.5){
        // A coil rather than independent orbits: high snow leads, the tail still brushes his feet.
        // The crest meets the heart at 0.74 s. Keep the bottom turn loaded with loose snow.
        float k=letgo, tail=smoothstep(.46,1.,k), crest=sin(3.14159*pow(k,.54));
        float lift=crest*crest, band=seed.y*seed.y;
        shade=step(.22,seed.w);
        float angle=9.8*k+9.6*seed.y+1.36+(.5-seed.z)*(1.2+4.*tail);
        float radius=.71+.6*seed.x+.5*(1.-lift)+tail*(seed.z-.3)+.36*(1.-band);
        float up=lift*(.19+2.39*band+.32*(seed.x-.5))+.08;
        if(shade<.5){
          // The powder spreads to the edge of the clearing, below the rising flakes.
          radius=.52+2.5*smoothstep(0.,.68,k+.14*seed.z)+.54*(seed.x-.5);
          up=.08+lift*(.18+.34*seed.z);
        }
        vec3 offset=vec3(radius*cos(angle),up,radius*sin(angle));
        centre=foot+offset;
        float behind=-(modelViewMatrix*vec4(offset.x,0.,offset.z,0.)).z;
        float nearSide=smoothstep(.45,1.5,-behind);
        size=mix(.62+.54*seed.x,.1+seed.x*seed.x*(.19+.12*nearSide),shade);
        alpha=smoothstep(0.,.04,k)*(1.-smoothstep(.52+.22*seed.x,1.,k));
        // Keep powder behind or beside him. Thin the nearest flakes across his silhouette.
        float side=abs((modelViewMatrix*vec4(offset,0.)).x);
        float clear=max(smoothstep(.0,.55,behind),smoothstep(.62,1.32,side));
        alpha*=mix(.21*smoothstep(-.15,.6,behind)*smoothstep(.0,.36,up),mix(.12,1.,clear),shade);
      }
      vec4 p=modelViewMatrix*vec4(centre,1.);
      float twist=seed.w*6.283+time*(.3+.4*fract(seed.w*5.1));
      p.xy+=mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*(position.xy*size*vec2(1.,.8));
      alpha*=smoothstep(.4,1.2,-p.z);
      gl_Position=projectionMatrix*p; return;
    }
    float spin=time*(1.6+2.2*seed.w)+seed.z*20., tip=time*(1.1+1.7*seed.y)+seed.x*17.; vec3 q=vec3(position.xy*big*(.75+.6*seed.y),0.);
    q=vec3(q.x*cos(spin)-q.y*sin(spin), q.x*sin(spin)+q.y*cos(spin), 0.); q=vec3(q.x, q.y*cos(tip), q.y*sin(tip)); q=vec3(q.x*cos(turn)+q.z*sin(turn), q.y, q.z*cos(turn)-q.x*sin(turn));
    shade=.62+.38*abs(cos(tip)); alpha=step(seed.y*.98+.01,gather)*smoothstep(0.,.07,h)*smoothstep(1.,.86,h)*(1.-smoothstep(.35,1.,letgo));
    vec4 p=modelViewMatrix*vec4(q+vec3(cos(turn)*r,y,sin(turn)*r),1.); alpha*=smoothstep(1.,2.6,-p.z); gl_Position=projectionMatrix*p; }`;
const LEAF = /* glsl */`uniform vec3 one, two, rim, pearl; uniform float shape; varying vec2 at; varying float shade, alpha, flakeSeed;
  ${snowBrush}
  void main(){ float d, a=atan(at.x,at.y), r=length(at);
    if(shape<.5){ vec2 p=at; p.x*=1.35+.35*p.y; d=length(p)-.86+.22*smoothstep(.22,.0,abs(at.x))*step(.3,at.y); }
    else if(shape<1.5){ float l=abs(cos(a*2.5)); d=r-(.34+.6*pow(l,1.6)*(1.-.32*abs(a)/3.1416)); d=min(d,max(abs(at.x)-.045,abs(at.y+.6)-.36)); }
    else {
      if(r>1.||alpha<=0.) discard;
      if(shade>.5){
        gl_FragColor=snowDab(washEdge(at,atan(at.y,at.x),flakeSeed),r,one,rim);
        gl_FragColor.a*=alpha;
      }else{
        float veil=1.-smoothstep(0.,1.,r);
        gl_FragColor=vec4(two,alpha*veil*veil);
      }
      // Feather very faint fragments into the snow rather than leaving the quad's footprint.
      float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
      if(gl_FragColor.a<.065*grain) discard;
      gl_FragColor.a=max(.065,gl_FragColor.a);
      #include <colorspace_fragment>
      return;
    }
    if(d>0.||alpha<.01) discard; vec3 c=mix(one,two,smoothstep(-.4,.7,at.y+.4*at.x))*shade; c=mix(c,rim,smoothstep(-.15,-.05,d)*.85); c=mix(c,pearl,.04);
    gl_FragColor=vec4(c,alpha);
    #include <colorspace_fragment>
  }`;
/** Beads of light: rising off the water; and, as he drinks, running from it into him. */
const BEAD_V = /* glsl */`uniform float time, drink; uniform vec3 to; attribute vec4 seed; varying vec2 at; varying float alpha;
  void main(){ at=position.xy*2.; vec3 c; float s;
    if(drink<0.){ float h=fract(seed.x+time*(.16+.12*seed.y)), a=seed.z*6.2832+time*.5+h*2., r=(.12+.6*seed.w)*(1.+.5*h); c=vec3(cos(a)*r,${WELL.water.toFixed(2)}+h*(1.5+3.6*seed.y),sin(a)*r); alpha=smoothstep(0.,.1,h)*smoothstep(1.,.55,h); s=.03+.045*seed.w; }
    else { float k=clamp((drink-seed.x*.45)/.5,0.,1.); k=k*k*(3.-2.*k); float a=seed.z*6.2832; vec3 from=vec3(cos(a)*.5*seed.w,${WELL.water.toFixed(2)},sin(a)*.5*seed.w), mid=mix(from,to,.5)+vec3(cos(a)*.35,.75+.35*seed.y,sin(a)*.35);
      c=mix(mix(from,mid,k),mix(mid,to,k),k); alpha=step(.001,k)*step(k,.999); s=(.1+.12*seed.w)*(1.-.4*k); }
    vec4 p=modelViewMatrix*vec4(c,1.); p.xy+=position.xy*s*2.; gl_Position=projectionMatrix*p; }`;
const BEAD = /* glsl */`${HEAD} varying vec2 at; varying float alpha;
  void main(){ float r=length(at); if(r>1.) discard; float core=smoothstep(.55,.2,r); gl_FragColor=vec4(mix(rose,pearl,core), alpha*glow*mix(.75*(1.-r),1.,core));
    #include <colorspace_fragment>
  }`;
const PLAIN_V = /* glsl */`varying vec2 at; void main(){ at=vec2(position.x,position.z)/${(WELL.inner - 0.015).toFixed(3)}; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;

const soft = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

export class PipWellLight {
  readonly root = new T.Group(); private gain = 1;
  private readonly u = { time: { value: 0 }, glow: { value: 0 }, pearl: { value: pearl }, rose: { value: rose }, deep: { value: deep } };
  private readonly leaf = { foot: { value: new T.Vector3() }, drinking: { value: 0 }, gather: { value: 0 }, letgo: { value: 0 }, big: { value: 0.15 }, one: { value: new T.Color() }, two: { value: new T.Color() }, rim: { value: new T.Color() }, shape: { value: 0 } };
  private readonly rising = { drink: { value: -1 }, to: { value: new T.Vector3() } }; private readonly running = { drink: { value: 0 }, to: { value: new T.Vector3() } };
  private readonly drops: T.Mesh; private readonly light: T.Mesh[];
  private readonly spray: T.InstancedBufferGeometry;
  private readonly brush: T.ShaderMaterial;
  private readonly snowCount: number;
  /** Made at once and hidden, so that its shaders compile while the level loads, not at the end of the fight. */
  constructor(scene: T.Scene, fall: Fall, phone = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) {
    const make = (g: T.BufferGeometry, vertexShader: string, fragmentShader: string, more: Record<string, T.IUniform> = {}, order = 6) => {
      const m = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, vertexShader, fragmentShader, uniforms: { ...this.u, ...more } })); m.renderOrder = order; this.root.add(m); return m;
    };
    // What their shaders move they are not where their corners say: each has a ball round everything it ever draws, so that a well out of the picture
    // costs nothing.
    const within = (m: T.Mesh, y: number, r: number) => { m.geometry.boundingSphere = new T.Sphere(new T.Vector3(0, y, 0), r); return m; };
    const many = (n: number, salt: number) => { const g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.instanceCount = n;
      const s = new Float32Array(4 * n); for (let i = 0; i < s.length; i++) { const x = Math.sin((i + 1) * 12.9898 + salt) * 43758.5453; s[i] = x - Math.floor(x); } g.setAttribute('seed', new T.InstancedBufferAttribute(s, 4)); return g; };
    const bottom = WELL.water + 0.02, halo = make(new T.PlaneGeometry(1, 1), HALO_V, HALO, { size: { value: new T.Vector2(8.4, 11) } }, 5); halo.position.y = 3.2; within(halo, 0, Math.hypot(8.4, 11) / 2);
    const shaft = make(new T.CylinderGeometry(1.5, WELL.inner * 0.94, TOP - bottom, 40, 1, true), SHAFT_V, SHAFT); shaft.position.y = (TOP + bottom) / 2;
    const pool = make(new T.CircleGeometry(WELL.inner - 0.015, 40).rotateX(-Math.PI / 2), PLAIN_V, POOL); pool.position.y = bottom;
    this.snowCount = LEAVES + (phone ? EXTRA_SNOW / 2 : EXTRA_SNOW);
    this.spray = many(this.snowCount, 1.7);
    this.spray.instanceCount = LEAVES;
    const spray = within(make(this.spray, LEAF_V, LEAF, this.leaf, 7), 3.4, 9.4);
    // Camera-facing snow needs only one side. Retain both passes on tumbling leaves.
    this.brush = spray.material as T.ShaderMaterial;
    this.light = [halo, shaft, pool, within(make(many(MOTES, 5.1), BEAD_V, BEAD, this.rising, 7), 3.4, 3.3)];
    this.drops = within(make(many(DROPS, 9.3), BEAD_V, BEAD, { ...this.running, glow: { value: 1 }, pearl: { value: pearl }, rose: { value: rose } }, 8), WELL.water, 3);
    this.setFall(fall);
    this.root.name = 'Pip well light'; this.root.visible = false; scene.add(this.root);
  }
  setFall(fall: Fall) {
    const snow = fall === 'snow';
    this.brush.forceSinglePass = snow;
    this.u.pearl.value = snow ? ice : pearl; this.u.rose.value = snow ? frost : rose;
    this.gain = snow ? 1.15 : 1;
    const width = snow ? .65 : 1;
    this.light[1].scale.set(width, 1, width);
    const heart = (this.drops.material as T.ShaderMaterial).uniforms;
    heart.pearl.value = snow ? blush : pearl; heart.rose.value = snow ? berry : rose;
    const [one, two, rim, big, shape] = FALLS[fall]; this.leaf.one.value.copy(one); this.leaf.two.value.copy(two); this.leaf.rim.value.copy(rim); this.leaf.big.value = big; this.leaf.shape.value = shape;
  }
  /** One rendered frame. `chest`: where the light runs as he drinks (world). */
  update(well: PipWell | undefined, time: number, chest?: Vec3, feet?: Vec3) {
    const lit = well?.litAt === undefined ? -1 : time - well.litAt, drunk = well?.drunkAt === undefined ? -1 : time - well.drunkAt;
    if (drunk >= 0 && !this.leaf.drinking.value && well && feet) this.leaf.foot.value.set(feet.x - well.pos.x, feet.y - well.pos.y, feet.z - well.pos.z);
    this.leaf.drinking.value = drunk >= 0 ? 1 : 0;
    const duration = this.leaf.shape.value === 2 ? SNOW_SCATTER : SCATTER;
    this.spray.instanceCount = drunk >= 0 && this.leaf.shape.value === 2 ? this.snowCount : LEAVES;
    this.root.visible = lit >= 0 && drunk < duration; if (!well || !this.root.visible) return;
    // It comes up with one swell over its lasting strength: that is what turns his head.
    const swell = 0.35 * Math.exp(-(((lit - RISE) / 0.55) ** 2)), out = drunk < 0 ? 1 : 1 - soft(drunk / (DRINK * 0.8)); this.root.position.set(well.pos.x, well.pos.y, well.pos.z);
    this.u.time.value = time; this.u.glow.value = (soft(lit / RISE) + swell) * out * this.gain; for (const m of this.light) m.visible = out > 0;
    this.leaf.gather.value = Math.min(1, lit / GATHER); this.leaf.letgo.value = drunk < 0 ? 0 : Math.min(1, drunk / duration);
    this.drops.visible = drunk >= 0 && drunk < DRINK; this.running.drink.value = Math.max(0, drunk); if (chest) this.running.to.value.set(chest.x - well.pos.x, chest.y - well.pos.y, chest.z - well.pos.z);
    if (this.drops.visible) { const to = this.running.to.value, b = this.drops.geometry.boundingSphere!; b.center.set(to.x / 2, (to.y + WELL.water) / 2, to.z / 2); b.radius = Math.hypot(to.x, to.y - WELL.water, to.z) / 2 + 2.2; } // (from the water to him, wherever he is, and its bow over both)
  }
  dispose() { this.root.removeFromParent(); this.root.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose(); } }); }
}
