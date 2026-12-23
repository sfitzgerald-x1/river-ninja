import type { Box3 } from '../../../core/math';
import { Brush, maple, moss, slate } from './brush';

const dark='#303037', bib='#c83120';

// An upright split-cedar sotoba with a notched head. Only the grave
// itself blocks the player; the narrow boards, cups and steps are trim.
function tablet(p:Brush,x:number,z:number,y:number,top:number) {
  const r=p.random,c=r.pick(['#bd996a','#c9ab82','#b68960','#aa9176']);
  const h=top-y;
  p.block(x,z,.148,.054,Math.min(y-.12,p.field.height(x,z)-.12),top-.22,c);
  p.block(x,z,.086,.046,top-.24,top,c);
  for(let j=0;j<3;j++) p.block(x,z,.15-j*.014,.056,top-.19+j*.071,top-.14+j*.071,c);
  for(let j=0;j<7;j++) {
    const v=top-.37-j*.087*h;
    p.stroke(x,v,z-.029,.018,.077,dark,r.range(-.47,.47));
    p.stroke(x,v+.01,z-.0295,.068,.013,dark,r.range(-.2,.17));
  }
}

export function grave(p:Brush,b:Box3,i:number) {
  const r=p.random,x=(b.min.x+b.max.x)/2,z=(b.min.z+b.max.z)/2;
  const y=p.field.height(x,z),top=b.max.y,w=b.max.x-b.min.x,d=b.max.z-b.min.z;
  // The footing sinks independently of the marker height, even under the
  // outside corner of a stepped apron on the seeded hillside.
  p.block(x,z,1.19,1.03,b.min.y-.72,y+.19,'#515259');
  p.block(x,z,.94,.8,y+.18,y+.36,r.pick(slate));
  p.block(x,z,.77,.65,y+.35,y+.5,'#616967');
  p.block(x,z,w,d,y+.49,top-.06,r.pick(slate));
  p.block(x,z,w+.032,d+.032,top-.062,top,r.pick(['#999a8e','#90968d','#7e8585']));
  const front=b.min.z-.003;
  for(let j=0;j<5;j++) {
    const v=top-.17-j*.145*(top-y-.55),u=x+r.range(-.016,.016);
    p.stroke(u-.021,v,front,.017,.081,dark,r.range(-.28,.23));
    p.stroke(u+.008,v+.028,front-.0005,.085,.017,dark,.09);
    p.stroke(u+.025,v-.018,front,.017,.061,dark,j%2?.37:-.39);
    if(j!==1) p.stroke(u-.01,v-.022,front-.0005,.092,.014,dark,j===2?.4:.1);
  }
  // Vary paired tablets and offerings by study order, not changing level ids.
  if(i%3!==1) for(let j=0;j<(i%2?1:2);j++)
    tablet(p,x+.38+j*.18,z+.31,y,top+r.range(.19,.61));
  if(i%2===0) {
    p.turned(x,z-.31,[[y+.35,.047],[y+.46,.084]],'#ddd2af',7);
    p.turned(x,z-.31,[[y+.459,.063],[y+.464,.063]],dark,7);
    if(i%6===0) p.turned(x,z-.31,[[y+.46,.034],[y+.54,.056],[y+.707,.004]],'#9ceefe',6);
    for(let j=0;j<3;j++) p.turned(x-.28+.067*j,z-.452,[[y+.185,.042],[y+.237,.036]],r.pick(maple),5);
  }
}

export function lantern(p:Brush,x:number,z:number,b:Box3) {
  const t=b.max.y, y=t-1.745;
  p.turned(x,z,[[b.min.y-.27,.46],[y+.17,.445],[y+.24,.35]],'#666b6e');
  p.turned(x,z,[[y+.22,.205],[y+.82,.138],[y+.95,.355]],'#858789');
  p.block(x,z,.63,.63,y+.94,y+1.047,dark);
  p.block(x,z,.428,.428,y+1.04,y+1.417,'#aeedff');
  for(const a of [-.222,.222]) for(const d of [-.222,.222])
    p.block(x+a,z+d,.077,.077,y+1.03,y+1.428,'#383f46');
  p.block(x,z,.48,.48,y+1.209,y+1.244,'#3a4044');
  // The rim is the column footprint; the peak, not an ornamental knob
  // floating above the column, is the contact point at the centre.
  p.turned(x,z,[[y+1.405,.45],[y+1.48,.46],[t-.076,.18],[t,.114]],'#535957');
}

export function guardian(p:Brush,x:number,z:number,b:Box3) {
  const top=b.max.y,y=top-1.415;
  p.turned(x,z,[[b.min.y-.27,.33],[y+.225,.33]],'#54585b');
  p.turned(x,z,[[y+.21,.282],[y+.48,.32],[y+.77,.249]],'#898783');
  p.turned(x,z,[[y+.693,.33],[y+.807,.29],[y+.88,.19]],bib);
  p.turned(x,z-.256,[[y+.47,.09],[y+.77,.143]],bib,6,.6);
  p.turned(x,z,[[y+.79,.17],[y+1.025,.292],[y+1.15,.28],[y+1.31,.2]],'#b3ac9d',12);
  p.turned(x,z,[[y+1.275,.215],[y+1.32,.241],[top,.159]],p.random.pick(moss),10);
  for(const s of [-1,1]) {
    // Follow the first 30-degree facet on either side of the nose.
    p.stroke(x+s*.096,y+1.069,z-.265,.088,.018,dark,s*.13,s*.268);
    p.turned(x+s*.065,z-.281,[[y+.57,.077],[y+.69,.088],[y+.823,.044]],'#bdb19a',6);
    p.turned(x+s*.26,z,[[y+.93,.044],[y+1.04,.073],[y+1.105,.051]],'#999385',6);
  }
}

export function coping(p:Brush,b:Box3) {
  const w=b.max.x-b.min.x,d=b.max.z-b.min.z,along=w>d,n=Math.round(Math.max(w,d));
  const x=(b.min.x+b.max.x)/2,z=(b.min.z+b.max.z)/2,top=b.max.y;
  const length=(Math.max(w,d)-.007)/n;
  // A continuous footing fills the entire merged solid below the cap seams.
  p.block(x,z,along?length*n-.016:w-.065,along?d-.065:length*n-.016,b.min.y-.14,top-.086,p.random.pick(slate));
  for(let j=0;j<n;j++) {
    const s=(j+.5-n*.5)*length,X=along?x+s:x,Z=along?z:z+s;
    // Adjacent authored boxes overlap by 7 mm. Butt the cap centres on
    // their metre grid rather than double painting that sliver.
    p.block(X,Z,along?length:w,along?d:length,top-.092,top,p.random.chance(.48)?p.random.pick(moss):'#535958');
  }
}
