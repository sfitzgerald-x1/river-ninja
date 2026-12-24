import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { markSize, type OffscreenTells } from './offscreen';

/** The world depth includes cutout leaves, cloth and other fighters, unlike physics LOS.
 * Test nine points across the warning pose in the vertex shader, never read pixels back.
 * Only the four corners of a small chevron go through this test, not the whole screen. */
function batch(capacity: number) {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
  g.setIndex([0,1,2, 0,2,3]);
  g.setAttribute('body', new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(T.DynamicDrawUsage));
  g.instanceCount = 0;
  return g;
}

export class HiddenBlades {
  private readonly mesh = new T.Mesh(batch(8), new T.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { worldDepth: { value: null as T.Texture | null }, span: { value: new T.Vector2() } },
    vertexShader: `
      uniform sampler2D worldDepth;
      uniform vec2 span;
      attribute vec4 body;
      varying vec2 p;
      void main() {
        p = position.xy;
        vec4 eye = viewMatrix * vec4(body.xyz,1.);
        vec4 clip = projectionMatrix * eye;
        vec2 at = clip.xy / clip.w;
        vec2 scale = vec2(projectionMatrix[0][0],projectionMatrix[1][1]) / clip.w;
        // A depth plane in front of his coat, not through his own chest.
        vec4 nearFace = projectionMatrix * (eye + vec4(0.,0.,.34*body.w,0.));
        float limit = .5 + .5 * nearFace.z / nearFace.w;
        int covered = 0;
        for (int j=-1; j<=1; j++) for (int i=-1; i<=1; i++) {
          vec2 uv = .5 + .5 * (at + vec2(float(i)*.115,float(j)*.205)*body.w*scale);
          if (texture2D(worldDepth,uv).r < limit) covered++;
        }
        vec2 mark = at + vec2(0.,.52*body.w*scale.y + span.y*.55);
        mark = clamp(mark, -1.+span, 1.-span);
        gl_Position = covered >= 5 ? vec4(mark + p*span,0.,1.) : vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      void main() {
        vec2 a=vec2(abs(p.x),p.y+.32), arm=vec2(.53,.68);
        float d=length(a-arm*clamp(dot(a,arm)/dot(arm,arm),0.,1.));
        float aa=max(.008,fwidth(d));
        vec3 ink=mix(vec3(.79,.032,.012),vec3(1.,.96,.83),smoothstep(.082-aa,.082+aa,d));
        ink=mix(ink,vec3(.023,.01,.009),smoothstep(.15-aa,.15+aa,d));
        gl_FragColor=vec4(ink,1.-smoothstep(.235-aa,.235+aa,d));
        #include <colorspace_fragment>
      }`,
  }));
  private readonly size = new T.Vector2();
  private readonly point = new T.Vector3();
  private camera?: T.Camera;
  private readonly add = (v: CharacterView) => {
    const p = this.point.copy(v.pos); p.y += 1.2; p.project(this.camera!);
    if (p.z < -1 || p.z >= 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return;
    const g = this.mesh.geometry;
    const h = v.height || 1.75;
    g.attributes.body.setXYZW(g.instanceCount++, v.pos.x, v.pos.y + h*.63, v.pos.z, h);
  };

  prepare(tells: OffscreenTells, camera: T.Camera, player: CharacterView | undefined, views: readonly CharacterView[]) {
    this.clear();
    if (!player || player.hp <= 0) return;
    if (views.length > this.mesh.geometry.attributes.body.count) {
      this.mesh.geometry.dispose(); this.mesh.geometry = batch(views.length * 2);
    }
    this.camera = camera;
    tells.blades(views, player.id, this.add);
  }

  draw(renderer: T.WebGLRenderer, depth: T.DepthTexture | null, camera: T.PerspectiveCamera) {
    const m = this.mesh;
    if (!m.geometry.instanceCount || !depth?.image.width || !depth.image.height) return;
    const { x, y } = renderer.getSize(this.size);
    if (!x || !y) return;
    const r = markSize(x,y);
    m.material.uniforms.span.value.set(2*r/x, 2*r/y);
    m.material.uniforms.worldDepth.value = depth;
    m.geometry.attributes.body.needsUpdate = true;
    m.frustumCulled = false;
    const auto = renderer.autoClear;
    try { renderer.autoClear = false; renderer.render(m, camera); }
    finally { renderer.autoClear = auto; m.material.uniforms.worldDepth.value = null; }
  }
  clear() { this.mesh.geometry.instanceCount = 0; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
