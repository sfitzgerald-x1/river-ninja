import * as T from 'three';
import type { Decor, Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { dab, sheet } from '../ink/brush';
import { panorama } from './sky';
import { bamboo, pine, tuft } from './trees';

// Premade strokes, not one draw per leaf. Each atlas square has a transparent gutter.
export function leafAtlas(seed: number) {
  const c = sheet(2048, 1024), ink = '#202126';
  for (let i = 0; i < 8; i++) {
    const r = new Rng(seed + i * 8191);
    c.save(); c.translate((i % 4 + .5) * 512, (Math.floor(i / 4) + 1) * 512 - 16);
    c.beginPath(); c.rect(-249, -487, 498, 496); c.clip();
    if (i <= 3) {
      c.scale(1.54, 2.03); c.translate(-36, 0);
      c.transform(1, 0, [0, .28, -.085, .19][i], 1, 0, 0);
      pine(c, r, ink, i === 3);
    }
    if (i === 4) { c.scale(2.06, 1.95); bamboo(c, r, ink); }
    if (i === 5 || i === 6) {
      c.scale(1, 1.65);
      for (let j = -2; j <= 2; j++) tuft(c, r, j * 39, 0, r.range(130, 195), j % 2 ? '#626856' : '#252c2e', i === 6);
    }
    if (i === 7) for (let k = 0; k < 214; k++) {
      const a = r.range(-.86, .86);
      dab(c, a * 191, r.range(-216, -90), r.range(19, 81), r.range(24, 63), '#fffbf6', (1 - a * a) * .11);
    }
    c.restore();
  }
  const atlas = new T.CanvasTexture(c.canvas);
  atlas.colorSpace = T.SRGBColorSpace;
  return atlas;
}

class Cards {
  private centers: number[] = [];
  private data: number[] = [];
  add(p: Vec3, variant: number, w: number, h: number, flip: boolean) {
    this.centers.push(p.x, p.y, p.z);
    this.data.push(flip ? -w : w, h, variant);
  }
  mesh(map: T.Texture, fog: boolean) {
    const g = new T.InstancedBufferGeometry(), plane = new T.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.attributes.position);
    g.setAttribute('centerAt', new T.InstancedBufferAttribute(new Float32Array(this.centers), 3));
    g.setAttribute('shape', new T.InstancedBufferAttribute(new Float32Array(this.data), 3));
    g.instanceCount = this.data.length / 3;
    const mesh = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), atlas: { value: map }, time: { value: 0 } },
      defines: fog ? { MIST: 1 } : {}, transparent: fog, depthWrite: !fog, fog: true,
      vertexShader: `
        #include <fog_pars_vertex>
        attribute vec3 centerAt,shape;
        uniform float time;
        varying vec2 st;
        varying vec3 delta;
        void main(){
          vec2 xy=position.xy+vec2(.5);
          st=(vec2(mod(shape.z,4.),1.-floor(shape.z*.25))+.004+.992*xy)/vec2(4.,2.);
          if(shape.x<0.)st.x=(2.*mod(shape.z,4.)+1.)*.25-st.x;
          float offset=position.x;
          if(shape.z<4.) offset+=sign(shape.x)*.108;
          float sway=sin(time*1.18+centerAt.x+centerAt.z*.3);
          #ifdef MIST
            offset+=sway*.055;
          #else
            offset+=sway*xy.y*xy.y*(shape.z<4.?.003:.034);
          #endif
          vec3 right=vec3(viewMatrix[0].x,0.,viewMatrix[2].x);
          vec3 p=centerAt+right*offset*abs(shape.x)+vec3(0.,(xy.y-.036)*shape.y,0.);
          delta=p-cameraPosition;
          vec4 mvPosition=modelViewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform sampler2D atlas, field;
        uniform vec3 sun;
        varying vec2 st;
        varying vec3 delta;
        ${panorama}
        void main(){
          vec4 leaf=texture2D(atlas,st);
          #ifdef MIST
            leaf.a*=.26*smoothstep(4.,16.,vFogDepth);
          #else
            if(leaf.a<.29) discard;
            float pool=texture2D(field,st*vec2(14.,7.)).r;
            leaf.rgb+=.21*pow(1.-leaf.a,2.)+.17*pow(pool,4.);
            leaf.a=1.;
          #endif
          gl_FragColor=leaf;
          #include <fog_fragment>
          float distant=smoothstep(.56,1.10,length(delta)*fogDensity);
          if(distant>0.) gl_FragColor.rgb=mix(gl_FragColor.rgb,mountain(normalize(delta))*(.56+.44*distant),distant);
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false;
    return mesh;
  }
}

export function grove(level: Level, atlas: T.Texture) {
  const leaves = new Cards(), mist = new Cards();
  function plant(d: Decor) {
    const s = d.scale, p = d.pos, r = new Rng(d.seed), flip = r.chance(.5);
    switch (d.kind) {
      case 'pine': case 'blossom': leaves.add(p, d.kind === 'pine' ? r.int(0, 2) : 3, 9.4 * s, 8.6 * s, flip); break;
      case 'bamboo': leaves.add(p, 4, 4.1 * s, 6.8 * s, flip); break;
      case 'grass': leaves.add(p, 5, 1.18 * s, .92 * s, flip); break;
      case 'reeds': leaves.add(p, 6, 1.5 * s, 1.48 * s, flip); break;
      case 'mist': mist.add(p, 7, 36 * s, 9 * s, flip); break;
    }
  }
  for (const d of level.decor) plant(d);
  for (const zone of level.zones) if (zone.kind === 'grass') {
    const { min, max } = zone.box, r = new Rng(zone.id);
    for (let x = min.x; x < max.x; x += .81) for (let z = min.z; z < max.z; z += .82) {
      leaves.add({ x: x + r.range(0, .55), y: min.y, z: z + r.range(0, .55) }, 5, 1.66, (max.y - min.y) * r.range(1.1, 1.63), r.chance(.5));
    }
  }
  return [leaves.mesh(atlas, false), mist.mesh(atlas, true)];
}
