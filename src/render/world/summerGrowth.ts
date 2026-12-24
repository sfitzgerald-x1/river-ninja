import type { WatchBrush } from './watchBrush';
import type { Wall } from './fieldstones';

const green=['#54672b','#648036','#8a9b38','#778c39','#9ba947','#586d2c'];

// Each plant has a root at a course or in the mortar. Leave bare wall
// between the large crowns, rather than laying a stripe on every joint.
export function growth(b:WatchBrush,p:Wall,u:number,y:number,span:number) {
  const r=b.random;
  for(let i=0;i<13;i++) {
    const x=u+r.range(-.86,.86),z=y-r.range(.21,.39),w=r.range(.14,.35),h=r.range(.08,.22);
    const t=(a:number,k:number)=>p(x+w*a,z+h*k,.126+.017*r.next());
    const c=r.pick(green);
    b.face('#3e5328',.86,t(-1,.38),t(-.5,-.95),t(.56,-1),t(1,.18));
    b.face(c,1,t(-1,.38),t(.05,-.48),t(1,.18),t(.21,.92));
  }
  for(let i=0;i<7;i++) {
    const root=u+(i-3)*.232+r.range(-.09,.09),length=span*r.range(.33,1),n=Math.ceil(length/.178);
    const stem=(t:number,a:number,d:number)=>p(root+.085*Math.sin(t*9+i)+a,y-.21-Math.min(length,y-.21)*t,d);
    for(let j=0;j<n;j++) {
      const t=j/n,v=(j+1)/n,w=(1-t)*.072+.027;
      b.face('#3a4b27',.86,stem(v,-w,.099),stem(v,w,.099),stem(t,w,.099),stem(t,-w,.099));
      for(const sign of [-1,1]) {
        const m=(t+v)*.5,side=sign*w*r.range(.86,1.73),c=r.pick(green),d=r.range(.121,.145);
        const tip=stem(v,side,d-.01),root=stem(t,0,d-.012),left=stem(m,side*.57-w,d),right=stem(m,side*.57+w,d);
        b.face(c,.87,tip,right,root);
        b.face(c,1.18,tip,root,left);
      }
    }
  }
}

export function fern(b:WatchBrush,p:Wall,u:number,y:number) {
  const r=b.random;
  for(const k of [-1,-.53,0,.53,1]) {
    const width=k*r.range(.39,.67),height=r.range(.48,.88)-.23*Math.abs(k);
    const leaf=(t:number,x=0,z=0)=>p(u+t*width+x,y+height*(t+.26*Math.sin(t*3))+z,.112+.03*t);
    for(let i=0;i<5;i++) {
      const t=i/5,v=(i+1)/5;
      b.face('#8eaa47',1.19,leaf(t,-.011),leaf(t,.011),leaf(v,.011),leaf(v,-.011));
      for(const sign of [-1,1]) {
        const w=sign*.165*(1-t*.75),c=r.pick(green);
        b.face(c,1.24,leaf(t),leaf(t,w,.154),leaf(t,w*.39,.135));
      }
    }
  }
}
