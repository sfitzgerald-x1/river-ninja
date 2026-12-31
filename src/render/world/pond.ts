import * as T from 'three';
import { crestWash } from './falls';
import { withNib } from '../ink/nib';
import { reserveSurface } from '../look/powder';
import { shadowVertex, cast, shadowFragment } from './pigment';
import type { Fall, River } from '../../core/contract';
import type { Grove } from './grove';
import { riverGeometry } from './river';
import type * as GardenBundle from './gardenBundle';
import { confluence, fanWash, moatStrip, mouthWash } from './confluence';
import type { Heightfield } from '../../core/terrain';
import type { MirrorSight } from './mirrorSight';
import { MirrorWindow } from './mirrorWindow';
import { stillRead } from './oneCopy';

type GardenArt=Pick<typeof GardenBundle,'gardenSurface'|'gardenWater'|'joinedCourses'|'joinedWash'>;

export const stillWater=(r:River)=>r.flow===0 && r.points.some(p=>p.x!==r.points[0].x || p.y!==r.points[0].y) && r.surfaceY.every(y=>y===r.surfaceY[0]);

// The ring's enclosing box includes the whole dry fort. Group neighbouring
// triangles at load time, retaining even the mitres and rounded end caps.
function reaches(g:T.BufferGeometry) {
  const boxes:T.Box3[]=[], point=new T.Vector3(), triangle=new T.Box3(), union=new T.Box3();
  const index=g.index!, position=g.attributes.position;
  for(let i=0;i<index.count;i+=3) {
    triangle.makeEmpty();
    for(let j=0;j<3;j++) triangle.expandByPoint(point.fromBufferAttribute(position,index.getX(i+j)));
    const last=boxes.at(-1);
    if(last) {
      union.copy(last).union(triangle);
      if(union.max.x-union.min.x<=12 && union.max.z-union.min.z<=12) {
        last.copy(union);continue;
      }
    }
    boxes.push(triangle.clone());
  }
  return boxes;
}

// A small, unlit mirror of the actual shoreline, not a second game render.
// Borrow rigid geometry and alpha masks. Omit characters, shadows, particles,
// undergrowth and the water itself. No render recursion or scene visibility edits.
export class Pond {
  readonly strips:{mesh:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;mouth:ReturnType<typeof confluence>;reaches?:T.Box3[]}[]=[];
  get mesh() { return this.strips[0].mesh; }
  get mouth() { return this.strips[0].mouth; }
  private readonly target=new T.WebGLRenderTarget(448,256);
  private readonly scene=new T.Scene();
  private readonly mirror=new T.Group();
  private readonly window=new MirrorWindow();
  private readonly patches=new Map<T.BufferGeometry,T.Box3[]>();
  private readonly materials=new Set<T.ShaderMaterial>();
  private readonly last=new T.Matrix4().makeScale(0,0,0);
  private readonly vp=new T.Matrix4();
  private readonly frustum=new T.Frustum();
  private readonly y:number;
  private readonly bole=new T.CylinderGeometry(.43,.5,1,7).translate(0,.5,0);

  /** Only the King's two strips share a pass. Preserve each mouth and its own wash. */
  static planes(still:readonly River[],field:T.Texture,rivers:readonly River[],terrain?:Heightfield,falls?:readonly Fall[],garden?:GardenArt) {
    const ring=still.find(r=>moatStrip(r,'ring'));
    const east=ring && still.find(r=>r.surfaceY[0]===ring.surfaceY[0] && moatStrip(r,'east'));
    const joined=garden?.joinedCourses(still);
    return still.filter(r=>r!==east && (!joined || joined.indexOf(r)<=0)).map(r=>{
      const pond=new Pond(r,field,rivers,terrain,falls,garden,r===joined?.[0]);
      if(r===ring && east) pond.addStrip(east,field,rivers,terrain,falls);
      return pond;
    });
  }

  constructor(r:River, field:T.Texture,rivers:readonly River[]=[],terrain?:Heightfield,falls?:readonly Fall[],garden?:GardenArt,joined=false) {
    this.y=r.surfaceY[0];
    this.mirror.scale.y=-1;
    this.mirror.position.y=2*this.y;
    this.scene.add(this.mirror);
    this.scene.background=new T.Color('#dae3e0');
    this.addStrip(r,field,rivers,terrain,falls,garden,joined);
  }

  private addStrip(r:River,field:T.Texture,rivers:readonly River[],terrain?:Heightfield,falls?:readonly Fall[],garden?:GardenArt,joined=false) {
    const mouth=joined?undefined:terrain && confluence(r,rivers,terrain,falls);
    const geometry=garden&&joined?garden.gardenSurface(this.y):riverGeometry(r);
    const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
      fog:true, side:T.DoubleSide, lights:!!mouth,
      defines:{MOUTH:!!mouth},
      uniforms:{...mouth?.uniforms,...(mouth && T.UniformsUtils.clone(T.UniformsLib.lights)),...T.UniformsUtils.clone(T.UniformsLib.fog),time:{value:0},pool:{value:this.target.texture},field:{value:field}},
      vertexShader:`#include <fog_pars_vertex>
        ${mouth?shadowVertex:''}
        ${joined?'attribute vec2 bank; varying vec2 vBank;':''}
        varying vec4 clip;
        varying vec3 p;
        void main(){
          ${joined?'vBank=bank;':''}
          p=position;
          vec4 mvPosition=modelViewMatrix*vec4(p,1.);
          gl_Position=clip=projectionMatrix*mvPosition;
          #include <fog_vertex>
          ${mouth?cast:''}
        }`,
      fragmentShader:`#include <fog_pars_fragment>
        ${joined?'varying vec2 vBank;':''}
        uniform sampler2D pool,field;
        uniform bool inkPass;
        uniform float time;
        ${crestWash}
        ${mouth?.fan ? fanWash : mouthWash}
        varying vec4 clip;
        varying vec3 p;
        ${mouth?shadowFragment:''}
        void main(){
          vec2 uv=clip.xy/clip.w*.5+.5;
          vec2 brush=texture2D(field,p.xz*vec2(.051,.42)+time*vec2(.012,-.044)).rg-.5;
          vec2 locus=fract(p.xz*.153)-.5;
          vec2 seed=texture2D(field,floor(p.xz*.153)*.071).rg;
          float phase=fract(time*.21+seed.x*9.);
          float r=length(locus-(seed-.5)*.35);
          float wave=r-.33*phase;
          float circle=(1.-smoothstep(.001,.005+fwidth(r),abs(wave)))*sin(phase*3.1416);
          circle*=smoothstep(.35,.63,brush.g+.5)*smoothstep(.35,.65,seed.y);
          float ripple=.38*sin(62.*wave)*exp(-abs(wave)*42.)+sin(p.z*12.+brush.r*5.-time*1.8)*.28;
          vec2 delta=vec2(brush.g*.009,brush.r*.025+.012*ripple);
          vec3 image=texture2D(pool,clamp(uv+delta,.002,.998)).rgb;
          float glancing=1.-abs(normalize(cameraPosition-p).y);
          vec3 water=mix(vec3(.041,.157,.176),vec3(.26,.414,.42),.56+brush.r);
          vec3 tint=mix(water,image,.41+glancing*.31);${garden ? joined ? garden.joinedWash : garden.gardenWater(r) : ''}
          tint+=vec3(.13,.16,.19)*brush.g;
          tint+=vec3(.83,.85,.79)*(.32*circle+.26*smoothstep(.27,.43,brush.g+ripple*.12));
          ${joined?`float line=max(.055,1.25*fwidth(vBank.x));
          tint=mix(vec3(.016,.037,.029),tint,smoothstep(0.,line,vBank.x));`:''}
          float nib=1.;
          #ifdef MOUTH
            tint=confluence(tint,p.xz,true,nib)*shadowTint();
          #endif
          gl_FragColor=vec4(tint,inkPass?nib:1.);
          #include <fog_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    withNib(mesh.material);
    if(mouth) {
      mesh.receiveShadow=true;
      reserveSurface(mesh.material,'river');
    }
    stillRead(geometry); // (cut up into reaches when he first comes near it)
    this.strips.push({mesh,mouth,reaches:joined||moatStrip(r,'ring')?reaches(geometry):undefined});
  }

  private wash(tint:T.Color, map:T.Texture|null=null) {
    const material=new T.ShaderMaterial({
      defines:map?{LEAF:1}:{}, uniforms:{plane:{value:this.y},tone:{value:tint},mask:{value:map}}, side:T.DoubleSide,
      vertexShader:`varying vec2 card; varying vec3 p;
        void main(){
          vec4 v=vec4(position,1.);
          #ifdef USE_INSTANCING
            v=instanceMatrix*v;
          #endif
          card=uv; p=(modelMatrix*v).xyz;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,
      fragmentShader:`uniform float plane; uniform vec3 tone; uniform sampler2D mask;
        varying vec2 card; varying vec3 p;
        void main(){
          if(p.y>plane) discard;
          #ifdef LEAF
            if(texture2D(mask,card).a<.33) discard;
          #endif
          gl_FragColor=vec4(mix(tone,vec3(.6,.69,.72),smoothstep(19.,99.,distance(cameraPosition,p))),1.);
        }`,
    });
    this.materials.add(material);
    return material;
  }

  shore(mesh:T.Mesh, terrain=false) {
    const g=mesh.geometry;
    if(!g.boundingBox) g.computeBoundingBox();
    mesh.updateMatrix();
    const bank=g.boundingBox!.clone().applyMatrix4(mesh.matrix).expandByScalar(42);
    if(!this.strips.some(s=>bank.intersectsBox(s.mesh.geometry.boundingBox!))) return;
    // Positions only: the wash reads no normals, and banks with and without them shared no program.
    const shape=new T.BufferGeometry().setAttribute('position',g.attributes.position).setIndex(g.index);
    shape.boundingBox=g.boundingBox; shape.boundingSphere=g.boundingSphere;
    shape.setDrawRange(g.drawRange.start,g.drawRange.count);
    const proxy=new T.Mesh(shape,this.wash(new T.Color(terrain?'#526356':'#414451')));
    proxy.position.copy(mesh.position);
    this.mirror.add(proxy);
    this.window.shore(proxy);
  }

  forest(grove:Grove) {
    const p=new T.Vector3();
    const local=(m:T.Matrix4)=>{
      p.setFromMatrixPosition(m);
      for(const s of this.strips) if(s.mesh.geometry.boundingBox!.distanceToPoint(p)<24) return true;
      return false;
    };
    const visible=grove.stems.filter(stem=>stem.active).map(stem=>stem.silhouette).filter(local);
    const batch=(g:T.BufferGeometry,m:T.ShaderMaterial,transforms:T.Matrix4[])=>{
      const mesh=new T.InstancedMesh(g,m,transforms.length);
      transforms.forEach((t,i)=>mesh.setMatrixAt(i,t));
      this.mirror.add(mesh);
      this.window.forest(mesh);
    };
    batch(this.bole,this.wash(new T.Color('#30282a')),visible);
    grove.reflect((mesh,matrices)=>{
      const rows=matrices.filter(local);
      if(!rows.length) return;
      const ink=mesh.material as T.MeshLambertMaterial;
      batch(mesh.geometry,this.wash(ink.color,ink.alphaTest?ink.map:null),rows);
    });
    this.last.makeScale(0,0,0);
  }

  /** Warm the same scene and render target that will draw the reflection. */
  warmExtra() { return { scene:this.scene, target:this.target }; }

  update(renderer:T.WebGLRenderer,camera:T.Camera,time:number,sight?:MirrorSight) {
    for(const s of this.strips) s.mesh.material.uniforms.time.value=time;
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(this.last.equals(this.vp)) return;
    this.frustum.setFromProjectionMatrix(this.vp);
    const proof=sight && camera instanceof T.PerspectiveCamera && camera.near<=.1 && camera.fov<=80 &&
      camera.aspect<=3 && camera.zoom>=1 && !camera.parent && !camera.view?.enabled && !camera.filmOffset;
    this.window.begin();
    let visible=false;
    for(const s of this.strips) {
      let inView=this.frustum.intersectsBox(s.mesh.geometry.boundingBox!);
      if(inView && s.reaches) {
        inView=false;
        for(const box of s.reaches) if(this.frustum.intersectsBox(box)) { inView=true;break; }
      }
      if(inView && proof) {
        const g=s.mesh.geometry;
        if(sight.hidden(camera.position,g.boundingBox!)) inView=false;
        else {
          // Build once on first use, after any cut where running water joins the pool.
          let boxes=this.patches.get(g);
          if(!boxes) this.patches.set(g,boxes=reaches(g));
          inView=false;
          let on=false;
          for(const box of boxes) if(this.frustum.intersectsBox(box)) {
            const hidden=sight.hidden(camera.position,box,on);
            on=true;
            if(hidden) continue;
            this.window.include(box,this.vp);
            inView=true;
          }
        }
      }
      s.mesh.visible=inView;
      visible ||= inView;
    }
    if(!visible) { this.last.copy(this.vp);return; }
    this.mirror.updateMatrix();
    this.window.pack(this.vp,this.mirror.matrix);
    const target=renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene,camera);
      this.last.copy(this.vp);
    } finally { renderer.setRenderTarget(target); }
  }

  dispose() {
    this.bole.dispose(); this.target.dispose();
    for(const m of this.materials) m.dispose();
    for(const m of this.mirror.children) if(m instanceof T.InstancedMesh) m.dispose();
      else if(m instanceof T.Mesh) m.geometry.dispose();
  }
}
