import type { Solid } from '../../core/contract';

interface StoneKit {
  box(x:number,y:number,z:number,w:number,h:number,d:number,colour:string):void;
  q(a:number[],b:number[],c:number[],d:number[],colour:string,range?:number[],tint?:number[]):void;
  pick(colours:string[]):string;
}

/** The short crossing inside the village. All stone, moss and lanterns go into
 * the existing town batch. Only the three brook tags describe this bridge. */
export function brookBridge(parts:readonly Solid[],{box,q,pick}:StoneKit) {
  const course=(tag:string)=>parts.filter(s=>s.tag===tag).map(s=>s.box).sort((a,b)=>a.min.z-b.min.z);
  const deck=course('brook-arch-deck');
  if(!deck.length)return;
  const first=deck[0], last=deck[deck.length-1];
  const left=first.min.x, right=first.max.x, centre=(left+right)/2;
  const start=first.min.z, end=last.max.z, middle=(start+end)/2;
  const pitch=first.max.z-start, half=pitch/2;
  // Through the centres of the collision treads, level at the two landings.
  // One uninterrupted patch of rounded river stones, not a tile per step.
  function road(z:number) {
    const u=Math.max(0,Math.min(deck.length-1,(z-start-half)/pitch));
    const i=Math.floor(u), y=deck[i].max.y;
    return y+(deck[Math.ceil(u)].max.y-y)*(u-i);
  }
  const v=(z:number)=>.94-.66*(z-start)/(end-start);
  const joints=[start,...deck.map(b=>(b.min.z+b.max.z)/2),end];
  for(let i=1;i<joints.length;i++) {
    const a=joints[i-1],b=joints[i],y=road(a),h=road(b);
    q([left,y,a],[right,y,a],[right,h,b],[left,h,b],'#fff7e8',[.18,v(a),.54,v(b)]);
  }
  for(const z of [start,end]) {
    const y=road(z);
    q([left,y-.65,z],[right,y-.65,z],[right,y,z],[left,y,z],'#d8cdbd',[.18,.06,.54,.12]);
  }
  const grey=()=>pick(['#a29d8f','#948f86','#928d83','#ada595','#89867a']);
  const damp=()=>pick(['#676354','#626052','#6d685c','#767269']);
  const sill=road(middle)-2.08, radius=(end-start)*.35;
  // The earth path is painted onto the bank even below the bridge. Face
  // the far slope right across the channel with wet stones, below the vault.
  const toe=middle+.18, heel=middle+radius*.72;
  for(const [a,b,y,h] of [[toe,heel,sill-.08,sill+1.04],[heel,heel+.22,sill+1.04,sill+1.22]]) {
    q([left-.26,y,a],[right+.26,y,a],[right+.26,h,b],[left-.26,h,b],
      '#c7beaa',[.15,.005+(a-toe)/10,.56,.005+(b-toe)/10],[.53,.53,.78,.78]);
  }
  const rails=course('brook-arch-rail'),posts=course('brook-arch-post');
  for(const sign of [-1,1]) {
    const side=rails.filter(b=>sign*(b.min.x-centre)>0);
    if(!side.length)continue;
    const inside=sign<0?left:right, outside=sign<0?side[0].min.x:side[0].max.x;
    const at=(z:number,y:number,d=0)=>[outside+sign*d,y,z];
    // Spandrels and intrados share the same joints, so even an upstream
    // view through the vault sees stone all the way to the opposite bank.
    function face(a:number,b:number,low:number,high:number) {
      const bottom=(z:number)=>low+(high-low)*(z-a)/(b-a);
      let l=a;
      for(const r of [...joints.filter(z=>z>a && z<b),b]) {
        q(at(l,bottom(l)),at(r,bottom(r)),at(r,road(r)),at(l,road(l)),'#eee7d0',
          [.08+(l-start)/10,.01,.08+(r-start)/10,.19],[.52,.52,.91,.91]);
        l=r;
      }
    }
    face(start,middle-radius*.818,sill,sill);
    face(middle+radius*.818,end,sill,sill);
    const n=19;
    for(let i=0;i<n;i++) {
      const a=i*Math.PI/n,b=(i+1)*Math.PI/n;
      const ring=(t:number,r:number,d:number)=>at(middle+radius*r*Math.cos(t),sill+1.97*r*Math.sin(t),d);
      const lo=ring(b,.818,0),hi=ring(a,.818,0);
      face(lo[2],hi[2],lo[1],hi[1]);
      const depth=i===9?.084:.041;
      q(ring(a,.818,.006),ring(b,.818,.006),ring(b,1.01,.006),ring(a,1.01,.006),'#39312b');
      q(ring(a+.005,.818,depth),ring(b-.005,.818,depth),ring(b-.005,1.01,depth),ring(a+.005,1.01,depth),
        i===9?'#cfbe9c':grey(),undefined,[.61,.61,1,1]);
      const back=-Math.abs(centre-outside);
      q(ring(a,.818,depth),ring(b,.818,depth),ring(b,.818,back),ring(a,.818,back),'#615a4a',undefined,[.8,.8,.44,.44]);
    }
    // Wet, staggered footing blocks cover the soil at either springing.
    for(const dir of [-1,1])for(let k=0;k<3;k++) {
      const z=middle+dir*(radius*.82+.17+k*.45);
      box(outside-sign*.23,sill+.27-k%2*.08,z,.52,.76,.47,damp());
      box(outside-sign*.21,sill+.69-k%2*.08,z,.48,.17,.44,grey());
    }
    // The parapet has one continuous bevel. A worn strip from the atlas
    // supplies the individual stone joints without stepping the skyline.
    // The collision rails continue through the posts. Butt the stonework
    // against them so the lane-facing surfaces don't fight at the ends.
    const ends=posts.filter(b=>sign*(b.min.x-centre)>0);
    const from=ends[0]?.max.z??side[0].min.z,to=ends[1]?.min.z??side[side.length-1].max.z;
    const cuts=[from,...joints.filter(z=>z>from && z<to),to];
    for(let i=0;i<cuts.length-1;i++) {
      const a=cuts[i],b=cuts[i+1];
      const p=(z:number,x:number,h:number)=>[x,road(z)+h,z];
      const u=(80+112*(i%16))/2048;
      const worn=[u,.973,u+112/2048,.999];
      for(const [x,s] of [[inside,-sign],[outside,sign]]) {
        const strip=(h:number,d:number,H:number,D:number,color:string,uv?:number[])=>
          q(p(a,x+s*d,h),p(b,x+s*d,h),p(b,x+s*D,H),p(a,x+s*D,H),color,uv);
        strip(0,0,.437,0,'#eee9da',[.08+(a-start)/10,.395,.08+(b-start)/10,.449]);
        const lip=x===inside?0:.019;
        strip(.437,0,.469,lip,'#5c574a');
        strip(.469,lip,.566,lip,'#e8e2cf',worn);
        strip(.566,lip,.60,-.012,'#beb5a1');
      }
      const l=inside+.012*sign,r=outside-.012*sign;
      q(p(a,l,.60),p(b,l,.60),p(b,r,.60),p(a,r,.60),'#f5efdd',worn);
    }
  }
  for(const {min,max} of posts) {
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2,y=max.y,w=max.x-min.x,d=max.z-min.z;
    const foot=Math.min(min.y,road(z)-.29);
    box(x,(foot+y-.19)/2,z,w,y-.19-foot,d,damp());
    const out=Math.sign(x-centre);
    box(x+.007*out,y-.158,z,w+.012,.074,d+.012,'#574e44');
    box(x+.031*out,y-.087,z,w+.055,.1,d+.055,grey());
    box(x,y-.022,z,w-.03,.044,d-.03,'#b0a796');
    if((x-centre)*(z-middle)>=0)continue;
    box(x,y+.29,z,.31,.56,.31,'#ffa541');
    for(const a of [-1,1])for(const b of [-1,1])box(x+.151*a,y+.29,z+.151*b,.046,.58,.046,'#241b1c');
    box(x,y+.558,z,.493,.112,.493,'#241b1c');
    box(x,y+.636,z,.367,.063,.367,'#544d3f');
    box(x,y+.696,z,.119,.141,.119,'#b79358');
  }
}
