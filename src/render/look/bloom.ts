import * as T from 'three';
import type {CharacterView,ProjectileView} from '../../core/contract';
import type {Look} from './state';

// A flame is transparent: its depth is often the wall behind it. Bound the
// colour key by the live emitter's ray instead of lighting that whole wall.
export class Emitters {
  fire=new T.Vector4(0,0,0,0);
  steel=new T.Vector4(0,0,0,0);
  bolts=Array.from({length:6},()=>new T.Vector4());
  count={value:0};
  sync(lamp?:T.PointLight,actors?:readonly CharacterView[],shots?:readonly ProjectileView[],tips?:ReadonlyMap<number,T.Vector3>){
    this.fire.w=this.steel.w=0;
    if(lamp && lamp.intensity>0){
      const scale=lamp.distance/5;
      this.fire.set(lamp.position.x,lamp.position.y-.22*scale,lamp.position.z,.69*scale);
    }
    let n=0;
    if(actors) for(const a of actors){
      if(a.kind==='player'){
        if(a.anim==='chargeWindup' && a.charge>.1) this.steel.set(a.pos.x,a.pos.y+1,a.pos.z,2.25);
        if(!tips?.size) break;
      }
      if(a.ninjaClass==='sorcerer' && a.castPhase==='charge' && !a.hidden && a.hp>0 && n<this.bolts.length){
        const tip=tips?.get(a.id);
        if(tip) this.bolts[n++].set(tip.x,tip.y,tip.z,.45+.6*(a.castT??0));
      }
    }
    if(shots && n<this.bolts.length) for(const s of shots) if(s.kind==='fireBolt' && !s.stuck){
      this.bolts[n++].set(s.pos.x,s.pos.y,s.pos.z,.8);
      if(n===this.bolts.length) break;
    }
    this.count.value=n;
  }
}

// Nine pigment taps per cell. The seed pass is 1/36 the scene area and
// sees current pigment only, before paint, paper, fog, flakes or TAA.
const sources=`
  varying vec2 st;
  uniform sampler2D pigment, depthMap, lamps;
  uniform vec2 planes,span,pixel;
  uniform vec4 lampBox,fire,steel,bolts[6];
  uniform int boltCount;
  uniform mat4 eye;
  bool inside(vec4 source,vec3 ray,float z){
    vec3 v=source.xyz-eye[3].xyz;
    float d=dot(v,ray)/dot(ray,ray);
    return source.w>0. && d>0. && d<z+source.w && distance(ray*d,v)<source.w;
  }
  vec4 source(vec2 uv){
    vec4 ink=texture2D(pigment,uv);
    vec3 c=ink.rgb;
    bool gold=c.r>.47 && c.g>.12 && c.r>1.07*c.g && c.g>1.75*c.b;
    bool spell=boltCount>0 && c.b>.12 && c.b>1.65*c.g && c.b>1.13*c.r && c.r>.025;
    // The heated core is pale gold. Exclude the orange hull, brass and
    // buckles, even on other tagged costumes behind the charging player.
    bool blade=steel.w>0. && abs(ink.a*255.-252.)<.55 && c.r>.8 && c.g>.63 && c.g>1.5*c.b;
    if(!gold && !spell && !blade) return vec4(0.);
    float depth=texture2D(depthMap,uv).r;
    float z=planes.x*planes.y/mix(planes.y,planes.x,depth);
    vec3 ray=mat3(eye)*vec3((uv-.5)*span,-1.);
    if(spell){
      for(int i=0;i<boltCount;i++) if(inside(bolts[i],ray,z)) return vec4(0.,0.,1.,0.);
    }
    if(blade && distance(eye[3].xyz+ray*z,steel.xyz)<steel.w) return vec4(0.,0.,0.,1.);
    if(gold){
      if(c.r>.72 && inside(fire,ray,z)) return vec4(0.,1.,0.,0.);
      vec3 p=eye[3].xyz+ray*z;
      vec2 at=(p.xz-lampBox.xy)*lampBox.zw;
      vec4 f=textureLod(lamps,at,0.);
      // Lanterns peak at .82–.87. Reject the shoulder of a brighter hearth
      // where firelit wood can have the same colour, flux and height.
      if(f.b>.73 && f.b<.88 && abs(127.5*f.a-10.-p.y)<.56 && c.r>2.8*c.b){
        vec2 stepUV=1.25*lampBox.zw;
        vec2 x=vec2(stepUV.x,0.),y=vec2(0.,stepUV.y);
        float peak=max(max(textureLod(lamps,at+x,0.).b,textureLod(lamps,at-x,0.).b),
                       max(textureLod(lamps,at+y,0.).b,textureLod(lamps,at-y,0.).b));
        if(peak<f.b+.036) return vec4(1.,0.,0.,0.);
      }
    }
    return vec4(0.);
  }
  void main(){
    vec4 sum=vec4(0.);
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++) sum+=source(st+2.*vec2(i,j)*pixel);
    gl_FragColor=min(sum*vec4(.45,.72,.62,1.),vec4(1.));
  }`;

// The wide lobe lives at 1/144 the area. Integrate concentric falloffs
// there rather than taking sparse, widely spaced taps on the final image.
const diffuse=`
  varying vec2 st;
  uniform sampler2D seeds;
  void main(){
    vec2 size=vec2(textureSize(seeds,0));
    float stepSize=max(1.,size.y/27.);
    float lod=log2(stepSize);
    vec3 glow=vec3(0.);
    float mass=0.;
    for(int i=-4;i<=4;i++) for(int j=-4;j<=4;j++){
      vec2 offset=vec2(i,j);
      float w=exp(-.205*dot(offset,offset));
      vec2 uv=st+offset*stepSize/size;
      if(all(lessThan(abs(uv-.5),vec2(.5)))) glow+=w*textureLod(seeds,uv,lod).rgb;
      mass+=w;
    }
    // Steel throws a much shorter glint than the firelight.
    float steel=0.;
    for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){
      vec2 uv=st+vec2(i,j)*(.45*stepSize)/size;
      steel+=textureLod(seeds,uv,max(.5,lod-1.)).a;
    }
    gl_FragColor=sqrt(vec4(glow/mass,steel/9.));
  }`;

export class Bloom {
  readonly target=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  readonly wash:{scene:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;target:T.WebGLRenderTarget};
  readonly scene:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;
  private eye={value:new T.Matrix4()};
  constructor(look:Look,quad:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>){
    const mat=quad.material,{pigment,depthMap,pixel,span,planes}=mat.uniforms;
    const {fire,steel,bolts,count}=look.emitters!;
    this.scene=new T.Mesh(quad.geometry,new T.ShaderMaterial({
      vertexShader:mat.vertexShader,fragmentShader:sources,depthTest:false,depthWrite:false,
      uniforms:{pigment,depthMap,pixel,span,planes,eye:this.eye,fire:{value:fire},steel:{value:steel},
        bolts:{value:bolts},boltCount:count,lamps:{value:look.field},lampBox:{value:look.bounds}},
    }));
    this.scene.frustumCulled=false;
    this.target.texture.generateMipmaps=true;
    this.target.texture.minFilter=T.LinearMipmapLinearFilter;
    this.wash={target:new T.WebGLRenderTarget(1,1,{depthBuffer:false}),scene:new T.Mesh(quad.geometry,new T.ShaderMaterial({
      vertexShader:mat.vertexShader,fragmentShader:diffuse,depthTest:false,depthWrite:false,
      uniforms:{seeds:{value:this.target.texture}},
    }))};
    this.wash.scene.frustumCulled=false;
    mat.uniforms.halo={value:this.wash.target.texture};
    mat.uniforms.haloGain={value:1.48};
    mat.fragmentShader='uniform sampler2D halo; uniform float haloGain;\n'+mat.fragmentShader
      .replace('if (stormWeight>0.)', 'float flake=0.; if (stormWeight>0.)')
      .replace('stormWeight*max(fall.x,max(fall.y,fall.z))','(flake=$&)')
      .replace('gl_FragColor = vec4(max(color',`
      // Light around the mark, never a blur of the mark itself. Keep the
      // deepest soot, red dyes, warnings, pale sky and snow out of the spill.
      if(newLook && !keepRed && !keepPaper && code==255. && !hasGhost &&
         z<.9*planes.y){
        float pale=min(color.r,min(color.g,color.b));
        float value=max(color.r,max(color.g,color.b));
        vec4 h=texture2D(halo,st);
        h*=h;
        vec3 glow=vec3(1.,.425,.069)*h.r*3.7+vec3(1.,.24,.026)*h.g*6.
          +vec3(.4,.092,1.)*h.b*10.+vec3(1.,.75,.31)*h.a*4.;
        float room=smoothstep(.027,.054,value)*min(1.,.22+4.*value)
          *(1.-smoothstep(.22,.41,pale));
        // Ease up to the protected red threshold on amber wood. A binary
        // cutoff here would turn its grain into a field of orange dots.
        float red=max(base.r/max(.005,max(base.g,base.b)),color.r/max(.005,max(color.g,color.b)));
        float amber=smoothstep(.13,.24,base.g)*smoothstep(.48,.78,base.r);
        room*=(1.-smoothstep(2.1+.69*amber,3.,red))*(1.-smoothstep(0.,.25,flake));
        float pink=smoothstep(.05,.15,base.r-base.g)*smoothstep(.54,.85,base.b/max(.01,base.g));
        room*=1.-pink*smoothstep(.1,.33,base.r);
        color+=(1.-exp(-glow*haloGain))*room*(1.-smoothstep(.18,.86,line));
      }
      $&`);
  }
  resize(w:number,h:number){
    this.target.setSize(Math.ceil(w/6),Math.ceil(h/6));
    this.wash.target.setSize(Math.ceil(w/12),Math.ceil(h/12));
  }
  render(r:T.WebGLRenderer,camera:T.PerspectiveCamera,ortho:T.Camera){
    this.eye.value=camera.matrixWorld;
    r.setRenderTarget(this.target);r.render(this.scene,ortho);
    r.setRenderTarget(this.wash.target);r.render(this.wash.scene,ortho);
  }
  dispose(){
    this.scene.material.dispose();this.target.dispose();
    this.wash.scene.material.dispose();this.wash.target.dispose();
  }
}
