import * as T from 'three';
import { RoofTemplate } from './roofCover';
import type { Decor, Fort, GameEvents, Level } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Rng, type Box3, type Vec3 } from '../../core/math';
import { Forms } from './forms';
import { palacePanel } from './palace';

const ink = '#23232b', red = '#c43522', gold = '#e29f42', straw = '#f5ce80', paper = '#f4eadd';
const shaft = new T.CylinderGeometry(.5, .5, 1, 16);
const disc = new T.CylinderGeometry(.5, .5, 1, 24).rotateX(Math.PI / 2);
const ring = new T.TorusGeometry(.46, .029, 5, 28);
const bead = new T.IcosahedronGeometry(.5, 1);

/** The same plum crest binds the road and marks the bell. Parts are baked once,
 * in local coordinates, so the two sides read the same on a rotated stair. */
class ShrineForms extends Forms {
  private crest(y: number, z: number, diameter: number, depth: number) {
    this.add(disc, ink, 0, y, z, diameter, diameter, depth);
    for (const side of [-1, 1]) {
      const face = z + side * depth * .5;
      this.add(ring, gold, 0, y, face, diameter, diameter, depth * .8);
      for (let i = 0; i < 5; i++) {
        const angle = 2 * Math.PI * i / 5;
        this.add(bead, gold, -Math.sin(angle) * diameter * .23, y + Math.cos(angle) * diameter * .23,
          face, diameter * .24, diameter * .31, depth * .05, angle);
      }
      this.add(disc, red, 0, y, face, diameter * .15, diameter * .15, depth * .054);
    }
  }

  private streamer(x: number, y: number, z: number, k: number) {
    for (let i = 0; i < 4; i++) {
      this.box(paper, x + (i % 2 ? .02 : -.02) * k, y - (.066 + .101 * i) * k, z + Math.sign(z) * i * .003 * k,
        .112 * k, .17 * k, .018 * k, i % 2 ? -.58 : .58);
    }
  }

  shrineWall(w:number,h:number,d:number) {
    this.panel(palacePanel(w,h,d,'shrine'),0,'#4e3832');
  }

  barrier(w: number, height: number, d: number, lacquer:string) {
    // From above the cut the first thing visible is the crown, not the
    // charm. Tile a continuous lintel and carry the binding over its top.
    const cap=Math.min(height*.062,d*.46), h=height-cap;
    this.box(lacquer,0,h+cap*.47,0,w,cap*.94,d*.93);
    const bays=Math.ceil(w/.48), tile=w/bays;
    for(let i=0;i<bays;i++) {
      this.box(i%3===1?'#87969f':'#516276',(i+.5)*tile-w*.5,h+cap*.57,0,tile*.966,cap*.84,d*.987);
    }
    for (const side of [-1,1]) this.box(gold,0,h+cap*.852,side*d*.386,w-.03,cap*.29,d*.054);
    this.box(lacquer,0,h+cap*.68,0,w*.155,cap*.64,d);
    const n = Math.max(5, Math.round(w / .35)), pitch = w / n;
    const y = Math.min(h * .5, 2.55), k = Math.min(1, w / 3.6, h / 4);
    // The entire seal blocks movement and sight. Slats are shallow relief,
    // not open bars, including the upper spans of tall stair seals.
    this.box(ink, 0, h * .5, 0, w, h, d * .69);
    for (let i = 0; i < n; i++) {
      const edge = !i || i === n - 1, x = (i + .5) * pitch - w / 2;
      this.box(edge ? ink : i % 2 ? '#4e3832' : '#71432f', x, h * .5, 0,
        pitch * (edge ? 1 : .78), h * .99, d * (edge ? .96 : .81));
      if (edge) for (const f of [.12, .88]) this.box(gold, x, f * h, 0, pitch*.91, .062 * k, d);
    }
    for (const f of [.041, .79, .959]) {
      // The upper sash stops just inside the jambs and under the cap.
      this.box(f>.9 ? lacquer : ink, 0, f * h, 0, w-.04, h * .077, d * .969);
      for (let i = 1; i < n - 1; i += 2) this.box(gold, (i + .5) * pitch - w / 2, f * h, 0, .087*k, .087*k, d, Math.PI/4);
    }
    // A closed pair of braced leaves seen from either bank. Keep the
    // bindings in front and the diagonal braces within the side stiles.
    for(const side of [-1,1]) {
      const rise=h*.37, run=w*.304;
      this.box('#83604a',side*w*.248,h*.563,0,Math.hypot(rise,run),.17*k,d*.85,side*Math.atan2(rise,run));
      this.box(lacquer,side*w*.418,h*.5,0,.054*w,h*.88,d*.884);
      this.box(gold,side*w*.418,h*.5,0,.009*w,h*.87,d*.91);
    }
    this.box('#dfc9aa',0,h*.866,0,w*.8,h*.089,d*.87);
    this.box(lacquer,0,h*.733,0,w*.93,.21*k,d*.938);
    // Lacquered sash and sagging straw rope on both faces, with folded paper shide.
    this.box(red, 0, h * .5, 0, k * 1.01, h * .827, d * .876);
    for (const side of [-1, 1]) {
      this.box(gold, side * .43 * k, .5 * h, 0, .035 * k, h * .837, d * .88);
      for (let j = 0; j < 12; j++) {
        const t = (j + .5) / 12, angle = side * Math.atan(2.8 * k * t / w);
        this.box(j % 2 ? straw : gold, side * w * .47 * t, y + .66 * k * t*t, 0,
          .041 * w / Math.cos(angle), .102 * k, d * (j % 2 ? .92 : .908), angle);
      }
      for (const u of [.29, .39]) for (const face of [-1, 1]) {
        this.streamer(side * u * w, y + .66 * k * (u / .47) ** 2, face * .462 * d, k);
      }
    }
    this.crest(y, 0, 1.42 * k, d * .946);
  }

  frame() {
    this.add(shaft, '#52565a', 0, .053, 0, 2.14, .106, 1.62);
    this.add(shaft, '#a59980', 0, .137, 0, 1.97, .065, 1.44);
    for (const side of [-1, 1]) {
      const x = side * .814;
      this.add(shaft, '#60646a', x, .244, 0, .48, .32, .51);
      this.add(shaft, red, x, 1.4, 0, .202, 2.19, .202);
      for (const y of [.44, 1.97, 2.27]) this.add(shaft, gold, x, y, 0, .241, .083, .241);
      this.box(ink, x, 2.38, 0, .45, .13, 1.04);
      this.box(red, side * .67, 2.16, 0, .115, .62, .16, -side * .87);
      for (const face of [-1, 1]) this.streamer(side * .687, 2.24, face * .224, .79);
    }
    this.box(ink, 0, 2.32, 0, 2.37, .204, .38);
    this.box(red, 0, 2.46, 0, 2.54, .102, .56);
    this.crest(2.32, 0, .43, .436);
    this.roof(2.58, 2.88, 1.86, .55, gold);
    this.add(shaft, straw, 0, 2.12, 0, .066, .28, .066);
  }

  // Hollow cast bronze. The rolled mouth is open underneath; raised cords,
  // shoulder studs and striking plates are legible at the interaction radius.
  bell() {
    const body = new T.LatheGeometry([
      [.53, .75], [.545, .79], [.46, .89], [.414, 1.59], [.36, 1.74], [.235, 1.84],
      [.085, 1.89], [0, 1.89], [0, 1.78], [.29, 1.67], [.36, 1.56], [.397, .873], [.46, .75], [.53, .75],
    ].map(([x,y]) => new T.Vector2(x,y)), 24);
    this.add(body, '#bc803e', 0, 0, 0, 1, 1, 1); body.dispose();
    this.add(ring, gold, 0, 1.945, 0, .27, .28, 1.34);
    for (const [y, diameter] of [[.78, 1.09], [.92, .94], [1, .93], [1.41, .876], [1.68, .786]]) {
      this.add(shaft, gold, 0, y, 0, diameter, y === .78 ? .08 : .029, diameter);
    }
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      for (const y of [1.49, 1.59]) this.add(bead, gold, Math.cos(angle) * .413, y, Math.sin(angle) * .413, .084, .084, .084);
    }
    this.crest(1.205, 0, .372, .91);
    this.add(shaft, red, 0, .656, 0, .09, .28, .09);
    this.add(bead, gold, 0, .55, 0, .2, .2, .2);
    this.add(shaft, red, 0, .39, 0, .105, .24, .105);
  }

  charm() {
    this.box(paper, 0, 0, 0, .115, .39, .009);
    this.box(red, 0, .095, 0, .087, .078, .012);
    for (const y of [-.01, -.06, -.11]) this.box(ink, 0, y, 0, .052, .021, .013, y * 3);
  }
}

/** A broken binding turns to fluttering talismans. Physics clears immediately,
 * so no opaque plank lingers in the path, even on the first frame. */
export class ExitSeal {
  readonly barrier: T.Mesh;
  readonly charms: T.InstancedMesh;
  private readonly flights;
  private age = 0;
  private readonly pose = new T.Object3D();

  constructor({ min, max }: Box3, material: T.Material, lacquer=red, wall=false) {
    const w = max.x - min.x, h = max.y - min.y, d = max.z - min.z;
    const span = Math.max(w, d), depth = Math.min(w, d);
    const forms = new ShrineForms();
    if(wall) forms.shrineWall(span,h,depth);
    else forms.barrier(span, h, depth, lacquer);
    this.barrier = forms.mesh(material);
    this.barrier.name = 'bound-exit';
    this.barrier.position.set((min.x+max.x)/2, min.y, (min.z+max.z)/2);
    this.barrier.rotation.y = w >= d ? 0 : Math.PI / 2;
    this.barrier.castShadow = this.barrier.receiveShadow = true;
    const rng = new Rng(704);
    this.flights = Array.from({length: 64}, (_, i) => ({
      x: rng.range(-.48,.48)*span, y: rng.range(.2, h*.94), z: (i%2 ? 1 : -1)*depth*.5,
      drift: rng.range(-.51,.51)*span, lift: rng.range(.62, 2.87), spin: rng.range(-9,9),
    }));
    forms.charm();
    this.charms = new T.InstancedMesh(forms.geometry(), material, this.flights.length);
    this.charms.name = 'broken-binding';
    this.charms.position.copy(this.barrier.position);
    this.charms.rotation.copy(this.barrier.rotation);
    this.charms.visible = false;
    this.charms.boundingSphere = new T.Sphere(new T.Vector3(0,h*.5,0), Math.hypot(span,h*.5+3,depth*3));
    this.charms.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  open() {
    if (!this.barrier.visible) return;
    this.barrier.visible = false;
    this.charms.visible = true;
    this.update(0);
  }

  update(dt: number) {
    if (!this.charms.visible) return;
    this.age += dt;
    const t = this.age / .85;
    if (t >= 1) { this.charms.visible = false; return; }
    const pose = this.pose, burst = 1 - (1 - t) ** 3;
    for (let i = 0; i < this.flights.length; i++) {
      const {x,y,z,drift,lift,spin} = this.flights[i];
      pose.position.set(x + drift*burst, y + lift*burst - t*t*3, z*(1+burst*4));
      pose.rotation.set(.65*Math.sin(spin+10*t), t*spin, spin*(.1+t*.58));
      pose.scale.setScalar(1.48*(1-T.MathUtils.smoothstep(t,.4,1)));
      pose.updateMatrix(); this.charms.setMatrixAt(i, pose.matrix);
    }
    this.charms.instanceMatrix.needsUpdate = true;
  }
}

export class ShrineBell {
  readonly frame: T.Mesh;
  readonly roofs: T.Box3[]=[];
  readonly bell: T.Mesh;
  readonly light: T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;
  private rung = false;

  constructor(pos: Vec3, marker: Decor | undefined, material: T.Material) {
    const roofs=new RoofTemplate();
    const forms = new ShrineForms(false,roofs);
    forms.frame(); this.frame = forms.mesh(material);
    forms.bell(); this.bell = forms.mesh(material);
    this.frame.name = 'shrine-marker'; this.bell.name = 'shrine-bell';
    for (const m of [this.frame, this.bell]) {
      m.position.copy(pos); m.rotation.y = marker?.yaw ?? 0; m.scale.setScalar(marker?.scale ?? 1);
      m.castShadow = m.receiveShadow = true;
    }
    this.frame.updateMatrix();
    roofs.place(this.roofs,this.frame.matrix);
    // A breathing pool at the foot, NOT the expanding ink ring or unlock burst.
    this.light = new T.Mesh(new T.PlaneGeometry(4,4).rotateX(-Math.PI/2), new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      uniforms: { power: { value: 1 } },
      vertexShader: `varying vec2 p;
        void main(){ p=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float power; varying vec2 p;
        void main(){ float r=length(p); float a=pow(max(0.,1.-r),2.);
          gl_FragColor=vec4(1.,.46,.105,a*power);
          #include <colorspace_fragment>
        }`,
    }));
    this.light.position.copy(pos).y += .18*this.frame.scale.y;
    this.light.scale.copy(this.frame.scale);
    this.light.visible = this.bell.visible = false;
  }

  reveal() { this.bell.visible = true; this.light.visible = !this.rung; }
  claim() { this.rung = true; this.reveal(); }
  update(time: number) {
    if (this.light.visible) this.light.material.uniforms.power.value = .82+.16*Math.sin(time*3.6);
  }
}

export const bellMarker = (d: Decor) => d.kind === 'stoneLantern' && d.tag === 'shrine-bell';

/** Separate from the reversible entrance doors. Group by Fort.id, never
 * by spawn order. Fort.shrine is the event anchor even on rounded maps. */
export class FortRites {
  readonly seals = new Map<number, ExitSeal[]>();
  readonly bells = new Map<number, ShrineBell>();
  private readonly panels: ExitSeal[] = [];
  private readonly shrines: ShrineBell[] = [];
  private off: Array<() => void> = [];

  constructor(root: T.Group, level: Pick<Level,'forts'|'decor'>, material: T.Material, events?: EventBus<GameEvents>, charmMaterial = () => material) {
    const markers = level.decor.filter(bellMarker);
    for (const { id, seal, shrine, bossSpawnId } of level.forts) {
      if (seal?.length) this.seals.set(id, seal.map((box,i) => {
        // The sealed preview shrine has one real entry and a perimeter.
        // Never replace a live boss's exit or the combat VFX wards.
        const wall=id===3 && bossSpawnId===-1 && i!==0;
        const exit = new ExitSeal(box, material, id===1?'#823e28':id===3?'#455568':red,wall);
        exit.charms.material = charmMaterial();
        this.panels.push(exit);
        root.add(exit.barrier, exit.charms); return exit;
      }));
      if (shrine) {
        const marker = markers.find(d => Math.hypot(d.pos.x-shrine.x, d.pos.z-shrine.z) < .1);
        const bell = new ShrineBell(shrine, marker, material);
        this.shrines.push(bell);
        this.bells.set(id, bell); root.add(bell.frame, bell.bell, bell.light);
      }
    }
    if (events) this.off.push(
      events.on('bossDefeated', e => this.bells.get(e.fortId)?.reveal()),
      events.on('abilityUnlocked', e => {
        for (const bell of this.bells.values()) if (bell.frame.position.distanceToSquared(e.pos) < .01) bell.claim();
      }),
    );
  }

  restore(fortId: Fort['id'], rung: boolean) {
    const bell = this.bells.get(fortId);
    if (rung) bell?.claim();
    else bell?.reveal();
  }

  open(fortId: Fort['id']) {
    for (const exit of this.seals.get(fortId) ?? []) exit.open();
    this.bells.get(fortId)?.reveal();
  }

  update(time: number, dt: number) {
    for (let i = 0; i < this.panels.length; i++) this.panels[i].update(dt);
    for (let i = 0; i < this.shrines.length; i++) this.shrines[i].update(time);
  }

  // The renderer owns all root children and their shared materials.
  dispose() { for (const unsubscribe of this.off) unsubscribe(); this.off.length = 0; }
}
