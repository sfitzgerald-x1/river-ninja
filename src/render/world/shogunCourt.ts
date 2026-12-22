import * as T from 'three';
import type { Decor, Level } from '../../core/contract';

// Original ink painting, embroidered standard, lamp and arms. Pixel rectangles
// exclude the gutters. Two cracked-stone swatches sit below the painting.
type Print = readonly [number, number, number, number];
const screen: Print = [8, 8, 1536, 576], silk: Print = [1568, 8, 224, 768];
const rack: Print = [8, 600, 352, 416], lamp: Print = [1816, 8, 216, 576];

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
  // Eight hinged leaves, sharing a continuous landscape and alternately
  // catching the light. The folds stay within 7 cm of the back wall.
  const leaf = 18.6 / 8, fold = .044, shade = new T.Color(.86, .83, .78);
  for (let i = 0; i < 8; i++) {
    const [u, v, w, h] = screen;
    panel([u + i * w / 8, v, w / 8, h], (3.5 - i) * leaf, 4.04, -.045,
      Math.hypot(leaf, fold), 6.97, (i % 2 ? -1 : 1) * Math.atan2(fold, leaf), i % 2 ? shade : white);
  }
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

  // The pair flank the approach, beyond the 44 m forecourt's side walls.
  // Turn them towards the stair. Broken paws and ears lie on the
  // snow caps of the piers, not on the walkable floor or by the door.
  const rock = new T.IcosahedronGeometry(1), block = new T.BoxGeometry(2, 2, 2).toNonIndexed();
  const sun = new T.Vector3(.36, .85, -.38).normalize();
  const p = new T.Vector3(), normal = new T.Vector3(), tint = new T.Color();
  const scale = new T.Vector3(), rotation = new T.Euler(0, 0, 0, 'YXZ');
  const snow = '#e8f2fa', stone = '#abb3b0', slate = '#636f73', shadow = '#282831';
  for (const side of [-1, 1]) {
    const yaw = side * .86, cs = Math.cos(yaw), sn = Math.sin(yaw);
    const chip = (x: number, y: number, z: number, w: number, h: number, d: number,
                  tone = stone, tilt = 0, shape: T.BufferGeometry = rock) => {
      const light = tint.set(tone), { position, normal: normals } = shape.attributes;
      scale.set(w, h, d);
      rotation.set(0, yaw, tilt);
      for (let i = 0; i < position.count; i++) {
        normal.fromBufferAttribute(normals, i).divide(scale).normalize().applyEuler(rotation);
        p.fromBufferAttribute(position, i).multiply(scale).applyEuler(rotation);
        const value = .36 + .92 * Math.max(0, normal.dot(sun));
        index.push(positions.length / 3);
        positions.push(side * 25.35 + x * cs + z * sn + p.x, y + p.y, -28.4 + z * cs - x * sn + p.z);
        // Wrap the cracks over the cheeks and the sides of the plinth.
        uv.push(((side < 0 ? 840 : 1100) - (p.x + .48 * p.z) * 34) / 2048,
          1 - (808 - (y + p.y - 3.5) * 39) / 1024);
        rgb.push(light.r * value, light.g * value, light.b * value);
      }
    };
    chip(0, .86, 0, 1.79, 1.98, 1.91, slate, 0, block);
    chip(0, 2.93, 0, 1.95, .16, 2.13, shadow, 0, block);
    chip(0, 3.14, 0, 2.04, .13, 2.23, stone, 0, block);
    chip(0, 3.29, 0, 2.01, .045, 2.19, snow, 0, block);
    chip(0, 3.36, .05, 1.74, .12, 1.77, slate);
    chip(0, 4.35, .47, 1.34, 1.35, 1.45, slate);
    chip(0, 5.03, -.25, 1.22, 1.44, 1.14);
    for (const s of [-1, 1]) {
      chip(1.03*s, 3.99, .62, .68, .88, .99, stone, .23*s);
      chip(.77*s, 4.34, -.65, .49, 1.15, .55, stone, .16*s);
      if (side > 0 && s < 0) continue;
      for (const toe of [-1, 0, 1]) chip(.86*s+.24*toe, 3.58, -1.13, .23, .26, .48);
      chip(.58*s, 5.28, -1.01, .71, .13, .2, '#a2391f', s*.29);
    }
    chip(0, 5.08, -1.17, .25, .26, .21, '#e1ac5d');
    chip(.1, 4.78, 1.26, .64, .77, .57, slate, .59);
    chip(-.16, 5.3, 1.46, .39, .61, .45, stone, -.76);
    chip(0, 6.19, -.38, 1.26, 1.23, 1.22);
    for (const s of [-1, 1]) {
      if (s === side) chip(1.02*s, 6.97, -.35, .34, .73, .45, stone, -.45*s);
      for (let i = 0; i < (s === side ? 4 : 2); i++) {
        chip(s*(1.14-.05*i), 6.56-i*.39, -.46, .43, .48, .62, i%2 ? slate : '#889596');
      }
      chip(.47*s, 6.29, -1.38, .32, .17, .2, shadow, s*.38);
      chip(.53*s, 6.58, -1.31, .59, .2, .28, '#ced1c5', s*.39);
      chip(.3*s, 5.87, -1.56, .49, .36, .5, '#bac1b7');
      chip(.42*s, 5.63, -1.78, .088, .21, .12, '#fff8d5', -.24*s);
    }
    chip(0, 6.13, -1.94, .34, .19, .23, shadow);
    chip(0, 5.49, -1.38, .64, .19, .5, slate);
    chip(0, 7.16, -.42, .91, .23, .91, snow, -.11*side);
    chip(-1.56*side, 3.56, -1.55, .32, .29, .42, slate, .75);
    chip(-1.29*side, 3.47, -1.91, .25, .18, .16);
  }
  rock.dispose(); block.dispose();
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
  geometry.boundingSphere!.radius += 3.3;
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
        vec2 radius=vec2(2.25);
        strength=.39+.06*sin(phase+time*8.);
        if(k>0.) {
          float age=fract(time*(.52+.14*cos(phase))+.618*k);
          p.y+=age*2.72;
          p.xz+=vec2(sin(phase+age*6.),cos(phase+age*4.))*(.15+.48*age);
          radius=vec2(.045,.098)*(1.+.35*sin(phase));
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
