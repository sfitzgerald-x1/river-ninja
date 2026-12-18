import * as T from 'three';
import { riverGeometry } from './river';
import { inkUniforms, inkWash } from '../ink/material';
import type { Backdrop, River } from '../../core/contract';
import { Rng } from '../../core/math';
import { brush, pigment, sheet, wash } from '../ink/brush';

/** Two registered channels: pooled ink and split-bristle scuffs. */
export function inkField(seed: number) {
  const r = new Rng(seed), pool = pigment(seed), c = sheet(512, 512);
  c.fillStyle = '#808080'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 98; i++) {
    const x = r.range(0, 512), y = r.range(0, 512), size = r.range(16, 128);
    const lean = r.range(-0.85, -0.09) * size, w = r.range(5, 33);
    const seed = r.int(1, 999999);
    for (const dx of [0, x < 220 ? 512 : -512]) for (const dy of [0, y < 220 ? 512 : -512]) {
      const q = new Rng(seed);
      c.save(); c.translate(x + dx, y + dy);
      wash(c, q, q.chance(.5) ? '#000' : '#fff', [[0, 0], [w, 4], [lean + w * .4, size], [lean, size]], 5, .28);
      for (let j = 0; j < 9; j++) {
        const d = q.range(-w * .25, w * .43), t = q.range(0, .45), end = t + q.range(.04, .49);
        brush(c, q, d < 0 ? '#000' : '#fff', lean * t + d, size * t, lean * end + d, size * end,
          q.range(.45, 4.5), 0, q.range(-1, 1), q.range(.25, .89));
      }
      c.restore();
    }
  }
  const image = c.getImageData(0, 0, 512, 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (x + y * 512) * 4;
    image.data[i] = 128 + 77 * pool(x, y);
  }
  c.putImageData(image, 0, 0);
  const tex = new T.CanvasTexture(c.canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

const uniforms = (field: T.Texture, b: Backdrop) => ({
  ...T.UniformsUtils.merge([T.UniformsLib.fog, T.UniformsLib.lights]), field: { value: field }, sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
});

// The same directional PCF map grounds the river, walkable solids and heightfield.
const shadowVertex = `
  #include <common>
  #include <shadowmap_pars_vertex>`;
const cast = `
  vec4 worldPosition = modelMatrix*vec4(position,1.);
  vec3 transformedNormal = normalMatrix*normal;
  #include <shadowmap_vertex>`;
const shadowFragment = `
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  uniform bool receiveShadow;
  #include <shadowmask_pars_fragment>
  vec3 shadowTint() {
    float strength=(1.-getShadowMask())*(1.-smoothstep(21.,32.,distance(cameraPosition,p)));
    return mix(vec3(1.),vec3(.41,.52,.68),strength);
  }`;

/** Vertex pigment is the base wash. Up-facing surfaces catch paper; the steepest surfaces
 * receive a second, much drier pass. All samples are world-anchored, even on merged props. */
export function washMaterial(field: T.Texture, b: Backdrop, terrain = false) {
  const material = new T.ShaderMaterial({
    uniforms: uniforms(field, b), vertexColors: true, lights: true, fog: true, defines: terrain ? { TERRAIN: 1 } : {},
    vertexShader: `
      #include <fog_pars_vertex>
      ${shadowVertex}
      varying vec3 p,n,tint;
      void main(){
        p=position; n=normal; tint=color;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
        ${cast}
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 p,n,tint;
      uniform sampler2D field;
      uniform vec3 sun;
      ${shadowFragment}
      ${inkWash}
      #ifdef TERRAIN
        uniform sampler2D contactMap;
        uniform vec4 bounds;
      #endif
      void main(){
        #ifdef TERRAIN
          vec3 N=normalize(n);
        #else
          // Face normals from world derivatives let neighbouring facets share vertices.
          vec3 N=normalize(cross(dFdx(p),dFdy(p)));
        #endif
        vec3 weights=N*N; weights*=weights; weights/=dot(weights,vec3(1.));
        vec2 f=texture2D(field,p.zy*.104).rg*weights.x+texture2D(field,p.xz*.104).rg*weights.y+
               texture2D(field,p.xy*.104).rg*weights.z;
        float pool=texture2D(field,p.xz*.033+p.y*.014).r-.5;
        float grain=f.r-.5;
        float slope=1.-smoothstep(.54,.91,N.y);
        float light=dot(N,sun)+grain*.34;
        float facing=abs(dot(N,normalize(cameraPosition-p)));
        vec3 col=tint;
        #ifdef TERRAIN
          col=mix(col,vec3(.18,.265,.34),slope);
          col=mix(col,vec3(.21,.29,.226),clamp(.24+pool+p.y*.006,0.,.66)*(1.-slope));
          col+=pool*.116+grain*.07;
          float contact=texture2D(contactMap,(p.xz-bounds.xy)/bounds.zw+.002*grain).r;
          col*=contact*contact*.63+.37;
        #endif
        vec3 shadow=shadowTint();
        float level=clamp(.67+light*.56-(1.-shadow.g)*.73,0.,1.);
        #ifdef TERRAIN
          vec3 paperInk=loadInk(p*.155,col,col*vec3(.52,.60,.74),level,(1.-facing)*slope);
        #else
          float grey=dot(col,vec3(.27,.63,.10));
          if(col.r < col.g*3. || col.r < .18) col=mix(vec3(grey)*vec3(.94,.98,1.),col,.21);
          vec3 paperInk=loadInk(p*.32,col,col*vec3(.27,.34,.42),level,1.-facing);
          float streak=texture2D(field,p.xy*vec2(.64,.069)+p.zy*vec2(.6,.012)).g;
          paperInk*=1.-.89*smoothstep(.06,.25,.5-streak+.34*pool)*slope;
        #endif
        col=paperInk*(1.+grain*.5+pool*.36);
        col*=1.+(f.g-.5)*(.14+.92*slope);
        col+=max(0.,f.g-.71)*slope*.48*smoothstep(.06,.23,tint.b);
        gl_FragColor=vec4(max(col*mix(vec3(1.),shadow,.71),vec3(.004)),1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  });
  Object.assign(material.uniforms, inkUniforms(material, terrain ? .71 : 1.07));
  return material;
}

export { ground } from './ground';

/** Continuous lateral/length coordinates keep strokes flowing through polyline joints. */
export function riverMesh(r: River, field: T.Texture, b: Backdrop) {
  const geo = riverGeometry(r);
  return new T.Mesh(geo, new T.ShaderMaterial({
    uniforms: { ...uniforms(field, b), time: { value: 0 }, flow: { value: r.flow } }, fog: true, lights: true, side: T.DoubleSide,
    vertexShader: `
      #include <fog_pars_vertex>
      ${shadowVertex}
      varying vec2 river;
      varying vec3 p;
      void main(){
        river=uv; p=position;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
        ${cast}
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec2 river;
      varying vec3 p;
      ${shadowFragment}
      uniform sampler2D field;
      uniform float time, flow;
      // A broad translucent wash, a loaded edge and one stray bristle. Travel
      // downstream, but let the brush lift independently on each strand.
      float current(float center, float width, float phase, float period, float drift) {
        float s=river.y-time*flow*drift;
        float wave=s*.57+phase;
        float pulse=sin(s*6.283/period+phase)+.48*sin(wave*.69-phase);
        float load=smoothstep(-.18,1.29,pulse);
        float d=river.x-center+.134*sin(wave*.74)+.046*sin(wave*1.86)+.02*sin(s*1.73+phase);
        float aa=max(.001,fwidth(d)*.55), tip=width*load;
        float wash=1.-smoothstep(0.,tip*6.+aa,abs(d+1.8*tip));
        float edge=1.-smoothstep(.1*tip,tip+aa,abs(d));
        float hair=1.-smoothstep(0.,.27*tip+aa,abs(d-tip*(1.9+.71*sin(wave))));
        return load*(.26*wash+.64*edge+.4*hair);
      }
      void main(){
        float x=river.x, s=river.y-time*flow;
        float tooth=texture2D(field,vec2(x*.89,s*.073)).r-.5;
        float bloom=texture2D(field,vec2(x*.16,river.y*.012)+.07*tooth).r;
        float pools=smoothstep(.47,.7,bloom+.28*tooth+.068*sin(river.y*.66+x*3.));
        vec3 col=mix(vec3(.82,.88,.89),vec3(.28,.47,.61),.6*pools+.17*abs(x)+.18*tooth);
        float ink=current(-.69,.018,.29,7.4,.74)+current(-.37,.029,3.7,10.1,1.06)
          +current(.04,.013,1.57,5.6,1.24)+current(.32,.033,5.36,9.3,.93)+current(.65,.021,2.46,6.5,.81);
        // Bank eddies stay in place while the tips curl around them.
        float bend=river.y+step(0.,x)*3.7;
        vec2 q=vec2((abs(x)-.82)*6.,(fract(bend/8.3)-.5)*3.6);
        float r=length(q)+.15*tooth;
        float arc=.5+.5*sin(atan(q.y,q.x+.0001)+r*4.-time*.94);
        float eddy=(1.-smoothstep(.015,.067+fwidth(r),abs(r-.79)))*arc;
        ink+=.61*eddy+.22*(1.-smoothstep(0.,.58,r));
        ink+=.53*(1.-smoothstep(0.,.012+fwidth(x),abs(abs(x)-.966+.038*tooth)));
        col=mix(col,vec3(.03,.09,.15),clamp(ink,0.,.9));
        gl_FragColor=vec4(max(col*shadowTint(),vec3(.02)),1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}
