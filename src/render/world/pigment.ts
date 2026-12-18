import * as T from 'three';
import { panorama } from './sky';
import type { Backdrop, River, TerrainData } from '../../core/contract';
import { Rng } from '../../core/math';
import { brush, pigment, sheet, wash } from '../ink/brush';

/** Three registered channels: pooled ink, split-bristle scuffs and broken ripple lines. */
export function inkField(seed: number) {
  const r = new Rng(seed), pool = pigment(seed), c = sheet(512, 512), water = sheet(512, 512);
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
  water.fillStyle = '#808080'; water.fillRect(0, 0, 512, 512);
  for (let j = 0; j < 415; j++) {
    const x = r.range(5, 502), y = r.range(0, 512), end = Math.min(512, x + r.range(9, 81));
    brush(water, r, r.chance(.3) ? '#0b0b0b' : '#fff', x, y, end, y + 1, r.range(.65, 4), 0, r.range(-2, 2), r.range(.23, .98));
  }
  const image = c.getImageData(0, 0, 512, 512), lines = water.getImageData(0, 0, 512, 512).data;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const i = (x + y * 512) * 4;
    image.data[i] = 128 + 77 * pool(x, y);
    image.data[i + 2] = lines[i];
  }
  c.putImageData(image, 0, 0);
  const tex = new T.CanvasTexture(c.canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

const uniforms = (field: T.Texture, b: Backdrop) => ({
  ...T.UniformsUtils.clone(T.UniformsLib.fog), field: { value: field }, sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
});

/** Vertex pigment is the base wash. Up-facing surfaces catch paper; the steepest surfaces
 * receive a second, much drier pass. All samples are world-anchored, even on merged props. */
export function washMaterial(field: T.Texture, b: Backdrop, terrain = false) {
  return new T.ShaderMaterial({
    uniforms: uniforms(field, b), vertexColors: true, fog: true, defines: terrain ? { TERRAIN: 1 } : {},
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 p,n,tint;
      void main(){
        p=position; n=normal; tint=color;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 p,n,tint;
      uniform sampler2D field;
      uniform vec3 sun;
      #ifdef TERRAIN
        uniform sampler2D contactMap;
        uniform vec4 bounds;
        ${panorama}
      #endif
      void main(){
        vec3 N=normalize(n);
        vec3 weights=N*N; weights*=weights; weights/=dot(weights,vec3(1.));
        vec2 f=texture2D(field,p.zy*.104).rg*weights.x+texture2D(field,p.xz*.104).rg*weights.y+
               texture2D(field,p.xy*.104).rg*weights.z;
        float pool=texture2D(field,p.xz*.033+p.y*.014).r-.5;
        float grain=f.r-.5;
        float slope=1.-smoothstep(.54,.91,N.y);
        float light=dot(N,sun)+grain*.34;
        float band=.61+.21*smoothstep(-.22,-.12,light)+.18*smoothstep(.24,.35,light);
        vec3 col=tint;
        #ifdef TERRAIN
          col=mix(col,vec3(.18,.265,.34),slope);
          col=mix(col,vec3(.40,.49,.46),clamp(.24+pool+p.y*.009,0.,.76)*(1.-slope));
          col+=pool*.116+grain*.07;
          float shadow=texture2D(contactMap,(p.xz-bounds.xy)/bounds.zw+.002*grain).r;
          col*=shadow*shadow*.87+.13;
        #endif
        col*=band*(1.+grain*.39+pool*.33);
        col*=1.+(f.g-.5)*(.27+1.3*slope);
        col+=max(0.,f.g-.71)*slope*.88*smoothstep(.06,.23,tint.b);
        gl_FragColor=vec4(max(col,vec3(.005)),1.);
        #include <fog_fragment>
        #ifdef TERRAIN
          vec3 ray=p-cameraPosition;
          float farWash=smoothstep(.41,1.08,length(ray)*fogDensity+.16*slope+.116*grain);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,mountain(normalize(ray)),farWash);
        #endif
        #include <colorspace_fragment>
      }`,
  });
}

export function ground(data: TerrainData, material: T.Material) {
  const { cols, rows, heights, cellSize, paint } = data;
  const g = new T.PlaneGeometry(1, 1, cols - 1, rows - 1), a = g.attributes.position;
  const colors = new Float32Array(a.count * 3);
  const tones = ['#e9e2d2', '#c2cec0', '#8a9aa6', '#f7ecdd', '#d7c4ab'].map(c => new T.Color(c));
  for (let i = 0; i < a.count; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    a.setXYZ(i, data.originX + col * cellSize, heights[i], data.originZ + row * cellSize);
    const crease = col && row && col < cols - 1 && row < rows - 1 ?
      (heights[i - 1] + heights[i + 1] + heights[i - cols] + heights[i + cols] - 4 * heights[i]) / cellSize : 0;
    const k = 1 - Math.min(.41, Math.max(0, crease * .3));
    const tone = tones[paint?.[i] ?? 0] ?? tones[0];
    colors.set([tone.r * k, tone.g * k, tone.b * k], 3 * i);
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return new T.Mesh(g, material);
}

/** Continuous lateral/length coordinates keep strokes flowing through polyline joints. */
export function riverMesh(r: River, field: T.Texture, b: Backdrop) {
  const points: number[] = [], uv: number[] = [], index: number[] = [];
  let length = 0;
  for (let i = 0; i < r.points.length; i++) {
    const p = r.points[i], a = r.points[i - 1] ?? p, next = r.points[i + 1] ?? p;
    const dx = next.x - a.x, dz = next.y - a.y;
    const radius = r.widths[i] * .5 / (Math.hypot(dx, dz) || 1);
    length += Math.hypot(p.x - a.x, p.y - a.y);
    for (const side of [-1, 1]) {
      points.push(p.x - side * dz * radius, r.surfaceY[i], p.y + side * dx * radius);
      uv.push(side, length);
    }
    const j = i * 2;
    if (i) index.push(j - 2, j - 1, j, j, j - 1, j + 1);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); geo.setIndex(index);
  return new T.Mesh(geo, new T.ShaderMaterial({
    uniforms: { ...uniforms(field, b), time: { value: 0 }, flow: { value: r.flow } }, fog: true, side: T.DoubleSide,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 river;
      void main(){
        river=uv;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec2 river;
      uniform sampler2D field;
      uniform float time, flow;
      void main(){
        float s=river.y-time*flow;
        float turbulence=texture2D(field,vec2(river.x*.9,river.y*.085-time*.025)).r-.5;
        float x=river.x+.029*turbulence;
        float stria=texture2D(field,vec2(x*1.7,s*.039)).g-.5;
        float wave=texture2D(field,vec2(x*.63,s*.122)).b-.5;
        float channel=texture2D(field,vec2(s*.064,x*1.3)).b-.5;
        float bank=smoothstep(.54,.95,abs(x));
        vec3 col=mix(vec3(.18,.37,.58),vec3(.73,.86,.91),.35+turbulence+bank*.56);
        col+=wave*.68+stria*.21+channel*.94;
        float current=abs(x+.009*sin(s*1.7)+.063*turbulence);
        float line=sin(current*59.+channel*4.+turbulence*1.84);
        float loading=smoothstep(-.12,.23,turbulence+.61*wave+.53*stria);
        col+=smoothstep(.45,.63,current)*smoothstep(.5,.99,line)*.34*loading;
        col*=1.-.79*smoothstep(.53,.72,current)*smoothstep(.14,.98,-line)*loading;
        col*=1.-.68*smoothstep(.91,.96,abs(x));
        gl_FragColor=vec4(max(col,vec3(.02)),1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}
