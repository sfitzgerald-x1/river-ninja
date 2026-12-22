import * as T from 'three';
import type { Vec3 } from '../../core/math';
import { Forms } from './forms';
import seal from './gateSeal.glsl?raw';

export interface PipWell { pos:Vec3; litAt?:number; drunkAt?:number }
const oak='#764533', pine='#9b623e', ink='#30282a', iron='#34363d', copper='#b17a41';
const stone=['#9c9a91','#83847e','#a8a494','#767779','#96988d','#8a8983','#9a958b'];


// Local +Z is the face of the well. No base across the opening: the water
// sits below the inner rim, with a clear centre for the column of light.
class WellPieces extends Forms {
  private course(n:number,y:number,h:number,outer:number,inner:number,row:number) {
    const angle=Math.PI*2/n;
    const g=new T.BoxGeometry(), p=g.attributes.position;
    for(let i=0;i<p.count;i++) {
      const radius=p.getZ(i)>0?outer:inner, a=Math.sign(p.getX(i))*(angle/2-.006);
      p.setXYZ(i,radius*Math.sin(a),p.getY(i),radius*Math.cos(a));
    }
    for(let j=0;j<n;j++) {
      this.yaw=(j+.5*(row%2))*angle;
      this.add(g,stone[(row*3+j*5)%stone.length],0,y,0,1,h,1);
    }
    g.dispose(); this.yaw=0;
  }
  head() {
    const cylinder=new T.CylinderGeometry(.5,.5,1,16), water=new T.CylinderGeometry(.5,.5,1,40);
    this.add(water,'#474447',0,.24,0,2.04,1,2.04);
    this.course(13,.006,.43,1.12,.78,0);
    this.course(13,.358,.25,1.09,.78,1);
    this.course(13,.62,.25,1.09,.78,2);
    this.course(16,.855,.19,1.15,.79,3);
    this.add(water,'#34676a',0,.75,0,1.62,.02,1.62);
    for(const s of [-1,1]) {
      const x=s*.975;
      this.box(oak,x,1.7,0,.176,1.74,.185);
      this.box(ink,x,1.036,0,.208,.185,.216);
      for(const y of [1.125,1.96,2.27]) this.box(copper,x,y,0,.198,.035,.209);
      for(const end of [-1,1]) this.box(oak,x,2.405,.39*end,.16,.15,.96);
      this.box(pine,.786*s,2.243,0,.14,.67,.145,s*-.74);
      this.box(ink,x,2.5,0,.27,.08,2.08);
    }
    this.box(ink,0,2.49,0,2.74,.15,.21);
    this.add(cylinder,oak,0,2.072,0,.236,2.46,.236,Math.PI/2);
    for(let i=0;i<9;i++) this.add(cylinder,i%2?'#a47c4c':'#b49162',.351+i*.049,2.072,0,.302,.046,.302,Math.PI/2);
    // Double bridle to the two sides of the bucket. Keep the seal clear.
    for(const side of [-1,1]) this.box('#b49162',.648+side*.094,1.875,.139,.034,.408,.034,side*.19);
    this.add(cylinder,pine,.648,1.535,.117,.335,.362,.335);
    for(const y of [1.385,1.66]) this.add(cylinder,iron,.648,y,.117,.353,.044,.353);
    this.add(cylinder,ink,.648,1.717,.117,.274,.012,.274);
    // Swept tiles: the pitch softens toward the drip line and curls up at
    // the gable ends. The thin black fascia under each row hides the joints.
    for(const side of [-1,1]) {
      const pitch=(u:number)=>3.48-.996*(1.32*u-.32*u*u);
      for(let i=0;i<7;i++) {
        const u=i/7,v=(i+1)/7,dx=(v-u)*1.45,dy=pitch(v)-pitch(u);
        const tilt=side*Math.atan2(dy,dx),x=side*(u+v)*.725,y=(pitch(u)+pitch(v))/2;
        const w=Math.hypot(dx,dy)+.017;
        this.box(ink,x,y-.065,0,w,.099,2.32,tilt);
        for(let j=-7;j<=7;j++) {
          const lift=.135*(j/7)**4*v*v;
          this.box((j+i)%3?'#475360':'#515d68',x,y+lift,j*.16,w,.082,.158,tilt);
          this.add(cylinder,'#303e49',x,y+.049+lift,j*.16+.075,.070,w+.007,.070,tilt+Math.PI/2);
        }
        for(const end of [-1,1]) this.box(oak,x,y-.048+.066*v*v,end*1.203,w,.17+.12*v*v,.078,tilt);
      }
    }
    this.box(iron,0,3.521,0,.206,.158,2.63);
    for(const s of [-1,1]) this.box(copper,0,3.516,1.31*s,.225,.146,.065);
  }
  lid() {
    for(let j=-6;j<=6;j++) {
      const z=j*.128;
      this.box(j%2?oak:pine,0,0,z,2*Math.sqrt(.87**2-z*z),.074,.124);
    }
    for(const side of [-1,1]) this.box(iron,side*.38,.044,0,.074,.026,1.51);
  }
  chain(side:number) {
    // Rotate each link, not its centre: Forms.yaw would swing the entire
    // chain away from the seal. Each tail ends at z=1.185 after placement.
    const yaw=Math.atan2(-1.625,-side*.89);
    const link=new T.TorusGeometry(.043,.014,5,10).scale(1.35,1,1);
    const turned=link.clone().rotateX(Math.PI/2).rotateY(yaw);
    link.rotateY(yaw);
    for(let i=0;i<22;i++) {
      const t=i/21;
      this.add(i%2?turned:link,i%2?'#262930':'#53555b',side*.89*(1-t),.025*Math.sin(t*Math.PI),1.625*t,1,1,1);
    }
    link.dispose();turned.dispose();
  }
}

export function drinkingWell(state:PipWell, yaw:number, material:T.Material, field:T.Texture) {
  const root=new T.Group(), kit=new WellPieces();
  root.name='Drinking well'; root.position.copy(state.pos); root.rotation.y=yaw;
  kit.head(); const base=kit.mesh(material); root.add(base);
  kit.lid(); const lid=kit.mesh(material); lid.geometry.translate(0,0,.84); lid.position.set(0,.99,-.84); root.add(lid);
  const chains=[-1,1].map(s=>{ kit.chain(s); const chain=kit.mesh(material); root.add(chain);return chain; });
  const mark=new T.Mesh(new T.PlaneGeometry(.78,.78),new T.ShaderMaterial({
    uniforms:{field:{value:field},cleared:{value:false},margin:{value:1}},
    vertexShader:`varying vec2 face; void main(){ face=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 face; uniform bool cleared; uniform float margin; uniform sampler2D field;
      ${seal}
      void main(){
        if(margin<1. && texture2D(field,face).g>margin) discard;
        gl_FragColor=vec4(seal(face*2.-1.,cleared),1.);
        #include <colorspace_fragment>
      }`,
  }));
  root.add(mark);
  // One draw after opening. Put ripples on the actual water, and let a
  // low, depth-tested veil of reflected light rise just over the coping.
  const planes=new T.InstancedBufferGeometry(),quad=new T.PlaneGeometry(2,2);
  planes.setIndex(quad.index);planes.setAttribute('position',quad.attributes.position);
  planes.boundingSphere=new T.Sphere(new T.Vector3(0,.97,0),1.6);
  const spring=new T.Mesh(planes,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{time:{value:0},light:{value:0}},
    vertexShader:`varying vec2 q; varying float veil;
      void main(){
        q=position.xy; veil=float(gl_InstanceID);
        vec4 p=modelViewMatrix*vec4(.79*q.x,.766,-.79*q.y,1.);
        if(gl_InstanceID==1){
          p=modelViewMatrix*vec4(0.,.97,0.,1.);
          p.xy+=q*vec2(1.26,.85);
        }
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec2 q; varying float veil; uniform float time,light;
      void main(){
        float r=length(q);
        float ripple=.52+.48*cos(29.*r-2.6*time);
        float gleam=(.38+.32*ripple)*(1.-smoothstep(.43,1.,r));
        float breath=(.48+.05*sin(time*1.6))*pow(max(0.,1.-r),2.);
        gl_FragColor=vec4(.25,1.,.88,light*mix(gleam,breath,veil));
      }`,
  }));
  spring.geometry.instanceCount=2;
  spring.name='Spring light';root.add(spring);
  function update(time:number) {
    const elapsed=state.litAt===undefined?-1:time-state.litAt+1.2;
    const rise=Math.min(1,1.7*T.MathUtils.smoothstep(elapsed,0,1.2));
    mark.visible=elapsed<1.7;
    mark.material.uniforms.cleared.value=elapsed>=0;
    mark.material.uniforms.margin.value=1-T.MathUtils.smoothstep(elapsed,1.2,1.7);
    mark.scale.setScalar(1-.32*rise); mark.position.set(0,1.1+.93*rise,1.185);
    const free=T.MathUtils.smoothstep(elapsed,.08,.83);
    chains.forEach((c,i)=>{
      c.visible=free<1; c.position.set((i?1:-1)*1.14*free,1.092+.16*Math.sin(Math.PI*free)-1.64*free*free,-.44+.71*free);
      c.rotation.x=.97*free; c.rotation.y=(i?1:-1)*.52*free;
    });
    // The cover slips beneath the rear coping while the seal rises.
    const opening=T.MathUtils.smoothstep(elapsed,.46,1.2);
    lid.visible=opening<1; lid.scale.z=1-opening; lid.position.y=.99-.07*opening;
    const light=T.MathUtils.smoothstep(elapsed,.82,1.54);
    spring.visible=light>0 && (state.drunkAt===undefined || time<state.drunkAt);
    spring.material.uniforms.light.value=light;
    spring.material.uniforms.time.value=time;
  }
  update(0);
  return {root,update};
}
