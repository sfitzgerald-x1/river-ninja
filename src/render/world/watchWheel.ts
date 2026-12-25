import * as T from 'three';
import { WatchBrush, type Point, edge, gold, oak, sumi, turn } from './watchBrush';
import { WATCH_V2_WHEEL } from '../../world/journey/watchV2On';
import type { Solid } from '../../core/contract';

/** The axle and frame are stationary. The pitched scoops
 * turn around them, not on top of them. Use simulation time so pausing
 * holds the wheel and switching detail never changes the paddle phase. */
export function watchWheel(axle:Solid,material:T.Material) {
  const {r,paddleWidth}=WATCH_V2_WHEEL;
  const center=new T.Vector3().addVectors(axle.box.min,axle.box.max).multiplyScalar(.5);
  const pair=[true,false].map(detail=>{
    const mesh=new T.Mesh(millRotor(r,paddleWidth,detail),material);
    mesh.position.copy(center);
    mesh.name=detail?'Watch · paddle wheel':'Watch · wheel across the river';
    mesh.receiveShadow=mesh.castShadow=mesh.visible=detail;
    mesh.renderOrder=-1;
    return mesh;
  });
  const [near,far]=pair,bounds=new T.Box3().setFromCenterAndSize(near.position,new T.Vector3(paddleWidth+.24,2*r,2*r));
  return {near,far,bounds,update(time:number) {
    // Undershot: the bottom paddles follow the river south (−Z).
    near.rotation.x=far.rotation.x=(time*1.9/r)%turn;
  }};
}

// Local X is the axle. Each paddle spans the full width between the two
// felloe rings; the spoke pairs transmit the load to the central drum.
export function millRotor(radius:number,width:number,near:boolean) {
  const b=new WatchBrush(near),n=near?32:16,half=width/2;
  const pt=(x:number,a:number,r:number):Point=>[x,r*Math.cos(a),r*Math.sin(a)];
  const ring=(x:number,r:number,d:number,h:number,c:string)=>{
    // Mitre the ends: an outer and an inner circumference in the same plane.
    for(let i=0;i<n;i++) {
      const a=turn*i/n,v=turn*(i+1)/n;
      for(const sign of [-1,1]) {
        const u=x+sign*d/2,k=r+sign*h/2;
        const from=sign<0?v:a,to=sign<0?a:v;
        b.face(c,i%2?.87:1,pt(u,from,r-h/2),pt(u,from,r+h/2),pt(u,to,r+h/2),pt(u,to,r-h/2));
        b.face(c,sign<0?.62:1.1,pt(x-d/2,from,k),pt(x-d/2,to,k),pt(x+d/2,to,k),pt(x+d/2,from,k));
      }
    }
  };
  const hub=(x0:number,x1:number,r:number,c:string)=>{
    const count=near?16:8;
    const section=(x:number)=>Array.from({length:count},(_,i)=>pt(x,turn*i/count,r));
    b.prism(c,section(x0),section(x1));
  };
  const seat=radius*.815,lip=radius*.938;
  hub(-half,half,radius*.16,oak);
  for(const side of [-1,1]) {
    const x=side*(half-.11);
    ring(x,lip,.21,.247,'#795034');
    if(near) ring(x,seat,.185,.163,oak);
    hub(side*half-.067,side*half+.067,radius*.183,sumi);
    if(near) hub(side*half-.086,side*half+.086,radius*.133,edge);
    for(let i=0;i<n;i+=2) {
      const a=turn*i/n;
      b.beam(oak,pt(x,a,.24),pt(x,a,lip),.265,.268);
      if(!near) continue;
      b.beam(edge,pt(x+side*.14,a,.65),pt(x+side*.14,a,lip-.15),.053);
      const bolt=(r:number,k:number)=>b.beam(gold,pt(side*half,a,r),pt(side*(half+.115),a,r),k);
      bolt(lip,.108);
      if(i%4===0) bolt(radius*.152,.094);
    }
  }
  for(let i=0;i<n;i++) {
    const a=turn*i/n;
    // Kick the leading edge back so a rising paddle reads as a scoop,
    // not one of the platforms he can land on.
    const foot=pt(-half+.14,a-.116,seat),tip=pt(-half+.14,a,radius-.055);
    const depth=Math.hypot(tip[1]-foot[1],tip[2]-foot[2]);
    const dy=(tip[2]-foot[2])*.055/depth,dz=(foot[1]-tip[1])*.055/depth;
    const corners=(x:number):Point[]=>[
      [x,foot[1]+dy,foot[2]+dz],[x,tip[1]+dy,tip[2]+dz],
      [x,tip[1]-dy,tip[2]-dz],[x,foot[1]-dy,foot[2]-dz],
    ];
    b.prism(b.random.pick(['#79442a','#99623e','#6a3c24']),corners(foot[0]),corners(-foot[0]));
    if(near) b.beam('#b48354',tip,[-tip[0],tip[1],tip[2]],.09,.085);
  }
  return b.geometry();
}
