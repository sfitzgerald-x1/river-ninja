import * as T from 'three';
import { clamp, forwardFromYaw, lerp, Rng, smoothstep } from '../../core/math';

type Point = { x: number; y: number; z: number };
export interface SakuraFrame {
  age: number;
  autumn?: boolean;
  distance?: number;
  yaw: number;
  width: number;
  height: number;
  depth: number;
  strips: readonly (Point & { broken: number })[];
  /** World centre of the live body; lead is the extra distance at each tip. */
  arc: { x: number; z: number; lead: number };
}

const colors = [
  '#460a20', '#710b28', '#ac0927', '#d70632', '#f22742', '#ffa7b5',
  '#c4cfde', '#fff1f1', '#ffe0ea', '#80505a', '#9e7476', '#ba9391',
].map(hex => new T.Color(hex));

const leaves = [
  '#792b19', '#a3230e', '#dc3210', '#e7500d', '#ff7810', '#ffad1a',
  '#f4b442', '#ffe4a0', '#ff9618', '#9c3011', '#db591d', '#eaae42',
].map(hex => new T.Color(hex));

// Fold five pointed lobes about a raised spine. A narrow stalk joins the
// heel, so the silhouette stays legible edge-on and in the fallen leaves.
function mapleLeaf() {
  const half = [[0,1],[.08,.72],[.13,.75],[.105,.52],[.21,.64],[.21,.58],[.46,.78],
    [.34,.54],[.39,.55],[.2,.36],[.35,.4],[.33,.35],[.54,.36],[.33,.22],[.36,.18],[.12,.19],[0,.23]];
  const rim = [...half, ...half.slice(1,-1).reverse().map(([x,y]) => [-x,y])];
  const pos = [0,.34,.09], rgb = [1.22,1.05,.82], indices = [];
  for (let i=0; i<rim.length; i++) {
    const [x,y] = rim[i], tone = .42 + .6*y + .13*Math.sin(8*i);
    pos.push(x,y,.13*x*x + .18*y*y);
    rgb.push(tone,tone,tone);
    indices.push(0, i+1, (i+1)%rim.length+1);
  }
  const j = rim.length+1;
  pos.push(-.022,0,0, .012,0,0, .014,.31,.075, -.014,.31,.075);
  for (let i=0;i<4;i++) rgb.push(.47,.29,.13);
  indices.push(j,j+1,j+2, j,j+2,j+3);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos,3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb,3));
  g.setIndex(indices); g.computeBoundingBox();
  return g;
}

// Curl the margins and pinch the tip down between two rounded lobes.
function blade() {
  const pos = [], rgb = [], indices = [];
  const cols = 8, rows = 6;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, w = .98 * t ** .72 * (1.045 - t) ** .26;
    for (let j = 0; j <= cols; j++) {
      const x = 2 * j / cols - 1;
      const notch = .17 * x ** 4 + .19 * Math.exp(-16 * x * x);
      pos.push(x * w, t - t ** 7 * notch, .19 * (t * t + x * x * w));
      const l = !i || !j || j === cols ? .27 : i === rows ? 1.2 : .52 + .46 * t + .14 * Math.sin(8 * x + 1.4 * t);
      rgb.push(l, l, l);
      const a = i * (cols + 1) + j;
      if (i && j) {
        indices.push(a, a - 1, a - cols - 1);
        if (i > 1) indices.push(a - 1, a - cols - 2, a - cols - 1);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  g.setIndex(indices);
  g.computeBoundingBox();
  return g;
}

const columns = 82, rows = 21, body = columns * rows;
const foam = body + 18 * 18, spray = foam + 140, capacity = spray + 480;
const rng = new Rng(175);
// Persistent samples keep the curl coherent through hit stop and partial breaks.
const samples = Array.from({ length: capacity }, (_, i) => ({
  u: i < body ? (i % columns + rng.next()) / columns
    : i < foam ? (Math.floor((i - body) / 18) + .25 + .5 * rng.next()) / 18 : rng.next(),
  a: rng.next(), b: rng.next(), c: rng.next(), d: rng.next(), e: rng.next(), f: rng.next(),
}));

export class SakuraCrest {
  private readonly mesh = new T.InstancedMesh(blade(), new T.MeshBasicMaterial({
    side: T.DoubleSide, vertexColors: true,
  }), capacity);
  private autumn = false;
  private readonly pose = new T.Object3D();
  private readonly eye = new T.Vector3();

  constructor(scene: T.Scene) {
    const m = this.mesh;
    m.visible = m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    m.setColorAt(0, colors[0]);
    m.instanceColor!.setUsage(T.DynamicDrawUsage);
    scene.add(m);
  }

  update(camera: T.Camera, player: Point, wave: SakuraFrame | null): void {
    const m = this.mesh;
    m.visible = false;
    m.count = 0;
    if (!wave?.strips.length || wave.width <= 0) return;
    if (this.autumn !== !!wave.autumn) {
      this.autumn = !!wave.autumn;
      m.geometry.dispose();
      m.geometry = this.autumn ? mapleLeaf() : blade();
    }
    const palette = this.autumn ? leaves : colors;
    const { strips, width, height: h, depth, age, yaw } = wave;
    const forward = forwardFromYaw(yaw);
    const eye = camera.getWorldPosition(this.eye);
    const dx = player.x - eye.x, dz = player.z - eye.z;
    const distance = Math.hypot(dx, dz);
    const size = smoothstep(0, 2.8, h);
    const travel = wave.distance ?? 0;
    const warning = !travel && h <= .5;
    const spread = clamp(width / 12, 1, 1.5);
    const box = m.geometry.boundingBox!.max;
    const p = this.pose;
    const arc = wave.arc;

    for (let i = 0; i < capacity; i++) {
      const { u, a, b, c, d, e, f } = samples[i];
      const x = (u - .5) * width;
      // Never pull a live lane back towards a strip left behind at a wall.
      const lane = strips[Math.floor(u * strips.length)];
      const broken = lane.broken;
      const lead = arc.lead * (2 * u - 1) ** 2;
      const cx = broken >= 0 ? lane.x : arc.x + x * forward.z + lead * forward.x;
      const cy = lane.y;
      const cz = broken >= 0 ? lane.z : arc.z - x * forward.x + lead * forward.z;
      const phase = 2.3 * x - 3.6 * age;
      let y, z, length, breadth, tilt, bank, spin, color;
      if (broken >= 0 || i >= spray) {
        // Loose fragments finish falling into a dull, shallow wake.
        if (i < spray && f > .35) continue;
        const fall = broken < 0 ? 0 : 1 - smoothstep(0, .25 + .23 * b, broken);
        z = i >= spray ? -a * Math.min(5, .6 + travel) : (a - .6) * depth * 2;
        y = .025 + .035 * c + fall * b * b * (i >= body ? 1.7 : .48);
        length = .16 + .24 * d;
        breadth = .15 + .18 * e;
        tilt = -1.56 + fall * 4 * a;
        bank = .1 * (b - .5) + fall * d;
        spin = 6 * c + fall * 3;
        color = fall > .35 && i >= body ? 4 + Math.floor(e * 5) : 9 + Math.floor(e * 3);
      } else if (h <= 0) {
        continue;
      } else if (i < body) {
        const t = Math.floor(i / columns) / (rows - 1);
        const bend = (Math.max(0, t - .66) / .34) ** 2;
        const lobe = .05 * Math.sin(phase + 2 * t) + .035 * Math.sin(4.8 * x + 3 * age - 4 * t);
        // Recess the belly behind both the foot and the overhanging lip.
        z = depth * (.32 * Math.sin(.6 - 4.5 * t) + .17 * bend - .12 * t + lobe + .06 * (a - .5));
        y = h * (.015 + .85 * Math.sin(1.51 * t) + lobe * t - .144 * bend + .045 * (b - .5));
        length = (.32 + .36 * c) * (.37 + .63 * size);
        breadth = (.24 + .25 * d) * (.72 + .28 * size);
        tilt = -.2 + .53 * t + 2.05 * bend + .48 * (e - .5);
        bank = .32 * Math.sin(phase + 4 * t) + .48 * (f - .5);
        spin = .76 * (a - .5);
        color = t > .72 && b < .25 + .68 * Math.sqrt(bend)
          ? 6 + Math.floor(d * 3) : Math.floor(t * 4 + 2 * e);
      } else if (i < foam) {
        const t = ((i - body) % 18) / 17;
        const plume = (.58 + .28 * Math.sin(phase) + .14 * Math.cos(5 * x)) * (.3 + .7 * size);
        y = h * (.86 + .055 * Math.sin(phase + 2) + .05 * (a - .5) + plume * (.15 * Math.sin(t * 3.45) - .12 * t));
        z = depth * (.14 + .32 * t * plume + .1 * (b - .5));
        length = (.34 - .19 * t) * plume + .075;
        breadth = .13 + .09 * c;
        tilt = 2.8 * t;
        bank = d - .5;
        spin = e - .5;
        color = f < .77 ? 6 + Math.floor(c * 3) : 4;
      } else {
        const t = (a + age * (warning ? 2.7 : .93)) % 1;
        y = h * (.82 + .18 * b + .21 * Math.sin(t * 4.4) - .69 * t * t);
        z = depth * (.23 + t * (.29 + 1.25 * size));
        if (warning) {
          y += .34 * Math.sin(Math.PI * t);
          z += .95 * t; // a throw of loose petals in the direction the front will run
        }
        length = (.1 + .22 * c) * Math.sin(Math.PI * t);
        breadth = length * .74;
        tilt = d * 6 + t * 5;
        bank = e * 6;
        spin = f * 6 + t * 3;
        color = c < .33 ? 7 : 2 + Math.floor(d * 4);
      }

      p.scale.set(i < foam ? breadth * spread : breadth, length, length);
      p.rotation.set(tilt, yaw + spin, bank, 'YXZ');
      p.updateMatrix();
      const mat = p.matrix.elements;
      if (broken < 0 && i < foam) {
        // Project the petal box onto vertical and travel axes, including curled tips.
        const top = box.x * Math.abs(mat[1]) + box.y * Math.max(0, mat[5]) + box.z * Math.max(0, mat[9]);
        y = Math.min(y, h - top);
        const side = box.x * Math.abs(mat[0] * forward.x + mat[2] * forward.z);
        const up = box.y * (mat[4] * forward.x + mat[6] * forward.z);
        const cup = box.z * (mat[8] * forward.x + mat[10] * forward.z);
        const scale = Math.min(1, depth / Math.max(1e-6, 2 * side + Math.abs(up) + Math.abs(cup)));
        if (scale < 1) for (let j = 0; j < 12; j += 4) {
          const trim = (1 - scale) * (mat[j] * forward.x + mat[j + 2] * forward.z);
          mat[j] -= trim * forward.x; mat[j + 2] -= trim * forward.z;
        }
        z = clamp(z, -depth / 2 + scale * (side - Math.min(0, up) - Math.min(0, cup)),
          depth / 2 - scale * (side + Math.max(0, up) + Math.max(0, cup)));
      }
      const wx = cx + forward.x * z, wy = cy + y, wz = cz + forward.z * z;
      // Open a narrow corridor only between the eye and the player's silhouette.
      const s = distance ? ((wx - eye.x) * dx + (wz - eye.z) * dz) / (distance * distance) : 0;
      if (s > 0 && s < 1 && Math.abs(wy - lerp(eye.y, player.y + .9, s)) < .55 + s
        && Math.abs((wx - eye.x) * dz - (wz - eye.z) * dx) < (.45 + .45 * s) * distance) continue;
      p.matrix.setPosition(wx, wy, wz);
      m.setMatrixAt(m.count, p.matrix);
      m.setColorAt(m.count++, palette[color]);
    }
    m.visible = m.count > 0;
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
