import type { Solid } from '../../core/contract';
import { type Point, type WatchBrush, turn } from './watchBrush';

/** Split the cedar above its solid stump. The first forks lean away from
 * the fighting deck; only the thin sprays and leaves return over the lip. */
export function summerTree(b:WatchBrush,s:Solid) {
  const {min,max}=s.box,r=(max.x-min.x)/2,x=min.x+r,z=min.z+r,y=max.y;
  const rng=b.random;
  const at=(a:number,h:number,d:number):Point=>[x+Math.cos(a)*d,h,z+Math.sin(a)*d];
  const count=19;
  // Spiral flutes and raised bark seams continue up to the live fork.
  const ring=(h:number,twist:number)=>Array.from({length:count},(_,j)=>at(turn*j/count+twist,h,r+.069*Math.cos(j*2.62)+rng.range(-.04,.04)));
  let foot=ring(min.y,0);
  for(let i=1;i<=13;i++) {
    const next=ring(min.y+i*(max.y-min.y)/13,.38*Math.sin(i*.69)+.096*i);
    for(let j=0;j<count;j++) {
      const k=(j+1)%count;
      b.face(j%4===0?'#2b2123':j%3?'#483022':'#795334',rng.range(.72,1.12),foot[j],next[j],next[k],foot[k]);
      if(i===13) b.face('#896745',.9,[x,y,z],next[k],next[j]);
    }
    foot=next;
  }
  const branch=(a:Point,d:Point,w:number)=>{
    const profile=(p:Point,h:number):Point[]=>Array.from({length:6},(_,i)=>[p[0]+h*Math.sin(turn*i/6),p[1],p[2]+h*Math.cos(turn*i/6)]);
    b.prism('#493427',profile(a,w),profile(d,w*.59),1,'none');
  };
  // The stone parts around the tree's west side. Wind roots out of the
  // masonry and around the shaft; under the deck keep the radial relief.
  for(let j=0;j<8;j++) {
    const side=j%2?1:-1;
    const node=(t:number)=>at(Math.PI+side*(.13+t*2.2+.32*Math.sin(j+8*t)),min.y+(y-min.y)*(.051+.16*Math.floor(j/2)+.4*t),r+.036);
    for(let k=0;k<9;k++) branch(node(k/9),node((k+1)/9),.098-.043*k/9);
  }
  for(let i=0;i<7;i++) {
    // The deck turns south beside the trunk. Stay in the open quadrant
    // until a runner standing on the rail clears the lowest branches.
    const a=-.19+i*.255,root=at(a,y-.081,.58),fork=at(a+.12,y+1.3+rng.next(),1.64);
    branch(root,fork,.205);
    const shoulder=at(a,y+3.62+rng.range(0,.85),rng.range(1.7,2.8));
    branch(fork,shoulder,.137);
    for(const side of [-1,0,1]) {
      const tip=at((i-3)*.64+side*.61,shoulder[1]+rng.range(.72,2.2),side===0?rng.range(.59,1.63):rng.range(2.91,4.24));
      branch(shoulder,tip,.089);
      crown(b,tip,rng.range(1.48,2.33));
    }
  }
}

// Scallop the silhouettes with small overlapping leaves picked out of a
// shaded mass. A broken line of yellow-green follows the sunward edge.
function crown(b:WatchBrush,[x,y,z]:Point,w:number) {
  const rng=b.random,n=11,palette=['#364d30','#435d35','#4b6837','#567338','#627c3a'];
  const base=rng.pick(palette),d=w*rng.range(.69,.99);
  const p=(a:number,r:number,h:number):Point=>[x+Math.cos(a)*w*r,y+h,z+d*Math.sin(a)*r];
  const mid=Array.from({length:n},(_,i)=>p(turn*i/n,rng.range(.78,1.13),rng.range(-.24,.14)));
  const top=Array.from({length:n},(_,i)=>p(turn*(i+.34)/n,rng.range(.41,.74),rng.range(.32,.63)));
  for(let j=0;j<n;j++) {
    const k=(j+1)%n;
    const low=p(turn*(j+.5)/n,.56,rng.range(-.57,-.29));
    b.face(base,.63,mid[j],mid[k],low);
    b.face(base,.58,low,mid[k],[x,y-.68,z],mid[j]);
    b.face(base,rng.range(.81,1.15),mid[j],top[j],top[k],mid[k]);
    b.face(base,rng.range(1.12,1.47),top[k],top[j],[x,y+.82,z]);
    for(let t=0;t<2;t++) {
      const a=turn*(j+rng.next())/n,h=rng.range(-.44,.44),r=1.06-.61*Math.abs(h)+rng.range(-.09,.07);
      const c=t===0&&h>.09?'#9cac46':rng.pick(palette);
      b.face(c,h<0?.82:1.18,p(a-.14,r-.12,h),p(a,r-.21,h+.23),p(a+.14,r,h+.07),p(a+.027,r+.08,h-.15));
    }
  }
}
