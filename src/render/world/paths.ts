import * as T from 'three';
import type { Decor, Hunt, Level, LevelPath, River, Solid, TerrainData } from '../../core/contract';
import { riverSample, riverSampleInto } from '../../core/physics';
import { Rng } from '../../core/math';
import { Heightfield } from '../../core/terrain';

// Respect every authored knot. Insert guards on very long chords so a
// hairpin cannot bow an entire straight off its graded shelf.
export function trail(path:LevelPath) {
  const knots:T.Vector3[]=[];
  for(const p of path.points) {
    const a=knots.at(-1),b=new T.Vector3(p.x,0,p.z);
    if(a?.equals(b)) continue;
    if(a && (path.surface==='earth'||path.surface==='stone')) {
      const n=Math.ceil(a.distanceTo(b)/3.5);
      for(let j=1;j<n;j++) knots.push(a.clone().lerp(b,j/n));
    }
    knots.push(b);
  }
  if(knots.length<2 || path.surface==='boards'||path.surface==='stairs') return knots;
  const curve=new T.CatmullRomCurve3(knots,false,'centripetal');
  const points=[knots[0]];
  for(let i=1;i<knots.length;i++) {
    const n=Math.ceil(knots[i-1].distanceTo(knots[i])/.38);
    for(let j=1;j<=n;j++) {
      const b=j===n?knots[i]:curve.getPoint((i-1+j/n)/(knots.length-1));
      const a=points.at(-1)!,steps=Math.ceil(a.distanceTo(b)/.5);
      for(let k=1;k<=steps;k++) {
        points.push(k===steps?b:a.clone().lerp(b,k/steps));
      }
    }
  }
  return points;
}

/** The same metre-space stroke drives both the ground pigment and the
 * clearance of foliage. Rounded joins; flat ends tuck under the first
 * stair/board without drawing a half-disc in the stream underneath. */
class Stroke {
  readonly dx: number;
  readonly dz: number;
  readonly length: number;
  readonly radius: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly turn:number;
  constructor(readonly path: LevelPath, readonly i: number, readonly start: number, readonly total: number, radius:number, bend=1,
    private readonly joinStart=false, private readonly joinEnd=false) {
    const a=path.points[i-1], b=path.points[i];
    this.length=Math.hypot(b.x-a.x,b.z-a.z);
    this.dx=(b.x-a.x)/this.length; this.dz=(b.z-a.z)/this.length;
    this.radius=radius;
    const prev=path.points[Math.max(0,i-4)],next=path.points[Math.min(path.points.length-1,i+3)];
    const vx=b.x-prev.x,vz=b.z-prev.z,ux=next.x-a.x,uz=next.z-a.z;
    this.turn=path.surface==='earth' ? bend*(vx*uz-vz*ux)/(Math.hypot(vx,vz)*Math.hypot(ux,uz)||1) : 0;
    const r=radius*(1+.33*Math.abs(this.turn));
    this.minX=Math.min(a.x,b.x)-r; this.minZ=Math.min(a.z,b.z)-r;
    this.maxX=Math.max(a.x,b.x)+r; this.maxZ=Math.max(a.z,b.z)+r;
  }

  // Inset from the edge: positive inside. Square the two open ends. An end
  // that joins another branch stays round: squared, both fade out on the
  // shared point and the tread line is drawn straight across the way.
  inset(x:number,z:number) {
    const a=this.path.points[this.i-1];
    const along=(x-a.x)*this.dx+(z-a.z)*this.dz;
    const across=(x-a.x)*this.dz-(z-a.z)*this.dx;
    // Pedestrians cut the inside only, never widening the outside bank.
    const cut=Math.max(0,-this.turn*across)*.245;
    // Keep the end feather independent of collinear sampling density.
    // Built openings are clipped from the union after all bends are drawn.
    const beyond=Math.max(0,-along,along-this.length);
    const alongPath=this.start+along;
    return Math.min(this.radius+cut-Math.sqrt(beyond*beyond+across*across),
      this.joinStart?Infinity:alongPath+.18,this.joinEnd?Infinity:this.total-alongPath+.18);
  }
}

/** Two worn edges meet in a round crook, not a V. Insets in metres, positive
 * inside; `r` is the crook's radius. Never less than the plain union. */
export function crook(a:number,b:number,r:number) {
  if(a<=-r || b<=-r) return Math.max(a,b);
  return Math.max(a,b,Math.hypot(r+a,r+b)-r);
}

/** Narrow each fork to the strokes that can win a texel in this tile.
 * Distance to a segment and the two end cuts change by at most the distance
 * moved; inside turns add at most .245 times that. So a stroke trailing by
 * twice this bound at the centre cannot catch up, even at a corner. */
function forkTile(paths:Map<string,Stroke[]>, x:number, z:number, pad:number, r:number) {
  const branches:Stroke[][]=[], scores:number[]=[];
  for(const strokes of paths.values()) {
    let best=-Infinity;
    for(let i=0;i<strokes.length;i++) {
      scores[i]=strokes[i].inset(x,z);
      best=Math.max(best,scores[i]);
    }
    // Both branches must beat -w somewhere and the rounding width w never exceeds r.
    if(best < -r-pad) continue;
    const cutoff=Math.max(best-2*pad,-r-pad);
    branches.push(strokes.filter((_,i)=>scores[i]>=cutoff));
  }
  return branches;
}

export class WalkingPaths {
  private readonly strokes: Stroke[]=[];
  /** Where three trails or more meet: the crooks are rounded there. */
  private readonly forks:{x:number;z:number}[]=[];
  constructor(paths?: readonly LevelPath[],solids:readonly Solid[]=[],private readonly hunt?:Pick<Hunt,'trails'|'clearings'>) {
    if (!paths) return;
    // A forest crossing is 'boards' from node to node, far past its deck.
    // Tread the ground up to the planks; texture() clips the built deck.
    if(hunt) paths=paths.map(p=>p.surface==='boards' && hunt.trails.includes(p.id) ? {...p,surface:'earth' as const} : p);
    // The fallback palace also has an A2-floor and a matching lintel, but
    // only Journey has the leg-2 approach. Leave the older bent route alone.
    const approach=paths.find(p=>p.leg===2 && p.id==='court-approach' && p.points.length>1 &&
      p.points.every(q=>q.x===p.points[0].x));
    // Where the hunt's trails meet each other, or the road at the forest's
    // edge, the earth runs on. Dead ends keep their square ends.
    const key=(p:{x:number;z:number})=>`${p.x},${p.z}`;
    const met=new Map<string,{ends:number;trail:boolean}>();
    if(hunt) for(const {id,surface,width,points} of paths) if(surface==='earth' && width>0 && points.length>1)
      for(const p of [points[0],points.at(-1)!]) {
        const m=met.get(key(p));
        met.set(key(p),{ends:(m?.ends??0)+1,trail:!!m?.trail || hunt.trails.includes(id)});
      }
    for(const [k,m] of met) if(m.trail && m.ends>2) { const [x,z]=k.split(',').map(Number); this.forks.push({x,z}); }
    const joins=(p:{x:number;z:number})=>{const m=met.get(key(p));return !!m && m.trail && m.ends>1;};
    const crossings=solids.filter(s=>s.tag==='bridge'||s.tag==='bridge-span'||s.tag==='ford-paving'||s.tag==='stepping-stone'||s.tag==='temple-step');
    for(const path of paths) {
      if (!(path.width>0)) continue;
      const points=trail(path);
      // The court route turns toward the fight one metre *before* the
      // door. Keep its wash on the approach axis until past both hinges.
      // Match the actual lintel, not the palace's old x or a solid ID.
      if(approach && path.id==='A2-floor' && points.length>1 && points[0].x===approach.points[0].x) {
        const first=points[0];
        const front=solids.find(({tag,box:{min,max}})=>tag==='gatehouse-lintel' &&
          Math.abs((min.x+max.x)*.5-first.x)<.001 && first.z<=min.z && min.z-first.z<2);
        if(front) for(const point of points) {
          const t=T.MathUtils.smoothstep(point.z-front.box.max.z,1,5);
          if(t===1) break;
          point.x=first.x+(point.x-first.x)*t;
        }
      }
      const clean={...path,points};
      const distance=[0];
      for(let i=1;i<points.length;i++) {
        const a=points[i-1], b=points[i];
        distance.push(distance[i-1]+Math.hypot(b.x-a.x,b.z-a.z));
      }
      const total=distance.at(-1)!;
      const earth=path.surface==='earth', joinStart=earth && joins(path.points[0]), joinEnd=earth && joins(path.points.at(-1)!);
      // Ease the wider spur into the straight approach during the final
      // quarter turn so its inner shoulder doesn't pull the wash off axis.
      const end=points.at(-1);
      const join=path.id==='spur-top' && end && approach && approach.points[0].x===end.x && approach.points[0].z===end.z;
      // The first bend of the thousand gates shares a stone centreline.
      // Suppress dirt shoulder wander and inside cutting at the jambs, then
      // restore the normal worn edge as the road turns away from the gate.
      const threshold=path.id==='thousand-gates' && solids.find(({tag,box})=>tag==='seal-lintel' &&
        points.some(({x,z})=>x>=box.min.x && x<=box.max.x && z>=box.min.z && z<=box.max.z))?.box;
      for(let i=1;i<points.length;i++) {
        const s=(distance[i-1]+distance[i])*.5;
        let wander=0, bend=1;
        if(path.surface==='earth') {
          // Follow arc length, not knot index. Return to nominal width
          // through the built crossings even mid-stroke (grove, ford).
          const {x,z}=points[i];
          let clearance=Infinity;
          for(const {box:{min,max}} of crossings) {
            const dx=Math.max(0,min.x-x,x-max.x),dz=Math.max(0,min.z-z,z-max.z);
            clearance=Math.min(clearance,Math.max(dx,dz));
          }
          const taper=T.MathUtils.smoothstep(Math.min(s,total-s),1.5,4.8)*T.MathUtils.smoothstep(clearance,2,8);
          // The walked strip is a floor, not the average. Only feather out.
          const wave=.5+.5*Math.sin(.316*s+.68*Math.sin(.14*s));
          if(threshold) bend=T.MathUtils.smoothstep(Math.max(threshold.min.z-z,z-threshold.max.z),3,6);
          wander=taper*.15*wave*wave*bend;
        }
        const width=join ? T.MathUtils.lerp(approach.width,path.width,T.MathUtils.smoothstep(total-s,1,5)) : path.width;
        this.strokes.push(new Stroke(clean,i,distance[i-1],total,width*.5*(1+wander),bend,joinStart,joinEnd));
      }
    }
  }

  // The hunt samples every quarter square metre. Index the very same
  // curved strokes we paint instead of scanning the whole valley per root.
  localMask(pad:number) {
    const bins=new Map<number,Stroke[]>();
    for(const s of this.strokes) {
      for(let j=Math.floor((s.minZ-pad)/4); j<=Math.floor((s.maxZ+pad)/4); j++)
        for(let i=Math.floor((s.minX-pad)/4); i<=Math.floor((s.maxX+pad)/4); i++) {
          const key=i+j*65536, bin=bins.get(key);
          if(bin) bin.push(s); else bins.set(key,[s]);
        }
    }
    return (x:number,z:number)=>{
      const bin=bins.get(Math.floor(x/4)+Math.floor(z/4)*65536);
      return !!bin && this.overlaps(x,z,pad,bin);
    };
  }

  // Every small plant asks this once while the level loads. Asking every
  // stroke cost plants x strokes: look only in the plant's own 8 m square.
  // A stroke is filed in each square its box, grown by `reach`, touches, so
  // any pad up to `reach` finds the same strokes as the whole list.
  private squares?: Map<number,Stroke[]>;
  private near(x:number,z:number,pad:number): readonly Stroke[] {
    const cell=8, reach=4;
    if(!(pad<=reach)) return this.strokes;
    if(!this.squares) {
      this.squares=new Map();
      for(const s of this.strokes)
        for(let j=Math.floor((s.minZ-reach)/cell);j<=Math.floor((s.maxZ+reach)/cell);j++)
          for(let i=Math.floor((s.minX-reach)/cell);i<=Math.floor((s.maxX+reach)/cell);i++) {
            const key=i+j*65536, list=this.squares.get(key);
            if(list) list.push(s); else this.squares.set(key,[s]);
          }
    }
    return this.squares.get(Math.floor(x/cell)+Math.floor(z/cell)*65536) ?? [];
  }

  overlaps(x:number,z:number,pad:number,strokes=this.near(x,z,pad)) {
    for(const s of strokes) {
      if (x<s.minX-pad || x>s.maxX+pad || z<s.minZ-pad || z>s.maxZ+pad) continue;
      if (s.inset(x,z)>=-pad) return true;
    }
    return false;
  }

  // roadRock fits a unit-diameter disc at every yaw, including the
  // buried vertices. Leave a centimetre for rounding at the edge.
  private stoneFits(x:number,z:number,diameter:number) {
    const radius=diameter*.5+.01;
    for(const s of this.strokes) {
      if(x<s.minX-radius || x>s.maxX+radius || z<s.minZ-radius || z>s.maxZ+radius) continue;
      // inset changes by at most one metre per metre plus the bend cut.
      if(s.inset(x,z)>=-radius*(1+.245*Math.abs(s.turn))) return false;
    }
    return true;
  }

  /** Shift the authored marks with the pigment, preserving their spacing. */
  edging(d:Decor,ground:Heightfield) {
    const r=new Rng(d.seed^0x60cda),{x,z}=d.pos;
    // Older ascent edging was authored by height and already buried.
    // On-grade stones use their actual diameter and authored spacing.
    const buried=d.pos.y<ground.height(x,z)-.03;
    let best:Stroke|undefined,depth=-Infinity;
    for(const s of this.strokes) {
      if(s.path.surface!=='earth' || x<s.minX-2 || x>s.maxX+2 || z<s.minZ-2 || z>s.maxZ+2) continue;
      const inset=s.inset(x,z);
      if(inset>depth) { best=s;depth=inset; }
    }
    if(!best || depth< -1.4 || depth>.9) return;
    const a=best.path.points[best.i-1];
    const sign=Math.sign((x-a.x)*best.dz-(z-a.z)*best.dx);
    const diameter=buried ? T.MathUtils.clamp(d.scale*1.85,.39,.72) : d.scale;
    let off=depth+diameter*.5+r.range(.035,.22);
    for(let i=0;i<4;i++,off+=.09) {
      const px=x+sign*off*best.dz,pz=z-sign*off*best.dx;
      if(this.stoneFits(px,pz,diameter)) return {...d,scale:diameter,pos:{x:px,z:pz,y:ground.height(px,pz)}};
    }
  }

  /** Keep the authored rows. Where their long gaps line up with the
   * opening sight line, tuck in a few matching stones on dry, open verge. */
  stones(level:Level,ground:Heightfield) {
    const stones:Decor[]=[];
    for(const d of level.decor) if(d.kind==='rock' && d.tag==='path-edge') {
      const seated=this.edging(d,ground);
      if(seated) stones.push(seated);
    }
    if(!stones.length) return stones;
    const p=level.spawns.player, r=new Rng(level.backdrop.seed^0x4961);
    const near=stones.filter(d=>Math.hypot(d.pos.x-p.x,d.pos.z-p.z)<34);
    if(!near.length) return stones;
    const canes=level.decor.filter(d=>d.kind==='bamboo' && Math.hypot(d.pos.x-p.x,d.pos.z-p.z)<34);
    for(const s of this.strokes) {
      const a=s.path.points[s.i-1];
      if(s.path.id!=='grove' || Math.hypot(a.x-p.x,a.z-p.z)>30) continue;
      for(const side of [-1,1]) {
        const off=side*(s.radius+r.range(.35,.54));
        const x=a.x+s.dz*off,z=a.z-s.dx*off;
        if(near.some(d=>Math.hypot(d.pos.x-x,d.pos.z-z)<1.51)) continue;
        if(ground.normal(x,z).y<.94) continue;
        if(canes.some(d=>Math.hypot(d.pos.x-x,d.pos.z-z)<.47)) continue;
        if(level.solids.some(({box:{min,max}})=>x>min.x-.4 && x<max.x+.4 && z>min.z-.4 && z<max.z+.4)) continue;
        if(level.rivers.some(river=>{
          const q=riverSample(river,x,z);
          return q && q.dist<q.halfWidth+.42;
        })) continue;
        const stone:Decor={kind:'rock',tag:'path-edge',id:-1-stones.length,seed:r.int(1,100000),
          pos:{x,z,y:ground.height(x,z)},yaw:r.range(0,6.28),scale:r.range(.5,.65)};
        if(!this.stoneFits(x,z,stone.scale)) continue;
        stones.push(stone);near.push(stone);
      }
    }
    return stones;
  }

  /** Bake only the stroke bounds, once. Max-union is independent of order
   * and of point density. Separate channels survive mip filtering at joins.
   * No terrain decal, additional draw or per-frame segment search. */
  texture(data: TerrainData, solids: readonly Solid[] = [], rivers: readonly River[] = [], roots?:Float32Array, furrow?: (id:string)=>boolean) {
    const w=(data.cols-1)*data.cellSize, h=(data.rows-1)*data.cellSize;
    const width=Math.min(2048,Math.ceil(w*6)), height=Math.min(2048,Math.ceil(h*6));
    const sx=width/w, sz=height/h;
    if (!this.strokes.some(s=>s.path.surface==='earth' || s.path.surface==='stone')) return;
    const channels=this.hunt ? 4 : 2;
    const bytes=new Uint8Array(channels*width*height);
    const trails=new Set(this.hunt?.trails);
    // Cut both channels after the entire painted union, not along the axis
    // of each approach segment. A short turn can put several older segments
    // inside the opening. Never extend the cut beyond the built width.
    for(const cut of [false,true]) for(const s of this.strokes) {
      const {surface,main}=s.path;
      if (cut !== (surface==='stairs' || surface==='boards')) continue;
      const x0=Math.max(0,Math.floor((s.minX-data.originX-.35)*sx));
      const x1=Math.min(width,Math.ceil((s.maxX-data.originX+.35)*sx));
      const z0=Math.max(0,Math.floor((s.minZ-data.originZ-.35)*sz));
      const z1=Math.min(height,Math.ceil((s.maxZ-data.originZ+.35)*sz));
      const channel=surface==='earth'?(trails.has(s.path.id)?2:0):1;
      // Keep one pressure scale through the snow, including side branches.
      const worn=main || channel===2;
      // Blue snow already masks earth. Mirror its coverage in the otherwise
      // unused earth channel where the new pressure replaces the old wash.
      const pressed=channel===2 && furrow?.(s.path.id);
      const feather=Math.min(.34,s.radius*.24);
      for(let j=z0;j<z1;j++) for(let i=x0;i<x1;i++) {
        const x=data.originX+(i+.5)/sx, z=data.originZ+(j+.5)/sz;
        if (cut) {
          const a=s.path.points[s.i-1];
          const along=(x-a.x)*s.dx+(z-a.z)*s.dz;
          if (along>=0 && along<=s.length && Math.abs((x-a.x)*s.dz-(z-a.z)*s.dx)<=s.radius) {
            const k=channels*(i+j*width);
            bytes.fill(0,k,k+channels);
          }
          continue;
        }
        const inset=s.inset(x,z);
        if(inset<=-feather) continue;
        const edge=T.MathUtils.smoothstep(inset,-feather,feather);
        const wear=T.MathUtils.smoothstep(inset/s.radius,.35,.93);
        const k=channels*(i+j*width)+channel;
        const amount=Math.round(edge*((worn?186:133)+wear*69));
        bytes[k]=Math.max(bytes[k],amount);
        if(pressed) bytes[k-2]=Math.max(bytes[k-2],amount);
      }
    }
    // At a fork the max-union leaves a hard V between two branches. Wear it
    // round, as feet do: only near the fork, only between different paths.
    for(const f of this.forks) {
      const reach=9, r=2.4, near=new Map<string,Stroke[]>();
      for(const s of this.strokes) if(s.path.surface==='earth' && trails.has(s.path.id) &&
        s.maxX>f.x-reach && s.minX<f.x+reach && s.maxZ>f.z-reach && s.minZ<f.z+reach) {
        const list=near.get(s.path.id);
        if(list) list.push(s); else near.set(s.path.id,[s]);
      }
      const pressed=furrow && [...near.keys()].some(furrow);
      const z0=Math.max(0,Math.floor((f.z-reach-data.originZ)*sz)), z1=Math.min(height,Math.ceil((f.z+reach-data.originZ)*sz));
      const x0=Math.max(0,Math.floor((f.x-reach-data.originX)*sx)), x1=Math.min(width,Math.ceil((f.x+reach-data.originX)*sx));
      const nx=Math.ceil(sx), nz=Math.ceil(sz);
      const pad=1.25*Math.hypot((nx-1)/sx,(nz-1)/sz)/2;
      // Cache one strip of metre-wide tiles, in the same order as the pixels.
      const tiles:Stroke[][][]=[];
      for(let j=z0;j<z1;j++) for(let i=x0;i<x1;i++) {
        const col=Math.floor((i-x0)/nx);
        if((j-z0)%nz===0 && (i-x0)%nx===0)
          tiles[col]=forkTile(near,data.originX+(i+nx/2)/sx,data.originZ+(j+nz/2)/sz,pad,r);
        const branches=tiles[col];
        if(branches.length<2) continue;
        const x=data.originX+(i+.5)/sx, z=data.originZ+(j+.5)/sz, d=Math.hypot(x-f.x,z-f.z);
        if(d>reach) continue;
        let first=-Infinity, second=-Infinity, radius=1;
        for(const list of branches) {
          let best=-Infinity, at=1;
          for(const s of list) { const q=s.inset(x,z); if(q>best) { best=q; at=s.radius; } }
          if(best>first) { second=first; first=best; radius=at; } else if(best>second) second=best;
        }
        // Ease the rounding out before the edge of the patch.
        const w=r*(1-T.MathUtils.smoothstep(d,reach-3,reach));
        if(w<=0 || second<=-w) continue;
        const inset=crook(first,second,w), feather=Math.min(.34,radius*.24);
        if(inset<=first+1e-6 || inset<=-feather) continue;
        const edge=T.MathUtils.smoothstep(inset,-feather,feather), wear=T.MathUtils.smoothstep(inset/radius,.35,.93);
        const k=channels*(i+j*width)+2;
        bytes[k]=Math.max(bytes[k],Math.round(edge*(186+wear*69)));
        if (pressed) bytes[k-2]=Math.max(bytes[k-2],bytes[k]);
      }
    }
    // World’s steps can be wider than the walked band, and authored deck
    // points can be on the first/last plank rather than at their edges.
    for(const {tag,leg,group,box:{min,max}} of solids) {
      if (tag!=='bridge' && tag!=='bridge-span' && tag!=='temple-step') continue;
      // The narrow brook crossing runs along Z. Let a texel of the trail
      // continue beneath each dry landing, hiding the tread's closing line.
      const lap=this.hunt && tag==='bridge' && leg===4 && group===9632 ? Math.max(.5,1/sz) : 0;
      const left=Math.max(0,Math.ceil((min.x-data.originX)*sx-.5));
      const right=Math.min(width,Math.ceil((max.x-data.originX)*sx-.5));
      const first=Math.max(0,Math.ceil((min.z+lap-data.originZ)*sz-.5));
      const end=Math.min(height,Math.ceil((max.z-lap-data.originZ)*sz-.5));
      if (right<=left) continue;
      for(let j=first;j<end;j++) bytes.fill(0,channels*(j*width+left),channels*(j*width+right));
    }
    // A ford slab can extend onto dry land; the gaps between stones and
    // the shoulders beyond the slab can be underwater. Follow the bank,
    // not the boxes. Only sample painted texels in each reach's bounds.
    const ground=new Heightfield(data),sample={dist:0,halfWidth:0,surfaceY:0,along:0};
    for(const river of rivers) for(let n=1;n<river.points.length;n++) {
      const a=river.points[n-1],b=river.points[n],r=Math.max(river.widths[n-1],river.widths[n])/2;
      const left=Math.max(0,Math.floor((Math.min(a.x,b.x)-r-data.originX)*sx));
      const right=Math.min(width,Math.ceil((Math.max(a.x,b.x)+r-data.originX)*sx));
      const first=Math.max(0,Math.floor((Math.min(a.y,b.y)-r-data.originZ)*sz));
      const end=Math.min(height,Math.ceil((Math.max(a.y,b.y)+r-data.originZ)*sz));
      for(let j=first;j<end;j++) for(let i=left;i<right;i++) {
        const k=channels*(j*width+i);
        if(!bytes[k] && !bytes[k+1] && (channels===2 || !bytes[k+2])) continue;
        const x=data.originX+(i+.5)/sx,z=data.originZ+(j+.5)/sz;
        const hit=riverSampleInto(river,x,z,sample);
        if(hit && hit.dist<=hit.halfWidth && ground.height(x,z)<hit.surfaceY) bytes.fill(0,k,k+channels);
      }
    }
    // Branches meet in the clearing, not under the sight-breaking island.
    for(const {pos,island} of this.hunt?.clearings??[]) if(island) {
      const cx=pos.x-data.originX, cz=pos.z-data.originZ;
      for(let j=Math.max(0,Math.floor((cz-island)*sz));j<Math.min(height,(cz+island)*sz);j++)
        for(let i=Math.max(0,Math.floor((cx-island)*sx));i<Math.min(width,(cx+island)*sx);i++)
          if(((i+.5)/sx-cx)**2+((j+.5)/sz-cz)**2<=island**2) bytes[channels*(i+j*width)+2]=0;
    }
    // The hunt already needs the third channel; use its spare alpha for
    // short shadows in the snow. No extra draw, sampler or decor records.
    if(this.hunt && roots) for(let n=0;n<roots.length;n+=4) {
      const x=roots[n]-data.originX,z=roots[n+2]-data.originZ;
      const reach=.67+.54*roots[n+3];
      for(let j=Math.max(0,Math.floor((z-.56)*sz));j<Math.min(height,(z+.56)*sz);j++)
        for(let i=Math.max(0,Math.floor((x-.4)*sx));i<Math.min(width,(x+reach)*sx);i++) {
          const u=(i+.5)/sx-x, v=(j+.5)/sz-z+.17*u;
          const dark=Math.exp(-((u<0?12:2/(reach*reach))*u*u+9*v*v));
          const k=4*(i+j*width)+3;
          bytes[k]=Math.max(bytes[k],Math.round(255*dark));
        }
    }
    const map=new T.DataTexture(bytes,width,height,this.hunt?T.RGBAFormat:T.RGFormat);
    map.magFilter=T.LinearFilter; map.minFilter=T.LinearMipmapLinearFilter;
    map.generateMipmaps=true; map.needsUpdate=true;
    return map;
  }
}
