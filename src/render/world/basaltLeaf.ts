import { WatchBrush, type Point } from './watchBrush';

/** Two courses interlock behind the curtain. The stream lines are faint
 * enough to leave the light on the water, never another pair of eyes. */
export function basaltLeaf(side:number,w:number,h:number,depth:number) {
  const b=new WatchBrush(true),r=b.random;
  const p=(u:number,y:number,z:number):Point=>[side*(u-w/2),y,z];
  b.beam('#182723',p(0,h/2,-.021),p(w,h/2,-.021),depth-.042,h);
  const rows=7;
  for(let j=0;j<rows;j++) {
    const y=h*j/rows,k=h*(j+1)/rows;
    const cuts=j%2?[.005,.86,2.11,w-.008]:[.005,1.41,w-.008];
    for(let i=1;i<cuts.length;i++) {
      const a=cuts[i-1]+.006,c=cuts[i]-.007,d=depth*.5;
      const ring=(q:number,z:number)=>[[a+q,y+.05+q],[a+.07+q,y+q],[c-.09-q,y+q],[c-q,y+.06+q],[c-q,k-.07-q],[c-.05-q,k-q],[a+.06+q,k-q],[a+q,k-.04-q]].map(([x,y])=>p(x,y,z));
      const front=ring(.025,d+r.range(.014,.049)),back=ring(.001,d-.043);
      if(side<0) {front.reverse();back.reverse();}
      b.prism(r.pick(['#2d4340','#243636','#324745','#263a3a']),back,front,1,'top');
    }
  }
  // Mineral seams, interrupted where the old blocks have shifted.
  for(let i=0;i<4;i++) for(let j=0;j<20;j++) {
    const t=j/20,v=(j+1)/20,u=.32+i*.69;
    if(r.next()<.14) continue;
    const vein=(s:number,w:number)=>p(u+Math.sin(8*s+i)*.124+.047*Math.sin(32*s)+w,h*s,depth*.5+.054);
    b.face(i%2?'#4c7369':'#45635b',.79,vein(t,0),vein(t,.012),vein(v,.014),vein(v,0));
  }
  const g=b.geometry();return g.setAttribute('patina',g.attributes.color);
}
