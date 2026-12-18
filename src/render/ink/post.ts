import * as T from 'three';
import type { PostProcessor } from '../../core/contract';
import { paperGrain } from './brush';

// Opposing tangent pairs reconstruct the two view-space normals at each crease directly
// from perspective depth. No second scene draw, override material, or alpha-card masks.
const composite = `
  uniform sampler2D pigment, depthMap, paper;
  uniform vec2 pixel, planes, span;
  varying vec2 st;
  float distanceAt(vec2 uv) {
    float z = texture2D(depthMap,uv).x;
    return planes.x*planes.y / (planes.y*(1.-z) + planes.x*z);
  }
  float crease(float l, float r, float mid, float width) {
    vec2 a = normalize(vec2(mid-l,width));
    vec2 b = normalize(vec2(r-mid,width));
    return 1.-dot(a,b);
  }
  void main() {
    vec4 fibre = texture2D(paper,gl_FragCoord.xy/512.);
    float grain = (fibre.r-.5)*fibre.a;
    float z = distanceAt(st);
    float fade = exp(-.00076*z*z);
    vec4 fibres = texture2D(paper,gl_FragCoord.xy/vec2(3340.,1620.));
    float pressure=clamp(.92+(fibres.r-.5)*fibres.a*36.+grain*16.,.03,1.4);
    vec2 radius = pixel * (1.+fade*.68) * (.56+.49*pressure);
    vec2 x=vec2(radius.x,0.), y=vec2(0.,radius.y);
    float l=distanceAt(st-x), r=distanceAt(st+x), b=distanceAt(st-y), t=distanceAt(st+y);
    vec2 width = z*radius*span;
    float edge = max(crease(l,r,z,width.x),crease(b,t,z,width.y));
    float gap = max(max(l,r),max(t,b))-z;
    float stroke = max(smoothstep(.19,.86,edge)*.61,smoothstep(.013,.08,gap/z));
    vec3 base = texture2D(pigment,st).rgb;
    vec3 bleed = (texture2D(pigment,st-x).rgb+texture2D(pigment,st+x).rgb+
      texture2D(pigment,st-y).rgb+texture2D(pigment,st+y).rgb)*.25;
    vec3 color = mix(base,bleed,clamp(.08+grain*2.,.02,.18));
    color = mix(color,vec3(.006,.008,.013),stroke*fade*min(.83,pressure*.59));
    vec2 corner = st-.5;
    color *= 1.-.21*dot(corner,corner);
    gl_FragColor = vec4(color,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += grain*.62;
  }`;

export class InkPost implements PostProcessor {
  private target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace, depthTexture: new T.DepthTexture(1, 1) });
  private paper = new T.CanvasTexture(paperGrain(1121));
  private screen = new T.Scene();
  // On Retina screens run the multi-tap composite at scene resolution. Only a
  // single bilinear, colour-managed blit runs at the full display resolution.
  private resolved?: T.WebGLRenderTarget;
  private blit = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ depthTest: false, depthWrite: false }));
  private camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new T.Mesh(this.blit.geometry, new T.ShaderMaterial({
    uniforms: {
      pigment: { value: this.target.texture }, depthMap: { value: this.target.depthTexture },
      paper: { value: this.paper }, pixel: { value: new T.Vector2() },
      planes: { value: new T.Vector2() }, span: { value: new T.Vector2() },
    },
    vertexShader: 'varying vec2 st; void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: composite, depthTest: false, depthWrite: false,
  }));

  constructor() {
    this.paper.wrapS = this.paper.wrapT = T.RepeatWrapping;
    this.screen.add(this.quad);
  }

  setSize(width: number, height: number, dpr: number) {
    const scale = Math.min(dpr, 1920 / width, 1080 / height);
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    this.target.setSize(w, h);
    if (scale < dpr) {
      this.resolved ??= new T.WebGLRenderTarget(w, h, { colorSpace: T.SRGBColorSpace, depthBuffer: false });
      this.resolved.setSize(w, h);
      this.blit.material.map = this.resolved.texture;
    } else {
      this.resolved?.dispose(); this.resolved = undefined;
      this.blit.material.map = null;
    }
    this.quad.material.uniforms.pixel.value.set(1 / w, 1 / h);
  }

  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, _time: number) {
    const u = this.quad.material.uniforms, matrix = camera.projectionMatrix.elements;
    u.planes.value.set(camera.near, camera.far);
    u.span.value.set(2 / matrix[0], 2 / matrix[5]);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      if (this.resolved) {
        renderer.setRenderTarget(this.resolved);
        renderer.render(this.screen, this.camera);
      }
    } finally {
      renderer.setRenderTarget(previous);
    }
    renderer.render(this.resolved ? this.blit : this.screen, this.camera);
  }

  dispose() {
    this.resolved?.dispose(); this.blit.material.dispose();
    this.target.dispose(); this.paper.dispose(); this.quad.geometry.dispose(); this.quad.material.dispose();
  }
}
