import * as T from 'three';

/** Characters publishes one borrowed socket after posing the temple master, before VFX.update. */
interface MasterBlade {
  id: number;
  time: number;
  grip: T.Vector3;
  tip: T.Vector3;
  inkTip: T.Vector3; // end of the visible ink extension, or the steel point when retracted
}

const samples = 9, history = 0.12;
export const cutLife = 0.17;

/** One translucent strip along the last few displayed blade positions, plus a brief gold fleck at contact.
 * No parts of this stroke write depth. Even a returning arc in FRONT of the katana leaves its silhouette open. */
export class MasterSwipe {
  private blade?: MasterBlade;
  private points = Array.from({ length: samples }, () => new T.Vector3());
  private times = new Float64Array(samples);
  private count = 0;
  private owner = -1;
  private contact = new T.Vector3();
  private across = new T.Vector3();
  private eye = new T.Vector3();
  private p = new T.Vector3();
  private position = new T.BufferAttribute(new Float32Array((samples * 2 + 4) * 3), 3).setUsage(T.DynamicDrawUsage);
  private uv = new T.BufferAttribute(new Float32Array((samples * 2 + 4) * 2), 2).setUsage(T.DynamicDrawUsage);
  private mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;

  constructor(private scene: T.Scene) {
    // First quad: the gold spark. The remaining pairs form a tapering brush, newest sample first.
    const geometry = new T.BufferGeometry(), indices = [0, 1, 2, 2, 1, 3];
    for (let i = 4; i < samples * 2 + 2; i += 2) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    geometry.setIndex(indices);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('uv', this.uv);
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
      uniforms: {
        grip: { value: new T.Vector3() }, tip: { value: new T.Vector3() },
        strength: { value: 0 }, spark: { value: 0 },
      },
      vertexShader: `
        varying vec2 st;
        varying vec3 eye;
        void main() {
          eye = (modelViewMatrix * vec4(position, 1.)).xyz;
          st = uv;
          gl_Position = projectionMatrix * vec4(eye, 1.);
        }`,
      fragmentShader: `
        varying vec2 st;
        varying vec3 eye;
        uniform vec3 grip, tip;
        uniform float strength, spark;
        void main() {
          // Project onto the grip's depth plane. Protect both hands and the pommel, then the
          // curved steel all the way to the point, including when aimed straight at the eye.
          vec2 p = eye.xy * (grip.z / eye.z) - grip.xy;
          vec2 d = tip.xy * (grip.z / tip.z) - grip.xy;
          float t = clamp(dot(p,d) / max(.000001, dot(d,d)), -.36, 1.);
          float clear = min(length(p) - .36, length(p - t*d) - (t < 0. ? .18 : .115));
          if (clear <= 0.) discard;
          vec3 gold = vec3(1., .57, .08);
          float a;
          vec3 color;
          if (st.x > 1.5) {
            vec2 q = abs(st - vec2(3.,0.));
            float ray = min(q.x + 6.*q.y, 6.*q.x + q.y);
            a = spark * (1. - smoothstep(.21, 1., ray));
            color = mix(gold, vec3(1.,.95,.67), 1.-smoothstep(0.,.28,ray));
          } else {
            float u = st.x, y = st.y + .07*sin(19.*u) + .035*sin(49.*u);
            float hairs = .78 + .16*sin(36.*y + u*6.) + .06*sin(76.*y);
            float pressure = smoothstep(0., .23, u) * (1. - smoothstep(.37, 1., u));
            a = strength * pressure * hairs * (1.-smoothstep(.48,.96,abs(y)));
            color = mix(vec3(.005,.005,.008), gold, .84*smoothstep(.4,.58,y));
          }
          gl_FragColor = vec4(color, a * smoothstep(0.,.12,clear) * smoothstep(.45,1.3,-eye.z));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = 'Shogun tip trail'; this.mesh.renderOrder = 6;
    this.mesh.visible = this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  clear() {
    this.count = 0; this.blade = undefined; this.mesh.visible = false;
  }
  dispose() {
    this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }

  /** Keep pre-contact history so the very first impact frame can show the path already travelled. */
  sample(time: number) {
    this.mesh.visible = false;
    const blade: MasterBlade | undefined = this.scene.userData.masterBlade;
    if (!blade || blade.time !== time) { this.clear(); return; }
    this.blade = blade;
    const dt = time - this.times[0];
    if (blade.id !== this.owner || dt < 0 || dt > 0.09 || blade.inkTip.distanceToSquared(this.points[0]) > 4) this.count = 0;
    this.owner = blade.id;
    if (dt !== 0 || !this.count) {
      this.count = Math.min(samples, this.count + 1);
      for (let i = this.count - 1; i > 0; i--) {
        this.points[i].copy(this.points[i - 1]); this.times[i] = this.times[i - 1];
      }
    }
    this.points[0].copy(blade.inkTip); this.times[0] = time;
    while (this.count > 1 && time - this.times[this.count - 1] > history) this.count--;
  }

  draw(id: number, camera: T.PerspectiveCamera, centre: T.Vector3, radius: number, age: number, first: boolean) {
    const blade = this.blade;
    if (!blade || this.owner !== id) return false;
    if (first) this.contact.copy(blade.inkTip);
    const u = this.mesh.material.uniforms;
    u.grip.value.copy(blade.grip).applyMatrix4(camera.matrixWorldInverse);
    u.tip.value.copy(blade.tip).applyMatrix4(camera.matrixWorldInverse);
    if (u.grip.value.z >= -0.1 || u.tip.value.z >= -0.1) return true;
    u.strength.value = 0.68 * (1 - T.MathUtils.smoothstep(age, 0.055, cutLife));
    u.spark.value = 1 - T.MathUtils.smoothstep(age, 0, 0.075);
    for (let i = 0; i < 4; i++) {
      const x = i < 2 ? -1 : 1, y = i % 2 ? -1 : 1;
      this.p.set(x * 0.24, y * 0.18, 0).applyQuaternion(camera.quaternion).add(this.contact);
      this.vertex(i, centre, radius, 3 + x, y);
    }
    for (let i = 0; i < this.count; i++) {
      const point = this.points[i], t = (blade.time - this.times[i]) / history;
      const width = 0.078 * (1 - t * t) * Math.min(1, 0.25 + 3 * t);
      this.eye.subVectors(camera.position, point);
      this.across.subVectors(this.points[Math.max(0, i - 1)], this.points[Math.min(this.count - 1, i + 1)])
        .cross(this.eye).setLength(width);
      this.p.copy(point).sub(this.across); this.vertex(4 + i * 2, centre, radius, t, -1);
      this.p.copy(point).add(this.across); this.vertex(5 + i * 2, centre, radius, t, 1);
    }
    this.mesh.geometry.setDrawRange(0, 6 * this.count);
    this.position.needsUpdate = this.uv.needsUpdate = true;
    this.mesh.visible = true;
    return true;
  }

  // The step may move the grip, but never the emitted damage centre. Clip the full brush and spark,
  // not just their centrelines. Interpolation between points in this sphere stays in it too.
  private vertex(i: number, centre: T.Vector3, radius: number, x: number, y: number) {
    this.p.sub(centre).clampLength(0, radius - 0.0001).add(centre);
    this.position.setXYZ(i, this.p.x, this.p.y, this.p.z); this.uv.setXY(i, x, y);
  }
}
