import * as T from 'three';
import type { Brush, Joint, Ring } from './model';
import { breast, crest, ember, iron, laced, lacquer, rags } from './shogun';

// The rising edge of armourCracked starts the kneel. VFX emits its ink
// burst at frame 12 (60 Hz), when the first plates leave their sockets.
export const detach = 0.2;
const horn = 1,
  cheek = 2,
  gorget = 3,
  ribs = 4,
  shoulder = 5,
  hem = 6,
  loose = 7;

// Cut along the original indexed triangles, *after* normals and seams have
// been finished. Only the vertices straddling a fault need to be duplicated;
// both copies have identical UVs, normals and outlines until they separate.
export function scored(g: T.BufferGeometry, joints: readonly Joint[]) {
  const { position, swatch, uv } = g.attributes;
  const index = g.index!;
  const ids = new Uint8Array(position.count).fill(255);
  const copies: number[] = [],
    pieces: number[] = [];
  const shared = new Map<number, number>();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    const joint = joints[swatch.getX(a)],
      dye = swatch.getY(a);
    let id = 0;
    if (joint === 'hood' || joint === 'chest') {
      const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
      const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
      const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
      const u = (uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3;
      const v = (uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3;
      if (joint === 'hood') {
        if (dye === crest && x > 0 && v > 0.52 + 0.065 * Math.sin(14 * u)) id = horn;
        if (dye === lacquer && x > 0.16 && y < 0.16) id = cheek;
      } else if (dye === breast && z > 0.52 && Math.abs(x - 0.25 * y) < 0.31 + 0.12 * Math.sin(14 * y)) {
        id = y + 0.21 * x > 0.235 ? gorget : ribs;
      } else if ((dye === laced || dye === iron) && Math.abs(x) > 0.68 && Math.abs(z) < 0.72) {
        // Each shoulder is four independent swept lames. Retain most of
        // the right guard, and hang its gilt hem from the inboard end.
        if (dye === laced && y < 0.63 - 0.2 * (Math.abs(x) - 0.9)) id = x < 0 ? loose : hem;
        else if (dye === iron && x > 1.11 + 0.13 * Math.sin(9 * z)) id = shoulder;
        else if (dye === iron && x < -1.35 && y < 0.52) id = shoulder;
      }
    }
    for (let k = i; k < i + 3; k++) {
      const src = index.getX(k);
      if (ids[src] === 255) ids[src] = id;
      if (ids[src] === id) continue;
      const key = src * 8 + id;
      let dst = shared.get(key);
      if (dst === undefined) {
        dst = ids.length + copies.length;
        copies.push(src);
        pieces.push(id);
        shared.set(key, dst);
      }
      index.setX(k, dst);
    }
  }
  for (const [name, attr] of Object.entries(g.attributes)) {
    const n = attr.itemSize;
    const data = new Float32Array((attr.count + copies.length) * n);
    data.set(attr.array);
    copies.forEach((src, j) => data.set(attr.array.subarray(src * n, src * n + n), (attr.count + j) * n));
    g.setAttribute(name, new T.BufferAttribute(data, n));
  }
  g.setAttribute('shard', new T.Uint8BufferAttribute([...ids, ...pieces], 1));
  return g;
}

// Torn under-wrap, red-hot inner edges and a branching fault across the
// mask. These are in the original batch; no separate mesh to orphan on reset.
export function lining(b: Brush) {
  b.joint = 'chest';
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = s * (0.74 + 0.14 * i);
      const path: Ring[] = [];
      for (let j = 0; j <= 5; j++) {
        const t = j / 5;
        path.push([
          x + s * t * (0.19 + 0.18 * i),
          0.74 - t * (0.94 - 0.12 * i),
          0.5 + 0.16 * Math.cos(3 * t) - 0.13 * i,
          0.093 * (1 - t * t) + 0.003,
          0.025,
        ]);
      }
      b.loft(rags, path, 5, 0);
    }
  }
  const seam = (path: Ring[]) => b.loft(ember, path, 5, 0, [0, 0, 1]);
  seam([
    [-0.52, 0.71, 0.72, 0.003],
    [-0.06, 0.49, 0.844, 0.064],
    [0.22, 0.53, 0.83, 0.027],
    [-0.14, 0.23, 0.776, 0.057],
    [0.05, 0.19, 0.776, 0.043],
    [-0.34, -0.21, 0.628, 0.001],
  ]);
  seam([
    [0.09, 0.33, 0.812, 0.029],
    [0.37, 0.29, 0.749, 0.031],
    [0.46, 0.41, 0.737, 0.016],
    [0.75, 0.37, 0.592, 0.002],
  ]);
  seam([
    [-0.03, 0.24, 0.794, 0.022],
    [-0.38, 0.32, 0.759, 0.029],
    [-0.4, 0.25, 0.75, 0.023],
    [-0.71, 0.16, 0.596, 0.001],
  ]);
  b.joint = 'hood';
  seam([
    [0.46, 0.55, 0.586, 0.003],
    [0.32, 0.392, 0.646, 0.023],
    [0.4, 0.356, 0.591, 0.03],
    [0.128, 0.13, 0.684, 0.039],
    [0.21, 0.035, 0.695, 0.034],
    [0.061, -0.156, 0.63, 0.028],
    [0.118, -0.248, 0.571, 0.002],
  ]);
  seam([
    [0.16, 0.08, 0.69, 0.023],
    [0.332, 0.061, 0.58, 0.028],
    [0.448, -0.017, 0.47, 0.002],
  ]);
}

export const shatter = `
  float fly=max(0.,fractureTime-${detach});
  if(swatch.y==${ember}. || swatch.y==${rags}.) {
    if(fractureTime<=0.) {gl_Position=vec4(2.,2.,2.,1.);return;}
    if(swatch.y==${rags}.) {
      float tear=uv.y*uv.y*smoothstep(0.,.36,fly);
      p.x+=sign(position.x)*tear*(.073+.05*sin(omen.x*6.+position.x*13.));
      p.z+=tear*.087*cos(omen.x*5.+position.x*8.);
    }
  }
  if(shard>0. && fly>0.) {
    bool crest=shard==${horn}.;
    bool flank=shard>=${shoulder}.;
    bool tether=shard==${loose}.;
    float side=sign(position.x);
    vec3 center=crest?vec3(1.23,1.45,.44):flank?vec3(1.3*side,.64,0.):shard==${cheek}.?vec3(.26,.04,.54):vec3(0.,.3,.75);
    if(tether)center=vec3(-.86,.56,0.);
    vec3 pivot=(joint*vec4(center,1.)).xyz;
    float spin=tether?.71*smoothstep(0.,.33,fly)+.12*sin(fly*13.)*exp(-fly*2.)+.048*sin(omen.x*6.)*smoothstep(0.,1.,fly):
      (flank?side:shard==${ribs}.?-1.:1.)*fly*(6.+shard);
    mat2 turn=mat2(cos(spin),sin(spin),-sin(spin),cos(spin));
    p-=pivot;
    p.xy=turn*p.xy; norm.xy=turn*norm.xy;
    if(!tether) {
      float life=crest?.83:flank?.64:.55;
      if(fly>=life) {gl_Position=vec4(2.,2.,2.,1.);return;}
      p.yz=turn*p.yz; norm.yz=turn*norm.yz;
      float vx=flank?side*(shard==${hem}.?2.14:3.08):crest?2.42:shard==${gorget}.?-1.63:1.12;
      float vy=crest?2.39:shard==${hem}.?-.23:shard==${ribs}.?.15:1.45;
      p*=1.-smoothstep(life*.69,life,fly);
      pivot+=fly*vec3(vx,vy-6.1*fly,flank?.33:crest?.77:2.2);
    }
    p+=pivot;
  }
`;
