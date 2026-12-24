import { WatchBrush, type Point, turn, sumi } from './watchBrush';

export const mapleDeck=.034;
const red='#cf351b',shadow='#731b16',brass='#f8ae45',dark='#351722';

/** A seven-point mon. Build from the centre vein out, so there is no
 * geometry across the meeting stiles, even at the point of the stem. */
function crest(b:WatchBrush,side:number,y:number,z:number,r:number) {
  const q=(u:number,v:number,d=0):Point=>[side*(.005+u*r),y+v*r,z+d];
  const stroke=(c:string,a:Point,p:Point,k:Point,l?:Point)=>{
    if(side>0) b.face(c,1,a,p,k,l); else if(l) b.face(c,1,l,k,p,a); else b.face(c,1,k,p,a);
  };
  for(let j=0;j<24;j++) {
    const a=j*turn/48,t=a+turn/48;
    const point=(u:number,v:number)=>q(v*Math.sin(u),v*Math.cos(u));
    for(const [c,h,k] of [[brass,1,.95],[sumi,.95,.86],['#d87e2e',.86,.83],[dark,.83,0]] as const) {
      if(k) stroke(c,point(t,h),point(a,h),point(a,k),point(t,k));
      else stroke(c,point(t,h),point(a,h),q(0,0));
    }
    if(j%2) {
      const x=.905*Math.sin(a),v=.905*Math.cos(a);
      stroke('#ffe5a0',q(x-.026,v,.006),q(x,v-.026,.006),q(x+.026,v,.006),q(x,v+.026,.006));
    }
  }
  const tip=[[0,.75],[.079,.44],[.104,.48],[.094,.16],[.47,.54],[.36,.28],[.42,.3],[.228,.029],[.726,.173],[.45,-.012],[.5,-.05],[.244,-.13],[.53,-.322],[.318,-.29],[.33,-.34],[.046,-.204],[.018,-.71],[0,-.684]];
  for(let j=0;j<tip.length-1;j++) {
    const [x,v]=tip[j],[a,h]=tip[j+1];
    stroke(j%4===0?'#ffdf7b':'#ffb738',q(0,-.14,.017),q(a,h,.013),q(x,v,.013));
  }
}

function tint(b:WatchBrush) {
  const g=b.geometry();
  return g.setAttribute('patina',g.attributes.color);
}

export function mapleLeaf(side:number) {
  const b=new WatchBrush(true);
  crest(b,side,1.95,.123,1.16);
  for(const y of [.36,1.44,2.8,3.52]) {
    const x=side*2.8;
    b.beam(brass,[x,y-.126,.103],[x,y+.126,.103],.09,.052);
  }
  return tint(b);
}

/** A lacquered transom against the wall, not a freestanding roof.
 * The tips of the split crest project less than 14 cm toward the garden. */
export function mapleTransom(w:number) {
  const b=new WatchBrush(true);
  const h=(x:number)=>1.01+.98*Math.exp(-.56*x*x)+.29*(x*2/w)**12;
  for(let j=0;j<48;j++) {
    const x=w*(j/48-.5),u=x+w/48;
    const band=(c:string,d:number,hi:number,lo?:number)=>{
      const a=h(x),v=h(u);
      b.face(c,1,[x,lo===undefined?0:a-lo,d],[u,lo===undefined?0:v-lo,d],[u,v-hi,d],[x,a-hi,d]);
    };
    band(j%2?shadow:'#92261a',.027,.28);
    band(sumi,.035,0,.34);band('#492831',.041,.078,.221);
    band(brass,.046,.268,.306);band(red,.045,.342,.383);
    const m=(x+u)*.5,k=h(m)-.149;
    b.face(brass,1,[m-.041,k,.052],[m,k-.046,.052],[m+.041,k,.052],[m,k+.046,.052]);
    b.face(sumi,1,[x,h(x),.035],[u,h(u),.035],[u,h(u),-.04],[x,h(x),-.04]);
  }
  b.beam(red,[-w/2,.105,.048],[w/2,.105,.048],.072,.21);
  b.beam(brass,[-w/2,.218,.049],[w/2,.218,.049],.076,.028);
  for(const side of [-1,1]) crest(b,side,.837,.119,.685);
  return tint(b);
}

/** Fixed to the ceiling. +Z points out of the mouth. Stop the lantern
 * procession before the hinges: the last three metres are the guards' room. */
export function mapleHall(depth:number,span:number,high:number,run:number) {
  const b=new WatchBrush(true),front=depth/2,back=-front,half=span/2;
  // Warm cedar behind the lanterns. Keep the lining inside the posts
  // and stop it at the hinge line, clear of both moving leaves.
  for(const side of [-1,1]) {
    const x=side*(half-.022),end=front-run+.06;
    for(const [a,h,c] of [[.03,.56,'#692e23'],[.56,high-.54,'#be7846'],[high-.54,high,'#87331c']] as const) {
      const p=(y:number,z:number):Point=>[x,y,z];
      const start=side>0?end:front,stop=side>0?front:end;
      b.face(c,1,p(a,start),p(a,stop),p(h,stop),p(h,start));
    }
  }
  const bays=Math.max(2,Math.round(run/1.26));
  for(let i=0;i<=bays;i++) {
    const z=front-.15-i*(run-.48)/bays;
    b.beam(shadow,[-half,high-.091,z],[half,high-.091,z],.215,.182);
    b.beam(red,[-half,high-.152,z+.019],[half,high-.152,z+.019],.223,.085);
    for(const s of [-1,1]) {
      // Half-round relief: retain the full painted width, with no back half
      // sticking through the wall into the shoulder camera.
      const post=(radius:number,depth:number,lo:number,hi:number,colour:string,capped=false)=>{
        const rim=(y:number):Point[]=>Array.from({length:7},(_,j)=>{
          const a=(s>0?Math.PI:0)+j*Math.PI/6;
          return [s*half+depth*Math.sin(a),y,z+radius*Math.cos(a)];
        });
        b.prism(colour,rim(lo),rim(hi),1,capped?'both':'none');
      };
      post(.178,.038,0,high,red);
      for(const y of [.295,high-.312]) {
        post(.199,.045,y-.237,y+.237,sumi,true);
        for(const k of [-1,1]) post(.203,.049,y+k*.19-.019,y+k*.19+.019,brass);
      }
      b.beam('#ab2818',[s*half,high-.64,z],[s*(half-.64),high-.097,z],.153,.137);
      lantern(b,s*(half-.636),high- .822,z);
    }
  }
  // The backing covers the 22.5 mm mortar joints in the masonry behind it.
  b.beam(dark,[-half,high/2,back+.013],[half,high/2,back+.013],.026,high);
  for(let i=0;i<17;i++) {
    const x=(i-8)*span/17;
    b.beam('#8c3020',[x,0,back+.03],[x,high,back+.03],.091,.012);
  }
  for(const y of [.35,1.31,3.4]) b.beam(sumi,[-half,y,back+.039],[half,y,back+.039],.019,.133);
  // Broad lacquered boards with broken amber reflections under each lamp.
  const rows=Math.ceil(depth/.61),cols=10;
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
    const x=span*(i/cols-.5),z=back+depth*j/rows,u=x+span/cols-.009,v=z+depth/rows-.011;
    const edge=Math.abs(i+.5-cols/2),lit=v>front-run&&edge>=3;
    const p=(a:number,k:number):Point=>[a,mapleDeck,k];
    b.face(lit?'#97442a':edge>=2?'#662d23':'#452327',b.random.range(.79,1.22),p(x,z),p(x,v),p(u,v),p(u,z));
    if(lit) for(let n=0;n<5;n++) {
      const m=b.random.range(x+.04,u-.14),k=b.random.range(z+.04,v-.07);
      b.face(n%2?'#cd6835':'#f5a545',.87,[m,.038,k],[m-.03,.038,k+.024],[u,.038,k+.012]);
    }
  }
  return tint(b);
}

function lantern(b:WatchBrush,x:number,y:number,z:number) {
  b.disc(x,z,.022,y+.31,y+.731,sumi,5,'none');
  const rim=(r:number,h:number):Point[]=>Array.from({length:10},(_,i)=>[x+r*Math.sin(i*turn/10),y+h,z+r*Math.cos(i*turn/10)]);
  for(const s of [-1,1]) {
    const a=rim(.203,0),c=rim(.178,s*.204),d=rim(.119,s*.285);
    b.prism('#ffdf83',s>0?a:c,s>0?c:a,1,'none');
    b.prism('#ffad41',s>0?c:d,s>0?d:c,1,'none');
    b.disc(x,z,.142,y+s*.297-.031,y+s*.297+.031,sumi,10);
    b.disc(x,z,.201,y+s*.101-.008,y+s*.101+.008,'#dd7130',10,'none');
  }
}
