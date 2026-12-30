import {Vector3} from 'three';

/** Partition an upright section into a central leader and angularly sorted
 * wedges. Each spoke shares two edges with its neighbours. The innermost
 * loop belongs to the leader, not a horizontal cap. Wind +Z toward +X. */
export function fanJoin(rim:number[],arms:number[],point:(id:number)=>Vector3,
  inner:(id:number)=>number,indices:number[]) {
  const n=rim.length, count=arms.length-1;
  const ring=(k:number)=>Array.from({length:6},(_,i)=>k+i);
  const centre=(r:number[])=>r.reduce((p,k)=>p.add(point(k)),new Vector3()).multiplyScalar(1/r.length);
  const pivot=centre(rim);
  const angle=(p:Vector3)=>Math.atan2(p.x-pivot.x,p.z-pivot.z);
  const a0=angle(point(rim[0]));
  const sorted=arms.slice(1).map(k=>({k,a:(angle(centre(ring(k+6)))-a0+2*Math.PI)%(2*Math.PI)})).sort((a,b)=>a.a-b.a);
  const sections=[rim];
  if(count>=3) {
    const start=Math.round(n*(sorted[0].a/(2*Math.PI)-.5/count));
    const cuts=sorted.map((_,i)=>start+Math.round(i*n/count));
    const at=(i:number)=>rim[(i+n)%n];
    const core=cuts.map(i=>inner(at(i)));
    sections[0]=core;
    cuts.forEach((i,j)=>{
      const end=cuts[j+1]??start+n;
      const sector=Array.from({length:end-i+1},(_,u)=>at(i+u));
      sections.push([...sector,core[(j+1)%count],core[j]]);
    });
  } else if(count===2) {
    // A chord on either side of the leader, as on the road maples.
    const a=Math.round(n*sorted[0].a/(2*Math.PI)), side=Math.floor(n*.36);
    const start=a-Math.floor(side/2);
    const slice=(i:number,j:number)=>Array.from({length:j-i+1},(_,v)=>rim[(start+i+v+n)%n]);
    const half=n/2;
    sections[0]=[...slice(side,half),...slice(half+side,n)];
    sections.push(slice(0,side),slice(half,half+side));
  }
  const roots=[arms[0],...sorted.map(s=>s.k)];
  for(const [j,cell] of sections.entries()) {
    const k=roots[j],lower=centre(cell),upper=centre(ring(k));
    // A sloping six-sided twig and its wedge may have different counts.
    // Pick the least twisted cyclic match before walking the two loops.
    const m=cell.length;
    let turn=0,score=-Infinity;
    for(let s=0;s<6;s++) {
      let sum=0;
      for(let i=0;i<m;i++)sum+=point(cell[i]).sub(lower).normalize().dot(point(k+(s+Math.round(6*i/m))%6).sub(upper).normalize());
      if(sum>score){score=sum;turn=s;}
    }
    let i=0,t=0;
    while(i<m||t<6) {
      const a=cell[i%m],b=k+(turn+t)%6;
      if((i+1)*6<=(t+1)*m)indices.push(a,cell[++i%m],b);
      else indices.push(b,a,k+(turn+(++t))%6);
    }
  }
  return {sections,roots};
}
