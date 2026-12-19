import * as T from 'three';
import { Rng } from '../../core/math';

/** Forest-road relief. Keep the full collision disc at the outer rim,
 * but cant it across an open fault. The foot, waist and two broken
 * shelves use both sides of the 12 cm radial allowance. */
export function forestRock(radius:number,h:number,seed:number) {
  const points:number[]=[],patina:number[]=[],index:number[]=[];
  const phase=new Rng(seed*377+91).range(-.75,.75);
  // Even the chord between two recessed vertices must fit the cylinder.
  const n=Math.max(24,Math.ceil(Math.PI/Math.acos(1-.00045/radius)));
  const span=Math.min(.11,radius*.15,h*.064), recess=Math.min(.06,h*.04);
  const rows=8;
  for(let i=0;i<n;i++) {
    const a=2*Math.PI*i/n, x=Math.cos(a),z=Math.sin(a);
    const slope=Math.sin(a+.52+phase),split=Math.cos(a-phase-1.12);
    const block=Math.sin(3*a+phase)+.41*Math.cos(7*a);
    const chip=block>0?.94:-.84, cheek=Math.sin(a*2+phase);
    const knuckle=T.MathUtils.clamp(.695+.13*block,.59,.85);
    // Carve down from the collision plane. Carry the tilt mostly at the
    // broken edge, keeping the central landing within 2 cm of the feet.
    const fault=Math.max(0,1-Math.abs(split)*4);
    const rim=h-recess*T.MathUtils.clamp(.5-.8*slope-.18*chip+.42*fault,0,1);
    const inner=h-recess*(.16-.1*slope-.05*chip);
    const bands=[0,h*(.26+.08*cheek),h*(.44+.06*cheek),h*(.52+.05*cheek),
      h*knuckle,h*(.89+.02*slope),rim,inner];
    const offsets=[1,chip,.22*chip-.75,1,.83*chip,-.96,0];
    const tones=[.08,.14,.13,.39,.19+.13*chip,.29+.16*slope,.47+.26*slope,.63];
    for(let row=0;row<rows;row++) {
      const d=row===7?radius*.63:radius+span*offsets[row];
      points.push(d*x,bands[row],d*z);
      // R locates one continuous crack through the crown and both cheeks;
      // B locates its fork above the waist. G is the local mineral value.
      patina.push(.5+.36*split*d/radius,tones[row],bands[row]/h);
      const k=rows*i+row,l=rows*((i+1)%n)+row;
      if(row) index.push(k-1,k,l-1,l-1,k,l);
      if(row===rows-1) index.push(k,rows*n,l);
      if(!row) index.push(k,l,rows*n+1);
    }
  }
  points.push(0,h-.25*recess,0,0,0,0);patina.push(.5,.31,.97,.5,.05,0);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(index);
}

/** Natural basalt only. Broad fault planes alternate with short chip faces.
 * Limit chord loss per edge, leaving the remaining radial allowance for
 * chipping. One continuous shell, no coplanar topping discs or lips. */
export function fracturedRock(radius:number,h:number,seed:number,extent=radius,weathered=false) {
  const rng=new Rng(seed),phase=rng.range(0,Math.PI*2);
  const n=Math.max(10,2*Math.ceil(Math.PI*.63/Math.acos(1-Math.min(.028/radius,.4))));
  const chord=radius*(1-Math.cos(1.26*Math.PI/n));
  const chipLimit=.098-chord;
  const points:number[]=[],patina:number[]=[],index:number[]=[];
  const rows=5, peak=rows*n, relief=Math.min(.028,h*.09);
  const profile=seed%3; // cross-bedded slab, stepped fault, slumped dome
  const angle=(i:number)=>phase+2*Math.PI*(i+(i%2)*.26)/n;
  // Paint the curve of the shoulder into the wash, not the vertex shader.
  // The whole crown, even the fine outer lip, is shared by every actor.
  const paint=(tone:number)=>patina.push(.69*tone,.72*tone,.76*tone);
  for(let i=0;i<n;i++) {
    const a=angle(i),x=Math.cos(a),z=Math.sin(a);
    const cheek=Math.sin(3*a+phase),shear=Math.sin(2*a-phase),fault=rng.next();
    const tilt=Math.cos(a-2*phase);
    const ramp=T.MathUtils.clamp(.5+.44*tilt+.18*shear-.13*cheek,0,1);
    const drop=profile===0?ramp:profile===1?(ramp>.6?1:.16):1-(1-ramp)**2;
    const edge=T.MathUtils.clamp(-1.76*tilt+.55*cheek+.42*shear,-1,1);
    const chip=chipLimit*(.69+.22*drop+.09*fault);
    // The low cheek starts rolling over well down the face. Keep the
    // last 10 cm of chamfer separate from the walkable, chipped crest.
    const roll=Math.min(1.28*radius,h*.68)*(.52+.39*drop+.09*fault);
    const shoulder=h-Math.max(roll,1.2*relief);
    // Offset the foot and the high face in opposite directions. A battered
    // knee runs diagonally into the recessed shoulder; the steep upper face
    // flares back into the standing rim. Never extrapolate beyond the solid.
    const knee=shoulder*(.47+.21*shear+.16*fault);
    const levels=[0,knee,shoulder,h+relief*edge,h+relief*(.81*edge+.17*cheek)];
    const depth=Math.min(radius*.4,h*.21,.119-chord);
    const lean=T.MathUtils.smoothstep(Math.cos(a-phase)+.26*cheek,-.81,.55);
    const foot=depth*lean;
    const notch=depth*T.MathUtils.smoothstep(lean+.25*shear+.2*fault,.21,.87);
    const cuts=[-foot,-depth*(.5+.5*cheek),-notch,-chip];
    const values=[.04,.23+.14*shear,.47+.29*cheek,.87+.10*cheek,.99];
    if(weathered) {
      // Carry a dark diagonal cleavage up one cheek and *across* the
      // walkable rim. Alternating proud and recessed plates stay within the
      // existing chord budget. No lip outside the standing disc.
      const split=Math.sin(5*a+phase)+.53*shear;
      cuts[1]=-depth*(split>0?.09:.98);
      cuts[2]=-depth*(split>.28?.99:.05);
      values[1]=.16+.21*fault;
      values[2]=.24+.34*lean+.21*split;
      values[3]=.39+.19*edge+.23*lean;
      values[4]=.71+.22*tilt-.14*shear;
    }
    for(let row=0;row<levels.length;row++) {
      const top=row===rows-1;
      const d=top ? .55*(radius-chip) : radius+Math.min(0,cuts[row]);
      points.push(d*x,levels[row],d*z);
      paint(values[row]*(.76+.24*fault+.19*tilt));
      const j=i*levels.length+row,k=((i+1)%n)*levels.length+row;
      if(row && row!==rows-2) index.push(j-1,j,k-1,k-1,j,k);
      if(top) index.push(j,peak,k);
      if(!row) index.push(j,k,peak+1);
    }
  }
  // Offset the high point so one dipped cheek runs into the next rock.
  points.push(-radius*.12*Math.cos(phase*2),h+relief,-radius*.12*Math.sin(phase*2),0,0,0);
  paint(1);paint(.035);

  // A square foot can land on a sliver of the circle. Carry the fracture
  // planes out to that contact instead of ending them at the chipped ridge.
  // A drop 1 mm inside one fragment can graze the higher neighbour by
  // under 0.1 mm. Refine only this edge, not the whole side wall.
  // At large world coordinates reserve extra room for float32 rounding.
  const error=extent>128 ? .000018 : .000032;
  const first=peak+2, span=2*Math.acos(1-error/radius);
  for(let i=0;i<n;i++) {
    const j=i*rows+rows-2,k=((i+1)%n)*rows+rows-2;
    const a=angle(i), arc=angle(i+1)-a, steps=Math.ceil(arc/span);
    for(let s=0;s<steps;s++) {
      const t=s/steps,x=Math.cos(a+arc*t),z=Math.sin(a+arc*t);
      const at=points.length/3, next=i===n-1 && s===steps-1 ? first : at+1;
      // Do not trace a continuous level outline. Let a few downward
      // cleaves cut through the highlighted planes along the perimeter.
      const cut=Math.max(0,Math.cos(4*(a+arc*t)-phase))**2;
      const y=T.MathUtils.lerp(points[3*j+1],points[3*k+1],t)*(1-cut)+cut*(h-relief);
      points.push(radius*x,y,radius*z);
      paint((weathered?.35:.59)+.26*Math.cos(arc*t+a+phase)-.14*cut);
      // Fan each half of the arc to its nearest pair of ridge vertices.
      const anchor=s<steps/2?j:k;
      index.push(anchor-1,at,next,at,anchor,next);
      if(s===Math.ceil(steps/2)-1) index.push(j-1,next,k-1,next,j,k);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(index);
}

/** A circle, never its bounding box. The last ring is tangent to the
 * complete collision disc (polygon excess < 3 mm); carve only below it. */
export function roundBoulder(radius:number,h:number,seed:number) {
  const r=new Rng(seed), phase=r.range(0,Math.PI*2);
  const sides=Math.max(32,Math.ceil(Math.PI/Math.acos(radius/(radius+.003))));
  const points:number[]=[], patina:number[]=[], index:number[]=[];
  const cap=radius/Math.cos(Math.PI/sides), cut=Math.min(.035,radius*.12);
  // Slant fractures across successive courses. Let one cheek bulge as
  // the other recedes, retaining a 4 cm radial contact budget including
  // chord error. Only the walkable ring is truly concentric.
  const rings=[0,.24,.45,.61,.72,.93,1];
  const lean=[-.9,-.25,.64,.93,.52,-.46,0];
  for(let row=0;row<rings.length;row++) for(let i=0;i<sides;i++) {
    const t=rings[row], a=i*2*Math.PI/sides;
    const vein=.5+.25*Math.cos(5*a+phase)+.25*Math.sin(a*11-phase);
    const y=h*(t+Math.sin(Math.PI*t)*(.068*Math.sin(3*a+phase)+.043*vein));
    const angle=a+lean[row]*.9/sides;
    const plate=(angle+phase+.62*t)*12/(2*Math.PI);
    const facet=Math.sin(Math.floor(plate)*47.31+phase);
    const seam=1-(plate-Math.floor(plate));
    const pinch=.14+.43*lean[row]*Math.cos(a+phase)+.19*facet+.34*Math.sin(5*a+phase-7*t)+seam**3;
    const d=t===1 ? cap : radius-cut*T.MathUtils.clamp(pinch,0,1);
    const x=Math.cos(angle)*d,z=Math.sin(angle)*d;
    points.push(x,y,z);
    patina.push((.64+.26*facet+.2*(vein-.5))*(1-seam**2),.5+x/(2*cap),.5+z/(2*cap));
    const j=row*sides+i,k=row*sides+(i+1)%sides;
    if(row) index.push(j-sides,j,k,j-sides,k,k-sides);
    if(t===1) index.push(j,sides*rings.length,k);
    if(!row) index.push(j,k,sides*rings.length+1);
  }
  points.push(0,h,0,0,0,0);patina.push(.51,.5,.5,.16,.5,.5);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(index);
}

/** Grove crossing: one rolled shoulder down to the stream, a cleaved
 * back and a pitched crown. Only the tread has to cover the collision disc. */
export function steppingStone(radius:number,h:number,seed:number) {
  // Alternate the long axis across the trail: avoid burying the swept
  // shoulder inside the next stone in the row.
  const random=new Rng(seed),phase=(seed%2)*Math.PI-.32+.74*Math.sin(seed*2.4);
  const n=16,cap=radius/Math.cos(Math.PI/n),xyz:number[]=[],patina:number[]=[],idx:number[]=[];
  const rows=8,peak=n*rows;
  // Change the amount of exposed apron as well as its azimuth. A narrow
  // stone has a scooped back; a broad one flares on both long ends.
  const broad=[.96,.04,.52,.28][seed%4],pitch=random.range(.018,.027);
  const crown=random.range(.009,.036),breaks=random.int(3,5);
  for(let i=0;i<n;i++) {
    const t=i*Math.PI*2/n,a=t+phase,x=Math.cos(a),z=Math.sin(a);
    const lean=Math.cos(t),fault=.5+.5*Math.cos(breaks*t+phase),chip=random.next();
    const cleft=chip>.78 ? .115 : .023*chip;
    const oval=2*lean*lean-1;
    const hip=.098*lean+.141*oval+.195*broad-.024+.067*fault-cleft;
    const apron=T.MathUtils.clamp(hip,-.146,.277);
    const knee=.093+.062*fault+.029*chip;
    const roll=.5+.5*Math.cos(t+.4*Math.sin(phase));
    // A polygon tangent to the full disc, not an inscribed bevel. The
    // tilted edge dips on the long side, well inside the 4 cm foot budget.
    const lip=cap+.022*chip*fault;
    const tilt=-pitch*lean,edge=h+tilt-.01*chip;
    // At 4 cm down the stone must still hug the walking radius; below
    // this line the apron can sweep out into the water or cut back sharply.
    const collar=T.MathUtils.clamp(.25*apron,-.024,.037);
    const levels=[0,h-.36,h-.24,h-knee,h-.04,edge,h+.82*tilt+.009*(fault-.5),h+.46*tilt+crown*.56];
    const radii=[radius*.94,radius+.91*apron,radius+apron,
      radius+T.MathUtils.lerp(collar,apron,(knee-.04)/.20)-.045*(1-roll)*chip,
      radius+collar,lip,radius*(.92-.29*roll-.075*chip),radius*(.39+.1*fault)];
    const pressure=[.12,.06,.14+.33*fault,.2+.5*fault-.16*chip,.13+.54*fault,
      .16+.59*fault,.81-.5*chip,.86+.14*fault];
    for(let j=0;j<rows;j++) {
      const at=i*rows+j,next=((i+1)%n)*rows+j;
      xyz.push(x*radii[j],levels[j],z*radii[j]);
      patina.push(pressure[j],.5+.5*x*radii[j]/cap,.5+.5*z*radii[j]/cap);
      if(j) idx.push(at-1,at,next-1,next-1,at,next);
      if(j===rows-1) idx.push(at,peak,next);
      if(!j) idx.push(at,next,peak+1);
    }
  }
  xyz.push(-radius*.13*Math.cos(phase),h+crown,-radius*.13*Math.sin(phase),0,0,0);
  patina.push(1,.5,.5,.12,.5,.5);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(idx);
}

/** A water-worn marker. The belly fixes the long diameter even when
 * the crown leans; the four rings stay inside a unit-diameter disc. */
export function roadRock(seed:number) {
  const r=new Rng(seed),breadth=r.range(.67,.96),lean=r.range(-.14,.14);
  const color=new T.Color(r.pick(['#e3d7be','#c5cbd0','#d9cfbc','#c5c1b6']));
  const xyz:number[]=[],rgb:number[]=[],index:number[]=[];
  const point=(x:number,y:number,z:number,v:number)=>{
    xyz.push(x,y,z);rgb.push(v*color.r,v*color.g,v*color.b);
  };
  for(let i=0;i<8;i++) {
    const angle=i*Math.PI/4+(i%4?r.range(-.13,.13):0);
    const radius=i%4?r.range(.43,.5):.5,x=radius*Math.cos(angle),z=radius*breadth*Math.sin(angle);
    const tilt=.17*x+lean*z;
    point(.77*x,-.42,.77*z,.035);
    point(x,.15+tilt,z,.075);
    point(.89*x,.55+tilt+r.range(-.08,.08),.89*z,r.range(.29,.56));
    point(.55*x+lean,.85+tilt,.55*z,r.range(.73,1.08));
    const a=i*4,b=(i+1)%8*4;
    for(let j=0;j<3;j++) index.push(a+j,a+j+1,b+j,b+j,a+j+1,b+j+1);
    index.push(a+3,32,b+3,a,b,33);
  }
  point(lean,1,0,1.11);point(0,-.48,0,.035);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  return g.setIndex(index);
}

/** A cleaved wall. Both the scar and its outer splinters are load-bearing:
 * split the entire surface into facets rather than shaving the kick plane or
 * laying a second, z-fighting contact box behind the fractured edge. */
export function cutRock(w:number,h:number,d:number,seed:number) {
  const r=new Rng(seed), xyz:number[]=[], patina:number[]=[], index:number[]=[];
  const add=(x:number,y:number,z:number,pressure:number,split:number,crest:number)=>{
    xyz.push(x,y,z); patina.push(pressure,split,crest);
  };
  const rows=8;
  for(let side=0;side<4;side++) {
    const span=side%2 ? d : w, sign=side<2 ? 1 : -1;
    const n=Math.max(2,Math.min(12,Math.ceil(span/r.range(.95,1.86))));
    const shear=r.range(-.62,.62);
    for(let i=0;i<n;i++) {
      const cut=r.range(.11,.79), value=r.range(.27,.87), mid=r.range(.25,.77);
      // Each inclined flake has a dark fault, a shoulder and a broken lip.
      // The two halves of each corner meet on the same vertical arris.
      for(const f of [0,r.range(.04,.21),mid,r.range(.82,.96)]) {
        const u=2*(i+f)/n-1, corner=i===0 && f===0;
        const depth=Math.min(.27*h,cut*r.range(.35,2.1));
        const inset=corner ? r.range(.48,.65) : r.range(.63,.98);
        const edge=r.range(.16,.9), cleft=f===0 ? r.range(.61,1) : 0;
        // A painted ridge can fall down the face or retreat across the
        // cap. Never trace the contact corner as a continuous dark line.
        const crest=[0,0,0,.09,.14+.41*edge,.04+.95*edge,.72+.21*edge,1];
        const rise=[0,h*.27,h*.61,h-depth,h-depth*.23,h,h,h];
        const tone=corner ? [.12,.22,.69,.08,.34,.22,.12,.79] :
          [.16,.5,.53,value,r.range(.11,.72),edge,r.range(.11,.58),r.range(.53,.9)];
        for(let j=0;j<rows;j++) {
          // Keep the order along each height band. Pair the two sides of
          // the joint with different cuts on top, not a regular sawtooth.
          const a=sign*(u+shear*Math.max(0,1-rise[j]/(h*.61))*(1-Math.abs(u)));
          const scale=j===7 ? inset*.85 : j===6 ? inset : 1;
          const x=side%2 ? sign : a, z=side%2 ? a : -sign;
          const fault=corner ? 0 : j===7 ? .12 : j===1 || j===2 ? .28 : 1;
          add(x*w*.5*scale,rise[j],z*d*.5*scale,tone[j],cleft*fault,crest[j]);
        }
      }
    }
  }
  const count=xyz.length/3;
  add(0,0,0,.25,0,0); add(0,h,0,.53,0,1);
  for(let i=0;i<count;i+=rows) {
    const k=(i+rows)%count;
    for(let j=1;j<rows;j++) index.push(i+j-1,i+j,k+j-1,k+j-1,i+j,k+j);
    index.push(i,k,count,i+rows-1,count+1,k+rows-1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(index);
}

/** Loose stones can tilt freely. On a landing only the *colour* of the
 * fracture continues across the floor: no overlapping faces at feet height. */
export function boulder(w: number, h: number, d: number, seed: number, shape: 'landing' | 'loose') {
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
      // Curl the arris into the stone under the skyline. Leave a narrow
      // projecting cheek either side, so even a ray along the collision
      // face still finds stone within 4 cm. Never recess the landing.
      const slant = lean * [1,.78,.55,.26,.12,0][row];
      const chip=Math.min(.014,w*.03,d*.03)*[.49,1,.83,.41,.19,0][row];
      const next=rim[(j+1)%n], prev=rim[(j+n-1)%n];
      const corner=row<5 && Math.abs(x*z)===1;
      const cheek=row<5 && (Math.abs(next.x*next.z)===1 || Math.abs(prev.x*prev.z)===1);
      // Pin the two adjacent samples within 55 mm of the corner even
      // on long cliff spans and heavily skewed plates.
      const axis=(a:number,half:number)=>{
        const u=a+slant*(1-Math.abs(a));
        if(corner) return a*(half-chip);
        if(!cheek) return u*(half+offset);
        return Math.abs(a)===1 ? a*(half+.036) : Math.sign(a)*Math.max(Math.abs(u)*half,half-.055);
      };
      const px=axis(x,w*.5), pz=axis(z,d*.5);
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
