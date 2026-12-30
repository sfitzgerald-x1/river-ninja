import * as T from 'three';
import { inkUniforms } from '../ink';
import { lightWash } from '../look/wash';
import type { Stem } from './stems';
import type { FoliageFade } from './foliageFade';
import { forestReach } from './range';
import { sendUsed } from './sendUsed';
import { crownEnd, crownWidth } from './crown';

// A section across the crotch is a disk cut by two parallel chords. Each
// of its three cells has six edges, just like a sprig. Neighbouring limbs
// actually share the chord, not three open tubes planted inside a cap.
const cells = [[13,0,1,6,7,8], [8,9,10,11,12,13], [1,2,3,4,5,6]];
const sides=14;
// First the soil and contact sleeve in metres; then the free length as a
// fraction. Keep the flare low even when a fit has raised the fork metres.
const levels=[-1,0,.13,.34,.63,1.08,1.48,1.8,-.19,-.43,-.66,-.86,-.96,0];
// The small silhouette has five rings plus the full crotch. Fold
// neighbouring samples together continuously before omitting their faces.
const paired=[0,1,1,4,4,4,7,7,10,10,10,10,10,13];
const neck=(levels.length-1)*sides;
const axis=(i:number)=>2*Math.PI*i/sides;

export function forkWood(source:T.BufferGeometry,limbs:T.Matrix4[]) {
  const xyz:number[]=[],target:number[]=[],uv:number[]=[],indices:number[]=[],section:number[]=[];
  // Rest shape, in metres, aligned with the crown. The two bottom rings
  // extend below and to the soil; the last one IS the three branch roots.
  for(let j=0;j<levels.length;j++) for(let i=0;i<sides;i++) {
    const a=axis(i), k=j*sides+i, next=j*sides+(i+1)%sides;
    const x=Math.sin(a),z=Math.cos(a),y=j<8 ? levels[j]-3 : -1.2*(1+levels[j]);
    const r=j<8 ? .23 : .17;
    xyz.push(x*r,j===levels.length-1 ? 0 : y,z*r);
    const to=paired[j],angle=axis(to===13 ? i : i-i%2);
    target.push(Math.sin(angle),to===13 ? -1 : levels[to],Math.cos(angle));
    uv.push(x,z);
    section.push(x,z,j,levels[j]);
    if(j) indices.push(k-sides,next-sides,k,k,next-sides,next);
  }
  const {position:p,crownTarget:q}=source.attributes;
  const point=new T.Vector3(), centre=new T.Vector3();
  for(const [spray,m] of limbs.entries()) {
    const cell=cells[spray],offset=xyz.length/3-6;
    // Rotate the six-sided socket to avoid twisting a face inside out.
    const ring=cell.map(i=>new T.Vector3().fromArray(xyz,(neck+i)*3));
    centre.set(0,0,0);for(const v of ring) centre.add(v);centre.multiplyScalar(1/6);
    let best=-Infinity,turn=0;
    for(let shift=0;shift<6;shift++) {
      let score=0;
      for(let i=0;i<6;i++) {
        const v=ring[(i+shift)%6].clone().sub(centre).normalize();
        score+=v.dot(point.fromBufferAttribute(p,i).transformDirection(m));
      }
      if(score>best) {turn=shift;best=score;}
    }
    // Narrow the first outgoing ring around its own centre so the combined
    // section of the sprays never balloons just past the fork.
    const first=new T.Vector3();
    for(let i=6;i<12;i++) first.add(point.fromBufferAttribute(p,i).applyMatrix4(m));
    first.multiplyScalar(1/6);
    // Start over the allotted sector, not over another limb. Bend out to
    // meet the unmodified next knot; even a low sideways fan starts uphill.
    const lift=centre.clone().sub(first).multiplyScalar(.4);
    lift.y=0;
    for(let i=6;i<p.count;i++) {
      point.fromBufferAttribute(p,i).applyMatrix4(m);
      if(i<12) point.lerp(first,.32).add(lift);
      xyz.push(point.x,point.y,point.z);
      // Keep the first two spans through the detail change. The original
      // reduction folds vertices into the old (now absent) socket.
      if(i>=18) point.fromBufferAttribute(q,i).applyMatrix4(m);
      target.push(point.x,point.y,point.z);
      // Carry the two transverse brush coordinates up each of its six
      // fibres. A pair of projections has no seam at angle zero.
      const a=axis(cell[(i+turn)%6]);
      section.push(0,0,-1,spray===0?1:0);
      uv.push(Math.sin(a),Math.cos(a));
    }
    for(const i of source.index!.array) indices.push(i<6 ? neck+cell[(i+turn)%6] : offset+i);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('crownTarget',new T.Float32BufferAttribute(target,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('section',new T.Float32BufferAttribute(section,4));
  g.setIndex(indices);g.computeVertexNormals();
  const far:number[]=[];
  function same(a:number,b:number) {
    return target[a*3]===target[b*3] && target[a*3+1]===target[b*3+1] && target[a*3+2]===target[b*3+2];
  }
  for(let k=0;k<indices.length;k+=3) {
    const a=indices[k],b=indices[k+1],c=indices[k+2];
    if(!same(a,b)&&!same(b,c)&&!same(c,a)) far.push(a,b,c);
  }
  return {geometry:g,far};
}

// A pose fixes all three forks. Two additional instance vectors carry the
// inverse-transformed foot and radius, burial depth, column and leader rise.
const stroke=`
  float reach=max(1.,length(instanceMatrix[0].xyz)/float(INK_CROWN_WIDTH));
  float range=distance(cameraPosition,instanceMatrix[3].xyz)/reach;
  float woodLOD=smoothstep(.55*float(INK_CROWN_END),float(INK_CROWN_END),range);
  transformed=mix(position,crownTarget,woodLOD);
  if(section.z>=0.) {
    float j=section.z, scale=length(instanceMatrix[0].xyz);
    float height=-foot.y*scale, column=measure.y;
    float lod=woodLOD;
    vec2 dir=mix(section.xy,crownTarget.xz,lod);
    float h=mix(section.w,crownTarget.y,lod);
    float u=j==13. ? 1. : j>=8. ? -h : 0.;
    float y=j==0. ? -measure.x : j>=8. ? mix(column,height,u) : h*column/1.8;
    float f=clamp(y/column,0.,1.);
    float twist=measure.w+.14*y;
    float a=atan(dir.x,dir.y)+twist;
    float ridge=smoothstep(-.18,.84,cos(4.*a));
    float root=1.-smoothstep(.0,.57,y);
    float fluting=.04*sin(5.*a+u*1.4)+.025*cos(9.*a-u);
    float belly=foot.w*(1.-.25*f+fluting)+root*(.015+.134*ridge)/scale;
    belly=min(belly,foot.w*(1.-.14*f)+.146/scale);
    float rim=clamp(foot.w*.74,.16,.18);
    float radius=mix(belly,rim*.81,u)+rim*.19*smoothstep(.75,1.,u);
    vec2 bow=vec2(sin(twist),cos(twist));
    vec2 axis=foot.xz*(1.-smoothstep(0.,1.,u)) + bow*foot.w*(.14*f+.14*sin(u*6.28))*(1.-u);
    transformed=vec3(axis.x+dir.x*radius,foot.y+y/scale,axis.y+dir.y*radius);
  } else if(section.w>.5) transformed.y*=measure.z;
  float rise=(transformed.y-foot.y)*length(instanceMatrix[0].xyz);
  vec2 along=section.z<0. ? uv : mix(section.xy,crownTarget.xz,woodLOD);
  fibre=vec4(along,rise,fract(dot(instanceMatrix[3].xz,vec2(.212,.351))));
  inkPos=transformed*.1;
`;

// Ink, not a repeating timber albedo. The same radial wash and full
// outline pressure cover the foot, the welded cells and every spray.
const bark=`
  float seed=fibre.w, h=fibre.z, phase=6.283*seed;
  vec2 brush=vec2(dot(fibre.xy,vec2(.61,.79)),dot(fibre.xy,vec2(-.79,.61)));
  // Vary the width of the stroke with pressure; the short, dry tips
  // follow a second course so they don't print parallel stripes.
  vec4 scar=texture2D(inkMap,vec2(.19*h+phase,.34*brush.y+seed));
  float twist=brush.x+.12*sin(h*1.8+phase+.52*scar.r)+.15*(scar.r-.5);
  vec4 hair=texture2D(inkMap,vec2(.117*h+phase,twist*.32+phase));
  vec4 dry=texture2D(inkMap,vec2(.31*h+seed,.79*brush.y+.13*hair.r+.055*sin(h*2.1+phase)));
  float breakUp=.83*(scar.r-.5)+.49*(hair.r-.5)+.24*(dry.a-.5);
  vec3 grainNormal=normal*mat3(viewMatrix);
  vec3 sun=normalize(vec3(-.2,.38,.9));
  #if NUM_DIR_LIGHTS > 0
    sun=directionalLights[0].direction*mat3(viewMatrix);
  #endif
  float rim=abs(dot(normalize(vViewPosition),normal));
  // Wrap some sky light round the side even on the backlit walk north.
  float wrap=dot(grainNormal,sun)+.42*dot(grainNormal.xz,vec2(-sun.z,sun.x));
  float lit=smoothstep(-.84,.6,wrap+.28+.74*breakUp);
  float value=mix(.35,1.53,smoothstep(.09,.93,fract(seed*7.32)));
  float split=smoothstep(.27,.75,hair.g+.55*(scar.r-.5));
  float veins=smoothstep(.63,.85,dry.g+.34*(scar.r-.33));
  vec3 wet=mix(vec3(.014,.011,.01),vec3(.087,.081,.075),lit);
  wet*=value*(.45+1.04*split)*(.58+.86*smoothstep(.24,.76,hair.r+.37*(dry.g-.5)));
  wet+=vec3(.14,.13,.11)*veins*(.37+.63*lit)*scar.r;
  float moss=smoothstep(.67,.86,scar.g+.28*hair.r-.34*h)*smoothstep(.55,.87,seed);
  wet=mix(wet,vec3(.064,.083,.041)*(.22+split),moss);
  wet+=vec3(.058,.053,.046)*lit*split*smoothstep(.83,.99,fract(seed*3.7))*(1.-rim);
  outgoingLight=wet*(.28+.79*smoothstep(.05,.82,rim))*(.8+.29*min(1.,outgoingLight.g));
`;

export interface Fork {
  stem:Stem; pose:T.Matrix4; anchor:T.Matrix4; low:boolean;
}

export class ForkStand {
  readonly meshes:T.InstancedMesh[]=[];
  private readonly data:{tree:Fork;foot:T.Vector4;measure:T.Vector4}[]=[];
  private readonly items:{mesh:T.InstancedMesh;foot:T.InstancedBufferAttribute;measure:T.InstancedBufferAttribute;slots:Fork[];dirty:boolean;valid:number}[]=[];
  constructor(trees:Fork[],limbs:T.Matrix4[],wood:T.BufferGeometry,fade:FoliageFade) {
    const {geometry,far}=forkWood(wood,limbs);
    const material=new T.MeshLambertMaterial({side:T.DoubleSide});
    const sharedInk=inkUniforms(material);
    material.defines={INK_BARK:1,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth,INK_FORK_WOOD:1};
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,sharedInk);
      const shared='varying vec4 fibre; varying vec3 inkPos;\n';
      shader.vertexShader=shared+'attribute vec4 section, foot, measure; attribute vec3 crownTarget;\n'+shader.vertexShader.replace('#include <project_vertex>',stroke+'\n#include <project_vertex>');
      shader.fragmentShader=shared+'uniform sampler2D inkMap;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',bark+'\n#include <opaque_fragment>');
      lightWash(shader,'forest',true);
    };
    fade.bindTree(material);
    for(const tree of trees) {
      const {stem,pose,anchor,low}=tree;
      const soil=new T.Vector3().setFromMatrixPosition(anchor);
      const scale=pose.getMaxScaleOnAxis(),dim=stem.box.getSize(new T.Vector3());
      const measure=new T.Vector4(soil.y-stem.box.min.y,stem.collidable ? stem.box.max.y-soil.y : 1.8,low?6.2/(stem.bark===2?8:9.1):1,stem.seed%53);
      const p=soil.applyMatrix4(pose.clone().invert());
      const foot=new T.Vector4(p.x,p.y,p.z,Math.min(dim.x,dim.z)*.5/scale);
      this.data.push({tree,foot,measure});
    }
    for(const reduced of [false,true]) {
      const g=reduced?new T.BufferGeometry():geometry;
      if(reduced) {
        for(const k of ['position','crownTarget','normal','uv','section'])g.setAttribute(k,geometry.attributes[k]);
        g.setIndex(far);
      }
      const attribute=()=>new T.InstancedBufferAttribute(new Float32Array(4*trees.length),4).setUsage(T.DynamicDrawUsage);
      const foot=attribute(),measure=attribute();
      g.setAttribute('foot',foot);g.setAttribute('measure',measure);
      const mesh=new T.InstancedMesh(g,material,trees.length);
      mesh.name='Fork wood '+(reduced?'far':'near');mesh.frustumCulled=false;mesh.receiveShadow=true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.visible=false;mesh.count=0;
      this.meshes.push(mesh);this.items.push({mesh,foot,measure,slots:[],dirty:false,valid:0});
    }
    wood.addEventListener('dispose',()=>{for(const m of this.meshes)m.geometry.dispose();material.dispose();});
  }
  update(eye:T.Vector3,survey:boolean) {
    for(const {mesh} of this.items) mesh.count=0;
    for(let j=0;j<this.data.length;j++) {
      const {tree,foot,measure}=this.data[j];
      if(!tree.stem.visible)continue;
      const a=tree.anchor.elements;
      if(!survey && (a[12]-eye.x)**2+(a[14]-eye.z)**2>forestReach**2)continue;
      const m=tree.pose.elements;
      const far=(m[12]-eye.x)**2+(m[13]-eye.y)**2+(m[14]-eye.z)**2>(crownEnd+2)**2;
      const item=this.items[+far],i=item.mesh.count++;
      if(item.slots[i]===tree) continue;
      item.slots[i]=tree;item.dirty=true;
      item.mesh.setMatrixAt(i,tree.pose);
      item.foot.setXYZW(i,foot.x,foot.y,foot.z,foot.w);
      item.measure.setXYZW(i,measure.x,measure.y,measure.z,measure.w);
    }
    for(const item of this.items) {
      item.mesh.visible=item.mesh.count>0;
      if(!item.dirty && item.mesh.count<=item.valid)continue;
      item.valid=item.mesh.count;
      sendUsed(item.mesh.instanceMatrix,item.valid);
      sendUsed(item.foot,item.valid);
      sendUsed(item.measure,item.valid);
      item.dirty=false;
    }
  }
}
