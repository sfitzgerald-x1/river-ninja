import * as T from 'three';
import { Rng } from '../../core/math';

/** Loose stones can tilt freely. On a landing only the *colour* of the
 * fracture continues across the floor: no overlapping faces at feet height. */
export function boulder(w: number, h: number, d: number, seed: number, shape: 'landing' | 'loose' | 'outcrop') {
  const r = new Rng(seed), points: number[] = [], faces: number[] = [], patina: number[] = [];
  const add = (x: number, y: number, z: number, shade = 0) => {
    points.push(x,y,z); patina.push(shade);
  };
  const join = (i: number, k: number, n: number) => faces.push(i-n,i,k,i-n,k,k-n);
  if (shape==='loose') {
    const shear = r.range(-.37,.37), pitch = r.range(-.18,.18);
    const cut = Array.from({length: 8}, () => r.range(.76,1.06));
    for (let row=0; row<4; row++) for (let j=0; j<8; j++) {
      const a = j*Math.PI/4, x = Math.cos(a), z = Math.sin(a), t = [0,.36,.82,1][row];
      const span = [1,1.1,.94,.62][row]*cut[j]*r.range(.87,1.08)/Math.sqrt(Math.max(Math.abs(x),Math.abs(z)));
      add((x*span+shear*t)*w*.5, (t+pitch*x+r.range(-.043,.043))*h, z*span*d*.5);
      const i=row*8+j, k=row*8+(j+1)%8;
      if (row) join(i,k,8);
      if (row===3) faces.push(i,32,k);
      if (!row) faces.push(i,k,33);
    }
    add(0,1.13*h,0); add(0,0,0);
  } else if (shape==='outcrop') {
    // World explicitly marks non-landing cover. Keep a full belly at
    // vault height, then rake the shoulder toward an off-centre crest.
    // Each ray cuts all rings at the same bearing to avoid folded faces.
    const n=12, strike=r.range(0,2*Math.PI);
    const ribs=Array.from({length:n},(_,j)=>{
      const angle=(j+(j%3 ? r.range(-.29,.29) : 0))*2*Math.PI/n;
      const x=Math.cos(angle), z=Math.sin(angle), high=Math.cos(angle-strike);
      const strength=1/Math.max(Math.abs(x),Math.abs(z));
      const span=j%3 ? r.range(.82,.99) : 1;
      return {x:x*strength*w*.5,z:z*strength*d*.5,span,high,
        fault:r.range(.56,.74)+.095*high,shade:r.range(.32,.96)};
    });
    for(let row=0;row<5;row++) for(let j=0;j<n;j++) {
      const {x,z,span,high,fault,shade}=ribs[j];
      const width=[span*.98,span,span*.91,span*.98,span*(.59+.22*high)][row];
      const y=[0,.3,fault-.055,fault,.942+.051*high][row];
      add(x*width,y*h,z*width,shade*[.46,.85,.15,1,.72][row]);
      const i=row*n+j,k=row*n+(j+1)%n;
      if(row) join(i,k,n); else faces.push(i,k,5*n);
      if(row===4) faces.push(i,5*n+1,k);
    }
    add(0,0,0); add(0,h,0,.86);
  } else {
    // Each fracture plate has a projecting lip, a dark undercut and a
    // slanting shoulder. Breaks turn the corners and climb to the skyline.
    // This continuous core stays within 37 mm per axis of the wall,
    // including at the corners, and has only one contact surface on top.
    const rim: { x:number; z:number; lip:number; drop:number; shade:number; lean:number }[] = [];
    for (let side=0; side<4; side++) {
      // A valley cut can be tens of metres long; reserve fine flakes for
      // hand-sized holds and cap the triangulation cost of the rim.
      const plates=Math.min(24,Math.max(2,Math.ceil((side%2 ? d : w)/r.range(.58,1.04))));
      const lean=r.range(.21,.54)*r.pick([-1,1]);
      for(let j=0;j<plates;j++) {
        const center=r.range(.28,.74), drop=r.range(.07,.43), shade=r.range(.28,1);
        for (const t of [0,.10,center,.93]) {
          const u=(2*(j+t)/plates-1)*(side<2 ? 1 : -1), v=side<2 ? -1 : 1;
          const x=side%2 ? -v : u, z=side%2 ? u : v;
          const split=t===0;
          rim.push({ x,z, lip:split ? .001 : r.range(.013,.032), drop:drop*r.range(.65,1.22),
            lean:lean*Math.min(1,1.6/plates), shade:split ? .018 : shade*r.range(.68,1) });
        }
      }
    }
    const n=rim.length, contour:T.Vector2[]=[];
    for (let row=0;row<6;row++) for (let j=0;j<n;j++) {
      const {x,z,lip,drop,shade,lean}=rim[j];
      const level=[0, .22+.095*x, 1-drop-.075, 1-drop, 1-drop*.12, 1][row];
      const offset=[.001,r.range(.001,.022),.001,lip,lip,lip>.012?lip*1.14:.0003][row];
      // Skew the parting lines along the wall, pinning each corner.
      const slant = lean * [1,.78,.55,.26,.12,0][row];
      const px=(x+slant*(1-Math.abs(x)))*(w*.5+offset);
      const pz=(z+slant*(1-Math.abs(z)))*(d*.5+offset);
      // Cap pigment is continuous with the slanted faces. Triangulate the
      // irregular outline directly; never converge on a pale centre vertex.
      if(row===5) contour.push(new T.Vector2(px,pz));
      add(px,h*level,pz,shade*[.55,.99,.16,.9,.51,.49][row]);
      const i=row*n+j,k=row*n+(j+1)%n;
      if (row) join(i,k,n); else faces.push(i,k,6*n);
    }
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(contour,[])) faces.push(5*n+a,5*n+c,5*n+b);
    add(0,0,0);

    // Lapping, tapered flakes interrupt the vertical breaks and cast small
    // undercut shadows. Their backs tuck inside the shell; no flake crosses
    // the landing plane. Even the thickest exposed lip is below 4 cm.
    for(let side=0;side<4;side++) {
      const half=(side%2 ? d : w)/2, wall=(side%2 ? w : d)/2;
      const along=(side<2 ? 1 : -1);
      const point=(u:number,y:number,out:number,light:number) => {
        const p=along*u, q=along*(wall+out);
        if (side%2) add(q,y,p,light); else add(p,y,-q,light);
      };
      for(let edge=-half;edge<half;) {
        const length=Math.min(r.range(.42,1.17)*Math.max(1,half/9),half-edge);
        const left=edge, right=edge+length, peak=edge+r.range(.16,.87)*length;
        const y=h-r.range(.002,Math.min(.042,h*.15)), base=y*r.range(.18,.76);
        const tip=y-Math.min(.06,h*.14), gain=r.range(.54,1), i=patina.length;
        point(left,base,-.017,.09);
        point(peak,base+(tip-base)*.32,.037,.23);
        point(right,base*.87,-.016,.12);
        point(left,tip-h*.07,-.015,.31);
        point(peak,tip,.035,gain);
        point(right,tip-h*.17,-.017,.29);
        point(peak,y,-.024,.48);
        for (const j of [0,3,1,1,3,4,1,4,2,2,4,5,3,6,4,4,6,5]) faces.push(i+j);
        edge+=length*r.range(.59,.86);
        if (half-edge<.18) break;
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  if (shape!=='loose') {
    const wash=[];
    for(let i=0;i<patina.length;i++) wash.push(patina[i],.5+points[3*i]/w,.5+points[3*i+2]/d);
    g.setAttribute('patina', new T.Float32BufferAttribute(wash,3));
  }
  return g.setIndex(faces);
}
