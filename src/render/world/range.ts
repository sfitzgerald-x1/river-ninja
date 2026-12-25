import type { Vec3 } from '../../core/math';
import type { Matrix4, Sphere } from 'three';

/** WebGL clip inequalities, normalized into a persistent buffer. Two
 * full frusta worth of Plane.setComponents calls boxed numbers on V8. */
export class ViewPlanes {
  private readonly planes=new Float64Array(24);
  setFromProjectionMatrix(matrix:Matrix4) {
    const m=matrix.elements, p=this.planes;
    for(let j=0;j<6;j++) {
      const row=j>>1,sign=(j&1)?1:-1,k=j*4;
      const x=m[3]+sign*m[row], y=m[7]+sign*m[row+4], z=m[11]+sign*m[row+8];
      const s=1/Math.sqrt(x*x+y*y+z*z);
      p[k]=x*s;p[k+1]=y*s;p[k+2]=z*s;p[k+3]=(m[15]+sign*m[row+12])*s;
    }
  }
  classify(x:number,y:number,z:number,r:number) {
    const p=this.planes;
    let inside=1;
    for(let i=0;i<24;i+=4) {
      const d=x*p[i]+y*p[i+1]+z*p[i+2]+p[i+3];
      if(d < -r) return -1;
      if(d < r) inside=0;
    }
    return inside;
  }
  intersectsSphere(s:Sphere) {
    const p=this.planes,{x,y,z}=s.center;
    for(let i=0;i<24;i+=4) if(x*p[i]+y*p[i+1]+z*p[i+2]+p[i+3]<-s.radius) return false;
    return true;
  }
}

// Ground fog hides distant stands. Above the playable heights a survey
// camera thins that fog, so its bark and crowns must use the full frustum.
export const forestReach=448;
// Leave headroom for the chase camera over a double jump in the raised palace.
export const surveyView=(eye:Vec3,overview?:boolean)=>overview===true||eye.y>115;

/** Cells select CPU work only, never GPU batches. Build keys once (including
 * negative world coordinates). Keep four metres of slack around the last
 * query so turning or moving inside the cache cannot hide a newly visible row. */
export class Range<T> {
  protected columns=new Map<number,Map<number,T[]>>();
  private x=Infinity;
  private y=Infinity;
  private z=Infinity;
  private ix=Infinity;
  private iz=Infinity;
  readonly nearby:T[]=[];
  count=0;
  constructor(readonly radius:number) {}
  add(row:T,x:number,z:number) {
    const i=Math.floor(x/64),j=Math.floor(z/64);
    let column=this.columns.get(i);
    if(!column) this.columns.set(i,column=new Map());
    let cell=column.get(j);
    if(!cell) column.set(j,cell=[]);
    cell.push(row);
    // Reserve output space while building. Do not truncate the backing
    // store when leaving a dense stand, or the return trip reallocates it.
    this.nearby.push(row);
    this.x=Infinity;
  }
  private all=false;
  pick(eye:Vec3,all=false) {
    if(all) {
      if(this.all&&this.count===this.nearby.length) return false;
      this.all=true;
      this.count=0;
      for(const column of this.columns.values()) for(const cell of column.values())
        for(let i=0;i<cell.length;i++) this.nearby[this.count++]=cell[i];
      this.x=Infinity;
      return true;
    }
    this.all=false;
    const x=eye.x,z=eye.z,i=Math.floor(x/64),j=Math.floor(z/64);
    if(i===this.ix&&j===this.iz&&(x-this.x)**2+(eye.y-this.y)**2+(z-this.z)**2<16) return false;
    this.x=x;this.y=eye.y;this.z=z;this.ix=i;this.iz=j;
    const r=this.radius+4,out=this.nearby;
    let count=0;
    for(let a=Math.floor((x-r)/64);a<=Math.floor((x+r)/64);a++) {
      const column=this.columns.get(a);
      if(!column) continue;
      const dx=Math.max(0,64*a-x,x-64*(a+1));
      for(let b=Math.floor((z-r)/64);b<=Math.floor((z+r)/64);b++) {
        const dz=Math.max(0,64*b-z,z-64*(b+1));
        if(dx*dx+dz*dz>r*r) continue;
        const cell=column.get(b);
        if(cell) for(let k=0;k<cell.length;k++) out[count++]=cell[k];
      }
    }
    this.count=count;
    return true;
  }
}
