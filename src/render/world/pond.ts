import * as T from 'three';
import { crestWash } from './falls';
import { withNib } from '../ink/nib';
import type { Fall, River } from '../../core/contract';
import type { Grove } from './grove';
import { riverGeometry } from './river';
import { confluence, fanWash, mouthWash } from './confluence';
import type { Heightfield } from '../../core/terrain';

export const stillWater=(r:River)=>r.flow===0 && r.points.some(p=>p.x!==r.points[0].x || p.y!==r.points[0].y) && r.surfaceY.every(y=>y===r.surfaceY[0]);

// A small, unlit mirror of the actual shoreline, not a second game render.
// Borrow rigid geometry and alpha masks. Omit characters, shadows, particles,
// undergrowth and the water itself. No render recursion or scene visibility edits.
export class Pond {
  readonly mesh:T.Mesh<T.BufferGeometry,T.ShaderMaterial>;
  private readonly target=new T.WebGLRenderTarget(448,256);
  private readonly scene=new T.Scene();
  private readonly mirror=new T.Group();
  private readonly materials=new Set<T.ShaderMaterial>();
  private readonly last=new T.Matrix4().makeScale(0,0,0);
  private readonly vp=new T.Matrix4();
  private readonly frustum=new T.Frustum();
  private readonly bounds:T.Box3;
  private readonly y:number;
  private readonly bole=new T.CylinderGeometry(.43,.5,1,7).translate(0,.5,0);

  readonly mouth:ReturnType<typeof confluence>;
  constructor(r:River, field:T.Texture,rivers:readonly River[]=[],terrain?:Heightfield,falls?:readonly Fall[]) {
    this.mouth=terrain && confluence(r,rivers,terrain,falls);
    this.y=r.surfaceY[0];
    this.mirror.scale.y=-1;
    this.mirror.position.y=2*this.y;
    this.scene.add(this.mirror);
    this.scene.background=new T.Color('#dae3e0');
    const geometry=riverGeometry(r);
    this.bounds=geometry.boundingBox!;
    this.mesh=new T.Mesh(geometry,new T.ShaderMaterial({
      fog:true, side:T.DoubleSide,
      defines:{MOUTH:!!this.mouth},
      uniforms:{...this.mouth?.uniforms,...T.UniformsUtils.clone(T.UniformsLib.fog),time:{value:0},pool:{value:this.target.texture},field:{value:field}},
      vertexShader:`#include <fog_pars_vertex>
        varying vec4 clip;
        varying vec3 p;
        void main(){
          p=position;
          vec4 mvPosition=modelViewMatrix*vec4(p,1.);
          gl_Position=clip=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader:`#include <fog_pars_fragment>
        uniform sampler2D pool,field;
        uniform bool inkPass;
        uniform float time;
        ${crestWash}
        ${this.mouth?.fan ? fanWash : mouthWash}
        varying vec4 clip;
        varying vec3 p;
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
          vec3 tint=mix(water,image,.41+glancing*.31);
          tint+=vec3(.13,.16,.19)*brush.g;
          tint+=vec3(.83,.85,.79)*(.32*circle+.26*smoothstep(.27,.43,brush.g+ripple*.12));
          float nib=1.;
          #ifdef MOUTH
            tint=confluence(tint,p.xz,true,nib);
          #endif
          gl_FragColor=vec4(tint,inkPass?nib:1.);
          #include <fog_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    withNib(this.mesh.material);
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
    if(!g.boundingBox!.clone().applyMatrix4(mesh.matrix).expandByScalar(42).intersectsBox(this.bounds)) return;
    const proxy=new T.Mesh(g,this.wash(new T.Color(terrain?'#526356':'#414451')));
    proxy.position.copy(mesh.position);
    this.mirror.add(proxy);
  }

  forest(grove:Grove) {
    const p=new T.Vector3();
    const local=(m:T.Matrix4)=>this.bounds.distanceToPoint(p.setFromMatrixPosition(m))<24;
    const visible=grove.stems.filter(stem=>stem.active).map(stem=>stem.silhouette).filter(local);
    const batch=(g:T.BufferGeometry,m:T.ShaderMaterial,transforms:T.Matrix4[])=>{
      const mesh=new T.InstancedMesh(g,m,transforms.length);
      transforms.forEach((t,i)=>mesh.setMatrixAt(i,t));
      this.mirror.add(mesh);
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

  update(renderer:T.WebGLRenderer,camera:T.Camera,time:number) {
    this.mesh.material.uniforms.time.value=time;
    this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(this.last.equals(this.vp) || !this.frustum.setFromProjectionMatrix(this.vp).intersectsBox(this.bounds)) return;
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
  }
}
