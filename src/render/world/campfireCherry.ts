import * as T from 'three';
import type { Heightfield } from '../../core/terrain';
import { fibre, landmarkInk } from './landmarkBark';
import type { Sapling } from './nature';
import { barkWash } from './barkWash';
import { Rng } from '../../core/math';
import { sendPictureOnce } from './oneCopy';

/** A 30 m print in the terrain wash. Broken curls of overlapping petals
 * catch against the roots; a few loose pairs run out onto the fighting ring. */
export function cherryCarpet(seed:number) {
  const paper=document.createElement('canvas'), stamps=document.createElement('canvas');
  paper.width=paper.height=768;
  const pinks=['#bf809a','#f7babf','#d48ca4','#ffe5d9','#e2a2bc','#efb2ca'];
  stamps.width=24*16; stamps.height=24*pinks.length;
  const c=paper.getContext('2d')!, brush=stamps.getContext('2d')!, r=new Rng(seed);
  const petal=new Path2D('M0 10 Q-12 -1 -4 -10 L0 -7 L3 -10 Q12 -4 0 10Z');
  for(const [k,color] of pinks.entries()) for(let i=0;i<16;i++) {
    const a=i*Math.PI/8,u=Math.cos(a),v=Math.sin(a);
    brush.setTransform(u,v,-v,u,12+24*i,12+24*k);
    brush.lineJoin='round'; brush.lineWidth=2; brush.strokeStyle='#794656'; brush.stroke(petal);
    brush.fillStyle=color; brush.fill(petal);
  }
  for(let i=0;i<30200;i++) {
    const a=r.next()*2*Math.PI, fan=10.2+1.7*Math.cos(3*a)+1.1*Math.sin(7*a);
    const d=r.range(1.2,i%7===0?14:fan);
    // Follow the fan east while keeping the innermost curls at the root.
    const x=d*(Math.cos(a)+.14), z=d*(Math.sin(a)+.08);
    const fold=.68*Math.sin(.8*x)-.43*x+1.2*Math.sin(.44*z);
    // Scuffed earth around the logs, not a continuous pink disc.
    const v=z+.46*Math.sin(2*(z-fold));
    const edge=1-T.MathUtils.smoothstep(Math.hypot(x,v),12.9,14.7);
    const side=r.range(4,8)*edge*T.MathUtils.smoothstep(Math.hypot(x+5.6,v+5.2),1.55,3.1);
    if(side<1) continue;
    c.drawImage(stamps,r.int(0,15)*24,r.int(0,pinks.length-1)*24,24,24,
      384+25.6*x-side/2,384+25.6*v-side/2,side,side);
  }
  const map=new T.CanvasTexture(paper);
  map.flipY=false; map.colorSpace=T.SRGBColorSpace; map.anisotropy=4;
  return sendPictureOnce(map);
}

/** The campfire's old cherry. Grow into the existing blossom sprays; the
 * physics column, crown anchor, horizon card and reflection stay where planted. */
export function campfireCherry({stem,matrix}:Sapling, ground:Heightfield) {
  const {x,y,z}=new T.Vector3().setFromMatrixPosition(matrix);
  const {min,max}=stem.box, radius=Math.min(max.x-min.x,max.z-min.z)/2, top=max.y-y;
  const xyz:number[]=[], colors:number[]=[], indices:number[]=[];
  const grain:number[]=[],relief:number[]=[];
  const bark=new T.Color('#573d39'), lichen=new T.Color('#878858');
  function point(dx:number,h:number,dz:number,tone:number,moss=0) {
    xyz.push(x+dx,y+h,z+dz);
    const dry=tone*(1-moss), wet=tone*moss;
    colors.push(bark.r*dry+lichen.r*wet,bark.g*dry+lichen.g*wet,bark.b*dry+lichen.b*wet);
  }
  function join(n:number) {
    const start=xyz.length/3-n;
    for(let j=0;j<n;j++) {
      const a=start+j,b=start+(j+1)%n;
      indices.push(a-n,a,b-n,b-n,a,b);
    }
  }

  // The ink rather than a crooked collider carries the lean. Warp long fibres
  // around knots, splitting the dark stroke into broken lines as it climbs.
  const sides=84;
  const turnAt=(h:number)=>.16*Math.sin(h*1.03)-.055*h;
  const heights=[-.62,0,.08,.18,.32,.49,.67,.84,1,1.17,1.36,1.51,1.68,1.83,2,2.18,2.42,
    2.74,3,3.32,3.6,3.96,4.24,4.55,4.82,5.1,5.45,5.7,top,top+.24,top+.68,top+1.1,top+1.85,top+2.5,top+3.1];
  const lip=heights.indexOf(top)*sides;
  for(const [i,h] of heights.entries()) {
    const turn=turnAt(h);
    const fork=T.MathUtils.smoothstep(h,top,top+3.1);
    for(let j=0;j<sides;j++) {
      const u=j*2*Math.PI/sides;
      const knot=2-2*Math.cos(u+.79)+.38*(h-1.98)**2;
      const a=u+turn+.063*Math.sin(u*3+h*1.5)+.21*Math.exp(-3*knot);
      const channel=barkWash(colors,bark,u,h,1-.25*Math.sin(a));
      // Keep the contact surface within a finger of the cylinder, even above
      // the usual 1.8 m post. Only the timber beyond its top bends away.
      const flare=.31*Math.max(0,Math.cos(a*7-h))**4*(1-T.MathUtils.smoothstep(h,0,.32));
      // Cut flutes into the taper. Adding them on top of the full radius
      // made the first free ring wider than the column below it.
      const shoulder=T.MathUtils.smoothstep(h,top,top+1.1);
      const rib=(-.09+.07*Math.cos(7*u)+.02*channel)*Math.sin(Math.PI*shoulder);
      const r=(radius-.005*(1-channel)+flare)*(1-.97*fork)+rib;
      xyz.push(x+r*Math.cos(a)+fork*3.56,y+h,z+r*Math.sin(a)+.24*shoulder);
      // Swell along the buttresses and under each arm. The taper starts
      // below the fork, at a different height for each flute.
      const foot=(1-T.MathUtils.smoothstep(h,.33,1.76))*T.MathUtils.smoothstep(h,.1,.36);
      const swell=T.MathUtils.smoothstep(h,top-2.1+.35*Math.cos(a*3),top+.18)*
        (1-T.MathUtils.smoothstep(h,top+.18,top+1.65));
      const lift=i===heights.length-1 ? -r : (.091+.043*channel)*(foot+swell);
      relief.push(lift*Math.cos(a),0,lift*Math.sin(a));
      fibre(grain,u,h,r,.23+.38*swell);
    }
    if(i) join(sides);
  }

  // Tapered fissures split the broad wash. Follow individual flutes so the
  // fine nib never lifts off the trunk or projects beyond the solid.
  for(let i=0;i<84;i++) {
    const start=3+(i*13)%19, length=3+i%6;
    const column=(i*47)%sides;
    for(let k=0;k<=length;k++) {
      const offset=3*((start+k)*sides+column);
      const a=Math.atan2(xyz[offset+2]-z,xyz[offset]-x);
      const width=(.002+.013*Math.sin(k*Math.PI/length)**2)*(1+.43*Math.sin(i+7*k));
      for(const edge of [-1,1]) {
        const angle=a+edge*width;
        point(radius*Math.cos(angle),heights[start+k],radius*Math.sin(angle),i%5 ? .012 : 2.3);
        relief.push(...relief.slice(offset,offset+3));
        grain.push(0,0,0,0);
      }
      const v=xyz.length/3-4;
      if(k) indices.push(v,v+2,v+1,v+1,v+2,v+3);
    }
  }

  // A three-way fork. Widen up the sides inside the solid, then fan
  // out into the three spreading crown grafts immediately above it.
  // Transport each rib along the branch to keep the highlights continuous.
  // The original seven upper rings tapered into a fourth spire laid over
  // one branch. Use just the first one as a common rim instead. Each arm
  // owns 12 of the rim's 36 edges; the six remaining edges of its section
  // run to the centre and back, shared in reverse with its neighbours.
  // Keep the old positions and indices for the shadow map throughout.
  const split=top+.21, hub=new T.Vector3(x,y+split+.29,z);
  const rim=Array.from({length:36},(_,k)=>{
    const a=Math.PI/2+k*Math.PI/18, r=radius+.09+.08*Math.cos(2*a)+.025*Math.sin(7*a);
    // Carry the back of the shoulder up towards the rear blossom spray.
    // Otherwise the gap between the side arms leaves a square shelf.
    const rear=Math.pow(Math.max(0,Math.sin(a)),6);
    return new T.Vector3(x+r*Math.cos(a),y+split+.46*rear,z+r*Math.sin(a)+.29*rear);
  });
  const skin=(i:number)=>new T.Vector3().fromArray(xyz,i*3).add(new T.Vector3().fromArray(relief,i*3));
  function move(i:number,p:T.Vector3) {
    for(let k=0;k<3;k++) relief[3*i+k]=p.getComponent(k)-xyz[3*i+k];
  }
  // Preserve all 84 flutes below the lip. Subdivide the edges of the
  // common rim to meet their columns, with no triangles across the fork.
  for(let k=0;k<rim.length;k++) {
    const lo=Math.round(k*sides/rim.length), hi=Math.round((k+1)*sides/rim.length);
    for(let j=lo;j<hi;j++) {
      const p=rim[k].clone().lerp(rim[(k+1)%rim.length],(j-lo)/(hi-lo));
      for(let i=lip+sides+(j+25)%sides;i<heights.length*sides;i+=sides) move(i,p);
    }
  }
  const seams:number[][]=[];
  function branch(sector:number,knots:[number,number,number,number][]) {
    const start=xyz.length/3;
    const line=new T.CatmullRomCurve3(knots.map(([u,h,v])=>new T.Vector3(u,top+h,v)));
    const axis=new T.Vector3(0,0,1), count=18;
    for(let i=0;i<=18;i++) {
      const t=i/18, p=line.getPoint(t), dir=line.getTangent(t);
      // Pin a full ring to the lip so no sloped triangle can cut through
      // the collision boundary while the limb swings out over the player.
      if(i<=4) dir.set(0,1,0);
      if(i===4) p.y=top;
      const across=axis.clone().cross(dir).normalize(); axis.crossVectors(dir,across);
      const cut=t*(knots.length-1), k=Math.min(knots.length-2,Math.floor(cut));
      const r=T.MathUtils.lerp(knots[k][3],knots[k+1][3],cut-k);
      for(let j=0;j<count;j++) {
        const a=j*2*Math.PI/count+t*.41, rib=Math.sin(5*a+t);
        const d=p.clone().addScaledVector(axis,r*Math.cos(a)*(1+.06*rib)).addScaledVector(across,r*Math.sin(a));
        if(i>4) d.y=Math.max(top+.28*(i-4),d.y);
        const spread=Math.max(0,d.y-top);
        const inset=Math.min(1,(radius-.03+spread*(.76+spread*.47))/Math.hypot(d.x,d.z));
        xyz.push(x+d.x*inset,y+d.y,z+d.z*inset);
        const u0=j*2*Math.PI/count;
        barkWash(colors,bark,u0,d.y,1+.22*rib+.18*Math.cos(a));
        fibre(grain,u0,t*7,r,.42+.58*r);
        if(i===18) relief.push(p.x-d.x*inset,p.y-d.y,p.z-d.z*inset);
        else relief.push(0,0,0);
      }
      if(i) join(count);
    }
    const first=sector*12, seam=[];
    for(let k=0;k<18;k++) {
      // Align the transported normal with the outside of this limb.
      const j=(k+[16,3,7][sector])%18;
      const p=k<=12 ? rim[(first+k)%36] : k<=15 ? rim[(first+12)%36].clone().lerp(hub,(k-12)/3) : rim[first].clone().lerp(hub,(18-k)/3);
      const end=start+7*count+j, b=skin(end), tangent=b.clone().sub(skin(end+count));
      const curve=new T.CubicBezierCurve3(p,p.clone().addScaledVector(new T.Vector3(0,1,0),k<=12?.45:.13),b.clone().addScaledVector(tangent,1.15),b);
      seam.push(start+j);
      for(let i=0;i<7;i++) move(start+i*count+j,curve.getPoint(i/7));
    }
    seams[sector]=seam;
  }
  branch(0,[[-.35,-1.6,.1,.8],[-.98,-.08,.1,.96],[-2.24,1.07,-.52,.64],[-3.02,2.14,-.31,.49],[-3.32,3.5,.57,.25],[-4.41,5.5,.78,.02]]);
  branch(2,[[.35,-1.32,0,.73],[.97,-.09,-.08,.91],[2.36,1.1,.3,.63],[3.15,1.78,.35,.45],[3.85,3.56,-.29,.21],[4.18,5.1,.26,.02]]);
  branch(1,[[.01,-1.5,-.32,.7],[-.1,-.26,-.85,.78],[-.36,.98,-1.96,.56],[.33,2.42,-2.68,.41],[.91,4.5,-3.91,.02]]);

  // Asymmetric, ground-hugging roots. Each shoulder starts inside the wood,
  // flares at soil level, then breaks into a second narrowing brush mark.
  for(const [i,angle] of [.07,.79,1.62,2.27,3.18,3.74,4.71,5.57].entries()) {
    const shoulder=i===0 || i===5 || i===7;
    const length=shoulder ? 2.45 : 1.55+.6*Math.sin(i*5.32), twist=.19*Math.cos(i*4.4);
    for(const spur of [false,true]) {
      const start=spur ? .3 : 0;
      for(let j=0;j<=10;j++) {
        const t=j/10, s=start+t*(1-start);
        const a=angle+twist*Math.sin(5*s)+(spur ? .44*t : 0);
        const thick=shoulder && !spur;
        const d=radius-.16+length*s+(thick ? .28*Math.sin(Math.PI*Math.min(1,2*s)) : 0);
        const c=Math.cos(a),b=Math.sin(a);
        const width=(spur ? .2 : thick ? .74 : .53)*(1-t*t)*(.86+.14*Math.sin(11*s+i));
        const lift=(spur ? .054 : thick ? .105+.395*(1-t)**3 : .095+.26*(1-t)**5)*(1-t**1.5);
        for(const [side,rise,wash] of [[-1,0,.23],[-.59,.44,.42],[-.28,.68,.89],[.06,1,1.51],[.41,.57,.51],[.79,.3,.98],[1,0,.32],[0,-1,.2]]) {
          const dx=d*c+width*side*b,dz=d*b-width*side*c;
          point(dx,ground.height(x+dx,z+dz)-y+lift*rise-.012,dz,wash,.35+.24*Math.cos(i+j));
        }
        if(j) join(8);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  while(relief.length<xyz.length) {relief.push(0,0,0);grain.push(0,0,0,0);}
  const caster=geometry.attributes.position;
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz.map((v,i)=>v+relief[i]),3));
  geometry.setIndex(indices).computeVertexNormals();
  geometry.setAttribute('position',caster);
  const normal=geometry.attributes.normal;
  for(let s=0;s<3;s++) for(let k=0;k<4;k++) {
    const i=seams[s][12+k], j=seams[(s+1)%3][(18-k)%18];
    const n=new T.Vector3().fromBufferAttribute(normal,i).add(new T.Vector3().fromBufferAttribute(normal,j)).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);normal.setXYZ(j,n.x,n.y,n.z);
  }
  geometry.setAttribute('fibre',new T.Float32BufferAttribute(grain,4));
  geometry.setAttribute('relief',new T.Float32BufferAttribute(relief,3));
  const tree=new T.Mesh(geometry,landmarkInk(false,new T.Vector3(x,y+top,z)));
  tree.name='Campfire cherry';
  tree.castShadow=tree.receiveShadow=true;
  return tree;
}
