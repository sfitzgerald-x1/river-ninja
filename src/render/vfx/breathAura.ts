import * as T from 'three';
import type { CharacterView, GroundSampler, HudView, ProjectileView } from '../../core/contract';
import type { Vec3 } from '../../core/math';

// Fire gathered at the raised palm, clear of the scarf.
export class BreathAura {
  private readonly geometry = new T.BufferGeometry();
  private readonly material = new T.MeshBasicMaterial({
    // Attenuate background outline pressure in the ink target under luminous pigment.
    blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor,
    blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false,
  });
  private readonly mesh = new T.Mesh(this.geometry, this.material);
  private readonly positions: T.BufferAttribute;
  private readonly colors: T.BufferAttribute;
  private readonly indices: T.BufferAttribute;
  private vertices = 0;
  private count = 0;
  private readonly target = new T.Vector3();
  private readonly offset = new T.Vector3();
  private readonly palm = new T.Vector3();
  private readonly inverse = new T.Quaternion();
  private readonly center = new T.Vector3();
  private readonly eye = new T.Vector3();
  private readonly right = new T.Vector3();
  private readonly up = new T.Vector3();
  private level = 0;
  private progress = 0;
  private time = 0;
  private flow = 0;
  private stepAge = 0;
  private flight = -1;
  private exitAge = 0;
  private pull = 0;
  private readonly floor = new Float32Array(16);
  private readonly guard = { value: 0 };
  private turn = 0;

  constructor(scene: T.Scene, private readonly mobile: boolean) {
    // Three two-stroke rings, the held ball and up to three flying (466 vertices each, 249 mobile).
    const capacity = mobile ? 1610 : 2800;
    this.positions = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage);
    this.colors = new T.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
    this.indices = new T.BufferAttribute(new Uint16Array(capacity * 6), 1).setUsage(T.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('color', this.colors);
    this.geometry.setIndex(this.indices);
    this.geometry.setDrawRange(0, 0);
    // Reserve the sightline for the target, even if a wall pushes the camera right
    // into the charge. Flying balls are appended after the protected vertices.
    this.material.onBeforeCompile = shader => {
      shader.uniforms.guard = this.guard;
      shader.vertexShader = 'uniform int guard; varying vec3 sight;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        sight = gl_VertexID < guard ? gl_Position.xyw : vec3(1.,1.,1.);`);
      shader.fragmentShader = 'varying vec3 sight;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>', `#include <color_fragment>
        diffuseColor.a *= smoothstep(.045, .085, length(sight.xy / max(.001, sight.z)));`);
    };
    this.material.forceSinglePass = true;
    this.mesh.name = 'Dragon’s Breath wreath';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  warmIn(): () => void {
    const visible = this.mesh.visible;
    // Upload with a degenerate triangle, even when warming after a clear.
    if (!visible) {
      this.indices.array.fill(0, 0, 3);
      this.indices.needsUpdate = true;
      this.geometry.setDrawRange(0, 3);
    }
    this.mesh.visible = true;
    return () => {
      this.mesh.visible = visible;
      this.geometry.setDrawRange(0, this.count);
    };
  }

  /** Remember only a visual offset. The sim still owns every bolt position and impact. */
  launch(id: number, origin: Vec3): void {
    if (!this.level) return;
    this.flight = id;
    this.exitAge = 0;
    this.offset.copy(this.palm).sub(origin);
  }

  clear(): void {
    this.guard.value = this.level = this.vertices = this.count = this.time = this.flow = this.exitAge = this.pull = 0;
    this.flight = -1;
    this.mesh.visible = false;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  begin(dt: number, camera: T.Camera, player: CharacterView | undefined, charge: HudView['fireCharge'], hand?: Vec3, sample?: GroundSampler): void {
    this.guard.value = this.vertices = this.count = 0;
    this.time += dt;
    this.flow += dt * (5 + this.level * 2);
    if (!player || player.hp <= 0 || player.anim === 'dead') { this.clear(); return; }
    const p = player.pos;
    let scale = 1;
    if (charge?.holding && hand) {
      if (!this.level) {
        this.mesh.position.copy(p);
        this.turn = player.yaw;
      }
      if (charge.level !== this.level) this.stepAge = 0;
      this.level = charge.level;
      this.palm.copy(hand);
      this.progress = charge.progress;
      this.exitAge = 0;
      this.flight = -1;
    } else {
      if (!this.level) return;
      this.exitAge += dt;
      if (this.flight !== -1) {
        if (this.exitAge >= .13) { this.level = 0; this.flight = -1; }
        return; // Only a live projectile may pull the rings into flight.
      }
      scale = Math.max(0, 1 - this.exitAge / .105) ** 2;
      if (!scale) { this.level = 0; return; }
    }
    // A short damped follow, bounded even after a dash. Keep the hem clear of landings.
    const anchor = this.mesh.position;
    const follow = 1 - Math.exp(-dt * 22);
    anchor.lerp(p, follow);
    const delta = player.yaw - this.turn;
    this.turn += Math.atan2(Math.sin(delta), Math.cos(delta)) * follow;
    anchor.sub(p).clampLength(0, .16).add(p);
    if (player.grounded) anchor.y = p.y;
    this.mesh.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);

    this.stepAge += dt;
    const beat = Math.min(1, this.stepAge / .29);
    this.pull = 0;
    // Share conservative step heights across the three bands. Sampling each vertex
    // would query physics 174 times per frame. Extend the uphill tread one sector
    // beyond its edge so the chord between samples clears the stair riser too.
    this.floor.fill(0);
    if (sample) for (let i = 0; i < this.floor.length; i++) {
      const angle = i * Math.PI / 8 - this.mesh.rotation.y;
      const x = Math.cos(angle) * scale, z = Math.sin(angle) * scale;
      const inner = sample(anchor.x + .7 * x, anchor.z + .7 * z, p.y).y;
      const outer = this.level > 1 ? sample(anchor.x + 1.04 * x, anchor.z + 1.04 * z, p.y + .45).y : inner;
      const h = Math.max(inner, outer) - anchor.y;
      if (h > 0 && h < 1.18) this.floor[i] = h;
    }
    this.rings(scale, 9.48 * beat * (1 - beat) ** 3);
    this.orb(this.palm, this.level, camera, scale, player.grounded ? sample : undefined);
    this.guard.value = this.vertices;
  }

  bolt(shot: ProjectileView, camera: T.Camera): void {
    // Three charges may overlap in flight. Never leave a ghost on impact, even point blank.
    if (this.vertices + (this.mobile ? 249 : 466) > this.positions.count) return;
    this.target.copy(shot.pos);
    if (shot.id === this.flight) {
      const t = Math.min(1, this.exitAge / .09);
      this.target.addScaledVector(this.offset, 1 - t * t * (3 - 2 * t));
      this.local(this.target);
      this.pull = this.exitAge / .13;
      this.rings(1, 0);
      this.guard.value = this.vertices;
    }
    this.orb(this.target, shot.level ?? 1, camera, 1);
  }

  finish(): void {
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.geometry.setDrawRange(0, this.count);
    // Full replacements avoid a GPU sync on Metal for partial writes to in-flight buffers.
    this.positions.needsUpdate = this.colors.needsUpdate = this.indices.needsUpdate = true;
  }

  private local(world: Vec3) {
    this.center.copy(world).sub(this.mesh.position).applyQuaternion(this.inverse.copy(this.mesh.quaternion).invert());
  }

  private orb(world: Vec3, level: number, camera: T.Camera, scale: number, sample?: GroundSampler) {
    const radius = (level === 1 ? .10 : level === 2 ? .17 : .24) * scale;
    this.local(world);
    const e = this.eye.subVectors(camera.position, world).normalize().applyQuaternion(this.inverse);
    this.right.set(e.z, 0, -e.x).normalize();
    if (!this.right.lengthSq()) this.right.set(1, 0, 0);
    this.up.crossVectors(e, this.right);
    const yaw = this.mesh.rotation.y;
    const ground = sample?.(world.x, world.z, this.mesh.position.y);
    if (ground && ground.normal.y > .5 && Math.abs(ground.y - this.mesh.position.y) < .5) {
      const n = ground.normal, c = Math.cos(yaw), s = Math.sin(yaw);
      this.glow(radius * 2.8, ground.y - this.mesh.position.y + .035, (s * n.z - c * n.x) / n.y, -(s * n.x + c * n.z) / n.y);
    }
    this.glow(radius * 2.15);
    this.embers(radius, level);
    this.fire(radius, yaw);
  }

  private rings(scale: number, burst: number) {
    for (let i = 0; i < this.level; i++) this.ring(i, scale, i === this.level - 1 ? burst : 0);
  }

  private vertex(x: number, y: number, z: number, r: number, g: number, b: number, a: number) {
    if (this.pull) {
      const t = Math.min(1, this.pull * (1 + .36 * Math.max(0, y)));
      x += (this.center.x - x) * t;
      y += (this.center.y - y) * t + .25 * t * (1 - t);
      z += (this.center.z - z) * t;
      a *= 1 - t * t;
    }
    this.point(x, y, z, r, g, b, a);
  }

  private point(x: number, y: number, z: number, r: number, g: number, b: number, a: number) {
    this.positions.setXYZ(this.vertices, x, y, z);
    this.colors.setXYZW(this.vertices++, r, g, b, a);
  }

  private quad(a: number, b: number, c: number, d: number) {
    const index = this.indices.array;
    index[this.count++] = a; index[this.count++] = b; index[this.count++] = c;
    index[this.count++] = c; index[this.count++] = b; index[this.count++] = d;
  }

  private glow(radius: number, floor?: number, slopeX = 0, slopeZ = 0) {
    const o = this.center, u = this.right, v = this.up, k = this.vertices;
    const steps = this.mobile ? 10 : 16;
    this.point(o.x, floor ?? o.y, o.z, 1, .23, .008, floor === undefined ? .66 : .18 + .08 * this.level);
    for (let i = 0; i < steps; i++) {
      const a = 2 * Math.PI * i / steps, x = radius * Math.cos(a), y = radius * Math.sin(a);
      if (floor === undefined) {
        this.point(o.x + u.x*x + v.x*y, o.y + v.y*y, o.z + u.z*x + v.z*y, 1, .07, 0, 0);
      } else {
        this.point(o.x + x, floor + slopeX*x + slopeZ*y, o.z + y, 1, .12, 0, 0);
      }
      const idx = this.indices.array;
      idx[this.count++] = k;
      idx[this.count++] = k + 1 + i;
      idx[this.count++] = k + 1 + (i + 1) % steps;
    }
  }

  private readonly circle = Array.from({length:17}, (_,i) => [Math.cos(Math.PI*i/8), Math.sin(Math.PI*i/8)]);
  private readonly smallCircle = Array.from({length:11}, (_,i) => [Math.cos(Math.PI*i/5), Math.sin(Math.PI*i/5)]);
  private fire(radius: number, yaw: number) {
    const o = this.center, u = this.right, v = this.up, e = this.eye;
    const steps = this.mobile ? 10 : 16, rows = this.mobile ? 6 : 8;
    // Far pole to near pole for alpha ordering without depth writes.
    // The hottest patch rotates in world space independently of the view.
    const phase = this.flow * .46 - yaw;
    const hx = Math.sin(phase), hz = Math.cos(phase);
    for (let j = 0; j <= rows; j++) {
      const a = Math.PI * j / rows, depth = -Math.cos(a), ring = Math.sin(a);
      for (let i = 0; i <= steps; i++) {
        const unit = (this.mobile ? this.smallCircle : this.circle)[i], x = ring * unit[0], y = ring * unit[1];
        const nx = u.x*x + v.x*y + e.x*depth, ny = v.y*y + e.y*depth, nz = u.z*x + v.z*y + e.z*depth;
        const heat = Math.max(0, depth + .19 * (nx*hx + nz*hz) - .12 * ny);
        const k = this.vertices;
        this.point(o.x + radius*nx, o.y + radius*ny, o.z + radius*nz,
          Math.min(1, .42 + heat * 2), Math.min(1, .026 + 1.36 * heat * heat), Math.min(1, .94 * heat * heat * heat * heat * heat), 1);
        if (i && j) this.quad(k - steps - 2, k - steps - 1, k - 1, k);
      }
    }

    // Tapering bands climb the sphere, lifting into tongues at the crown.
    const slices = this.mobile ? 14 : 20;
    for (let band = 0; band < (this.mobile ? 2 : 3); band++) {
      for (let i = 0; i <= slices; i++) {
        const t = i / slices, angle = phase + band * 2.4 + t * 5.6;
        const x = Math.sin(angle), z = Math.cos(angle);
        const wave = Math.sin(17 * t + band + this.flow);
        const lat = -1.16 + 2.35 * t + .13 * wave;
        const h = Math.sin(lat), r = Math.cos(lat);
        const facing = (x * e.x + z * e.z) * r + h * e.y;
        const tip = t * t * (.32 + .23 * wave);
        const width = Math.sin(t * Math.PI) * (.16 + .05 * wave);
        const alpha = Math.min(1, Math.max(0, 6 * facing + .6 + tip * 3)) * Math.min(1, width * 14);
        const k = this.vertices;
        for (let j = -1; j <= 1; j++) {
          const d = radius * (1.045 * r - j * width * h);
          const y = 1.045 * h + j * width * r + tip * (1 + j * .65);
          this.point(o.x + d*x, o.y + radius*y, o.z + d*z,
            j === 1 ? .52 : 1, j === 0 ? .24 : j < 0 ? .65 : .022, j < 0 ? .065 : 0, alpha * (j === 0 ? .94 : .56));
        }
        if (i) {
          this.quad(k - 3, k - 2, k, k + 1);
          this.quad(k - 2, k - 1, k + 1, k + 2);
        }
      }
    }
  }

  private embers(radius: number, level: number) {
    const n = (this.mobile ? 3 : 5) * level + 3, o = this.center;
    for (let i = 0; i < n; i++) {
      const seed = i * 2.39996;
      const t = (this.time * (1.15 + .26 * Math.cos(seed)) + i * .618) % 1;
      const angle = seed + 1.4 * t - this.mesh.rotation.y;
      const dx = Math.sin(angle), dz = Math.cos(angle);
      const d = radius * (1 + (1 - t) * (1.45 + .5 * Math.sin(seed)));
      const x = o.x + dx*d, y = o.y + d * (.85 * Math.cos(seed * 3) + t * .5), z = o.z + dz*d;
      const w = (.009 + .035 * radius) * 4 * t * (1 - t);
      const k = this.vertices;
      // Two intersecting slivers along the inward spiral.
      this.point(x + (dx - dz)*w*4, y - w*4, z + (dz + dx)*w*4, .72, .02, 0, 0);
      this.point(x - dz*w, y, z + dx*w, .85, .05, 0, 1);
      this.point(x + dz*w, y, z - dx*w, 1, .36, .01, 1);
      this.point(x - dx*w*2, y + w*2, z - dz*w*2, 1, .92, .35, 1);
      this.point(x + dx*w, y + w, z + dz*w, 1, .48, .02, 1);
      this.quad(k, k + 1, k + 2, k + 3);
      this.quad(k, k + 1, k + 4, k + 3);
    }
  }

  private ring(index: number, scale: number, pulse: number) {
    const steps = this.mobile ? 18 : 28;
    const radius = (.61 + index * .17) * scale;
    const width = (this.mobile ? .054 : .046) * scale * (1 + .22 * pulse);
    const height = index * .45 * scale;
    const tilt = index === 1 ? .115 * scale : 0;
    const start = .58 + .16 * index + .09 * Math.sin(this.flow * .19 + index) + this.mesh.rotation.y - this.turn;
    for (let side = 0; side < 2; side++) {
      const sparks = (this.mobile ? 2 : 3) - side;
      let previous = 0, spark = 0;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const angle = start + side * Math.PI + t * (Math.PI - .22);
        const u = Math.cos(angle), v = Math.sin(angle);
        const sector = Math.floor(angle * 8 / Math.PI);
        const offset = Math.max(this.floor[sector & 15], this.floor[(sector + 1) & 15]);
        const slope = index ? -.38 * v : 0;
        const alpha = scale;
        const y = .065 + Math.max(height + tilt * u, offset + .14 * index * scale);
        // Quick loaded start, long dry tail. A warm dark inner lip reads on snow.
        const pressure = Math.min(1, t * 9, (1 - t) * 4);
        const wave = Math.sin(angle * 5 - this.flow * .55);
        const w = width * (index && v > 0 ? .53 : 1) * pressure * (1.19 - .48 * t + .11 * wave);
        const rise = w * slope;
        const hot = .78 + .08 * this.progress + .08 * pulse + .05 * wave;
        const k = this.vertices;
        this.vertex(u * (radius - w), y - rise, v * (radius - w), 1, .39, .01, 0);
        this.vertex(u * (radius - .56 * w), y - .56 * rise, v * (radius - .56 * w), .44, .13, .005, alpha);
        this.vertex(u * radius, y + .009 * pressure * scale, v * radius, 1, hot, .32, alpha);
        this.vertex(u * (radius + .53 * w), y + .53 * rise, v * (radius + .53 * w), 1, .48, .018, alpha);
        this.vertex(u * (radius + w), y + rise, v * (radius + w), 1, .55, .04, 0);
        if (i) for (let j = 0; j < 4; j++) this.quad(previous + j, previous + j + 1, k + j, k + j + 1);
        previous = k;

        // Lift from the sampled stroke before the release transform.
        if (i !== Math.round(steps * (spark + .45) / sparks)) continue;
        const age = (this.time * 1.38 + spark * .618 + index * .37 + side * .29) % 1;
        spark++;
        const size = .014 * scale * 4 * age * (1 - age);
        const x = u * radius, z = v * radius, sy = y + age * .16 * scale;
        const j = this.vertices;
        this.vertex(x, sy - 3 * size, z, 1, .46, .01, 0);
        this.vertex(x - size, sy, z, 1, .66, .08, alpha);
        this.vertex(x + size, sy, z, 1, .89, .32, alpha);
        this.vertex(x, sy + 1.6 * size, z, 1, 1, .68, alpha);
        this.quad(j, j + 1, j + 2, j + 3);
      }
    }
  }
}
