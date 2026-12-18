import * as T from 'three';
import type { Fall, River } from '../../core/contract';

// The approach and pool are capped at their own radii, not the sheet's.
export function feeds(r:River,{lip}:Fall) {
  const end=r.points.at(-1)!;
  return r.flow!==0 && Math.abs(lip.y-r.surfaceY.at(-1)!)<=.5 &&
    Math.hypot(lip.x-end.x,lip.z-end.y)<=r.widths.at(-1)!*.5+1;
}
export function receives(r:River,{foot}:Fall) {
  return r.flow!==0 && Math.abs(foot.y-r.surfaceY[0])<=.5 &&
    Math.hypot(foot.x-r.points[0].x,foot.z-r.points[0].y)<=r.widths[0]*.5+2.5;
}

// Use the same world-space ink as the upper reach across its round cap.
export const crestWash=`
  vec3 crestWash(vec2 p,vec4 lip,float clock,sampler2D field){
    vec2 d=p-lip.xy;
    vec2 flow=vec2(dot(d,lip.zw)-clock*2.,dot(d,vec2(-lip.w,lip.z)));
    vec3 a=texture2D(field,flow*vec2(.07,.32)).rgb;
    vec3 b=texture2D(field,flow*vec2(.14,.083)+.037*a.g).rgb;
    return mix(vec3(.093,.225,.27),vec3(.79,.89,.89),smoothstep(.14,.93,.62*a.r+.35*b.g+.38*a.b));
  }
`;

/** Only an authored drop can make a curtain. The main run is plumb at
 * the plunge, not a continuation of the swim mesh over the cliff. A short
 * foaming roll turns over the lip; the outer filaments split into jets. */
export function waterfall(f:Fall,field:T.Texture,rivers:readonly River[]=[]) {
  const {dir,foot,lip,halfWidth:w,drop}=f;
  const travel=Math.hypot(foot.x-lip.x,foot.z-lip.z);
  if(!(drop>0 && w>0 && travel<=2.5 && Math.abs(lip.y-foot.y-drop)<.001)) return [];
  const points:number[]=[], coords:number[]=[], indices:number[]=[];
  const upper=rivers.find(r=>feeds(r,f)), end=upper?.points.at(-1);
  const radius=(upper?.widths.at(-1)??2*w)*.5;
  const setback=end ? (lip.x-end.x)*dir.x+(lip.z-end.y)*dir.z : radius+.3;
  const spans=44;
  for(let i=0;i<=spans;i++) {
    const u=2*i/spans-1, cross=u*w;
    const reach=.23+.17*Math.sin(u*19)+.084*Math.sin(u*32);
    const x=foot.x+dir.x*reach-dir.z*cross, z=foot.z+dir.z*reach+dir.x*cross;
    // Curl the crest into the round end of the upper reach. Below the
    // crest all vertices of each strand share the same horizontal point.
    const back=Math.max(.16,setback+.16-Math.sqrt(Math.max(0,radius*radius-cross*cross)));
    const ax=lip.x-dir.x*back-dir.z*cross, az=lip.z-dir.z*back+dir.x*cross;
    const cut=Math.min(drop*.12,.46);
    points.push(ax,lip.y+.028,az, T.MathUtils.lerp(ax,x,.82),lip.y+.06+reach*.13, T.MathUtils.lerp(az,z,.82),
      x,lip.y-cut,z, x,foot.y-.34,z);
    coords.push(u,0,u,.035,u,.09,u,1);
    if(i) for(let j=0;j<3;j++) {
      const k=i*4+j;
      indices.push(k-4,k,k+1,k-4,k+1,k-3);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  g.setIndex(indices);
  const uniforms={...T.UniformsUtils.clone(T.UniformsLib.fog),field:{value:field},time:{value:0},
    lip:{value:new T.Vector4(lip.x,lip.z,dir.x,dir.z)}};
  const curtain=new T.Mesh(g,new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,fog:true,
    vertexShader:`#include <fog_pars_vertex>
      varying vec3 flow;
      varying vec2 world;
      void main(){
        flow=vec3(uv,position.y); world=position.xz;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`#include <fog_pars_fragment>
      varying vec3 flow;
      varying vec2 world;
      uniform float time;
      uniform sampler2D field;
      uniform vec4 lip;
      ${crestWash}
      void main(){
        float x=flow.x,h=flow.y;
        float run=flow.z+time*8.;
        vec3 bristle=texture2D(field,vec2(run*.043,x*1.87)).rgb;
        float comb=texture2D(field,vec2(x*.67,.036*h+.015*bristle.r)).r;
        float edge=smoothstep(.62,1.,abs(x));
        float jet=comb+.37*bristle.r+.29*bristle.b-.36*edge;
        if(jet<.35 && h>.065) discard;
        float white=smoothstep(.46,.98,jet);
        float froth=smoothstep(.76,1.,h+.17*bristle.r)+1.-smoothstep(.01,.14,h);
        vec3 color=mix(vec3(.079,.17,.24),vec3(.75,.89,.91),white);
        color=mix(color,vec3(.99,.99,.94),clamp(.24*bristle.b+froth*(.4+bristle.g),0.,1.));
        // Use a cool, broken wash along the upstream turn instead of a
        // white horizontal shelf. The final stroke lifts at the crest.
        vec3 crest=texture2D(field,vec2(h*3.6-time*.31,x*.78)).rgb;
        vec3 blue=crestWash(world,lip,time,field);
        color=mix(blue,color,smoothstep(.013,.066,h+.023*(crest.g-.51)));
        gl_FragColor=vec4(color,1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  curtain.name='waterfall-ribbon';
  // A handful of soft ink blooms lift and dissolve into paper. No CPU
  // particles or per-frame geometry edits. Expand the cull bound for drift.
  const spray=new T.BufferGeometry(), p:number[]=[], uv:number[]=[], ix:number[]=[];
  for(let i=0;i<15;i++) {
    const d=w*(i/14-.5)*1.9, k=i*4;
    for(const u of [-1,1]) for(const v of [-1,1]) {
      p.push(foot.x-dir.z*d+dir.x*.75,foot.y,foot.z+dir.x*d+dir.z*.75);
      uv.push(u,v,(i*.618)%1);
    }
    ix.push(k,k+2,k+1,k+1,k+2,k+3);
  }
  spray.setAttribute('position',new T.Float32BufferAttribute(p,3));
  spray.setAttribute('puff',new T.Float32BufferAttribute(uv,3)); spray.setIndex(ix);
  spray.computeBoundingSphere(); spray.boundingSphere!.radius+=5;
  const mist=new T.Mesh(spray,new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,fog:true,
    vertexShader:`#include <fog_pars_vertex>
      attribute vec3 puff;
      varying vec3 cloud;
      uniform float time;
      void main(){
        float t=fract(time*.64+puff.z);
        cloud=vec3(puff.xy,t);
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        mvPosition.xy+=vec2(.63*t*sin(91.*puff.z),.12+t*1.9)+puff.xy*vec2(1.36,1.)*(.62+t);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`#include <fog_pars_fragment>
      varying vec3 cloud;
      uniform sampler2D field;
      void main(){
        float t=cloud.z;
        float dab=texture2D(field,.35*cloud.xy+t*.52).g;
        float a=(1.-smoothstep(.09,.96,length(cloud.xy)+.49*(dab-.5)))*sin(3.14159*t);
        gl_FragColor=vec4(.87,.93,.94,a*.45);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mist.name='waterfall-spray';
  return [curtain,mist];
}
