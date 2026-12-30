import { Vector3 as V } from 'three';
import type { Box3 } from '../../../core/math';
import { TRUNK_COLUMN_HEIGHT } from '../../../world/trunks';
import { Brush,tau } from './brush';

// The marker pass shares finish 5 with lanterns. Keep packed bark below
// their red/green threshold (1.5), including the wash on fine sprays.
const bark=['#292629','#302d31','#343034','#211f24'];
// A wind-twisted spine and fork directions in the sacred tree's local
// frame. The two younger trees echo it at different angles and scales.
const limbs=[
  [[0,1.8,0,.68],[-.27,2.89,-.04,.59],[-1.04,4.36,.22,.49],[-.88,5.37,.51,.45],[.56,6.94,.61,.35],[.82,7.8,.38,.29],[.51,9.23,.1,.21],[-.39,10.18,-.17,.125],[.09,11.45,.19,.062]],
  [[-.98,4.42,.31,.27],[-2.55,5.15,.25,.19],[-3.37,5.35,-.32,.125],[-4.55,5.8,-.9,.084],[-5.64,6.34,-2.05,.048]],
  [[-2.44,5.14,.22,.18],[-3.22,6.8,.49,.16],[-3.05,7.57,.73,.1],[-3.86,8.42,.78,.067]],
  [[-.9,5.31,.54,.24],[-1.16,6.75,1.68,.198],[-2.47,7.91,2.69,.149],[-3.35,8.16,2.65,.078]],
  [[.39,6.87,.6,.264],[2.18,7.4,.24,.204],[3.19,7.27,-.83,.163],[4.72,7.57,-1.73,.098],[5,8.04,-2.24,.05]],
  [[.5,9.16,.084,.2],[1.59,9.92,-.46,.128],[2.49,10.1,-.23,.081],[3.07,11.41,-.98,.047]],
  [[.49,6.91,.55,.217],[.2,7.81,2.45,.17],[1.07,8.18,3.71,.104],[1.69,9.4,4.4,.042]],
  [[-.6,3.77,.04,.218],[.82,4.75,-.95,.15],[1.74,5.1,-1.68,.116],[2.91,5.57,-1.61,.081],[3.76,6.12,-2.69,.052]],
  [[.39,9.24,.09,.133],[-1.2,9.55,-.49,.096],[-2.34,10.04,-.86,.068],[-2.85,10.96,-1.58,.036]],
];

function buttresses(p:Brush,x:number,z:number,r:number,k:number,turn:number) {
  for(let j=0;j<6;j++) {
    // Follow the six moving ridges of the fluted foot. Sweep the crest
    // down inside the 15 cm sleeve before running it out along the grade.
    const a=(j*tau-turn-.72)/6;
    const stone=k===.58 && j===5;
    const bend=stone ? .25 : .155*Math.sin(j*3.8+turn+1.4);
    const reach=stone?1.26:k*[1.94,1.63,2.21,1.78,2.18,2.08][j];
    const w=k*(.218+.025*Math.sin(5*j+turn)),rise=.59+k*(.27+.15*Math.sin(j*4));
    const h=.105+.115*k,foot=r+.135;
    const d=(t:number)=>foot+t*(reach-foot);
    p.root(x,z,[
      [a,r-.04,rise,.52*w,.09,.09],
      [a-.035,r+.065,rise*.71,.85*w,.14,.14],
      [a,r+.129,.285+.073*k,w,.18,.21],
      [a+.21*bend,foot,h,w*1.13,.13,h+.033],
      [a+.67*bend,d(.19),h*.89,w,.045,h*1.42],
      [stone?-1.33:a+.77*bend,d(.45),h*.69,w*.81,0,h*1.21],
      [stone?-1.42:a-bend*.28,d(.7),h*.55,w*.61,0,h*.96],
      [stone?-1.39:a-bend*.61,d(.89),h*.22,w*.42,0,h*.68],
      [stone?-1.34:a-bend,reach,-.038,w*.12,0,.018],
    ],bark[1],j===1||j===4);
    if(stone || (j===4 && k!==.58)) {
      // The middle tree parts round the Jizo stone. On the other two,
      // leave a shorter, hooked spur on the court side of the root.
      const u=stone ? -1.19 : a+.6*bend;
      const offsets=stone ? [.22,.56,.71,.68] : [.115,.23,.27,.21];
      p.root(x,z,[
        [u,d(.14),.48*h,w*.24,0,.58*h],
        [u+offsets[0],d(.31),.64*h,w*.64,0,.91*h],
        [u+offsets[1],d(.52),.51*h,w*.55,0,.82*h],
        [u+offsets[2],d(.74),.32*h,w*.39,0,.63*h],
        [u+offsets[3],d(.94),-.032,w*.1,0,.015],
      ],bark[1],false);
    }
  }
}

export function sacredTree(p:Brush,b:Box3,x:number,z:number) {
  const r=p.random,radius=(b.max.x-b.min.x)/2,major=radius>.6;
  const k=major?1:radius>.3?.58:.39,turn=major?0:radius>.3?1.44:-.72;
  const y=b.max.y-TRUNK_COLUMN_HEIGHT;
  const ink=bark[1];
  const local=([u,h,v]:number[])=>new V(x+k*(u*Math.cos(turn)-v*Math.sin(turn)),b.max.y+(h-1.8)*k,z+k*(v*Math.cos(turn)+u*Math.sin(turn)));
  // Six folded roots in the skin itself. Run their ridges out below the
  // paper, recover the measured radius at one metre and turn the same
  // skin into the leader. No internal lid at either bend or at the fork.
  const spine=limbs[0].slice(1),flare=[.146,.14,.068];
  const heel=[new V(x,b.min.y-.21,z),new V(x,y+.06,z),new V(x,y+.38,z),
    new V(x,y+1,z),local([-.035,1.8,-.012])];
  const widths=spine.map(a=>a[3]*k);
  widths[0]=Math.min(widths[0],radius*.885);
  p.bough([...heel,...spine.map(local)],
    [radius,radius,radius,radius,radius*(major?.948:.926),...widths],ink,24,heel.length,(i,a)=>{
      if(i>=flare.length) return 0;
      const lobe=Math.cos(6*a+turn+.4*i+.53*Math.sin(3*a));
      return flare[i]*(.4+.6*lobe)*(.86+.14*Math.sin(5*a+turn));
    });
  // Retain the old profile and root colour samples in the shared stream;
  // the paper, sprays and subsequent grave markers must not move.
  for(let i=0;i<4*8+9*3*6;i++) r.next();
  if(major) {
    const loop=(a:number)=>new V(x+radius*Math.sin(a),y+1.52+.073*Math.cos(3*a),z+radius*Math.cos(a));
    for(let j=0;j<24;j++) {
      const a=j*tau/24,heel=loop(a);
      p.stem(heel,loop(a+tau/24),.082,.082,'#c3995d',6);
      if(j%4) continue;
      for(let i=0;i<4;i++) {
        const tip=heel.clone().add(new V((i%2?1:-1)*.115,-.13,0));
        p.stem(heel,tip,.084,.077,'#fff9e5',4);heel.copy(tip);
      }
    }
  }
  function spray(a:V,dir:V,length:number,w:number,depth:number) {
    const jitter=()=>r.range(-.42,.42),axis=dir.normalize();
    const m=a.clone().addScaledVector(axis,length*.52).addScaledVector(new V(jitter(),jitter(),jitter()),length*.26);
    const tip=m.clone().addScaledVector(axis,length*.48).addScaledVector(new V(jitter(),jitter(),jitter()),length*.43);
    // Stop at the court-side lane instead of clipping a twig against the wall.
    if(Math.max(m.x,tip.x)>26.28 || Math.min(m.y,tip.y)<y+2.5) return;
    p.stem(a,m,w,w*.6,r.pick(bark),3);p.stem(m,tip,w*.67,w*.2,r.pick(bark),3);
    if(!depth) return;
    spray(tip,axis.clone().add(new V(jitter(),.18+jitter(),jitter())),length*r.range(.57,.91),w*.58,depth-1);
    spray(m,axis.multiplyScalar(.43).add(new V(r.range(-1,1),r.range(-.32,.91),r.range(-1,1))),length*r.range(.55,.9),w*.57,depth-1);
  }
  for(const limb of limbs) {
    const path=limb.map(local);
    if(limb!==limbs[0]) p.bough(path,limb.map(a=>a[3]*k),ink,6);
    let prev:V|undefined;
    for(const [i,next] of path.entries()) {
      if(prev) {
        const w=limb[i][3],sides=limb[i-1][3]*k>.35?10:6;
        // One old colour plus one wash per side, interleaved with sprays.
        for(let j=0;j<=sides;j++) r.next();
        if(i>=2) {
          const dir=next.clone().sub(prev).addScaledVector(new V(r.range(-1.1,1.1),r.range(.36,1.28),r.range(-1.5,1.5)),k);
          spray(next,dir,k*r.range(1.05,1.61),k*Math.min(.095,w),major?3:1);
        }
      }
      prev=next;
    }
  }
  buttresses(p,x,z,radius,k,turn);
}
