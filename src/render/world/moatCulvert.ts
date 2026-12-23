import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import { BANDIT_MOAT, hasBanditMoat } from '../../world/banditMoat';
import { BANDIT_MOAT_CULVERT } from '../../world/banditMoatWater';

// The culvert under the causeway of the Bandit King's moat. Drawn only: a dark
// round-headed opening on each sheer front, old wedge stones round it and worn
// coping along the top. Nothing runs through, and nothing here is solid, so no
// stone may stand far enough out for him to walk into it.
type Point = readonly [u:number, v:number];
type Mouth = typeof BANDIT_MOAT_CULVERT.mouths[number];

const water=BANDIT_MOAT.water, {width,height,top}=BANDIT_MOAT_CULVERT;
const half=width/2, spring=water+height-half;
/** Clear of the front's own mortar joints (22 mm proud of its face), under the 50 mm limit. */
const veil=.045;
const stones=['#7d8078','#8b8d84','#6f736d','#878477','#74786f'];
const damp=new T.Color('#2b352c'), dusk=new T.Color('#1b2523'), pitch=new T.Color('#030405');

class Masonry {
  private points:number[]=[];
  private colors:number[]=[];
  private indices:number[]=[];
  private readonly tint=new T.Color();
  constructor(private readonly mouth:Mouth, private readonly r:Rng) {}

  /** u runs along the face, v is the height, w comes out of it. Turned with
   * `face`, not mirrored: the winding is the same on both fronts. */
  private point([u,v]:Point,w:number,color:T.Color) {
    const {x,z,face}=this.mouth;
    this.points.push(x+face*w,v,z-face*u);
    this.colors.push(color.r,color.g,color.b);
    return this.points.length/3-1;
  }
  private quad(a:number,b:number,c:number,d:number) { this.indices.push(a,b,c,a,c,d); }

  /** One worn stone. `ring` runs anticlockwise seen from the water; its back is
   * let into the front, its arrises are rubbed off. The wash keeps these
   * tints, so the shade of the sides is baked in. */
  stone(ring:readonly Point[],back:number,out:number) {
    const {r}=this, base=new T.Color(r.pick(stones)).multiplyScalar(r.range(.82,1.12));
    const u=ring.reduce((s,p)=>s+p[0],0)/ring.length, v=ring.reduce((s,p)=>s+p[1],0)/ring.length;
    const front=ring.map(()=>out-r.range(0,.035)), wear=r.range(.1,.19);
    // Wet up to a hand's breadth over the water, dry stone above it.
    const shade=(height:number,value:number)=>this.tint.copy(base)
      .lerp(damp,.8*(1-T.MathUtils.smoothstep(height,water+.05,water+.5))).multiplyScalar(value);
    const layer=(inset:number,w:(i:number)=>number,value:()=>number)=>ring.map(([a,b],i)=>
      this.point([a+(u-a)*inset,b+(v-b)*inset],w(i),shade(b,value())));
    const root=layer(0,()=>back,()=>.3);
    const shoulder=layer(0,i=>front[i]-.03,()=>r.range(.45,.65));
    const face=layer(wear,i=>front[i],()=>r.range(.86,1.12));
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      this.quad(root[i],root[j],shoulder[j],shoulder[i]);
      this.quad(shoulder[i],shoulder[j],face[j],face[i]);
    }
    this.quad(face[0],face[1],face[2],face[3]);
    this.quad(root[3],root[2],root[1],root[0]);
  }

  /** The dark lies on the face: dusk over the water, pitch black under the lip. */
  opening() {
    const rows:Point[]=[[half,water-.25],[half,water],[half,water+.45],[half,spring]];
    for(let k=1;k<8;k++) rows.push([half*Math.cos(k*Math.PI/16),spring+half*Math.sin(k*Math.PI/16)]);
    const color=(v:number)=>this.tint.copy(dusk).lerp(pitch,T.MathUtils.smoothstep(v,water,spring+.1));
    let last:[number,number]|undefined;
    for(const [u,v] of rows) {
      const row:[number,number]=[this.point([-u,v],veil,color(v)),this.point([u,v],veil,color(v))];
      if(last) this.quad(last[0],last[1],row[1],row[0]);
      last=row;
    }
    this.indices.push(last![0],last![1],this.point([0,spring+half],veil,color(spring+half)));
  }

  /** Two jambs with their feet in the water, and the wedges of the round head. */
  rim() {
    const {r}=this, foot=water-.35, jamb=spring-foot, arc=Math.PI*half;
    // Distance along the opening's edge: up one side, over, down the other.
    // The joints wander, but one always falls on each springing.
    const joints=(from:number,length:number,count:number)=>Array.from({length:count},(_,i)=>
      from+length*(i+(i ? r.range(-.17,.17) : 0))/count);
    const cuts=[...joints(0,jamb,3),...joints(jamb,arc,9),...joints(jamb+arc,jamb,3),2*jamb+arc];
    const at=(s:number,e:number):Point=>{
      if(s<=jamb) return [half+e,foot+s];
      if(s>=jamb+arc) return [-half-e,spring-(s-jamb-arc)];
      const a=(s-jamb)/half;
      return [(half+e)*Math.cos(a),spring+(half+e)*Math.sin(a)];
    };
    for(let i=1;i<cuts.length;i++) {
      const a=cuts[i-1]+.008, b=cuts[i]-.008, outer=r.range(.18,.27), slant=r.range(-.025,.025);
      // Lap the edge of the dark, so that no line of the front shows between.
      this.stone([at(a,-.03),at(a,outer+slant),at(b,outer-slant),at(b,-.03)],-.2,r.range(.11,.21));
    }
  }

  /** Along the whole top edge of the front, its upper bed flush with the road. */
  coping(z0:number,z1:number) {
    const {r,mouth:{z,face}}=this, ends=[-face*(z0-z),-face*(z1-z)].sort((a,b)=>a-b);
    const count=5, step=(ends[1]-ends[0])/count;
    const cuts=Array.from({length:count+1},(_,i)=>ends[0]+step*(i+(i && i<count ? r.range(-.16,.16) : 0)));
    for(let i=1;i<=count;i++) {
      const a=cuts[i-1]+.008, b=cuts[i]-.008, foot=top-r.range(.19,.26), tilt=r.range(-.012,.012), bed=top+.03;
      this.stone([[a,foot],[b,foot-tilt],[b,bed+tilt],[a,bed-tilt]],-.3,r.range(.14,.24));
    }
  }

  /** Append to the shared lists of the whole culvert. */
  into(points:number[],colors:number[],indices:number[]) {
    const base=points.length/3;
    points.push(...this.points); colors.push(...this.colors);
    indices.push(...this.indices.map(i=>base+i));
  }
}

/** Both mouths as one mesh in world space, or null on a level without the moat.
 * Linear vertex tints, like the other welded kits: `Forms.litter` bakes them
 * into the static cell's shared ink wash, so the outlines come with it. */
export function moatCulvert(level:Pick<Level,'terrain'|'spawns'>):T.Mesh|null {
  // Low ground at the moat's place means a moat only where his fort stands:
  // other levels have a valley floor there.
  if(!level.spawns.enemies.some(e=>e.boss==='banditKing') || !hasBanditMoat(level.terrain)) return null;
  const points:number[]=[], colors:number[]=[], indices:number[]=[];
  BANDIT_MOAT_CULVERT.mouths.forEach((mouth,i)=>{
    const [,z0,,z1]=BANDIT_MOAT.fronts[i], kit=new Masonry(mouth,new Rng(7411+i*389));
    kit.opening(); kit.rim(); kit.coping(z0,z1);
    kit.into(points,colors,indices);
  });
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  const mesh=new T.Mesh(g);
  mesh.name='Moat culvert';
  return mesh;
}
