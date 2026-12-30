import * as T from 'three';
import { boughShade } from '../boughShade';
import { bodySight, screenDoor } from '../../ink/sight';
import { nibPass } from '../../ink/nib';
import { playerView } from '../looseCover';
import { Rng,type Vec3 } from '../../../core/math';
import type { CharacterView } from '../../../core/contract';

const V=T.Vector3, up=new V(0,1,0), tau=2*Math.PI;
const arm=(a:number,r:number,h:number)=>new V(Math.cos(a)*r,h,Math.sin(a)*r);

// A fluted bole split by age. The snow is built onto the wood: an uneven
// upper strip on each bough and overlapping pillows on its outer forks.
export function winterTree(pos:Vec3,field:T.Texture,height=21,radius=1.32) {
  // The major forks have their own scale: carry a broader crown without
  // letting the wood cross the measured cylinder at a fighter's shoulder.
  const stature=height/14, girth=radius/.9;
  const r=new Rng(785), points:number[]=[], colors:number[]=[], indices:number[]=[];
  // Transport a transverse pair around each section (no wrap seam). Only
  // the outer wood needs it, but keep one draw for snow and wood together.
  const flute:number[]=[];
  const bark=new T.Color('#342e30'), tip=new T.Color('#484144'), shadow=new T.Color('#8998a7'), white=new T.Color('#f5f5f2');
  function point(p:T.Vector3,c:T.Color,k:number,wood=0){
    const sweep=T.MathUtils.smoothstep(p.y,2.4,5.7);
    let scale=T.MathUtils.lerp(girth,stature*.95,sweep);
    const reach=Math.hypot(p.x,p.z);
    // Let snow drag the longest low limbs down into the entrance silhouette.
    const sag=T.MathUtils.smoothstep(reach,4,10)*sweep*(1-T.MathUtils.smoothstep(p.y,7,10));
    const low=p.y*stature-1.33*sag;
    const y=T.MathUtils.lerp(low,Math.max(8.02,low),T.MathUtils.smoothstep(reach,1.05,1.78)*T.MathUtils.smoothstep(p.y,1.6,3.1));
    // Keep the entire take-off lane clear of branches. The root flare is
    // ankle-high; the first forks only escape the solid above the casters.
    if(y>.4 && y<8)scale=Math.min(scale,radius/reach);
    if(reach*scale>12)scale=(12+3.56*Math.tanh((reach*scale-12)/3.56))/reach;
    // The old height stop flattened whole rings into the same horizontal
    // plane. Ease bark towards the clearance height instead, preserving
    // the relief across each section. Icing and pillows stay on their
    // exact points; icing shares edges with the bough it rests on.
    let lift=0;
    if(wood && y>=8 && low<8.75) {
      const d=low-8.02, softness=Math.min(.65,wood*1.6+.1);
      lift=.5*(Math.sqrt(d*d+softness*softness)-Math.abs(d))
        *(1-T.MathUtils.smoothstep(low,8.02,8.75))*T.MathUtils.smoothstep(y,8,8.02);
    }
    points.push(p.x*scale,y+lift,p.z*scale);colors.push(c.r*k,c.g*k,c.b*k);
  }
  function limb(path:T.Vector3[],widths:number[],n:number,snow=false){
    const curve=new T.CatmullRomCurve3(path), steps=(path.length-1)*(n>6?4:2);
    const frames=curve.computeFrenetFrames(steps,false);
    const shade=n>8?bark:tip;
    for(let i=0;i<=steps;i++) {
      const t=i/steps,p=curve.getPoint(t),j=Math.min(path.length-2,Math.floor(t*(path.length-1)));
      const radius=T.MathUtils.lerp(widths[j],widths[j+1],t*(path.length-1)-j);
      const start=points.length/3;
      for(let k=0;k<n;k++) {
        const a=tau*k/n+.4*t,groove=.65*Math.sin(6*a+4*t)+.35*Math.sin(13*a-6*t);
        const out=frames.normals[i].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i],Math.sin(a));
        const icing=snow && out.y>.48 && radius>.055 && i>1;
        // Seat both snow-loaded side forks on the formerly needle-thin
        // bare tip; don't change the snow on the preceding rims.
        const thickness=n===12 && i===steps ? .09 : radius;
        const q=p.clone().addScaledVector(out,thickness*(1+.116*groove));
        if(icing) q.y+=Math.min(.17,radius*.7);
        if(n>16 && q.y>.2 && q.y<3.3){const s=Math.min(1,.9/Math.hypot(q.x,q.z));q.x*=s;q.z*=s;}
        flute.push(Math.round(127*Math.cos(a)),Math.round(127*Math.sin(a)));
        point(q,icing?white:shade,icing?.91:.98+.48*groove,icing||n>16?0:thickness);
        const f=start+k,b=start+(k+1)%n;
        if(i) indices.push(f-n,b-n,b,f-n,b,f);
      }
    }
  }
  function drift(tip:T.Vector3,size:number,angle:number){
    const start=points.length/3, n=12, phase=r.range(0,tau);
    const shade=shadow.clone().lerp(white,r.range(.02,.26));
    for(const [y,w] of [[-.26,.02],[-.17,.73],[-.04,1],[.27,.77],[.49,.32],[.51,.015]]) {
      for(let i=0;i<n;i++) {
        const a=i*tau/n,k=1+.12*Math.sin(5*a+phase)+r.range(-.09,.09);
        const q=arm(angle,Math.cos(a)*size*w*k,size*(y+.11*Math.cos(a)*w+r.range(-.047,.047)));
        q.addScaledVector(arm(angle+Math.PI*.5,1,0),.75*Math.sin(a)*size*w*k).add(tip);
        if(q.y>13.5) q.y=13.5+.55*Math.tanh((q.y-13.5)/.55);
        const j=points.length/3,b=i===n-1?j+1-n:j+1;
        flute.push(0,0);
        point(q,y<-.05?shade:white,y<0?.84:1.09);
        if(j>=start+n) indices.push(j-n,j,b,b,b-n,j-n);
      }
    }
  }
  const trunk=[new V(0,-.48,0),new V(0,.2,0),new V(.054,1.8,-.05),new V(-.18,3.23,.03),new V(.34,4.43,-.07),new V(.86,6.32,-.22),new V(-.26,8.3,.44),new V(.12,10.5,.04),new V(-.55,13,.21)];
  // Start tapering before the shoulder leaves the collision sleeve. A
  // cylinder-clamped knot otherwise widens again as the centreline bends.
  limb(trunk,[1.4,1.05,.885,.79,.67,.56,.44,.31,.09],36);
  for(let i=0;i<13;i++) {
    const a=2.4*i;
    const reach=r.range(2.42,3.08),fork=arm(a+.23,1.48,-.054);
    const towardWell=Math.cos(a)*-.62+Math.sin(a)*.78>.84;
    const end=towardWell?1.61:reach;
    limb([arm(a,.51,.16),arm(a,.94,-.037),fork,arm(a+.07,end*.87,-.036),arm(a-.09,end,-.077)],
      [.48,.286,.201,.123,.027],8);
    if(!towardWell) limb([fork,arm(a+.41,1.89,-.028),arm(a+.35,end*.9,-.064)],[.141,.118,.016],7);
  }
  for(let i=0;i<17;i++) {
    const a=.58+2.4*i,tier=Math.floor(i/6),origin=trunk[3+tier*2+i%2];
    const reach=r.range(7.8,9.75)-[0,1.15,4.7][tier],h=[6.74,9.57,12.39][tier]+r.range(-.7,.68);
    const elbow=arm(a+.21,.32*reach,h-.69), wrist=arm(a-.16,.65*reach,h+.21), end=arm(a,reach,h-.7);
    limb([origin,origin.clone().lerp(elbow,.6).addScaledVector(up,-.48),elbow,wrist,arm(a+.06,reach*.9,h-.87),end],[.56-tier*.14,.41,.34,.23,.115,.017],12,true);
    for(let j=0;j<6;j++) {
      const side=j%2?-1:1,base=j<2?elbow:j<4?wrist:end;
      const head=base.clone().add(arm(a+side*r.range(.68,1.57),r.range(1.2,2.5),r.range(.18,1.21)));
      if(head.y>13.3) head.y=13.3;
      const mid=base.clone().lerp(head,.55).add(arm(a+.9,.48,.31));
      limb([base,mid,head],[.18,.094,.012],7,true);
      for(let k=0;k<4;k++) {
        const bud=mid.clone().lerp(head,k/3),dir=a+side*r.range(-1.6,1.5);
        const high=bud.clone().add(arm(dir,r.range(.53,1.44),r.range(-.13,.64)));
        high.y=Math.min(high.y,13.42);
        limb([bud,high],[.066,.01],5);
        drift(high,r.range(.66,1.46),dir);
        if(k%2===0) drift(bud,r.range(1.02,1.68),a);
      }
      if(j>=2) {
        const bare=base.clone().add(arm(a+side*.62,1.64,-.76));
        limb([base,base.clone().lerp(bare,.5).addScaledVector(up,-.24),bare],[.093,.05,.009],6,true);
        for(let k=0;k<3;k++) {
          const fork=bare.clone().lerp(base,.15*k);
          limb([fork,fork.clone().add(arm(a+side*(.7+k*.55),.86,r.range(-.3,.38)))],[.036,.003],4);
        }
      }
    }
  }
  drift(trunk[8],2.37,0);
  const geometry=new T.BufferGeometry();geometry.setIndex(indices);
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3));
  geometry.setAttribute('flute',new T.Int8BufferAttribute(flute,2,true));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));geometry.computeVertexNormals();
  const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  const targets=Array.from({length:7},()=>new V()), count={value:0}, player=new V();
  const ink=nibPass(material);
  let strength={value:1}, fringe={value:1};
  material.onBeforeCompile=s=>{
    s.uniforms.groveStrength=strength;
    s.uniforms.groveFringe=fringe;
    s.uniforms.elderInkPass=ink;
    s.uniforms.chest={value:player};
    s.uniforms.heartwood={value:pos};
    s.uniforms.paper={value:field}; s.uniforms.fighters={value:targets};s.uniforms.count=count;
    s.vertexShader='attribute vec2 flute; varying vec2 bough; varying vec3 at;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\n bough=flute; at=(modelMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader=boughShade+screenDoor+bodySight+'\nvarying vec2 bough;uniform vec3 chest,heartwood;uniform float groveStrength,groveFringe;uniform bool elderInkPass;uniform sampler2D paper; varying vec3 at;uniform vec3 fighters[7];uniform int count;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec2 q=vec2(at.x+.49*at.z,at.z+at.y*.4);
      float wash=texture2D(paper,q*.52).r;float grain=texture2D(paper,q*.87+at.y*.25).g;
      float ice=smoothstep(.11,.6,diffuseColor.g+.09*grain);
      diffuseColor.rgb*=mix(clamp(.25+wash*1.36+grain*.42,.41,1.61),.74+.34*wash+.18*grain,ice);
      totalEmissiveRadiance+=vec3(.12,.144,.169)*ice;
      float cut=0.;
      vec3 ray=at-cameraPosition;
      if(count>0 && groveStrength>0. && beforePlayer(ray,chest-cameraPosition)) {
        for(int i=0;i<count;i++) {
          vec3 to=fighters[i]-cameraPosition;
          if(i==0 || beforePlayer(ray,to)) cut=max(cut,roundOpening(ray,to,groveFringe));
        }
        cut*=groveStrength;
        if(cut>1.-groveThreshold()) discard;
      }`).replace('#include <opaque_fragment>',`
      // The trunk has 36 samples around it, the first boughs only 12. Their
      // flutes restart at a different angle and their undersides face away
      // from the sun. Carry one brush coordinate across that overlap instead.
      float wood=1.-smoothstep(.05,.13,vColor.g), nib=1.;
      if(wood>0.) {
        vec3 p=at-heartwood;
        float radius=length(p.xz);
        float fork=smoothstep(3.,6.5,p.y)*(1.-smoothstep(1.65,4.6,radius));
        // The outline pass otherwise traces a black cut across the crotch
        // where the two interlocking surfaces cross at a shallow angle.
        nib-=wood*.87*smoothstep(4.,5.85,p.y)*(1.-smoothstep(7.4,9.,p.y))*(1.-smoothstep(1.4,2.3,radius));
        vec2 fibre=p.xz/(1.+.45*max(radius-1.,0.));
        fibre+=.095*sin(p.y*vec2(1.2,.76)+fibre.yx*1.6);
        float stroke=texture2D(paper,fibre*.55+.027*grain).g;
        float ridge=sin(dot(fibre,vec2(17.,-12.))+stroke*3.4)+.48*cos(dot(fibre,vec2(24.,31.))+grain*3.);
        // Off the join, a planar projection would cut ladders across a limb
        // bending up towards the lens. Follow its transported section instead.
        float bend=max(smoothstep(7.1,8.7,p.y),smoothstep(1.42,2.55,radius));
        float vein=sin(12.*bough.x+2.*bough.y+stroke)+.52*cos(17.*bough.y+grain);
        ridge=mix(ridge,vein*.81,bend);
        vec3 pigment=vec3(.052,.039,.035)*max(.14,.37+.69*wash+.38*grain+.64*(stroke-.5)+.315*ridge);
        outgoingLight=mix(outgoingLight,pigment,wood*(.42+.41*fork));
        // Attenuate only the timber, never the cap of snow or its blue edge.
        vec3 canopy=(p-vec3(0.,5.25,0.))*vec3(.62,.69,.62);
        outgoingLight*=mix(vec3(1.),underCrown(canopy,(normal*mat3(viewMatrix)).y,1.),wood*(1.-ice));
      }
      #include <opaque_fragment>`).replace('#include <colorspace_fragment>',`if(elderInkPass) gl_FragColor.a*=nib*(1.-smoothstep(0.,.5/16.,cut));
        $&`);
  };
  const mesh=new T.Mesh(geometry,material);mesh.name='Snow elder';mesh.position.copy(pos);mesh.castShadow=mesh.receiveShadow=true;
  return {mesh,set strength(value:T.IUniform<number>) {strength=value;},set fringe(value:T.IUniform<number>) {fringe=value;},
    update(actors:readonly CharacterView[]){
      count.value=0;
      const hero=playerView(actors);
      if(!hero || Math.hypot(hero.pos.x-pos.x,hero.pos.z-pos.z)>=24) return;
      player.copy(hero.pos).y+=.6*hero.height;
      targets[count.value++].copy(player);
      for(const a of actors) {
        if(a.kind==='player' || a.awareness!=='alert' || a.hp<=0 || a.presence===0 || Math.hypot(a.pos.x-pos.x,a.pos.z-pos.z)>=24) continue;
        targets[count.value++].copy(a.pos).y+=1.12;
        if(count.value===targets.length) break;
      }
    }};
}
