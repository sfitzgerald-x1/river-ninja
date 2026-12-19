import * as T from 'three';
import { Rng } from '../../core/math';

const ink='#242431', tile='#3f5066', red='#b32f22', brass='#dfa044';
type Point=[number,number,number];

// Face-local masonry and inlays. Each patch replaces its part of the face;
// there is no backing sheet fighting the pigment or trim across a kick lane.
class Panels {
  private xyz:number[]=[];
  private indices:number[]=[];
  private rgb:number[]=[];
  private color=new T.Color();
  face=0;
  point(u:number,y:number,z:number):Point {
    switch(this.face) {
      case 1: return [z,y,-u];
      case 2: return [-u,y,-z];
      case 3: return [-z,y,u];
      default: return [u,y,z];
    }
  }
  quad(c:string,a:Point,b:Point,d:Point,e:Point) {
    const i=this.xyz.length/3;
    this.xyz.push(...a,...b,...d,...e);
    this.indices.push(i,i+1,i+2,i,i+2,i+3);
    const {r,g,b:blue}=this.color.set(c);
    for(let j=0;j<4;j++) this.rgb.push(r,g,blue);
  }
  lid(c:string,w:number,d:number,y:number,down=false) {
    const x=w/2,z=down?-d/2:d/2;
    this.quad(c,[-x,y,z],[x,y,z],[x,y,-z],[-x,y,-z]);
  }
  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('patina',new T.Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.indices);
    return g;
  }
}

/** Full six-face coverage, including end returns. Caps and the lantern's
 * grille are inlaid, not boxes projecting into paths or above the deck. */
export function palacePanel(w:number,h:number,d:number,kind:'shrine'|'palace'|'lantern') {
  const mesh=new Panels(), blue=kind==='shrine', lamp=kind==='lantern';
  const timber=blue?'#293849':red, plaster=blue?'#687e93':'#faf0d6';
  const cap=lamp ? .27 : .76, foot=lamp?h-3.32:Math.min(h*.33,5.6);
  for(let f=0;f<4;f++) {
    mesh.face=f;
    const width=f%2?d:w, z=(f%2?w:d)*.5;
    const row=(y0:number,y1:number,c:string,n=1,bar=ink,b=.025)=>{
      const pitch=width/n, edge=Math.min(b,pitch*.3)/2;
      const band=(x:number,r:number,color:string)=>mesh.quad(color,
        mesh.point(x,y0,z),mesh.point(r,y0,z),mesh.point(r,y1,z),mesh.point(x,y1,z));
      for(let i=0;i<n;i++) {
        const x=i*pitch-width/2;
        band(x,x+edge,bar); band(x+edge,x+pitch-edge,c); band(x+pitch-edge,x+pitch,bar);
      }
    };
    const n=Math.ceil(width/4.7);
    row(0,foot,'#505c68',Math.ceil(width/1.12));
    row(foot,foot+.19,ink);
    if(lamp) {
      row(foot+.19,foot+.32,brass);
      row(foot+.32,h-1.96,timber,3,'#64242a',.085);
      row(h-1.96,h-1.81,ink);
      row(h-1.81,h-.77,'#ffc67e',Math.ceil(width/.265),ink,.072);
      row(h-.77,h-.53,ink);
      row(h-.53,h-cap,red);
    } else {
      row(foot+.19,h-1.27,plaster,n,timber,.24);
      row(h-1.27,h-1.04,ink);
      row(h-1.04,h-cap,blue?'#435974':'#7b2321',Math.ceil(width/.64),ink,.11);
    }
    row(h-cap,h-cap+.062,blue?'#90a6b6':brass);
    if(lamp) row(h-cap+.062,h,tile,Math.ceil(width/.35),ink,.048);
    else {
      // Glazed tile ends and ridge flashing, inlaid flush with the seam so
      // even the short returns at butt joints stay inside the ward.
      const tiles=Math.ceil(width/.44), pitch=width/tiles;
      row(h-.698,h-.54,ink);
      for(let k=0;k<tiles;k++) {
        const x=k*pitch-width*.5;
        for(let j=0;j<4;j++) {
          const u=j*.25, v=u+.25;
          const pt=(t:number,y:number)=>mesh.point(x+pitch*t,h+y,z);
          const roll=(t:number)=>-.45+.19*Math.sin(t*Math.PI);
          mesh.quad(j<2?'#78899d':'#485a71',pt(u,-.54),pt(v,-.54),pt(v,roll(v)),pt(u,roll(u)));
          mesh.quad(ink,pt(u,roll(u)),pt(v,roll(v)),pt(v,-.21),pt(u,-.21));
        }
      }
      row(h-.21,h,tile,tiles,ink,.044);
    }
  }
  mesh.lid(ink,w,d,0,true);mesh.lid(lamp?'#b4a694':tile,w,d,h);
  return mesh.geometry();
}

/** Splayed ishigaki skirt. Use the same corner slope on adjacent faces.
 * The joints have dark, chamfered arrises; no missing mortar at the seams. */
export function castleStone(w:number,h:number,d:number,rng:Rng) {
  const m=new Panels(), rows=Math.ceil(h/.78), flare=.092;
  const shades=['#747780','#82827d','#757979','#666e79','#59646e','#848882'];
  for(let f=0;f<4;f++) {
    m.face=f;
    const width=f%2?d:w,z=(f%2?w:d)/2;
    const at=(u:number,y:number,p=0)=>{
      const offset=flare*(1-y/h);
      return m.point(u*(width/2+offset),y,z+offset+p);
    };
    for(let j=0;j<rows;j++) {
      const a=h*j/rows,b=h*(j+1)/rows, n=j%2?4:3;
      let l=-1;
      for(let i=1;i<=n;i++) {
        const r=i===n?1:2*i/n-1+rng.range(-.11,.11),p=rng.range(.008,.027);
        const v=[at(l,a),at(r,a),at(r,b),at(l,b)];
        const s=[at(l+.025,a+.039,p),at(r-.023,a+.03,p),at(r-.031,b-.04,p),at(l+.031,b-.03,p)];
        const stone=j<4?rng.pick(['#596143','#70744a','#474e39','#4c554a']):rng.pick(shades);
        m.quad(stone,s[0],s[1],s[2],s[3]);
        for(let k=0;k<4;k++)m.quad(k===2?'#929591':'#383e49',v[k],v[(k+1)%4],s[(k+1)%4],s[k]);
        l=r;
      }
    }
  }
  m.lid(ink,w+2*flare,d+2*flare,0,true); m.lid(tile,w,d,h);
  return m.geometry();
}

/** Sweep from the outboard drip edge up to the full collision rectangle,
 * not to a point inside it. The flat central cap owns every landing ray. */
export function palaceEaves(w:number,d:number,rise:number,reach:number) {
  const m=new Panels();
  for(let f=0;f<4;f++) {
    m.face=f;
    const x=(f%2?d:w)/2,z=(f%2?w:d)/2, n=Math.ceil((x+reach)*6);
    const edge=(u:number,v:number,dy=0)=>{
      const r=reach*(1-v),y=rise*(v*(.26+.74*v)+.53*u**4*(1-v)**2);
      return m.point(u*(x+r),y+dy,z+r);
    };
    for(let i=0;i<n;i++) {
      const a=2*i/n-1,b=2*(i+1)/n-1;
      for(let j=0;j<5;j++) {
        const v=j/5,u=(j+1)/5;
        m.quad(tile,edge(a,v),edge(b,v),edge(b,u),edge(a,u));
        m.quad(ink,edge(b,v,-.19),edge(a,v,-.19),edge(a,u,-.19),edge(b,u,-.19));
        // Stop the rolled seam one course before the ridge: tapering it to
        // zero on the shared upper edge would lay a triangle on the hip.
        if(j===4)continue;
        const t=(a+b)/2, k=(b-a)*.16;
        m.quad('#64788c',edge(t-k,v),edge(t,v,.063*(1-v)),edge(t,u,.063*(1-u)),edge(t-k,u));
        m.quad('#1b2836',edge(t,v,.063*(1-v)),edge(t+k,v),edge(t+k,u),edge(t,u,.063*(1-u)));
      }
      for(const [c,low,high] of [['#131622',-.19,-.075],[brass,-.075,-.041],[tile,-.041,0]] as const)
        m.quad(c,edge(a,0,low),edge(b,0,low),edge(b,0,high),edge(a,0,high));
    }
  }
  return m.geometry();
}
