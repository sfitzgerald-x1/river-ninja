import * as T from 'three';
import { Rng } from '../../../core/math';
import type { Heightfield } from '../../../core/terrain';

const V=T.Vector3;
export const tau=2*Math.PI;
export const slate=['#757a7d','#999890','#7b8588','#858884','#717b79'];
export const moss=['#76834a','#696e43','#50624a','#848955'];
export const maple=['#b72e11','#c3540c','#e48015','#932510','#76340a'];
const colours=new Map<string,T.Color>();

/** Indexed stamps in world space. These go into the existing ink cells, not
 * a separate material or draw for every marker, glyph or joint of the tree. */
export class Brush {
  readonly random=new Rng(203);
  private xyz:number[]=[];
  private rgb:number[]=[];
  private indices:number[]=[];
  constructor(readonly field:Heightfield) {}

  private point(x:number,y:number,z:number,c:string,k=1) {
    let tint=colours.get(c);
    if(!tint) colours.set(c,tint=new T.Color(c));
    this.rgb.push(tint.r*k,tint.g*k,tint.b*k);
    this.xyz.push(x,y,z);
    return this.xyz.length/3-1;
  }
  private quad(a:number,b:number,c:number,d:number) {
    this.indices.push(a,b,c,a,c,d);
  }
  /** Continuous folds between two profiles on a split rock face. */
  fold(a:number[][],b:number[][],colors:string[]) {
    for(let j=0;j<colors.length;j++) {
      const mark=([x,y,z]:number[])=>this.point(x,y,z,colors[j],this.random.range(.83,1.08));
      this.quad(mark(a[j]),mark(a[j+1]),mark(b[j+1]),mark(b[j]));
    }
  }
  turn(x:number,z:number,a:number,draw:()=>void) {
    const first=this.xyz.length, c=Math.cos(a),s=Math.sin(a);draw();
    for(let i=first;i<this.xyz.length;i+=3){
      const u=this.xyz[i]-x,v=this.xyz[i+2]-z;
      this.xyz[i]=x+c*u+s*v; this.xyz[i+2]=z-s*u+c*v;
    }
  }
  /** Shear an upright with its inscription and cap around a fixed foot. */
  lean(foot:number,slope:number,draw:()=>void) {
    const first=this.xyz.length;
    draw();
    for(let i=first;i<this.xyz.length;i+=3) this.xyz[i+2]+=slope*(this.xyz[i+1]-foot);
  }
  /** A flat stone course. For paving, sink every corner into its own
   * terrain sample instead of balancing a flat slab on a sloping centre. */
  block(x:number,z:number,w:number,d:number,lo:number,hi:number,c:string,yaw=0,drape=false) {
    const i=this.xyz.length/3,co=Math.cos(yaw),sn=Math.sin(yaw);
    for(let j=0;j<4;j++) {
      const a=(j===0||j===3?-.5:.5)*w, b=(j<2?-.5:.5)*d;
      const X=x+a*co+b*sn,Z=z+b*co-a*sn,dy=drape?this.field.height(X,Z):0;
      this.point(X,lo+dy,Z,c,.62); this.point(X,hi+dy,Z,c,this.random.range(.87,1.14));
    }
    this.quad(i+1,i+7,i+5,i+3);
    if(!drape) this.quad(i,i+2,i+4,i+6);
    for(let j=0;j<8;j+=2) {
      const a=i+j,b=i+(j+2)%8;
      this.quad(a,a+1,b+1,b);
    }
  }
  /** Profile [height, radius, dx?, dz?], bottom to top. The flat cap includes its rim. */
  turned(x:number,z:number,profile:number[][],c:string,n=8,depth=1) {
    const start=this.xyz.length/3;
    for(const [y,r,dx=0,dz=0] of profile) for(let j=0;j<n;j++) {
      const a=j*tau/n;
      const k=this.point(x+dx+r*Math.sin(a),y,z+dz+r*depth*Math.cos(a),c,this.random.range(.85,1.08));
      const b=j===n-1?k-n+1:k+1;
      if(k>=start+n) this.quad(k-n,b-n,b,k);
    }
    const last=this.xyz.length/3-n;
    for(let j=1;j<n-1;j++) this.indices.push(last,last+j,last+j+1,start,start+j+1,start+j);
  }
  /** Brush calligraphy and carved eyes, on the south-facing plane. */
  stroke(x:number,y:number,z:number,w:number,h:number,c:string,angle=0,slope=0) {
    const a=w*.5*Math.cos(angle),b=w*.5*Math.sin(angle),u=-h*.5*Math.sin(angle),v=h*.5*Math.cos(angle);
    const q=(dx:number,dy:number)=>this.point(x+dx,y+dy,z+dx*slope,c);
    this.quad(q(-a-u,-b-v),q(-a+u,-b+v),q(a+u,b+v),q(a-u,b-v));
  }
  stem(a:T.Vector3,b:T.Vector3,r:number,tip:number,c:string,n=5) {
    const dir=b.clone().sub(a).normalize();
    const u=new V().crossVectors(dir,Math.abs(dir.y)>.95?new V(1,0,0):new V(0,1,0)).normalize();
    const v=new V().crossVectors(dir,u),start=this.xyz.length/3;
    const p=new V(),offset=new V();
    for(let j=0;j<n;j++) {
      offset.copy(u).multiplyScalar(Math.cos(j*tau/n)).addScaledVector(v,Math.sin(j*tau/n));
      const k=this.random.range(.75,1.15);
      p.copy(a).addScaledVector(offset,r).addScaledVector(dir,-.34*r);
      const i=this.point(p.x,p.y,p.z,c,k);
      p.copy(b).addScaledVector(offset,tip).addScaledVector(dir,.34*tip);
      this.point(p.x,p.y,p.z,c,k);
      const next=start+(j+1)%n*2;
      this.quad(i,next,next+1,i+1);
    }
  }
  /** One bark skin through the bends. Transport a radial axis from rim
   * to rim so an elbow never starts on a new facet or a different wash. */
  bough(path:T.Vector3[],widths:number[],c:string,n:number,upright=0,flute?:(rim:number,angle:number)=>number) {
    const axis=new V(),u=new V(0,0,1),v=new V(),q=new V();
    for(let i=0;i<path.length;i++) {
      if(i<upright) axis.set(0,1,0);
      else axis.subVectors(path[Math.min(i+1,path.length-1)],path[Math.max(i-1,0)]).normalize();
      if(Math.abs(u.dot(axis))>.99) {
        if(Math.abs(axis.x)<.9) u.set(1,0,0); else u.set(0,1,0);
      }
      v.crossVectors(axis,u).normalize();u.crossVectors(v,axis);
      const start=this.xyz.length/3;
      for(let j=0;j<n;j++) {
        const a=tau*j/n,r=widths[i]+(flute?.(i,a)??0);
        q.copy(path[i]).addScaledVector(u,r*Math.cos(a)).addScaledVector(v,r*Math.sin(a));
        const k=this.point(q.x,q.y,q.z,c,.96+.12*Math.sin(3*a+.27*i));
        const next=start+(j+1)%n;
        if(i) this.quad(k-n,next-n,next,k);
      }
    }
    const tip=this.xyz.length/3-n;
    for(let j=1;j<n-1;j++) this.indices.push(tip,tip+j,tip+j+1);
  }
  /** Rounded buttress. Each section goes from buried edge to buried edge;
   * on the upright part the same arch turns into the trunk instead. */
  root(x:number,z:number,rows:[angle:number,reach:number,height:number,width:number,inset:number,depth:number][],ink:string,frost:boolean) {
    const sides=8;
    for(let i=0;i<rows.length;i++) {
      const [angle,reach,height,width,inset,depth]=rows[i];
      for(let j=0;j<=sides;j++) {
        const a=(j/sides-.5)*3.6,drop=1-Math.cos(a);
        const bearing=angle+Math.sin(a)*width/reach,d=reach-inset*drop;
        const X=x+d*Math.sin(bearing),Z=z+d*Math.cos(bearing);
        const Y=this.field.height(X,Z)+height-depth*drop;
        const ice=frost && ((i===4 && j===4) || (i===5 && (j===3||j===4)) || (i===6 && j===3));
        const k=this.point(X,Y,Z,ice?'#a9bdcc':ink,.98-.43*drop+.16*Math.sin(2*a+i));
        if(i && j) this.quad(k-sides-2,k-1,k,k-sides-1);
      }
    }
  }
  /** Low, irregular cushion. The outside ring is buried so it cannot
   * hover on either side of a triangulated grade. */
  tuft(x:number,z:number,size:number,c:string,h=.09) {
    const top=this.point(x,this.field.height(x,z)+h,z,c,1.25);
    for(let j=0;j<6;j++) {
      const t=j*tau/6,r=size*this.random.range(.69,1.15);
      const X=x+r*Math.cos(t),Z=z+r*Math.sin(t);
      const a=this.point(X,this.field.height(X,Z)-.06,Z,c,.53);
      this.indices.push(top,j===5?top+1:a+1,a);
    }
  }
  /** Crinkled umbrella of leaves, attached to the tip of a low branch. */
  spray(tip:T.Vector3,size:number,c:string) {
    const {x,y,z}=tip,center=this.point(x,y,z,c,1.12);
    for(let j=0;j<8;j++) {
      const a=j*tau/8,r=size*this.random.range(.8,1.12)*(j%2?.41:1);
      const i=this.point(x+r*Math.cos(a),y+r*this.random.range(-.74,.19),z+r*Math.sin(a),c,j%2?.47:1.84);
      const next=j===7?center+1:i+1;
      this.indices.push(center,next,i,center,i,next);
    }
  }
  leaf(x:number,z:number,size:number) {
    const a=this.random.range(0,tau),c=this.random.pick(maple);
    const point=(t:number,h:number)=>{
      const X=x+size*Math.cos(a+t),Z=z+size*Math.sin(a+t);
      return this.point(X,this.field.height(X,Z)+h,Z,c);
    };
    this.indices.push(point(0,-.054),point(3.6,.049),point(2.4,.022));
  }
  finish() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3));
    g.setIndex(this.indices);
    this.xyz=[];this.rgb=[];this.indices=[];
    return g;
  }
}
