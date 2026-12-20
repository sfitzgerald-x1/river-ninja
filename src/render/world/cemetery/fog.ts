import * as T from 'three';
import type { GameEvents, Level } from '../../../core/contract';
import type { EventBus } from '../../../core/events';
import type { Vec3 } from '../../../core/math';
import type { Heightfield } from '../../../core/terrain';

// The last stair descends at z=478. The cemetery ends at 522; keep the
// pass behind the shrine, and survey views from above, completely clear.
export function shrineWeight({x,y,z}:Vec3) {
  const step=T.MathUtils.smoothstep;
  return step(z,454,481)*(1-step(z,521,544))*step(x,-35,-13)*(1-step(x,62,81))
    *step(y,41,50)*(1-step(y,58,72));
}

// A bed at the native grid pitch. Red: soil elevation, green: pooled wash
// in the field, blue: thinner wash within the shrine when at peace.
function shrineBed(terrain:Heightfield, court:Level['forts'][number]) {
  const data=new Uint8Array(64*48*4), step=T.MathUtils.smoothstep;
  const {min,max}=court.bounds;
  for(let j=0;j<48;j++) for(let i=0;i<64;i++) {
    const x=-40+2*i,z=450+2*j,k=4*(j*64+i);
    const y=terrain.height(x,z);
    const border=Math.max(min.x-x,x-max.x,min.z-z,z-max.z);
    const field=step(x,-28,-12)*(1-step(x,26,37))*step(z,465,484)*(1-step(z,521,535));
    // A bank behind the rear wall and side wards. A dry apron protects
    // their silhouettes and the entire entry corridor, even at full fog.
    const rim=.84*step(z,min.z-2,min.z+4)*(1-step(z,532,542))*step(x,14,29)*(1-step(x,69,79));
    const shrine=(1-step(border,2,12))*step(z,min.z+1,min.z+8);
    data[k]=Math.round(255*T.MathUtils.clamp((y-46)/16,0,1));
    // Keep the first six metres dry: room for a bilinear texel, a grid
    // cell and the stippled depth test even on a cross-court sight line.
    data[k+1]=Math.round(step(border,6,11)*Math.max(field,rim)*255);
    data[k+2]=Math.round(shrine*255);
    data[k+3]=255;
  }
  const bed=new T.DataTexture(data,64,48);
  bed.magFilter=bed.minFilter=T.LinearFilter;
  bed.needsUpdate=true;
  return bed;
}

// Back-to-front samples on concentric shells. Let the depth test stop the
// integration at the real stones, rather than sampling depth *after* VFX
// have already painted onto the scene. Density lives on the vertices, so
// the pixel cost is a blend, not a ray march or a second full-screen pass.
function shells() {
  const g=new T.PlaneGeometry(2,2,44,26);
  const layers=new T.InstancedBufferGeometry();
  layers.setIndex(g.index);
  layers.setAttribute('position',g.attributes.position);
  // Merge neighbouring samples before rasterization: six blends at most,
  // while keeping the twelve original taps into the drifting banks.
  const radii=[43,37, 32,28, 24.5,21.5, 18.8,16.2, 13.9,11.8, 9.8,8];
  layers.instanceCount=radii.length/2;
  layers.setAttribute('radii',new T.InstancedBufferAttribute(new Float32Array(radii),2));
  return layers;
}

export function shrineFog(level:Level, terrain:Heightfield, field:T.Texture, events?:EventBus<GameEvents>) {
  const boss=level.spawns.enemies.find(e=>e.boss==='hollowRonin');
  const court=boss && level.forts.find(f=>f.bossSpawnId===boss.id);
  if(!court || !level.solids.some(s=>s.tag==='haka' && s.leg===3)) return;
  const bed=shrineBed(terrain,court);
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    // Attenuate the stored outline pressure along with its stone, rather
    // than letting a black nib outline every grave through the mist.
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
    uniforms:{bed:{value:bed},field:{value:field},time:{value:0},weight:{value:0},peace:{value:1}},
    vertexShader:`
      attribute vec2 radii;
      varying vec4 wash;
      uniform sampler2D field,bed;
      uniform float time,weight,peace;
      vec4 sampleMist(vec3 dir,float radius){
        vec3 p=cameraPosition+dir*radius;
        vec3 soil=texture2D(bed,(p.xz+vec2(41.,-449.))/vec2(128.,96.)).rgb;
        float h=p.y-(46.+16.*soil.r);
        // Skip samples buried well below the bed, leaving room for the
        // 2 m height grid, angular interpolation and the depth stipple.
        if(h < -2.-.16*radius) return vec4(.5,.6,.64,0.);
        vec2 flow=p.xz-vec2(.43,.16)*time;
        float pool=textureLod(field,flow*vec2(.012,.029),3.2).r;
        float thread=textureLod(field,(flow.yx+vec2(0.,time*.24))*vec2(.037,.015),2.6).g;
        float lift=h-2.4*(pool-.5)-1.4*(thread-.5);
        float ground=1.-smoothstep(.35,3.3,lift);
        float strand=1.-smoothstep(.12,1.18,abs(lift-1.35));
        float air=1.-smoothstep(2.3,12.,lift);
        float cloud=.095*air+.142*ground+.185*strand*smoothstep(.26,.72,pool);
        float a=weight*(soil.g+.32*peace*soil.b)*cloud*smoothstep(6.6,12.,radius);
        vec3 mist=mix(vec3(.29,.39,.46),vec3(.63,.736,.74),.19+.46*pool+.26*ground+.09*thread);
        return vec4(mist,a);
      }
      void main(){
        vec3 ray=normalize(vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.));
        vec3 dir=ray*mat3(viewMatrix);
        vec4 back=sampleMist(dir,radii.x),front=sampleMist(dir,radii.y);
        float alpha=front.a+back.a*(1.-front.a);
        float share=alpha>0. ? front.a/alpha : .5;
        wash=vec4(mix(back.rgb,front.rgb,share),alpha);
        gl_Position=projectionMatrix*vec4(ray*mix(radii.x,radii.y,share),1.);
        // Clip fully dry triangles before they reach the fragment stage.
        // Mixed triangles only lose a sliver at the transparent edge.
        gl_Position.z=alpha>0. ? 0. : -1.00001*gl_Position.w;
      }`,
    fragmentShader:`varying vec4 wash;
      uniform mat4 projectionMatrix;
      void main(){
        // Stipple the test (never the depth buffer) over roughly one layer
        // spacing. This feathers the rings where the pool meets flat paving.
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5;
        // Reconstruct perspective depth from 1/w, independent of clip z.
        gl_FragDepth=.5*(1.-projectionMatrix[2][2]+projectionMatrix[3][2]*gl_FragCoord.w*(1.-.30*grain));
        gl_FragColor=wash;
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(shells(),material);
  mesh.name='Sunken shrine mist'; mesh.frustumCulled=false; mesh.visible=false;
  // Ahead of additive lantern halos (0), wards (2), ground marks, portal
  // washes and tells (5–8). HUD and screen cues follow the ink composite.
  mesh.renderOrder=-3;
  let fighting=false;
  const off=events && [
    events.on('bossEngaged',e=>{ if(e.fortId===court.id) fighting=true; }),
    events.on('bossDisengaged',e=>{ if(e.fortId===court.id) fighting=false; }),
    events.on('bossDefeated',e=>{ if(e.fortId===court.id) fighting=false; }),
    events.on('playerDied',()=>{ fighting=false; }),
  ];
  return {mesh,off(){off?.forEach(stop=>stop());},update(eye:Vec3,time:number,dt:number) {
    const u=material.uniforms;
    u.weight.value=shrineWeight(eye);
    u.time.value=time;
    // Clear on engagement, before the first tell or the gate swing. Let
    // the pool flow back slowly after the fight. Leave the field haunted.
    u.peace.value=fighting ? 0 : Math.min(1,u.peace.value+dt*.38);
    mesh.visible=u.weight.value>0;
  }};
}
