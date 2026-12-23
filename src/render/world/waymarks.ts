import * as T from 'three';
import { RoofTemplate } from './roofCover';
import type { Decor, GameEvents, Level, Solid } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Rng } from '../../core/math';
import { Forms, stoneLedge } from './forms';

const ink = '#262433', red = '#db3621', gold = '#e29f42', rice = '#fff2ce';
const round = new T.CylinderGeometry(.5,.5,1,10);
const belly = new T.SphereGeometry(.5,12,8);
type Point = [number,number,number];

/** A stroke between two sampled edges. Both sides of a rag can be seen
 * during a jump. Duplicate only indices, not vertices or draw calls. */
function strip(n: number, sample: (t: number, side: number) => Point) {
  const p: number[] = [], ix: number[] = [];
  for (let i=0; i<=n; i++) {
    p.push(...sample(i/n,-1), ...sample(i/n,1));
    const k=2*i;
    if (i) ix.push(k-2,k-1,k, k,k-1,k+1, k,k-1,k-2, k+1,k-1,k);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setIndex(ix);
  return g;
}

/** Static route details join the ordinary spatial batches. Local +Z is
 * outward for walls and ledges. The flag cord alone uses metric span. */
export class Waymarks extends Forms {
  private stroke(color: string, n: number, sample: (t: number, side: number) => Point) {
    const g=strip(n,sample);
    this.add(g,color,0,0,0,1,1,1);
    g.dispose();
  }

  marker(d: Decor, solids: readonly Solid[] = []) {
    const r=new Rng(d.seed);
    this.origin.copy(d.pos); this.yaw=d.yaw; this.scale=d.scale;
    if (d.tag==='banner') this.wallSilk(r);
    else if (d.tag==='flags') {
      this.scale=1; this.yaw-=Math.PI/2;
      this.flags(d.scale,r);
    } else if (d.tag==='chalk') {
      // The authored anchor is the walkable corner, not the overhanging
      // eave. Wrap over the visible trim, including from below the jump.
      const {x,y,z}=d.pos, nx=Math.sin(d.yaw), nz=Math.cos(d.yaw);
      const alongX=Math.abs(nx)>Math.abs(nz);
      const support=solids.find(({box:{min,max}})=>Math.abs(max.y-y)<.025 && (alongX ?
        z>=min.z && z<=max.z && Math.abs((nx>0?max.x:min.x)-x)<.025 :
        x>=min.x && x<=max.x && Math.abs((nz>0?max.z:min.z)-z)<.025));
      this.chalk(r,support,alongX);
    }
  }

  private wallSilk(r: Rng) {
    this.box(ink,0,2.32,.053,.85,.06,.08);
    for (const x of [-.38,.38]) this.box(gold,x,2.32,.053,.055,.072,.092);
    // Broken bristles, a dark underwash and a seam of pale selvedge.
    const wave=(y:number)=>.048*Math.sin(y*3.8)*(2.3-y);
    const face=(x:number,y:number)=>.064+.027*Math.sin(y*3+x*6);
    this.stroke('#942525',16,(t,s)=>{
      const y=.25+2.05*t, x=wave(y)+s*.34;
      return [x,y,face(x,y)-.024];
    });
    for(let i=0;i<11;i++) {
      const left=(i-5.5)*.06, end=r.range(.01,.26);
      this.stroke(i===0 || i===10 ? '#ba2a22' : red,15,(t,s)=>{
        const y=end+(2.34-end)*t, x=left+.03+s*(.03-.026*(1-t)**16)+wave(y);
        return [x,y,face(x,y)];
      });
    }
    for (const side of [-1,1]) this.stroke('#f7b359',16,(t,s)=>{
      const y=.27+2.05*t, x=wave(y)+side*.293+s*.009;
      return [x,y,face(x,y)+.007];
    });
    // A loaded brush turns once, then breaks into a second dry tail.
    for (let i=0;i<2;i++) this.stroke(rice,34,(t,s)=>{
      const a=1.86+t*(i ? 5.92 : 5.62);
      const radius=(i ? .245 : .204)+s*(i ? .009 : .056)*(1-t*.89)*r.range(.7,1.18);
      const y=1.56+Math.sin(a)*radius, x=wave(y)+Math.cos(a)*radius;
      return [x,y,face(x,y)+.012+i*.003];
    });
    for (let i=0;i<4;i++) this.stroke(rice,10,(t,s)=>{
      const y=1.16-.51*t-i*.066, x=wave(y)-.16+.3*t+i*.035+s*(1-t)*.032;
      return [x,y,face(x,y)+.012];
    });
  }

  private flags(span: number, r: Rng) {
    const n=T.MathUtils.clamp(Math.floor(span/.52),2,40), pitch=span/(n+1);
    const sag=(t:number)=>-span*.28*t*(1-t);
    // Use a round cord so it remains visible from above as well as below.
    for(let i=0;i<=n;i++) {
      const y=sag(i/(n+1)), next=sag((i+1)/(n+1));
      this.add(round,ink,(i+.5)*pitch-span/2,(y+next)/2,0,.027,Math.hypot(pitch,next-y)+.002,.027,
        Math.atan2(next-y,pitch)-Math.PI/2);
    }
    for(let i=1;i<=n;i++) {
      const x=i*pitch-span/2, w=Math.min(.165,pitch*.36), len=r.range(.29,.44);
      const wind=r.range(.09,.19), flutter=r.range(0,6.28);
      const fabric=(t:number,s:number):Point=>{
        const u=x+w*s*(1-.15*t)+.04*t;
        return [u,sag(.5+u/span)-len*t+.025*t*s, t*(wind+.064*Math.sin(t*5+flutter+s))];
      };
      const color=i%3===1 ? red : i%3===2 ? rice : '#f19030';
      this.stroke(color,4,(t,s)=>fabric(t*.6,s));
      this.stroke(color===rice ? '#a2392d' : rice,1,(t,s)=>fabric(.6+.08*t,s));
      this.stroke(color,2,(t,s)=>fabric(.68+.32*t,s));
    }
  }

  /** Open on all four sides; even a cache approached from behind reads as
   * a vessel on a little altar. Keep the unlit structure after collection. */
  altar() {
    this.box('#495057',0,.07,0,.81,.14,.59);
    this.box(ink,0,.17,0,.69,.08,.51);
    this.box('#9e927e',0,.235,0,.76,.055,.56);
    for (const side of [-1,1]) {
      this.box('#7e2a21',side*.31,.57,0,.065,.66,.078);
      this.box(ink,side*.31,.3,0,.089,.081,.098);
      this.box(red,side*.31,.836,0,.11,.084,.14);
    }
    this.box(ink,0,.91,0,.83,.069,.21);
    this.add(round,ink,0,.276,0,.405,.039,.405);
    this.add(round,'#694532',0,.3,0,.359,.015,.359);
    this.scale=.18;
    this.roof(5.36,5.04,3.41,.94,'#b77f42');
    this.scale=1;
  }

  offering() {
    // A luminous red ink flask, bound in dark cord and a hanging paper seal.
    this.add(belly,'#ffac52',0,.475,0,.398,.369,.398);
    this.add(belly,red,0,.675,0,.248,.196,.248);
    this.add(round,ink,0,.779,0,.123,.103,.123);
    this.add(round,gold,0,.817,0,.143,.03,.143);
    this.add(round,ink,0,.603,0,.301,.038,.301);
    for (const sign of [1,-1]) {
      this.box(rice,.083,.532,sign*.191,.082,.189,.015,.23);
      this.box(red,.092,.48,sign*.201,.055,.05,.008,.18);
      this.add(belly,'#fff0b2',-.093,.531,sign*.159,.065,.091,.024,-.53);
      this.box(red,-.219,.49,sign*.072,.04,.259,.036,-.29);
    }
  }

  private chalk(r: Rng, support: Solid | undefined, alongX: boolean) {
    // Marker scale changes brush size, not the dimensions of the masonry.
    const bias=.003/this.scale;
    const bands: { from:number; to:number; face:number }[]=[];
    let top=0, base=0;
    if (support?.material==='stone' && support.tag!=='temple-step') {
      const {min,max}=support.box, height=max.y-min.y;
      const broad=alongX === (max.z-min.z>max.x-min.x);
      if (support.tag==='temple-wall') {
        top=(broad ? .08 : 0)/this.scale;
        base=height*.06/this.scale;
        bands.push({from:0,to:base,face:top});
      } else {
        const ledge=stoneLedge(height,support.tag);
        const face=broad ? ledge.broad : ledge.end;
        const seam=(ledge.cap-ledge.halfTrim)/this.scale;
        top=face.cap/this.scale;
        base=(ledge.cap+ledge.halfTrim)/this.scale;
        if (seam>0) bands.push({from:0,to:seam,face:top});
        bands.push({from:seam,to:base,face:face.trim/this.scale});
      }
    }
    bands.push({from:base,to:Infinity,face:0});
    // Broad smears with uneven pressure and dry skips between strokes.
    let x=-1.1;
    while (x<1.06) {
      const width=Math.min(1.1-x,r.range(.065,.36));
      const wear=1-Math.abs(x+width*.5)*.54;
      const depth=r.range(.12,.24)*wear, h=r.range(.105,.23)*wear;
      const color=r.pick(['#fff9e6','#fcebd6','#e9e3d9']);
      this.stroke(color,9,(t,s)=>[x+t*width,bias,s<0 ? top : -depth*r.range(.5,1)]);
      // Clip the same ragged stroke to each face. Never bridge the recess
      // with a sloped triangle or extend the top out to the wider trim.
      const ends=Array.from({length:10},()=>h*r.range(.55,1));
      for (const {from,to,face} of bands) {
        if (from>=h) continue;
        this.stroke(color,9,(t,s)=>{
          const end=ends[Math.round(t*9)];
          return [x+t*width,s<0 ? -from : -Math.max(from,Math.min(end,to)),face+bias];
        });
      }
      x+=width+r.range(.006,.047);
    }
  }
}

/** One pair of shared geometries. The renderer disposes them with its other
 * root meshes. The pickup event, never proximity or HP, spends the flask. */
export function inkCaches(root: T.Group, level: Pick<Level,'pickups'|'routes'>, material: T.Material, events?: EventBus<GameEvents>, cover?: T.Box3[]) {
  const roofs=new RoofTemplate();
  const forms=new Waymarks(false,roofs);
  forms.altar(); const altar=forms.geometry();
  forms.offering(); const inkFlask=forms.geometry();
  const flasks=new Map<number,T.Mesh>();
  for (const {id,pos} of level.pickups ?? []) {
    const route=level.routes?.find(r=>r.kind==='cache' && Math.hypot(r.end.x-pos.x,r.end.y-pos.y,r.end.z-pos.z)<.5);
    const approach=route?.moves.at(-2)?.at ?? route?.start;
    const yaw=approach ? Math.atan2(approach.x-pos.x,approach.z-pos.z) : 0;
    const base=new T.Mesh(altar,material), flask=new T.Mesh(inkFlask,material);
    base.name='cache-shrine'; flask.name='cache-ink';
    for (const m of [base,flask]) {
      m.rotation.y=yaw; m.position.copy(pos);
      m.castShadow=m.receiveShadow=true; root.add(m);
    }
    if(cover) {
      base.updateMatrix();
      roofs.place(cover,base.matrix);
    }
    flasks.set(id,flask);
  }
  if(!events) return;
  const spend=events.on('pickup', ({id})=>{
    const flask=flasks.get(id);
    if (flask) flask.visible=false;
  });
  // A death rolls back only pickups spent since the last save point.
  // A loaded level already omits the ones that stayed spent.
  const restore=events.on('worldReset', ({refilled})=>{
    for(const id of refilled) {
      const flask=flasks.get(id);
      if(flask) flask.visible=true;
    }
  });
  return ()=>{ spend(); restore(); };
}
