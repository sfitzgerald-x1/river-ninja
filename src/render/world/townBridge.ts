import type { Solid } from '../../core/contract';

/** All faces are appended to the village wall atlas/batch. The deck, posts
 * and lanterns share the same curved datum, never the collision stair steps. */
interface TimberKit {
  box(x:number,y:number,z:number,w:number,h:number,d:number,colour:string,yaw?:number,roll?:number):void;
  masonry(x:number,y:number,z:number,w:number,h:number,d:number,trim?:number):void;
  q(a:number[],b:number[],c:number[],d:number[],colour:string,range?:number[]):void;
  pick(colours:string[]):string;
}
export function townBridge(parts:readonly Solid[],{box,q,masonry,pick}:TimberKit) {
  const span=parts.filter(s=>s.tag==='town-bridge-deck');
  if(!span.length) return;
  const centre=(span[0].box.min.z+span[0].box.max.z)/2;
  const start=Math.min(...span.map(s=>s.box.min.x)), end=Math.max(...span.map(s=>s.box.max.x));
  const deck=span.find(s=>s.box.max.x===end)!.box.max.y;
  const spring=start+6, landing=spring+12;
  const ink='#221c19',iron='#343236',oak='#603b29',cedar='#995e39',brass='#c09454';
  const height=(x:number)=>x<spring ? deck+(x-spring)*1.4/6
    :x<landing ? deck+.55*Math.sin(Math.PI*(x-spring)/12) : deck;
  function beam(a:number,b:number,z:number,off:number,h:number,d:number,colour:string) {
    const rise=height(b)-height(a);
    box((a+b)/2,(height(b)+height(a))/2+off,z,Math.hypot(b-a,rise)+.002,h,d,colour,0,Math.atan2(rise,b-a));
  }
  for(const {tag,box:{min,max}} of parts) if(tag==='town-bridge-pier') {
    const x=(min.x+max.x)/2;
    masonry(x,min.y,centre,max.x-min.x,max.y-min.y,max.z-min.z);
    box(x,max.y-.32,centre,max.x-min.x,.18,max.z-min.z,'#6a6b63');
  }
  for(const {tag,box:{min,max}} of parts) if(tag==='bridge-step') {
    const w=max.x-min.x, n=Math.ceil(w/.28);
    box((min.x+max.x)/2,(min.y+max.y-.085)/2,centre,w,max.y-min.y-.085,4,oak);
    for(let i=0;i<n;i++)box(min.x+(i+.5)*w/n,max.y-.045,centre,w/n-.01,.09,4,i%2?oak:cedar);
  }
  // A textured cobbled approach becomes cross-laid planks. Both surfaces
  // carry straight on between the gate jambs, without an end lip.
  for(let i=0;start+i*.5<end;i++) {
    const a=start+i*.5,b=Math.min(end,a+.5);
    beam(a,b,centre,-.275,.35,3.96,ink);
    if(a<spring) {
      const u=i%2*.08;
      q([a,height(a),centre-2],[b,height(b),centre-2],[b,height(b),centre+2],[a,height(a),centre+2],
        '#eee8dd',[.1+u,.52,.14+u,.85]);
      for(const s of [-1,1]) beam(a,b,centre+s*1.84,-.103,.2,.32,pick(['#949487','#a09c8e','#858374','#ada48f']));
    } else for(let x=a;x<b;x+=.25) beam(x,Math.min(x+.25,b)-.012,centre,-.061,.12,4,pick(['#744832','#68402c','#6c4731','#83583e']));
    for(const s of [-1,1]) {
      const z=centre+1.99*s;
      if(a<spring+3) {
        const p=(x:number,h:number)=>[x,h,z];
        q(p(a,deck-3.9),p(b,deck-3.9),p(b,height(b)-.15),p(a,height(a)-.15),'#d5cdbe',[.12+i*.031,.01,.151+i*.031,.27]);
      }
      if(a>=spring && a<landing) {
        const cz=centre+1.78*s;
        beam(a,b,cz,.19,.135,.14,oak);beam(a,b,cz,.67,.104,.12,cedar);
        beam(a,b,cz,.91,.15,.18,oak);beam(a,b,cz,1,.03,.195,'#bb8952');
        beam(a,b,z,-.295,.34,.17,oak);beam(a,b,z,-.42,.062,.2,ink);beam(a,b,z,-.142,.065,.18,cedar);
      }
    }
  }
  for(const s of [-1,1]) {
    const z=centre+1.78*s;
    for(let j=0;j<=8;j++) {
      const x=spring+j*1.5,h=height(x);
      box(x,h+.5,z,.24,1.16,.24,oak);box(x,h+.165,z,.32,.33,.32,iron);box(x,h+.96,z,.3,.1,.3,iron);
      if(j) {box(x,h+1.095,z,.31,.085,.31,brass);box(x,h+1.17,z,.18,.085,.18,brass)}
      if(j===8)continue;
      for(let k=1;k<5;k++) {
        const t=x+k*.3;
        box(t,height(t)+.447,z,.068,.51,.092,'#b77d4f');
      }
      for(const d of [-1,1])box(x+.75,height(x+.75)+.44,z+s*.087,1.29,.066,.057,'#a96c3f',0,
        d*.326+Math.atan2(height(x+1.5)-h,1.5));
    }
    for(const p of parts) if(p.tag==='town-bridge-lamp') {
      const {min,max}=p.box;
      if(Math.abs((min.z+max.z)*.5-z)>.01)continue;
      const x=(min.x+max.x)*.5,h=max.y-2.545;
      if(Math.abs(x-spring)>.01)box(x,h+.69,z,.23,1.38,.23,oak);
      box(x,h+1.28,z,.22,.52,.22,oak);box(x,h+1.51,z,.41,.13,.41,brass);
      box(x,h+1.85,z,.315,.59,.315,'#ffb542');
      for(const u of [-1,1])for(const v of [-1,1])box(x+u*.17,h+1.855,z+v*.17,.043,.59,.043,ink);
      for(let k=0;k<4;k++)box(x,h+2.17+k*.066,z,.44-.085*k,.075,.44-.085*k,iron);
      box(x,h+2.48,z,.11,.13,.11,brass);
    }
    // Two braced bays between the piers and the gate footing.
    for(const a of [spring+3,spring+8]) {
      const z=centre+1.68*s;
      for(const d of [-1,1]) {
        const x=a+2.5+1.4*d;
        box(x,height(x)-1,z,2.95,.265,.26,oak,0,-d*.46);
        box(a+2.5+d*2.26,height(a+2.5+d*2.26)-1.22,z,.43,1.53,.45,ink);
      }
      box(a+2.5,height(a+2.5)-.58,z,3.8,.29,.32,cedar);
    }
  }
}
