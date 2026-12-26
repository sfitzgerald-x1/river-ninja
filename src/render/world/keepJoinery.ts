import * as T from 'three';
import { Rng } from '../../core/math';
import { Finish, Room } from './keepWash';

export const cedar=0x724535, oak=0x97624b, root=0x462e2c, iron=0x373342, red=0xab4331, gold=0xe6ae65;
const sides=[-1,1];

// All primitives in a room share one index buffer. In particular nailheads,
// rings and paper lattices add no draws or per-object matrices to the scene.
export class Joinery {
  private positions:number[]=[];
  private normals:number[]=[];
  private dyes:number[]=[];
  private cuts:number[]=[];
  private grain:number[]=[];
  private indices:number[]=[];
  private cube=new T.BoxGeometry();
  private rng=new Rng(407);
  constructor(readonly room: Room) {}
  get vertexCount() { return this.positions.length/3; }

  put(g:T.BufferGeometry,x:number,y:number,z:number,color:number,finish=Finish.Timber,
      w=1,h=1,d=1,turn=0,tilt=0) {
    const {position:p,normal:n}=g.attributes, start=this.positions.length/3;
    const c=Math.cos(turn),s=Math.sin(turn),a=Math.cos(tilt),b=Math.sin(tilt);
    const seed=this.rng.next(), shade=finish===Finish.Timber?.87+.2*seed:1;
    const r=(color>>16)*shade, green=(color>>8&255)*shade, blue=(color&255)*shade;
    for(let i=0;i<p.count;i++) {
      const u=p.getX(i)*w,v=p.getY(i)*h,t=p.getZ(i)*d;
      const U=u*a-v*b,V=u*b+v*a;
      this.positions.push(x+U*c+t*s,y+V,z+t*c-U*s);
      const X=n.getX(i)*a-n.getY(i)*b,Y=n.getX(i)*b+n.getY(i)*a,Z=n.getZ(i);
      this.normals.push(127*(X*c+Z*s),127*Y,127*(Z*c-X*s));
      this.dyes.push(r,green,blue);
      this.cuts.push(finish,this.room,seed*255);
      if(w>=h && w>=d)this.grain.push(u,v+t);
      else if(h>=d)this.grain.push(v,u+t);
      else this.grain.push(t,u+v);
    }
    for(const i of g.index!.array)this.indices.push(start+i);
  }

  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,finish=Finish.Timber,turn=0,tilt=0) {
    this.put(this.cube,x,y,z,color,finish,w,h,d,turn,tilt);
  }

  // Work in the joiner's plane. Positive depth points into the room.
  face(x:number,z:number,angle:number) {
    const c=Math.cos(angle),s=Math.sin(angle);
    return (u:number,y:number,t:number,w:number,h:number,d:number,color:number,finish=Finish.Timber,tilt=0)=>
      this.box(x+u*c+t*s,y,z+t*c-u*s,w,h,d,color,finish,angle,tilt);
  }

  ring(x:number,y:number,z:number,r:number,turn:number,color=gold) {
    this.put(new T.TorusGeometry(r,r*.095,4,14),x,y,z,color,Finish.Metal,1,1,1,turn);
  }

  lantern(x:number,y:number,z:number,top:number) {
    const profile=[[.19,-.435],[.315,-.346],[.353,-.21],[.353,.21],[.315,.346],[.19,.435]];
    this.put(new T.LatheGeometry(profile.map(([u,v])=>new T.Vector2(u,v)),16),x,y,z,0xffc458,Finish.Lamp);
    this.box(x,(top+y+.46)/2,z,.044,top-y-.46,.044,iron);
    for(const t of sides) {
      this.put(new T.CylinderGeometry(.23,.23,.091,12),x,y+t*.442,z,iron,Finish.Metal);
      this.put(new T.CylinderGeometry(.24,.24,.023,12),x,y+t*.42,z,gold,Finish.Metal);
    }
    for(let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      this.box(x+.352*Math.sin(a),y,z+.352*Math.cos(a),.017,.468,.017,root);
    }
  }

  // Back-lit paper, cut to the bay rather than drawn through a door or a slit.
  screen(x:number,z:number,angle:number,y:number,w:number,h:number,sky:boolean) {
    const b=this.face(x,z,angle);
    b(0,y,.023,w,h,.035,sky?0xe2f5ff:0xffc783,sky?Finish.Sky:Finish.Paper);
    for(const s of sides) {
      b(0,y+s*h/2,.071,w+.09,.092,.13,root);
      b(s*w/2,y,.071,.091,h,.12,root);
    }
    const n=Math.max(2,Math.round(w/(sky?.54:.37))),rows=sky?3:6;
    for(let i=1;i<n;i++) b(w*(i/n-.5),y,.068,i%4===0?.061:.026,h,.053,root);
    for(let i=1;i<rows;i++) b(0,y+h*(i/rows-.5),.087,w,i===3?.046:.023,.04,root);
  }

  standard(x:number,y:number,z:number,angle:number,blue=false) {
    const b=this.face(x,z,angle),c=Math.cos(angle),s=Math.sin(angle);
    b(0,y,.035,.94,2.25,.046,blue?0x315d93:0xd54d32,Finish.Cloth);
    b(0,y+1.12,.05,1.15,.073,.086,gold,Finish.Metal);
    for(const t of sides)b(t*.408,y,.063,.026,2.23,.015,gold);
    for(const v of [-.81,-.89])b(0,y+v,.063,.94,.031,.015,gold);
    this.ring(x+s*.095,y+.21,z+c*.095,.32,angle);
    for(let i=0;i<5;i++) {
      const a=i*Math.PI*.4;
      b(-.15*Math.sin(a),y+.21+.15*Math.cos(a),.08,.085,.176,.022,gold,Finish.Metal,a);
    }
  }

  finish(material:T.ShaderMaterial) {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));
    g.setAttribute('normal',new T.Int8BufferAttribute(this.normals,3,true));
    g.setAttribute('dye',new T.Uint8BufferAttribute(this.dyes,3,true));
    g.setAttribute('cut',new T.Uint8BufferAttribute(this.cuts,3));
    g.setAttribute('grain',new T.Float32BufferAttribute(this.grain,2));
    g.setIndex(this.indices);
    g.computeBoundingBox();g.computeBoundingSphere();
    return new T.Mesh(g,material);
  }
}
