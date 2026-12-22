import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { trail } from './paths';

// Fit a flat card to the grade under its entire footprint, not a normal
// averaged across a whole grid cell. Reject sharp breaks at the banks.
function fit(ground: Heightfield, x: number, z: number, r: number, y: number, tread = false) {
  const dx = tread ? 0 : (ground.height(x + r, z) - ground.height(x - r, z)) / (2 * r);
  const dz = tread ? 0 : (ground.height(x, z + r) - ground.height(x, z - r)) / (2 * r);
  const { originX, originZ, cellSize } = ground.data;
  // The fit error on each bilinear patch is extremal at a corner. The
  // rendered triangles can deviate by a further |twist| / 4 (ground.ts).
  // Reserve both errors inside a 1 cm lift, even across grid lines.
  const col = Math.floor((x - r - originX) / cellSize), row = Math.floor((z - r - originZ) / cellSize);
  for (let i = col; originX + i * cellSize < x + r; i++) {
    for (let j = row; originZ + j * cellSize < z + r; j++) {
      const twist = ground.vertex(i, j) - ground.vertex(i + 1, j) - ground.vertex(i, j + 1) + ground.vertex(i + 1, j + 1);
      const allowance = .009 - Math.abs(twist) / 4;
      if (!tread && allowance < 0) return;
      const left = originX + i * cellSize, near = originZ + j * cellSize;
      for (const u of [Math.max(left, x - r), Math.min(left + cellSize, x + r)]) {
        for (const v of [Math.max(near, z - r), Math.min(near + cellSize, z + r)]) {
          // A tread supports the card above lower soil, but rising terrain
          // must clear the entire flat footprint, including cell boundaries.
          const rise = ground.height(u, v) - y - dx * (u - x) - dz * (v - z);
          if ((tread ? rise : Math.abs(rise)) > allowance) return;
        }
      }
    }
  }
  return { x: -dx, y: 1, z: -dz };
}

/** Short drifts where the flowering wood meets the trail. Use the same
 * conforming cards and wind slots as the gate walk, with no second draw. */
export function cherryDrifts(level:Level,ground:Heightfield) {
  const clusters:{pos:Vec3;buf:Float32Array}[]=[];
  const road=level.paths?.find(p=>p.id==='sakura-maze');
  if(!road || !level.decor.some(d=>d.kind==='blossom' && d.tag===road.id)) return clusters;
  const path=trail(road),rng=new Rng(6457),m=new T.Matrix4();
  let run=0;
  for(let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i],len=a.distanceTo(b);
    if(!len) continue;
    run+=len;
    const dx=(b.x-a.x)/len,dz=(b.z-a.z)/len,buf:number[]=[];
    const gust=Math.sin(.91*run+.83*Math.sin(.56*run));
    for(let j=rng.next();j<len*(32+29*gust);j++) {
      const side=rng.chance(.5+.35*Math.sin(.41*run))?1:-1;
      const along=rng.range(0,len),across=side*(road.width*.5+.19*gust+.67*(rng.next()-rng.next()));
      const x=a.x+dx*along+dz*across,z=a.z+dz*along-dx*across;
      const y=ground.height(x,z),r=rng.range(.038,.081),n=fit(ground,x,z,r,y);
      if(!n || Math.hypot(n.x,n.z)>.6) continue;
      m.set(r,rng.next(),rng.range(.33,.95),x, 0,n.x,n.y,y+.01, n.z,0,0,z, 1,0,1,1);
      buf.push(...m.elements);
    }
    if(buf.length) clusters.push({pos:{x:a.x,y:ground.height(a.x,a.z),z:a.z},buf:new Float32Array(buf)});
  }
  return clusters;
}
/** Reject the full swept footprint, not just the landing point. The wind
 * shader drifts from -2.6 m in X to zero, with .57/.64 m of flutter.
 * Test the interval on each deck axis once, before uploading the cards. */
export function bridgeWindGap(level: Level) {
  const deck = level.paths?.find(p => p.id === 'stream-bridge' && p.surface === 'boards' && p.leg === 3);
  // The original plank bridge has the very same path. Only the new
  // crossing has dressed sills; keep the old wind and litter intact.
  if (!deck || deck.points.length !== 2 || !level.solids.some(s => s.leg === 3 && s.tag === 'bridge-sill')) return;
  const [a, b] = deck.points, length = Math.hypot(b.x - a.x, b.z - a.z);
  const dx = (b.x - a.x) / length, dz = (b.z - a.z) / length;
  const sill = 1;
  return (card: number[]) => {
    const air = card[1] > 0, r = card[0] * 1.1;
    const x = card[12] - a.x - (air ? 1.3 : 0), z = card[14] - a.z;
    const rx = air ? 1.3 + .57 : 0, rz = air ? .64 : 0;
    return Math.abs(x * dx + z * dz - length / 2) <= length / 2 + sill + r + rx * Math.abs(dx) + rz * Math.abs(dz) &&
      Math.abs(x * dz - z * dx) <= deck.width / 2 + r + rx * Math.abs(dz) + rz * Math.abs(dx);
  };
}

/** Local wind and windrows share the prewarmed maple-wind instance buffer. */
export function gateLeaves(level: Level, ground: Heightfield, overDeck = bridgeWindGap(level)) {
  const clusters: { pos: Vec3; buf: Float32Array }[] = [];
  const road = level.paths?.find(p => p.id === 'thousand-gates-paving');
  if (!road || !level.decor.some(d => d.kind === 'torii' && d.tag === 'tunnel')) return clusters;
  const rng = new Rng(7539), matrix = new T.Matrix4(), up = T.Object3D.DEFAULT_UP;
  const bridges = level.solids.filter(s => s.leg === 3 && (s.tag === 'bridge' || s.tag === 'bridge-slice'));
  const add = (buf: number[], x: number, z: number, air = false, step?: number) => {
    const needle = rng.chance(air ? .15 : .08);
    const radius = needle ? rng.range(.06, .10) : rng.range(.065, air ? .137 : .125);
    const y = step ?? ground.height(x, z);
    const n = air || step !== undefined ? up : fit(ground, x, z, radius, y);
    if (!n) return;
    matrix.set(radius, rng.next(), rng.range(.05, .95), x,
      air ? rng.range(3.9, 7.6) : 0, n.x, n.y, y + rng.range(.0095, .0105),
      n.z, rng.range(.09, .146), 0, z,
      needle ? 4 : 0, 0, 1, 1);
    // Consume the full placement seed even when a buried tread is culled.
    if (step !== undefined && !fit(ground, x, z, radius, step, true)) return;
    // Keep Matrix4.toArray on the typed-array path used by instanced trees.
    if (!overDeck?.(matrix.elements)) buf.push(...matrix.elements);
  };
  const save = (x: number, z: number, buf: number[]) => {
    if (buf.length) clusters.push({ pos: { x, y: ground.height(x, z), z }, buf: new Float32Array(buf) });
  };
  const path = trail(road);
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], len = a.distanceTo(b);
    if (!len) continue;
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
    const buf: number[] = [];
    length += len;
    if (bridges.some(({box: {min, max}}) => a.x > min.x-2 && a.x < max.x+2 && a.z > min.z-3 && a.z < max.z+3)) continue;
    // A few long gusts, then gaps revealing bare flagstone. Cluster on
    // alternating sides of the stone stroke, not along the whole earth bed.
    const gust = Math.sin(.87 * length + Math.sin(.52 * length));
    for (let j = rng.next(); j < len * (35 + 13 * gust); j++) {
      const along = rng.range(0, len), air = rng.chance(.22);
      const side = rng.chance(.5 + .28 * Math.sin(.57 * length)) ? 1 : -1;
      const across = air ? rng.range(-2.4, 3.2) : rng.chance(.08) ? rng.range(-1, 1) :
        side * (road.width / 2 + .15 * gust + (rng.next() - rng.next()) * .65);
      add(buf, a.x + along * dx + across * dz, a.z + along * dz - across * dx, air);
    }
    save(a.x, a.z, buf);
  }
  for (const {leg, tag, box: {min, max}} of level.solids) {
    if (leg !== 3 || (tag !== 'torii-post' && tag !== 'temple-step')) continue;
    const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2, buf: number[] = [];
    const w = (max.x - min.x) / 2, d = (max.z - min.z) / 2;
    if (tag === 'torii-post') {
      for (let i = 0; i < 13; i++) {
        const a = rng.range(0, Math.PI * 2), r = w + rng.range(.04, .39);
        add(buf, x + r * Math.cos(a), z + r * Math.sin(a));
      }
    } else if (Math.min(w, d) > .14) {
      for (let i = 0; i < 12; i++) {
        const offset = (size: number) => (rng.chance(.5) ? -1 : 1) * (size - rng.range(.13, Math.min(.65, size)));
        add(buf, x + offset(w), z + offset(d), false, max.y);
      }
    }
    save(x, z, buf);
  }
  return clusters;
}
