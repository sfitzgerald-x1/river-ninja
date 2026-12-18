import * as T from 'three';
import type { PostProcessor } from '../../core/contract';
import { paperGrain } from './brush';
import { GHOST_LAYER, sceneSight } from './sight';

// Opposing tangent pairs reconstruct the two view-space normals at each crease directly
// from perspective depth. No second scene draw, override material, or alpha-card masks.
const composite = `
  uniform sampler2D pigment, depthMap, paper, ghost, ghostDepth;
  uniform bool hasGhost;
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
    float fade = exp(-.00032*z*z);
    vec4 fibres = texture2D(paper,gl_FragCoord.xy/vec2(3340.,1620.));
    float pressure=clamp(1.16+(fibres.r-.5)*fibres.a*51.+grain*15.,.02,1.58);
    vec2 radius = pixel * (1.+fade*1.93) * (.31+.62*pressure);
    vec2 x=vec2(radius.x,0.), y=vec2(0.,radius.y);
    float l=distanceAt(st-x), r=distanceAt(st+x), b=distanceAt(st-y), t=distanceAt(st+y);
    vec2 width = z*radius*span;
    float edge = max(crease(l,r,z,width.x),crease(b,t,z,width.y));
    // Reciprocal depth is affine across a projected plane. Subtract the
    // opposing slope so grazing views of flat water don't turn into speckle.
    float gap=max(2.-z/l-z/r,2.-z/b-z/t);
    float stroke = max(smoothstep(.24,.91,edge)*.70,smoothstep(.012,.079,gap));
    // Pull the nib onto the lighter side too, but keep its depth on the near
    // silhouette. Otherwise a dark roof against the sky has no visible margin.
    float front=min(min(l,r),min(t,b));
    float rim=smoothstep(.09,.38,(z-front)/z)*exp(-.00053*front*front);
    vec4 mid=texture2D(pigment,st);
    vec4 left=texture2D(pigment,st-x), right=texture2D(pigment,st+x);
    vec4 down=texture2D(pigment,st-y), up=texture2D(pigment,st+y);
    vec3 base=mid.rgb;
    vec3 bleed=(left.rgb+right.rgb+down.rgb+up.rgb)*.25;
    float wet=clamp(.14+grain*3.+.067*pressure,.04,.32);
    vec3 color=mix(base,bleed,wet);
    color=mix(color,min(bleed,base),stroke*wet);
    float line=max(stroke*fade,rim*.72)*min(.99,pressure*.94);
    // Don't encircle each pale blossom with the full black silhouette nib.
    // Dark vermilion (scarf, enemy tunics and gates) retains its contour.
    float blush = smoothstep(.33,.57,base.r)*smoothstep(.055,.15,base.g)*smoothstep(.12,.28,base.r-base.g);
    line*=1.-.94*blush*smoothstep(.55,.81,base.b/max(.001,base.g));
    // Hot orange, but not the scarf's deep red. Preserve pigment on leaf-sized marks.
    float autumn=smoothstep(.26,.59,base.r)*smoothstep(.036,.095,base.g)*
      (1.-smoothstep(.16,.41,base.b))*smoothstep(.22,.49,base.r-base.g);
    line*=1.-.75*autumn;
    // The opaque wash stores nib pressure in alpha (normally 1). Use the
    // foremost tap on both sides of a silhouette: a character in front of
    // a chipped rock still gets its full outline. Reuse the bleed samples.
    float nib=z<=front ? mid.a : front==l ? left.a : front==r ? right.a : front==b ? down.a : up.a;
    line*=nib;
    color=mix(color,vec3(.001,.002,.003),line);
    float haze=smoothstep(29.,165.,z)*(1.-smoothstep(.84,1.,z/planes.y));
    color=mix(color,vec3(.93,.91,.86),haze*(.19+grain*.9));
    vec2 corner = st-.5;
    color *= 1.-.21*dot(corner,corner);
    // Apply pressure and paper in linear light on both direct and upscaled
    // paths. Scale grain with luminance so black silhouettes retain their ink.
    float pressureFade=1.-.56*line;
    color*=pressureFade*pressureFade;
    color+=grain*1.9*sqrt(max(color,vec3(.0001)));
    // Blend one nearest surface, never a stack of alpha cards. The original
    // scene depth (including the scarf and enemy) remains untouched.
    if(hasGhost) {
      float g=texture2D(ghostDepth,st).x;
      if(g<texture2D(depthMap,st).x) {
        vec4 wash=texture2D(ghost,st);
        vec2 dx=vec2(pixel.x,0.),dy=vec2(0.,pixel.y);
        float back=max(max(texture2D(ghostDepth,st+dx).x,texture2D(ghostDepth,st-dx).x),
                       max(texture2D(ghostDepth,st+dy).x,texture2D(ghostDepth,st-dy).x));
        float contour=smoothstep(.03,.09,(back-g)/max(.00001,1.-g));
        color=mix(color,mix(wash.rgb,vec3(.003),contour),wash.a);
      }
    }
    gl_FragColor = vec4(max(color,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`;

export class InkPost implements PostProcessor {
  private target = new T.WebGLRenderTarget(1, 1, { colorSpace: T.SRGBColorSpace, depthTexture: new T.DepthTexture(1, 1) });
  private ghost = new T.WebGLRenderTarget(1, 1, { colorSpace:T.SRGBColorSpace, depthTexture:new T.DepthTexture(1,1) });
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
      ghost:{ value:this.ghost.texture }, ghostDepth:{ value:this.ghost.depthTexture }, hasGhost:{ value:false },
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
    this.ghost.setSize(w,h);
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
    const sight=sceneSight.get(scene);
    const layers=camera.layers.mask, shadows=renderer.shadowMap.autoUpdate;
    u.hasGhost.value=!!sight?.active;
    try {
      if(sight?.active) sight.pass.value=1;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      if(sight?.active) {
        sight.pass.value=2;
        camera.layers.set(GHOST_LAYER);
        renderer.shadowMap.autoUpdate=false;
        renderer.setRenderTarget(this.ghost);
        renderer.render(scene,camera);
      }
      if (this.resolved) {
        renderer.setRenderTarget(this.resolved);
        renderer.render(this.screen, this.camera);
      }
    } finally {
      if(sight) sight.pass.value=0;
      renderer.shadowMap.autoUpdate=shadows;
      camera.layers.mask=layers;
      renderer.setRenderTarget(previous);
    }
    renderer.render(this.resolved ? this.blit : this.screen, this.camera);
  }

  dispose() {
    this.resolved?.dispose(); this.blit.material.dispose();
    this.ghost.dispose(); this.target.dispose(); this.paper.dispose(); this.quad.geometry.dispose(); this.quad.material.dispose();
  }
}
