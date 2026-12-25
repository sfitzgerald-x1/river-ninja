import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { gardenBelt } from './gardenBelt';

const seasons = ['summer','autumn','spring','winter'] as const;
const views = Array.from({length:16},(_,i) => i+9);
const seeds = [0,1,2,3,4,5,...views,42,121,2345,9999,-1];

// Orthographic view from +Z. Sample cell centres inside front-facing
// triangles, counting each cell only once even under several branches.
function coverage(g: ReturnType<typeof gardenBelt>) {
  const w=90, h=80, mask=new Uint8Array(w*h);
  const p=g.attributes.position, index=g.index!;
  const points=Array.from({length:p.count},(_,i) => ({
    x:(p.getX(i)+3)*w/6-.5, y:p.getY(i)*h/5.5-.5,
  }));
  for (let i=0; i<index.count; i+=3) {
    const a=points[index.getX(i)], b=points[index.getX(i+1)], c=points[index.getX(i+2)];
    if ((b.x-a.x)*(c.y-a.y)<=(b.y-a.y)*(c.x-a.x)) continue;
    const left=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x))), right=Math.min(w-1,Math.max(a.x,b.x,c.x));
    const bottom=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y))), top=Math.min(h-1,Math.max(a.y,b.y,c.y));
    for (let y=bottom; y<=top; y++) for (let x=left; x<=right; x++) {
      if ((b.x-a.x)*(y-a.y)>=(b.y-a.y)*(x-a.x) &&
          (c.x-b.x)*(y-b.y)>=(c.y-b.y)*(x-b.x) &&
          (a.x-c.x)*(y-c.y)>=(a.y-c.y)*(x-c.x)) mask[y*w+x]=1;
    }
  }
  return {area:mask.reduce((a,b)=>a+b,0)/mask.length,
    ground:mask.subarray(0,w).reduce((a,b)=>a+b,0)/w};
}

describe.each(seasons)('%s garden belt', season => {
  it('covers at least 85% of the full six metre bay up to 5.5 m', () => {
    const results = views.map(seed => coverage(gardenBelt(season,seed)));
    const areas = results.map(v=>v.area);
    results.forEach(({area,ground},i) => {
      expect(area,`seed ${views[i]}`).toBeGreaterThanOrEqual(.85);
      expect(ground,`ground at seed ${views[i]}`).toBeGreaterThanOrEqual(.9);
    });
    expect(areas.reduce((a,b)=>a+b)/areas.length).toBeGreaterThanOrEqual(.9);
  });
  it('repeats the same geometry and varies the silhouette with the seed', () => {
    const a = gardenBelt(season,42), b = gardenBelt(season,42);
    for (const name of ['position','color','normal']) {
      expect(a.attributes[name].array).toEqual(b.attributes[name].array);
    }
    expect(a.index!.array).toEqual(b.index!.array);
    const heights = seeds.map(seed => {
      const g = gardenBelt(season,seed);
      g.computeBoundingBox();
      return Math.round(g.boundingBox!.max.y*10);
    });
    expect(new Set(heights).size).toBeGreaterThan(4);
  });

  it('fits one indexed batch with finite RGB, unit normals and nondegenerate faces', () => {
    const costs = new Set<string>();
    for (const seed of seeds) {
      const g = gardenBelt(season,seed);
      const p = g.attributes.position, index = g.index!;
      expect(g.groups).toHaveLength(0);
      for (const attr of Object.values(g.attributes)) {
        expect(attr.array).toBeInstanceOf(Float32Array);
        expect(attr.itemSize).toBe(3);
        expect(attr.count).toBe(p.count);
        expect(attr.array.every(Number.isFinite)).toBe(true);
      }
      expect(index.array.every(i => i<p.count)).toBe(true);
      const triangles = index.count/3;
      expect(triangles).toBeGreaterThanOrEqual(1800);
      expect(triangles).toBeLessThanOrEqual(5500);
      const bytes = Object.values(g.attributes).reduce((n,a) => n+a.array.byteLength,index.array.byteLength);
      costs.add(`${triangles} tris, ${p.count} verts, ${bytes} bytes`);
      const a = new Vector3(), b = new Vector3(), c = new Vector3();
      let minArea = Infinity, error = 0;
      for (let i=0; i<index.count; i+=3) {
        a.fromBufferAttribute(p,index.getX(i));
        b.fromBufferAttribute(p,index.getX(i+1)).sub(a);
        c.fromBufferAttribute(p,index.getX(i+2)).sub(a);
        minArea = Math.min(minArea,b.cross(c).length());
      }
      for (let i=0; i<p.count; i++) {
        error = Math.max(error,Math.abs(a.fromBufferAttribute(g.attributes.normal,i).length()-1));
        if (p.getY(i)<-.12) expect(p.getZ(i)).toBeGreaterThan(2);
      }
      expect(minArea).toBeGreaterThan(0);
      expect(error).toBeLessThan(.00001);
      g.computeBoundingBox();
      const {min,max} = g.boundingBox!;
      expect(min.x).toBeGreaterThanOrEqual(-3);
      expect(max.x).toBeLessThanOrEqual(3);
      expect(min.y).toBeGreaterThanOrEqual(-.17);
      expect(max.y).toBeLessThanOrEqual(10);
      expect(min.z).toBeGreaterThanOrEqual(0);
      expect(max.z).toBeLessThanOrEqual(3.6);
    }
    expect([...costs].sort()).toEqual({
      summer: ['4278 tris, 4347 verts, 182160 bytes'],
      autumn: ['4054 tris, 3766 verts, 159900 bytes'],
      spring: ['4198 tris, 3874 verts, 164652 bytes'],
      winter: ['4156 tris, 3736 verts, 159432 bytes','4232 tris, 3872 verts, 164784 bytes'],
    }[season]);
  });

  it('layers the skirt, saplings and high canopy in depth with seasonal pigments', () => {
    for (const seed of seeds) {
      const {position:p,color:c} = gardenBelt(season,seed).attributes;
      const layers = [0,0,0], metres = new Set<number>();
      let pink=0, green=0, gold=0, red=0, russet=0, snow=0;
      for (let i=0; i<p.count; i++) {
        const y=p.getY(i), z=p.getZ(i);
        metres.add(Math.floor(y));
        if (y>=.6 && y<=1.5 && z>2.2) layers[0]++;
        if (y>=2 && y<=4 && z>1.3 && z<2.4) layers[1]++;
        if (y>=5 && y<=9 && z<1.9) layers[2]++;
        const r=c.getX(i), g=c.getY(i), b=c.getZ(i);
        if (r>.36 && r>g*1.35 && b>g && b>.13) pink++;
        if (g>.09 && g>r*1.2 && g>b) green++;
        if (r>.5 && g>.32 && g>b*4) gold++;
        if (r>.45 && g<.13 && r>b*5) red++;
        if (r>.14 && r<.4 && g<.07 && g>b*2) russet++;
        if (r>.55 && b>g && g>r) snow++;
      }
      expect(Math.min(...layers)).toBeGreaterThan(60);
      for (let m=0; m<=7; m++) expect(metres.has(m)).toBe(true);
      if (season==='autumn') expect(Math.min(gold,red,russet)).toBeGreaterThan(10);
      else expect(green).toBeGreaterThan(100);
      if (season==='spring') expect(pink).toBeGreaterThan(100);
      else expect(pink).toBe(0);
      if (season==='winter') expect(snow).toBeGreaterThan(50);
    }
  });
});
