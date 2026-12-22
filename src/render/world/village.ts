import * as T from 'three';
import { Occluder, pack, type Sight } from '../ink/sight';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Decor, Level, Solid } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { ghostProp } from './forms';
import { Hamlet, homes } from './hamlet';
import { Range, ViewPlanes } from './range';
import { SHADOW_LAYER } from './stems';
import { plantRice } from './paddies';

const pieces=new Set([...homes,'porch','village-roof','well','waterwheel','village-fence',
  'run-plaster','run-rock','broken-bridge','broken-bridge-post','broken-stair']);
// On the autumn pass, Terrain owns the slabs and Journey may also stamp
// the same box as a signed route. Only one shell can own the contact plane.
const passRock=(s:Solid)=>s.leg===3 && (s.tag==='run-rock'||
  (s.tag==='runnable' && (s.material==='rock'||s.material==='stone') && s.group===undefined));
// The four low walls of the A1 well are stone courses, not four copies
// of the roofed village well. Let the fort batch own them.
export const villageSolid=(s:Solid)=>passRock(s)||!!s.tag&&pieces.has(s.tag)&&!(s.tag==='well' && s.group===101);
export function runFaces(solids:Solid[]) {
  const faces:Solid[]=[];
  for(const s of solids) {
    if(passRock(s)) {
      const {min:a,max:b}=s.box;
      if(faces.some(({leg,box:{min:p,max:q}})=>leg===s.leg&&a.x===p.x&&a.y===p.y&&a.z===p.z&&
        b.x===q.x&&b.y===q.y&&b.z===q.z)) continue;
    } else if(s.tag!=='run-rock') continue;
    faces.push(s);
  }
  return faces;
}

// The chalk is a trail marker, not a fraction of the cliff's total height.
// Use the first authored banner on the broad side (not one across the gap).
function strokeHeight({leg,box:{min:a,max:b}}:Solid,markers:Decor[]) {
  const alongX=b.x-a.x>=b.z-a.z;
  const banner=markers.find(({leg:section,pos:{x,y,z}})=>section===leg&&y>a.y&&y<b.y&&(alongX?
    x>=a.x&&x<=b.x&&Math.min(Math.abs(z-a.z),Math.abs(z-b.z))<.12:
    z>=a.z&&z<=b.z&&Math.min(Math.abs(x-a.x),Math.abs(x-b.x))<.12));
  return banner?banner.pos.y-a.y:0;
}
export const villageDecor=(d:Decor)=>d.tag==='village-front'||d.tag==='village-lamp'||d.tag==='laundry'||d.tag==='paddy';

const center=({box:{min:a,max:b}}:Solid)=>new T.Vector3((a.x+b.x)/2,a.y,(a.z+b.z)/2);
const horizontal=(s:Solid)=>s.box.max.x-s.box.min.x>=s.box.max.z-s.box.min.z;
function front(body:Solid,porch:Solid|undefined,markers:Decor[]) {
  const p=center(body);
  const mark=markers.find(d=>d.leg===body.leg&&Math.abs(p.x-d.pos.x)<.05&&Math.abs(p.z-d.pos.z)<.05);
  if(mark) return Math.round(mark.yaw/(Math.PI/2))*Math.PI/2;
  if(!porch) return horizontal(body)?0:Math.PI/2;
  const delta=center(porch).sub(p);
  return Math.abs(delta.x)>Math.abs(delta.z)?Math.sign(delta.x)*Math.PI/2:delta.z>0?0:Math.PI;
}

interface Stamp { transform:T.Matrix4; key:string; caster:boolean; bound:T.Sphere; chalk?:number }

/** Kit, controls and volume come from the same solids. No new colliders,
 * per-building materials, or per-tile draw lists. One cheap shadow volume
 * batch covers nearby structures, including ones behind the main camera. */
export class Village {
  readonly meshes:T.InstancedMesh[]=[];
  readonly lights:T.PointLight[]=[];
  readonly smoke:Decor[]=[];
  private lamps=new Range<Vec3>(22);
  private range=new Range<Stamp>(275);
  private batches=new Map<string,T.InstancedMesh>();
  private shadow?:T.InstancedMesh;
  private frustum=new ViewPlanes();
  private vp=new T.Matrix4();
  private previous=new T.Matrix4();
  private wheel=new T.Matrix4();
  private spin=new T.Matrix4();
  private turning:T.Matrix4[]=[];

  constructor(level:Level,material:T.ShaderMaterial,rice=plantRice(level).stamps,sight?:Sight,stable?:ReadonlySet<Solid>) {
    const solids=level.solids.filter(s=>villageSolid(s)&&!passRock(s)&&!stable?.has(s)), markers=level.decor.filter(d=>d.tag==='village-front');
    const banners=level.decor.filter(d=>d.kind==='routeMarker'&&d.tag==='banner'&&(d.leg===3||d.leg===4));
    for(const face of runFaces(level.solids)) if(passRock(face)) solids.push(face);
    const houses=new Map<string,{yaw:number;straw:boolean}>();
    const houseKey=(s:Solid)=>`${s.leg??0}:${s.group}`;
    const kit=new Hamlet(!!material.defines.FROST);
    const blocks=new Map<number,T.BufferGeometry[]>();
    const groups=new Map<string,Stamp[]>();
    const props=new Map<string,Occluder[]>();
    const furnishings=new Set<T.BufferGeometry>();
    let proxies=0;
    // Stables have their own painted mesh, but their roofs and walls still
    // use the hamlet's cheap shared box shadows, including off-camera ones.
    if(stable) for(const s of stable) if(s.group!==undefined) {
      const box=new T.Box3(new T.Vector3().copy(s.box.min),new T.Vector3().copy(s.box.max)),p=center(s);
      const transform=new T.Matrix4().makeScale(...box.getSize(new T.Vector3()).toArray()).setPosition(p);
      this.range.add({key:'',transform,caster:true,bound:box.getBoundingSphere(new T.Sphere())},p.x,p.z);
      proxies++;
    }
    // Bake the fixed facades and furnishings of each hamlet together. Keep
    // repeated courses, rice and the moving wheel independently instanced.
    const facade=(shape:string|T.BufferGeometry,m:T.Matrix4,leg=0,caster=false,decor?:Decor)=>{
      const piece=(typeof shape==='string'?kit.pattern(shape):shape).applyMatrix4(m);
      if(decor) {
        piece.computeBoundingBox();
        if(ghostProp(decor,level.solids,piece.boundingBox!)) furnishings.add(piece);
      }
      let block=blocks.get(leg);
      if(!block) blocks.set(leg,block=[]);
      block.push(piece);
      if(caster) {
        piece.computeBoundingSphere();
        const bound=piece.boundingSphere!;
        this.range.add({key:'',transform:m,caster,bound},bound.center.x,bound.center.z);
        proxies++;
      }
    };
    const add=(key:string,m:T.Matrix4,caster=false,chalk=0)=>{
      let list=groups.get(key);
      if(!list) groups.set(key,list=[]);
      list.push({transform:m,key,caster,chalk,bound:new T.Sphere()});
    };
    for(const s of solids) if(homes.includes(s.tag!)) {
      const porch=solids.find(p=>p.group===s.group&&p.leg===s.leg&&p.tag==='porch');
      const yaw=front(s,porch,markers),p=center(s);
      if(s.group!==undefined) houses.set(houseKey(s),{yaw,straw:s.tag==='farm-thatch'});
      if(s.tag==='teahouse'||s.tag==='lodging') {
        const roof=solids.filter(r=>r.tag==='village-roof'&&r.group===s.group&&r.leg===s.leg);
        const y=Math.max(s.box.max.y,...roof.map(r=>r.box.max.y));
        this.smoke.push({kind:'campfire',id:s.id,seed:s.id,scale:.82,yaw,tag:'kitchen',pos:{x:p.x,y:y-.56,z:p.z}});
        const w=(s.box.max.x-s.box.min.x),d=(s.box.max.z-s.box.min.z);
        for(const side of [-1,1]) {
          const bulb={x:p.x+w*(.577*Math.sin(yaw)+side*.385*Math.cos(yaw)),
            y:p.y+(s.box.max.y-p.y)*.655,z:p.z+d*(.577*Math.cos(yaw)-side*.385*Math.sin(yaw))};
          this.lamps.add(bulb,bulb.x,bulb.z);
        }
      }
    }
    for(const s of solids) {
      const {min:a,max:b}=s.box,home=s.group===undefined?undefined:houses.get(houseKey(s));
      let key=s.tag==='village-roof'?(home?.straw?'straw':'tiles'):s.tag==='farm-tile'?'farm-thatch':s.tag!;
      let yaw=(home&&(homes.includes(s.tag!)||s.tag==='village-roof'||s.tag==='porch'))?home.yaw:
        (horizontal(s)!==(s.tag==='broken-bridge')?0:Math.PI/2);
      // These short stumps extend along Z, regardless of whether the
      // remaining planks are longer or shorter than the gap is wide.
      if(key==='broken-bridge') {
        if(s.leg===3) yaw=0;
        // A stub narrower along travel than across it is ambiguous. An
        // adjoining span on X gives us both the axis and the bearing end.
        const span=level.solids.find(({tag,box:{min,max}})=>tag==='bridge-span' &&
          Math.abs(max.y-b.y)<.01 && Math.abs(min.z-a.z)<.01 && Math.abs(max.z-b.z)<.01 &&
          (Math.abs(max.x-a.x)<.01 || Math.abs(min.x-b.x)<.01));
        if(span) {
          key=s.leg===4 && s.group===9640 ? 'gorge-break' : 'snapped-end';
          yaw=span.box.min.x<a.x?Math.PI/2:-Math.PI/2;
        }
      }
      if(key==='broken-bridge-post') {
        const stub=solids.find(p=>p.tag==='broken-bridge'&&p.leg===s.leg&&
          p.box.min.x<=a.x&&p.box.max.x>=b.x&&Math.max(p.box.min.z-b.z,a.z-p.box.max.z)<1);
        const p=center(s),reverse=stub&&stub.box.max.z<=a.z;
        const lip=stub?Math.abs(p.z-(reverse?stub.box.min.z:stub.box.max.z)):1.6;
        const post=kit.brokenPost(b.y-a.y,lip,stub&&a.x===stub.box.min.x?1:-1);
        // Keep the unit shadow proxy on the timber itself, not a 1 m
        // cube around the dangling end of the rope.
        const size=new T.Vector3().subVectors(b,a);
        const pose=new T.Matrix4().makeRotationY(reverse?Math.PI:0).scale(size).setPosition(p);
        facade(post,pose,s.leg,true);
        continue;
      }
      const size=new T.Vector3().subVectors(b,a);
      if(Math.abs(Math.sin(yaw))>.5) [size.x,size.z]=[size.z,size.x];
      const m=new T.Matrix4().makeRotationY(yaw).scale(size).setPosition(center(s));
      if(key==='run-rock'||passRock(s)) add('run-rock',m,true,strokeHeight(s,banners));
      else if(key==='porch'&&!home&&size.y>.7) facade('abutment',m,s.leg,true);
      else if(homes.includes(key)) facade(key,m,s.leg,true);
      else if(key==='waterwheel') {
        // Turn inside a fixed axle frame; its cross-beam carries the landing.
        add('mill-frame',m);
        add(key,m.clone().scale(new T.Vector3(.83,.83,1)).setPosition(m.elements[12],a.y+.073*size.y,m.elements[14]));
      } else add(key,m,key!=='well'&&key!=='village-fence');
    }
    for(const d of level.decor) if(d.tag==='laundry'||d.tag==='village-lamp') {
      const {x,y,z}=d.pos;
      const transform=new T.Matrix4().makeRotationY(d.yaw).scale(new T.Vector3().setScalar(d.scale)).setPosition(x,y,z);
      // Stone placements are anchored at the foot. Hanging lanterns use
      // the same tag but their placement is already the bulb centre.
      const standing=d.tag==='village-lamp'&&d.kind==='stoneLantern';
      facade(standing?kit.standingLamp(d.seed):d.tag,transform,d.leg,false,d);
      if(d.tag==='village-lamp') this.lamps.add(standing?{x,y:y+1.59*d.scale,z}:d.pos,x,z);
    }
    for(const m of rice) add('rice',m);
    const facades=new Map<string,T.BufferGeometry>();
    for(const [leg,pieces] of blocks) {
      const key=`facades-${leg}`, geo=mergeGeometries(pieces);
      const rows:Occluder[]=[];
      let offset=0;
      for(const piece of pieces) {
        const end=offset+piece.attributes.position.count;
        if(furnishings.has(piece)) {
          rows.push(new Occluder(piece.boundingBox!,offset,end));
        }
        offset=end;piece.dispose();
      }
      props.set(key,rows);
      geo.computeBoundingSphere();
      const {x,y,z}=geo.boundingSphere!.center;
      facades.set(key,geo.translate(-x,-y,-z));
      add(key,new T.Matrix4().makeTranslation(x,y,z));
    }
    for(const [key,rows] of groups) {
      const geo=facades.get(key)??kit.pattern(key);
      geo.computeBoundingSphere();
      const mesh=new T.InstancedMesh(geo,material,rows.length);
      mesh.name='village-'+key;mesh.renderOrder=-1;mesh.receiveShadow=true;
      if(rows.some(row=>row.chalk)) mesh.instanceColor=
        new T.InstancedBufferAttribute(new Float32Array(rows.length*3),3).setUsage(T.DynamicDrawUsage);
      if(key==='rice') sight?.instances(mesh,rows.map(row=>row.transform));
      if(props.has(key)) sight?.staticBatch(mesh,props.get(key)!);
      this.batches.set(key,mesh);this.meshes.push(mesh);
      for(const row of rows) {
        const e=row.transform.elements;
        row.bound.copy(geo.boundingSphere!).applyMatrix4(row.transform);
        this.range.add(row,e[12],e[14]);
        if(key==='waterwheel') this.turning.push(row.transform);
        if(row.caster) proxies++;
      }
    }
    if(proxies) {
      const g=new T.BoxGeometry().translate(0,.5,0);
      g.setAttribute('color',new T.Uint8BufferAttribute(new Uint8Array(g.attributes.position.count*4),4,true));
      const proxy=this.shadow=new T.InstancedMesh(g,material,proxies);
      proxy.name='village-shadow';proxy.layers.set(SHADOW_LAYER);proxy.castShadow=true;
      this.meshes.push(proxy);
    }
    for(const m of this.meshes) {
      m.frustumCulled=false;m.visible=false;m.count=0;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    }
    for(let i=0;i<Math.min(2,this.lamps.nearby.length);i++) {
      const light=new T.PointLight('#ffab56',0,4.5);
      light.name='village-light';this.lights.push(light);
    }
  }

  update(camera:T.PerspectiveCamera,time:number) {
    const p=camera.position,changed=this.range.pick(p);
    camera.updateWorldMatrix(true,false);
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(changed||!this.vp.equals(this.previous)) {
      this.previous.copy(this.vp);
      this.frustum.setFromProjectionMatrix(this.vp);
      for(let i=0;i<this.meshes.length;i++) this.meshes[i].count=0;
      const rows=this.range.nearby;
      for(let i=0;i<this.range.count;i++) {
        const {bound,key,transform,caster}=rows[i],c=bound.center,r=bound.radius;
        const d2=(p.x-c.x)**2+(p.y-c.y)**2+(p.z-c.z)**2;
        if(caster&&d2<(54+r)**2) this.shadow!.setMatrixAt(this.shadow!.count++,transform);
        if(!key||d2>(250+r)**2||!this.frustum.intersectsSphere(bound)) continue;
        const m=this.batches.get(key)!;
        if(key==='waterwheel') this.turning[m.count]=transform;
        if(key==='run-rock') m.instanceColor?.setZ(m.count,rows[i].chalk??0);
        pack(m,transform);
      }
      for(let i=0;i<this.meshes.length;i++) {
        const m=this.meshes[i];m.visible=m.count>0;
        if(m.visible) m.instanceMatrix.needsUpdate=true;
        if(m.visible&&m.name==='village-run-rock'&&m.instanceColor) m.instanceColor.needsUpdate=true;
      }
      this.lamps.pick(p);
      let best=Infinity,second=Infinity,a=0,b=0;
      for(let i=0;i<this.lamps.count;i++) {
        const site=this.lamps.nearby[i];
        const d=(p.x-site.x)**2+(p.y-site.y)**2+(p.z-site.z)**2;
        if(d<best) {second=best;b=a;best=d;a=i;}
        else if(d<second) {second=d;b=i;}
      }
      for(let i=0;i<this.lights.length;i++) {
        const light=this.lights[i];light.position.copy(this.lamps.nearby[i?b:a]);
        light.intensity=4*(1-T.MathUtils.smoothstep(i?second:best,9**2,22**2));
      }
    }
    const wheel=this.batches.get('waterwheel');
    if(wheel?.visible) {
      // Rotate about the normalized axle, leaving the two uprights fixed.
      const a=time*.39,s=Math.sin(a),c=Math.cos(a),e=this.spin.elements;
      e[0]=e[5]=c;e[1]=s;e[4]=-s;e[12]=s*.5;e[13]=(1-c)*.5;
      for(let j=0;j<wheel.count;j++) wheel.setMatrixAt(j,this.wheel.multiplyMatrices(this.turning[j],this.spin));
      wheel.instanceMatrix.needsUpdate=true;
    }
  }
}
