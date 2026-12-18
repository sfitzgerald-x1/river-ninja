import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import type { Rig } from './pose';

const ends = ['handL', 'footL', 'handR', 'footR', 'sword'] as const;
const samples = 8;

/** One batch for the five pressure trails. Keep actual world-space tip history
 * rather than painting a repeated sprite: the arc then survives camera motion. */
export class Traces {
  private points = Array.from({ length: samples * ends.length }, () => new T.Vector3());
  private now = new T.Vector3();
  private delta = new T.Vector3();
  private previous = new T.Vector3();
  private last = NaN;
  private mode = '';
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
      },
      vertexShader: `
        #include <fog_pars_vertex>
        attribute vec3 tangent;
        varying vec2 st;
        void main(){
          vec4 mvPosition=modelViewMatrix*vec4(position,1.);
          vec3 perp=cross(mat3(modelViewMatrix)*tangent,mvPosition.xyz);
          mvPosition.xyz+=normalize(perp+vec3(.00001))*uv.y*(1.-uv.x*.73)*length(tangent);
          st=uv;
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform sampler2D brush;
        uniform vec3 pigment;
        varying vec2 st;
        void main(){
          float d=abs(st.y);
          vec4 bristle=texture2D(brush,vec2(st.y*.21+.014*sin(st.x*7.),st.x*.47));
          float broken=bristle.r+.18*bristle.a;
          float edge=d+.29*broken+.06*sin(st.x*10.);
          if(edge>.94 || broken+st.x*.37+edge*.091>.82)discard;
          gl_FragColor=vec4(pigment,(1.-st.x)*(.86-.37*d));
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new T.Mesh(g, material);
  }
  update(v: CharacterView, rig: Rig, root: T.Group, time: number) {
    const a = v.anim,
      slash = a === 'swipe' || a === 'airSwipe' || a === 'chargeSpin' || a === 'sweep' || a === 'slam';
    this.mesh.visible = !v.hidden && (slash || a === 'sprint' || a === 'dodge');
    if (!this.mesh.visible) {
      this.mode = '';
      return;
    }
    const dt = time - this.last;
    if (dt === 0 && this.mode === a) return;
    const reset = this.mode !== a || dt < 0 || dt > 0.09 || this.previous.distanceToSquared(root.position) > 2.25;
    this.last = time;
    this.mode = a;
    this.previous.copy(root.position);
    // History is world-aligned; cancel the parent's live rotation.
    this.mesh.quaternion.copy(root.quaternion).invert();
    const { position, tangent } = this.mesh.geometry.attributes;
    for (let i = 0; i < ends.length; i++) {
      const joint = ends[i],
        blade = joint === 'sword',
        first = i * samples;
      this.now
        .set(0, 0, blade ? (v.kind === 'shogun' ? 1.93 : 1.04) : 0)
        .applyMatrix4(rig.parts[joint].matrixWorld)
        .applyQuaternion(root.quaternion)
        .add(root.position);
      const prev = this.points[first];
      const restart = reset || prev.distanceToSquared(this.now) > 1.44;
      // Exponential history gives a comparable wash length at 30 and 144 Hz.
      const follow = restart ? 1 : 1 - Math.exp(-dt * 58);
      for (let j = samples - 1; j > 0; j--)
        this.points[first + j].lerp(restart ? this.now : this.points[first + j - 1], follow);
      prev.copy(this.now);
      const width = blade ? (slash ? 0.225 : 0) : 0.047;
      for (let j = 0; j < samples; j++) {
        const point = this.points[first + j];
        this.delta.subVectors(
          this.points[first + Math.min(samples - 1, j + 1)],
          this.points[first + Math.max(0, j - 1)],
        );
        this.delta.setLength(Math.min(width, this.delta.length() * 0.51));
        for (let k = 2 * (first + j); k < 2 * (first + j) + 2; k++) {
          position.setXYZ(k, point.x - root.position.x, point.y - root.position.y, point.z - root.position.z);
          tangent.setXYZ(k, this.delta.x, this.delta.y, this.delta.z);
        }
      }
    }
    position.needsUpdate = tangent.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
