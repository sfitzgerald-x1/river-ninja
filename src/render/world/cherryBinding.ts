import * as T from 'three';
import { Rng } from '../../core/math';
import { branchBrush } from './sprig';

type Point = [number,number,number];
type Knot = [number,number,number,number]; // centre and radius
const turn=2*Math.PI;
const bark='#301d29', auburn='#4b2831', gilt='#ffbe58';

/** Relief in the door's own frame: u across the face, v up and z toward the
 * courtyard. Keeping the carving on its own leaf matters even on reset. */
class Brush {
  readonly rng:Rng;
  private positions:number[]=[];
  private rgb:number[]=[];
  private indices:number[]=[];
  private tint=new T.Color();
  constructor(seed:number) { this.rng=new Rng(seed); }
  face(color:string,points:Point[],light=1) {
    const start=this.positions.length/3;
    const {r,g,b}=this.tint.set(color);
    for(const p of points) {
      this.positions.push(...p);
      this.rgb.push(light*r,light*g,light*b);
    }
    for(let j=2;j<points.length;j++) this.indices.push(start,start+j-1,start+j);
  }
  /** A fluted, tapering stem. The sections turn with the centreline. */
  limb(knots:Knot[],depth:number,n=6,leader?:number) {
    const curve=new T.CatmullRomCurve3(knots.map(([x,y,z])=>new T.Vector3(x,y,z)));
    const path=curve.getPoints((knots.length-1)*3).map(({x,y,z},i):Knot=>{
      const j=Math.floor(i/3),r=knots[j][3];
      return [x,y,z,T.MathUtils.lerp(r,knots[j+1]?.[3]??r,(i%3)/3)];
    });
    let before:Point[]=[];
    for(let j=0;j<path.length;j++) {
      const [x,y,z,r]=path[j],a=path[Math.max(0,j-1)],b=path[Math.min(path.length-1,j+1)];
      const angle=Math.atan2(b[1]-a[1],b[0]-a[0]);
      const ring=Array.from({length:n},(_,i):Point=>{
        const t=i*turn/n+j*.077,s=r*Math.cos(t);
        return [x-s*Math.sin(angle),y+s*Math.cos(angle),z+r*depth*Math.sin(t)];
      });
      if(j) for(let i=0;i<n;i++) {
        const k=(i+1)%n;
        this.face(i%6===1?'#744736':i%3?'#221a23':auburn,[before[i],before[k],ring[k],ring[i]],this.rng.range(.82,1.09));
      }
      before=ring;
    }
    if(leader) {
      // Continue the last flutes into the upper, inward blossom spray.
      // Leave the binding roots and every subsequent brush seed alone.
      for(const [x,y,z,r] of [[.04,4.65,.11,.49],[.14,4.83,.27,.31],[.19,5,.43,.177]]) {
        const ring=before.map((_,i):Point=>{
          const t=i*turn/n+(path.length-1)*.077+.16*(y-4.5),w=r*(1+.044*Math.cos(i*2.6));
          return [x*leader-w*Math.cos(t),y,z+w*Math.sin(t)];
        });
        for(let i=0;i<n;i++) {
          const k=(i+1)%n;
          this.face(i%6===1?'#744736':i%3?'#221a23':auburn,[before[i],before[k],ring[k],ring[i]],.94+.1*Math.sin(i+y));
        }
        before=ring;
      }
      // Split the last 17 flutes along a chord between 0 and 9. Two
      // slender shoots turn apart under the petals, even from the wall.
      const shoot=(start:number,count:number,knots:Knot[])=>{
        let base=Array.from({length:count},(_,i)=>before[(start+i)%n]);
        for(const [x,y,z,r] of knots) {
          const rim=base.map((_,i):Point=>{
            const t=(start===0 ? -.5 : .5)*Math.PI+turn*(i+.5)/count;
            return [leader*x+r*Math.sin(t),y,z+r*Math.cos(t)];
          });
          for(let i=0;i<count;i++) {
            const k=(i+1)%count;
            this.face(i%3?'#221a23':auburn,[base[i],base[k],rim[k],rim[i]]);
          }
          base=rim;
        }
        this.face(bark,base);
      };
      const outer:Knot[]=[[.36,5.13,.54,.085],[.58,5.22,.69,.051],[.81,5.43,.73,.012]];
      const inner:Knot[]=[[.02,5.13,.49,.077],[-.19,5.38,.56,.04],[-.49,5.49,.65,.008]];
      shoot(0,10,leader>0?outer:inner);
      shoot(9,9,leader>0?inner:outer);
      return;
    }
    this.face(bark,before);
  }
  geometry() {
    return new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(this.positions,3))
      .setAttribute('patina',new T.Float32BufferAttribute(this.rgb,3)).setIndex(this.indices);
  }
}

/** A spreading fan in brass wire with a red-crowned crane in flight.
 * All the paint lies behind the face of the shutter's iron edging. */
export function craneFan() {
  const b=new Brush(85),rib='#e6a047';
  const p=(a:number,r:number,d:number):Point=>[r*Math.sin(a),r*Math.cos(a)-1.08,d];
  for(let j=-9;j<9;j++) {
    const a=j*.124,v=a+.124;
    for(const [r,s,c] of [[.29,.39,rib],[.39,1.53,'#511d24'],[1.53,2.025,'#a33723'],[2.025,2.1,gilt]] as const)
      b.face(c,[p(a,r,0),p(v,r,0),p(v,s,0),p(a,s,0)],j%2?.8:1);
    b.face(rib,[p(a,.18,.004),p(a+.014,.18,.004),p(a+.014,2.05,.004),p(a,2.05,.004)]);
  }
  const paint=(color:string,z:number,points:number[][])=>{
    // Mirroring a wing reverses its winding. Keep the painted faces out.
    const area=T.ShapeUtils.area(points.map(([x,y])=>new T.Vector2(x,y)));
    if(area<0) points.reverse();
    b.face(color,points.map(([x,y])=>[x,y,z]));
  };
  // Feather tips fold back to the body; alternating ivory washes keep
  // the silhouette clear when the whole fan is only thirty pixels wide.
  for(const side of [-1,1]) {
    for(let i=0;i<7;i++) {
      const t=i/7;
      const feather=(u:number):[number,number]=>[side*(1.64-u*1.1),.06+u*.61];
      const [x,y]=feather(t),[u,v]=feather(t+.19);
      paint(i%2?'#ffefc3':'#efc37d',.009+i*.001,[[0,-.41],[x,y],[u*.7,v-.02],[u*.48,v*.92]]);
    }
    paint('#fff2cb',.018,[[0,-.6],[side*.79,.035],[side*.31,.094],[0,-.09]]);
  }
  paint('#fff2cb',.022,[[-.13,-.37],[.08,-.46],[.101,.44],[-.015,.54]]);
  paint('#fff1c5',.025,[[-.01,.42],[.14,.38],[.33,.54],[.19,.65],[.046,.59]]);
  paint('#ff5224',.029,[[.055,.59],[.25,.56],[.21,.68],[.111,.69]]);
  paint('#211b23',.03,[[.23,.54],[.73,.43],[.24,.45]]);
  paint('#211b23',.03,[[.125,.51],[.156,.548],[.184,.515],[.153,.483]]);
  return b.geometry();
}

/** Clip each petal at the meeting stile, including the notch in the split
 * top petal. No triangle bridges the seam when the two hinges turn. */
export function cherryBinding(side:number) {
  const b=new Brush(side+56),cy=1.96;
  const p=(t:number,r:number,z:number):Point=>[Math.cos(t)*r,cy+Math.sin(t)*r,z];
  function relief(color:string,path:Point[]) {
    const pts:Point[]=[];
    for(let i=0;i<path.length;i++) {
      const [x,y,z]=path[i],[X,Y]=path[(i+1)%path.length];
      if(side*x>=.006) pts.push([x,y,z]);
      if((side*x>=.006)!==(side*X>=.006)) pts.push([side*.006,y+(Y-y)*(side*.006-x)/(X-x),z]);
    }
    if(pts.length>=3) b.face(color,pts);
  }
  const n=36;
  for(let i=0;i<n;i++) {
    const t=i*turn/n,v=(i+1)*turn/n;
    if(side*Math.cos((v+t)/2)<0) continue;
    for(const [r,l,color] of [[.94,.91,gilt],[.91,.846,bark],[.846,.83,'#cf8236'],[.83,0,'#401d22']] as const)
      relief(color,[p(t,l,.098),p(t,r,.098),p(v,r,.098),p(v,l,.098)]);
    const [x,y]=p(t+.5*turn/n,.88,.1);
    relief('#ffe295',[[x-.017,y,.102],[x,y-.021,.102],[x+.017,y,.102],[x,y+.021,.102]]);
  }
  for(let i=0;i<5;i++) {
    const angle=Math.PI/2+i*turn/5;
    const q=(x:number,y:number):Point=>[x*Math.cos(angle)-y*Math.sin(angle),cy+x*Math.sin(angle)+y*Math.cos(angle),.108];
    for(const sign of [-1,1]) {
      const v=[[.069,0],[.28,.144],[.48,.192],[.626,.157],[.716,.048],[.644,0],[.42,0],[.24,.028]];
      const shape=v.map(([x,y])=>q(x,y*sign));
      if(sign>0) shape.reverse();
      relief(sign===1?'#ffbb55':'#ec923b',shape);
    }
  }
  const root=(path:number[][])=>b.limb(path.map(([x,y,r]):Knot=>[x*side,y,.097,r]),.25);
  root([[2.99,.18,.145],[2.58,.42,.15],[2.12,.51,.105],[1.7,.87,.067],[1.54,1.43,.044],[1.2,1.8,.007]]);
  root([[2.98,.67,.12],[2.34,.62,.091],[1.93,.74,.042],[1.51,.75,.03],[1.03,1.17,.006]]);
  root([[2.99,3.64,.154],[2.61,3.49,.1],[2.29,3.61,.074],[1.71,3.53,.06],[1.45,3.28,.04],[.91,3.08,.006]]);
  root([[2.98,3.44,.097],[2.55,3.37,.081],[2.25,2.82,.037],[1.8,2.56,.02],[1.43,2.1,.007]]);
  root([[2.98,1.1,.088],[2.67,1.33,.058],[2.45,1.93,.029],[2.02,2.18,.007]]);
  root([[2.94,.31,.064],[2.22,.39,.05],[1.58,.66,.041],[1.37,.99,.017],[1.44,1.57,.005]]);
  root([[2.86,3.59,.046],[2.46,3.37,.035],[2.03,3.46,.024],[1.64,3.29,.018],[1.23,3.23,.004]]);
  root([[2.99,3.24,.052],[2.62,3.15,.038],[2.08,2.54,.028],[1.76,2.61,.007]]);
  // Two long binding roots taper against the brass edge. Keep their
  // relief in front of the iron straps even on a partially open door.
  root([[2.96,2.66,.13],[2.54,2.44,.122],[2.17,2.52,.11],[1.62,2.27,.084],[1.34,2.28,.063],[.98,2.09,.031],[.91,1.94,.009]]);
  root([[2.96,.61,.144],[2.53,.82,.13],[2.05,.93,.102],[1.71,1.34,.085],[1.25,1.43,.054],[.95,1.74,.03],[.82,1.51,.008]]);
  root([[2.35,3.41,.076],[1.75,2.98,.064],[1.37,2.95,.043],[1.11,2.65,.025],[.73,2.56,.008]]);
  root([[2.93,.49,.079],[2.56,.34,.066],[2.16,.39,.046],[1.77,.49,.027],[1.43,.41,.004]]);
  root([[2.95,3.4,.083],[2.44,3.28,.062],[2.19,2.95,.044],[2.43,2.49,.025],[2.21,2.04,.006]]);
  return b.geometry();
}

/** The two fixed cherries flank the opening. Inward shoots end at the
 * hinges; the canopy grows forward, never over the berserker's landing. */
export function springCherry(side:number) {
  const b=new Brush(side+328);
  const limb=(v:Knot[],n=7,leader?:number)=>b.limb(v.map(([x,y,z,r])=>[side*x,y,z,r]),1,n,leader);
  limb([[0,-.05,0,.8],[.04,.58,0,.71],[-.13,1.42,.04,.62],[.14,2.3,.05,.64],[-.09,3.1,0,.59],[0,3.8,-.09,.67],[0,4.5,0,.605]],17,side);
  // Twisted ridges run off the foot into the earth; narrow shoots braid
  // around the bole. Ground toes flatten before they leave the trunk.
  for(let i=0;i<13;i++) {
    const a=i*turn/13,out=b.rng.range(.88,1.31);
    const q=(t:number,y:number,r:number,w:number):Knot=>[r*Math.sin(t),y,r*Math.cos(t),w];
    limb([q(a,-.054,out,.025),q(a+.12,.046,.82,.092),q(a+.34,.51,.65,.154),q(a+.76,1.23,.58,.136),
      q(a+.48,1.99,.617,.119),q(a-.43,2.76,.574,.115),q(a-.73,3.48,.606,.076),q(a-.24,4.4,.55,.024)],5);
  }
  for(const k of [-1,1]) {
    limb([[0,1.3,.32,.34],[k*.39,.61,.29,.33],[k*.66,.24,.28,.17],[k*.81,.05,.23,.062]]);
    limb([[0,2.6,.4,.31],[k*.42,3.6,.32,.28],[k*.52,4.35,.41,.23],[k*1.23,5,.52,.15],[k*2.12,k<0?5.95:5.45,.69,.05],[k*3.26,k<0?6.17:5.76,.73,.013]]);
    for(let i=0;i<5;i++) {
      const x=k*(.6+i*.58),y=4.56+Math.sin(i*.7)*.91+(k<0?i*.23:0),z=.39+b.rng.range(0,.59);
      limb([[x*.7,y-.36,.52,.083],[x,y,z,.04],[x+k*.32,y+.46,z+.15,.008]],4);
      if(i===2) limb([[x,y,z,.085],[x+k*.56,y+.83,z+.34,.06],[x+k*.74,y+1.54,z+.3,.014]]);
    }
  }
  // Weave the toes through one another and taper into the turf, rather
  // than stopping the lower binding in a line parallel to the sill.
  for(let j=0;j<6;j++) {
    const x=b.rng.range(.72,1.94),z=b.rng.range(-.41,.44),k=j%3?-1:1;
    limb([[0,1.32,.38,.183],[k*.51,.58,.32,.151],[k*.74,.12,.19+z,.096],
      [k*x*.75,.035,z,.067],[k*x,-.043,z-.19,.018]],5);
  }
  limb([[-.36,2.9,.36,.137],[-.92,3.18,.11,.082],[-1.51,3.42,-.49,.029],[-2.18,3.68,-.52,.008]]);
  limb([[-.33,.42,.21,.183],[-.94,.64,-.32,.081],[-1.22,1.07,-.61,.041],[-1.77,1.26,-.58,.007]]);
  limb([[-2.64,3.54,-.79,.074],[-2.39,3.14,-.74,.035],[-2.6,2.64,-.66,.009]]);
  for(const h of [.24,3.58]) {
    const s=h>2?-1:1;
    for(let j=0;j<5;j++) {
      const t=j/4,v=.24-.125*t;
      limb([[.34,h+s*(1.14+t),.06,v],[.04-t*.21,h+s*(.81+t),.49,v],[-.58,h+s*(.3+.6*t),.39-t*.12,v*.78],
        [-.98,h+s*(.09+t*.31+.27*Math.sin(8*t)), -.37,v*.65],[-1.41,h+s*(.06+.52*t+.23*Math.sin(12*t+side)),-.78,v*.64],
        [-2,h+s*(.11+.26*t+.27*Math.sin(8*t+side)),-.81,v*.49],[-2.44,h+s*(.05+.41*t+.16*Math.sin(12*t)),-.8,v*.41],[-2.7,h+s*.43*t,-.806,v*.43]],6);
    }
  }
  return b.geometry();
}

/** Same broken stamps, light gradient, material and atlas as the garden
 * cherries. Keep low sprays to the sides and forward of the leap ledge. */
export function bindingSprays(side:number) {
  const brush=branchBrush(834+side,true),r=brush.rng;
  const cloud=(x:number,y:number,z:number,w:number,n:number)=>
    brush.tuft(new T.Vector3(x*side,y,z).multiplyScalar(.1),r.range(0,turn),w*.1,n,.83,true);
  for(const k of [-1,1]) {
    for(let i=0;i<6;i++) {
      const x=k*(.47+i*.56),y=4.57+Math.sin(i*.67)*.87+(k<0?i*.24:0);
      cloud(x,y+.31,.77,.92,115);
      cloud(x,y+1.29,1.14,1.22,137);
      cloud(x+.19,y+.16,1.52,.61,51);
    }
    cloud(k*1.49,3.52,.32,.59,68);
    cloud(k*1.65,3.67,.31,.38,45);
  }
  // Low sprays belong to rooted boughs, not to the swinging wood. Keep
  // them outside the opening, well forward of the wall and below the ledge.
  cloud(-1.29,1.17,-.53,.37,77);
  cloud(-1.71,1.31,-.55,.28,55);
  cloud(-2.36,2.94,-.59,.34,69);
  cloud(-2.44,2.68,-.6,.31,56);
  cloud(-1.93,3.71,-.49,.45,60);
  const {branch,leaf}=brush.finish();
  branch.dispose();
  leaf.scale(10,10,10).rotateY(-Math.PI/2);
  // Turn the tips out before they meet the gate face; never trim the
  // silhouette by slicing the stamps where the berserker stands.
  const p=leaf.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i);
    if(x>.62) p.setX(i,.62+.24*Math.tanh((x-.62)/.24));
  }
  leaf.computeBoundingBox();
  return leaf;
}
