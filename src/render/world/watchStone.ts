import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { type WatchBrush, type Point, edge, oak, sumi, turn } from './watchBrush';

const ash=['#827e78','#807d76','#88847e','#787772','#8c8880','#828079','#7d7a75'];
const ivy=['#982517','#b3310d','#b3290d','#df5514','#a21e0c','#782117','#e87719','#693917'];

/** Draw the courses round the actual drums, keeping the shelf at each
 * change of radius. The relief, windows, and vines are all on that skin. */
export function watchStone(b:WatchBrush,x:number,z:number,drums:Solid[],stairs:Solid[],bays:Solid[]) {
  // Pale limewash behind the lookouts. Seen uphill through a bay the
  // silhouette falls several courses above its floor. Feather the wash
  // over the actual stones rather than hanging a panel behind her.
  const backs=bays.map(({box:{min,max}})=>{
    const dx=(min.x+max.x)/2-x,dz=(min.z+max.z)/2-z,r=Math.hypot(dx,dz);
    return {u:dx/r,v:dz/r,y:max.y+3};
  });
  const washAt=(p:Point,q:Point)=>{
    const dx=(p[0]+q[0])/2-x,dz=(p[2]+q[2])/2-z,y=(p[1]+q[1])/2;
    let wash=0;
    for(const {u,v,y:mid} of backs) {
      const across=(dx*v-dz*u)/5.6, rise=(y-mid)/3.3;
      if(dx*u+dz*v>0) wash=Math.max(wash,1-across*across-rise*rise);
    }
    return wash;
  };
  const rng=new Rng(6583),vine=new Rng(411),windows=new Rng(773);
  const foot=drums[0].box.min.y;
  const at=(a:number,y:number,r:number):Point=>[x+Math.sin(a)*r,y,z+Math.cos(a)*r];
  // Twenty facets keep even the broadest distant drum within 12 cm.
  const count=b.near?48:20;
  for(const drum of drums) {
    const {min,max}=drum.box,r=(max.x-min.x)/2;
    // At a landing, reveal a distinct stone step (4 cm down, rather
    // than the motor's 2 cm) where the narrower shaft begins.
    const shelf=max.y-(drum===drums[drums.length-1]?0:.02),base=min.y-(min.y===foot?0:.02);
    const n=Math.round((max.y-min.y)/(b.near?.655:1.45));
    // Stagger the joints, but use the same vertices on both sides of a bed
    // so the irregular blocks don't open slivers of daylight at grazing angles.
    const angle=(i:number,j:number)=>{
      const a=i*turn/count;
      return !b.near||j===0||j===n?a:a+.017*Math.sin(8*a+.77*j)+.01*Math.cos(13*a+1.8*j);
    };
    const point=(i:number,j:number)=>{
      const a=angle(i,j),y=base+j*(shelf-base)/n;
      return at(a,y+(j===0||j===n?0:.079*Math.sin(9*a+7*j)+.053*Math.cos(5*a-3*j)),r);
    };
    for(let j=0;j<n;j++) {
      const damp=Math.max(0,1-(point(0,j)[1]-foot)/3.9);
      for(let i=0;i<count;i++) {
        const p=point(i,j),q=point(i+1,j),s=point(i+1,j+1),t=point(i,j+1);
        const wash=washAt(p,s);
        const c=rng.pick(ash),light=rng.range(.87,1.04)*(1-.59*damp)*(1+1.85*wash);
        if(!b.near) { b.face(c,light,p,q,s,t);continue; }
        // A continuous dark bed and a chipped inset face instead of a box
        // per stone. Only the wet seams grow moss.
        const wet=damp>.1||rng.chance(.21),d=rng.range(.016,.052);
        b.face(wet?'#454933':'#4d4840',.94-.3*damp+2*wash,p,q,s,t);
        const cut=(k:number,l:number,corner:Point,dir:number,up:number)=>
          at(angle(k,l)+dir*rng.range(.001,.004),corner[1]+up*rng.range(.009,wet?.053:.023),r+d);
        b.face(c,light,cut(i,j,p,1,1),cut(i+1,j,q,-1,1),cut(i+1,j+1,s,-1,-1),cut(i,j+1,t,1,-1));
      }
    }
    for(let i=0;i<count;i++) {
      const a=turn*i/count,u=turn*(i+1)/count,y=shelf;
      b.face(rng.pick(ash),.94,at(a,y,r),at(u,y,r),[x,y,z]);
      // The dark shelf can line up exactly with the brim from below.
      const left=at(a,y-.13,r+.064),right=at(u,y,r+.064);
      b.face('#514636',1+8*washAt(left,right),left,at(u,y-.13,r+.064),right,at(a,y,r+.064));
      b.face('#94897c',1,at(a,y,r+.064),at(u,y,r+.064),at(u,y,r),at(a,y,r));
    }
    // Paper recesses. Omit any whose sill would be buried by a landing or
    // flight. Their borders live within the same 15 cm as the masonry.
    for(let row=0;row<Math.round((max.y-min.y)/4.5);row++) for(let i=0;i<10;i++) {
      if(windows.chance(.41)) continue;
      const a=turn*(i+.5)/10,y=min.y+2.38+row*4.5;
      const [X,,Z]=at(a,y,r+1.24);
      if(stairs.some(({box:{min:l,max:h}})=>l.y<y+.85&&h.y>y-.95&&X>l.x-.34&&X<h.x+.34&&Z>l.z-.34&&Z<h.z+.34)) continue;
      const rect=(l:number,d:number,w:number,h:number,f:number,c:string)=>{
        const p=(u:number,v:number)=>at(a+u/r,y+v,r+f+.02);
        b.face(c,1,p(l,d),p(l+w,d),p(l+w,d+h),p(l,d+h));
      };
      if(!b.near) {
        rect(-.56,-.89,1.12,1.78,.064,sumi);
        rect(-.43,-.75,.86,1.48,.079,'#ffd671');
        continue;
      }
      // Return the dark case into the wall so a climber looking along the
      // tangent never sees daylight behind the illuminated paper.
      const frame=(d:number)=>[at(a-.56/r,y-.89,r+d),at(a+.56/r,y-.89,r+d),
        at(a+.56/r,y+.89,r+d),at(a-.56/r,y+.89,r+d)];
      b.prism(sumi,frame(-.056),frame(.084),1,'top');
      rect(-.43,-.75,.86,1.48,.078,'#ffae42');
      rect(-.39,-.62,.78,1.14,.084,'#ffea89');
      for(const u of [-.18,.14]) rect(u,-.78,.043,1.53,.094,oak);
      for(const d of [-.35,.3]) rect(-.46,d,.92,.046,.098,oak);
      for(const d of [-.91,.78]) rect(-.63,d,1.26,.12,.126,edge);
    }
    // Between the lit windows, overlapping fans of different lengths hang
    // from a common root. Keep the same roots in the far silhouette.
    for(let i=0;i<10;i++) {
      if(vine.chance(.46)) continue;
      const root=turn*(i+vine.range(-.055,.055))/10;
      const span=(max.y-min.y-.16)*vine.range(.57,1),breadth=vine.range(1.1,1.74);
      for(const side of [-1,0,1]) {
        const drop=side?span*vine.range(.24,.95):span;
        const drift=vine.range(-.32,.32),width=breadth*vine.range(.27,.47);
        const steps=Math.ceil(drop/(b.near?.53:1.94));
        const leaf=(t:number,u:number,h:number)=>{
          const l=side*breadth*.55+drift*t+.085*Math.sin(13*t+side);
          return at(root+(l+u)/r,max.y-.135-t*drop,r+h);
        };
        const extent=(t:number)=>width*Math.pow(1-t,.56)*(.87+.14*Math.cos(23*t+i))+.025;
        for(let j=0;j<steps;j++) {
          const t=j/steps,v=(j+1)/steps,h=.076+.009*side;
          b.face(ivy[(i+j+side+1)%ivy.length],.6,leaf(v,-extent(v),h),leaf(v,extent(v),h),leaf(t,extent(t),h),leaf(t,-extent(t),h));
          if(!b.near) continue;
          // Two soft fans per cluster cost the same eight triangles as
          // the old spikes. Cup each leaf and turn its stem toward the vine.
          for(const sign of [-1,1]) {
            const m=t+b.random.next()/steps,u=sign*extent(m)*b.random.range(.28,1.08);
            const s=b.random.range(.118,.236),d=b.random.range(.112,.145);
            const tip=(x:number,y:number,bend=0)=>leaf(Math.max(0,Math.min(1,m+y*s/drop)),u+x*s+sign*y*s*.36,d-bend);
            const c=b.random.pick(ivy),light=b.random.range(.87,1.3);
            const left=tip(-1,-.11,.015),right=tip(.95,-.18,.015);
            b.face(c,light,left,right,tip(.61,-.88,.024),tip(-.53,-.94,.019));
            b.face(c,light*.86,tip(-.65,.89,.011),tip(.24,1.31,.021),right,left);
          }
        }
      }
    }
  }
}
