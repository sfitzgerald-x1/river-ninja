import * as T from 'three';
import type { Decor, Level } from '../../core/contract';

// Original ink painting, embroidered standard, lamp and arms. Pixel rectangles
// exclude the gutters; the white swatch supplies untextured carved stone.
type Print = readonly [number, number, number, number];
const screen: Print = [8, 8, 1536, 576], silk: Print = [1568, 8, 224, 768];
const rack: Print = [8, 600, 352, 416], lamp: Print = [1816, 8, 216, 576];
const stone: Print = [576, 768, 0, 0];

/** One atlas and one depth-writing batch. Local origin is the foot of the
 * inside back wall. Both Ascent and Journey place the same 38 × 26 m hall. */
export function courtPanels() {
  const positions: number[] = [], uv: number[] = [], rgb: number[] = [], index: number[] = [];
  const white = new T.Color();
  const panel = (print: Print, x: number, y: number, z: number, w: number, h: number, yaw = 0, color = white) => {
    const [u, v, width, height] = print;
    const base = positions.length / 3;
    for (const j of [0, 1]) for (const i of [0, 1]) {
      const dx = (.5 - i) * w;
      positions.push(x + dx * Math.cos(yaw), y + (.5 - j) * h, z - dx * Math.sin(yaw));
      uv.push((u + i * width) / 2048, 1 - (v + j * height) / 1024);
      rgb.push(color.r, color.g, color.b);
    }
    index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  };
  panel(screen, 0, 4.04, -.051, 18.6, 6.97);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      panel(silk, side * (11.22 + 3.34 * i), 4.65 + i * .54, -.067, 2.33 - i * .7, 6.63 - i * 1.24);
      panel(silk, side * (7.12 + 6.4 * i), 4.41 + i * .42, -25.088, 2.17 - i * .48, 6.75 - i * .94);
    }
    // The racks are paintings of crossed yari and three sheathed swords,
    // not props sticking into the wall-run or the gaps between pillars.
    for (let i = 0; i < 4; i++) {
      const z = -3.71 - 5.6 * i;
      panel(silk, side * 17.939, 5.05, z, 1.76, 5.53, side * Math.PI / 2);
      if (i < 3) panel(rack, side * 17.939, 3.85, z - 2.8, 3.22, 3.81, side * Math.PI / 2);
    }
    // Cross the cut-paper shades to keep their silhouette when circling.
    // Even the tassel ends are five metres above the fight.
    for (let i = 0; i < 3; i++) for (const yaw of [0, Math.PI / 2]) {
      panel(lamp, side * 8.86, 6.8, -6 - 5 * i, 1.37, 3.6, yaw);
    }
  }

  // Broken shrine guardians carved on the OUTSIDE of the entrance wings.
  // Shallow stone relief, never a freestanding obstacle in the forecourt.
  const rock = new T.IcosahedronGeometry(1), verts = rock.attributes.position;
  const sun = new T.Vector3(.36, .85, -.38).normalize();
  const p = new T.Vector3(), normal = new T.Vector3(), tint = new T.Color();
  const axis = new T.Vector3(0, 0, 1), scale = new T.Vector3();
  for (const side of [-1, 1]) {
    const centre = side * 10.3;
    const chip = (x: number, y: number, depth: number, w: number, h: number, tone = '#89928c', tilt = 0) => {
      const light = tint.set(tone);
      scale.set(w, h, .034);
      for (let i = 0; i < verts.count; i++) {
        p.fromBufferAttribute(verts, i).multiply(scale);
        p.applyAxisAngle(axis, tilt);
        normal.fromBufferAttribute(rock.attributes.normal, i).applyAxisAngle(axis, tilt);
        const value = .48 + .85 * Math.max(0, normal.dot(sun));
        index.push(positions.length / 3);
        positions.push(centre + x + p.x, y + p.y, -25 - depth + p.z);
        // Project a different cracked stone wash across each whole carving.
        uv.push(((side < 0 ? 840 : 1100) - (x + p.x) * 74) / 2048,
          1 - (808 - (y + p.y - 3.65) * 76) / 1024);
        rgb.push(light.r * value, light.g * value, light.b * value);
      }
    };
    const slate = new T.Color('#495052');
    panel(stone, centre, 3.67, -25.038, 2.94, 4.75, 0, new T.Color('#313035'));
    for (const s of [-1, 1]) {
      panel(stone, centre+s*1.39, 3.72, -25.043, .038, 4.43, 0, new T.Color('#b98c48'));
      panel(stone, centre, 3.72+s*2.2, -25.046, 2.8, .05, 0, new T.Color('#b98c48'));
    }
    panel(stone, centre, 1.42, -25.097, 3.06, .34, 0, slate);
    panel(stone, centre, 1.6, -25.103, 3.12, .08, 0, new T.Color('#cacdc2'));
    chip(0, 2.98, .061, 1.27, 1.43, '#616e6b');
    for (const s of [-1, 1]) {
      if (side > 0 && s < 0) {
        chip(.57*s, 3.11, .09, .46, .47, '#858d81', .34);
      } else {
        chip(.66*s, 2.6, .09, .44, 1.03, '#a6a9a2', -.13*s);
        for (const toe of [-1, 0, 1]) chip(.74*s+.21*toe, 1.78, .115, .24, .21);
      }
      // One guardian has lost an ear, the other a chunk of mane.
      if (s < 0 || side > 0) chip(1.04*s, 5.21, .07, .31, .62, '#a4a79c', -.48*s);
      for (let i = 0; i < (side > 0 && s < 0 ? 2 : 4); i++) {
        chip(s*(1.1-.06*i), 4.78-i*.39, .078, .37, .43, i%2 ? '#626e6b' : '#808b83');
      }
    }
    chip(0, 4.45, .101, 1.13, 1.18, '#949e96');
    for (const s of [-1, 1]) {
      chip(.46*s, 4.56, .138, .33, .15, '#282624', s*.38);
      chip(.53*s, 4.84, .144, .57, .2, '#c6c8b9', s*.39);
      chip(.3*s, 4.05, .14, .48, .36, '#afb5a9');
    }
    chip(0, 4.25, .179, .34, .19, '#3c3e3c');
    chip(0, 3.61, .132, .62, .2, '#575e58');
    for (const s of [-1, 1]) {
      chip(.42*s, 3.75, .165, .095, .22, '#d9d3bc', -.24*s);
      chip(.57*s, 3.26, .122, .67, .13, '#9b4225', s*.29);
    }
    chip(0, 3.03, .139, .22, .25, '#d4a758');
  }
  rock.dispose();
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(index);
  return geometry;
}

/** One translucent draw for four soft fire washes and the embers. Depth
 * tested, no added lights, emitters or per-frame particle buffer uploads. */
export function brazierSparks(sites: readonly Decor[]) {
  const points: number[] = [], ids: number[] = [], index: number[] = [];
  for (const {pos, kind, tag} of sites) {
    if (kind !== 'campfire' || tag !== 'brazier') continue;
    for (let k = 0; k <= 18; k++) {
      const start = ids.length / 3;
      for (const y of [-1, 1]) for (const x of [-1, 1]) {
        points.push(pos.x, pos.y + .59, pos.z);
        ids.push(x, y, k);
      }
      index.push(start, start+1, start+2, start+2, start+1, start+3);
    }
  }
  if (!points.length) return;
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute('spark', new T.Float32BufferAttribute(ids, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  geometry.boundingSphere!.radius += 3;
  const material = new T.ShaderMaterial({
    uniforms: { time: { value: 0 } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `
      uniform float time;
      attribute vec3 spark;
      varying vec2 edge;
      varying float strength;
      void main() {
        float k=spark.z, phase=dot(position.xz,vec2(.87,.41))+k*2.4;
        vec3 p=position;
        edge=spark.xy;
        vec2 radius=vec2(1.7);
        strength=.28+.04*sin(phase+time*8.);
        if(k>0.) {
          float age=fract(time*(.52+.14*cos(phase))+.618*k);
          p.y+=age*2.1;
          p.xz+=vec2(sin(phase+age*6.),cos(phase+age*4.))*(.15+.48*age);
          radius=vec2(.026,.06)*(1.+.35*sin(phase));
          strength=sin(age*3.14159);
        }
        vec4 eye=viewMatrix*vec4(p,1.);
        strength*=smoothstep(.4,1.6,-eye.z);
        eye.xy+=edge*radius;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 edge;
      varying float strength;
      void main() {
        float f=max(0.,1.-dot(edge,edge));
        gl_FragColor=vec4(1.,.28,.042,strength*f*f*f);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Brazier glow and embers';
  mesh.renderOrder = 4;
  return mesh;
}

export function shogunCourt(level: Level) {
  const hall = level.solids.find(s => s.tag === 'temple-hall');
  if (!hall) return;
  const { min, max } = hall.box;
  const material = new T.MeshBasicMaterial({ vertexColors: true, alphaTest: .43, side: T.DoubleSide, toneMapped: false });
  const panels = new T.Mesh(courtPanels(), material);
  panels.name = 'Shogun court';
  // Like the other detail batches the culling sphere lives in world space.
  panels.geometry.translate((min.x+max.x)/2, min.y-8.6, max.z-1);
  panels.geometry.computeBoundingSphere();
  material.visible = false;
  const ready = new Promise<void>(resolve => {
    const url = new URL('./court.webp', import.meta.url);
    const atlas = new T.TextureLoader().load(url.href, () => { material.visible = true; resolve(); }, undefined, () => {
      console.warn('Shogun court atlas unavailable; leaving the hall undressed');
      resolve();
    });
    atlas.colorSpace = T.SRGBColorSpace;
    atlas.anisotropy = 4;
    material.map = atlas;
    material.addEventListener('dispose', () => atlas.dispose());
  });
  const sparks = brazierSparks(level.decor.filter(({pos}) =>
    pos.x > min.x && pos.x < max.x && pos.z > min.z && pos.z < max.z));
  return { panels, ready, sparks };
}
