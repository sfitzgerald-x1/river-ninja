import type { Point, WatchBrush } from './watchBrush';

type UV=[number,number];
export type Wall=(run:number,height:number,relief:number)=>Point;
const grey=['#94938b','#9f9e91','#898e87','#909490','#93938e','#97978f','#898b86'];

// Clip a stone to the halfway line to its neighbour. Coordinates are
// unrolled metres on the wall; the last joint comes back to the first.
function clip(rim:UV[],x:number,y:number) {
  const half=(x*x+y*y)*.5,out:UV[]=[];
  let a=rim[rim.length-1],d=a[0]*x+a[1]*y-half;
  for(const b of rim) {
    const e=b[0]*x+b[1]*y-half;
    if((e>0)!==(d>0)) {
      const t=d/(d-e);
      out.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
    }
    if(e<=0) out.push(b);
    a=b;d=e;
  }
  return out;
}

/** Irregular fieldstone with a narrow joint and a worn, faceted shoulder.
 * Stagger the seed points, not the courses: there are no straight bed lines. */
export function fieldstones(b:WatchBrush,p:Wall,length:number,height:number,tier:number,broken?:(u:number,y:number)=>boolean) {
  const rng=b.random,rows=3+tier,cols=Math.round(length/[1.32,1.04,.82][tier]);
  const width=length/cols,rise=height/rows;
  const seeds=Array.from({length:rows},(_,j)=>Array.from({length:cols},(_,i):UV=>[
    width*(i+(j%2)*.5+rng.range(-.28,.28)),rise*(j+rng.range(.22,.78)),
  ]));
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
    const [u,v]=seeds[j][i];
    let rim:UV[]=[[-2,-v],[2,-v],[2,height-v],[-2,height-v]];
    for(let y=Math.max(0,j-2);y<=Math.min(rows-1,j+2);y++) for(let x=i-2;x<=i+2;x++) {
      if(x===i&&y===j) continue;
      const [a,c]=seeds[y][(x+cols)%cols];
      rim=clip(rim,a+Math.floor(x/cols)*length-u,c-v);
    }
    // Split corners, shortening the cut on very short sides. Radial
    // relief stays in the same 15 cm envelope even at the foundation.
    const edge:UV[]=[];
    for(let k=0;k<rim.length;k++) {
      const [a,c]=rim[k];
      for(const n of [-1,1]) {
        const [x,y]=rim[(k+n+rim.length)%rim.length],span=Math.hypot(x-a,y-c);
        const t=Math.min(.32,.13/(span+.01));
        if(span>.06||n===1) edge.push([a+(x-a)*t,c+(y-c)*t]);
      }
    }
    const c=rng.pick(grey),foot=tier===0&&j===0;
    const d=rng.range(.035,.064)+(foot?.046:0),tone=rng.range(.92,1.08)*(j===rows-1?.88:1);
    if(broken?.(u,v)) {
      // A missing facing stone exposes two smaller, dark split stones
      // just above the mortar bed. The cylinder behind them stays closed.
      for(const side of [-1,1]) {
        const split=clip(rim,.075*Math.sin(u*3+v)*side,.047*side);
        if(split.length<3) continue;
        const back=split.map(([a,h])=>p(u+a*.979,v+h*.956,-.035));
        const inner=split.map(([a,h])=>p(u+a*.85,v+h*.81,side===1?.034:-.005));
        b.prism(side===1?'#90856f':'#6b6759',back,inner,tone,'top');
      }
      continue;
    }
    const base=edge.map(([a,h])=>p(u+a*.983,v+h*.983,-.024));
    const cap=edge.map(([a,h])=>p(u+a*.88,v+h*.88,d));
    for(let k=0;k<edge.length;k++) {
      const n=(k+1)%edge.length;
      const light=(edge[k][1]+edge[n][1])/rise;
      b.face(c,tone*Math.max(.31,.69+.38*light),base[k],base[n],cap[n],cap[k]);
      if(k>0&&n) b.face(c,tone,cap[0],cap[k],cap[n]);
    }
  }
}

/** A dark string course under the ledge, pale abraded lip above. The
 * upper face has exactly the height of the platform's climbable edge. */
export function coping(b:WatchBrush,p:Wall,length:number,height:number,broken?:(u:number,y:number)=>boolean) {
  const count=Math.round(length/.81),rng=b.random;
  for(let i=0;i<count;i++) {
    const u=i*length/count,v=(i+1)*length/count;
    const damaged=broken?.((u+v)/2,height);
    const c=rng.pick(grey),d=rng.range(.082,.126)*(damaged?.22:1),h=height-(damaged?.23+.08*Math.sin(7*u):.38);
    const profile=(a:number)=>[p(a,h-.055,-.022),p(a,h+.052,d*.65),p(a,height-.108,d),p(a,height-.031,d*.85),p(a,height,-.006)];
    const left=profile(u+.006),right=profile(v-.006);
    for(let j=0;j<4;j++) b.face(c,[.28,.52,.92,1.21][j],left[j],right[j],right[j+1],left[j+1]);
  }
}
