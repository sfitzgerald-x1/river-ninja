import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { type WatchBrush, type Point, edge, oak, sumi, turn } from './watchBrush';

const ash=['#827e78','#807d76','#88847e','#787772','#8c8880','#828079','#7d7a75'];
const granite=['#898780','#7d7a73','#938e85','#87837e','#827f78','#88847b','#86827b','#89877f'];
const warm='#89837b';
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
  const fine=b.near&&!globalThis.matchMedia?.('(pointer: coarse)').matches;
  // Twenty facets keep even the broadest distant shelf within 12 cm.
  const count=b.near?48:20;
  for(const drum of drums) {
    const {min,max}=drum.box,r=(max.x-min.x)/2;
    // At a landing, reveal a distinct stone step (4 cm down, rather
    // than the motor's 2 cm) where the narrower shaft begins.
    const shelf=max.y-(drum===drums[drums.length-1]?0:.02),base=min.y-(min.y===foot?0:.02);
    // Large foundation blocks, then progressively lighter courses. Reuse a
    // single, irregular spacing around each drum. Shifting it by half a bond
    // closes the stagger exactly, including at the seam behind the waterfall.
    const tier=drums.indexOf(drum),stone=new Rng(9543+991*tier),nib=new Rng(566+tier);
    const cols=Math.round(turn*r/Math.max(1.36,1.84-.2*tier));
    const rows=Math.round((shelf-base)/Math.max(.56,.79-.095*tier)),height=(shelf-base)/rows;
    const joints=Array.from({length:2*cols},(_,i)=>(i+stone.range(-.32,.32))*turn/(2*cols));
    const seam=(i:number)=>joints[i%joints.length];
    // One slightly warmer grey per fifteen stones. Leave its neighbours
    // grey along the bed, across the seam and in both adjacent courses.
    const accents=new Rng(78+tier),warmAt=new Set<number>();
    for(let row=0;row<rows;row++) {
      const start=accents.int(0,cols-1);
      let left=Math.round(cols/15);
      for(let n=0;n<cols&&left;n++) {
        const i=(start+7*n)%cols,previous=i+(row%2?1:-1);
        const has=(j:number,k:number)=>warmAt.has(j*cols+(k+cols)%cols);
        if(has(row,i-1)||has(row,i+1)||has(row-1,i)||has(row-1,previous)) continue;
        warmAt.add(row*cols+i);left--;
      }
    }
    for(let row=0;row<rows;row++) for(let i=0;i<cols;i++) {
      const k=2*i+row%2,low=base+height*row,high=low+height;
      const wash=washAt(at(seam(k+1),low,r),at(seam(k+1),high,r));
      const damp=Math.max(0,1-(low-foot)/3.9),moss=stone.chance(.62*damp);
      const grey=stone.pick(granite),tint=warmAt.has(row*cols+i)?warm:grey;
      const light=(1-.52*damp)*(1+1.85*wash);
      const depth=stone.range(.038,.056),chip=stone.chance(.23)?stone.pick([0,2,3,5]):-1;
      b.block(tint,put=>{
        // Recessed ink, a broken lip, then the slightly uneven face. The
        // far wall keeps the same blocks and value without subpixel lines.
        for(let ring=b.near?0:2;ring<=2;ring++) {
          if(ring===1&&!fine) continue;
          for(let j=0;j<6;j++) {
            const top=j>=3,column=top?5-j:j,sign=top?-1:1;
            const a=seam(k+column),y=top?high:low;
            if(!b.near) {
              put(at(a,y,r+.026),light*(top?1.1:.84));
            } else if(ring===0) {
              put(at(a,y,r+.013),light*(moss&&!top?.64:.14),moss&&!top?'#65713c':'#625d56');
            } else {
              const lip=ring===1,notch=j===chip?.075:0;
              const inset=(lip?nib.range(.009,.037):nib.range(.046,.066))+notch;
              const p=at(a+(1-column)*inset/r,y+sign*inset,r+depth-(lip?.018:nib.range(-.003,.003)));
              const strength=lip?(top?1.62:.46):(top?1.09:.88);
              put(p,light*strength*nib.range(.91,1.09));
            }
          }
        }
      });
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
