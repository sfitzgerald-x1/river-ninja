import * as T from 'three';
import { Rng } from '../../core/math';

export type Point = [number,number,number];
export const turn = 2*Math.PI;
export const sumi='#29232a', oak='#693c2c', lacquer='#963c21', edge='#b8743f', gold='#d6913e';

/** Construction in metres. The same indexed brush lays the fixed wood and
 * stone into a single draw and the moving timber into its own local frame. */
export class WatchBrush {
  constructor(readonly near:boolean) {}
  readonly random=new Rng(7283);
  private readonly xyz:number[]=[];
  private readonly rgb:number[]=[];
  private readonly faces:number[]=[];
  private readonly colors=new Map<string,T.Color>();
  // Dry dye (29) doesn't acquire the amber emission of red paper (21).
  finish:21|29=21;

  private mark([x,y,z]:Point,color:string,light:number) {
    let tint=this.colors.get(color);
    if(!tint) this.colors.set(color,tint=new T.Color(color));
    this.xyz.push(x,y,z);
    // Finish 5 + rim bit: the wash's existing dry tint. Keep the autumn
    // colours and paper lamps even above the cliff's snow line.
    const k=255*light;
    this.rgb.push(Math.min(255,Math.round(tint.r*k)),Math.min(255,Math.round(tint.g*k)),Math.min(255,Math.round(tint.b*k)),this.finish);
    return this.xyz.length/3-1;
  }

  face(color:string,light:number,a:Point,b:Point,c:Point,d?:Point) {
    const i=this.mark(a,color,light);
    this.mark(b,color,light);this.mark(c,color,light);
    this.faces.push(i,i+1,i+2);
    if(d) this.faces.push(i,i+2,this.mark(d,color,light));
  }

  /** The vein is shared by the two sides of a folded ivy blade. */
  blade(c:string,value:number,vein:Point,rim:Point[]) {
    const i=this.mark(vein,c,value*1.43);
    for(const [k,p] of rim.entries()) {
      this.mark(p,c,value*(k===0?.38:k<5?1.14:.58));
      this.faces.push(i,i+k+1,i+(k+1)%rim.length+1);
    }
  }

  /** One low point of light behind a pane of rice paper. */
  pane(center:Point,rim:Point[]) {
    const i=this.mark(center,'#ffda83',1.13);
    for(const [j,p] of rim.entries()) {
      this.mark(p,j<2?'#b96c38':'#7b3924',1);
      this.faces.push(i,i+j+1,i+(j+1)%rim.length+1);
    }
  }

  /** Consecutive arcs share a bed. Cap the innermost one once. */
  bands(rows:[string,Point[]][]) {
    const n=rows[0][1].length;
    for(const [j,[c,arc]] of rows.entries()) {
      for(let i=0;i<n;i++) {
        const k=this.mark(arc[i],c,i%2?.87:1.09);
        if(i&&j)this.faces.push(k-n-1,k-n,k,k-n-1,k,k-1);
        if(i>1&&j===rows.length-1)this.faces.push(k-i,k-1,k);
      }
    }
  }

  /** Closed prism. Both profiles wind counterclockwise looking at the end
   * of the timber. A squared beam needs only eight vertices. */
  prism(color:string,start:Point[],end:Point[],light=1,caps:'both'|'top'|'base'|'none'='both') {
    const first=this.xyz.length/3,n=start.length;
    for(let i=0;i<n;i++) {
      const k=light*(.88+.24*(i%2));
      const a=this.mark(start[i],color,k),b=this.mark(end[i],color,k);
      const next=first+2*((i+1)%n);
      this.faces.push(a,next,next+1,a,next+1,b);
      if(i>0 && i<n-1) {
        if(caps==='both'||caps==='base') this.faces.push(first,next,a);
        if(caps==='both'||caps==='top') this.faces.push(first+1,b,next+1);
      }
    }
  }

  /** A squared beam cut exactly between two points, with level shoulders. */
  beam(color:string,a:Point,b:Point,width:number,height=width) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
    const length=Math.hypot(dx,dy,dz),run=Math.hypot(dx,dz);
    if(length<1e-6) return;
    const x=run?dz/run:1,z=run?-dx/run:0;
    const end=([u,v,w]:Point):Point[]=>{
      const corner=(s:number,t:number):Point=>[u+x*s+dy*z*t/length,v+run*t/length,w+z*s-dy*x*t/length];
      const r=width/2,h=height/2;
      return [corner(-r,-h),corner(r,-h),corner(r,h),corner(-r,h)];
    };
    this.prism(color,end(a),end(b),1,this.near||this.finish!==29?'both':'none');
  }

  disc(x:number,z:number,r:number,low:number,high:number,c:string,n:number,caps:'both'|'top'|'base'|'none'='both') {
    const ring=(y:number):Point[]=>Array.from({length:n},(_,i)=>[x+r*Math.sin(turn*i/n),y,z+r*Math.cos(turn*i/n)]);
    this.prism(c,ring(low),ring(high),1,caps);
  }

  /** A cut block spans two half-blocks. Keep the midpoints of both beds:
   * the staggered vertical joints in the adjacent courses end there. Each
   * optional ring joins the previous six vertices without duplicating them. */
  block(color:string,profile:(put:(p:Point,light:number,dye?:string)=>void)=>void) {
    const start=this.xyz.length/3;
    profile((p,light,dye=color)=>this.mark(p,dye,light));
    const face=this.xyz.length/3-6;
    for(let a=start;a<face;a+=6) for(let i=0;i<6;i++) {
      const u=a+i,v=a+(i+1)%6;
      this.faces.push(u,v,v+6,u,v+6,u+6);
    }
    this.faces.push(face,face+1,face+4,face,face+4,face+5,
      face+1,face+2,face+3,face+1,face+3,face+4);
  }

  get vertexCount() { return this.xyz.length/3; }

  geometry() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('color',new T.Uint8BufferAttribute(this.rgb,4,true));
    g.setIndex(this.faces);
    return g;
  }
}
