import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';

import type { Card } from './entranceWind';

export function summerWind(point: Vec3, solids: readonly Solid[], card: Card): void {
  const random = new Rng(245), range = (a: number,b: number) => random.range(a,b);
  const greens = [0x24552d, 0x81b633, 0x476d18, 0xb6d950];
  // The actual lifted cylinders have staggered centres and different radii.
  solids.filter(s => s.tag === 'summer-tower').sort((a,b) => b.box.max.y-a.box.max.y).forEach(({box:{min,max}}, tier) => {
    const cx = (min.x+max.x)/2, cz = (min.z+max.z)/2, radius = (max.x-min.x)/2;
    // Keep the shader's fade running through the wide shot, ending at cue + 1s.
    const delay = .12*tier;
    for (let i=0; i<180; i++) {
      const angle = (i + random.next()) * 2*Math.PI/180, dx = Math.cos(angle), dz = Math.sin(angle);
      const x = cx + dx*(radius+.06), z = cz + dz*(radius+.06);
      const leaf = i%3 !== 0, size = leaf ? range(.38,.74) : range(1.2,2.1), speed = range(3.5,8.5);
      const nearBlade = (x-point.x)**2 + (z-point.z)**2 < 1.8;
      card(leaf ? 0 : 1, x,max.y+.04,z, delay, dx*speed,nearBlade ? -1.6 : range(-1.3,0),dz*speed,
        1-delay, leaf ? greens[i%4] : 0xe1d2b5, leaf ? 1 : .62,
        size*(leaf ? .7 : 1),size*(leaf ? 1 : .57),range(-3,3));
    }
  });
}

// Three tracks, two triangles per track in each progressive segment.
export const summerStride = 18;

/** Three tapered brush tracks, sharing one sweep: ink body, paper edge and a loose wake. */
export function summerArc(point: Vec3): T.Mesh<T.BufferGeometry,T.MeshBasicMaterial> {
  const pos: number[] = [], rgb: number[] = [], indices: number[] = [];
  const offsets = [0,.28,.43];
  for (let i=0; i<=80; i++) {
    const u = i/80, a = (u-.5)*3.15, pressure = Math.sin(Math.PI*u);
    for (let j=0; j<3; j++) {
      const k = pos.length/3, shade = j ? .96 : .009;
      for (const edge of [-1,1]) {
        const radius = 2.35 + pressure*(offsets[j] + edge*(j ? .04 : .24));
        pos.push(Math.sin(a)*radius, .42*Math.sin(a)-.24*pressure+edge*pressure*(j ? .03 : .14), (Math.cos(a)-.45)*radius);
        rgb.push(shade,shade,shade);
      }
      if (i) indices.push(k-6,k-5,k,k,k-5,k+1);
    }
  }
  const g = new T.BufferGeometry(); g.setIndex(indices);
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3)); g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  const m = new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,depthWrite:false}));
  m.position.copy(point); m.rotation.y = Math.atan2(-57.4,18.1);
  return m;
}
