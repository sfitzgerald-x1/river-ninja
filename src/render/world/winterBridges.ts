import * as T from 'three';
import type { River, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSample } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';
import { Faces } from './firstBridge';

type Point = [number, number, number];
const ink='#28181c', red='#923824', cedar='#632f22', gold='#d4903e', snow='#e3e7e8';
const boards=['#783925','#763225','#88432b','#703124','#683325','#823723'];

// Work across, up, along. Both crossings share the same two opaque batches.
class Joinery extends Faces {
  alongX=false;
  world([v,y,u]:Point):Point { return this.alongX ? [u,y,v] : [v,y,u]; }
  override quad(a:Point,b:Point,c:Point,d:Point,color:string,tone=1) {
    super.quad(this.world(a),this.world(b),this.world(c),this.world(d),color,tone);
  }
}

function deck(wood:Joinery,s:Solid) {
  const {min:a,max:b}=s.box, y=b.y;
  const [start,end,l,r]=wood.alongX?[a.x,b.x,a.z,b.z]:[a.z,b.z,a.x,b.x];
  const n=Math.round((end-start)/.39), rng=new Rng(s.id);
  const bow=(i:number)=>4*i*(n-i)/(n*n);
  // Keep the walking plane level. Put the rise in the curb and the lower arris of the beam.
  wood.block(l,r,a.y,y-.025,start,end,ink);
  for(let i=0;i<n;i++) {
    const u=start+(end-start)*i/n, v=start+(end-start)*(i+1)/n;
    const color=rng.pick(boards), t=u+.023;
    wood.quad([l,y-.015,u],[l,y,t],[r,y,t],[r,y-.015,u],'#bc6b40');
    wood.quad([l,y,t],[l,y,v],[r,y,v],[r,y,t],color);
    wood.quad([l,y,v],[r,y,v],[r,y-.017,v],[l,y-.017,v],ink);
    for(let j=0;j<4;j++) {
      const p=rng.range(l+.18,r-.62), z=rng.range(t+.025,v-.04);
      wood.quad([p,y+.002,z],[p+.12,y+.002,z+.014],[p+.47,y+.002,z+.008],[p+.21,y+.002,z],cedar,.57);
    }
    for(const side of [-1,1]) {
      const x=side<0?l:r, at=(d:number)=>x-side*d;
      const w=rng.range(.18,.31)*(r-l>3?1.28:1);
      // Broken, tapering drifts; leave the centre bare even on the narrow crossing.
      for(let j=0;j<3;j++) {
        const z=t+(v-t)*j/3, e=t+(v-t)*(j+1)/3;
        wood.quad([at(.1),y+.013,z],[at(w*rng.range(.78,1.22)),y+.006,z],
          [at(w),y+.005,e],[at(.1),y+.013,e],snow,rng.range(.75,1));
      }
      const h=y+.06+.06*bow(i), k=y+.06+.06*bow(i+1);
      wood.rail(at(.08),u,v,h,k,.156,.088,red);
      wood.rail(at(.08),u,v,h+.02,k+.02,.16,.024,snow);
      const bottom=a.y-.118+.112*bow(i), next=a.y-.118+.112*bow(i+1);
      wood.rail(x,u,v,y-.012,y-.012,.13,y-.012-bottom,cedar,y-.012-next);
      wood.rail(at(-.063),u,v,bottom+.065,next+.065,.02,.034,'#a64f2c');
    }
  }
  const bays=Math.round((end-start)/2);
  for(const x of [l+.09,r-.09]) for(let i=0;i<=bays;i++) {
    const u=start+.10+(end-start-.20)*i/bays;
    wood.block(x-.088,x+.088,y-.035,y+.106,u-.098,u+.098,ink);
    wood.block(x-.09,x+.09,y+.095,y+.12,u-.1,u+.1,gold);
    wood.block(x-.082,x+.082,y+.12,y+.14,u-.09,u+.09,snow);
  }
}

function lantern(wood:Joinery,paper:Joinery,s:Solid,span:Solid) {
  const {min:a,max:b}=s.box, y=span.box.max.y;
  const along=wood.alongX?'x':'z', across=wood.alongX?'z':'x';
  const x=(a[across]+b[across])/2, z=(a[along]+b[along])/2;
  const dir=z<(span.box.min[along]+span.box.max[along])/2?1:-1;
  const band=(w:number,d:number,low:number,high:number,c:string)=>
    wood.block(x-w,x+w,y+low,y+high,z-d,z+d,c);
  // Solid cedar behind the paper; the eastern brook bank drops half a metre.
  band(.18,.26,a.y-y,.15,cedar);
  band(.193,.273,.11,.18,ink);
  band(.177,.253,.18,.23,red);
  // Deep jambs close the side sightline; both approaches see the same globe.
  band(.155,.137,.22,1.1,cedar);
  for(const h of [.25,.33,.91,1]) band(.18,.174,h,h+.038,ink);
  for(const side of [-1,1]) {
    const p=x+.156*side;
    wood.block(p-.021,p+.021,y+.22,y+1.09,z-.256,z+.256,red);
    // Upswept gable: the corners and the brass button, not just the centre, fit the post.
    const e=z+.36*side;
    wood.rail(x,z,e,y+1.21,y+1.285,.439,.077,ink);
    wood.rail(x,z,e,y+1.263,y+1.339,.447,.057,snow);
  }
  band(.21,.307,1.067,1.155,cedar);
  band(.203,.29,1.15,1.223,red);
  band(.16,.186,1.25,1.315,ink);
  band(.165,.19,1.31,1.345,snow);
  band(.056,.056,1.344,1.397,gold);
  band(.022,.197,.94,1.076,ink);
  band(.095,.19,.902,.958,ink);
  band(.096,.19,.403,.454,ink);
  band(.069,.184,.37,.405,gold);
  band(.028,.179,.227,.38,red);
  const palette=['#da3713','#fa5c16','#ff9324','#ffc441','#ffe780'];
  for(let i=0;i<10;i++) {
    const ring=(j:number,angle:number):Point=>{
      const radius=.21*Math.sqrt(1-.75*((j-5)/5)**2);
      return [x+radius*Math.cos(angle),y+.45+.046*j,z+1.58*radius*Math.sin(angle)];
    };
    for(let j=0;j<12;j++) {
      const t=j*Math.PI/6,e=t+Math.PI/6;
      paper.quad(ring(i,t),ring(i,e),ring(i+1,e),ring(i+1,t),palette[Math.min(i,9-i)],j%2 ? .93 : 1);
    }
  }
  return {centre:wood.world([x,y+.68,z]),dir};
}

// One depth-tested draw for all eight halos and their bank and river reflections.
// No scene lights, animated uniforms, shadow maps or full-screen passes.
class Wash {
  private points:number[]=[];
  private uv:number[]=[];
  private indices:number[]=[];
  patch(p:Point,dx:number,dz:number,alpha:number,n=1,height?:(x:number,z:number)=>number) {
    const base=this.points.length/3;
    for(let i=0;i<=n;i++) for(let j=0;j<=n;j++) {
      const u=2*i/n-1,v=2*j/n-1,x=p[0]+dx*u,z=p[2]+dz*v;
      this.points.push(x,height?height(x,z):p[1],z);
      this.uv.push(u,v,alpha);
      if(i<n && j<n) {
        const a=base+i*(n+1)+j,b=a+n+1;
        this.indices.push(a,a+1,b,b,a+1,b+1);
      }
    }
  }
  mesh() {
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.points,3));
    g.setAttribute('wash',new T.Float32BufferAttribute(this.uv,3));
    g.setIndex(this.indices);
    g.computeBoundingSphere(); g.boundingSphere!.radius+=1;
    return new T.Mesh(g,new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:`attribute vec3 wash; varying vec3 light;
        void main(){
          light=wash;
          vec4 p=modelViewMatrix*vec4(position,1.);
          if(wash.z<0.) { p.xy+=wash.xy*.92; light.z*= -smoothstep(.3,1.5,-p.z); }
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader:`varying vec3 light;
        void main(){
          float t=max(0.,1.-length(light.xy));
          gl_FragColor=vec4(1.,.33,.04,light.z*t*t);
        }`,
    }));
  }
}

// Only these decks replace the snowy wash with bare red cedar between the drifts.
export function lanternDecks(solids:readonly Solid[]) {
  const posts=solids.filter(s=>s.tag==='forest-bridge-post' && s.leg===4 && s.group!==undefined);
  const decks=new Map<Solid,Solid[]>();
  if(posts.length) for(const s of solids) {
    if(s.tag!=='bridge' || s.leg!==4) continue;
    const lamps=posts.filter(p=>p.group===s.group);
    if(lamps.length===4) decks.set(s,lamps);
  }
  return decks;
}

export function winterBridges(solids:readonly Solid[],terrain:Heightfield,rivers:readonly River[]) {
  const decks=lanternDecks(solids);
  if(!decks.size) return;
  const parts=new Set<Solid>(), wood=new Joinery(), paper=new Joinery(), light=new Wash();
  for(const [s,lamps] of decks) {
    const {min:a,max:b}=s.box;
    const alongX=wood.alongX=paper.alongX=b.x-a.x>b.z-a.z;
    deck(wood,s); parts.add(s);
    const channel=rivers.find(r=>{
      const h=riverSample(r,(a.x+b.x)/2,(a.z+b.z)/2);
      return h && h.dist<h.halfWidth && h.surfaceY<a.y;
    });
    for(const post of lamps) {
      parts.add(post);
      const {centre,dir}=lantern(wood,paper,post,s);
      light.patch(centre,0,0,-.43);
      light.patch(centre,1.42,1.42,.42,8,(x,z)=>terrain.height(x,z)+.032);
      // The banks cut diagonally across the river ribbon. Follow each beam to actual water.
      const halfway=(alongX?b.x-a.x:b.z-a.z)/2;
      for(let d=1.5;channel && d<=halfway;d+=.5) {
        const x=centre[0]+(alongX?dir*d:0), z=centre[2]+(alongX?0:dir*d);
        const hit=riverSample(channel,x,z);
        if(!hit || hit.dist>=hit.halfWidth || hit.surfaceY<terrain.height(x,z)+.05) continue;
        light.patch([x,hit.surfaceY+.023,z],alongX ? .74 : .45,alongX ? .45 : .74,.32);
        break;
      }
    }
  }
  const timber=new T.Mesh(wood.finish(),new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  timber.receiveShadow=true;
  const lamps=new T.Mesh(paper.finish(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  return {parts,lamps,meshes:[timber,lamps,light.mesh()]};
}
