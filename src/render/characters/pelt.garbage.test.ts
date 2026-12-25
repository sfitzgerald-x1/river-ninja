import { it } from 'vitest';
import { Pelt } from './pelt';
import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { angleDiff, clamp, damp } from '../../core/math';
import type { Rig } from './pose';
import { joints } from './model';

// Frozen reference from before the allocation changes.
const { sin, cos, PI } = Math;
const sections = 12,
  facets = 6,
  stride = (sections + 1) * (facets + 1);
const ring = Array.from(
  { length: facets + 1 },
  (_, i) => new T.Vector2(cos((2 * PI * i) / facets), sin((2 * PI * i) / facets)),
);

// The collar is cut away at the armholes. The darker, longer guard hairs
// start under the ruff; the ochre undercoat curls back over their roots.
class Lock {
  nodes = Array.from({ length: sections + 1 }, () => ({
    p: new T.Vector3(),
    rest: new T.Vector3(),
    speed: new T.Vector3(),
    width: 0,
    ringWidth: 0,
    ringDepth: 0,
    length: 0,
  }));
  constructor(
    readonly layer: number,
    readonly side: number,
    readonly phase: number,
  ) {
    for (let i = 0; i <= sections; i++) {
      const b = this.nodes[i],
        t = i / sections,
        w = sin(PI * (0.1 + 0.9 * t));
      const f = side,
        s = Math.sign(f),
        u = Math.abs(f),
        offset = sin(phase * 1.69);
      if (layer === 0) {
        b.rest.set(
          f * (0.55 - 0.056 * t) + 0.102 * sin(4.7 * t) - 0.049 * t,
          -0.135 + 0.412 * u * u + 0.049 * sin(PI * t) - (0.398 + 0.097 * offset) * t * t,
          0.295 + 0.321 * Math.sin(2.37 * t) - 0.108 * u,
        );
        b.width = 0.144 * w ** 0.84;
      } else if (layer === 1) {
        b.rest.set(
          s * (0.31 + (0.75 + 0.14 * offset) * t),
          0.064 + 0.255 * sin(2.86 * t) + 0.244 * u - (0.485 + 0.164 * offset) * t * t + 0.038 * offset,
          0.306 - 0.85 * u + 0.073 * sin(PI * t) - 0.232 * t * t,
        );
        b.width = (0.223 + 0.045 * offset) * w ** 0.72;
      } else {
        const length = 1.45 + 0.42 * cos(phase * 0.89) + 0.33 * (layer - 2);
        const curl = 7.3 * t + 1.12 * f + 0.63 * layer + 0.76 * offset;
        b.rest.set(
          0.48 * f + t * (1.01 + 0.59 * f) + 0.182 * t * sin(PI * t * 1.6 + f),
          0.075 + 0.12 * f - 0.491 * t + 0.19 * sin(curl) + (0.32 * offset + 0.201 * (layer - 2)) * t,
          -0.22 - t * length,
        );
        b.width = (0.258 + 0.06 * cos(phase)) * w ** 0.81;
      }
      b.width += 0.001;
      b.ringWidth = b.width * (1 + 0.127 * sin(2.4 * i + phase));
      b.ringDepth = (layer === 0 ? 0.64 : 0.455) * b.ringWidth;
      if (i) b.length = b.rest.distanceTo(this.nodes[i - 1].rest);
    }
  }
}

// Cache the unchanging segment terms once per pose. Use a slightly larger
// radius than the black sleeve / riveted cuff so the silk parts just before
// the limb reaches it, not after the hand is already through the surface.
class Capsule {
  a = new T.Vector3();
  axis = new T.Vector3();
  inv = 0;
  radius = 0;
  set(start: T.Matrix4, end: T.Matrix4, r: number, blade = false) {
    this.a.setFromMatrixPosition(start);
    if (blade) this.axis.set(0, 0.075, 1.015).applyMatrix4(end);
    else this.axis.setFromMatrixPosition(end);
    this.axis.sub(this.a);
    this.inv = 1 / Math.max(0.00001, this.axis.lengthSq());
    this.radius = r;
  }
  separate(p: T.Vector3, extra: number) {
    const v = this.axis,
      x = p.x - this.a.x,
      y = p.y - this.a.y,
      z = p.z - this.a.z;
    const t = clamp((v.x * x + v.y * y + v.z * z) * this.inv, 0, 1);
    const dx = x - t * v.x,
      dy = y - t * v.y,
      dz = z - t * v.z;
    const d = dx * dx + dy * dy + dz * dz,
      r = this.radius + extra;
    if (d >= r * r || !this.radius) return false;
    // Soften the axis singularity when a swing crosses a guide.
    const k = r / Math.sqrt(Math.max(0.0036, d)) - 1;
    p.x += k * dx;
    p.y += k * dy;
    p.z += k * dz;
    return true;
  }
}

class OriginalPelt {
  readonly geometry = new T.BufferGeometry();
  readonly locks: Lock[] = [];
  readonly colliders = Array.from({ length: 8 }, () => new Capsule());
  readonly bases = this.colliders.map(() => new T.Vector4());
  readonly axes = this.colliders.map(() => new T.Vector4());
  private anchor = new T.Vector3();
  private prior = new T.Vector3();
  private delta = new T.Vector3();
  private tangent = new T.Vector3();
  private across = new T.Vector3();
  private outward = new T.Vector3();
  private goal = new T.Vector3();
  private temp = new T.Vector3();
  private position: T.BufferAttribute;
  private normal: T.BufferAttribute;
  private yaw = 0;
  private turn = 0;
  private bristle = 0;
  private charge = 0;
  private bounce = 0;
  private grounded = true;
  private seeded = false;
  private step = 0;
  private hack = 0;
  private bend = 0;
  private contact = 0;
  constructor() {
    const counts = [16, 22, 20, 14];
    for (let layer = 0; layer < counts.length; layer++)
      for (let j = 0; j < counts[layer]; j++)
        this.locks.push(new Lock(layer, (2 * j) / (counts[layer] - 1) - 1, this.locks.length * 2.39996));
    const size = this.locks.length * stride,
      uv = new T.BufferAttribute(new Float32Array(2 * size), 2),
      dye = new T.BufferAttribute(new Float32Array(3 * size), 3),
      index: number[] = [];
    this.position = new T.BufferAttribute(new Float32Array(3 * size), 3).setUsage(T.DynamicDrawUsage);
    this.normal = new T.BufferAttribute(new Float32Array(3 * size), 3).setUsage(T.DynamicDrawUsage);
    for (let l = 0; l < this.locks.length; l++)
      for (let j = 0; j <= sections; j++)
        for (let k = 0; k <= facets; k++) {
          const i = l * stride + j * (facets + 1) + k;
          dye.setXYZ(i, joints.indexOf('sash'), l % 4 === 1 ? 23 : this.locks[l].layer >= 2 ? 22 : 20, 0);
          // Separate wash origin per clump, fixed in its own material space.
          uv.setXY(i, k / facets + (l % 17), j / sections);
          if (j < sections && k < facets) {
            const next = i + facets + 1;
            index.push(i, i + 1, next, next, i + 1, next + 1);
          }
        }
    this.geometry
      .setIndex(index)
      .setAttribute('position', this.position)
      .setAttribute('normal', this.normal)
      .setAttribute('uv', uv)
      .setAttribute('swatch', dye);
    this.geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 5);
  }
  private fitColliders(r: Rig) {
    const parts = r.parts,
      c = this.colliders;
    for (let i = 0; i < 2; i++) {
      const upper = (i ? parts.upperL : parts.upperR).matrixWorld,
        arm = (i ? parts.armL : parts.armR).matrixWorld,
        hand = (i ? parts.handL : parts.handR).matrixWorld,
        tool = (i ? parts.offhand : parts.sword).matrixWorld;
      c[3 * i].set(upper, arm, 0.245);
      c[3 * i + 1].set(arm, hand, 0.287);
      const bladeVisible = this.temp.setFromMatrixColumn(tool, 2).lengthSq() > 0.1;
      const blade = c[3 * i + 2];
      blade.set(hand, tool, bladeVisible ? 0.332 : 0, true);
      // Start the broad exclusion at the cutting face. Carrying the same
      // radius all the way to the grip carves a halo around the wrist.
      blade.a.addScaledVector(blade.axis, 0.118);
      blade.axis.multiplyScalar(0.882);
      blade.inv = 1 / Math.max(0.00001, blade.axis.lengthSq());
    }
    c[6].set(parts.hips.matrixWorld, parts.chest.matrixWorld, 0.526);
    c[7].set(parts.chest.matrixWorld, parts.neck.matrixWorld, 0.413);
    for (let k = 0; k < c.length; k++) {
      const { a, axis, inv, radius } = c[k];
      this.bases[k].set(a.x, a.y, a.z, radius * radius);
      this.axes[k].set(axis.x, axis.y, axis.z, inv);
    }
    this.anchor.setFromMatrixPosition(parts.neck.matrixWorld);
    this.anchor.z -= 0.095;
  }
  update(r: Rig, v: CharacterView, dt: number, time: number, clothDt = dt) {
    this.fitColliders(r);
    if (this.seeded && dt <= 0) return;
    const reset = !this.seeded || clothDt > 0.15 || this.delta.subVectors(this.anchor, this.prior).lengthSq() > 1;
    this.seeded = true;
    this.prior.copy(this.anchor);
    const turn = angleDiff(this.yaw, r.yaw);
    this.yaw = r.yaw;
    this.turn = damp(this.turn, reset ? 0 : clamp(turn / Math.max(dt, 0.001), -5, 5), 12, dt);
    if (v.grounded && !this.grounded) this.bounce = 1;
    this.grounded = v.grounded;
    this.bristle = damp(this.bristle, v.hp < 0.33 * v.maxHp ? 1 : 0, 6, dt);
    this.charge = damp(this.charge, v.anim === 'rush' ? 1 : 0, 9, dt);
    this.hack = v.anim === 'attack' ? Math.sin(v.animProgress * PI) * (v.comboIndex === 1 ? 1 : -1) : 0;
    // Turn, landing and rage envelopes follow the actor. Only the strand
    // integrator spends the renderer's bounded cloth budget.
    const steps = Math.max(1, Math.min(6, Math.ceil(clothDt * 60)));
    this.step = Math.min(1 / 60, clothDt / steps);
    this.contact = Math.min(0.135, 8.1 * this.step);
    for (let l = 0; l < this.locks.length; l++) {
      const strand = this.locks[l];
      this.integrate(strand, time, reset, steps);
      this.draw(strand, l * stride);
    }
    this.bounce *= Math.exp(-dt * 6);
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
  // Keep the numerical kernels small so the JIT can unbox their scalars
  // without waiting for the whole actor update to become hot.
  private integrate(strand: Lock, time: number, reset: boolean, steps: number) {
    const h = this.step,
      nodes = strand.nodes,
      back = strand.layer >= 2;
    this.bend = (back ? 10.8 : 21) * h;
    const wave = 2.82 * time + 0.73 * strand.side + 0.29 * sin(strand.phase);
    nodes[0].p.copy(this.anchor).add(nodes[0].rest);
    for (let sub = 0; sub < steps; sub++) {
      for (let j = 1; j <= sections; j++) {
        const n = nodes[j],
          t = j / sections,
          prev = nodes[j - 1];
        const ripple = sin(wave - 4 * t),
          lag = back ? 0.83 : 0.23;
        this.goal.copy(n.rest).add(this.anchor);
        this.goal.x +=
          t * lag * (0.15 * ripple + 0.236 * this.turn + 0.53 * this.hack) - 0.69 * t * this.charge * n.rest.x;
        this.goal.y +=
          t *
          lag *
          (0.166 * cos(wave - 5 * t) + 0.42 * this.bristle + 0.65 * this.charge + 0.48 * this.bounce * sin(t * 5 - 1));
        this.goal.z -= t * (0.59 * this.charge + 0.2 * this.bristle) * lag;
        if (strand.layer === 0) this.goal.y -= 0.059 * t;
        const p = n.p;
        if (reset) {
          p.copy(this.goal);
          n.speed.setScalar(0);
        } else {
          const stiffness = back ? 175 + 246 * (1 - t) : 520;
          n.speed
            .addScaledVector(this.temp.subVectors(this.goal, p), stiffness * h)
            .multiplyScalar(Math.exp(-(back ? 12 : 19) * h));
          p.addScaledVector(n.speed, h);
        }
        this.constrain(n, prev);
      }
    }
  }
  private constrain(n: Lock['nodes'][number], prev: Lock['nodes'][number]) {
    const p = n.p,
      c = this.colliders;
    // Bend the guide away from contact. Do not project individual
    // vertices across the limb axis: this inverts whole triangles
    // on a fast hack. The final armhole is cut per fragment below.
    this.temp.copy(p);
    for (let k = 0; k < c.length; k++) c[k].separate(this.temp, n.width * 0.57);
    const dx = p.x + (this.temp.x - p.x) * this.contact - prev.p.x;
    const dy = p.y + (this.temp.y - p.y) * this.contact - prev.p.y;
    const dz = p.z + (this.temp.z - p.z) * this.contact - prev.p.z;
    // A bend spring favours the local curl of the neighbouring
    // fibres; unconstrained tip-to-root inertia otherwise kinks at
    // the first link to meet a turning shoulder.
    const x = dx + (n.rest.x - prev.rest.x - dx) * this.bend;
    const y = dy + (n.rest.y - prev.rest.y - dy) * this.bend;
    const z = dz + (n.rest.z - prev.rest.z - dz) * this.bend;
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    p.x = prev.p.x + x * inv * n.length;
    p.y = prev.p.y + y * inv * n.length;
    p.z = prev.p.z + z * inv * n.length;
  }
  private draw(lock: Lock, start: number) {
    const nodes = lock.nodes;
    // Parallel transport the elliptical brush tip. Rebuilding a frame from
    // the world up axis at each point causes a visible flip at verticals.
    if (lock.layer === 1) this.across.set(0, 0, 1);
    else this.across.set(1, 0, 0);
    for (let j = 0; j <= sections; j++) {
      const n = nodes[j];
      this.tangent.subVectors(nodes[Math.min(sections, j + 1)].p, nodes[Math.max(0, j - 1)].p).normalize();
      this.outward.crossVectors(this.tangent, this.across).normalize();
      this.across.crossVectors(this.outward, this.tangent);
      this.writeRing(n, 3 * (start + j * (facets + 1)));
    }
  }
  private writeRing(n: Lock['nodes'][number], i: number) {
    const { p, ringWidth: width, ringDepth: depth } = n;
    const position = this.position.array,
      normal = this.normal.array,
      u = this.across,
      v = this.outward;
    for (let k = 0; k <= facets; k++, i += 3) {
      const { x, y } = ring[k],
        a = width * x,
        b = depth * y;
      position[i] = p.x + u.x * a + v.x * b;
      position[i + 1] = Math.max(0.018, p.y + u.y * a + v.y * b);
      position[i + 2] = p.z + u.z * a + v.z * b;
      normal[i] = u.x * x + v.x * y;
      normal[i + 1] = u.y * x + v.y * y;
      normal[i + 2] = u.z * x + v.z * y;
    }
  }
}

function skeleton() {
  const parts = {} as Rig['parts'];
  for (const joint of [...joints, 'handL', 'handR'] as const) parts[joint] = new T.Object3D();
  return parts;
}

const intervals = [1 / 60, 1 / 120, .033];
function interval(i: number) {
  return i % 151 === 150 ? .2 : i % 17 === 16 ? 0 : intervals[i % 3];
}

function same(a: ArrayLike<number>, b: ArrayLike<number>, frame: number, name: string) {
  if (a.length !== b.length) throw new Error(name + ' length');
  for (let i = 0; i < a.length; i++)
    if (!Object.is(a[i], b[i])) throw new Error(`frame ${frame} ${name}[${i}] ${a[i]} vs ${b[i]}`);
}

it('matches every fur vertex, normal and collider through turns, landings and resets', () => {
  const old = new OriginalPelt(), current = new Pelt();
  const rig = { parts: skeleton(), yaw: 0 } as Rig;
  const view = { maxHp: 10 } as CharacterView;
  const names = [...joints, 'handL', 'handR'] as const;
  let time = 0;
  for (let i = 0; i < 2000; i++) {
    const dt = interval(i);
    time += dt;
    rig.yaw = time * 1.7;
    view.grounded = i % 61 < 40;
    view.hp = i % 251 < 100 ? 2 : 10;
    view.anim = i % 90 < 30 ? 'rush' : i % 90 < 60 ? 'attack' : 'run';
    view.animProgress = i % 30 / 30;
    view.comboIndex = Math.floor(i / 90) % 2;
    for (let k = 0; k < names.length; k++) {
      const m = rig.parts[names[k]].matrixWorld;
      m.makeRotationY(rig.yaw + k);
      if (names[k] === 'sword' && i % 87 < 20) m.makeScale(0, 0, 0);
      m.setPosition((i >= 801 ? 4 : 0) + .4 * sin(time + k), 1 + .35 * cos(time * 4 + k), .3 * sin(time * 3 + k));
    }
    old.update(rig, view, dt, time);
    current.update(rig, view, dt, time);
    for (const name of ['position', 'normal'])
      same(old.geometry.attributes[name].array, current.geometry.attributes[name].array, i, name);
    for (const name of ['bases', 'axes'] as const)
      for (let k = 0; k < old[name].length; k++)
        same(old[name][k].toArray(), current[name][k].toArray(), i, name);
  }
  old.geometry.dispose();
  current.geometry.dispose();
}, 30000);
