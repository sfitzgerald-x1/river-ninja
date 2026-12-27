import { BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute, Vector3 as V, Vector4 } from 'three';
import { Rng } from '../../core/math';
import { branchBrush } from './sprig';
import { Strokes } from './trees';

// The kit caps broken stamps at 0.048 in its 1:10 model space. Work in
// that space for the petals only; restore metre coordinates for planting.
function blossomBrush(seed:number,cherry:boolean) {
  const g=branchBrush(seed,cherry);
  return {...g,tuft:(p:V,a:number,d:number,n:number,h:number)=>g.tuft(p.clone().multiplyScalar(.1),a,d*.1,n,h,true),
    finish:()=>{const crown=g.finish();crown.leaf.scale(10,10,10);return crown;}};
}

// Standalone crowns, in metres. The origin is the top of the solid bole.
// The weeping leader reaches along local +Z, toward the pond aim point.
const offset=(a:number,d:number,y:number)=>new V(Math.sin(a)*d,y,Math.cos(a)*d);

// Fluted bark follows the scaffold above the solid column. Buttress toes stay
// inside the 10 cm visual allowance; no loose root sprays along the shore.
export function gardenBole(seed:number,radius:number,height:number,leader:V,winter:boolean,tip=0,spine?:V[]) {
  const rng=new Rng(seed^0x45fe),n=16,phase=rng.range(0,6.28);
  const xyz:number[]=[],rgb:number[]=[],index:number[]=[];
  const ash=new Color(winter?'#382f35':'#483433');
  const furrows=Array.from({length:n},(_,i)=>rng.range(.83,1.2)*(i%2?.74:1.23));
  // Keep all ten rings and the same flutes. On evergreens use the last
  // five to carry the grain through the crown instead of ending at a cut.
  const rings=tip ? [0,.09,.29,.62,1,...(spine ? spine.map(p=>p.y/height) : [.14,.32,.53,.78,1].map(t=>1+t*(tip/height-1)))]
    : [0,.065,.19,.39,.64,.82,.93,1,1.105,1.23];
  for(const [j,t] of rings.entries()) {
    const base=j*n,flare=Math.exp(-10*t),lift=Math.max(0,t-.917)*height;
    const u=Math.min(t,1),f=Math.sin(u*3.4)*Math.sin(u*5.8+phase);
    const bend=spine?.[j-5] ?? offset(phase+2*u,.055*f,t*height).addScaledVector(leader,lift);
    for(let i=0;i<n;i++) {
      const a=i*2*Math.PI/n+phase+.32*u+.064*Math.sin(6*u+i);
      const toe=(i%2===0 ? .068+.026*Math.cos(i*2.4) : -.018);
      const fraction=tip ? Math.max(0,(t-1)*height/(tip-height)) : 0;
      const taper=tip ? .985-.171*u-.77*fraction : .985-.15*t-.38*lift;
      const width=radius*taper*(1+.038*Math.sin(a*3+phase))+(toe+.02)*flare;
      const q=bend.clone().add(offset(a,width,0)),distance=Math.hypot(q.x,q.z);
      if(t<=1 && distance>radius+.095) {q.x*=(radius+.095)/distance;q.z*=(radius+.095)/distance;}
      xyz.push(q.x,q.y,q.z);
      const value=furrows[i]*rng.range(.86,1.14)*(1-.25*flare);
      rgb.push(ash.r*value,ash.g*value,ash.b*value);
      if(j) {const k=base+i,m=base+(i+1)%n;index.push(k-n,m-n,k,k,m-n,m);}
    }
  }
  const geom=new BufferGeometry();geom.setAttribute('position',new Float32BufferAttribute(xyz,3));
  geom.setAttribute('color',new Float32BufferAttribute(rgb,3));geom.setIndex(index);geom.computeVertexNormals();
  return geom;
}

export function seatCrown(branch:BufferGeometry,radius:number,w:number) {
  const p=branch.attributes.position;
  for(let i=0;i<p.count;i++) {
    const d=Math.hypot(p.getX(i),p.getZ(i))*w;
    if(d<.001||d>1.2||p.getY(i)>.7) continue;
    const k=Math.min(1,(radius*.9+Math.max(0,p.getY(i))*1.4)/d);
    p.setXYZ(i,p.getX(i)*k,p.getY(i),p.getZ(i)*k);
  }
  branch.computeVertexNormals();
}

export function pondCherry(seed:number,cover?:Vector4[]) {
  const {rng:r,stroke,tuft:paint,finish}=blossomBrush(seed,true);
  function tuft(p:V,a:number,size:number,n:number,h:number) {
    cover?.push(new Vector4(p.x,p.y,p.z,.8*size));
    paint(p,a,size,n,h);
  }
  const root=new V(0,-.16,0), fork=new V(-.17,.93,.87), wrist=new V(.29,1.65,2.43);
  const reach=new V(-.28,2.09,4.95);
  stroke([root,fork,wrist,new V(.16,1.56,3.68),reach],.345,true);
  const leader=[fork,new V(-.69,2.31,.93),new V(-.53,3.93,1.39)];
  stroke(leader,.205);
  const spine=new CatmullRomCurve3(leader).getPoints(6);
  const sprays:V[][]=[];
  // The pond side has longer hanging sprays. Lift the bank side clear of heads.
  for(let i=0;i<16;i++) {
    const a=i*2.4,upper=i<5,base=upper?spine[r.int(4,5)]:i<9?fork:i<13?wrist:reach;
    const end=base.clone().add(offset(a,upper?1.76:r.range(2.17,2.99),r.range(.29,.83)));
    if(i>=13) end.z=5.64+r.range(0,.45);
    const elbow=base.clone().lerp(end,.49).add(offset(a+1.57,.19,r.range(.24,.52)));
    stroke([base,elbow,end],upper?.087:.105);
    tuft(end,a,.96,60,1);
    tuft(elbow,a+.91,.72,22,.97);
    for(const k of [-1,1]) {
      const t=a+k*.64;
      const bend=end.clone().add(offset(t,.52,-.17));
      const overPond=bend.z>4.65&&Math.abs(bend.x)<1.6;
      const drop=Math.min(bend.y+(overPond?.46:-.53),r.range(1.04,2.6)+(overPond?.95:0));
      // Bow back toward the water. Give the long sprays their own curved
      // twigs and place the little clusters at actual knots of the stroke.
      const knots=[end,bend];
      for(let j=1;j<=4;j++) {
        const f=j*.25;
        knots.push(bend.clone().add(offset(t+k*f,(overPond?.78:.39)*Math.sin(2.5*f),-drop*f)));
      }
      stroke(knots,overPond?.066:.044);
      for(let j=1;j<=4;j++) tuft(knots[j+1],t,.31-j*.03,7,1.08);
      if(overPond) sprays.push(new CatmullRomCurve3(knots).getPoints(15));
    }
  }
  // Short flowering spurs on alternate sides break the long dark line
  // against the water. Add them last, preserving the scaffold's seed.
  for(const points of sprays) for(let i=5;i<=15;i+=2) {
    const a=i*1.74, bud=points[i].clone().add(offset(a,r.range(.15,.32),-.09));
    stroke([points[i],bud],.021);
    tuft(bud,a,r.range(.18,.32),22,.84);
  }
  return finish();
}

export function ginkgo(seed:number) {
  const {rng:r,stroke,tuft,finish}=blossomBrush(seed,false);
  const spine=[new V(0,-.15,0)];
  for(let i=1;i<=7;i++) spine.push(offset(i*2.4,.14,i*1.14));
  stroke(spine,.32,true);
  for(let i=0;i<18;i++) {
    const a=i*2.4,t=i/18,h=t*5.9;
    const q=spine[Math.floor(h/1.14)].clone().lerp(spine[Math.floor(h/1.14)+1],h/1.14%1);
    const d=(1.93-t**2*1.2)*r.range(.86,1.15);
    const elbow=q.clone().add(offset(a+.13,d*.58,.83));
    const tip=q.clone().add(offset(a,d,r.range(1.82,2.37)));
    stroke([q,elbow,tip],.085*(1-.46*t));
    tuft(tip,a,.87,65,1.24);
    const bud=elbow.clone().add(offset(a+1.08,.67,.71));
    stroke([elbow,bud],.034);
    tuft(bud,a+.85,.74,32,1.03);
  }
  tuft(spine[7],0,.77,84,1.23);
  return finish();
}

export const snowySpine=[new V(0,-.14,0),new V(.13,.87,.14),new V(-.28,2.06,.21),new V(.28,3.17,.04),new V(-.18,4.52,-.16),new V(.24,5.65,-.39)];

export function snowyFork(seed:number) {
  const r=new Rng(seed),g=new Strokes(true,r);
  const segment=(p:V,q:V,w:number,tip:number)=>{
    g.stem(p,q,w,tip,'#332b32',4);
    if(w<.04||Math.abs(p.y-q.y)>p.distanceTo(q)*.85) return;
    // Snow clings to the top of resting limbs, not upright stems or fine twigs.
    const a=p.clone().lerp(q,.07),b=q.clone().lerp(p,.05);
    a.y+=w*1.03;b.y+=tip*1.05;
    g.stem(a,b,w*.96,tip*.9,'#f3f7fb',4);
  };
  const spine=snowySpine;
  // Keep the original fit and random stream. The five overlapping
  // four-sided sticks are replaced by gardenBole after fitting the crown.
  for(let i=1;i<spine.length;i++) segment(spine[i-1],spine[i],.32-.052*i,.266-.05*i);
  for(let i=0;i<12;i++) {
    const n=Math.floor(i/3)+1,a=i*2.4+r.range(-.28,.28),d=(1-i/23)*r.range(1.72,2.7);
    const q=spine[n].clone().lerp(spine[n+1],(i%3)*.23);
    const elbow=q.clone().add(offset(a+.36,d*.59,r.range(.06,.86)));
    const end=q.clone().add(offset(a,d,r.range(.36,1.54)));
    segment(q,elbow,.13,.084);segment(elbow,end,.089,.054);
    for(let j=0;j<4;j++) {
      const b=a+(j%2?-1:1)*r.range(.51,1.29),base=elbow.clone().lerp(end,j/3);
      const m=base.clone().add(offset(b,.42,r.range(.11,.38)));
      const tip=m.clone().add(offset(b-.4,.33,r.range(.2,.52)));
      segment(base,m,.047,.031);segment(m,tip,.033,.01);
      segment(m,m.clone().add(offset(b+.73,.41,.26)),.023,.007);
      segment(tip,tip.clone().add(offset(a+1,.16,.27)),.014,.003);
    }
  }
  return g.finish();
}
