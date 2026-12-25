import * as T from 'three';
import { lightWash } from '../look/wash';
import type { Box3 } from '../../core/math';
import type { BarredGate, GameEvents } from '../../core/contract';
import type { EventBus } from '../../core/events';

const sides = [-1, 1];
const pitch = '#3b241e', iron = '#262323', bronze = '#bf8c4f';
const chestnut = ['#8e4932', '#743c2a', '#83422c', '#945035', '#78402f'];

/** One opaque batch for both openings, including both faces of each seal.
 * The village wall runs along Z. Local X spans the doorway, +Z faces into
 * the village. Measurements come from the closed bars, not the bridge. */
export function villageTimber(entry: Box3, exit: Box3, field: T.Texture) {
  const anchors: number[] = [], offset: number[] = [], scale: number[] = [], colours: number[] = [];
  const bounds = new T.Box3();
  for (const box of [entry, exit]) {
    const { min, max } = box;
    const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
    const w = max.z - min.z, h = max.y - min.y, d = Math.min(max.x - min.x, .58);
    const swing = box === entry;
    bounds.expandByPoint(new T.Vector3(x - d, min.y, min.z - d));
    bounds.expandByPoint(new T.Vector3(x + d + (swing ? w / 2 : 0), max.y, max.z + d));
    // Shape: rectangular timber, a sharpened foot, or a two-sided seal.
    function beam(colour: string, u: number, y: number, v: number,
                  width: number, height: number, depth: number, tilt = 0, shape = 0) {
      anchors.push(x, min.y, z, swing ? w / 2 : -h);
      offset.push(u, y, v, shape);
      scale.push(width, height, depth, tilt);
      const c = new T.Color(colour);
      colours.push(c.r, c.g, c.b);
    }
    if (swing) {
      // Full-height plank doors. Sink the straps into the wood and split
      // every horizontal member at the seam so nothing bridges the leaves.
      const planks = Math.max(4, Math.round(w / .68)), step = w / (2 * planks);
      for (const s of sides) {
        const mid = s * w / 4;
        beam(pitch, mid, h / 2, 0, w / 2, h, d * .43);
        for (let i = 0; i < planks; ++i) {
          beam(chestnut[i % chestnut.length], s * (i + .5) * step, h / 2, 0, step - .016, h, d * .55);
        }
        for (const face of sides) {
          for (const edge of [.085, w / 2 - .085]) {
            beam('#5a3024', s * edge, h / 2, face * d * .29, .16, h, d * .115);
          }
          for (const band of [.092, .33, .69, .91]) {
            const y = band * h;
            beam(iron, mid, y, face * d * .36, w / 2 - .025, .15, d * .075);
            for (let j = 0; j < planks; ++j) {
              beam(bronze, s * step * (j + .5), y, face * d * .405, .064, .064, d * .064, Math.PI / 4);
            }
          }
          // Braced lower panels on the village side; paired hinge plates
          // on both faces stay readable from the far end of the bridge.
          if (face > 0) {
            for (const y of [.21, .80]) beam('#633021', mid, y * h, d * .30,
              Math.hypot(w * .435, h * .19), .16, d * .08, -s * Math.atan2(h * .19, w * .435));
          }
          for (const band of [.092, .69, .91]) {
            beam(iron, s * (w / 2 - .12), h * band, face * d * .36, .20, .33, .044);
          }
        }
      }
    } else {
      // Hewn stakes, with uneven bevels and continuous iron-bound rails.
      const posts = Math.max(7, Math.round(w / .42)), step = w / posts;
      for (let i = 0; i < posts; ++i) {
        const u = step * (i + .5) - w / 2, foot = .34 + .048 * Math.sin(5 * i);
        beam(chestnut[i % chestnut.length], u, (h + foot) / 2, 0, step * .65, h - foot, d * .55);
        beam('#bf8351', u, foot / 2, 0, step * .65, foot, d * .55, 0, 1);
        beam(iron, u, foot + .055, 0, step * .69, .095, d * .59);
      }
      for (const face of sides) for (const band of [.20, .48, .81, .96]) {
        const y = h * band;
        beam(pitch, 0, y, face * d * .34, w, .23, d * .16);
        beam('#985d37', 0, y, face * d * .425, w, .18, d * .04);
        for (let i = 0; i < posts; ++i) {
          const u = step * (i + .5) - w / 2;
          beam(iron, u, y, face * d * .454, .124, .274, d * .046);
          beam(bronze, u, y, face * d * .48, .066, .066, d * .04, Math.PI / 4);
        }
      }
    }
    const seal = Math.min(w * .48, h * .43, 1.84);
    for (const face of sides) beam(iron, 0, h * .48, face * (d * .5 + .045), seal, seal, h, 0, 2);
  }
  const g = new T.InstancedBufferGeometry(), cube = new T.BoxGeometry();
  g.setIndex(cube.index);
  g.setAttribute('position', cube.attributes.position);
  g.setAttribute('normal', cube.attributes.normal);
  const set = (key: string, a: number[], n = 4) => g.setAttribute(key,
    new T.InstancedBufferAttribute(new Float32Array(a), n));
  set('hinge', anchors); set('part', offset); set('size', scale); set('tint', colours, 3);
  g.instanceCount = anchors.length / 4;
  g.boundingBox = bounds;
  g.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
  const mesh = new T.Mesh(g, timberMaterial(field));
  mesh.name = 'Village gates';
  return mesh;
}

/** The shut-behind court is drawn here, never again by the palace kit.
 * Do not rely on a gate number, object identity or the order of records. */
export function partitionGates(gates: readonly (BarredGate & { shutsBehind?: Box3 })[]) {
  const entry = gates.find(g => g.shutsBehind);
  const exit = entry && gates.find(g => !g.shutsBehind &&
    (['x', 'y', 'z'] as const).every(k => g.court.min[k] === entry.court.min[k] && g.court.max[k] === entry.court.max[k]) &&
    g.groups.length === entry.groups.length && g.groups.every(id => entry.groups.includes(id)));
  if (!entry || !exit) return { palace: gates };
  return { village: { entry, exit }, palace: gates.filter(g => g !== entry && g !== exit) };
}

function opening(gate: BarredGate) {
  const bounds = new T.Box3();
  for (const box of gate.bar) {
    bounds.expandByPoint(new T.Vector3().copy(box.min));
    bounds.expandByPoint(new T.Vector3().copy(box.max));
  }
  return bounds;
}

// Playback adapter for the proposed village events, pending the shared contract.
type VillageEvents = GameEvents & {
  barredGateShut: { gateId: number; pos: Box3['min']; state: 'shutting' | 'shut' | 'open'; shutIn?: number; restored?: boolean };
};
type GateState = { state: 'barred' | 'open' | 'shutting' | 'shut' | 'lifted'; left?: number };

export class VillageGates {
  readonly mesh;
  private readonly doors: GateMotion;
  private readonly grille: GateMotion;
  private readonly lifted = new Set<number>();
  private time = 0;
  private readonly off: (() => void)[] = [];

  constructor(private readonly entry: BarredGate & { shutTime?: number }, private readonly exit: BarredGate,
              field: T.Texture, private readonly eventTime?: () => number, events?: EventBus<GameEvents>) {
    this.mesh = villageTimber(opening(entry), opening(exit), field);
    const u = this.mesh.material.uniforms;
    this.doors = new GateMotion(u.entry.value);
    this.grille = new GateMotion(u.exitGate.value);
    if (events) this.off.push(
      events.on('barredGate', e => this.lift(e)),
      (events as Pick<EventBus<VillageEvents>, 'on'>).on('barredGateShut', e => this.shut(e.gateId, e.state, e.shutIn, e.restored)),
    );
  }

  /** Rebuild a snapshot without needing to synthesize an event or replay a clear. */
  restore(stateOf: (id: number) => GateState | null, at: number) {
    this.lifted.clear();
    for (const gate of [this.entry, this.exit]) {
      const motion = gate === this.entry ? this.doors : this.grille;
      const snap = stateOf(gate.id);
      const state = snap?.state ?? (gate === this.entry ? 'open' : 'barred');
      if (state === 'lifted') this.lifted.add(gate.id);
      motion.move(state === 'open' || state === 'lifted' || state === 'shutting' ? 'open' : 'shut', at, 0);
      if (state === 'shutting') {
        const duration = this.entry.shutTime ?? .9;
        motion.move('shut', at - duration + (snap?.left ?? duration), duration);
      }
    }
    this.update(at);
  }

  // The renderer owns the geometry, material and shared ink field.
  dispose() { for (const off of this.off) off(); }

  shut(id: number, state: 'shutting' | 'shut' | 'open', seconds = this.entry.shutTime ?? .9, restored = false) {
    if (id !== this.entry.id || this.lifted.has(id)) return;
    const at = this.eventTime?.() ?? this.time;
    if (state === 'open') this.doors.move('open', at, restored ? 0 : seconds);
    else this.doors.move('shut', at, state === 'shutting' ? seconds : 0);
  }

  lift({ gateId, liftIn, restored }: GameEvents['barredGate']) {
    const gate = gateId === this.entry.id ? this.doors : gateId === this.exit.id ? this.grille : undefined;
    if (!gate || (this.lifted.has(gateId) && !restored)) return;
    this.lifted.add(gateId);
    gate.move('clear', this.eventTime?.() ?? this.time, restored ? 0 : liftIn);
  }

  update(time: number) {
    this.time = time;
    this.doors.update(time);
    this.grille.update(time);
  }
}

/** Sample on the simulation clock, including when a clear interrupts a
 * swing between rendered frames. No alarm, debris or fort impact effect. */
class GateMotion {
  private from: number;
  private start = 0;
  private seconds = 0;
  private target: 'open' | 'shut' | 'clear';

  constructor(private readonly pose: T.Vector3) {
    this.from = pose.x;
    this.target = pose.x ? 'open' : 'shut';
  }

  move(target: 'open' | 'shut' | 'clear', at: number, seconds: number) {
    this.update(at);
    this.from = this.pose.x;
    this.start = at;
    this.target = target;
    // A blocked swing only has to travel back as far as it got.
    this.seconds = target === 'open' ? seconds * (1 - this.from) : seconds;
    this.update(at);
  }

  update(time: number) {
    const to = this.target === 'shut' ? 0 : 1;
    if (this.seconds <= 0) {
      this.pose.set(to, 0, 1 - to);
      return;
    }
    const age = time - this.start;
    const t = T.MathUtils.smoothstep(age, 0, this.seconds);
    const open = T.MathUtils.lerp(this.from, to, t);
    if (this.target === 'clear') {
      // Follow the palace: the check floats to the lintel, then the ink
      // breaks up over half a second. Restores skip the entire effect.
      const fade = T.MathUtils.smoothstep(age - this.seconds, 0, .5);
      this.pose.set(open, Math.min(1, t * 1.7), fade - 1);
    } else {
      // No red lock suspended across an open doorway during the swing.
      this.pose.set(open, 0, t === 1 && !to ? 1 : 0);
    }
  }
}

function timberMaterial(field: T.Texture) {
  const material=new T.ShaderMaterial({
    name: 'Village gates', side: T.DoubleSide, fog: true,
    // Per doorway: fraction open, seal height progress, signed visibility
    // (red lock positive, a green check negative, zero when fully open).
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), field: { value: field },
      entry: { value: new T.Vector3(1, 0, 0) }, exitGate: { value: new T.Vector3(0, 0, 1) } },
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec4 hinge, part, size;
      attribute vec3 tint;
      uniform vec3 entry, exitGate;
      varying vec3 colour;
      varying vec2 grain;
      varying vec4 badge;
      varying float clearance;
      void main() {
        bool door = hinge.w > 0.;
        vec3 motion = door ? entry : exitGate;
        vec3 p = position * size.xyz;
        if (part.w == 1. && position.y < 0.) p.xz *= .095;
        float c = cos(size.w), s = sin(size.w);
        mat2 rot = mat2(c,s,-s,c);
        p.xy = rot * p.xy;
        p += part.xyz;
        grain = (size.y > size.x ? p.xy : p.yx) * vec2(.99,.16) + .37*p.z;
        colour = tint * (.90 + dot(rot * normal.xy,vec2(.17,.32)));
        clearance = 1.;
        badge = vec4(0.);
        if (part.w == 2.) {
          // A single lock per face, never a lock on each moving half.
          badge = vec4(position.xy * 2., sign(part.z), motion.z);
          grain = badge.xy * .32;
          p.z = part.z;
          // From the village, keep the check just ahead of the swinging
          // stiles until the gap between them is wider than the badge.
          if (door && p.z > 0.) {
            p.z += hinge.w * sin(motion.x * 1.57079633) * (1. - smoothstep(.48,.84,motion.x));
          }
          p.xy = mix(p.xy, vec2(0.,size.z - .62) + position.xy * size.xy * .63, motion.y);
          if (normal.z < .5 || motion.z == 0.) p.xy = vec2(0.);
        } else if (door) {
          float side = sign(part.x), a = motion.x * 1.57079633;
          // Bevel the meeting edges within the hinge radius; thick square
          // corners otherwise pass through one another just before latch.
          float reach = sqrt(max(0., hinge.w * hinge.w - p.z * p.z));
          float arm = clamp(hinge.w - side * p.x, 0., reach);
          p.x = side * (hinge.w - arm*cos(a) + p.z*sin(a));
          p.z = arm*sin(a) + p.z*cos(a);
        } else {
          p.y -= motion.x * hinge.w;
          clearance = motion.x >= 1. ? -1. : -hinge.w - p.y;
        }
        vec3 world = hinge.xyz + vec3(p.z,p.y,-p.x);
        vec4 mvPosition = modelViewMatrix * vec4(world,1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D field;
      varying vec3 colour;
      varying vec2 grain;
      varying vec4 badge;
      varying float clearance;
      // The palace's red padlock and green check, mirrored on the reverse.
      float stroke(vec2 p, vec2 a, vec2 b) {
        vec2 v = b-a;
        return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
      }
      vec3 seal(vec2 p, bool cleared) {
        vec3 rim=vec3(.03,.011,.015), brass=vec3(1.,.53,.103), paper=vec3(1.,.91,.66);
        vec2 q=abs(p);
        float edge=q.x+q.y;
        if(edge>1.) discard;
        if(edge>.94) return rim;
        if(edge>.84 || (min(q.x,q.y)<.042 && abs(max(q.x,q.y)-.645)<.042)) return brass;
        vec3 lacquer=cleared?vec3(.004,.215,.14):vec3(.92,.019,.007);
        if(edge>.75) return lacquer*.55;
        float feather=clamp(fwidth(p.y)*.6,.005,.04);
        if(cleared) {
          float line=min(stroke(p,vec2(-.39,.01),vec2(-.13,-.25)),stroke(p,vec2(-.13,-.25),vec2(.39,.27)));
          return mix(paper,lacquer,smoothstep(.071-feather,.071+feather,line));
        }
        float loop=abs(length(vec2(p.x,max(0.,p.y-.12)))-.205)-.05;
        float body=max(q.x-.30,abs(p.y+.073)-.21);
        float key=min(length(p+vec2(0.,.018))-.07,max(q.x-.036,abs(p.y+.12)-.075));
        vec3 face=mix(paper,lacquer,smoothstep(-feather,feather,min(body,max(loop,-p.y))));
        return mix(rim,face,smoothstep(-feather,feather,key));
      }
      void main() {
        if (clearance <= 0.) discard;
        vec3 ink = texture2D(field,grain).rgb;
        vec3 rgb = colour * (.61 + .97*ink.r - .24*ink.b) + vec3(.032,.024,.014)*ink.b;
        if (badge.z != 0.) {
          if ((badge.z > 0.) != gl_FrontFacing || ink.g > abs(badge.w)) discard;
          rgb = seal(vec2(badge.x * badge.z,badge.y),badge.w < 0.);
        }
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  lightWash(material,'gate');
  return material;
}
