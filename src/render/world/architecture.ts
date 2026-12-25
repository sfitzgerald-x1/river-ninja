import * as T from 'three';
import type { Decor, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { roofStrips, RoofTemplate } from './roofCover';
import { castleStone, palacePanel } from './palace';
import { castleBays, walkableEave } from './castle';
import { lanternTower } from './empress';
import { GrowBuf } from './typedBuf';

const ink='#23232b', gold='#e29f42', cinnabar='#c43522', slate='#414e5e';
const lamp='#ffac52', screen='#dfc9aa', stone='#80888c', lacquer='#562625';
const shaft16=new T.CylinderGeometry(.5,.5,1,16);
const round=new T.CylinderGeometry(.5,.5,1,8), point=new T.CylinderGeometry(.016,.5,1,7);
const bead=new T.IcosahedronGeometry(.5,0), silk=new T.SphereGeometry(.5,8,4);
const clasp=new T.CylinderGeometry(.5,.5,1,8,1,true);
const knocker=new T.TorusGeometry(.43,.07,6,16);

// Mark the upper arris before bending the fascia. Interpolation down its
// front face lets the snow curl over by a few cm, visible from the trail.
export function markRim(g:T.BufferGeometry,cut=0) {
  const p=g.attributes.position, rim=new Uint8Array(p.count);
  for(let i=0;i<p.count;i++) if(p.getY(i)>cut) rim[i]=1;
  g.setAttribute('rim',new T.BufferAttribute(rim,1));
  return g;
}

/** One continuous hip from a swept drip edge to the ridge. The long slopes
 * and the triangular ends share the very same corner curve. */
function hip(width:number,depth:number,rise:number,lower:number,upper:number) {
  const xyz:number[]=[], index:number[]=[];
  const ridge=Math.max(0,(width-depth)*.49), cols=12, rows=Math.ceil((upper-lower)*7);
  for(let side=0;side<4;side++) {
    const base=xyz.length/3, end=side%2, sign=side<2?1:-1;
    for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++) {
      const u=i*2/cols-1, v=lower+(upper-lower)*j/rows;
      const x=(end?1:u)*(width*.5*(1-v)+ridge*v);
      const z=(end?-u:1)*depth*.5*(1-v);
      const y=rise*(v*(.34+.66*v)+.23*u**4*(1-v)**2);
      xyz.push(sign*x,y,sign*z);
      if(i && j) {
        const k=base+j*(cols+1)+i;
        index.push(k-cols-2,k,k-1,k-cols-2,k-cols-1,k);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setIndex(index);
  return g;
}

/** Local-space kit. Forms bakes these into the same spatial ink batches as
 * ordinary houses; even the individual cusps and pendants cost no draws. */
export abstract class Architecture {
  constructor(protected readonly winter=false, protected readonly cover?: T.Box3[] | RoofTemplate) {}
  /** Position-component offsets in the current cell, only for alarm gates. */
  paperRanges?: Map<Decor, number[]>;
  // Float64: vertices are draped and sheared in place before they are packed into float32.
  protected points = new GrowBuf<Float64Array>(Float64Array);
  protected indices = new GrowBuf<Uint32Array>(Uint32Array);
  // The terrain wash needs the continuous drip line, not the sampled
  // half-metre flake grid. Measure the same triangles before rasterization.
  hallEaves?: { ends: T.Vector2; sides: T.Vector2; porch: T.Vector2; gilt: T.Vector2 };
  protected recordRoof(start:number,extent?:T.Vector2) {
    const {cover,points,indices,yaw}=this,end=indices.length;
    if(extent) for(let i=start;i<end;i++) {
      const j=indices.data[i]*3;
      extent.x=Math.max(extent.x,Math.abs(points.data[j]-this.origin.x));
      extent.y=Math.max(extent.y,Math.abs(points.data[j+2]-this.origin.z));
    }
    if(cover instanceof RoofTemplate) cover.parts.push((out,matrix)=>roofStrips(out,points.data,indices.data,start,end,yaw,matrix));
    else if(cover) roofStrips(cover,points.data,indices.data,start,end,yaw);
  }
  protected origin=new T.Vector3();
  protected yaw=0;
  protected abstract capBox(c:string,x:number,y:number,z:number,w:number,h:number,d:number):void;
  protected abstract box(c:string,x:number,y:number,z:number,w:number,h:number,d:number,tilt?:number):void;
  protected abstract add(g:T.BufferGeometry,c:string,x:number,y:number,z:number,w:number,h:number,d:number,tilt?:number):void;

  // Bend a single fascia rather than overlapping coplanar box segments.
  private sweep(color:string,y:number,z:number,w:number,h:number,d:number,lift:number,curve=4) {
    const band=new T.BoxGeometry(w,h,d,12), p=band.attributes.position;
    if(this.winter && (color===ink || color===lacquer)) markRim(band);
    for(let i=0;i<p.count;i++) p.setY(i,p.getY(i)+lift*(p.getX(i)*2/w)**curve);
    this.add(band,color,0,y,z,1,1,1); band.dispose();
  }

  protected roof(y:number,w:number,d:number,h:number,trim:string,skirt=false,eaves?:Architecture['hallEaves']) {
    const start=this.indices.length;
    const lip=Math.min(.21,h*.125);
    const skin=hip(w,d,h,0,1);
    this.add(skin,slate,0,y,0,1,1,1);
    // Give the upturned corners a dark soffit when seen from the stairs.
    skin.index!.array.reverse();
    this.add(skin,ink,0,y-lip,0,1,1,1); skin.dispose();
    this.recordRoof(start);
    const yaw=this.yaw;
    for(let face=0;face<4;face++) {
      this.yaw=yaw+face*Math.PI/2;
      const span=face%2?d:w, z=(face%2?w:d)*.5;
      const n=Math.min(24,Math.max(8,Math.ceil(span/.78)));
      const fascia=this.indices.length;
      this.sweep(ink,y-lip*.5,z,span+.05,lip+.02,.14,h*.23);
      // Butt the gold strip against the fascia's front. Keep the full
      // rectangular roof footprint without stacking their end faces.
      this.sweep(trim,y-lip*.38,z+.0825,span+.05,lip*.21,.025,h*.23);
      // Extend each fascia pair through the continuous rectangular hip,
      // never through the uncovered notch between perpendicular strips.
      this.recordRoof(fascia,face%2 ? eaves?.sides : eaves?.ends);
      for(let j=0;j<n;j+=2) {
        const u=(j+.5)*2/n-1, dy=h*.23*u**4;
        const tilt=Math.atan(h*1.84*u**3/span);
        this.box('#764737',u*span*.5,y+dy-lip*1.22,z-.19,.14,lip*.63,.49,tilt);
      }
    }
    this.yaw=yaw;
    if(skirt) return; // the upper gallery replaces the ridge
    const rw=Math.max(.24,(w-d)*.98);
    this.capBox(ink,0,y+h,0,rw+.57,lip*1.55,.39);
    this.box(trim,0,y+h+lip*.8,0,rw+.71,lip*.26,.24);
    for(const side of [-1,1]) {
      const x=side*(rw/2+.31);
      this.box(ink,x,y+h+.14,0,.68,.23,.41,side*.52);
      this.add(point,trim,x+side*.19,y+h+.42,0,.27,.54,.31,-side*.39);
    }
  }

  // Shallow tiled cap, including the ridge, entirely within the authored
  // envelope. Unlike the palace these gates meet the cut on both sides.
  protected gateRoof(y:number,w:number,d:number,h:number) {
    const start=this.indices.length;
    this.box(ink,0,y+h*.092,0,w*.99,h*.184,d*.83);
    const skin=hip(w,d,h*.69,0,1);
    this.add(skin,slate,0,y+h*.16,0,1,1,1);
    skin.index!.array.reverse();
    this.add(skin,ink,0,y+h*.045,0,1,1,1); skin.dispose();
    this.capBox('#516276',0,y+h*.90,0,w-.92*d,h*.20,d*.13);
    const n=Math.max(4,Math.floor(w/.31));
    for(const side of [-1,1]) {
      this.sweep(lacquer,y+h*.091,side*d*.463,w,h*.18,d*.073,h*.159);
      this.sweep(gold,y+h*.12,side*d*.493,w-.036,h*.045,d*.014,h*.159);
      for(let i=0;i<n;i++) {
        const u=(i+.5)*2/n-1;
        this.add(bead,'#516276',w*.5*u,y+h*(.215+.159*u**4),side*d*.461,w*.56/n,h*.29,d*.076);
      }
    }
    this.recordRoof(start);
  }

  private barredDoor(w:number,h:number,d:number,r:Rng) {
    // Continuous dark reveal behind two separately strapped cedar leaves.
    this.box(ink,0,h*.5,0,w,h,d*.86);
    const n=Math.ceil(w/.86), pitch=w*.5/n;
    for(const sign of [-1,1]) {
      for(let j=0;j<n;j++) this.box(r.pick(['#823e28','#83604a','#91462c']),sign*(j+.5)*pitch,h*.5,0,
        pitch*.96,h*.994,d*.90);
      for(const u of [.026,.469]) this.box(lacquer,sign*w*u,h*.5,0,w*.041,h*.996,d*.92);
      for(const v of [.065,.30,.74,.935]) {
        this.box(ink,sign*w*.25,h*v,0,w*.492,h*.046,d*.937);
        for(let j=0;j<n;j+=2) for(const face of [-1,1])
          this.add(bead,gold,sign*(j+.5)*pitch,h*v,face*d*.468,.11,.11,.064*d);
      }
      for(const face of [-1,1]) {
        const k=Math.min(w/10,h/6,d), x=sign*w*.064;
        this.box(ink,x,h*.59,face*d*.46,.44*k,.44*k,.039*d,Math.PI/4);
        this.add(bead,gold,x,h*.59,face*d*.48,.21*k,.21*k,.04*d);
        this.add(knocker,gold,x,h*.59-.225*k,face*d*.47,.57*k,.57*k,.33*d);
      }
    }
    this.box('#83604a',0,h*.43,0,w*.925,h*.071,d*.968);
    for(const u of [-.397,-.122,.122,.397]) this.box(ink,u*w,.43*h,0,.033*w,.105*h,d);
  }

  private pendant(x:number,top:number,z:number,k:number,c=lamp) {
    this.add(silk,c,x,top-.6*k,z,.61*k,.83*k,.61*k);
    for(const f of [.24,.96]) this.add(clasp,ink,x,top-f*k,z,.4*k,.088*k,.4*k);
    this.box(gold,x,top-.11*k,z,.04*k,.28*k,.04*k);
    this.box(cinnabar,x,top-1.13*k,z,.068*k,.33*k,.068*k);
  }

  private facade(y:number,w:number,h:number,d:number,red:boolean,blue:boolean) {
    const body=blue?'#344660':red?'#982621':ink, pillar=blue?'#546275':red?cinnabar:lacquer;
    this.box(body,0,y+h*.5,0,w,h,d);
    const yaw=this.yaw;
    for(let face=0;face<4;face++) {
      this.yaw=yaw+face*Math.PI/2;
      const span=face%2?d:w, z=(face%2?w:d)*.5, bays=Math.max(3,2*Math.floor(span/5.8)+1);
      if(span<1.5) continue;
      const pitch=(span-.26)/bays, top=y+h;
      for(let j=0;j<=bays;j++) {
        const x=(j-bays/2)*pitch;
        this.add(clasp,pillar,x,y+h*.49,z-.086,.36,h*.98,.36);
        for(const f of [.085,.78]) this.add(clasp,gold,x,y+h*f,z-.086,.38,.084,.38);
        for(let k=0;k<3;k++) this.box(k===1?pillar:body,x,top-.59+.192*k,z+.18*k,.66+k*.38,.19,.49+.28*k);
        if(j===bays) continue;
        const cx=x+pitch/2, door=j===(bays-1)/2;
        this.box(door?pillar:screen,cx,y+h*.45,z,pitch-.31,h*(door?.89:.52),.071);
        this.box(body,cx,y+h*.42,z+.05,.072,h*.73,.08);
        if(door) {
          for(const side of [-1,1]) this.add(bead,gold,cx+side*.18,y+h*.39,z+.11,.19,.19,.09);
        } else if(face%2===0 && j%2===0) this.pendant(cx,top-.35,z+.66,Math.min(h*.37,1.37),blue?'#93cbed':lamp);
      }
      for(const f of [.1,.73,.91]) this.box(pillar,0,y+h*f,z+.022,span-.17,.14,.13);
      this.box(blue?'#a1bfd3':gold,0,top-.14,z+.18,span+.33,.066,.38);
    }
    this.yaw=yaw;
  }

  // Bell-shaped porch gable. Two mirrored cheeks descend into a slight
  // kick at each end; the copper chrysanthemum sits over the entry bay.
  private porch(y:number,z:number,w:number,red:boolean,eaves?:Architecture['hallEaves']) {
    const h=w*.27;
    for(const sign of [-1,1]) {
      const lift=(u:number)=>h*(.8*Math.exp(-5*u*u)+.18*u**6);
      for(let i=0;i<12;i++) {
        const x=(i+.5)/12, rise=lift(x);
        const a=sign*Math.atan(24*(lift((i+1)/12)-lift(i/12))/w);
        const width=w/24/Math.cos(a)+.014;
        this.box(red?'#ae3222':ink,sign*x*w*.5,y+rise*.5,z,w/24+.01,rise+.14,.37);
        // The thinner gilt lip projects farther forward but not as wide
        // as the tilted slate. Keep its footprint independent at the tips.
        const start=this.indices.length;
        this.box(slate,sign*x*w*.5,y+rise+.13,z-.42,width,.24,1.46,a);
        this.recordRoof(start,eaves?.porch);
        const lip=this.indices.length;
        this.box(gold,sign*x*w*.5,y+rise+.06,z+.335,width,.055,.07,a);
        this.recordRoof(lip,eaves?.gilt);
      }
    }
    this.box(red?cinnabar:lacquer,0,y-.079,z,w+.15,.18,.55);
    for(const sign of [-1,1]) this.pendant(sign*w*.38,y,z,1.14);
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6, r=h*.126;
      this.add(bead,gold,r*Math.cos(a),y+h*.33+r*Math.sin(a),z+.21,r*1.43,r*.58,.088,a);
    }
    this.add(bead,gold,0,y+h*.33,z+.22,h*.19,h*.19,.11);
  }

  private hall(w:number,h:number,d:number,red:boolean,small:boolean,blue=false,open=false) {
    const trim=blue?'#a1bbcb':gold;
    if(!open) this.facade(0,w,h,d,red,blue);
    else {
      // Only a ceiling slab. The authored columns, doors, beams and walls
      // define all interior clearance; never fill the fight room with a box.
      this.box(ink,0,h*.5,0,w,h,d);
      for(let x=-w*.5+.43;x<w*.5;x+=1.06) this.box('#744032',x,0,0,.18,.13,d+.35);
      for(let z=-d*.5+.29;z<d*.5;z+=2.12) this.box('#9a5931',0,-.07,z,w-.046,.16,.22);
      for(const side of [-1,1]) for(let j=-2;j<=2;j++) this.pendant(j*w*.173,-.15,side*(d*.5-1.33),1.24);
    }
    const storey=open?Math.min(9,w*.3):h;
    const rise=Math.min(d*.34,storey*.82), eave=Math.min(2.3,storey*.36);
    const measure=open && !small ? this.hallEaves : undefined;
    this.roof(h,w+eave*2,d+eave*2,rise,trim,false,measure);
    if(w>10 && !blue) {
      const yaw=this.yaw;
      for(const face of [0,Math.PI]) {
        this.yaw=yaw+face;
        this.porch(h-.36,d*.5+eave,Math.min(w*.45,8.8),red,measure);
      }
      this.yaw=yaw;
    }
    if(small) return;
    const upper=h+rise*.29, width=w*.67, depth=d*.62;
    this.facade(upper,width,storey*.68,depth,red,blue);
    this.roof(upper+storey*.68,width+eave*1.86,depth+eave*1.86,rise*1.16,trim);
    const y=upper+storey*.68+rise*1.16;
    this.add(round,ink,0,y+.96,0,.11,2.18,.11);
    for(let i=0;i<7;i++) this.add(round,trim,0,y+.38+.21*i,0,.81-.084*i,.072,.81-.084*i);
    this.add(point,gold,0,y+2,0,.26,.84,.26);
  }

  /** A timber bay between the gatehouse and the rock. Measure the iron
   * straps down from the parapet so they line up across buried footings. */
  private wing(span:number,h:number,depth:number,r:Rng) {
    const n=Math.ceil(span/.37),pitch=span/n;
    this.box(ink,0,(h-.36)/2,0,span,h-.4,depth*.76);
    for(let i=0;i<n;i++) {
      const x=(i+.5)*pitch-span/2;
      this.box(r.pick(['#83604a','#4e3832','#823e28','#4e3832']),x,(h-.36)/2,0,pitch-.012,h-.36,depth*.9);
    }
    // A capped beam, fitted uprights and bronze dogs; no projecting steps.
    this.capBox(ink,0,h-.18,0,span,.36,depth);
    this.box(lacquer,0,h-.44,0,span-.04,.15,depth*.97);
    this.box(lacquer,-span/2+.13,(h-.36)/2,0,.24,h-.43,depth*.96);
    for(let y=h-.77;y>.2;y-=2.85) {
      this.box(ink,0,y,0,span,.235,depth);
      for(const side of [-1,1]) for(const x of [-span/2+.13,.17]) {
        this.add(bead,gold,x,y,side*depth/2,.108,.108,.036);
      }
    }
  }

  // These uprights flank the removable leaves. Recess the wood *into*
  // the footprint for the iron straps rather than adding climbable steps.
  private sealPost(w:number,h:number,d:number) {
    this.box('#773b2f',0,h*.5,0,w-.046,h-.22,d-.046);
    for(const sign of [-1,1]) {
      this.box(lacquer,sign*(w/2-.094),h*.5,0,.14,h-.16,d-.037);
      this.box(lacquer,0,h*.5,sign*(d/2-.094),w-.037,h-.16,.14);
    }
    this.box(slate,0,.44,0,w,.88,d);
    this.box(lacquer,0,h-.46,0,w-.02,.54,d-.02);
    for(const y of [1,h*.36,h*.68,h-1.05,h-.29]) {
      this.box(ink,0,y,0,w-.012,.26,d-.012);
      if(y<h-.5) this.box(ink,0,y+.23,0,w,.068,d);
      for(let side=0;side<4;side++) {
        const span=side%2?d:w,depth=side%2?w:d;
        for(const off of [-1,1]) this.add(bead,gold,off*(span*.5-.16),y,depth/2-.01,.11,.11,.02);
        this.yaw+=Math.PI/2;
      }
    }
    this.box(gold,0,h-.1,0,w,.05,d);
    this.capBox(ink,0,h-.035,0,w,.07,d);
  }

  // The hard-line roof doubles as a landing. Sweep the *underside* of
  // the tiled course and keep its crown flush across the whole lintel.
  private sealRoof(w:number,h:number,d:number) {
    const start=this.indices.length;
    if(d>w) this.yaw=Math.PI/2;
    const span=Math.max(w,d),depth=Math.min(w,d);
    this.box(lacquer,0,h*.48,0,span-.05,h*.96,depth-.16);
    // Recess the bed; flush rows below run right to both drip edges.
    this.box(ink,0,h*.90,0,span,.048*h,depth);
    const n=Math.ceil(span/.32),pitch=span/n;
    for(let j=0;j<n;j++) {
      const x=(j+.5)*pitch-span/2, lift=.25*(x*2/span)**4;
      this.capBox(j%3===0?'#36414a':slate,x,h*.962,0,pitch,.076*h,depth);
      const tileHeight=(.57-lift)*h;
      this.box(j%2?'#455362':'#586473',x,.876*h-tileHeight/2,0,pitch-.008,tileHeight,depth-.06);
      this.box('#283341',x,.876*h-tileHeight/2,0,.08,tileHeight-.022,depth-.012);
      for(const side of [-1,1]) {
        this.box(ink,x,.124*h,side*(depth*.5-.08),pitch*.56,.24*h,.12);
        this.add(bead,j%4===0?gold:slate,x,(.305+lift)*h,side*(depth*.5-.012),.126,.126,.024);
      }
    }
    for(const side of [-1,1]) {
      this.sweep(ink,.307*h,side*(depth/2-.046),span,.168*h,.077,.25*h);
      this.sweep('#aa773c',.212*h,side*(depth/2-.036),span-.028,.036*h,.068,.25*h);
    }
    this.recordRoof(start);
  }

  // A row of roll tiles follows the same fourth-power kick as the hip.
  // Keep the narrow ribs in the welded cell, not separate roof instances.
  private tiledHip(y:number,w:number,d:number,rise:number,trim:string,skirt=false) {
    this.roof(y,w,d,rise,trim,skirt);
    const yaw=this.yaw, ridge=(w-d)*.49;
    const xyz:number[]=[],idx:number[]=[];
    for(let face=0;face<4;face++) {
      this.yaw=yaw+face*Math.PI/2;
      const end=face%2,half=(end?d:w)/2,depth=(end?w:d)/2;
      const n=Math.ceil(half/.32);
      xyz.length=idx.length=0;
      for(let j=-n;j<=n;j++) {
        const x=j*half/n,run=Math.min(1,(half-Math.abs(x))/(half-(end?0:ridge)));
        if(run<.05) continue;
        const base=xyz.length/3;
        for(let k=0;k<=7;k++) {
          const v=run*k/7,span=half*(1-v)+(end?0:ridge*v),u=span>0?x/span:0;
          const z=depth*(1-v)+(end?ridge*v:0),cy=y+rise*(v*(.34+.66*v)+.23*u**4*(1-v)**2);
          xyz.push(x-.055,cy-.014,z,x,cy+.061,z,x+.055,cy-.014,z);
          if(k) for(let t=0;t<2;t++) {
            const a=base+k*3+t;
            idx.push(a-3,a-2,a,a,a-2,a+1);
          }
        }
        this.add(bead,'#708696',x,y+rise*.23*(x/half)**4-.014,depth+.035,.15,.15,.115);
      }
      const ribs=new T.BufferGeometry();
      ribs.setAttribute('position',new T.Float32BufferAttribute(xyz,3));ribs.setIndex(idx);
      this.add(ribs,'#516276',0,0,0,1,1,1);ribs.dispose();
    }
    this.yaw=yaw;
    if(skirt) return;
    // Onigawara: flared cheek tiles, raised brow and a glazed round boss.
    for(const side of [-1,1]) {
      const x=(ridge+.52)*side;
      this.add(bead,slate,x,y+rise+.19,0,.49,.85,.78);
      this.add(bead,trim,x+side*.21,y+rise+.18,0,.12,.32,.32);
      for(const z of [-1,1]) this.add(point,ink,x+side*.09,y+rise+.59,z*.2,.28,.48,.28,-side*.37);
    }
  }

  /** One lintel owns both continuous roofs. The post pair still owns the
   * full-height cheeks up to the containment line, including the shorter
   * closed court. No ornament below the tie beam spills into the swing. */
  private entrance(s:Solid,w:number,h:number,d:number,r:Rng) {
    const imperial=this.palaceCourt && s.group===102;
    const seat=imperial && this.palaceCrowned ? .028 : 0;
    const beam=imperial?'#a42a23':'#2e3746',pine=imperial?'#682024':'#495766';
    const silver=imperial?gold:'#a1bbcb',plaster=imperial?'#f4eadd':'#cad3cf',bronze=imperial?gold:'#557778';
    const z=d/2;
    if(s.tag==='gatehouse') {
      const base=h*.24;
      this.box(ink,0,base*.5,0,w,base,d-.03);
      const n=Math.ceil(base/.58),rise=base/n;
      for(let i=0;i<n;i++) {
        const split=(i%2?.22:-.22)*w;
        for(const side of [-1,1]) {
          const width=w/2-side*split;
          this.box(r.pick([stone,'#747879','#737876']),side*(w-width)/2,(i+.5)*rise,0,width-.012,rise-.016,d+.034);
        }
        for(const side of [-1,1]) if(r.next()<.7) {
          for(let k=0;k<4;k++) this.add(bead,'#738051',split+r.range(-.24,.24),(i+1)*rise+r.range(-.06,.03),
            side*(z+.024),r.range(.18,.44),r.range(.09,.21),.089,r.range(-.4,.4));
        }
      }
      this.box(slate,0,base,0,w-.022,.19,d+.08);
      this.box(plaster,0,(h+base)/2,0,w-.7,h-base-.06,d-.09);
      // Only ungrouped court jambs meet a stone lintel or wall flush at
      // the return. Project the outside edge and top past the coping,
      // keeping the hinges in place.
      const lip=s.group===undefined ? .01 : 0, top=h-seat+lip;
      for(const side of [-1,1]) {
        const x=side*(w/2-.19);
        this.box(beam,x+side*lip/2,(top+base)/2,0,.38+lip,top-base,d+.07);
        // Paired iron hinge straps with domed rivets on both returns.
        for(const y of [base+.25,base+1.04]) {
          this.box(ink,x,y,0,.368,.18,d+.125);
          for(const face of [-1,1]) {
            this.add(bead,silver,x,y,face*(z+.069),.087,.087,.066);
            this.add(round,bronze,x+side*.102,y,face*(z+.079),.109,.317,.109);
          }
        }
      }
      return;
    }
    const width=w+4, eave=h-Math.min(2.55,h*.32);
    this.box(beam,0,(h-seat)/2+.1,0,w,h-.2-seat,d-.042);
    this.box(ink,0,.22,0,width+.32,.44,d+.26);
    // Stone sill along the outer reveal, clear of the moving leaves.
    this.box('#626e75',0,-4.035,-z+.116,w-.024,.094,.22);
    for(const face of [-1,1]) {
      const f=face*z;
      this.box(pine,0,.31,f+face*.17,width+.68,.24,.24);
      this.box(silver,0,.19,f+face*.28,width+.71,.041,.056);
      this.box(plaster,0,eave/2+.5,f+face*.063,width-.16,eave-1,.086);
      for(let i=-2;i<=2;i++) this.box(beam,i*(width-.35)/4,eave/2+.46,f+face*.17,.23,eave-.63,.28);
      for(let i=-1;i<=1;i+=2) {
        // Deep latticed bays and unbroken outer fields of lime plaster.
        const x=i*width*.12;
        this.box(ink,x,eave*.62,f+face*.114,width*.2,eave*.39,.072);
        for(let k=-3;k<=3;k++) this.box(pine,x+k*.207,eave*.62,f+face*.162,.067,eave*.4,.081);
        this.pendant(i*(w/2+.83),.82,face*(z+.82),1.12,imperial?lamp:'#93cbed');
        for(const a of [1.82,3.55]) {
          this.box(beam,i*a,eave-.32,face*(z+.54),.33,.27,1.43);
          this.box(pine,i*a,eave+.18,face*(z+1.01),.215,.79,.24);
          this.box(pine,i*a,eave-.52,face*(z+.59),.72,.16,.57);
          this.box(silver,i*a,eave-.36,face*(z+1.27),.19,.17,.078);
        }
      }
      for(const y of [eave*.42,eave*.831,eave-.2]) this.box(beam,0,y,face*(z+.218),width+.16,.14,.19);
      // A silver moon crest pinned through the lintel, visible from the stair.
      this.box(ink,0,.45,face*(z+.35),.61,.61,.11,Math.PI/4);
      this.add(knocker,silver,0,.45,face*(z+.408),.56,.56,.26);
      this.add(bead,bronze,0,.45,face*(z+.425),.28,.28,.082);
    }
    if(seat) {
      this.roof(.94,width+.37,d+2.85,1.19,silver,true);
      // Only a skirt below the occupied crown, not a second pitched ridge
      // through its floor. The lintel remains the full-height support.
      this.roof(eave,width+5.77,d+4.54,h-eave-.08,silver,true);
      this.box(ink,0,h-.083,0,width+.08,.166,d+.13);
      this.yaw=Math.PI;
      for(const side of [-1,1]) this.standard(side*3.17,3.04,z+.423,.94,3.87);
      this.yaw=0;
    } else {
      this.tiledHip(.94,width+3.16,d+2.85,1.19,silver,true);
      this.tiledHip(eave,width+5.77,d+4.54,h-eave+.99,silver);
    }
  }

  // The ascent has the same four kick plinths, but no palace additions.
  palaceCourt=false;
  palaceCrowned=false;

  protected panel(g:T.BufferGeometry,y=0,finish=ink) {
    this.add(g,finish,0,y,0,1,1,1); g.dispose();
  }

  private palace(s:Solid,w:number,h:number,d:number,r:Rng) {
    const crown=s.tag==='palace-crown';
    if(s.tag==='palace-gallery') {
      // The two floors share one cap. Inlay the intermediate timber course
      // rather than suggesting a ledge halfway up an unbroken kick wall.
      const roof=1.12,foot=Math.max(.5,h-10.32),storey=(h-foot-roof)/2;
      // End the side galleries at the north face, including the chamfered
      // stone plinth. No skirt or trim should remain in the old tower sites.
      const stone=castleStone(w,foot,d,r,.061,1.64);
      if(d>w) {
        const p=stone.attributes.position;
        for(let i=0;i<p.count;i++) if(p.getZ(i)>d/2) p.setZ(i,d/2);
      }
      this.panel(stone);
      for(let i=0;i<2;i++) this.panel(castleBays(w,storey,d),foot+i*storey);
      const start=this.indices.length;
      this.panel(walkableEave(w,d,roof,0),h-roof);
      this.recordRoof(start);
      return;
    }
    const tiers=crown?1:2;
    const foot=crown?0:Math.max(.5,h-tiers*4.12);
    if(foot) this.panel(castleStone(w,foot,d,r,.135));
    const step=(h-foot)/tiers;
    for(let i=0;i<tiers;i++) {
      const base=foot+step*i, last=i===tiers-1;
      const rise=crown ? 1.35 : last ? .97 : .78;
      this.panel(castleBays(w,step-rise,d,crown),base);
      const start=this.indices.length;
      // The deep rear crown meets the cliff at its northwest corner. A
      // full drip edge puts the player's heel on rock above the tiles.
      const reach=crown && d>1 ? .175 : last ? .275 : .19;
      this.panel(walkableEave(w,d,rise,reach,crown),base+step-rise);
      this.recordRoof(start);
      if(!last) continue;
      for(const side of [-1,1]) for(const face of [-1,1]) {
        this.pendant(side*(w/2-.54),h-rise+(crown ? .34 : .21),face*(d/2+(crown ? .04 : .076)),.66);
      }
      if(crown) {
        this.yaw=Math.PI;
        this.gable(0,h-rise-.67,d/2+.084,4.75,1.49);
        this.dragons(w*.36,h-1.04,.37,d/2+.099);
        this.yaw=0;
      }
    }
  }

  // A triangular hafu and lacquered bargeboards. Its base crosses the
  // fascia; keep the small door version below the walkable coping.
  private gable(x:number,y:number,z:number,w:number,h:number) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute([-w/2,0,0,w/2,0,0,0,h,0],3));
    this.add(g,'#f4eadd',x,y,z,1,1,1);g.dispose();
    this.box(ink,x,y,z,w+.2,.18,.19);
    const slope=Math.atan2(h,w/2),length=Math.hypot(h,w/2);
    for(const side of [-1,1]) {
      const u=x+side*w/4;
      this.box(slate,u,y+h/2,z-.022,length+.32,.26,.29,-side*slope);
      this.box(gold,u,y+h/2,z+.134,length+.26,.052,.028,-side*slope);
    }
    this.add(bead,ink,x,y+h*.39,z+.046,h*.69,h*.69,.17);
    this.add(knocker,gold,x,y+h*.39,z+.127,h*.45,h*.45,.24);
    this.add(bead,gold,x,y+h*.39,z+.142,h*.19,h*.19,.064);
  }

  /** Pair of gilded ridge dragons. The jaw sits on the ridge, the fin
   * hooks back over the scales and the two horns frame a red eye. */
  private dragons(x:number,y:number,k=1,z=0) {
    for(const side of [-1,1]) {
      for(let i=0;i<6;i++) {
        const t=i/5,w=(.78-.46*t)*k;
        this.add(bead,i%2?gold:'#ffd476',side*(x+.53*k*Math.sin(t*3)),y+k*(.29+1.15*t),z,w,.55*k,w,-side*.39);
      }
      this.add(bead,gold,side*(x-.31*k),y+.28*k,z,.92*k,.29*k,.44*k,side*.12);
      this.add(bead,ink,side*(x-.37*k),y+.19*k,z,.76*k,.074*k,.39*k);
      for(const face of [-1,1]) {
        this.add(point,gold,side*(x+.09*k),y+.79*k,z+face*.19*k,.18*k,.89*k,.19*k,-side*.39);
        this.add(bead,cinnabar,side*(x-.124*k),y+.41*k,z+face*.29*k,.15*k,.17*k,.14*k);
      }
      for(const fin of [-1,1]) this.add(point,gold,side*(x+.04*k)+fin*.13*k,y+1.69*k,z,.28*k,.87*k,.23*k,-fin*.52);
    }
  }

  private standard(x:number,y:number,z:number,w:number,h:number) {
    this.box('#aa201e',x,y,z,w,h,.063);
    this.box(lacquer,x,y+h/2-.03,z,w+.21,.14,.119);
    for(const sign of [-1,1]) {
      this.box(gold,x+w*.43*sign,y,z+.042,.036,h-.17,.025);
      this.box(ink,x+w*.36*sign,y+h/2-.03,z-.23,.085,.11,.46);
    }
    this.add(knocker,gold,x,y+h*.18,z+.036,.71*w,.71*w,.25);
    for(let i=0;i<3;i++) this.add(bead,gold,x+.11*w*Math.sin(i*2.094),y+h*.18+.11*w*Math.cos(i*2.094),z+.047,.15,.23,.079,.6-i*2.094);
    this.box(gold,x,y-h*.18,z+.038,.081,h*.31,.027);
  }

  private keep(w:number,h:number,d:number,r:Rng) {
    // The 22 m hall occupies the west end of a 34 m court. Treat the
    // surplus as a lower connecting wing, saving its last 1.5 m to
    // mirror the strip wall across the porch. Neither half moves its
    // footing. Only the decorative eaves span the entire front.
    const centre=this.origin.x,offset=(34-w)/2,cheek=1.5;
    const wing=offset*2-cheek;
    this.origin.x=centre-(w-wing)/2;
    // The west perimeter toe runs 12 mm below the stonework.
    this.box(ink,0,.019,0,wing,.038,d-.048);
    this.rampart(wing,h,d,r,.038);
    this.origin.x=centre+wing/2;
    const hall=w-wing,foot=h-14.2,porch=foot+6.2;
    this.panel(castleStone(hall,foot,d,r,0,1,true));
    this.panel(castleBays(hall,6.2,d,true,cheek),foot);
    this.panel(castleBays(hall,h-porch,d,false,cheek),porch);
    this.origin.x=centre+offset;
    this.roof(porch,hall+cheek+2.4,d+2.8,3.4,gold,true);
    this.roof(h-1.5,hall+cheek+3.3,d+3,4.1,gold,true);
    this.yaw=Math.PI;
    this.porch(porch-.21,d/2+1.02,8.1,true);
    for(const side of [-1,1]) {
      this.gable(side*4.16,h-1.5,d/2+1.22,4.8,1.86);
      this.box(gold,3.44*side,porch-.58,d/2+.09,.191,.193,.245);
      this.pendant(side*4.53,porch+.17,d/2+.62,1.24);
      this.standard(side*4.25,porch-2.86,d/2+.137,1.1,5.38);
    }
    // Shimenawa with folded paper streamers, fixed above the entrance.
    const sag=(u:number)=>porch-.58-.69*(1-u*u);
    for(let i=0;i<16;i++) {
      const u=i/8-1,dy=sag(u+.125)-sag(u),dx=.43;
      this.box('#c69145',(u+.0625)*dx*8,sag(u)+dy/2,d/2+.134,Math.hypot(dx,dy)+.012,.121,.128,Math.atan2(dy,dx));
      if(i%2) for(let j=0;j<3;j++) this.box(screen,u*dx*8+.068*(j%2),sag(u)-.135-j*.2,d/2+.158+j*.007,.185,.246,.046,j%2?.57:-.57);
    }
    let y=h;
    for(const [span,depth,rise,pitch] of [[13,10,3.8,3.8],[11.4,8.7,4.26,3.74],[9.7,7,4.15,3],[8,5.8,4.1,3.4]]) {
      const top=span===8;
      this.panel(castleBays(span,rise,depth,top),y);
      y+=rise;
      this.roof(y-.06,span+3.8,depth+3.7,pitch,gold,!top);
      if(span===11.4) this.gable(0,y-.06,depth/2+1.54,8,2.51);
      if(top) {
        this.box(lacquer,0,y-rise+.56,depth/2+.51,span+.86,.28,1.05);
        for(const a of [1.03,1.47]) this.box(cinnabar,0,y-rise+a,depth/2+.97,span+.86,.116,.165);
        for(let j=-7;j<=7;j++) this.box(cinnabar,j*span/14,y-rise+1.12,depth/2+.97,.119,1.16,.118);
        this.dragons((span-depth+.1)*.49+.36,y+pitch-.06);
      }
    }
    this.yaw=0;
    this.origin.x=centre;
  }

  private rampart(w:number,h:number,d:number,r:Rng,base=0) {
    const plinth=h-5.28;
    this.panel(castleStone(w,plinth-base,d,r,0,1.64,true),base);
    this.panel(castleBays(w,4.16,d),plinth);
    const start=this.indices.length;
    this.panel(walkableEave(w,d,1.12,0),h-1.12);
    this.recordRoof(start);
  }

  // Fit the parapet into the last metres of the box. Only the drip tiles
  // overhang; the three-metre side gates end exactly at the stone returns.
  private parapet(w:number,h:number,d:number,outer:boolean) {
    const rise=outer ? .58 : .32, lip=outer ? .23 : .14, wall=h-rise;
    this.box('#f4eadd',0,wall/2,0,w,wall,d);
    const bays=Math.ceil(w/(outer?4.3:3.3));
    for(let j=0;j<=bays;j++) this.box('#4e3832',(j/bays-.5)*(w-.2),wall/2,0,.16,wall,d+.046);
    for(const y of [.08,wall-.11]) this.box(ink,0,y,0,w-.024,.16,d+.065);
    const cap=new T.BoxGeometry(w,lip,d+.25,1,1,2);
    const p=cap.attributes.position;
    for(let i=0;i<p.count;i++) if(p.getY(i)>0 && p.getZ(i)===0) p.setY(i,rise-lip*.73);
    this.panel(cap,wall+lip/2,slate);
    this.capBox(ink,0,h-lip*.27,0,w,lip*.54,.21);
  }

  /** A pair of portcullises at the slab's collision planes, not a translucent
   * texture. Narrow iron pales continue under water. Leave the space between
   * the two faces clear so the falls still show at an oblique angle. */
  private waterGate(w:number,h:number,d:number) {
    const count=Math.ceil(w/.61),pitch=w/count;
    for(const sign of [-1,1]) {
      this.box('#4e3832',sign*(w/2-.089),h/2,0,.178,h,d);
      const face=sign*(d/2-.021);
      for(let i=1;i<count;i++) this.box(ink,i*pitch-w/2,h/2,face,.072,h,.042);
      for(let y=h-.68;y>0;y-=2.12) {
        this.box('#4e3832',0,y,face-sign*.08,w-.34,.15,.12);
        for(let j=2;j<count;j+=3) {
          const x=j*pitch-w/2;
          this.box(ink,x,y,face-sign*.05,.2,.25,.15);
          this.add(bead,'#b28c56',x,y,face+sign*.03,.077,.077,.046);
        }
      }
    }
    this.box(ink,0,h-.22,0,w-.35,.44,d+.036);
  }

  // Journey fortress: the whole sealed line is welded into the ordinary
  // architecture cells. Dispatch on the authored tags, never on late IDs.
  private fortress(tag:string,w:number,h:number,d:number,r:Rng) {
    const cedar='#823e28';
    if(tag==='g0-gatehouse') {
      const base=h*.12;
      this.panel(castleStone(w,base,d,r,0,1,true));
      this.box('#4e3832',0,(h+base)/2,0,w-.92,h-base,d);
      for(const side of [-1,1]) {
        const x=side*(w/2-.23);
        this.box(cedar,x,(h+base)/2,0,.46,h-base,d+.084);
        for(const y of [base+.14,base+.88,h-4.1]) {
          this.box(ink,x,y,0,.45,.23,d+.12);
          for(const f of [-1,1]) this.add(bead,'#b68842',x,y,f*(d/2+.064),.106,.106,.06);
        }
      }
      return;
    }
    if(tag==='g0-gatehouse-lintel') {
      // One lintel owns the entire upper storey. Front and back standards
      // hang over the posts, not the four-metre opening. No lower roof step.
      const span=w+4;
      this.box(ink,0,h/2,0,w,h,d);
      for(const yaw of [0,Math.PI]) {
        this.yaw=yaw;
        const z=d/2;
        // The backing laps the posts by 42 mm in depth. Wrap their ends
        // and tops by 10 mm so neither face fights the cedar or battens.
        const wrap=.01;
        this.box(cedar,0,.39,z+.07,span+2*wrap,.78,.14);
        this.box(gold,0,.15,z+.151,span,.063,.026);
        this.box('#f4eadd',0,(h+wrap+.78)/2,z+.05,span+2*wrap,h+wrap-.78,.10);
        for(let i=-2;i<=2;i++) this.box(lacquer,i*(span-.29)/4,h*.5+.39,z+.114,.29,h-.78,.11);
        // Flush black shutters, not open windows or a projecting balcony.
        for(const y of [h-4.6,h-1.1]) this.box(lacquer,0,y,z+.127,span-2*wrap,.18,.088);
        for(const side of [-1,1]) {
          const x=side*(span-.29)/8;
          this.box(ink,x,h-2.86,z+.12,1.27,1.91,.06);
          for(let i=-2;i<=2;i++) this.box('#83604a',x+i*.213,h-2.86,z+.16,.078,1.72,.05);
        }
        for(const x of [-1,1]) {
          this.standard(x*(w/2+1),.77,z+.245,1.16,9.02);
          this.pendant(x*(w/2+.35),.62,z+.32,.87);
        }
        this.box(ink,0,.78,z+.189,1.02,1.02,.09,Math.PI/4);
        this.add(knocker,gold,0,.78,z+.25,.91,.91,.26);
        this.add(bead,gold,0,.78,z+.26,.41,.41,.13);
      }
      this.yaw=0;
      this.panel(castleBays(span,3.1,d,true),h);
      this.tiledHip(h+3.1,span+3.3,d+3.6,2.65,gold);
      return;
    }
    if(tag==='curtain-tower') {
      // The tower overlaps a curtain. Set the rear face distinctly proud
      // of the curtain's batter rather than painting two coincident walls.
      this.origin.z+=.09;
      this.panel(castleStone(w,h-1.5,d+.18,r,.065,1.42));
      this.panel(castleBays(w,3.3,d+.18),h-1.5);
      this.yaw=Math.PI/2;
      this.tiledHip(h+1.8,d+2.75,w+2.5,2.1,gold);
      this.origin.z-=.09;
      this.yaw=0;
      return;
    }
    const outer=tag==='curtain'||tag==='water-gate', band=Math.min(outer?3:1.72,h*.42),foot=h-band;
    if(d>w) this.yaw=Math.PI/2;
    const span=Math.max(w,d),depth=Math.min(w,d);
    if(tag==='water-gate') this.waterGate(span,foot,depth);
    else this.panel(castleStone(span,foot,depth,r,outer ? .086 : .028,outer ? 1.69 : 1.02,'curtain'));
    this.origin.y+=foot;
    this.parapet(span,band,depth,outer);
    this.origin.y-=foot;
    this.yaw=0;
  }

  protected landmark(s:Solid,w:number,h:number,d:number) {
    const r=new Rng(s.id);
    switch(s.tag) {
      case 'curtain': case 'curtain-tower': case 'water-gate': case 'g0-gatehouse':
      case 'g0-gatehouse-lintel': case 'barbican-wall': case 'yard-wall':
        this.fortress(s.tag,w,h,d,r);
        return true;
    }
    // Shared arena entrances are two stone jambs and a lintel, not the
    // timber gallery below. No knocker or eave may enter a leaf's sweep.
    if(s.material==='stone' && (s.tag==='gatehouse'||s.tag==='gatehouse-lintel')) {
      if(d>w) this.yaw=Math.PI/2;
      this.entrance(s,Math.max(w,d),h,Math.min(w,d),r);
      return true;
    }
    if(this.palaceCourt && s.group===102 && s.tag==='crimson-pavilion') {
      this.keep(w,h,d,r);
      return true;
    }
    if(this.palaceCourt && s.group===102 && s.tag==='plinth') {
      const tower=lanternTower(w,h,d);
      this.panel(tower.stone,0,lacquer);
      this.panel(tower.screen,0,lamp);
      return true;
    }
    switch(s.tag) {
      case 'palace-gallery': case 'palace-tower': case 'palace-crown': this.palace(s,w,h,d,r); break;
      case 'palace-wall':
        if(this.palaceCourt && s.group===102 && d>w && w===1.5 && h>11.2) {
          // The 1.5 m strip abuts the east cheek, 3.1 m below the
          // pavilion cap. Match its two courses up to that lower seat.
          this.panel(castleStone(w,h-11.1,d,r,0,1,true));
          this.panel(castleBays(w,6.2,d,true),h-11.1);
          this.panel(castleBays(w,4.9,d),h-4.9);
        } else if(this.palaceCourt && s.group===102 && h>6) this.rampart(w,h,d,r);
        else this.panel(palacePanel(w,h,d,'palace'),0,'#4e3832');
        break;
      case 'palace-terrace': {
        const lip=Math.min(h*.4,.165);
        this.box('#64606a',0,(h-lip)/2,0,w,h-lip,d);
        for(let i=0;i<4;i++) this.box(i%2?'#c0b6a3':'#b6ad9f',(i-1.5)*w/4,h-lip/2,0,w/4,lip,d);
        break;
      }
      case 'seal-post': this.sealPost(w,h,d); break;
      case 'seal-lintel': this.sealRoof(w,h,d); break;
      case 'grate': {
        // River bay: close iron lattice over the stream, panelled lintel above.
        const lintel=Math.min(3.5,h*.47),bars=Math.ceil(w/.25);
        this.box('#4e3832',0,h-lintel/2,0,w-.026,lintel,d*.93);
        for(let i=0;i<bars;i++) this.box(ink,w*((i+.5)/bars-.5),(h-lintel)/2,0,.092,h-lintel,d*.79);
        for(let y=h-lintel;y>.12;y-=1.54) this.box(ink,0,y,0,w,.215,d);
        for(const sign of [-1,1]) {
          this.box('#823e28',0,h-lintel*.22,sign*d*.477,w,.28,d*.046);
          this.box(lacquer,0,h-lintel*.91,sign*d*.477,w,.23,d*.046);
          for(let i=-2;i<=2;i++)this.box(ink,i*w*.19,h-lintel*.56,sign*d*.468,.092,lintel*.64,d*.046);
        }
        break;
      }
      case 'gatepost':
        this.box(lacquer,0,h*.51,0,w,h*.98,d*.98);
        this.box(stone,0,h*.047,0,w+.014,h*.094,d);
        for(const f of [.107,.568,.692,.927]) {
          this.box(ink,0,h*f,0,w*.99,h*.026,d*.99);
          this.box(gold,0,h*f,0,w+.008,h*.006,d);
        }
        break;
      case 'gate-door': case 'seal': case 'gatehouse': case 'gatehouse-roof': {
        if(d>w) this.yaw=Math.PI/2;
        const span=Math.max(w,d), depth=Math.min(w,d);
        if(s.tag==='gate-door' || s.tag==='seal') this.barredDoor(span,h,depth,r);
        else if(s.tag==='gatehouse-roof') this.gateRoof(0,span,depth,h);
        else {
          this.box(ink,0,h*.5,0,span,h,depth*.88);
          for(let j=-2;j<=2;j++) {
            const cx=j*span*.2;
            this.box(screen,cx,h*.5,0,span*.166,h*.55,depth*.895);
            for(const u of [-1,1]) this.box(lacquer,cx+u*.09*span,h*.52,0,.018*span,h*.94,depth*.949);
          }
          for(const f of [.11,.86]) this.box('#823e28',0,h*f,0,span-.032,h*.13,depth*.966);
          for(const f of [.176,.93]) this.box(gold,0,h*f,0,span-.058,h*.015,depth*.98);
          this.box(ink,0,h*.5,0,span*.27,h*.47,depth);
          this.box('#a73621',0,h*.5,0,span*.245,h*.41,depth*1.009);
          for(const face of [-1,1]) {
            this.add(knocker,gold,0,h*.5,face*depth*.51,h*.33,h*.33,.22);
            this.box(gold,0,h*.5,face*depth*.51,h*.114,h*.114,.06,Math.PI/4);
            for(const side of [-1,1]) this.pendant(side*span*.392,0,face*depth*.425,.91);
          }
        }
        break;
      }
      case 'temple-hall': case 'shrine': case 'crimson-pavilion': case 'ronin-shrine':
        if(d>w) this.yaw=Math.PI/2;
        this.hall(Math.max(w,d),h,Math.min(w,d),s.tag==='crimson-pavilion',s.tag!=='temple-hall',s.tag==='ronin-shrine',s.material==='roof');
        break;
      case 'temple-gate-post': case 'torii-post': case 'ronin-post': {
        // The physics cylinder owns the shaft, including its downhill footing.
        const gate = s.tag === 'temple-gate-post', diameter = Math.min(w, d);
        const color = gate ? lacquer : s.tag === 'ronin-post' ? '#455568' : cinnabar;
        const shaft = Math.min(h, diameter * (gate ? 4.16 / .85 : 3.98 / .46));
        if (shaft < h) this.add(shaft16, ink, 0, (h - shaft) / 2, 0, diameter, h - shaft, diameter);
        this.add(shaft16, color, 0, h - shaft / 2, 0, diameter, shaft, diameter);
        break;
      }
      case 'temple-pillar': case 'crimson-pillar': {
        const roundPost=s.shape==='cylinder', shaft=roundPost?shaft16:null;
        const sx=roundPost?Math.min(w,d):w, sz=roundPost?sx:d;
        const c=s.tag==='temple-pillar'?lacquer:cinnabar;
        const band=(tone:string,y:number,height:number,extra:number)=>{
          if(shaft) this.add(shaft,tone,0,y,0,sx+extra,height,sz+extra);
          else this.box(tone,0,y,0,sx+extra,height,sz+extra);
        };
        if(s.tag==='crimson-pillar') {
          // Lantern window inset between full-width stones. All four faces
          // are kick surfaces, so the recess is pigment only, not a void.
          band('#554848',h*.06,h*.12,0);
          band(c,h*.40,h*.56,0);
          band(lamp,h*.79,h*.22,0);
          band(slate,h*.95,h*.10,0);
          const yaw=this.yaw;
          for(let face=0;face<4;face++) {
            this.yaw=yaw+face*Math.PI/2;
            const span=face%2?sz:sx, depth=face%2?sx:sz;
            for(const u of [-.36,0,.36]) {
              const z=roundPost?depth*.5*Math.sqrt(1-4*u*u):depth*.5;
              this.box(ink,span*u,h*.79,z,.071,h*.224,.054);
            }
          }
          this.yaw=yaw;
          for(const k of [.15,.65,.90,.974]) band(k===.90?ink:gold,h*k,.066,.045);
        } else {
          // At both ends of the hall the beams end flush with square posts.
          band(c,h*.5,h,roundPost?0:.024);
          band(ink,h*.056,h*.111,.055);
          for(const k of [.125,.15,.805,.853]) band(gold,h*k,.08,.045);
          if(h>4) for(const side of [-1,1]) this.box(ink,0,h*.924,0,w*1.45,.18,d*1.05,side*.29);
        }
        break;
      }
      case 'temple-beam': {
        if(d>w) this.yaw=Math.PI/2;
        const span=Math.max(w,d), depth=Math.min(w,d);
        // One unbroken top plane and a bright landing lip on both sides.
        this.box(lacquer,0,h*.42,0,span,h*.84,depth);
        this.box('#c68c51',0,h*.92,0,span,h*.16,depth);
        for(const side of [-1,1]) {
          this.box(gold,0,h*.8,side*depth/2,Math.max(span*.9,span-.04),.041,.018);
          for(let x=1.25;x<span;x+=3.25) this.box(ink,x-span/2,h*.42,side*depth/2,.16,h*.82,.022);
        }
        break;
      }
      case 'temple-screen':
        if(d>w) this.yaw=Math.PI/2;
        this.facade(0,Math.max(w,d),h,Math.min(w,d),false,false);
        break;
      case 'temple-floor': {
        this.box('#4e3832',0,h*.45,0,w,h*.90,d);
        const count=Math.ceil(d/.5);
        for(let i=0;i<count;i++) this.box(r.pick(['#976f55','#83604a','#9e775e']),0,h*.95,(i+.5)*d/count-d/2,w,h*.1,d/count-.012);
        break;
      }
      case 'temple-wall': case 'palisade': case 'temple-step': {
        if(d>w) this.yaw=Math.PI/2;
        const span=Math.max(w,d), depth=Math.min(w,d);
        if(s.tag==='temple-wall') {
          // Lap the long faces over the returns, including the underside of
          // the eave. Keep the pilasters inside their bay at either end.
          const lap=Math.min(.006,h*.01)*(d>w ? 1 : -1);
          const width=span+.024;
          this.box('#6e7478',0,h*.22-lap/2,0,width,h*.44-lap,depth+.012);
          this.box('#f4eadd',0,h*.69-lap,0,width,h*.5,depth+.012);
          const top=d>w ? .006 : .012;
          this.capBox(slate,0,h*.97+(top-lap)/2,0,width,h*.06+lap+top,depth+.16);
          for(let x=.21;x<span-.09;x+=3.2) this.box(ink,x-span/2,h*.68,0,.16,h*.48,depth+.046);
        } else if(s.tag==='palisade' && s.group===1300) {
          this.wing(span,h,depth,r);
        } else if(s.tag==='palisade') {
          const n=Math.max(1,Math.round(span/.46)), pitch=span/n;
          this.box('#342b29',0,h*.39,0,span,h*.78,depth*.86);
          for(let j=0;j<n;j++) {
            const x=(j+.5)*pitch-span/2, tip=Math.min(.56,h*.21)*r.range(.53,1);
            this.add(round,r.pick(['#593f30','#79604c','#4e3832']),x,(h-tip)/2,0,pitch*1.07,h-tip,depth);
            this.add(point,'#b28758',x,h-tip/2,0,pitch,tip,depth*.97);
          }
          for(const f of [.27,.71]) this.box('#352c2b',0,h*f,0,span,.14,depth+.064);
        } else {
          // The pond landing runs under the first flight. Set its cheeks
          // and slab joints back from the exposed stair ends.
          const count=Math.ceil(span/1.7), pitch=(span-(s.group===2003?.04:0))/count;
          for(let j=0;j<count;j++) this.box(r.pick(['#a3a49e','#b0ada3','#919899']),(j+.5-count/2)*pitch,h/2,0,pitch-.009,h,depth);
        }
        break;
      }
      case 'grave': {
        this.box('#465665',0,h*.13,0,w,h*.26,d);
        this.box('#6d8390',0,h*.63,0,w*.93,h*.74,d*.91);
        for(const side of [-1,1]) for(let j=0;j<6;j++) this.box(ink,r.range(-.08,.08)*w,h*(.44+j*.078),side*d*.46,w*r.range(.18,.41),.028,.032,r.range(-.41,.34));
        break;
      }
      default: return false;
    }
    return true;
  }

  // A weathered tōrō, 2.15 m at unit scale. Turn the lotus foot and the
  // swept stone shade as rings; the carved corners rise above the eaves.
  protected toro(seed:number,base:number) {
    const dark='#4d5956', light='#929789', moss='#7b8b46', r=new Rng(seed);
    const shaft=new T.LatheGeometry([
      [.33,base],[.33,.09],[.29,.14],[.24,.22],[.22,.34],[.22,.49],
      [.216,.93],[.22,.97],[.22,1.04],[.21,1.08],[.22,1.16],[.24,1.23],[.24,1.33],
    ].map(([x,y])=>new T.Vector2(x,y)),20);
    this.add(shaft,stone,0,0,0,1,1,1);shaft.dispose();
    for(const [h,w] of [[.09,.67],[.36,.46],[.99,.46],[1.26,.49],[1.86,.86]])
      this.add(round,dark,0,h,0,w,.056,w);
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6,x=Math.cos(a),z=Math.sin(a);
      this.add(bead,light,.233*x,.175,.233*z,.115,.135,.115);
      if(r.chance(.5)) this.add(bead,moss,.29*x,.106,.29*z,.14,.083,.14);
    }
    this.box('#ffac52',0,1.59,0,.305,.51,.305);
    const yaw=this.yaw;
    for(let j=0;j<4;j++) {
      this.yaw=yaw+j*Math.PI/2;
      this.box(stone,.15,1.59,.15,.054,.57,.054);
      for(const side of [-1,1]) {
        this.box(dark,0,1.59,.16,.026,.49,.026,side*.56);
        this.box(light,0,1.59+.236*side,.156,.3,.063,.04);
      }
      this.box(dark,0,1.59,.17,.12,.12,.032,Math.PI/4);
      this.add(bead,gold,0,1.59,.195,.073,.073,.05);
    }
    this.yaw=yaw;
    // A player's 70 cm footprint can catch the centre even when their
    // feet are over the rim. Use a low lotus boss instead of a tall spire.
    const shade=new T.LatheGeometry([[.06,1.84],[.64,1.912],[.67,2.025],[.48,2.08],[.28,2.107],[.12,2.116],[0,2.116]].map(([x,y])=>new T.Vector2(x,y)),24);
    if(this.winter) markRim(shade,2);
    const p=shade.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),z=p.getZ(i),rise=.072*Math.cos(3*Math.atan2(x,z))**6*(Math.hypot(x,z)/.67)**3;
      p.setY(i,p.getY(i)+rise);
    }
    this.add(shade,stone,0,0,0,1,1,1);shade.dispose();
    this.add(round,dark,0,2.113,0,.29,.026,.29);
    this.add(silk,light,0,2.122,0,.14,.056,.14);
    for(let i=0;i<19;i++) {
      const a=r.range(-.84,1.44)+seed,d=r.range(.29,.55);
      this.add(bead,moss,Math.sin(a)*d,2.062+.108*(.52-d)+.023*Math.cos(3*a)**6,Math.cos(a)*d,.17,.064,.14);
    }
  }

  protected ornament(d:Decor) {
    if(d.kind==='campfire' && d.tag==='brazier') {
      // Position at the lip. The flames stay in the common fire batch.
      this.add(round,ink,0,-.78,0,.98,.21,.98);
      this.add(round,lacquer,0,-.46,0,.52,.58,.52);
      this.add(round,gold,0,-.22,0,.71,.053,.71);
      this.add(silk,ink,0,-.07,0,1.36,.43,1.36);
      this.add(round,gold,0,.01,0,1.31,.09,1.31);
    } else if(d.kind==='house' && d.tag==='bandit-tent') {
      const start=this.indices.length;
      for(const side of [-1,1]) this.box('#705645',side*1.15,1.25,0,3.51,.11,4.7,-side*.811);
      this.recordRoof(start);
      for(const side of [-1,1]) {
        for(const z of [-2.21,2.21]) this.box(ink,side*1.22,1.32,z,3.83,.141,.18,-side*.811);
      }
      this.box('#4e3832',0,2.53,0,.14,.16,5.37);
    } else if(d.kind==='pagoda' && d.tag==='temple-gate') {
      for(const side of [-1,1]) for(const z of [-1,1]) {
        const x=side*3.45;
        this.box(gold,x,4.38,z,1.46,.17,1.35);
        this.pendant(side*2.44,4.34,z*1.4,1.32);
      }
      this.box(ink,0,4.65,0,9.3,.64,3.5);
      this.facade(4.84,8,2.33,3.1,false,false);
      this.roof(4.9,12,6,1.77,gold); this.roof(7.27,10.4,5.4,2.09,gold);
    } else if(d.kind==='stoneLantern') {
      for(const [y,w,h] of [[.09,.8,.18],[.26,.55,.17],[.73,.31,.83],[1.17,.69,.17],[1.29,.78,.1],[1.91,.8,.12]])
        this.add(round,stone,0,y,0,w,h,w);
      this.box(d.tag==='ronin'?'#90cafa':d.tag==='forest-lantern-dark'?ink:lamp,0,1.59,0,.41,.53,.41);
      for(const x of [-.2,.2]) for(const z of [-.2,.2]) this.box(ink,x,1.59,z,.085,.56,.085);
      this.add(point,stone,0,2.04,0,1.19,.41,1.19);
      this.add(bead,ink,0,2.29,0,.25,.28,.25);
    } else if(d.kind==='torii') {
      const red=d.tag==='ronin'?'#455568':cinnabar;
      for(const side of [-1,1]) {
        this.box(ink,side*2.09,4.51,0,.64,.13,.63);
      }
      this.box(red,0,3.74,0,5.63,.24,.26);
      this.box(ink,0,4.16,0,.68,1.02,.46);
      for(const side of [-1,1]) this.add(bead,gold,0,4.17,side*.23,.32,.32,.038);
      const start=this.indices.length;
      this.sweep(ink,4.97,0,7.24,.22,.69,.48);
      this.sweep(red,4.75,0,7.04,.27,.43,.43);
      this.recordRoof(start);
      this.sweep('#bd9961',3.31,0,3.88,.05,.067,.363,2);
      const paper=this.paperRanges?.get(d);
      // The chase lens swings out nearly to the posts at a bend. Hang
      // the tunnel's paper under the upswept eaves, outside both posts.
      const tunnel=d.tag==='tunnel';
      const strips=tunnel ? [-3.24,-2.88,2.88,3.24] : [-3,-2,-1,0,1,2,3].map(j=>j/3*1.79);
      for(const x of strips) {
        paper?.push(this.points.length);
        const y=tunnel ? 4.51+.43*(x/3.52)**4 : 3.15+.31*(x/1.79)**2;
        for(const side of [-1,1]) this.box('#f4eadd',x,y+.068*side,0,.088,.163,.027,.57*side);
      }
      paper?.push(this.points.length);
    } else return false;
    return true;
  }
}
