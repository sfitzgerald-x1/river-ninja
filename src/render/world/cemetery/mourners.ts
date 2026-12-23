import * as T from 'three';
import type { Level, CharacterView, Solid, Decor } from '../../../core/contract';
import type { Heightfield } from '../../../core/terrain';
import { DECOR_SIZE } from '../../../world/metrics';
import { Brush } from './brush';
import { winterTree } from './winterTree';
import { drinkingWell, type PipWell } from '../drinkingWell';

const slate='#565c66', silver='#dee5eb', ink='#26282e';
// A polished stele among the much older, snow-buried stones. The loose
// earth, lilies and incense sit on the ground, not on another walkable step.
function freshEarth(p:Brush,x:number,y:number,z:number) {
  const r=p.random;
  p.turned(x,z,[[y-.14,1.5],[y+.074,1.48],[y+.217,1.28],[y+.3,.45]],'#493c37',14,.53);
  for(let i=0;i<20;i++) {
    const a=i*2.4, rim=r.range(.82,1.04);
    p.tuft(x+1.48*rim*Math.cos(a),z+.76*rim*Math.sin(a),r.range(.14,.28),i%3===0?'#57493d':silver,r.range(.06,.17));
  }
}
function headstone(p:Brush,x:number,y:number,z:number,top:number) {
  const r=p.random;
  p.block(x,z,.38,.53,y+.17,y+.274,'#626b72');
  p.block(x,z,.4,.54,y+.266,y+.314,slate);
  p.block(x,z,.35,.46,y+.31,top-.14,'#36404a');
  p.block(x,z,.37,.47,top-.16,top-.102,'#878a8b');
  p.block(x,z,.4,.52,top-.103,top-.028,ink);
  p.block(x,z,.36,.49,top-.03,top,'#8b8783');
  // Gilt strokes down the new, almost black face.
  for(let j=0;j<4;j++) {
    const v=y+.43+(top-y-.72)*j/3;
    p.block(x-.179,z,.012,.171,v,v+.015,'#edcb80');
    p.block(x-.179,z,.012,.021,v-.056,v+.068,'#edcb80');
    p.block(x-.179,z+(j%2?.03:-.027),.012,.097,v+.038,v+.051,'#edcb80');
  }
  for(const side of [-1,1]) {
    const foot=new T.Vector3(x-.21,y+.25,z+.32*side);
    p.turned(foot.x,foot.z,[[y+.1,.058],[y+.25,.097],[y+.39,.053],[y+.41,.068]],'#364941');
    for(let i=0;i<9;i++) {
      const head=foot.clone().add(new T.Vector3(r.range(-.075,.055),r.range(.23,.48),side*r.range(-.1,.21)));
      p.stem(foot,head,.012,.006,'#4d6255');
      p.spray(head,r.range(.058,.11),i%4?'#fffaf2':'#dfb24d');
    }
  }
  p.turned(x-.43,z,[[y+.085,.105],[y+.207,.138],[y+.226,.142]],'#856639');
  for(const dz of [-.055,0,.055]) {
    const tip=new T.Vector3(x-.46,y+.49,z+dz*1.5);
    p.stem(new T.Vector3(x-.43,y+.2,z+dz),tip,.008,.005,ink);
    p.stem(tip,tip.clone().addScalar(.008),.011,.009,'#ff8653');
  }
}

export function isMemorial(s:Solid) {
  return s.tag==='mourners-grave'||s.tag==='mourners-headstone'||s.tag==='mourners-marker';
}

// The footing is the level's axis-aligned box. Rotate the carving, not
// the footing; shear the inscription and snow together without raising the cap.
export function drawStone(p:Brush,s:Solid,mark:Decor|undefined,tree:{x:number;z:number}) {
  const {min,max}=s.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2,t=max.y;
  const y=p.field.height(x,z), r=p.random, angle=(mark?.yaw??-Math.PI/2)+Math.PI/2;
  if(s.tag==='mourners-marker') {
    p.block(x,z,max.x-min.x,max.z-min.z,min.y,t-.06,'#936947');
    p.block(x,z,.14,.14,t-.06,t,'#af8762');
    p.turn(x,z,angle,()=>{
      for(let j=0;j<3;j++)p.block(x,z,.207,.18-j*.024,t-.31+.08*j,t-.26+.08*j,'#c69b73');
      for(let j=0;j<7;j++) {
        const v=t-.47-.142*j;
        p.block(x-.127,z,.011,.092,v,v+.017,ink);
        p.block(x-.127,z+.014*Math.sin(j),.012,.021,v-.06,v+.04,ink);
      }
    });
    return;
  }
  const fresh=s.tag==='mourners-headstone';
  p.block(x,z,max.x-min.x,max.z-min.z,min.y,y+(fresh?.19:.105),ink);
  if(fresh)return p.turn(x,z,angle,()=>headstone(p,x,y,z,t));
  const age=T.MathUtils.smoothstep(Math.hypot(x-tree.x,(z-tree.z)*.76),7,12)*(x<tree.x+4?1:0);
  const kind=Math.abs(Math.round(x*31+z*17))%5;
  const slope=mark?.tag==='mourners-grave'?Math.tan((mark.seed-100)*Math.PI/180):0;
  const foot=y+Math.min(.2,(t-y)*.32);
  if(age>.3 || t-y<.65) for(let j=0;j<5;j++) {
    const a=j*2.4, u=x+.22*Math.cos(a), v=z+.29*Math.sin(a);
    p.tuft(u,v,r.range(.14,.26),silver,r.range(.08,.19));
    if(age>.55 && j%2===0) {
      const sprig=new T.Vector3(u,y+r.range(.15,.34)*age,v);
      p.stem(new T.Vector3(u,y-.035,v),sprig,.012,.006,'#50493e');
      p.spray(sprig,.118,'#617062');
    }
  }
  p.block(x,z,.39,.48,y+.096,foot,slate);
  p.block(x,z,.408,.502,foot-.01,foot+.023,'#b9c4ce');
  p.turn(x,z,angle,()=>p.lean(foot,slope,()=>{
    // Flared lintel, broken shoulder, round stupa, tiered roof, plain slab.
    const w=[.34,.37,.31,.3,.39][kind], cap=t-.05, snow='#f5faff';
    const face=['#454e5c','#394652','#465161','#37414e','#485059'][kind];
    p.block(x,z,.26,w,foot,cap-.05,face);
    if(kind===2) {
      p.turned(x,z,[[cap-.07,.16],[cap,.18],[t,.09]],slate,8);
      p.turned(x,z,[[cap,.19],[t,.11]],snow,8);
    } else {
      const width=kind===0||kind===3?.42:kind===1?.265:w;
      if(kind===3)p.block(x,z,.3,.35,cap-.13,cap-.05,ink);
      p.block(x,z,.29,width,cap-.064,cap,slate);
      const chip=kind===1?.042:0;
      p.block(x,z+chip,.303,width+.026,cap-.014,t-.022,snow);
      p.block(x,z+chip-.014,.247,width*.89,t-.025,t,snow);
    }
    for(let j=0;j<4;j++) {
      const v=foot+.065+(cap-foot-.213)*j/3;
      p.block(x-.132,z,.009,.125,v,v+.017,'#171e23');
      p.block(x-.133,z+r.range(-.019,.019),.008,.022,v-.04,v+.045,ink);
    }
    if(age>.25)for(let i=0;i<4;i++) {
      const height=age*r.range(.035,.17);
      p.block(x-.132,z+(i-1.5)*.075,.018,.068,foot,foot+height,i%2?'#444d3a':'#5b664d');
    }
  }));
}

export function mourners(level:Level,ground:Heightfield,field:T.Texture,material:T.Material){
  const tree=level.decor.find(d=>d.tag==='mourners-tree');
  if(!tree)return;
  const mark=level.decor.find(d=>d.tag==='heart-well' && Math.hypot(d.pos.x-tree.pos.x,d.pos.z-tree.pos.z)<6);
  if(!mark)return;
  const state:PipWell={pos:mark.pos};
  const body=level.solids.find(s=>s.cameraTag==='duel-tree' &&
    Math.hypot((s.box.min.x+s.box.max.x)/2-tree.pos.x,(s.box.min.z+s.box.max.z)/2-tree.pos.z)<.01)?.box;
  const elder=winterTree(tree.pos,field,DECOR_SIZE.blossom.h*tree.scale,body && (body.max.x-body.min.x)*.5);
  const well=drinkingWell(state,mark.yaw,material,field);
  const p=new Brush(ground),r=p.random;
  const root=new T.Group();root.name='Mourners';root.add(elder.mesh,well.root);
  const y0=tree.pos.y;
  // Deep, long fractures rising from the cliff foot. The silhouette reaches
  // forward only above the top of the hollow, never across the fighting floor.
  const dark=['#414857','#4c5059','#5a5d68','#353c48','#474c53'];
  // Follow the actual foot of the cut, including the narrow wedges
  // between grid rows. Recess the base of the taller pillars behind it.
  function wallX(z:number) {
    let lo=108,hi=125;
    for(let i=0;i<11;i++) {
      const x=(lo+hi)*.5;
      if(ground.height(x,z)<y0+1.2)lo=x;else hi=x;
    }
    return lo;
  }
  for(let i=0;i<=16;i++) {
    const z=552+i*1.31;
    const x=wallX(z)+1.37;
    const size=r.range(.93,1.43),h=r.range(19.3,25.8),reach=r.range(3.5,5.1);
    const rock=r.pick(dark);
    let last=new T.Vector3(x,y0+6,z);
    for(const [t,dx,radius] of [[.47,.3,1.35],[.64,-.42,1.52],[.81,-reach*.53,2.1],[1,-reach*.65,1.9]]) {
      const end=new T.Vector3(x+dx,y0+h*t,z+r.range(-.47,.47));
      p.stem(last,end,size*radius,size*(radius+.16),r.chance(.62)?rock:r.pick(dark),7);
      if(t>.64) p.turned(end.x,end.z,[[end.y-.1,size*radius],[end.y+.2,size*radius*.9],[end.y+.53,.22]],silver,8);
      last=end;
    }
  }
  // A single fractured soffit: each section extends back through the rock.
  // Notches change its profile, never leave a row of apparent platforms.
  let previous:number[][]|undefined;
  for(const [z,reach,height] of [[551,1,7],[553,3.2,6.3],[555,3.7,5.9],[556,2,6.6],[557,3.9,6.3],
    [561,4.7,5.7],[562,4.5,5.9],[562.6,2.4,7.1],[565,4.1,6.8],[569,4.6,6.1],[570,3.5,6.6],[574,1.3,7.3]]) {
    const wall=wallX(z)+.55, lip=wall-reach,h=y0+height+2.8;
    const section=[[wall+2,h-2.6,z],[wall-1,h-1.4,z],[lip,h,z],[lip-.34,h+1.1,z],
      [lip+.18,h+2.85,z],[lip+.32,h+3.09,z],[wall+3,h+4.7,z]];
    if(previous){
      p.fold(previous,section,['#313643','#282d37','#3a3e4b',r.pick(dark),'#b7c1cb',silver]);
      const [a,b,c]=previous[2];
      for(let j=0;j<6;j++) {
        const t=r.range(.02,.94),xx=a+(lip-a)*t+.08,yy=b+(h-b)*t,zz=c+(z-c)*t;
        p.turned(xx,zz,[[yy-r.range(.24,1.35),.009],[yy+.32,r.range(.06,.15)]],'#afc5d6',5);
      }
    }
    previous=section;
  }
  // Trace each bed against the collision surface at its own elevation. A
  // vertical extrusion of the foot projects through the lens on sloped rock.
  // Fan the samples diagonally into both shoulders: a single Z row there
  // can cross several metres of cliff nearly parallel to the wall.
  const section=[-.66,-.43,-.18,-.035,.046,.12,.26];
  const offset=[0,.08,.25,.36,.27,.02,-.05];
  p.skin(173,7*section.length,(i,j)=>{
    const bed=Math.floor(j/section.length), k=j%section.length;
    const u=i*23/172, v=bed+section[k];
    const h=.36+1.92*v+.43*Math.sin(.54*u+.86*v)+.17*Math.cos(1.32*u-1.54*v);
    const row=541+i*.25, slope=T.MathUtils.clamp((562-row)/4,-1,1);
    const zAt=(x:number)=>T.MathUtils.clamp(row+slope*(122-x),551,574);
    let lo=108,hi=127;
    for(let step=0;step<13;step++) {
      const x=(lo+hi)*.5;
      if(ground.height(x,zAt(x))<y0+Math.max(.04,h))lo=x;else hi=x;
    }
    const crease=Math.sin(1.54*u+.92*h)+.52*Math.sin(3.6*u-.65*h);
    const weather=.5+.5*Math.cos(.91*u+3.54*bed+.36*Math.sin(2.6*u));
    const depth=.66+.17*crease+offset[k]*(.32+weather)+.095*Math.cos(.53*u-1.25*h);
    // Shallow relief at camera height. Keep the heavy folds up at the soffit.
    const relief=T.MathUtils.lerp(.002+.001*depth,depth,T.MathUtils.smoothstep(h,5,8));
    const snow=bed>0 && (k===4 && weather>.38 || k===5 && weather>.72);
    const tint=snow?silver:k===2?'#353b44':k===5?'#737b83':'#535963';
    return [lo-relief,y0+h,zAt(lo-relief),tint,.95+.16*crease+.08*weather];
  });
  const mound=level.decor.find(d=>d.tag==='mourners-mound');
  if(mound) {
    const {x,y,z}=mound.pos;
    p.turn(x,z,mound.yaw+Math.PI/2,()=>freshEarth(p,x,y,z));
  }
  const marks=level.decor.filter(d=>d.tag==='mourners-grave'||d.tag==='mourners-headstone');
  for(const s of level.solids) {
    if(!isMemorial(s))continue;
    const {min,max}=s.box, x=(min.x+max.x)/2,z=(min.z+max.z)/2;
    const mark=marks.find(d=>Math.hypot(d.pos.x-x,d.pos.z-z)<.01);
    drawStone(p,s,mark??mound,tree.pos);
  }
  // A shorter draw drops the lowest remaining wisp number first. Apply the
  // identical prefix to reflected light so a dark wick casts no orange pool.
  const offerings=level.decor.filter(d=>d.tag==='mourners-candle').sort((a,b)=>b.seed-a.seed || b.id-a.id);
  const votives=level.decor.filter(d=>d.tag==='mourners-votive');
  const candles=[...votives,...offerings];
  const lit={value:candles.length};
  const lights=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{time:{value:0}},
    vertexShader:`uniform float time; varying vec2 q;varying float fire;
      void main(){vec3 c=instanceMatrix[3].xyz; q=position.xy;
        float t=7.6*time+c.z*4.; fire=.9+.08*sin(t)+.045*cos(t*2.3);
        vec4 p=viewMatrix*vec4(c,1.); p.xy+=q*vec2(2.64,2.45)*fire;
        gl_Position=projectionMatrix*p;}`,
    fragmentShader:`varying vec2 q; varying float fire;
      void main(){float d=length(q);float plume=length(q*vec2(2.7,1.));
        float core=1.-smoothstep(.068,.092,plume);float bloom=pow(max(0.,1.-2.*d),3.1);
        gl_FragColor=vec4(mix(vec3(1.36,.39,.03),vec3(1.45,1.07,.69),core),fire*min(1.,2.*core+.61*bloom));}`,
  }),candles.length);
  lights.name='Six offerings';lights.renderOrder=1;
  for(const [i,{pos:{x,y,z}}] of candles.entries()) {
    p.turned(x,z,[[y-.17,.18],[y+.075,.18],[y+.098,.132]],slate);
    p.turned(x,z,[[y+.098,.072],[y+.31,.061]],'#eee3bd');
    p.turned(x,z,[[y+.31,.021],[y+.37,.012]],ink);
    lights.setMatrixAt(i,new T.Matrix4().makeTranslation(x,y+.411,z));
  }
  // The low pools share the wick transforms. Use normal blending to
  // tint the snow rather than blowing it out to white. Fog is drawn next.
  const pools=new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`varying vec2 q; void main(){q=position.xy;
      vec3 p=instanceMatrix[3].xyz+vec3(2.64*q.x,-.383,-2.64*q.y);
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader:`varying vec2 q; void main(){float r=2.*length(q);
      gl_FragColor=vec4(mix(vec3(1.35,.77,.15),vec3(.96,.41,.06),r),.94*(1.-smoothstep(.04,.92,r)));}`,
  }),candles.length);
  pools.name='Amber on snow';pools.renderOrder=-4;
  pools.instanceMatrix.copy(lights.instanceMatrix);pools.computeBoundingSphere();pools.boundingSphere!.radius+=1.6;
  const g=p.finish();g.computeVertexNormals();
  const wash=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  wash.defines={WICK_COUNT:Math.max(1,candles.length)};
  wash.onBeforeCompile=s=>{
    s.uniforms.litWicks=lit;s.uniforms.rimHeight={value:y0+2.6};
    s.uniforms.pulp={value:field};s.uniforms.wicks={value:candles.map(({pos:{x,y,z}})=>new T.Vector3(x,y+.42,z))};
    s.vertexShader='varying vec3 at;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n at=position;');
    s.fragmentShader='varying vec3 at;uniform sampler2D pulp; uniform int litWicks; uniform float rimHeight; uniform vec3 wicks[WICK_COUNT];\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float cut=texture2D(pulp,at.zy*vec2(.68,.13)+at.x*.28).g;
      float stone=texture2D(pulp,at.zy*vec2(.16,.74)+cut*.064).r;
      float frost=smoothstep(.51,.78,diffuseColor.b);
      totalEmissiveRadiance+=vec3(.42,.49,.54)*frost;
      diffuseColor.rgb*=.18+.86*cut+.53*stone;
      diffuseColor.rgb*=mix(.57,1.,1.-smoothstep(108.,114.,at.x));
      vec3 face=normalize(cross(dFdx(at),dFdy(at)));
      if(at.y<rimHeight) for(int i=0;i<litWicks;i++){
        vec3 ray=wicks[i]-at;
        float d=dot(ray,ray);
        if(d>5.)continue;
        float lit=max(0.,dot(face,ray)*inversesqrt(max(.0001,d)));
        totalEmissiveRadiance+=vec3(.83,.33,.062)*lit*exp(-2.9*sqrt(d));
      }`);
  };
  const objects=new T.Mesh(g,wash);objects.name='Hollow and memorials';objects.receiveShadow=true;
  root.add(objects,pools,lights);
  return {root,update(time:number,actors:readonly CharacterView[]){
    elder.update(actors);well.update(time);lights.material.uniforms.time.value=time;
  }};
}
