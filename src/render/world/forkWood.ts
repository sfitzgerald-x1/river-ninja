import * as T from 'three';
import { inkUniforms } from '../ink';
import { lightWash } from '../look/wash';
import type { Stem } from './stems';
import type { FoliageFade } from './foliageFade';
import { forestReach } from './range';
import { sendUsed } from './sendUsed';
import { crownEnd, crownWidth } from './crown';
import { fanJoin } from './fanJoin';
import { sakuraFork } from './sakura';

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

function trunk() {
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
  return {xyz,target,uv,indices,section};
}

export function forkWood(source:T.BufferGeometry,limbs:T.Matrix4[]) {
  const {xyz,target,uv,indices,section}=trunk();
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
  return finish({xyz,target,uv,indices,section});
}

function finish({xyz,target,uv,indices,section}:ReturnType<typeof trunk>) {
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

// The maze fan uses a single sprig with seven or nine outstretched arms.
// Great cherries have three or four separately transformed sprigs. Keep
// the existing paint/shadow matrices for every petal and upper twig.
export const fanUnit=.145;
export function cherryWood(source:T.BufferGeometry,limbs:T.Matrix4[],wall=false) {
  const buffers=trunk(),{xyz,target,uv,section,indices}=buffers;
  const maze=!limbs.length, roots:number[]=[];
  const {position:p,crownTarget:q}=source.attributes;
  const point=(i:number)=>new T.Vector3().fromArray(xyz,i*3);
  const fan=new T.Matrix4().makeScale(1/fanUnit,1/fanUnit,1/fanUnit).setPosition(0,-sakuraFork/fanUnit,0);
  for(const m of maze?[fan]:limbs) {
    const offset=xyz.length/3;
    // Locate every stroke starting at the shared fork by its UV reset,
    // not the number of subdivisions in a brush or a cultivar.
    const starts:number[]=[];
    for(let k=0;k<p.count;k+=6) {
      if(source.attributes.uv.getY(k)!==0) continue;
      const c=new T.Vector3();
      for(let i=k;i<k+6;i++) c.add(new T.Vector3().fromBufferAttribute(p,i));
      if(c.multiplyScalar(1/6).applyMatrix4(m).lengthSq()<1e-8) starts.push(k);
    }
    if(starts.length!==(maze?(wall?10:8):1)) throw new Error('Unexpected cherry fork layout');
    const drop=new Set<number>();
    for(const k of starts) {
      roots.push(offset+k+6);
      for(let i=k;i<k+6;i++)drop.add(i);
    }
    for(let i=0;i<p.count;i++) {
      const v=new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(m);
      xyz.push(...v.toArray());target.push(...v.fromBufferAttribute(q,i).applyMatrix4(m).toArray());
      section.push(0,0,-1,0);
      const a=2*Math.PI*(i%6)/6;uv.push(Math.sin(a),Math.cos(a));
    }
    const index=source.index!;
    for(let i=0;i<index.count;i+=3) {
      const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
      if(!drop.has(a)&&!drop.has(b)&&!drop.has(c))indices.push(offset+a,offset+b,offset+c);
    }
  }
  const {sections,roots:ordered}=fanJoin(Array.from({length:sides},(_,i)=>neck+i),roots,point,i=>{
    const v=point(i).multiplyScalar(.43),k=xyz.length/3;
    const x=uv[2*i]*.43,z=uv[2*i+1]*.43;
    xyz.push(...v.toArray());target.push(x,-1,z);section.push(x,z,13,0);
    uv.push(x,z);return k;
  },indices);
  for(const [j,k] of ordered.entries()) {
    const cell=sections[j];
    const seat=cell.reduce((v,i)=>v.add(point(i)),new T.Vector3()).multiplyScalar(1/cell.length);
    for(let r=0;r<2;r++) {
      const start=k+r*6, centre=new T.Vector3();
      for(let i=start;i<start+6;i++)centre.add(point(i));
      centre.multiplyScalar(1/6);
      for(let i=start;i<start+6;i++) {
        const v=point(i).sub(centre);
        const width=maze?(j?.043:.067):(j?.066:.093);
        v.multiplyScalar(Math.min(1,width*(1+.18*r)/v.length()));
        const root=centre.clone().lerp(seat,r?.12:.48);
        root.y=centre.y;
        v.add(root);v.y=Math.max(v.y,r?.093:.048);
        v.toArray(xyz,i*3);
        // Far: collapse the second section to its next knot and pair facets
        // on the first, without a single change to the rim or chords.
        if(maze) point(r ? k+12+i-start-(i-start)%2 : i-(i-start)%2).toArray(target,i*3);
        else v.toArray(target,i*3);
        uv[2*i]=T.MathUtils.clamp(v.x/.17,-1,1);uv[2*i+1]=T.MathUtils.clamp(v.z/.17,-1,1);
      }
    }
  }
  return finish(buffers);
}

// A pose fixes all three forks. Two additional instance vectors carry the
// inverse-transformed foot and radius, burial depth, column and leader rise.
const stroke=`
  float reach=max(1.,length(instanceMatrix[0].xyz)/float(INK_CROWN_WIDTH));
  #ifdef INK_GREAT_FORK
    reach=2.3;
  #endif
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
    float twist=mod(measure.w,64.)+.14*y;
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
    #ifdef INK_SAKURA
      // These trunks screen the maze paths up to 1.8 or 2.2 m. Keep the
      // contact sleeve inside the old cylinder, including its root flutes.
      // Above the shoulder follow the old S or hooked elbow to the socket.
      float old=step(0.,foot.x), bent=step(2.,-foot.x/foot.w);
      float wave=sin(3.141593*u);
      float bend=mix(mix(.02,-.19*sin(6.4*u),bent),-.09*sin(5.*u),old);
      axis=foot.xz*(1.-smoothstep(0.,1.,u))+2.*foot.w*wave*vec2(bend,.12*cos(6.*u));
      float sleeve=.987+.17*fluting-root*(.128-.14*ridge)-.214*smoothstep(.82,1.,f);
      radius=mix(min(.998,sleeve)*foot.w,rim,u);
    #endif
    transformed=vec3(axis.x+dir.x*radius,foot.y+y/scale,axis.y+dir.y*radius);
  } else if(section.w>.5) transformed.y*=measure.z;
  #ifdef INK_SAKURA
    // Preserve the original shear above the fork and the exact original
    // instance translation used by the maze's all-or-nothing opening.
    if(section.z<0.) {
      float reachUp=transformed.y*${fanUnit/sakuraFork};
      transformed.xz-=.35*foot.xz*reachUp;
      transformed.y=-foot.y*reachUp;
    }
    transformed-=vec3(foot.x*.35,foot.y,foot.z*.35);
  #endif
  float rise=(transformed.y-foot.y)*length(instanceMatrix[0].xyz);
  vec2 along=section.z<0. ? uv : mix(section.xy,crownTarget.xz,woodLOD);
  #ifdef INK_SAKURA
    rise=transformed.y*length(instanceMatrix[0].xyz);
  #endif
  // Carry the cherry wash in the seed's spare range. No extra program
  // or instance stream for the road trees, which share the maple shader.
  float stamp=fract(dot(instanceMatrix[3].xz,vec2(.212,.351)));
  fibre=vec4(along,rise,measure.w>=64. ? -1.-stamp : stamp);
  inkPos=transformed*.1;
`;

// Ink, not a repeating timber albedo. The same radial wash and full
// outline pressure cover the foot, the welded cells and every spray.
const bark=`
  bool blossom=fibre.w<0.;
  float seed=blossom ? -1.-fibre.w : fibre.w, h=fibre.z, phase=6.283*seed;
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
  if(blossom) {
    // Lift the deep wash without bleaching the silhouette. Roll off the
    // brightest dry strokes before laying the same dark rim over them.
    float pigment=dot(wet,vec3(.35,.55,.1));
    float umber=.018+.061*pigment/(.065+pigment);
    wet=vec3(1.12,.76,.65)*umber*(.83+.31*split+.13*veins);
  }
  outgoingLight=wet*(.28+.79*smoothstep(.05,.82,rim))*(.8+.29*min(1.,outgoingLight.g));
  #if !defined(INK_SAKURA) && !defined(INK_GREAT_FORK)
    // The crown shades the limbs of ordinary three-spray hardwoods. The shared rim is y=0
    // in this space on both tiers. Keep the wash still when the camera moves.
    vec3 crown=inkPos*17.;
    vec2 w=crown.xz+vec2(.34,-.23)*crown.y;
    float pool=sin(w.x*1.64+.71*w.y+phase)+.81*cos(2.13*w.y-.53*w.x);
    float openSky=smoothstep(.14,1.55,pool);
    float cover=smoothstep(-.54,1.36,crown.y+.19*pool);
    float underside=smoothstep(-.71,.63,-grainNormal.y);
    outgoingLight*=1.-cover*(.455+.33*underside-.36*openSky)*vec3(.97,1.,.93);
  #endif
`;

export interface Fork {
  stem:Stem; pose:T.Matrix4; anchor:T.Matrix4; low:boolean;
}

export class ForkStand {
  readonly meshes:T.InstancedMesh[]=[];
  private readonly data:{tree:Fork;foot:T.Vector4;measure:T.Vector4}[]=[];
  private readonly items:{mesh:T.InstancedMesh;foot:T.InstancedBufferAttribute;measure:T.InstancedBufferAttribute;slots:Fork[];dirty:boolean;valid:number}[]=[];
  constructor(trees:Fork[],limbs:T.Matrix4[],wood:T.BufferGeometry,fade:FoliageFade,private readonly fan?:'trail'|'wall'|'great') {
    const {geometry,far}=fan?cherryWood(wood,limbs,fan==='wall'):forkWood(wood,limbs);
    const material=new T.MeshLambertMaterial({side:T.DoubleSide});
    const sharedInk=inkUniforms(material);
    material.defines={INK_BARK:1,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth,INK_FORK_WOOD:1};
    if(fan) material.defines[fan==='great'?'INK_GREAT_FORK':'INK_SAKURA']=1;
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
      const measure=new T.Vector4(soil.y-stem.box.min.y,stem.collidable ? stem.box.max.y-soil.y : 1.8,low?6.2/(stem.bark===2?8:9.1):1,stem.seed%53+(stem.bark===2?64:0));
      if(fan && fan!=='great') {
        // Relative to the old sheared socket: 65% of the elbow lives in
        // the translation, the remaining 35% in the vertical basis.
        soil.addScaledVector(stem.elbow,-.35);
        soil.y-=stem.top-.08-anchor.elements[13];
      }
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
      const far=(m[12]-eye.x)**2+(m[13]-eye.y)**2+(m[14]-eye.z)**2>((crownEnd+2)*(this.fan==='great'?2.3:1))**2;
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
