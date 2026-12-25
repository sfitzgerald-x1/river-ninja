import * as T from 'three';
import type { CharacterView, GroundSampler, HudView } from '../../core/contract';
import type { Vec3 } from '../../core/math';

/** A fan of brush strokes behind the scarf. The short outer branches curl
 * towards the camera, leaving the centre open from every orbit angle. */
export class BreathAura {
  private readonly geometry = new T.BufferGeometry();
  private readonly material = new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
  });
  private readonly mesh = new T.Mesh(this.geometry, this.material);
  private readonly positions: T.BufferAttribute;
  private readonly colors: T.BufferAttribute;
  private readonly indices: T.BufferAttribute;
  private vertices = 0;
  private count = 0;
  private readonly shot = new T.Vector3();
  private readonly localShot = new T.Vector3();
  private level = 0;
  private progress = 0;
  private time = 0;
  private flow = 0;
  private stepAge = 0;
  private releasing = false;
  private exitAge = 0;
  private pull = 0;

  constructor(scene: T.Scene, private readonly mobile: boolean) {
    // Desktop: 12 strokes x 17 rows x 8 vertices, 33 ground rows and 59 flecks.
    // Phone: 10 x 11 x 8, 21 ground rows and 31 flecks.
    const capacity = mobile ? 1100 : 2000;
    this.positions = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage);
    this.colors = new T.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
    this.indices = new T.BufferAttribute(new Uint16Array(capacity * 6), 1).setUsage(T.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('color', this.colors);
    this.geometry.setIndex(this.indices);
    this.geometry.setDrawRange(0, 0);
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

  release(dir: Vec3): void {
    if (!this.level || this.releasing) return;
    this.shot.set(dir.x, dir.y, dir.z).normalize();
    this.releasing = true;
    this.exitAge = 0;
  }

  clear(): void {
    this.level = this.count = this.time = this.flow = this.exitAge = this.pull = 0;
    this.releasing = this.mesh.visible = false;
    this.geometry.setDrawRange(0, 0);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  update(dt: number, camera: T.Camera, player: CharacterView | undefined, charge: HudView['fireCharge'], sample?: GroundSampler): void {
    if (!player) { this.clear(); return; }
    let shrink = 1;
    if (charge?.holding && !this.releasing) {
      if (charge.level !== this.level) this.stepAge = 0;
      this.level = charge.level;
      this.progress = charge.progress;
      this.exitAge = 0;
    } else {
      if (!this.level) return;
      this.exitAge += dt;
      const exit = this.exitAge / (this.releasing ? .145 : .105);
      if (exit >= 1) { this.clear(); return; }
      if (this.releasing) this.pull = exit;
      else shrink = (1 - exit) ** 2;
    }
    const p = player.pos;
    const yaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    this.mesh.position.set(p.x, p.y, p.z);
    this.mesh.rotation.y = yaw;
    if (this.releasing) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      this.localShot.set(c * this.shot.x - s * this.shot.z, this.shot.y, s * this.shot.x + c * this.shot.z);
    }
    this.time += dt;
    this.flow += dt * (5 + this.level * 2);
    this.stepAge += dt;
    const beat = Math.min(1, this.stepAge / .29);
    const burst = 9.48 * beat * (1 - beat) ** 3;
    const growth = 1 + .13 * this.progress + .11 * burst;
    const height = (this.level === 1 ? .62 : this.level === 2 ? 1.52 : 2.58) * growth * shrink;
    const radius = (.53 + .13 * this.level) * (1 + .33 * burst + .06 * this.progress) * shrink;
    this.material.opacity = Math.min(1, shrink * 3, (1 - this.pull) * 5);
    this.vertices = this.count = 0;
    if (player.grounded && (this.level === 3 || burst > 0)) this.ground(radius, burst, sample);

    // Stagger the crown, hook the shoulders inward, then rake the lower
    // branches outward across the heels of the tall strokes.
    for (let side = -1; side <= 1; side += 2) {
      this.stroke(side, .16, .29, side > 0 ? 1.05 : .83, .39, -.46, radius, height);
      this.stroke(side, .39, .81, .97, .36, -.34, radius, height);
      this.stroke(side, .55, 1.12, .64, .25, -.21, radius, height);
      if (!this.mobile) this.stroke(side, .63, 1.31, .39, .12, -.16, radius, height);
      this.stroke(side, .27, .63, .51, .33, -.08, radius, height);
      this.stroke(side, .52, .98, .32, .21, .09, radius, height);
    }
    this.flecks(radius, height, player.grounded && this.level === 3);
    this.geometry.setDrawRange(0, this.count);
    this.positions.needsUpdate = this.colors.needsUpdate = this.indices.needsUpdate = true;
    this.mesh.visible = true;
  }

  // Tips go first, drawing the roots up through the same point at chest height.
  private vertex(x: number, y: number, z: number, r: number, g: number, b: number, a: number) {
    if (this.pull) {
      const t = this.pull;
      const lead = t * (1 + .32 * Math.min(2, y));
      const gather = Math.min(1, lead * 1.16);
      const distance = 2.2 * lead * lead;
      x = x * (1 - gather) + this.localShot.x * distance;
      y += (1.23 - y) * gather + this.localShot.y * distance;
      z = z * (1 - gather) + this.localShot.z * distance;
      const flash = 4 * t * (1 - t);
      r += (1 - r) * flash; g += (.88 - g) * flash; b += (.46 - b) * flash;
    }
    this.positions.setXYZ(this.vertices, x, y, z);
    this.colors.setXYZW(this.vertices++, r, g, b, a);
  }

  private quad(a: number, b: number, c: number, d: number) {
    const index = this.indices.array;
    index[this.count++] = a; index[this.count++] = b; index[this.count++] = c;
    index[this.count++] = c; index[this.count++] = b; index[this.count++] = d;
  }

  private stroke(side: number, root: number, reach: number, length: number, width: number,
                 depth: number, radius: number, height: number) {
    const rows = this.mobile ? 10 : 16;
    const phase = reach * 17 + side * 2.1;
    const wind = this.flow * (.85 + root * .38) + phase;
    const top = height * length * (1 + .087 * Math.sin(wind) + .045 * Math.cos(1.7 * wind));
    for (let j = 0; j <= rows; j++) {
      const u = j / rows, belly = 4 * u * (1 - u);
      const ripple = Math.sin(9 * u - wind);
      const tooth = Math.sin(21 * u - wind * 1.6 + phase);
      const hook = length > .8 ? -.36 : .19;
      const bend = (.16 * belly + hook * u ** 4 + (.055 + .15 * u) * ripple + .035 * tooth) * Math.min(1, length * 1.3);
      const spread = this.level === 1 ? .68 : .9;
      const x = radius * (root + (reach - root) * u * spread + bend);
      const y = .018 + top * u;
      const z = depth * radius;
      const w = radius * width * (1 - u) * (.61 + 2.2 * u) * (1 + .22 * tooth);
      const core = Math.max(0, 1 - u ** 1.6 * 1.35 + .13 * ripple);
      const edge = .89 - .27 * u + .07 * tooth;
      const alpha = j === 0 ? .26 : .96;
      const start = this.vertices;
      // Linear RGB. A broken ink lip on the outside, a wet gold vein off centre.
      this.vertex(side * (x - w), y, z, .62, .018, .003, .32);
      this.vertex(side * (x - .81 * w), y, z, .96, .055, .004, alpha);
      this.vertex(side * (x - (.12 + .41 * core) * w), y, z, 1, .2 + .57 * core, .014, alpha);
      this.vertex(side * (x + .11 * ripple * w), y, z, 1, .15 + .85 * core, .014 + .82 * core, alpha);
      this.vertex(side * (x + .50 * w), y, z, 1, .077 + .25 * core, .003, alpha);
      this.vertex(side * (x + edge * w), y, z, .69, .021, .004, alpha);
      this.vertex(side * (x + (edge + .075) * w), y, z, .015, .006, .007, alpha * (.62 + .36 * tooth));
      this.vertex(side * (x + 1.04 * w), y, z, .009, .004, .006, alpha * (.82 + .17 * tooth));
      if (j) for (let k = start; k < start + 7; k++) this.quad(k - 8, k - 7, k, k + 1);
    }
  }

  private ground(radius: number, burst: number, sample?: GroundSampler) {
    // Follow the actual road rather than slicing the glow in half on an incline.
    const p = this.mesh.position, c = Math.cos(this.mesh.rotation.y), s = Math.sin(this.mesh.rotation.y);
    const steps = this.mobile ? 20 : 32;
    const light = this.level === 3 ? .72 : .52 * burst;
    for (let i = 0; i <= steps; i++) {
      const angle = i * 2 * Math.PI / steps;
      const r = radius * (1.38 + .12 * Math.sin(7 * angle + this.flow));
      const x = r * Math.cos(angle), z = r * Math.sin(angle);
      const k = this.vertices;
      const dx = c * x + s * z, dz = c * z - s * x;
      const mid = (sample?.(p.x + dx * .54, p.z + dz * .54, p.y).y ?? p.y) - p.y;
      const rim = (sample?.(p.x + dx, p.z + dz, p.y).y ?? p.y) - p.y;
      const supported = Math.abs(mid) < .32;
      this.vertex(0, .04, 0, 1, .91, .27, light);
      this.vertex(x * .54, .04 + (supported ? mid : 0), z * .54, 1, .36, .012, supported ? light * .83 : 0);
      this.vertex(x, .04 + (Math.abs(rim) < .55 ? rim : 0), z, .96, .044, .002, 0);
      if (i) {
        this.quad(k - 3, k - 2, k, k + 1);
        this.quad(k - 2, k - 1, k + 1, k + 2);
      }
    }
  }

  private flecks(radius: number, height: number, dust: boolean) {
    const sparks = (this.mobile ? 7 : 13) * this.level;
    const total = sparks + (dust ? (this.mobile ? 10 : 20) : 0);
    for (let i = 0; i < total; i++) {
      const low = i >= sparks, dark = i % 3 === 0;
      const seed = i * 2.39996;
      const t = (this.time * (1.43 + .37 * Math.cos(seed)) + i * .618) % 1;
      const side = i % 2 ? 1 : -1;
      const size = radius * t * (1 - t);
      const x = low ? Math.cos(seed) * radius * (.74 + t * 1.26)
        : side * radius * (.76 + .39 * Math.cos(seed) + .29 * t + .12 * Math.sin(t * 8 + seed));
      const y = low ? .04 + size * .68 : height * (.13 + t * (1.06 + .32 * Math.sin(seed)));
      const z = low ? Math.sin(seed) * radius * (.74 + t * 1.26) : -.22;
      const dx = low ? size * .78 * side : size * .18 * Math.cos(seed + t * 7);
      const dy = size * (low ? .08 : dark ? .29 : .42);
      const w = size * (low ? .16 : dark ? .114 : .073);
      const r = dark ? .012 : 1, g = dark ? .007 : low ? .58 : .25;
      const a = low ? .44 : .96;
      const k = this.vertices;
      this.vertex(x - dx, y - dy, z, r, g, .009, 0);
      this.vertex(x - w, y + w, z, r, g, .009, a);
      this.vertex(x + w, y - w, z, r, dark ? g : .87, dark ? .01 : .24, a);
      this.vertex(x + dx, y + dy, z, r, g, .009, a);
      this.quad(k, k + 1, k + 2, k + 3);
    }
  }
}
