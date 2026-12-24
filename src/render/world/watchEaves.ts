import * as T from 'three';
import { WATCH as W } from '../../world/journey/watchTower';

type Point = [number,number,number];
type Brush = (colour:string, light:number, a:Point, b:Point, c:Point, d?:Point)=>void;
type Frame = (x:number,y:number,z:number)=>Point;
const rad=Math.PI/180;
const pine='#5f3024', red='#963c23', soot='#302423', brass='#c99349';

/** Small hipped canopy across the two stone cheeks of the lookout. Nothing
 * stands on the walk or its approach. The two lower windows are glazed blind
 * recesses in the outer stair wall, never a way through the tower. */
export function watchEaves(at:Frame,paint:Brush,Y:number) {
  const high=Y+W.floor.top, a=(W.wall.from+W.wall.to-360)*rad/2;
  const bearing=W.wall.at*Math.cos(a-W.wall.from*rad);
  const across=W.wall.at*Math.sin(W.wall.from*rad-a);
  const eave=high+W.wall.over+.81;
  const p:Frame=(x,y,z)=>at(a+Math.atan2(x,z+bearing),eave+y,Math.hypot(x,z+bearing));
  function beam(c:string,x:number,y:number,z:number,w:number,h:number,d:number) {
    const row=(v:number)=>[p(x-w,v,z+d),p(x+w,v,z+d),p(x+w,v,z-d),p(x-w,v,z-d)];
    const b=row(y-h),t=row(y+h);
    for(let i=0;i<4;i++) paint(c,i%2?.72:1,b[i],b[(i+1)%4],t[(i+1)%4],t[i]);
    paint(c,1.22,t[0],t[1],t[2],t[3]);
    paint(c,.53,b[3],b[2],b[1],b[0]);
  }
  for(const sign of [-1,1]) {
    const x=sign*across;
    beam(soot,x,-.91,0,.24,.29,.24);
    beam(red,x,-.57,0,.17,.32,.17);
    beam(pine,x,-.35,0,.24,.11,.65);
    beam(red,x,-.21,0,.47,.08,.24);
    beam(brass,x,-.35,.666,.16,.072,.025);
  }
  beam(pine,0,-.125,0,across+.6,.13,.22);
  const tiles=['#39404a','#414a54','#424852','#313b48','#353e4b'];
  // Each ray from eave to ridge describes a bowed rake. Shared hip points
  // join the four slopes. A folded bead catches light on every tile roll.
  const corners=[[-3.82,2.05],[3.82,2.05],[3.82,-2.05],[-3.82,-2.05]];
  for(let i=0;i<4;i++) {
    const [x,z]=corners[i],[X,Z]=corners[(i+1)%4], n=i%2?20:36;
    const tile=(u:number,t:number,h=0)=>{
      const k=x+(X-x)*u,l=z+(Z-z)*u;
      return p(k*(1-.58*t),1.39*t*t+.18*t+.57*(2*u-1)**4*(1-t)**3+h,l*(1-t));
    };
    for(let j=0;j<n;j++) {
      const u=j/n,v=(j+1)/n,m=(u+v)/2;
      const c=tiles[(i*7+j*3)%tiles.length];
      for(let k=0;k<4;k++) {
        const t=k/4,b=(k+1)/4;
        const edge=(s:number,l:number)=>tile(s,l,s===m?.068*(1-l):0);
        for(const [lo,hi,light] of [[u,m,1.32],[m,v,.82]]) {
          if(i%2 && k===3) paint(c,light,edge(lo,t),edge(hi,t),edge(hi,b));
          else paint(c,light,edge(lo,t),edge(hi,t),edge(hi,b),edge(lo,b));
        }
        if(i%2 && k===3) paint(soot,1,tile(u,b,-.16),tile(v,t,-.16),tile(u,t,-.16));
        else paint(pine,.72,tile(u,b,-.16),tile(v,b,-.16),tile(v,t,-.16),tile(u,t,-.16));
      }
      paint(soot,1,tile(u,0,-.16),tile(v,0,-.16),tile(v,0),tile(u,0));
      paint('#65717d',1,tile(u,0),tile(v,0),tile(m,0,.068));
      paint(j%6===0?brass:red,.92,tile(u,0,-.235),tile(v,0,-.235),tile(v,0,-.16),tile(u,0,-.16));
    }
  }
  beam('#282b34',0,1.61,0,2.02,.125,.145);
  for(const s of [-1,1]) {
    beam(soot,s*1.93,1.75,0,.118,.136,.155);
    beam(brass,s*1.93,1.8,0,.065,.066,.162);
  }

  // Amber is carried in the same wall bucket with its lamp finish. The
  // glazing is inset behind dark jambs, an iron grille and a chipped sill.
  const xyz:number[]=[],rgb:number[]=[],tint=new T.Color();
  for(const angle of [-82,-39]) {
    const face:Frame=(u,v,d)=>at(angle*rad+u/W.landingWall.at,Y+2.85+v,W.landingWall.at+W.landingWall.r+d);
    function pane(c:string,l:number,r:number,b:number,t:number,d:number,lit=false) {
      const A=face(l,b,d),B=face(r,b,d),C=face(r,t,d),D=face(l,t,d);
      if(lit) {
        xyz.push(...A,...B,...C,...A,...C,...D);
        tint.set(c);
        for(let i=0;i<6;i++) rgb.push(tint.r,tint.g,tint.b);
      } else paint(c,1,A,B,C,D);
    }
    pane(soot,-.49,.49,-.64,.67,.066);
    pane('#ff9422',-.36,.36,-.53,.56,.08,true);
    pane('#ffde75',-.29,.29,-.38,.49,.095,true);
    for(const x of [-.13,.13]) pane(soot,x-.023,x+.023,-.55,.57,.12);
    pane(soot,-.38,.38,.23,.29,.124);
    for(const s of [-1,1]) {
      const b=s<0?-.76:.65,t=s<0?-.63:.84;
      paint('#b1a487',1,face(-.66,b,.18),face(.66,b,.18),face(.66,t,.18),face(-.66,t,.18));
      paint('#716657',1,face(-.66,t,.18),face(.66,t,.18),face(.66,t,-.08),face(-.66,t,-.08));
      paint('#433d39',1,face(-.66,b,-.08),face(.66,b,-.08),face(.66,b,.18),face(-.66,b,.18));
      const x=s*.66;
      paint('#857967',1,face(x,b,.05+s*.13),face(x,b,.05-s*.13),face(x,t,.05-s*.13),face(x,t,.05+s*.13));
      const l=s<0?-.59:.48,r=s<0?-.48:.59;
      paint('#68615b',1,face(l,-.64,.015+s*.055),face(r,-.64,.015-s*.055),face(r,.65,.015-s*.055),face(l,.65,.015+s*.055));
    }
  }
  const glass=new T.BufferGeometry();
  glass.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  glass.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  return glass;
}
