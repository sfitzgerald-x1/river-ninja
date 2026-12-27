import * as T from 'three';
import { Occluder } from '../ink/sight';
import { LooseSpans, looseProp } from './looseCover';
import type { Decor, Fall, Level, LevelPath, Solid, Zone } from '../../core/contract';
import { WalkingPaths } from './paths';
import { boxesOverlap, distXZ, Rng, sub3, yawOf, type Box3 } from '../../core/math';
import { boulder, cutRock, forestRock, fracturedRock, roadRock, roundBoulder, steppingStone } from './boulder';
import { markRim } from './architecture';
import { crestRock } from './crestRock';
import { masonry } from './collapsedBridge';
import { snowCrag } from './snowCrag';
import { winterSpur } from './winterSpur';
import { shrineStage, stele } from './sunken';
import { courtStone, gardenRock, limestone, limewash, warm } from './courtPigments';
import type * as GardenBundle from './gardenBundle';
import { logPile } from './logPile';
import { watchCloth, watchHem } from './watchCloth';
import { boards, TollKit } from './toll';
import { stoneCrossing } from './gateBridge';
import { matchingPost, portalPosts } from './portal';
import { scarpRock, type Scarp } from './escarpment';
import { Strokes } from './trees';
import { GrowBuf } from './typedBuf';
import { waystationGoods, waystationLoad } from './waystation';
import type { Heightfield } from '../../core/terrain';

// Eligibility is opt-in at the decor placement, never inferred from ink,
// material, shared batch, or a solid's tag. A backed prop stays physical.
const propKind=(d:Decor)=>d.kind==='lantern'||d.kind==='stoneLantern'||d.kind==='banner'||d.kind==='fence'||
  d.tag==='laundry'||d.tag==='village-lamp'||(d.kind==='house'&&d.tag==='bandit-tent');
export function ghostProp(d:Decor,walls:readonly Solid[],bounds:T.Box3) {
  if(!propKind(d)) return false;
  // Test the final scaled, rotated placement, not the anchor. Exclude the
  // supporting floor at the foot but include offset roof and wall colliders.
  const {min:a,max:b}=bounds;
  return !walls.some(({box:{min,max}})=>a.x<=max.x&&b.x>=min.x&&a.z<=max.z&&b.z>=min.z&&
    max.y>Math.max(a.y,d.pos.y+.12)&&min.y<b.y);
}

/** Match proxies in each road's own frame. Earlier fork layouts shared
 * bridge-rail with the stream. The old unsliced stream keeps its plank kit. */
export function gateBridge({paths,solids}: Pick<Level,'paths'|'solids'>, id:'stream-bridge'|'fork-footbridge'='stream-bridge') {
  const deck=paths?.find(p=>p.id===id && p.surface==='boards' && p.leg===3);
  if(!deck || deck.points.length!==2) return;
  const [a,b]=deck.points, span=distXZ(a,b);
  if(!span) return;
  const dx=(b.x-a.x)/span, dz=(b.z-a.z)/span, fork=id==='fork-footbridge';
  const parts=new Set<Solid>();
  let slice:Solid|undefined, sill=false;
  for(const s of solids) {
    const rail=s.tag==='bridge-rail' || (fork && s.tag==='fork-rail');
    if(s.leg!==3 || (!rail && (fork ? s.tag!=='bridge' : s.tag!=='bridge-slice' && s.tag!=='bridge-sill'))) continue;
    const {min,max}=s.box;
    const x=(min.x+max.x-a.x-b.x)/2, z=(min.z+max.z-a.z-b.z)/2;
    const along=Math.abs(x*dx+z*dz), across=Math.abs(x*dz-z*dx);
    if(along>span/2+(s.tag==='bridge-sill'?1.1:.2) || across>deck.width/2+.4) continue;
    if(s.tag==='bridge' && (along>.01 || across>.01 || Math.abs(max.y-a.y)>.01)) continue;
    if(s.tag==='bridge-sill') sill=true;
    else if(!rail) slice??=s;
    parts.add(s);
  }
  if(!slice) return;
  return {deck,slice,sill,solids:solids.filter(s=>!parts.has(s))};
}

/** Overhangs per side, in metres. The trim straddles the cap's lower seam. */
export function stoneLedge(height: number, tag: Solid['tag']) {
  return {
    cap: Math.min(height * .45, tag === 'fort-wall' ? .45 : .07),
    halfTrim: .05,
    end: { cap: .04, trim: .08 },
    broad: { cap: .06, trim: .09 },
  };
}

const ink = '#23232b', timber = '#4e3832', tile = '#414e5e', ivory = '#f4eadd';
const paper = '#dfc9aa', wood = '#83604a', lamp = '#ffac52', tileLight = '#516276', cedar = '#823e28';
// Fourth colour byte selects a wash in pigment.ts; still one draw per cell.
const shale = '#718390', moss = '#7b8b46', strata = '#6c7f8b', basalt = '#596474', scarp = '#74776e';
// World's CUT_WALL_GROUP: the slot and free cuts, not built run walls.
const cut = '#978977', bankStone='#c5cbd0', weatheredBank='#c3c8c8', forestBank='#c2c8c9', winterBank='#c6cad4';
const cutWall = (s:Solid) => s.group===9101 && s.tag==='runnable' && s.material==='rock';
const planking = ['#c1bbad', '#a69e97', '#d4d0c7'];
const finishes = new Map([[winterBank, 35], [forestBank, 34], [weatheredBank, 33], [bankStone, 32], [cut, 14], [scarp, 13], [basalt, 12], [strata, 11], [moss, 10], [shale, 9], [ivory, 1], [paper, 2], [timber, 3], [wood, 3], [cedar, 3], [tile, 4], [tileLight, 4], [lamp, 5], ['#e29f42', 5], ['#90cafa',5], ['#93cbed',5]]);
for (const color of [...planking,...boards]) finishes.set(color, 8);
const vermilion='#ff2817', amber='#ffcc82', honey='#eaa061', stairLight='#ffd898', stairShade='#97603c';
for(const color of [vermilion,amber,honey,stairLight,stairShade]) finishes.set(color,5);
const shrineRock='#89939b';
finishes.set(shrineRock,36);
finishes.set(courtStone,37);
finishes.set(gardenRock,38);
finishes.set(limestone,39);
finishes.set(warm,39);
finishes.set(limewash,5);

/** Every box, batten and tile of a batch passes through Forms.add, in a fixed
 * set of colours. Parse each string once: a parse is two patterns and up to three pows. */
const washes = new Map<string, readonly [red: number, green: number, blue: number]>();
function washBytes(color: string) {
  let bytes = washes.get(color);
  if (!bytes) {
    const c = new T.Color(color);
    washes.set(color, bytes = [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]);
  }
  return bytes;
}
// Forms.add overwrites all four before reading them and never calls itself.
const placed = new T.Matrix4(), piece = new T.Matrix4(), stretch = new T.Vector3(), corner = new T.Vector3();

/** Weld face-local vertices once; the shader uses geometric face normals rather than
 * duplicating box corners for hard normals. These immutable templates never reach the GPU. */
function indexed(g: T.BufferGeometry) {
  const points: number[] = [], indices: number[] = [], ids = new Map<string, number>();
  const p = g.attributes.position;
  for (let i = 0; i < (g.index?.count ?? p.count); i++) {
    const j = g.index?.getX(i) ?? i;
    const x = p.getX(j), y = p.getY(j), z = p.getZ(j), key = `${x},${y},${z}`;
    if (!ids.has(key)) { ids.set(key, points.length / 3); points.push(x, y, z); }
    indices.push(ids.get(key)!);
  }
  const compact = new T.BufferGeometry();
  compact.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  compact.setIndex(indices);
  return compact;
}
const log = indexed(new T.CylinderGeometry(.78,1,1,8));
const unit = indexed(new T.BoxGeometry()), coping = markRim(unit.clone());
const stone = indexed(new T.IcosahedronGeometry(.5, 0));
const panel = indexed(new T.PlaneGeometry());
const silk = indexed(new T.SphereGeometry(.5,10,8));

export const naturalRock=(s:Solid)=>s.material==='rock' && s.shape==='cylinder' &&
  s.group!==2003 && (s.tag==='rock' || s.tag==='outcrop');

/** World deliberately laps collision shapes in the kick slots and cliff
 * runs. Resolve their visible joints once, BEFORE partitioning the batches.
 * Never move the physical boxes, the wall plane or a slot's highest lip. */
export function rockJoints(walls:readonly Solid[]) {
  const fit=new Map<Solid,Solid>();
  // A court pier can also meet a perpendicular return on a different
  // grade. Keep its authored foot unless it would share a bottom face;
  // sink only those flush joints (including legacy walls) below the sill.
  const courts=walls.filter(s=>s.tag==='temple-wall'||s.tag==='shrine-wall');
  // The Empress perimeter still ends at the opening when the new gate
  // stands over it. Recess the plaster end inside the stone cheek only.
  for(const post of walls) if(post.tag==='gatehouse' && post.material==='stone') {
    // Plaster continues 12 mm past a return to hide the joint. Where the
    // adjoining jamb shares its footing, bury just that jamb a little deeper.
    const {min:a,max:b}=post.box;
    if(courts.some(({group,tag,box:{min,max}})=>group===post.group && tag==='temple-wall' &&
      min.y===a.y && (min.x===b.x || max.x===a.x) && min.z<b.z && max.z>a.z)) {
      fit.set(post,{...post,box:{min:{...a,y:a.y-.018},max:b}});
    }
    for(const wall of courts) if(wall.group===post.group && boxesOverlap(wall.box,post.box)) {
      const {min,max}=fit.get(wall)?.box??wall.box;
      if(min.x===post.box.min.x && max.x>post.box.max.x)
        fit.set(wall,{...wall,box:{min:{...min,x:post.box.max.x-.18},max}});
      else if(max.x===post.box.max.x && min.x<post.box.min.x)
        fit.set(wall,{...wall,box:{min,max:{...max,x:post.box.min.x+.18}}});
    }
  }
  for(const post of walls) if(post.tag==='wall-post' && post.material==='stone') {
    const {min,max}=post.box;
    const sills=courts.filter(w=>boxesOverlap(post.box,w.box));
    let y=min.y;
    while(sills.some(w=>Math.abs(w.box.min.y-y)<.006)) y-=.018;
    if(y<min.y) fit.set(post,{...post,box:{min:{...min,y},max}});
  }
  const cuts=walls.filter(cutWall);
  for(const s of cuts) {
    const {min,max}=s.box;
    const axis=max.x-min.x>max.z-min.z?'x':'z';
    const across=axis==='x'?'z':'x';
    for(const t of cuts) {
      const b=t.box, lap=max[axis]-b.min[axis];
      if(lap<=0 || lap>.051 || min[across]!==b.min[across] || max[across]!==b.max[across]) continue;
      // Butt against the taller section instead of exposing two different
      // sets of strata on the same 50 mm strip. Keep both outside corners.
      const shorter=max.y>b.max.y?t:s;
      const box=fit.get(shorter)?.box??shorter.box;
      const end=shorter===t?'min':'max';
      fit.set(shorter,{...shorter,box:{...box,[end]:{...box[end],[axis]:shorter===t?max[axis]:b.min[axis]}}});
    }
  }
  // A row of touching cylinders can have overlapping horizontal caps.
  // Seat alternate stones 6 mm lower, preserving each complete footprint.
  // Terrain's banks need the same fit as Journey's stamped rocks. The
  // production assembly need not assign a leg to a terrain cylinder.
  const settled:Solid[]=[];
  for(const s of walls) if((s.tag==='cliff'&&s.shape==='cylinder') || naturalRock(s)) {
    const {min:a,max:b}=s.box;
    const diameter=Math.min(b.x-a.x,b.z-a.z);
    const neighbors=settled.filter(({box:{min:c,max:d}})=>
      Math.hypot(a.x+b.x-c.x-d.x,a.z+b.z-c.z-d.z)<diameter+Math.min(d.x-c.x,d.z-c.z)+.012);
    let drop=0;
    while(neighbors.some(({box:{min,max}})=>Math.abs(b.y-drop-max.y)<.001 || Math.abs(a.y-drop-min.y)<.001)) drop+=.006;
    const stone=drop ? {...s,box:{min:{...a,y:a.y-drop},max:{...b,y:b.y-drop}}} : s;
    if(drop) fit.set(s,stone);
    settled.push(stone);
  }
  return fit;
}

/** Connected discs share one detail allowance, even across batch seams. */
export function outcrops(walls:readonly Solid[]) {
  const pending=new Set(walls.filter(naturalRock)), groups:Solid[][]=[];
  for(const first of pending) {
    const patch=[first];pending.delete(first);
    for(const {box:a} of patch) for(const s of pending) {
      const b=s.box;
      if(a.max.x<b.min.x || b.max.x<a.min.x || a.max.z<b.min.z || b.max.z<a.min.z ||
         a.max.y<b.min.y || b.max.y<a.min.y) continue;
      const dx=a.min.x+a.max.x-b.min.x-b.max.x,dz=a.min.z+a.max.z-b.min.z-b.max.z;
      const span=Math.min(a.max.x-a.min.x,a.max.z-a.min.z)+Math.min(b.max.x-b.min.x,b.max.z-b.min.z);
      if(dx*dx+dz*dz<=span*span) {patch.push(s);pending.delete(s);}
    }
    groups.push(patch);
  }
  return groups;
}

/** A vertex-only drape can bridge a hollow. Bound each whole shard by one
 * tilted plane. Terrain minus plane is bilinear within a grid cell, so its
 * minimum over the shard's bounding rectangle occurs at a clipped corner. */
function capShard(points:GrowBuf<Float64Array>,first:number,field:Heightfield,x:number,z:number,relief:number) {
  const {data}=points;
  let left=Infinity,right=-Infinity,back=Infinity,front=-Infinity;
  for(let i=first;i<points.length;i+=3) {
    const u=Math.fround(data[i]),v=Math.fround(data[i+2]);
    left=Math.min(left,u);right=Math.max(right,u);
    back=Math.min(back,v);front=Math.max(front,v);
  }
  const {originX,originZ,cellSize}=field.data, n=field.normal(x,z);
  const rise=(u:number,v:number)=>((x-u)*n.x+(z-v)*n.z)/n.y;
  let floor=Infinity;
  for(let j=Math.floor((back-originZ)/cellSize);j<=Math.ceil((front-originZ)/cellSize);j++) {
    const v=T.MathUtils.clamp(originZ+j*cellSize,back,front);
    for(let i=Math.floor((left-originX)/cellSize);i<=Math.ceil((right-originX)/cellSize);i++) {
      const u=T.MathUtils.clamp(originX+i*cellSize,left,right);
      floor=Math.min(floor,field.height(u,v)-rise(u,v));
    }
  }
  for(let i=first;i<points.length;i+=3) {
    const cap=floor+rise(Math.fround(data[i]),Math.fround(data[i+2]))+relief;
    data[i+1]=Math.min(data[i+1],cap-.0001); // Float32 vertex packing
  }
}

type GardenArt=Pick<typeof GardenBundle,'GARDEN_PLAN'|'TempleKit'|'summerRuin'|'summerTower'|'fallenTag'>;

/** Bake small pieces straight into a spatial batch. Geometry is in metres, no per-frame
 * object transforms or thousands of separate draws for battens, rafters and roof tiles. */
export class Forms extends TollKit {
  private plasterRun = false;
  // The original Ascent plinth shares its tag and group but has no terraces.
  sunkenCourt = false;
  gateOpenings:Box3[]=[];
  wallWalkDoor?: Box3;
  private colors = new GrowBuf<Uint8Array>(Uint8Array);

  // Relief stones predate the Journey structures and can have no leg.
  // Use the forest road's verge, not the seed-specific rock IDs or a
  // global change to the pond, arena and climb silhouettes.
  private readonly forestBanks=new Set<number>();
  dressForest(walls:readonly Solid[],paths?:readonly LevelPath[]) {
    const roads=paths?.filter(p=>p.leg===2 && p.id.startsWith('forest-road'));
    if(!roads?.length) return;
    const forest=new WalkingPaths(roads);
    for(const s of walls) if(naturalRock(s) && s.leg===undefined) {
      const {min,max}=s.box;
      if(forest.overlaps((min.x+max.x)/2,(min.z+max.z)/2,12)) this.forestBanks.add(s.id);
    }
  }


  get vertexCount() { return this.points.length/3; }
  // Per-prop bounds and vertex span survive welding into a static cell.
  props:Occluder[]=[];
  markProp(draw:()=>void,decor?:Decor,walls:readonly Solid[]=[]) {
    const start=this.points.length;
    draw();
    if(this.points.length===start || (decor&&!propKind(decor))) return;
    const box=new T.Box3(),p=new T.Vector3();
    for(let i=start;i<this.points.length;i+=3) box.expandByPoint(p.fromArray(this.points.data,i));
    if(!decor||ghostProp(decor,walls,box))
      this.props.push(new Occluder(box,start/3,this.points.length/3,decor?.kind==='stoneLantern'));
  }
  protected scale = 1;

  protected add(g: T.BufferGeometry, color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    const a = g.attributes.position, base = this.points.length / 3;
    const mat = placed.makeRotationY(this.yaw).scale(stretch.setScalar(this.scale));
    mat.setPosition(this.origin);
    mat.multiply(piece.makeRotationZ(tilt).scale(stretch.set(w, h, d)).setPosition(x, y, z));
    const v = corner, [red, green, blue] = washBytes(color);
    // Local height on the wall foot and cap survives rotation and stepped runs.
    const foot=this.plasterRun && color==='#6e7478', ridge=this.plasterRun && color===tile;
    const finish = foot || ridge ? 1 : finishes.get(color) ?? 0;
    // Patina is baked linear RGB, including the wash on natural stone.
    const { patina, rim } = g.attributes;
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(mat);
      this.points.push3(v.x, v.y, v.z);
      if (foot || ridge) this.colors.push4(foot?0:64,Math.round((a.getY(i)+.5)*255),0,rim?finish+16*rim.getX(i):finish);
      else if (this.plasterRun && color===ivory) this.colors.push4(198,green,blue,finish);
      else if (patina) this.colors.push4(Math.round(T.MathUtils.clamp(patina.getX(i),0,1)*255),
        Math.round(T.MathUtils.clamp(patina.getY(i),0,1)*255),
        Math.round(T.MathUtils.clamp(patina.getZ(i),0,1)*255),rim ? finish+16*rim.getX(i) : finish);
      // Low nibble is still the material. Bit 4 marks the upper rim of a cap.
      else this.colors.push4(red,green,blue,rim ? finish+16*rim.getX(i) : finish);
    }
    const index = g.index;
    if (index) for (let i = 0; i < index.count; i++) this.indices.push(base + index.getX(i));
    else for (let i = 0; i < a.count; i++) this.indices.push(base + i);
  }

  protected capBox(color:string,x:number,y:number,z:number,w:number,h:number,d:number) {
    this.add(this.winter ? coping : unit,color,x,y,z,w,h,d);
  }

  protected box(color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0) {
    this.add(unit, color, x, y, z, w, h, d, tilt);
  }

  // A landing is solid all the way out to its four corners. Inset the lower
  // courses; split the top into flush strips so the tile strokes add no steps.
  private landing(y: number, w: number, h: number, d: number, measure=true, soffit=ink) {
    const start=this.indices.length;
    this.box(soffit, 0, y + .23 * h, 0, w, .46 * h, d);
    if(measure) this.recordRoof(start);
    this.box('#293746', 0, y + .6 * h, 0, w * .98, .28 * h, d * .98);
    const count = Math.max(1, Math.ceil(w / .38)), pitch = w / count;
    for (let j = 0; j < count; j++) {
      const x = (j + .5) * pitch - w / 2;
      this.box(j % 2 ? tileLight : tile, x, y + .87 * h, 0, pitch, .26 * h, d);
      if (j % 2 === 0) this.box(timber, x, y + .29 * h, 0, pitch * .47, .31 * h, d + .083);
    }
  }

  // Swept, overhanging eaves are only for non-colliding scenery.
  private eaves(y: number, w: number, h: number, d: number) {
    const start=this.indices.length;
    this.box(ink, 0, y, 0, w, .14, d);
    this.recordRoof(start);
    for (let j = 0; j < 5; j++) {
      const k = 1 - .124 * Math.sqrt(j * 3);
      const inset=j===0?.032:0;
      this.box(j === 0 ? '#263445' : tile, 0, y + (j + .5) * h / 5, 0, w * k-inset, h / 5, d * k-inset);
    }
    this.capBox(ink, 0, y + h, 0, w * .64, .14, d * .32);
    for (const side of [-1, 1]) {
      // Project the turned lip separately. Isolated tile ends between the
      // lips do not form a continuous roof in front of the pagoda.
      const lip=this.indices.length;
      this.box(ink, side * w * .45, y + .11, 0, w * .18, .14, d + .075, side * .23);
      this.recordRoof(lip);
      for (let i = -.45 * w; i < w * .46; i += .34) this.box('#566170', i, y + .10, side * d * .46, .08, .11, .12 * d);
    }
  }

  private templeCourt=false;
  // Only a dressed court has these: its kit draws through this batch.
  private garden?:GardenArt;
  private temple?:GardenBundle.TempleKit;
  private gardenFloor=0;
  private readonly stairRise=new Map<number,number>();
  private readonly treads=new Map<Solid,Box3>();
  private summerWalls:Solid[]=[];
  dressTempleCourt(walls:readonly Solid[],garden:GardenArt,lift=0) {
    const {GARDEN_PLAN}=this.garden=garden;
    this.gardenFloor=GARDEN_PLAN.floor+lift;
    this.temple=new garden.TempleKit(this,this.gardenFloor);
    this.temple.fitGarden(walls);
    this.summerWalls=walls.filter(s=>s.tag?.startsWith('summer-tower')||s.tag==='garden-ledge');
    // Only the new court has this gatehouse. Its north face gives us the
    // foot of the great stair, not the entrance or the archers' flight.
    const gate=walls.find(s=>s.tag==='temple-gatehouse');
    this.templeCourt=!!gate;
    this.stairRise.clear();
    this.treads.clear();
    if(!gate) return;
    // Each collision step extends under every higher one. Draw only the
    // exposed run, up to the next riser, including on the return flights.
    const steps=walls.filter(s=>s.tag==='court-stair'||s.tag==='summer-ruin-rubble'||s.tag==='pagoda-stair'||
      (s.tag==='walk-stair' && s.box.min.z>=GARDEN_PLAN.bounds.z0 && s.box.min.x>=GARDEN_PLAN.bounds.x0 && s.box.max.z<=GARDEN_PLAN.bounds.z0+8));
    steps.sort((s,t)=>s.box.max.y-t.box.max.y);
    for(const s of steps) {
      const {min:a,max:b}=s.box;
      const next=steps.find(t=>t.tag===s.tag && t.box.max.y>b.y && t.box.min.y===a.y &&
        t.box.min.x>=a.x && t.box.max.x<=b.x && t.box.min.z>=a.z && t.box.max.z<=b.z);
      if(!next) continue;
      const {min:c,max:d}=next.box;
      const min={...a},max={...b};
      for(const axis of ['x','z'] as const) {
        if(c[axis]>a[axis]) max[axis]=c[axis];
        if(d[axis]<b[axis]) min[axis]=d[axis];
      }
      this.treads.set(s,{min,max});
    }
    const flight=walls.filter(s=>s.tag==='court-stair' && s.material==='stone' &&
      s.box.min.z>=gate.box.max.z-.001).sort((a,b)=>a.box.max.y-b.box.max.y);
    for(const [i,s] of flight.entries()) {
      const previous=flight[i-1];
      const rise=previous ? s.box.max.y-previous.box.max.y : (flight[1]?.box.max.y??s.box.max.y+.3)-s.box.max.y;
      if(rise>0) this.stairRise.set(s.id,rise);
    }
  }

  private stairLight(w:number,h:number,d:number,rise:number) {
    // The solid extends back under every higher step. Replace its black
    // projecting coping with a flush stone nose, lit across the riser.
    const rim=Math.min(rise*.23,.065);
    this.capBox('#867871',0,h/2,0,w,h,d);
    const first=this.colors.length;
    this.yaw=Math.PI;
    this.add(panel,stairLight,0,h-rise*.5,d/2+.03,w-.08,rise-rim,1);
    this.yaw=0;
    const [red,green,blue]=washBytes(stairShade),pos=panel.attributes.position;
    for(let i=0;i<pos.count;i++) if(pos.getY(i)<0) {
      this.colors.data[first+i*4]=red;
      this.colors.data[first+i*4+1]=green;
      this.colors.data[first+i*4+2]=blue;
    }
  }

  protected festivalLantern(x:number,z:number) {
    this.box(ink,x,-.18,z,.046,.36,.046);
    this.add(silk,vermilion,x,-.77,z,.76,1.02,.76);
    for(const side of [-1,1]) {
      this.box(ink,x,-.77+side*.47,z,.34,.09,.34);
      this.box(lamp,x,-.77+side*.39,z,.4,.05,.4);
    }
    this.box('#bb2712',x,-1.44,z,.07,.32,.07);
    this.add(stone,lamp,x,-1.33,z,.14,.16,.14);
  }

  // The garden's five dwellings and their eaves each have their own solid.
  // Keep the screens flush with the wall-kick surfaces, even where torn.
  private gardenPagoda(w: number, h: number, d: number, roof: boolean) {
    if (roof) {
      const start = this.indices.length;
      // A tiled lid and dark soffit. Keep the turned profile in the fascia,
      // not in the height of the ledge. The final ridge has a taller block.
      const count = Math.ceil(w / .56), pitch = w / count;
      for (let i = 0; i < count; i++) {
        this.capBox(i % 2 ? tile : tileLight, (i + .5) * pitch - w / 2, h - .065, 0, pitch, .13, d);
      }
      // Exposed rafters in the shadow of the roof. Their underside is the
      // head-bump plane too, so the tile tips must not hang below it.
      for (let i = 0; i < count; i++) {
        const left = i * pitch - w / 2;
        this.box(ink, left + .38 * pitch, .045, 0, .76 * pitch, .09, d);
        this.box(timber, left + .88 * pitch, .045, 0, .24 * pitch, .09, d);
      }
      this.recordRoof(start);
      // One lamp per corner, tucked just beneath the existing eaves.
      if(this.templeCourt && h<1) for(const x of [-1,1]) for(const z of [-1,1])
        this.festivalLantern(x*(w/2-.65),z*(d/2-.65));
    }
    for (let face = 0; face < 4; face++) {
      this.yaw = face * Math.PI / 2;
      const span = face % 2 ? d : w, z = (face % 2 ? w : d) / 2;
      const paint = (color: string, left: number, right: number, low: number, high: number) =>
        this.add(panel, color, (left + right) / 2, (low + high) / 2, z, right - left, high - low, 1);
      if (roof && h > 1) {
        // The upper ridge has a narrow dark core and gold finial bands.
        for (let i = 0; i < 6; i++) {
          const rise = (h - .22) / 6, y = .09 + i * rise;
          paint(ink, -span / 2, span / 2, y, y + .8 * rise);
          paint('#bb8345', -span / 2, span / 2, y + .8 * rise, y + rise);
        }
        continue;
      }
      if (roof) {
        const n = Math.ceil(span / .46), cell = span / n;
        for (let i = 0; i < n; i++) {
          const x = i * cell - span / 2;
          const turn = Math.pow(Math.abs(2 * (i + .5) / n - 1), 5);
          const line = .09 + (h - .22) * (.26 + .51 * turn);
          paint(ink, x, x + cell, .09, line);
          paint(i % 2 ? '#566170' : tile, x, x + cell, line, h - .13);
        }
        continue;
      }
      // LEG4.pagoda tapers by one step per storey. Use the solid's X span
      // even for the shorter side faces, never a world position or spawn id.
      const tier = Math.round((11.84 - w) / 1.488);
      if (!this.templeCourt && tier > 0 && tier < 5) {
        this.weatheredScreens(span, h, z, tier, face);
        continue;
      }
      const bays = span < 11.2 ? 4 : 6, bay = span / bays;
      const sill = h - 2.73, lintel = h - 1.08;
      paint(timber, -span / 2, span / 2, 0, .18);
      paint(ink, -span / 2, span / 2, h - .28, h);
      for (let i = 0; i < bays; i++) {
        const a = bay * i - span / 2, b = a + bay, left = a + .11, right = b - .11;
        const door = face % 2 && Math.abs(i + .5 - bays / 2) < 1;
        paint(timber, a, left, .18, h - .28);
        paint(timber, right, b, .18, h - .28);
        paint(door ? wood : ivory, left, right, .18, sill);
        paint(timber, left, right, sill, sill + .16);
        const cell = (right - left) / 4;
        for (let j = 0; j < 4; j++) {
          const x = left + cell * j;
          if(this.templeCourt) {
            const glow=(i+tier)%3 ? amber : honey;
            const middle=(sill+.16+lintel)/2;
            paint(glow,x,x+cell-.042,sill+.16,middle-.024);
            paint(wood,x,x+cell-.042,middle-.024,middle+.024);
            paint(glow,x,x+cell-.042,middle+.024,lintel);
          } else paint(door && j < 3 ? '#263442' : i % 3 ? paper : ivory, x, x + cell - .042, sill + .16, lintel);
          paint(ink, x + cell - .042, x + cell, sill + .16, lintel);
        }
        paint(timber, left, right, lintel, lintel + .16);
        paint(ivory, left, right, lintel + .16, h - .28);
      }
    }
    this.yaw = 0;
  }

  private weatheredScreens(span: number, h: number, z: number, tier: number, face: number) {
    const rng = new Rng(tier * 937 + face * 79 + 27);
    // Adjacent patches share the torn edge. Move only the right-hand pair
    // of vertices, so dark recesses replace paper rather than overlap it.
    const paint = (color: string, l: number, r: number, bottom: number, top: number,
                   rightBottom = bottom, rightTop = top) => {
      const start = this.points.length;
      this.add(panel, color, (l + r) / 2, (bottom + top) / 2, z, r - l, top - bottom, 1);
      if (rightBottom === bottom && rightTop === top) return;
      const p = panel.attributes.position;
      for (let j = 0; j < p.count; j++) {
        if (p.getX(j) > 0) this.points.data[start + 3 * j + 1] = this.origin.y + (p.getY(j) > 0 ? rightTop : rightBottom);
      }
    };
    const bays = 4, pitch = span / bays, dark = '#171a20', soot = '#3f3532';
    const brokenBay = rng.int(0, bays - 1), sill = h - 2.73, lintel = h - 1.08;
    paint('#452023', -span / 2, span / 2, 0, .18);
    paint(ink, -span / 2, span / 2, h - .28, h);
    for (let i = 0; i < bays; i++) {
      const a = pitch * i - span / 2, b = a + pitch, l = a + .14, r = b - .14;
      const broken = i === brokenBay, wood = rng.pick(['#a0432a', '#813321', '#88381f', '#893824']);
      paint(wood, a, l, .18, h - .28);
      paint(broken ? soot : wood, r, b, .18, h - .28);
      const width = (r - l) / 4, worn = rng.pick(['#e8d9c6', '#c7b9a4', '#d5c4aa', '#e4dbc6']);
      paint('#56332d', l, r, sill, sill + .16);
      paint('#4a2e29', l, r, lintel, lintel + .16);
      for (let j = 0; j < 4; j++) {
        const x = l + width * j, end = x + width - .06, base = sill + .16;
        const torn = broken || rng.chance(.13 + tier * .085);
        const cut = () => torn ? rng.range(.36, sill - .06) : rng.range(.2, .32);
        const u = cut(), v = cut();
        paint(soot, x, x + width, .18, u, .18, v);
        paint(worn, x, x + width, u, sill, v, sill);

        // The one missing bay has a black interior and only scraps at the
        // lintel. Elsewhere preserve crossbars above the ragged paper edge.
        const tear = () => broken ? rng.range(lintel - .22, lintel - .03) : rng.range(base + .05, lintel - .16);
        let left = torn ? tear() : base, right = torn ? tear() : base;
        if (torn) paint(dark, x, end, base, left, base, right);
        if (!broken) for (let k = 1; k < 3; k++) {
          const bar = base + (lintel - base) * k / 3;
          if (Math.max(left, right) >= bar) continue;
          paint('#f5e6c8', x, end, left, bar, right, bar);
          paint('#826047', x, end, bar, bar + .035);
          left = right = bar + .035;
        }
        paint(broken ? soot : '#f5e6c8', x, end, left, lintel, right, lintel);
        paint(broken && j === 1 ? dark : ink, end, x + width, base, lintel);
        paint(broken || rng.chance(tier * .04) ? soot : worn, x, x + width, lintel + .16, h - .28);
      }
    }
  }

  private dwelling(y: number, w: number, h: number, d: number, railDepth=.18) {
    this.box(ivory, 0, y + h / 2, 0, w, h, d);
    const yaw = this.yaw;
    // Recessed paper screens with ink rails; the shorter ends have a split
    // indigo shop curtain. Keep the relief shallow even on playable towers.
    for (let face = 0; face < 4; face++) {
      this.yaw = yaw + face * Math.PI / 2;
      const span = face % 2 ? d : w, z = (face % 2 ? w : d) / 2;
      const bays = span < 7 ? 4 : 6, pitch = span / bays, top = y + h;
      const storey = Math.min(h, 3.55);
      for (const f of [.07, .24, .64]) this.box(timber, 0, top - f * storey, z, span-.08, .123, .134);
      for (let i = 0; i <= bays; i++) {
        const x = pitch * (i - bays / 2);
        this.box(timber, x, y + h / 2, z, .143, h-.026, .148);
        if (i === bays) break;
        const door = face % 2 && h < 5 && Math.abs(i + .5 - bays / 2) < 1;
        if (!door && i % 3 === 0) continue;
        const cx = x + pitch / 2;
        this.box(ink, cx, top - .437 * storey, z, pitch * .92, .393 * storey, .056);
        this.box(paper, cx, top - .437 * storey, z + .03, pitch * .82, .336 * storey, .024);
        if (door) {
          this.box(wood, cx, top - .82 * storey, z, pitch * .92, .36 * storey-.024, .07);
          this.box('#263442', cx, top - .305 * storey, z + .068, pitch * .95, .21 * storey, .025);
          this.add(stone, ivory, cx, top - .306 * storey, z + .083, .28, .28, .026);
        }
      }
      if (h > 5) for (const f of [.18, .45, .49]) this.box(ink, 0, y + h * f, z, span-.08, .19, railDepth);
    }
    this.yaw = yaw;
  }

  // Pack a radial lighting vector into RG and a cane-specific node phase
  // into B. Only the two bark finishes use these channels instead of tint.
  private stem(x: number, z: number, rx: number, rz: number, h: number, cane: boolean, phase: number) {
    const sides = cane ? 16 : 12, base = this.points.length / 3;
    // caneProfile maps .10 to soil and .51 to the first fork. Sample more
    // densely as the shaft straightens into the overlapping crown.
    const rings = cane ? [0,.10,.14,.19,.25,.31,.36,.41,.45,.48,.51,.75,1].map(t => h*t)
      : [0, Math.min(1.16, .48 * h), h];
    for (let j = 0; j < rings.length; j++) {
      // A subtle flare at the root, easing into rounded shoulders. Keep
      // the four cardinal points on the box; even at the crown the corner
      // cut is at most 40 mm on each axis.
      const bevel = Math.min(rx * .65, rz * .65, [.009, .037, .0399][j]);
      for (let i = 0; i < sides; i++) {
        const a = i * 2 * Math.PI / sides, nx = Math.cos(a), nz = Math.sin(a);
        let dx = nx * rx, dz = nz * rz;
        if (!cane && i % 3) {
          dx = Math.sign(nx) * (rx - (Math.abs(nx) < .7 ? bevel : 0));
          dz = Math.sign(nz) * (rz - (Math.abs(nz) < .7 ? bevel : 0));
        }
        this.points.push3(this.origin.x + x + dx, this.origin.y + rings[j], this.origin.z + z + dz);
        this.colors.push4(Math.round(127.5 * (nx + 1)), Math.round(127.5 * (nz + 1)), phase, cane ? 7 : 6);
        if (!j) continue;
        const top = base + j * sides, p = top + i, q = top + (i + 1) % sides;
        this.indices.push6(p - sides, p, q - sides, q - sides, p, q);
        if (j === rings.length - 1 && i > 0 && i < sides - 1) {
          this.indices.push6(top, q, p, base, base + i, base + i + 1);
        }
      }
    }
  }

  private footing(r:number,bottom:number,ground?:Heightfield) {
    // Cell corners and the boundary of the bounding square bound all
    // bilinear heights across the footprint, even on a grid crease.
    const {x,z}=this.origin;
    if(ground) {
      const {originX,originZ,cellSize}=ground.data;
      const cuts=(c:number,o:number)=>{
        const values=[c-r,c+r];
        for(let i=Math.ceil((c-r-o)/cellSize);o+i*cellSize<c+r;i++) values.push(o+i*cellSize);
        return values;
      };
      const zs=cuts(z,originZ);
      for(const px of cuts(x,originX)) for(const pz of zs) bottom=Math.min(bottom,ground.height(px,pz)-.075);
    }
    return bottom;
  }

  private lanternFoot(seed:number,ground?:Heightfield) {
    const y=this.origin.y;
    const bottom=this.footing(.49*this.scale,y-.21*this.scale,ground);
    this.toro(seed,(bottom-y)/this.scale);
  }

  /** Bake one crossing along the road, not the stepped collision proxies. */
  streamBridge(deck: LevelPath, slice: Solid, terrain?: Heightfield, sill=false) {
    const [a,b]=deck.points, span=distXZ(a,b), width=deck.width;
    const {min,max}=slice.box, h=max.y-min.y;
    const first=this.points.length;
    this.origin.set((a.x+b.x)/2,(a.y+b.y)/2-h,(a.z+b.z)/2);
    this.scale=1;
    this.yaw=yawOf(sub3(b,a));
    stoneCrossing(width,span,(g,c,x,y,z,w,t,d)=>this.add(g,c,x,h+y,z,w,t,d),sill);
    // Shear only the new vertices along the road grade. A pitched box
    // would move the bottom corners past the ends of the footprint.
    const grade=(b.y-a.y)/span, dx=Math.sin(this.yaw), dz=Math.cos(this.yaw);
    for(let i=first;i<this.points.length;i+=3) {
      const along=(this.points.data[i]-this.origin.x)*dx+(this.points.data[i+2]-this.origin.z)*dz;
      // The stone continues beyond the level span, dropping 17 cm over
      // the last metre. The hinge is a shared edge, not a rounded step.
      this.points.data[i+1]+=along*grade-(sill ? .17*Math.max(0,Math.abs(along)-span/2) : 0);
    }
    // A high corner still carries the player's feet at the original bank
    // height. Return the footing alongside the edging there, never across
    // the threshold. Keep its cap level rather than shearing it with the span.
    if(terrain) for(const end of [-1,1]) for(const side of [-1,1]) {
      const p=end<0?a:b, x=side*width/2;
      const bank=terrain.height(p.x+x*dz,p.z-x*dx);
      if(bank-p.y<=.055) continue;
      const y=bank-this.origin.y+.02, z=end*span/2;
      this.box(weatheredBank,x+side*.206,y-.092,z,.408,.184,.96);
      this.box(basalt,x+side*.19,y-.45,z,.374,.56,.91);
    }
    this.yaw=0;
  }

  gorgeStone(s:Solid, direction:-1|0|1) {
    const {min,max}=s.box;
    this.origin.set((min.x+max.x)/2,min.y,(min.z+max.z)/2);
    this.scale=1; this.yaw=0;
    const g=masonry(s,direction);
    this.add(g,basalt,0,0,0,1,1,1);
    g.dispose();
  }

  private readonly loose=new LooseSpans();

  private hunterStand(span: number, h: number, r: Rng) {
    const edge = span / 2, post = edge - .151; // include the tilt of the lashings
    const oak = [timber, wood, '#685047', '#765a47', '#594039', '#69584e'];
    // Close the skirting behind the planks. The seams across the top are
    // flush ink strips, not slots in the archer’s walkable surface.
    this.box(ink, 0, (h - .13) / 2, 0, span - .23, h - .13, span - .23);
    const seam = .013;
    let start = -edge;
    for (let i = 0; i < 9; i++) {
      const end = i === 8 ? edge : span * ((i + 1) / 9 - .5) + r.range(-.048, .048);
      const left = i ? start + seam : start;
      if (i) this.box(ink, 0, h - .065, start + seam / 2, span, .13, seam);
      this.box(r.pick(oak), 0, h - .065, (left + end) / 2, span, .13, end - left);
      start = end;
    }
    const rise = h - .91, run = span - .49;
    for (let side = 0; side < 4; side++) {
      this.yaw = side * Math.PI / 2;
      this.add(log, timber, post, (h - .13) / 2, post, .148, h - .13, .148);
      for (const y of [h - .365, .73]) {
        for (let i = -1; i <= 1; i++)
          this.add(log, i ? '#987652' : '#bc9766', post, y + i * .042, post, .149, .039, .149, i * .046);
        this.box('#73543e', post, y - .078, edge - .02, .047, .216, .037, .14);
      }
      this.box(timber, 0, h - .215, edge - .116, span - .38, .167, .15);
      const high = h - .29, count = Math.round(high / .235);
      let bottom = 0;
      for (let i = 1; i <= count; i++) {
        const y = i === count ? high : high * i / count + r.range(-.043, .043);
        const z = edge - r.range(.084, .105);
        this.box(r.pick(oak), 0, (y + bottom) / 2, z, span - .39, y - bottom - .013, .084);
        this.box('#382e2c', r.range(-.4, .4), y - .04, z + .045, r.range(.22, .9), .012, .006, r.range(-.024, .024));
        bottom = y;
      }
      this.box(timber, 0, .49 + rise / 2, edge - .037, Math.hypot(run, rise), .127, .071, Math.atan2(rise, run));
      for (let i = 0; i < 18; i++) {
        this.add(stone, i % 3 ? '#55613a' : '#828249', r.range(-.82, .82), r.range(.38, .605),
          edge - .053, r.range(.09, .31), r.range(.06, .23), .096, r.range(-.38, .38));
      }
    }
    this.yaw = 0;
  }

  solid(s: Solid, ground?:Heightfield) {
    const start=this.points.length/3;
    this.drawSolid(s,ground);
    // Only the original court roof needs a dry override. The gates have
    // no roofs of their own: the outer wall's coping runs straight across.
    const gate=this.templeCourt && s.material==='roof' && s.tag==='court-roof' && this.garden!.GARDEN_PLAN.berserkerGate;
    if(gate && s.box.min.x>=gate.x && s.box.max.x<=gate.back) {
      for(let i=4*start+3;i<this.colors.length;i+=4) this.colors.data[i]=21;
    }
    if(looseProp(s.tag)) this.loose.add(start,this.points.length/3);
  }

  private drawSolid(s: Solid, ground?:Heightfield) {
    if(s.group===2610 && s.tag?.startsWith('winter-find-')) return this.litter(winterSpur(s),true);
    if(ground && (s.tag==='waystation-cart'||s.tag==='waystation-firewood')) return this.litter(waystationLoad(s,ground),true);
    if(this.garden && (s.tag?.startsWith('summer-tower')||s.tag==='garden-ledge')) {
      const g=this.garden.summerTower(s,this.summerWalls,this.gardenFloor);
      if(g) {
        if(s.tag==='summer-tower-tree'||s.tag===this.garden.fallenTag) this.markProp(()=>this.litter(g,true));
        else this.litter(g,true);
        return;
      }
    }
    const { min: a, max: b } = this.treads.get(s) ?? s.box;
    const r = new Rng(s.id);
    // Older levels embed an entire pier flush in the last bay. Give its
    // stonework relief in the shared batch (including the walkable cap).
    // The 3 cm reveal clears the 23 mm pilasters. Don't bias the whole draw,
    // alter the collision box or expand the toll gate's vault clearance.
    const pier = s.tag==='wall-post' && s.group!==101;
    // The camp has thinner plank ends with 16 mm recessed backing.
    const reveal = pier ? .03 : s.tag==='wall-post' ? .022 : 0;
    const lift = s.tag==='wall-post' ? .018 : 0;
    const foot=s.material==='stone' ? 0 : lift; // stone foot fitted in rockJoints
    const w=b.x-a.x+2*reveal, d=b.z-a.z+2*reveal, h=b.y-a.y+lift+foot;
    this.origin.set((a.x+b.x)/2,a.y-foot,(a.z+b.z)/2); this.scale = 1; this.yaw = 0;
    // Authored keys don't survive the bake. Limit this to the fork and
    // rice camp (the latter moved when the keepers arrived).
    if (s.tag === 'lookout-deck' && s.material === 'wood' && s.leg === 2 &&
        Math.abs(w - 2.2) < .001 && Math.abs(d - w) < .001) {
      const at = (x: number, z: number) => Math.hypot(this.origin.x - x, this.origin.z - z) < .01;
      if (at(11.4, 40.6) || at(-15.5, 96) || at(-16, 103.6)) return this.hunterStand(w, h, r);
    }
    if (s.tag === 'log-pile') {
      const length = Math.max(w, d), depth = Math.min(w, d);
      this.yaw = w < d ? Math.PI / 2 : 0;
      const logs = logPile(length, h, depth, r);
      this.add(logs, ink, 0, 0, 0, 1, 1, 1);
      logs.dispose();
      this.box(ink, 0, (h - .15) / 2, 0, length - .09, h - .15, depth * .54);
      for (const side of [-1, 1]) for (const end of [-1, 1]) {
        const x = end * length * .327, z = side * (depth / 2 - .064), high = h - r.range(.35, .59);
        this.box(timber, x, high / 2, z, .155, high, .128);
        this.box('#bd9768', x, high, z, .151, .018, .126);
        for (const drop of [.14, .19, .24]) this.box('#96734a', x, high - drop, z - side * .011, .18, .038, .15);
      }
      this.yaw = 0;
      return;
    }
    if (s.tag === 'pagoda') return this.gardenPagoda(w, h, d, s.material === 'roof');
    const rise=s.tag==='court-stair' && this.stairRise.get(s.id);
    if(rise) return this.stairLight(w,h,d,rise);
    if(this.templeCourt && (s.tag?.startsWith('summer-ruin')||s.tag==='garden-ledge'||s.tag==='court-stair')) {
      const piece=this.garden!.summerRuin(s,w,h,d,this.gardenFloor);
      if(piece) {
        for(const g of [piece.stone,piece.growth]) {
          if(g.attributes.color) g.setAttribute('patina',g.attributes.color);
          this.add(g,lamp,0,0,0,1,1,1);
          g.dispose();
        }
        return;
      }
    }
    if(this.templeCourt && this.temple!.courtPiece(s,w,h,d)) return;
    // Draw the complete lantern from the shaft. The rim and cap only
    // supply the two landing heights of the same carved stone.
    if((s.tag==='toro-eave'||s.tag==='toro-cap') && s.shape==='cylinder') return;
    // The stoneLantern decor draws these whole; their bodies are not drawn
    // (the tea house's two, 'lantern', stood as plain pillars round their lamps).
    if((s.tag==='stone-lantern'||s.tag==='lantern') && s.shape==='cylinder') return;
    if(s.tag==='toro' && s.shape==='cylinder') {
      this.scale=Math.min(w,d)/.44;
      // The swept rim blocks from 2 m up, above the uphill approach.
      this.origin.y=b.y-2*this.scale;
      this.lanternFoot(s.id,ground);
      return;
    }
    if(s.tag==='brazier') {
      // Iron fire basket. The grate is just below the walkable lip. Fit the
      // feet and all four corners to the solid, not the animated fire's scale.
      this.origin.set(0,0,0);
      const start=this.points.length;
      // grounded() includes a buried foundation. Extend only the plinth
      // through it; the fire and the ironwork sit in the top metre.
      const height=Math.min(h,1), sink=h/height-1;
      this.box('#464149',0,.068-sink/2,0,.8,.136+sink,.8);
      // Tile each collision face edge to edge. The glow between iron bars
      // is a solid backing, not a hole through the player's cover.
      const strip=(color:string,lo:number,hi:number,left=-.4,right=.4)=>
        this.add(panel,color,(left+right)/2,(lo+hi)/2,.4,right-left,hi-lo,1);
      for(let i=0;i<4;i++) {
        this.yaw=i*Math.PI/2;
        strip(ink,.136,.176);
        strip('#a86e3f',.176,.2);
        strip('#514e55',.2,.55,-.31,.31);
        strip('#302c34',.2,.55,-.4,-.31);
        strip('#302c34',.2,.55,.31,.4);
      }
      const hot=this.colors.length;
      this.box('#a23919',0,.802,0,.65,.331,.65);
      for(let i=0;i<4;i++) {
        this.yaw=i*Math.PI/2;
        strip('#251e25',.55,.584);
        strip('#c28145',.584,.618);
        strip(ink,.618,.855,-.4,-.296);
        strip(ink,.618,.855,.296,.4);
        for(let j=0;j<6;j++) {
          const x=j*.108-.296;
          strip('#a23919',.618,.855,x,x+.052);
          if(j<5) strip('#34282a',.618,.855,x+.052,x+.108);
        }
        strip('#654031',.855,.906);
        strip('#b37d4b',.906,.93);
        this.box(ink,0,.965,.362,i%2 ? .648 : .8,.07,.076);
      }
      this.yaw=0;
      for(let i=0;i<25;i++) this.add(stone,r.pick(['#4b2722','#ed722f','#ffbb48','#511a17']),
        (i%5-2)*.127,.968,(Math.floor(i/5)-2)*.127,.157,r.range(.045,.058),.15,r.range(-.1,.1));
      // Bit 4 on the lamp finish means hot iron, not a snow-collecting rim.
      for(let i=hot+3;i<this.colors.length;i+=4) this.colors.data[i]=21;
      for(let i=start;i<this.points.length;i+=3) {
        this.points.data[i]=(a.x+b.x)/2+this.points.data[i]*w/.8;
        this.points.data[i+1]=b.y+(this.points.data[i+1]-1)*height;
        this.points.data[i+2]=(a.z+b.z)/2+this.points.data[i+2]*d/.8;
      }
      return;
    }
    this.plasterRun=s.tag==='temple-wall';
    const start=this.points.length;
    // The court splits the long plaster wall into three collinear bays.
    // Remove the landmark's 12 mm lap at both ends of each split.
    const flush=this.templeCourt && this.plasterRun && a.z>=906 && a.z<=912 && a.x===-22 && d>w;
    const built=this.tollSolid(s,w,h,d,r) || this.landmark(s,w,h,flush?d-.024:d);
    // The 12 mm lap hides wall-to-wall joints. Stop it flush where the
    // wall meets a moving leaf instead, preserving every other corner.
    if(this.plasterRun) for(const {min,max} of this.gateOpenings) {
      const span=max.x-min.x>=max.z-min.z?'x':'z',normal=span==='x'?'z':'x';
      if(a.y>=max.y||b.y<=min.y||a[normal]>=max[normal]||b[normal]<=min[normal]) continue;
      const left=Math.abs(b[span]-min[span])<.001;
      if(!left&&Math.abs(a[span]-max[span])>=.001) continue;
      for(let i=start+(span==='x'?0:2);i<this.points.length;i+=3)
        this.points.data[i]=left?Math.min(this.points.data[i],min[span]):Math.max(this.points.data[i],max[span]);
    }
    this.plasterRun=false;
    if (built) return;
    if(s.group===103 && s.material==='stone') {
      if(s.tag==='ronin-terrace'||s.tag==='ronin-stair'||(s.tag==='plinth'&&this.sunkenCourt)) {
        for(const g of shrineStage(s,w,h,d)) {
          this.add(g,'#626962',0,0,0,1,1,1);g.dispose();
        }
        return;
      }
      if(s.tag==='ronin-rock') {
        const g=stele(w,h,d);
        this.add(g,shrineRock,0,0,0,1,1,1);g.dispose();
        return;
      }
    }
    // Only shallow river treads have room for a flared, submerged apron.
    // Deep landings and narrow slots keep the vertical contact profile.
    const ford=s.leg===2 && w<=1.25 && d<=1.25 && h>.38 && h<1.7;
    if(s.tag==='stepping-stone' && s.shape==='cylinder' && (s.group===1320||ford)) {
      const g=steppingStone(Math.min(w,d)/2,h,s.id);
      this.add(g,basalt,0,0,0,1,1,1);g.dispose();
      return;
    }
    // The bridge at the forest gorge (group 9640) runs along X, even
    // where only a plank or two survive between the bank and the break.
    const gorgeSpan=s.leg===4 && s.tag==='bridge-span' && s.group===9640;
    if((gorgeSpan || s.leg===2 && s.tag==='bridge') && s.material==='wood') {
      // Warm replacement timbers on the brook and court crossings. Sink
      // the pitch bed, but leave each board flush with the walking plane.
      const alongX=gorgeSpan || w>d;
      if(alongX) this.yaw=Math.PI/2;
      const span=alongX?w:d,width=alongX?d:w,n=Math.ceil(span/.35),step=span/n;
      const bed=h-.012;
      this.box(ink,0,bed/2,0,width-.026,bed,span-.018);
      for(let i=0;i<n;i++) {
        const z=step*(i+.5)-span/2;
        this.box(r.pick(boards),0,h-.041,z,width,.082,step-.015);
        for(const side of [-1,1]) {
          const pin=side*(width*.5-.153+r.range(-.016,.016));
          this.add(log,ink,pin,h-.005,z,.032,.023,.032);
        }
      }
      for(const side of [-1,1]) this.box(timber,side*(width*.5-.071),h*.38,0,.145,h*.71,span-.062);
      this.yaw=0;
      return;
    }
    if(s.tag==='ford-paving') {
      // No raised curb across the wading line. The water wash carries
      // the joints where the entire top is below the opaque surface.
      this.box('#7a837b',0,h/2,0,w,h,d);
      return;
    }
    if (s.tag === 'trunk' && h > Math.max(w, d)) {
      if (s.material === 'bamboo') {
        const radius = Math.min(w, d) / 2;
        this.stem(0, 0, radius, radius, h, true, r.int(0, 255));
      } else this.stem(0, 0, w / 2, d / 2, h, false, r.int(0, 255));
      return; // No projecting cliff grips on narrow trunks.
    } else if (s.material === 'roof') this.landing(0, w, h, d, s.tag!=='village-roof', s.tag==='watch-bay-roof' ? '#797f81' : ink);
    // The shrine's end piers stand 6 cm proud plus 3 cm of stone relief.
    // Recess the black rails behind that face instead of drawing 9 cm of trim.
    else if (s.tag === 'shrine-wall') this.dwelling(0, w, h, d, .12);
    else if (s.tag === 'house' || (s.material === 'plaster' && (s.tag === 'woodshed' || s.tag === 'tower'))) this.dwelling(0, w, h, d);
    // Plaster alone doesn't imply a building: screens have no doors or windows.
    else if (s.material === 'plaster') this.box(ivory, 0, h / 2, 0, w, h, d);
    else if (s.material==='rock' && s.shape!=='cylinder' && (s.tag==='runnable' || s.tag==='grab')) {
      if(cutWall(s)) {
        const g=cutRock(w,h,d,s.id);
        this.add(g,cut,0,0,0,1,1,1);g.dispose();
      } else this.box(strata,0,h*.5,0,w,h,d);
    } else if (s.material === 'rock') {
      if(s.tag==='rock-face-cap' || s.tag==='gorge-cap' || (s.tag==='ledge-cap' && s.slideTop)) {
        const g=crestRock(w,h,d,s.id);
        this.add(g,scarp,0,0,0,1,1,1);g.dispose();return;
      }
      if(naturalRock(s)) {
        const radius=Math.min(w,d)*.5;
        this.origin.y=this.footing(radius,a.y,ground);
        const snowy=this.winter && s.leg===4 && s.climbable;
        const forest=this.forestBanks.has(s.id) || snowy,height=b.y-this.origin.y;
        const g=forest?forestRock(radius,height,s.id):
          fracturedRock(radius,height,s.id,Math.max(Math.abs(this.origin.x),Math.abs(this.origin.z))+radius,s.leg===2);
        this.add(g,snowy?winterBank:forest?forestBank:s.leg===2?weatheredBank:bankStone,0,0,0,1,1,1);g.dispose();
        if(forest && !snowy && radius>1.3 && b.y-a.y>2.4) this.forestShoulder(s,radius);
        return;
      }
      // Stepping stones and parkour landings retain their full contact plane.
      const g=s.shape==='cylinder' ? roundBoulder(Math.min(w,d)*.5,h,s.id) : boulder(w,h,d,s.id,'landing');
      this.add(g,s.shape==='cylinder'?basalt:shale,0,0,0,1,1,1);g.dispose();
    } else if (s.material === 'earth') {
      const g = new T.BoxGeometry(w, h, d, Math.min(28, Math.ceil(w * .65) + 2), Math.min(12, Math.ceil(h * .65) + 1), Math.min(28, Math.ceil(d * .65) + 2));
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const rim = Math.min(.14, w * .1, d * .1);
        const noise = Math.sin(127.31 * x + 85.7 * y + 27.14 * z + s.id);
        const corner = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z));
        const cut = Math.max(0, rim + Math.min(Math.abs(x) - w / 2, Math.abs(z) - d / 2));
        const relief = (noise * rim * .58 - cut * .66) * (1 - .6 * (y / h + .5));
        // Only the landing cap reaches the collision plane; bury the top ring inside it.
        const inset = Math.min(.03, h * .2);
        const lift = Math.abs(corner) < .01 && y < h * .49 ? noise * rim * .28 : 0;
        p.setXYZ(i, x + Math.sign(x) * relief, Math.min(y + lift, h / 2 - inset), z + Math.sign(z) * relief);
      }
      this.add(g, '#b1aa95', 0, h / 2, 0, 1, 1, 1);
      this.box('#d4d3c6', 0, h - .03, 0, w, .06, d);
    } else if (s.material === 'stone') {
      const { cap, halfTrim, end, broad } = stoneLedge(h, s.tag);
      this.box('#87909b', 0, (h-cap) * .5, 0, w, h-cap, d);
      if (w < d) this.yaw = Math.PI / 2;
      const width = Math.max(w, d), depth = Math.min(w, d);
      for (let j = .5; j < h - cap; j += .65) {
        this.box('#505a65', 0, j, 0, width + .03, .036, depth + .04);
        for (let i = -width / 2 + r.range(.35, 1.4); i < width / 2; i += r.range(1.2, 2.3)) {
          // A vertical mortar joint spans the full depth. Omit the last one if
          // its 17 mm half-width would land on the end face (also after yaw).
          if ((s.tag === 'lintel' || s.tag === 'granary') && i + .017 > width / 2 - .01) continue;
          const seam = Math.min(.62, j - .022);
          this.box('#535962', i, j - .01 - seam / 2, 0, .034, seam, depth + .045);
        }
      }
      // A continuous head stone stands proud of the wall's 8 cm drip edge.
      // The narrow stone strips flanking the vine abut the cliff block.
      // End their coping flush so its rim doesn't overlap the block's rim.
      const flushEnd=s.tag==='cliff' && depth<.2;
      this.capBox(tile, 0, h - cap / 2, 0, width + (flushEnd ? 0 : pier ? .13 : 2*end.cap), cap, depth + (pier ? .13 : 2*broad.cap));
      // The five 30 cm treads wrap the back of gate 11 on three sides.
      // Mark their vertices, not a region of the screen: the door, player
      // and deck keep their full contours even when they overlap the steps.
      const door = this.wallWalkDoor;
      const reach = 5 * .3 + .001;
      const fine = this.winter && s.tag === 'walk-stair' && door && a.z >= door.max.z &&
        b.z <= door.max.z + .15 + reach && a.x >= door.min.x - reach && b.x <= door.max.x + reach;
      this.box(fine ? '#65717d' : ink, 0, h - cap, 0, width + (pier ? .14 : 2*end.trim), 2*halfTrim, depth + (pier ? .14 : 2*broad.trim));
      if (fine) for (let i = start / 3 * 4 + 3; i < this.colors.length; i += 4) this.colors.data[i] |= 64;
      if (cap > .1) for (let x = -width / 2; x < width / 2; x += .32) this.box('#647080', x, h, 0, .1, .085, depth + .15);
    } else {
      // Short arched-bridge sections meet at the end plane. No wrapping
      // corner posts through the next course or through the rail above it.
      if(s.group===2002 && s.tag==='beam') {
        this.box(wood,0,h*.41,0,w,h*.82,d);
        this.box(timber,0,h*.91,0,w+.038,h*.18,d);
        return;
      }
      const rail = s.tag === 'beam' && Math.min(w, d) <= .2 && Math.max(w, d) > 5;
      const cap = s.tag === 'gate' ? Math.min(.41, h * .25) : rail ? .18 * h : 0;
      const body = h - cap;
      this.box(s.material === 'bamboo' ? '#545756' : wood, 0, body / 2, 0, w, body, d);
      if (s.tag === 'gate') {
        this.landing(body, w, cap, d);
        this.box(ink, 0, .19, 0, w, .38, d + .14);
        for (const side of [-1, 1]) {
          this.box('#61392b', side * (w / 2 - .19), body * .5, 0, .38, body, d + .1);
          this.box(ink, 0, body * .51, side * (d / 2 + .02), w * .41, Math.min(.97, body * .7), .06);
          for (let j = -1; j <= 1; j++) this.add(stone, '#cc9b56', j * w * .11, body * .51, side * (d / 2 + .06), .22, .35, .07, j * .38);
        }
      } else if (rail) {
        if (w < d) this.yaw = Math.PI / 2;
        const span = Math.max(w, d), thick = Math.min(w, d), posts = Math.ceil(span / 2.4);
        this.box(ink, 0, h * .91, 0, span, h * .18, thick + .088);
        this.box(timber, 0, h * .22, 0, span, h * .1, thick + .06);
        for (let i = 0; i <= posts; i++) {
          const x = (i / posts - .5) * (span - .2);
          this.box('#862d1d', x, h * .435, 0, .156, h * .87, thick + .126);
          this.box(ink, x, h * .95, 0, .20, h * .16, thick + .158);
        }
      } else if (s.tag === 'bridge') {
        // Each short section of the arched bridge spans the whole path.
        // Run the boards across it, not lengthwise into the next section.
        const alongX=s.group!==2002 && w>d;
        if (alongX) this.yaw = Math.PI / 2;
        const len = alongX?w:d, wide = alongX?d:w;
        const planks = Math.ceil(len / .32), spacing = len / planks;
        // Keep the random ends at least 1 cm inside the 7 cm edge strip.
        for (let i = 0; i < planks; i++) this.box(r.pick(planking), 0, h, (i + .5) * spacing - len / 2, wide + r.range(.03, .12), .06, spacing * .93);
        for (const side of [-1, 1]) this.box(ink, side * wide / 2, h - .08, 0, .14, .15, len-.024);
      } else {
        const inset=Math.min(.024,h*.2);
        for (const side of [-1, 1]) for (const end of [-1, 1]) {
          this.box(timber, side * (w / 2 - .07), h / 2, end * (d / 2 - .07), .18, h-inset, .18);
          this.box(timber, 0, (side + 1) * (h - .16) * .5 + .08, end * d / 2, w-.04, .15, .09);
        }
        if (s.tag === 'crate') for (const side of [-1, 1]) this.box(timber, 0, h / 2, side * d / 2, Math.hypot(w, h) * .9, .18, .1, Math.atan2(h, w));
      }
    }
    if (s.climbable && s.shape!=='cylinder') {
      this.yaw = 0;
      for (const side of [-1, 1]) {
        for (let y = .62; y < h - .17; y += .89) {
          for (let x = -w / 2 + .36; x < w / 2 - .16; x += 3.7) this.box('#e1ded2', x, y, side * (d / 2 + .058), .48, .05, .04, side * .22);
          for (let z = -d / 2 + .36; z < d / 2 - .16; z += 3.7) this.box('#e1ded2', side * (w / 2 + .058), y, z, .04, .05, .48);
        }
      }
    }
  }

  /** Soft growth, not extra stone. Wrap little pads over the shoulders,
   * leaving the centre, chalked ledges and pond crossings entirely free. */
  moss(s: Solid, field?: Heightfield) {
    const { min, max } = s.box, w=max.x-min.x, d=max.z-min.z;
    if(cutWall(s) || s.group===2003 || s.tag==='stepping-stone' || Math.min(w,d)<.84 || max.y-min.y<.7) return;
    if(this.winter && s.leg===4 && s.climbable && naturalRock(s)) return;
    if(s.shape==='cylinder') return this.roundMoss(s);
    const bank=s.tag==='outcrop'||s.tag==='rock';
    if(bank && field) this.bank(s,field);
    const r=new Rng(s.id*313+11);
    this.origin.set((min.x+max.x)*.5,max.y,(min.z+max.z)*.5); this.scale=1;
    for(let j=0;j<4;j++) {
      this.yaw=j*Math.PI*.5;
      const span=(j%2?d:w), edge=(j%2?w:d)*.5;
      const reach=r.range(.22,.65)*Math.min(4,span), depth=r.range(.14,.36);
      // A tuft of bent blades at the wet end, not a level green border.
      // Blades are attached to the stone and grow away from the landing.
      const fronds=new Strokes(false,r);
      const end=(s.tag==='runnable'||s.tag==='grab') && span<2*edge;
      // Long run-ups are seen end-on from camp. Drape the short ends
      // only; the two broad faces carry their own banners and grips.
      const clumps=end ? 5 : bank ? r.int(1,3) : 1;
      for(let k=0;k<clumps;k++) {
        const size=end ? r.range(1.1,2.2) : bank ? r.range(.57,1) : 1;
        const along=bank ? (k ? span*r.range(.14,.85) : r.range(.04,.19)) : span*k/clumps+.13;
        const root=new T.Vector3(span*.5-along,0,edge-.016);
        if(bank) {
          // Interlocking wet pads on the inside rim, then a broken fringe
          // trailing down the exposed corner. Keep the middle bare slate.
          const tall=max.y-min.y>3 && span>2;
          const trail=Math.min((max.y-min.y)*.67,r.range(.41,2.2)*(k ? .4 : 1));
          if(tall && !k) {
            // Sweeping fans and pendant stems break the longer uninterrupted
            // edges of high banks without adding any walkable overhang.
            const drop=Math.min((max.y-min.y)*.79,r.range(1.2,3.24));
            let last=root;
            for(let n=1;n<=15;n++) {
              const a=n/15, side=.21*Math.sin(a*7), extent=(1.15-a)*.41;
              const p=root.clone().add(new T.Vector3(side,-a*drop,.19+.1*Math.sin(a*5)));
              fronds.stem(last,p,.033,.018);
              for(const sign of [-1,1]) {
                const tip=p.clone().add(new T.Vector3(sign*extent,r.range(-.27,.04),extent*.68));
                fronds.ivy(p,tip,sign*.71,extent*.36,moss);
              }
              last=p;
            }
            for(let n=0;n<12;n++) {
              const tip=root.clone().add(new T.Vector3(r.range(-.62,.62),r.range(-.19,.45),r.range(.09,.48)));
              fronds.blade(root,tip,n,.074,moss);
            }
          }
          for(let y=0;y<trail;y+=.115) {
            const a=.16*(1-y/trail)*r.range(.59,1.12);
            const at=root.clone().add(new T.Vector3(.13*Math.sin(y*8),-y,.068));
            fronds.pad(at,a*1.56,a*.72+.025,a*.9,moss,7);
            for(const sign of [-1,1]) {
              const tip=at.clone().add(new T.Vector3(sign*(a+.06),-.17,a*.9));
              fronds.blade(at,tip,sign*.85,.057,moss);
            }
          }
          const patch=Math.min(span-along,r.range(.29,1.23));
          for(let u=0;u<patch;u+=r.range(.063,.148)) {
            const size=r.range(.023,.097)*(1-.5*u/patch);
            fronds.pad(new T.Vector3(root.x-u,0,edge-.032),.154,size,.112,moss,6);
          }
        }
        for(let i=0;i<9;i++) {
          const side=r.range(-.88,.88), len=r.range(.18,.52)*size;
          const tip=root.clone().add(new T.Vector3(side*len,r.range(-.16,.37)*size,len*(1-Math.abs(side)*.75)));
          fronds.blade(root,tip,Math.atan2(tip.z-root.z,tip.x-root.x),size*r.range(.025,.062),moss);
        }
        if(end) {
          const drop=Math.min((max.y-min.y)*.65,r.range(.4,2.1));
          for(let y=0;y<drop;y+=.17) {
            const at=root.clone().add(new T.Vector3(.11*Math.sin(4*y),-y,.057));
            const radius=.34*(1-.68*y/drop);
            fronds.pad(at,radius,.23,radius,moss,6);
          }
        }
      }
      const blades=fronds.finish();
      this.add(blades,moss,0,0,0,1,1,1); blades.dispose();
      for(let u=0;u<reach;u+=r.range(.075,.16)) {
        const x=span*.5-.09-u, radius=r.range(.18,.45)*(1-.46*u/reach);
        const pad=depth*(1-.8*u/reach)*r.range(.38,1.14);
        this.add(stone,moss,x,-.015,edge-.064,radius,pad,.25,r.range(-.38,.38));
        this.add(stone,moss,x,-pad*.58,edge-.014,radius*.72,pad*1.88,.21,r.range(-.4,.4));
        if(u<reach*.44 && r.chance(.72)) {
          const trail=Math.min(max.y-min.y-.14,r.range(.17,.91));
          this.add(stone,moss,x,-trail*.48,edge+.006,radius*.61,trail*1.23,.22,r.range(-.2,.2));
        }
      }
    }
    this.yaw=0;
  }

  /** Broken, overgrown skyline on the runnable escarpment. Keep all soft
   * growth on the crown or in the top fifth, well clear of the chalk. */
  runCrest(s:Solid) {
    const {min,max}=s.box, w=max.x-min.x, d=max.z-min.z;
    const half=Math.min(w,d)*.5, span=Math.max(w,d), h=max.y-min.y;
    const r=new Rng(s.id+481),growth=new Strokes(false,r);
    this.origin.set((min.x+max.x)/2,max.y,(min.z+max.z)/2);
    this.scale=1;this.yaw=w>d?0:Math.PI/2;
    for(const side of [-1,1]) {
      for(let t=.18;t<span;t+=r.range(1.72,4.1)) {
        const x=span*.5-t, z=side*(half-.08), length=r.range(.48,1.27);
        const root=new T.Vector3(x,-.024,z);
        for(let j=0;j<6;j++) {
          const at=root.clone();at.x-=length*j/6;
          const mass=(1-j*.12)*r.range(.22,.46);
          growth.pad(at,mass,mass*.68,mass*.94,moss,6);
          if(j%2===0) {
            const tip=at.clone().add(new T.Vector3(r.range(-.38,.29),r.range(.24,.61),r.range(-.34,.2)));
            growth.blade(at,tip,j,.054,moss);
          }
        }
        const drop=Math.min(.19*h,r.range(.39,1.91));
        for(let j=1;j<=6;j++) {
          const width=.27*(1-j*.12);
          const tip=new T.Vector3(x+.17*Math.sin(j*1.41),-drop*j/6,side*(half+.065));
          growth.ivy(root,tip,.41*j,width,moss);
          root.copy(tip);
        }
      }
    }
    if(s.leg===3&&h>12) {
      // The exposed end of the slot needs the same broken skyline as its
      // cheeks. Rootlets follow the short end, never the long kick plane.
      for(const end of [-1,1]) for(let i=0;i<5;i++) {
        const x=span*.5*end,z=(i-2)*.39*half,drop=h*r.range(.23,.92);
        let root=new T.Vector3(x-end*.04,-.03,z);
        for(let j=1;j<=14;j++) {
          const tip=new T.Vector3(x+end*r.range(.044,.09),-drop*j/14,z+.085*Math.sin(j*.9+i));
          // Contiguous ribbons, not faceted stems with overlapping collars.
          growth.ivy(root,tip,r.range(-.58,.58),.068-.003*j,'#524438');
          if(r.chance(.68)) growth.ivy(root,tip,r.range(.86,1.94),.26-.011*j,moss);
          root=tip;
        }
      }
      // Isolated autumn sprays catch the light near the rim. They are
      // welded with the crest, rather than streamed in with near detail.
      for(const side of [-1,1]) for(let t=.4;t<span;t+=r.range(5,10)) {
        const x=span*.5-t,y=-r.range(1.4,6.4);
        const hue=r.pick(['#a84e1d','#9c3621','#bd752c']);
        const branch=new T.Vector3(x,y,side*(half-.09));
        for(let i=0;i<3;i++) {
          const tip=branch.clone().add(new T.Vector3(r.range(-1.9,1.6),r.range(-.48,.98),side*r.range(.33,.94)));
          growth.stem(branch,tip,.064,.015,'#382a22',5);
          growth.pad(tip,.46,.23,.36,hue,7);
          for(let j=0;j<5;j++) {
            const tuft=tip.clone().add(new T.Vector3(.44*Math.sin(j*2.4),r.range(-.14,.18),.32*Math.cos(j*2.4)));
            growth.pad(tuft,r.range(.17,.34),.12,.21,hue,5);
          }
        }
      }
    }
    const g=growth.finish();
    if(s.leg===3) g.setAttribute('patina',g.attributes.color);
    this.add(g,moss,0,0,0,1,1,1);g.dispose();
    this.yaw=0;
  }

  /** A windswept shrub growing out of a fissure. Only foliage and roots
   * can spill past the rim. Bake it with the rock, never the near scree. */
  private forestShoulder(s:Solid, radius:number) {
    const r=new Rng(377*s.id+91), f=new Strokes(false,r), phase=r.range(-.75,.75);
    const v=(a:number,d:number,h:number)=>new T.Vector3(Math.sin(a)*d,h,Math.cos(a)*d);
    const root=v(phase,.79*radius,-.12), elbow=v(phase-.23,radius-.13,.68);
    f.stem(root,elbow,.115,.069,'#392d27',5);
    for(const [a,d,h] of [[-.15,.83,1.1],[.24,.29,1.46],[-.51,.08,.58]]) {
      const tip=v(phase+a,radius+d,h);
      f.stem(elbow,tip,.063,.022,'#382723',5);
      for(let i=0;i<6;i++) {
        const tuft=tip.clone().add(v(i*2.4,.33,r.range(-.1,.15)));
        f.pad(tuft,r.range(.31,.59),r.range(.13,.24),.42,r.pick(['#435334','#586338','#273e2c']),6);
      }
    }
    // Broken, oblique curtains in the shade, with the long ends bending
    // back into the stone instead of a bright level line around its top.
    for(const a of [phase,phase+2.41,phase+1.09]) {
      for(let j=-2;j<=2;j++) {
        const theta=a+.25*j/radius, q=(1-.21*Math.abs(j))*r.range(.61,1.16);
        let anchor=v(theta,radius-.28,-.06);
        const length=q*Math.min(r.range(1.4,3.62),(s.box.max.y-s.box.min.y)*.72);
        for(let i=0;i<=6;i++) {
          const t=i/6, w=.29*q*(1-.7*t);
          const end=v(theta+.46*t+.072*Math.sin(i),radius+.09-.15*t,.12*q-length*t);
          f.ivy(anchor,end,theta,w,'#273626');
          f.pad(end,w,.71*w,w,i>3?'#22302a':'#303f27',7);
          for(const sign of [-1,1]) f.blade(end,end.clone().add(v(theta+sign,w*1.3,-w)),theta,w*.42,'#3c502d');
          anchor=end;
        }
      }
    }
    const g=f.finish();g.setAttribute('patina',g.attributes.color);
    this.add(g,moss,0,s.box.max.y-this.origin.y,0,1,1,1);g.dispose();
  }

  /** Choose the wet lip and two exposed ends, not a collar per solid. */
  outcropDetail(patch:readonly Solid[],field:Heightfield,pass:'bank'|'chips'|'all'='all') {
    const selected=new Set<Solid>();
    let ceiling=Infinity;
    for(const s of patch) ceiling=Math.min(ceiling,s.box.max.y-.09);
    for(const angle of [-.9,1.3,3.55]) {
      const x=Math.cos(angle),z=Math.sin(angle);
      let best=-Infinity,rock=patch[0];
      for(const s of patch) {
        const {min,max}=s.box;
        const reach=(min.x+max.x)*x+(min.z+max.z)*z+Math.min(max.x-min.x,max.z-min.z);
        if(reach>best) {best=reach;rock=s;}
      }
      if(selected.has(rock)) continue;
      selected.add(rock);
      if(pass!=='bank') this.moss(rock,field);
      this.scree(rock,field,ceiling,pass);
    }
  }

  private roundMoss(s:Solid) {
    const {min,max}=s.box, r=new Rng(s.id*3769);
    const radius=Math.min(max.x-min.x,max.z-min.z)*.5;
    const cx=(min.x+max.x)*.5,cz=(min.z+max.z)*.5;
    const f=new Strokes(false,r);
    this.origin.set(0,0,0);this.yaw=0;this.scale=1;
    const phase=r.range(0,6.28);
    if(s.leg===2 && naturalRock(s) && radius>.72) {
      // Uneven mats spilling off two shoulders, not a concentric ring.
      // The common radial clamp below also clips the hanging leaf tips.
      const at=(angle:number,distance:number,y:number)=>new T.Vector3(cx+distance*Math.sin(angle),y,cz+distance*Math.cos(angle));
      for(const side of [phase,phase+2.64]) {
        for(let i=-2;i<=2;i++) {
          const size=1-.33*Math.abs(i),a=side+i*.27/radius;
          const drop=Math.min((max.y-min.y)*.62,r.range(1.14,2.62))*size;
          const root=at(a,radius-.21,max.y-.028);
          f.pad(root,.35*size,.21*size,.35*size,moss,7);
          const blade=at(a+r.range(-.2,.2),radius-.09,max.y+r.range(.22,.54)*size);
          f.blade(root,blade,a,.069,moss);
          for(let j=0;j<=6;j++) {
            const t=j/6,angle=a+.28*Math.sin(j*.64)/radius,width=.24*(1-t*.62)*size;
            const tip=at(angle,radius-.015,max.y-.077-drop*t);
            f.ivy(root,tip,angle,width,moss);
            if(j<5) f.pad(tip,width,width*1.34,width,moss,5);
            root.copy(tip);
          }
        }
      }
    }
    // Two thin colonies on the stone, not a raised ring. pad() varies its
    // radial tips by up to 1.2x. Reserve that whole footprint plus a rim.
    for(const offset of [0,r.range(1.7,3.9)]) {
      const width=Math.min(.18,radius*.14)*(offset ? .64 : 1);
      for(let i=-2;i<=2;i++) {
        const a=phase+offset+i*width*.92/radius;
        const q=width*r.range(.57,1)*(1-.21*Math.abs(i));
        const d=radius-1.2*q-r.range(.101,.119);
        f.pad(new T.Vector3(cx+d*Math.sin(a),max.y-.008,cz+d*Math.cos(a)),q,r.range(.017,.036),q,moss,7);
      }
      if(naturalRock(s)) {
        // Thin pendant mats in the recess, always inside the standing rim.
        for(let j=0;j<3;j++) {
          const a=phase+offset+j*.105, size=width*(1.05-.18*j);
          const y=max.y-.111-j*.066;
          f.pad(new T.Vector3(cx+radius*Math.sin(a),y,cz+radius*Math.cos(a)),size,.126,size,moss,5);
        }
        continue;
      }
      // A strand overhanging a neighbour can stand above its landing.
      // Pin the leaves to the same collision disc, including their tips.
      for(let i=0;i<6;i++) {
        const a=phase+offset+.16*Math.sin(i*.95);
        const at=new T.Vector3(cx+radius*Math.sin(a),max.y-.31-i*.088,cz+radius*Math.cos(a));
        if(at.y<min.y+.14) break;
        f.pad(at,.057,.074,.065,moss,5);
        f.ivy(at,at.clone().add(new T.Vector3(.055,-.147,.052)),a,.042,moss);
      }
    }
    const g=f.finish(),p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i)-cx,z=p.getZ(i)-cz;
      const scale=Math.min(1,(radius-(p.getY(i)>max.y-.06 ? .012 : .002))/Math.hypot(x,z));
      p.setXYZ(i,cx+x*scale,p.getY(i),cz+z*scale);
    }
    this.add(g,moss,0,0,0,1,1,1);g.dispose();
  }

  snowOutcrop(group:readonly Solid[]) {
    this.origin.set(0,0,0); this.scale=1; this.yaw=0;
    const g=snowCrag(group);
    // The overhang is tall: use slope-based snow on this crag, not the
    // boulder cap that whitens the upper third even on sheer sides.
    this.add(g,forestBank,0,0,0,1,1,1); g.dispose();
  }

  /** Scarp and talus are ink only, never a solid or a second ground. */
  escarpment(face:Scarp,field:Heightfield) {
    this.origin.set(0,0,0); this.scale=1; this.yaw=0;
    const rock=scarpRock(face,field);
    this.add(rock,scarp,0,0,0,1,1,1); rock.dispose();
    // A fan of low chips grading out from the foot. Follow the exact bank
    // rather than spanning a hollow or offering a step up the wall.
    const {x,z,nx,nz,seed}=face,r=new Rng(seed^0xa341);
    for(let j=0;j<5;j++) {
      const t=r.next(), out=.63+1.49*t, across=r.range(-1.36,1.36);
      const u=x+nz*across+nx*out,v=z-nx*across+nz*out;
      if(field.normal(u,v).y<.58) continue;
      const size=(1-.72*t)*r.range(.5,1.44), first=this.points.length;
      this.add(stone,r.chance(.22)?moss:shale,u,0,v,size,.38*size,.72*size,r.range(-.24,.24));
      for(let i=first;i<this.points.length;i+=3) {
        this.points.data[i+1]=field.height(this.points.data[i],this.points.data[i+2])+Math.min(.135,this.points.data[i+1]);
      }
    }
  }

  /** Slate flakes, moss and wind-blown reeds on the shoulders of a spill.
   * Follow the bank instead of constructing a false ledge over the plunge. */
  spillBanks({lip,dir,halfWidth}:Fall,field:Heightfield) {
    const r=new Rng(Math.floor(lip.x*971+lip.z*173));
    this.origin.set(0,0,0); this.scale=1;this.yaw=0;
    const blades=new Strokes(false,r);
    for(const sign of [-1,1]) for(let i=0;i<36;i++) {
      const s=r.range(-halfWidth,1.1),u=sign*halfWidth*r.range(.73,1.21);
      const x=lip.x+s*dir.x-u*dir.z,z=lip.z+s*dir.z+u*dir.x;
      const y=field.height(x,z);
      if(y<lip.y-.18 || y>lip.y+1.3 || field.normal(x,z).y<.81) continue;
      const size=r.range(.24,.88);
      const start=this.points.length;
      this.add(stone,i%3 ? shale : moss,x,y,z,size,.31,size*.83);
      for(let j=start;j<this.points.length;j+=3) {
        this.points.data[j+1]=field.height(this.points.data[j],this.points.data[j+2])+Math.min(.13,this.points.data[j+1]-y);
      }
      const at=new T.Vector3(x,y,z);
      for(let k=0;k<6;k++) {
        const a=r.range(-1,1);
        blades.blade(at,new T.Vector3(x+.41*a,y+r.range(.14,.81),z+.43*r.next()),a,.052,moss);
      }
    }
    const g=blades.finish(); this.add(g,moss,0,0,0,1,1,1);g.dispose();
  }

  /** Soft growth breaks the hard stone outline. Root and fern sprays are
   * baked with nearby detail, not extra objects or solid stepping surfaces. */
  private bank(s:Solid, field:Heightfield) {
    const {min,max}=s.box, r=new Rng(9811+s.id);
    const leaves=new Strokes(false,r), roots=new Strokes(false,r);
    for(const x of [min.x,max.x]) for(const z of [min.z,max.z]) {
      const sx=x===min.x ? -1 : 1, sz=z===min.z ? -1 : 1;
      const y=field.height(x,z);
      if(y>max.y-.32 || y<min.y-.12) continue;
      const foot=new T.Vector3(x,y,z);
      const spread=r.range(.71,1.32);
      for(const side of [-1,1]) {
        // A gnarled root follows one face, forks and vanishes into the soil.
        const start=foot.clone().add(new T.Vector3(-sx*.04,Math.min(max.y-y-.04,r.range(.28,.91)),-sz*.04));
        const knee=foot.clone().add(new T.Vector3(sx*r.range(.04,.15),.11,sz*r.range(.06,.13)));
        const bend=start.clone().lerp(knee,.56).add(new T.Vector3(.07*side,0,.04*side));
        roots.stem(start,bend,.046,.039); roots.stem(bend,knee,.038,.033);
        const end=foot.clone().add(new T.Vector3(sx*(side<0?-.84:.37),0,sz*(side<0?.37:-.94)));
        end.y=field.height(end.x,end.z)-.04;
        roots.stem(knee,end,.035,.009);
        const at=knee.clone().lerp(end,r.next()); at.y=field.height(at.x,at.z)+.012;
        for(let j=0;j<5;j++) {
          const a=r.range(0,6.28), length=spread*r.range(.43,.89);
          const dx=Math.cos(a)*length,dz=Math.sin(a)*length;
          let prev=at;
          for(let k=1;k<=5;k++) {
            const t=k/5, rise=length*t*(2.04-1.55*t);
            const p=at.clone().add(new T.Vector3(dx*t,rise,dz*t));
            leaves.blade(prev,p,a,.015,moss);
            for(const sign of [-1,1]) {
              const d=sign*(.38-.29*t), tip=p.clone().add(new T.Vector3(dx*.21-dz*d,-.047, dz*.21+dx*d));
              leaves.blade(p,tip,a+sign*.9,.046*(1-.53*t),moss);
            }
            prev=p;
          }
        }
      }
    }
    this.origin.set(0,0,0); this.yaw=0; this.scale=1;
    for(const strokes of [leaves,roots]) {
      const g=strokes.finish(); this.add(g,strokes===leaves ? moss : timber,0,0,0,1,1,1);g.dispose();
    }
  }

  /** A low fan of broken slate in the ground wash. Every shard intersects
   * terrain, even on steep banks; no false steps above ankle height. */
  scree(s: Solid, field: Heightfield, landing=Infinity,pass:'bank'|'chips'|'all'='all') {
    const { min, max } = s.box, r = new Rng(s.id);
    const w = max.x-min.x, d = max.z-min.z;
    this.yaw = 0; this.scale = 1; this.origin.set(0, 0, 0);
    // No tall spalls in physics-clear space. Follow the actual grade at
    // every vertex (the downhill edge can be well below its centre).
    const drape=(first:number,base:number,relief=.135,ceiling=Infinity)=>{
      for(let i=first;i<this.points.length;i+=3) {
        const support=field.height(this.points.data[i],this.points.data[i+2]);
        this.points.data[i+1]=Math.min(ceiling,support+Math.min(relief,this.points.data[i+1]-base));
      }
    };
    if(s.shape==='cylinder') {
      const radius=Math.min(w,d)*.5;
      if(this.forestBanks.has(s.id)) {
        // The verge is walkable right up to the cylinder. Keep the broken
        // stone in its shell and soften its foot with roots and bracken only.
        if(pass==='chips') return;
        const foot=new Rng(61*s.id),roots=new Strokes(false,foot);
        for(let j=0;j<6;j++) {
          const a=j*1.047+foot.range(-.2,.2);
          const point=(theta:number,r:number,rise:number)=>{
            const x=min.x+w*.5+Math.sin(theta)*r,z=min.z+d*.5+Math.cos(theta)*r;
            return new T.Vector3(x,Math.min(max.y-.2,field.height(x,z)+rise),z);
          };
          const base=point(a,radius-.19,.84),bend=point(a+.13,radius+.08,.09);
          roots.stem(base,bend,.088,.073);roots.stem(bend,point(a-.07,radius+.45,-.08),.074,.025);
        }
        const growth=roots.finish();this.add(growth,timber,0,0,0,1,1,1);growth.dispose();
        if(radius<=1.3) return;
        // Feather the foot into the verge with two fans of bracken.
        // Root each spray independently on sloping banks.
        const seed=new Rng(s.id*371),brake=new Strokes(false,seed);
        for(const side of [1.02,3.02]) for(let j=-4;j<=4;j++) {
          const a=side+j*.25,reach=radius+seed.range(.06,.42);
          const x=min.x+w*.5+Math.sin(a)*reach,z=min.z+d*.5+Math.cos(a)*reach;
          const y=field.height(x,z),origin=new T.Vector3(x,y-.07,z);
          const height=Math.min(max.y-y-.18,seed.range(1,1.83)*(1-.17*Math.abs(j)));
          if(height<.24) continue;
          for(let k=0;k<7;k++) {
            const theta=a+seed.range(-1.8,1.8), spread=height*seed.range(.2,.79);
            const tip=origin.clone().add(new T.Vector3(Math.sin(theta)*spread,height*.94-.44*spread,Math.cos(theta)*spread));
            brake.ivy(origin,tip,theta,.14*height,seed.pick(['#3f4825','#24352a','#42512b']));
          }
        }
        const g=brake.finish();g.setAttribute('patina',g.attributes.color);
        this.add(g,moss,0,0,0,1,1,1);g.dispose();
        return;
      }
      for(let j=0;j<3;j++) {
        const a=r.range(0,6.28);
        for(let k=0;k<3;k++) {
          const angle=a+r.range(-.4,.4), range=radius+r.next()**2*.77;
          const x=min.x+w*.5+Math.sin(angle)*range,z=min.z+d*.5+Math.cos(angle)*range;
          const y=field.height(x,z);
          if(y<min.y-.1 || y>max.y-.24) continue;
          // Consume the same random sequence in both spatial batches.
          const size=r.range(.08,.45), tilt=r.range(-.67,.67), first=this.points.length;
          const bank=naturalRock(s) && range-radius<.52;
          if(pass!=='all' && bank!==(pass==='bank')) continue;
          const scale=bank ? .9-.78*(range-radius)+.84*size : size, relief=bank ? .44 : .036;
          this.add(stone,shale,x,y,z,scale,scale*(bank ? .81 : .24),scale*.83,tilt);
          drape(first,y,relief,Math.min(max.y-.14,landing));
          capShard(this.points,first,field,x,z,relief);
        }
      }
      return;
    }
    if (s.tag==='rock' || s.tag==='outcrop') {
      for (const x of [min.x,max.x]) for (const z of [min.z,max.z]) {
        const y=field.height(x,z);
        if (y>max.y-.2 || y<min.y-.12) continue;
        this.origin.set(x,y,z); this.yaw=r.range(0,6.28);
        const span=r.range(.66,1.02);
        for(let i=0;i<4;i++) {
          const size=span*(1-.2*i), first=this.points.length;
          const shard=boulder(size,.19,size*r.range(.56,.96),r.int(1,999999),'loose');
          this.add(shard,shale,i*.217,-.08-i*.013,r.range(-.34,.34),1,1,1);
          shard.dispose();
          // Replace the corner datum after yaw and translation; preserve
          // negative offsets so even the outer shard cuts into the bank.
          drape(first,y);
        }
      }
      this.origin.set(0,0,0); this.yaw=0;
    }
    for (let j = 0; j < 4; j++) {
      const alongX = j % 2 === 0, side = j < 2 ? 1 : -1;
      const length = alongX ? w : d;
      const patches = Math.min(12, Math.ceil(length/3));
      for (let i = 0; i < patches; i++) {
        const center = length * r.next();
        for (let k = 0; k < 10; k++) {
          const along = center + r.range(-.67,.67), out = r.next() ** 2;
          const x = alongX ? min.x + along : (side > 0 ? max.x : min.x) + side*out;
          const z = alongX ? (side > 0 ? max.z : min.z) + side*out : min.z + along;
          const y = field.height(x,z);
          if (y > max.y-.21 || y < min.y-.12) continue;
          const size = (.45-.29*out)*r.range(.29,1.17);
          const first = this.points.length;
          this.add(stone, shale, x, y, z, size*1.38, size*.54, size, r.range(-.24,.24));
          drape(first,y);
        }
      }
    }
  }

  /** The bole owns the raised flare inside the collider. Continue it as
   * tapered strokes of ground paint, not raised wood under a boot. */
  roots(x:number,z:number,radius:number,seed:number,ground:Heightfield,spread=1,autumn=false) {
    const rng=new Rng(seed);
    for(let i=0;i<6;i++) {
      const a=i*2.4+rng.range(-.24,.24), length=rng.range(1.31,2.53)*radius*spread;
      for(let j=0;j<=5;j++) {
        const t=j/5, angle=a+.21*Math.sin(5*t+i), u=Math.cos(angle), v=Math.sin(angle);
        const k=this.points.length/3, dist=radius*.74+t*length;
        for(let side=-1;side<=1;side++) {
          const w=side*radius*.56*(1-.91*t), px=x+u*dist-v*w,pz=z+v*dist+u*w;
          const lift=side ? -.001 : .005*(1-t)-.0005*t;
          this.points.push3(px,ground.height(px,pz)+lift,pz);
          // Finish 21 is the dry, grain-modulated tint: no snow cap.
          if(autumn) this.colors.push4(side?21:36,side?10:17,side?4:6,21);
          else this.colors.push4(side?5:16,side?4:10,side?4:8,3);
        }
        if(j) {
          // Bound both rows together so no triangle bridges a terrain dip.
          capShard(this.points,(k-3)*3,ground,x+u*dist,z+v*dist,.006);
          for(let n=k;n<k+2;n++) this.indices.push6(n-3,n-2,n,n,n-2,n+1);
        }
      }
    }
  }

  /** The old ribs wrapped a straight cylinder and would float beside a
   * leaning trunk. The flared bole now owns all raised wood here too. */
  cherry(d: Decor, radius: number, ground: Heightfield, glade=false) {
    this.roots(d.pos.x,d.pos.z,radius,d.seed,ground,glade ? 2.5 : 1.35);
  }

  // Three red-bound spears and a sheathed sword on an open cedar trestle.
  private watchRack() {
    for (const x of [-.64, .64]) {
      this.box(timber,x,.07,0,.17,.16,.62);
      this.box(wood,x,.57,0,.10,1.1,.12);
      this.box(ink,x,1.1,0,.117,.10,.14);
    }
    for (const y of [.19,.91]) this.box(timber,0,y,0,1.51,.104,.106);
    const tip = new T.OctahedronGeometry(1);
    for (const i of [-1,0,1]) {
      const x = .38*i, h = i ? 1.43 : 1.61;
      this.add(log,'#98603a',x,h/2,0,.034,h,.034);
      this.add(tip,'#c8d4de',x,h+.124,0,.09,.22,.036);
      this.add(log,ink,x,h-.07,0,.055,.16,.055);
      this.add(log,'#c42e1c',x,h-.15,0,.06,.11,.06);
      this.box('#af2819',x+.061,h-.29,0,.076,.30,.04,.40);
      this.add(log,'#ddaf63',x,h-.08,0,.058,.036,.058);
    }
    tip.dispose();
    for (const x of [-.64,.64]) this.box(wood,x,.49,.11,.065,.06,.24);
    this.box(ink,-.15,.57,.135,1.14,.088,.068);
    this.box('#bf8e44',.42,.57,.135,.042,.215,.18);
    this.box('#a62720',.59,.57,.135,.32,.076,.066);
    for (const x of [.47,.56,.65,.74]) this.box(ink,x,.57,.135,.029,.085,.073,.27);
  }

  // The watch is on the far side of the fire, away from the east road.
  private gateCamp(d: Decor, ground?: Heightfield) {
    this.scale = 1;
    const place = (side: number, forward: number) => {
      const c = Math.cos(d.yaw), s = Math.sin(d.yaw);
      const x = d.pos.x + c*side + s*forward, z = d.pos.z - s*side + c*forward;
      this.origin.set(x, ground?.height(x,z) ?? d.pos.y, z);
    };
    // Leave a metre between the rear hem and the maple at the cliff.
    place(3, -3.68);
    const cloth = watchCloth();
    this.add(cloth, '#ffffff', 0, 0, 0, 1, 1, 1);
    cloth.dispose();
    for (const side of [-1,1]) {
      const x = side*1.78;
      for (const end of [-1,1]) {
        const h = end > 0 ? watchHem.front : watchHem.back, z = end*1.12;
        this.add(log, timber, x, h/2, z, .07, h+.35, .07);
        for (const offset of [.04,.09]) this.add(log, '#d0a268', x, h+offset, z, .091, .045, .091);
      }
      // Tied red pennants fall outside the opening, not across the guards.
      this.box('#962c1d', x, 1.88, 1.28, .32, 1.13, .032);
      for (const y of [1.39,1.46]) this.box('#efc983', x, y, 1.28, .324, .032, .043);
      for (const i of [-1,0,1]) this.box(ivory, x+i*.069, 1.85+i*.04, 1.30, .042, .22, .014, -.35);
    }
    // Each sleeping mat runs out from the cliff, with a quilt rolled at the foot.
    const roll = new T.CylinderGeometry(.5,.5,1,14).rotateZ(Math.PI/2);
    for (const side of [-1,1]) {
      place(2.78+side*.64, -3.62);
      this.box('#b58e57',0,.026,0,1.05,.086,2.08);
      this.box(side > 0 ? '#5e7686' : '#935244',0,.096,.08,.97,.083,1.52);
      this.add(roll,'#dec48e',0,.17,-.819,.81,.22,.32);
      this.add(roll,'#365470',0,.263,.79,1.03,.39,.45);
      for (const edge of [-1,1]) {
        this.box('#672f25',edge*.5,.074,0,.058,.045,2.08);
        this.add(roll,'#d8ae6a',edge*.29,.263,.79,.058,.40,.46);
        this.add(roll,'#223141',edge*.517,.263,.79,.013,.29,.35);
      }
    }
    roll.dispose();
    // A short cedar writing table: three boards, folded map, rolled ends,
    // an ink well and two small lacquer cups.
    place(2.05, -1.87);
    this.yaw = d.yaw - .28;
    for (const x of [-.59,.59]) for (const z of [-.25,.25]) this.box(timber,x,.13,z,.105,.53,.105);
    for (const i of [-1,0,1]) this.box(i ? '#935333' : '#ae6a40',0,.42,i*.262,1.52,.095,.255);
    this.box('#e7d3a4',-.07,.476,0,.71,.015,.46);
    for (const x of [-.42,.28]) this.box('#c79d65',x,.503,0,.072,.072,.54);
    for (const x of [-.56,.55]) {
      this.add(log,'#8c3022',x,.547,.1,.076,.154,.057,Math.PI);
      this.add(log,ink,x,.625,.1,.071,.009,.071);
    }
    this.add(stone,ink,.44,.498,-.19,.19,.094,.135);

    place(4.75, -.95);
    this.yaw = d.yaw - .72;
    this.watchRack();
    const rng = new Rng(d.seed);
    for (const [side,forward] of [[.6,-1.74],[1.80,-.36]]) {
      place(side,forward);
      this.yaw = d.yaw - Math.atan2(side,-forward);
      const seat = logPile(1.01,.45,.55,rng,1);
      this.add(seat, ink, 0, -.063, 0, 1, 1, 1);
      seat.dispose();
    }
    this.origin.copy(d.pos);
    this.scale = d.scale;
    this.yaw = d.yaw;
  }

  // A half-circle of bedding and supplies behind the cookfire. Work in
  // metres, not flame scale, and drape the low pieces over the actual grade.
  private woodlandCamp(d: Decor, ground?: Heightfield) {
    const feet = this.points.length;
    this.scale = .74;
    this.ricePot();
    this.scale = 1;
    const start = this.points.length;
    const seat = logPile(1.76, .45, .55, new Rng(d.seed), 1);
    this.add(seat, ink, 0, -.063, -1.74, 1, 1, 1);
    seat.dispose();

    // A folded straw mat, with a faded indigo quilt lashed across its head.
    this.yaw = d.yaw + 1.03;
    const r = -1.73;
    this.box('#b48d58', 0, .018, r, 1.45, .061, .68);
    for (const side of [-1, 1]) {
      this.box('#733221', 0, .03, r + side * .327, 1.47, .061, .044);
      for (const x of [.59, .66]) this.box('#824032', side * x, .052, r, .035, .014, .61);
    }
    const roll = new T.CylinderGeometry(.5,.5,1,16).rotateX(Math.PI/2);
    this.add(roll, '#446581', -.52, .19, r, .38, .32, .77);
    for (const side of [-1, 1]) {
      this.add(roll, '#d7bb7e', -.52, .19, r + side * .22, .4, .34, .054);
      this.add(roll, '#243947', -.52, .19, r + side * .39, .285, .23, .018);
      this.add(roll, '#87a7ac', -.52, .19, r + side * .403, .17, .135, .012);
    }
    roll.dispose();

    // Gather the ochre canvas under a short dark cord at the neck.
    this.yaw = d.yaw - 1.02;
    const sack = new T.LatheGeometry([[0,-.03],[.19,-.02],[.25,.1],[.225,.2],[.14,.275],
      [.056,.303],[.1,.375],[0,.343]].map(([x,y])=>new T.Vector2(x,y)), 12);
    for (const side of [-1, 1]) {
      const x = .29 * side, z = r + .096 * side;
      this.add(sack, side > 0 ? '#cc955b' : '#e8c58e', x, 0, z, 1.15, 1, .94, .052 * side);
      this.add(log, '#542e25', x - .016 * side, .303, z, .092, .032, .086);
    }
    sack.dispose();
    if (ground) for (let i=feet; i<this.points.length; i+=3) {
      // Only the feet of the tripod follow the slope; keep the pot upright.
      if (i < start && this.points.data[i+1] > d.pos.y) continue;
      this.points.data[i+1] += ground.height(this.points.data[i],this.points.data[i+2]) - d.pos.y;
    }
    this.scale = d.scale;
    this.yaw = d.yaw;
  }

  decor(d: Decor, ground?: Heightfield, posts: readonly Solid[] = [], toll=false) {
    if(ground && (d.tag==='waystation-jar'||d.tag==='waystation-basket')) return this.litter(waystationGoods(d,ground),true);
    // Legacy levels supplied a portal without solids. Only fill missing posts;
    // matched cylinders (even ones rounded to mm by LevelBuilder) draw once.
    if (d.kind === 'torii' || d.tag === 'temple-gate') {
      for (const post of portalPosts(d, ground)) {
        if (!matchingPost(posts,post,d.scale)) {
          this.solid({ id: d.id, ...post });
        }
      }
    }
    this.origin.copy(d.pos); this.scale = d.scale; this.yaw = d.yaw;
    if(d.kind==='stoneLantern' && d.tag==='toro') {
      // The cylinder owns the full-height lantern. Legacy decor can only
      // suggest a low wayside light, never an uncollidable pillar.
      if(posts.some(({tag,shape,box:{min,max}})=>tag==='toro' && shape==='cylinder' && Math.abs((min.x+max.x)/2-d.pos.x)<.002 &&
        Math.abs((min.z+max.z)/2-d.pos.z)<.002)) return;
      this.scale=Math.min(.36,d.scale);
      if(this.scale>0) this.lanternFoot(d.seed,ground);
      return;
    }
    // The solid already supplied the basket. Keep the site for animated
    // flames and light; legacy decor without a solid still needs a stand.
    if(d.kind==='campfire' && d.tag==='brazier' && posts.some(({tag,box:{min,max}})=>tag==='brazier' &&
      Math.abs((min.x+max.x)/2-d.pos.x)<.005 && Math.abs((min.z+max.z)/2-d.pos.z)<.005 &&
      d.pos.y>=min.y && d.pos.y<=max.y)) return;
    if (toll && this.tollDecor(d)) return;
    const start = this.colors.length;
    if (this.ornament(d)) {
      // Tag just the glass in a lit forest lantern, not its frame, the blue
      // Ronin lights or other gold details that share the lamp finish.
      if (d.kind === 'stoneLantern' && d.tag === 'forest-lantern-lit') {
        for (let i = start + 3; i < this.colors.length; i += 4)
          if (this.colors.data[i] === 5) this.colors.data[i] = 64; // above the bank-stone range (32–36)
      }
      return;
    }
    switch (d.kind) {
      case 'rock': {
        const r = new Rng(d.seed);
        if (!ground) return;
        if(d.tag==='path-edge') {
          const start=this.points.length,rock=roadRock(d.seed);
          const height=T.MathUtils.clamp(d.scale*r.range(.46,.61),.15,.39);
          this.add(rock,ink,0,0,0,1,height/d.scale,1);
          rock.dispose();
          // Seat each column after yaw. The dark foot stays buried even
          // across cell boundaries where a single tangent plane would float.
          for(let i=start;i<this.points.length;i+=3) {
            this.points.data[i+1]+=ground.height(this.points.data[i],this.points.data[i+2])-d.pos.y;
          }
          break;
        }
        // Talus scale gives the parent diameter in metres. Ordinary scatter
        // retains its historical scale and footprint.
        const talus=d.tag==='talus';
        this.scale=talus ? d.scale/1.48 : Math.min(.4,d.scale*.29);
        const {x,y,z}=d.pos, n=ground.normal(x,z), base=ground.height(x,z);
        const plane=(px:number,pz:number)=>base-((px-x)*n.x+(pz-z)*n.z)/n.y;
        // On each grid cell the difference from a tangent plane is bilinear:
        // its maximum is at a corner. Bound whole triangles, not just vertices.
        const {originX,originZ,cellSize}=ground.data;
        const extent=this.scale*1.65; // encloses the rotated flake including shear
        const cuts=(center:number,origin:number)=>{
          const a=center-extent, b=center+extent, result=[a,b];
          for(let i=Math.floor((a-origin)/cellSize)+1;origin+i*cellSize<b;i++) result.push(origin+i*cellSize);
          return result;
        };
        const xs=cuts(x,originX), zs=cuts(z,originZ);
        let sink=0;
        for(const px of xs) for(const pz of zs) sink=Math.max(sink,plane(px,pz)-ground.height(px,pz));
        if(sink>.14) return;
        const start=this.points.length;
        const flake=boulder(1.48,r.range(.67,1.08),1.18,d.seed,'loose');
        this.add(flake,shale,0,-.29,0,1,1,1);
        flake.dispose();
        // Only at World's talus sites outside the kick slot. Bed a few
        // angular splinters beside the parent in the same low footprint.
        if(talus) for(const side of [-1,1]) for(let i=0;i<3;i++) {
          const size=r.range(.34,.87);
          this.add(stone,shale,side*r.range(.61,1.01),0,r.range(-.56,.56),size,size*.77,size*.81,r.range(-.58,.58));
        }
        for(let i=start;i<this.points.length;i+=3) {
          const surface=plane(this.points.data[i],this.points.data[i+2])-sink;
          this.points.data[i+1]=surface+Math.min(.135,(this.points.data[i+1]-y)*.38);
        }
        break;
      }
      case 'campfire': {
        if (!toll && d.tag === 'camp-bandit') this.woodlandCamp(d, ground);
        if (!toll && d.tag === 'camp-ninja') this.gateCamp(d, ground);
        const r=new Rng(d.seed);
        this.add(stone,ink,0,-.04,0,1.51,.21,1.46);
        for(let i=0;i<13;i++) {
          const angle=i*2*Math.PI/13, radius=r.range(.62,.69);
          this.add(stone,r.pick(['#544b49','#88817a','#665655']),radius*Math.cos(angle),.047,radius*Math.sin(angle),
            r.range(.27,.45),r.range(.19,.36),r.range(.28,.41),r.range(-.56,.56));
        }
        for(let i=0;i<7;i++) {
          this.yaw=d.yaw+i*2.4;
          this.add(log, i%2 ? timber : ink,
            .26,.24,0,.092,.78,.096,-1.95);
          this.add(stone,lamp,.26,.15,.11,.23,.11,.16);
        }
        break;
      }
      case 'lantern': {
        this.box(ink, 0, 1, 0, .13, 2, .13);
        this.box(ink, 0, 1.38, 0, .52, .11, .52);
        this.box(lamp, 0, 1.66, 0, .4, .52, .4);
        for (const x of [-.2, .2]) for (const z of [-.2, .2]) this.box(ink, x, 1.66, z, .042, .53, .042);
        this.box('#78492f', 0, 1.66, 0, .41, .025, .41);
        this.eaves(1.98, .74, .24, .74); break;
      }
      case 'banner':
        this.box(ink, 0, 1.9, 0, .08, 3.8, .08);
        this.box(d.tag==='dragon'?'#be2821':'#7c4034', .48, 2.24, 0, .94, 2.85, .04);
        if(d.tag==='dragon') {
          for(let i=0;i<17;i++) this.add(stone,'#e29f42',.48+.22*Math.sin(.48*i),3.21-i*.096,0,.22-.008*i,.24,.083);
        } else this.add(stone, ivory, .48, 2.62, 0, .38, .38, .07); break;
      case 'house': case 'pagoda': {
        // Only Journey's garden landmark is drawn by the storey solids.
        if (d.kind === 'pagoda' && d.tag === 'landmark' && d.leg === 4) return;
        const count = d.kind === 'house' ? 1 : 5;
        for (let i = 0; i < count; i++) {
          const width = 7.4 - i * .93;
          this.dwelling(i * 3.2, width, 2.74, width * .82);
          this.eaves(i * 3.2 + 2.74, width + 2.1, 1.19, width * .82 + 2.1);
        }
        if (count > 1) this.box(ink, 0, 17.55, 0, .18, 4.2, .18); break;
      }
      case 'fence': case 'bridge':
        if(d.kind==='bridge' && d.tag==='broken-bridge-hanging') {
          // No stub or coping on the landing side. The rock slopes out
          // slightly below the rim: drape the remnants over the actual cut.
          const start=this.points.length;
          for(const [x,length] of [[-1.52,3.82],[-.36,2.43],[1.28,4.8]]) {
            this.box('#978065',x,-.21-length/2,.12,.054,length,.054);
            for(let i=0;i<3;i++) {
              const u=x+(i-1)*.25, h=length*(.41+.17*((i+Math.round(length))%3));
              this.box(boards[i],u,-.52-h*.5,.07,.224,h,.107,.02*(i-1));
              this.box('#b08258',u-.064,-.53-h,.075,.069,.35,.069,.04);
              this.box(ink,u,-.76,.135,.065,.072,.063);
            }
          }
          const dx=Math.sin(d.yaw),dz=Math.cos(d.yaw);
          if(ground) for(let i=start;i<this.points.length;i+=3) {
            const px=this.points.data[i],pz=this.points.data[i+2],y=this.points.data[i+1];
            const depth=(px-d.pos.x)*dx+(pz-d.pos.z)*dz;
            let lo=0,hi=1.4;
            for(let j=0;j<7;j++) {
              const t=(lo+hi)/2;
              if(ground.height(px+(t-depth)*dx,pz+(t-depth)*dz)>y)lo=t;else hi=t;
            }
            this.points.data[i]+=hi*dx;this.points.data[i+2]+=hi*dz;
          }
          break;
        }
        for (const x of [-2, 0, 2]) this.box(timber, x, .58, 0, .14, 1.16, .14);
        for (const y of [.4, .91]) this.box(timber, 0, y, 0, 4.3, .12, .14);
        if (d.kind === 'bridge') this.box(timber, 0, 0, .7, 4.5, .2, 1.4);
        break;
      case 'boat':
        this.add(stone, timber, 0, .23, 0, 1.48, .64, 4.83);
        this.box(ink, 0, .46, 0, 1.05, .11, 3.55); break;
    }
  }

  // The toll gate stands on the open bank, not between wall returns.
  // Tie the two hinges to timber piles outside the clear span. Bake into
  // the bridge cell so the open doorway never costs a separate draw.
  tollJambs({min,max}:Box3) {
    const alongX=max.x-min.x>=max.z-min.z, h=max.y-min.y;
    const depth=Math.min(max.x-min.x,max.z-min.z);
    this.yaw=alongX?0:Math.PI/2;this.scale=1;
    for(const sign of [-1,1]) {
      const edge=sign<0?min:max;
      this.origin.set(alongX?edge.x+sign*.17:(min.x+max.x)/2,min.y,
        alongX?(min.z+max.z)/2:edge.z+sign*.17);
      this.box(timber,0,h/2-.12,0,.34,h+.48,depth);
      this.box(ink,0,h+.14,0,.32,.095,depth+.07);
      for(const f of [.14,.5,.86]) {
        this.box(ink,0,h*f,0,.32,.19,depth+.04);
        this.box('#ca9a65',0,h*f,0,.30,.045,depth+.055);
      }
    }
  }

  // One gate leaf in local coordinates; both faces get iron straps and studs.
  door(width: number, height: number, depth: number) {
    this.origin.set(0, 0, 0); this.yaw = 0; this.scale = 1;
    const n = Math.max(3, Math.round(width / .35)), pitch = width / n;
    // Core and iron straps terminate inside the two stiles. Otherwise
    // tapering the leaf also tapers three coincident layers at its ends.
    this.box(ink, 0, 0, 0, width*.856, height, depth * .88);
    for (let i = 0; i < n; i++) {
      const x = (i + .5) * pitch - width / 2;
      this.box(i % 2 ? wood : cedar, x, 0, 0, pitch * .948, height * .997, depth * .92);
      for (const j of [-1, 0, 1]) for (const side of [-1, 1]) {
        this.add(stone, '#ca9a65', x, j * height * .36, side * depth * .486,
          pitch * .26, height * .03, depth * .028);
      }
    }
    for (const j of [-1, 0, 1]) this.box(ink, 0, j * height * .36, 0, width*.9, height * .069, depth * .974);
    for (const side of [-1, 1]) this.box(timber, side * width * .464, 0, 0, width * .072, height, depth);
  }

  ladder(z: Zone) {
    const { min, max } = z.box;
    const w = Math.max(max.x - min.x, max.z - min.z), h = max.y - min.y;
    this.origin.set((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    this.yaw = max.x - min.x >= max.z - min.z ? 0 : Math.PI / 2; this.scale = 1;
    for (const side of [-1, 1]) this.box(timber, side * w / 2, h / 2, 0, .07, h, .07);
    for (let y = .18; y < h; y += .35) this.box('#96816a', 0, y, 0, w, .07, .07);
  }

  /** Low wet flakes; the bed, not the water plane, supports every vertex. */
  shingle(chips:readonly {x:number;z:number;size:number}[],field:Heightfield) {
    this.origin.set(0,0,0);this.scale=1;
    for(const {x,z,size} of chips) {
      if(field.normal(x,z).y<.81) continue;
      this.yaw=x+z;
      this.origin.set(x,0,z);
      const start=this.points.length;
      this.add(stone,size>.39?shale:'#545e54',0,0,0,size,size*.49,size*.76,.21);
      for(let i=start;i<this.points.length;i+=3) {
        this.points.data[i+1]=field.height(this.points.data[i],this.points.data[i+2])+Math.min(.11,this.points.data[i+1]);
      }
    }
  }

  litter(g:T.BufferGeometry, preserveTint=false) {
    this.origin.set(0,0,0);this.yaw=0;this.scale=1;
    // Strokes carries its own leaf colours; finish 5 preserves those tints.
    if(preserveTint) g.setAttribute('patina',g.attributes.color);
    this.add(g,preserveTint?lamp:ink,0,0,0,1,1,1);
    g.dispose();
  }

  mesh(material: T.Material) { return new T.Mesh(this.geometry(), material); }

  geometry() {
    const g = new T.BufferGeometry();
    const index = this.indices.view();
    g.setAttribute('position', new T.Float32BufferAttribute(this.points.view(), 3));
    g.setAttribute('color', new T.BufferAttribute(this.colors.finish(), 4, true));
    // Three chooses the width of an index only for a plain array. Keep its rule: 16 bits below 65535.
    g.setIndex(index.some(i => i >= 65535) ? new T.Uint32BufferAttribute(index, 1) : new T.Uint16BufferAttribute(index, 1));
    this.loose.write(g);
    // New buffers, not emptied ones: a RoofTemplate still reads these when its shrine is placed.
    this.points = new GrowBuf<Float64Array>(Float64Array);
    this.colors = new GrowBuf<Uint8Array>(Uint8Array);
    this.indices = new GrowBuf<Uint32Array>(Uint32Array);
    return g;
  }
}
