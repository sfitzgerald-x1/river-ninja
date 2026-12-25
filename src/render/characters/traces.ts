import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Rig } from './pose';
import { StrokeWeight } from './paint';
import { katanaPointY, katanaPointZ, masterPointZ, masterScale, masterSwordScale } from './dimensions';
import { stroke, sweepBearing, swing } from './strikes';

// The last stroke has unique radial expansion; leave the blade last.
const ends = [
  'handL',
  'footL',
  'handR',
  'footR',
  'hood',
  'neck',
  'hips',
  'armL',
  'armR',
  'shinL',
  'shinR',
  'sword',
] as const;
const washWidths = [0.13, 0.21, 0.17, 0.08, 0.08, 0.093, 0.093];
const samples = 8;

/** One batch for blade, limb trails and the lighter sprint echo. Keep actual world-space tip history
 * rather than painting a repeated sprite: the arc then survives camera motion. */
export class Traces {
  private points = Array.from({ length: samples * ends.length }, () => new T.Vector3());
  private now = new T.Vector3();
  private edge = new T.Vector3();
  private bladeAxes = Array.from({ length: samples }, () => new T.Vector3());
  private delta = new T.Vector3();
  private previous = new T.Vector3();
  private hilt = new T.Vector3();
  private oldHilt = new T.Vector3();
  private oldLength = 0;
  private oldYaw = 0;
  private last = NaN;
  private mode = '';
  private strike = -1;
  private progress = 0;
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  constructor(map: T.Texture, vermilion: boolean) {
    const g = new T.BufferGeometry(),
      index: number[] = [],
      st: number[] = [];
    for (let i = 0; i < this.points.length; i++) {
      const u = (i % samples) / (samples - 1);
      st.push(u, -1, u, 1);
      if (i % samples) {
        const j = i * 2;
        index.push(j - 2, j - 1, j, j, j - 1, j + 1);
      }
    }
    g.setIndex(index);
    g.setAttribute('uv', new T.Float32BufferAttribute(st, 2));
    for (const name of ['position', 'tangent'])
      g.setAttribute(name, new T.BufferAttribute(new Float32Array(st.length * 1.5), 3).setUsage(T.DynamicDrawUsage));
    g.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 5);
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      fog: true,
      forceSinglePass: true,
      uniforms: {
        ...T.UniformsUtils.clone(T.UniformsLib.fog),
        brush: { value: map },
        pigment: { value: new T.Color(vermilion ? 0x821f12 : 0x151317) },
        strength: new StrokeWeight(),
      },
      vertexShader: `
        #include <fog_pars_vertex>
        attribute vec3 tangent;
        varying vec2 st;
        varying float echo;
        void main(){
          echo = gl_VertexID>=${4 * samples * 2} && gl_VertexID<${(ends.length - 1) * samples * 2} ? 1. : 0.;
          vec4 mvPosition=modelViewMatrix*vec4(position,1.);
          vec3 perp=cross(mat3(modelViewMatrix)*tangent,mvPosition.xyz);
          float taper=.018+pow(max(0.,sin(3.14159*pow(uv.x,.68))),.62);
          // Sweep the blade radially inward from its actual tip. A screen-
          // facing normal would reverse at the apex of a foreshortened cut.
          if(gl_VertexID>=${(ends.length - 1) * samples * 2}){
            mvPosition.xyz-=mat3(modelViewMatrix)*tangent*(1.-uv.y)*(.19+.81*taper);
          }else mvPosition.xyz+=normalize(perp+vec3(.00001))*uv.y*taper*length(tangent);
          st=uv;
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform sampler2D brush;
        uniform vec3 pigment;
        uniform float strength;
        varying vec2 st;
        varying float echo;
        void main(){
          float d=abs(st.y);
          vec4 bristle=texture2D(brush,vec2(st.y*.21+.014*sin(st.x*7.),st.x*.47));
          float broken=bristle.r+.18*bristle.a;
          float edge=d+.29*broken+.06*sin(st.x*10.);
          if(edge>.94 || broken+st.x*.37+edge*.091>.82)discard;
          float pressure=mix(1.,.26,echo)*strength;
          gl_FragColor=vec4(pigment,pressure*(1.-st.x)*(.74-.42*d)*(.85+.36*bristle.b));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new T.Mesh(g, material);
  }
  reset() {
    this.last = NaN;
    this.mode = '';
    this.strike = -1;
    this.oldLength = this.oldYaw = this.progress = 0;
    this.mesh.quaternion.identity();
    this.mesh.material.uniforms.strength.value = 1;
  }
  update(v: CharacterView, rig: Rig, root: T.Group, time: number, weight?: StrokeWeight) {
    const detail = weight ? weight.value : 1;
    const a = v.anim,
      wide = a === 'wideSlash' && v.animProgress <= 0.75,
      slash =
        wide ||
        a === 'swipe' ||
        (a === 'finisher' && v.animProgress >= 0.18 && v.animProgress < 0.73) ||
        (stroke(a) && swing(v) > 0 && v.animProgress < 0.66) ||
        ((a === 'sprintAttack' || a === 'slideAttack') && v.animProgress < 0.43) ||
        a === 'airSwipe' ||
        a === 'chargeSpin' ||
        (a === 'rush' && v.boss !== 'banditKing') ||
        a === 'sweep' ||
        // The heavy's vertical tip trail reads as a bent blade in profile.
        (a === 'slam' && !rig.heavy);
    const fast = rig.motion?.intensity ?? 0;
    // Running echoes are secondary; never suppress an attack trail.
    this.mesh.visible = !v.hidden && (slash || (detail > 0 && (fast > 0.18 || a === 'dodge')));
    if (!this.mesh.visible) {
      this.mode = '';
      return;
    }
    this.mesh.material.uniforms.strength.value = slash ? 1 : detail;
    const dt = time - this.last;
    const retriggered = slash && (this.strike !== v.comboIndex || v.animProgress < this.progress);
    if (dt === 0 && this.mode === a && !retriggered) return;
    const reset =
      retriggered || this.mode !== a || dt < 0 || dt > 0.09 || this.previous.distanceToSquared(root.position) > 2.25;
    const lastProgress = this.progress;
    this.strike = v.comboIndex;
    this.progress = v.animProgress;
    this.last = time;
    this.mode = a;
    this.previous.copy(root.position);
    // History is world-aligned; cancel the parent's live rotation.
    this.mesh.quaternion.copy(root.quaternion).invert();
    const { position, tangent } = this.mesh.geometry.attributes;
    // The scaled master's point is on-axis. The final socket already
    // shortens it to the base blade length; don't scale it a second time.
    // The legacy guard has no boss tag; keep its ribbon on the outer edge.
    const tipY = rig.guard ? (masterScale(v) === 1 ? 0.122 * masterSwordScale : 0) : katanaPointY;
    const tipZ = rig.guard ? masterPointZ : katanaPointZ;
    for (let i = 0; i < ends.length; i++) {
      const joint = ends[i],
        blade = joint === 'sword',
        first = i * samples;
      const echo = i >= 4 && !blade;
      // Slashes and sprint have disjoint trail groups. Clear stale geometry
      // only on a transition, then skip all unused transforms.
      if ((echo && !fast) || (blade && !slash)) {
        if (reset) tangent.array.fill(0, first * 6, (first + samples) * 6);
        continue;
      }
      this.now
        .set(0, blade ? tipY : 0, blade ? tipZ : 0)
        .applyMatrix4(rig.parts[joint].matrixWorld)
        .applyQuaternion(root.quaternion)
        .add(root.position);
      if (blade)
        this.edge
          .set(0, tipY, tipZ)
          .transformDirection(rig.parts.sword.matrixWorld)
          .applyQuaternion(root.quaternion);
      const prev = this.points[first];
      const restart = reset || prev.distanceToSquared(this.now) > 1.44;
      // Resample long frames so a slow GPU cannot stretch the trail across the screen.
      const steps = Math.max(1, Math.ceil(dt * (blade ? 70 : 106)) || 1);
      const follow = restart ? 1 : 1 - Math.exp((-dt / steps) * (blade ? 71 : 124));
      if (blade && wide) this.sweep(first, root, rig, lastProgress, steps, reset);
      else
        for (let step = restart ? 1 : steps; step > 0; step--) {
          for (let j = samples - 1; j > 0; j--)
            this.points[first + j].lerp(restart ? this.now : this.points[first + j - 1], follow);
          prev.lerp(this.now, 1 / step);
          if (blade) {
            for (let j = samples - 1; j > 0; j--)
              this.bladeAxes[j].lerp(restart ? this.edge : this.bladeAxes[j - 1], follow);
            this.bladeAxes[0].lerp(this.edge, 1 / step);
          }
        }
      const width = blade ? 0.061 : echo ? washWidths[i - 4] * fast : 0.038;
      for (let j = 0; j < samples; j++) {
        const point = this.points[first + j];
        this.delta.subVectors(
          this.points[first + Math.min(samples - 1, j + 1)],
          this.points[first + Math.max(0, j - 1)],
        );
        const thickness = Math.min(width, this.delta.length() * (echo ? 1.35 : 0.51));
        if (blade) this.delta.copy(this.bladeAxes[j]);
        this.delta.setLength(thickness);
        for (let k = 2 * (first + j); k < 2 * (first + j) + 2; k++) {
          position.setXYZ(k, point.x - root.position.x, point.y - root.position.y, point.z - root.position.z);
          tangent.setXYZ(k, this.delta.x, this.delta.y, this.delta.z);
        }
      }
    }
    position.needsUpdate = tangent.needsUpdate = true;
  }
  // Reconstruct the arc between displayed hilts. A straight chord can cut
  // through the player, or exceed the generic teleport rejection distance.
  private sweep(first: number, root: T.Group, rig: Rig, from: number, steps: number, reset: boolean) {
    this.hilt.setFromMatrixPosition(rig.parts.sword.matrixWorld).applyQuaternion(root.quaternion).add(root.position);
    const length = this.now.distanceTo(this.hilt);
    if (reset || !this.oldLength) {
      for (let j = 0; j < samples; j++) {
        this.points[first + j].copy(this.now);
        this.bladeAxes[j].copy(this.edge);
      }
    } else {
      const count = Math.min(
        samples - 1,
        Math.max(steps, Math.ceil(Math.abs(sweepBearing(this.progress) - sweepBearing(from)) / 0.36)),
      );
      const turn = Math.atan2(Math.sin(rig.yaw - this.oldYaw), Math.cos(rig.yaw - this.oldYaw));
      for (let j = samples - 1; j >= count; j--) {
        this.points[first + j].copy(this.points[first + j - count]);
        this.bladeAxes[j].copy(this.bladeAxes[j - count]);
      }
      for (let j = 0; j < count; j++) {
        const f = j / count,
          p = this.progress + (from - this.progress) * f;
        const angle = sweepBearing(p) - sweepBearing(this.progress) - turn * f;
        const axis = this.bladeAxes[j].copy(this.edge).applyAxisAngle(T.Object3D.DEFAULT_UP, angle);
        this.points[first + j]
          .lerpVectors(this.hilt, this.oldHilt, f)
          .addScaledVector(axis, length + (this.oldLength - length) * f);
      }
    }
    this.oldHilt.copy(this.hilt);
    this.oldLength = length;
    this.oldYaw = rig.yaw;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
