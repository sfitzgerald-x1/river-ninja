import { WatchBrush, type Point, turn } from './watchBrush';

const slate='#3e4a5c',rim='#293346',ink='#142135',ice='#a3c3d5',snow='#edf7fa',gold='#e5a357';
const polar=(a:number,r:number,z:number):Point=>[r*Math.cos(a),r*Math.sin(a),z];

/** Local XY, face toward +Z. The centre of rotation is the axle, not the
 * centre of the exposed part of the seal (the track is sunk in the snow). */
export function rollingSeal(radius:number,depth:number) {
  const b=new WatchBrush(true),n=72,r=b.random;
  const ring=(d:number,z:number)=>Array.from({length:n},(_,i)=>polar(turn*i/n,d,z));
  b.prism(rim,ring(radius-.072,-depth),ring(radius,-depth+.08),1,'base');
  b.prism(slate,ring(radius,-depth+.08),ring(radius,-.073),1,'none');
  b.prism(rim,ring(radius,-.073),ring(radius-.083,0),1,'top');
  for(let i=0;i<n;i++) {
    const a=i*turn/n,k=(i+1)*turn/n;
    const band=(c:string,u:number,v:number,z:number,d=z,h=1)=>b.face(c,h,polar(a,u,z),polar(a,v,d),polar(k,v,d),polar(k,u,z));
    band('#657180',radius-.14,radius-.083,.029,0);
    band('#394351',radius-.29,radius-.14,.029,.029,r.range(.76,1.17));
    band('#8994a0',radius-.33,radius-.29,.012,.029);
    band(ink,radius-.43,radius-.33,.012);
    band('#737883',radius-.48,radius-.43,.024,.012);
    const tone=r.range(.81,1.14);
    b.face('#576171',tone,polar(a,.35,.027),polar(a+.001,radius-.48,.024),polar(k-.001,radius-.48,.024),polar(k,.35,.027));
    for(let j=0;j<4;j++) {
      const u=r.range(.75,radius-.92),v=r.range(.11,.43);
      b.face('#7c8895',r.range(.6,.96),polar(a,u,.029),polar(a+.028,u+v,.03),polar(a+.034,u+.13,.03));
    }
    if(i%3===0) {
      const q=(t:number,s:number,z:number)=>polar(a+t,radius-.374+s,z);
      b.face(gold,.82,q(0,-.062,.02),q(-.017,0,.026),q(0,.062,.023),q(.017,0,.027));
      b.face('#ffda92',1,q(0,-.031,.03),q(0,.053,.03),q(.015,0,.03));
    }
    if(i%12===2) {
      let start=a;
      for(let j=0;j<6;j++) {
        const u=radius-.5-j*.29,v=u-.31,end=start+r.range(-.089,.085);
        b.face(rim,1,polar(start,u,.034),polar(start+.008,u,.034),polar(end+.007,v,.034),polar(end,v,.034));
        start=end;
      }
    }
  }
  // Six chiselled spears. A narrow blue face along the cut catches the
  // light when the wheel turns; tarnished gold stays only at the tips.
  for(let j=0;j<6;j++) {
    const a=j*turn/6+Math.PI/2;
    const p=(x:number,y:number,z:number):Point=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),z];
    for(const side of [-1,1]) {
      const q=(x:number,y:number,z=.055)=>p(x,side*y,z);
      const tine=(x:number,d:number)=>{
        b.face(ice,1,q(x-.068,0,.04),q(x+d,.77,.04),q(x+d+.32,.81,.04),q(x+.28,0,.04));
        b.face(ink,1,q(x,0),q(x+d+.044,.72),q(x+d+.29,.76),q(x+.25,0));
      };
      tine(.4,.09);tine(.98,.61);tine(1.52,.56);
      b.face(ice,1,q(.39,0,.069),q(1.69,.184,.069),q(2.62,0,.069));
      b.face(side===1?ink:rim,1,q(.27,0,.081),q(.81,.158,.083),q(1.49,.091,.087),q(2.51,0,.082));
      b.face(gold,1,q(2.45,.052,.079),q(2.68,0,.08),q(2.46,0,.081));
      b.face(snow,1,q(.73,.18,.088),q(.81,.26,.088),q(.67,.27,.088));
    }
  }
  for(const [u,z,c] of [[.55,.091,ink],[.402,.1,gold],[.347,.11,rim],[.215,.115,ice],[.183,.12,ink]] as const)
    b.prism(c,ring(u,z-.009),ring(u,z),1,'top');
  for(let i=0;i<6;i++) b.face(snow,1,polar(i*turn/6,.18,.124),polar(i*turn/6+1.57,.032,.124),polar(i*turn/6-1.57,.032,.124));
  // The cap belongs to the wheel. It rolls down the right shoulder,
  // unlike the thin curtain of icicles tucked behind it on the arch.
  const point=(a:number,d:number,z:number)=>polar(a,radius+d,z);
  for(let i=0;i<38;i++) {
    const a=.57+i*.054,t=a+.056,m=(a+t)/2;
    const h=.035+.097*Math.sin((i+.5)*Math.PI/38),overhang=r.range(.1,.32);
    b.face(snow,1,point(a,h,-depth+.06),point(a,h,.034),point(t,h,.034),point(t,h,-depth+.06));
    b.face(ice,.98,point(a,-overhang,.052),point(a,h,.034),point(t,h,.034),point(t,-.15,.05));
    b.face(snow,1,point(a,-.13,.059),point(a,h,.035),point(t,h,.035),point(m,-overhang,.068));
    if(i%3===0) b.face(ice,.94,point(a,-.102,.07),point(m,-r.range(.29,.56),.075),point(t,-.12,.07));
  }
  return b.geometry();
}

/** The snow shelf and the icicles belong to the stationary stone mouth. */
export function frozenArch(radius:number) {
  const b=new WatchBrush(true),r=b.random;
  const begin=-Math.asin(1.95/radius),sweep=Math.PI-2*begin,n=44;
  for(let j=0;j<n;j++) {
    const a=begin+sweep*j/n,t=a+sweep/n,m=(a+t)/2;
    const p=(x:number,k:number,z:number)=>polar(x,radius+k,z);
    const section=(z:number,w:number)=>[p(a+.002,w,z),p(a+.002,.49-w,z),p(t-.002,.49-w,z),p(t-.002,w,z)];
    b.prism(j%2?'#404e62':'#536175',section(-.18,0),section(.13,.02),1,'top');
    b.face('#afc9da',1,p(a,-.006,.093),p(a,.041,.136),p(t,.041,.136),p(t,-.006,.093));
    if(Math.sin(m)<.67) continue;
    const cap=r.range(.42,.56),drop=r.range(.15,.64);
    b.face(ice,1,p(a,.11,.148),p(m,.05,.166),p(t,.13,.151),p(m,cap,.17));
    b.face(snow,1,p(a,.17,.17),p(t,.12,.171),p(t,cap,.17),p(a,.51,.17));
    if(j%3===0) continue;
    const tip=p(m,0,.09);tip[1]-=drop;
    b.face(ice,1,p(a+.018,.064,.11),tip,p(m,.055,.133));
    b.face(snow,1,p(m,.055,.133),tip,p(t-.012,.056,.12));
  }
  const g=b.geometry();return g.setAttribute('patina',g.attributes.color);
}
