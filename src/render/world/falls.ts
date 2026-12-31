import * as T from 'three';
import { look } from '../look/state';
import { reserveSurface } from '../look/powder';
import { nibTargets, withNib } from '../ink/nib';
import type { Fall, River, Solid } from '../../core/contract';
import type { Heightfield } from '../../core/terrain';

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

// Terrain squares each short plunge to one row of its grid. Other levels
// can still have oblique outlets or a flying jet (the original valley).
export const shelfDepth=2; // the Ascent/Journey cliff cell, in metres
export function shelf(f:Fall) {
  const dx=f.foot.x-f.lip.x,dz=f.foot.z-f.lip.z;
  return (f.dir.x===0 || f.dir.z===0) && dx*f.dir.x+dz*f.dir.z>0 &&
    Math.abs(dx*f.dir.z-dz*f.dir.x)<.001 && Math.hypot(dx,dz)<=2.5;
}

// Follow the actual end tangent, including at an offset or turning pool.
// Stay inside the semicircle's chords (up to 2 mm sagitta), even at the tips.
export function capContact(r:River,upper:boolean,span:number,u:number,fall?:Fall) {
  if(!upper && fall && shelf(fall)) {
    const {dir,foot}=fall;
    return {x:foot.x-dir.z*span*u,z:foot.z+dir.x*span*u,y:r.surfaceY[0],width:span,
      tangentX:-dir.x,tangentZ:-dir.z,radius:span,along:0};
  }
  const i=upper?r.points.length-1:0, a=r.points[i], b=r.points[upper?i-1:1];
  const dx=a.x-b.x,dz=a.y-b.y,len=Math.hypot(dx,dz)||1;
  const radius=r.widths[i]*.5, safe=radius-Math.min(.003,.02*radius), width=Math.min(span,safe);
  const cross=u*width*(upper?1:-1);
  // A reach that starts AT the foot extends its cap back under the cliff.
  // Keep foam, mist and the last row on the exposed diameter instead.
  const atFoot=!upper && fall && Math.hypot(a.x-fall.foot.x,a.y-fall.foot.z)<.01;
  // Land farther inside a round receiving cap: the back arc runs through
  // the cliff toe, leaving a triangular dry hole in the middle of the fall.
  const along=atFoot ? 0 : Math.sqrt(Math.max(0,safe**2-cross**2))*(upper?.95:.56);
  return {x:a.x+(dx*along-dz*cross)/len,z:a.y+(dz*along+dx*cross)/len,y:r.surfaceY[i],width,
    tangentX:dx/len,tangentZ:dz/len,radius:safe,along};
}

/** Its spray would begin inside something solid: the soft quads would come out on the other side, as on the garden's
 * north wall, where nobody can see the fall behind it. Such a fall is drawn without its spray. */
export function sprayWalled({foot,dir}:Fall,solids:readonly Solid[]) {
  const x=foot.x+dir.x*.75,y=foot.y+.6,z=foot.z+dir.z*.75;
  return solids.some(({box:{min,max}})=>x>min.x&&x<max.x&&y>min.y&&y<max.y&&z>min.z&&z<max.z);
}

// Use the upper reach's world-space ink right through the turn.
export const crestWash=`
  vec3 crestWash(vec2 p,vec4 lip,float clock,sampler2D field){
    vec2 d=p-lip.xy;
    vec2 flow=vec2(dot(d,lip.zw)-clock*2.,dot(d,vec2(-lip.w,lip.z)));
    vec3 a=texture2D(field,flow*vec2(.07,.32)).rgb;
    vec3 b=texture2D(field,flow*vec2(.14,.083)+.037*a.g).rgb;
    return mix(vec3(.093,.225,.27),vec3(.79,.89,.89),smoothstep(.14,.93,.62*a.r+.35*b.g+.38*a.b));
  }
`;

/** Only an authored drop makes a curtain. Follow squared shelves down
 * the face; preserve the old valley's longer, freely flying jet. */
export function waterfall(f:Fall,field:T.Texture,rivers:readonly River[]=[],terrain?:Heightfield) {
  const {dir,foot,lip,halfWidth:w,drop}=f;
  const travel=Math.hypot(foot.x-lip.x,foot.z-lip.z);
  if(!(drop>0 && w>0 && travel<=Math.max(2.5,drop) && Math.abs(lip.y-foot.y-drop)<.001)) return [];
  const flight=travel>2.5, stride=flight ? 14 : 4;
  const points:number[]=[], coords:number[]=[], indices:number[]=[];
  const upper=rivers.find(r=>feeds(r,f)), lower=rivers.find(r=>receives(r,f));
  const spans=44, squared=shelf(f), poolY=lower?.surfaceY[0]??foot.y;
  for(let i=0;i<=spans;i++) {
    const u=2*i/spans-1, cross=u*w;
    // A raised end of the roll exposes a straight wall above the still
    // surface. Let its outer filaments meet the pond almost flush.
    const bank=1-T.MathUtils.smoothstep(Math.abs(u),.63,1);
    const lift=.001+bank*(.078+.032*Math.sin(u*19)+.018*Math.sin(u*32));
    const x=lip.x-dir.z*cross, z=lip.z+dir.x*cross;
    const top=upper && !squared ? capContact(upper,true,w,u) : {x,y:lip.y,z};
    const base=lower ? capContact(lower,false,w,u,f) : {x:foot.x-dir.z*cross,z:foot.z+dir.x*cross,y:foot.y};
    if(squared) {
      // Weld the top to the river's last cross-section. The cliff is one
      // bilinear grid cell: sample BOTH rows, staying just outside the
      // stone instead of stretching the upper strands to the pool's arc.
      const head=Math.min(lip.y-.06,(terrain?.height(x,z)??lip.y-.4)+.1);
      const toe=Math.min(head-.1,(terrain?.height(x+dir.x*shelfDepth,z+dir.z*shelfDepth)??poolY)+.1);
      const row=(d:number,y:number)=>{
        points.push(x+dir.x*d,y,z+dir.z*d);
        coords.push(u,Math.min(1,(lip.y-y)/(lip.y-poolY)));
      };
      // At the banks carry the outer strands to the submerged toe's
      // full reach. Otherwise a turning pool can miss the sheet just
      // above the last row even though the submerged edge is covered.
      const landing=shelfDepth+.05;
      row(0,lip.y);row(.035,head);row(landing-.015*bank,toe);
      row(landing,Math.min(poolY-.34,toe-.1));
    } else if(flight) {
      // Roll off the round approach onto a straight crest, then launch
      // horizontally: constant XZ velocity, quadratic descent. Submerge
      // just the last edge so the pool hides the join.
      points.push(top.x,top.y,top.z);coords.push(u,0);
      for(let j=0;j<stride-1;j++) {
        const t=j/(stride-2), crest=top.y+lift;
        points.push(T.MathUtils.lerp(lip.x-dir.z*cross,base.x,t),
          T.MathUtils.lerp(crest,base.y,t*t)-(t===1?.34:0),T.MathUtils.lerp(lip.z+dir.x*cross,base.z,t));
        coords.push(u,.035+.965*t*t);
      }
    } else {
      const cut=Math.min(drop*.12,.46);
      // Short drops keep their plumb final strands inside the pool.
      // Never project the foot's tangent back onto the rim: on turning
      // reaches that folds a triangular flap of water over the dry bank.
      points.push(top.x,top.y,top.z, T.MathUtils.lerp(top.x,x,.87),top.y+lift,T.MathUtils.lerp(top.z,z,.87),
        base.x,top.y-cut,base.z, base.x,base.y-.34,base.z);
      coords.push(u,0,u,.035,u,.09,u,1);
    }
    if(i) for(let j=0;j<stride-1;j++) {
      const k=i*stride+j;
      indices.push(k-stride,k,k+1,k-stride,k+1,k-stride+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(coords,2));
  g.setIndex(indices);
  const uniforms={...T.UniformsUtils.clone(T.UniformsLib.fog),field:{value:field},time:{value:0},
    poolY:{value:poolY},lip:{value:new T.Vector4(lip.x,lip.z,dir.x,dir.z)}};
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
      uniform bool inkPass;
      uniform float poolY;
      ${crestWash}
      void main(){
        float x=flow.x,h=flow.y;
        float run=flow.z+time*8.;
        vec3 bristle=texture2D(field,vec2(run*.043,x*1.87)).rgb;
        float comb=texture2D(field,vec2(x*.67,.036*h+.015*bristle.r)).r;
        // Broad hanging washes, with finer, faster white threads inside
        // them. Break the side margins into jets without perforating the lip.
        float edge=smoothstep(.55,1.,abs(x));
        float veil=smoothstep(.03,.18,h);
        float strand=sin(24.*x+.55*sin(x*15.+flow.z*.42))+.52*sin(49.*x+1.7);
        float jet=comb+.37*bristle.r+.29*bristle.b+.113*strand;
        ${squared ? 'jet-=.19*edge*veil;' : 'if(jet<.33+.62*edge*veil && abs(x)>.69 && h>.055) discard;'}
        float white=smoothstep(.4,1.19,jet-.21*edge);
        float froth=smoothstep(.69,1.,h+.15*(bristle.r-.5)+.06*strand)+1.-smoothstep(.01,.14,h);
        vec3 color=mix(vec3(.079,.17,.24),vec3(.77,.9,.9),white);
        color=mix(color,vec3(.99,.99,.94),clamp(.17*bristle.b+froth*(.32+.67*bristle.g),0.,1.));
        // Use a cool, broken wash along the upstream turn instead of a
        // white horizontal shelf. The final stroke lifts at the crest.
        vec3 crest=texture2D(field,vec2(h*3.6-time*.31,x*.78)).rgb;
        vec3 blue=crestWash(world,lip,time,field);
        color=mix(blue,color,smoothstep(.035,.11,h+.04*(crest.g-.51)*smoothstep(.035,.065,h)));
        // Match the receiving waterline even on short or offset drops.
        float nib=.21*veil*(1.-smoothstep(.76,.98,h))*smoothstep(.28,.72,flow.z-poolY);
        gl_FragColor=vec4(color,inkPass?nib:1.);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  if(look && (look.fx.env || (look.fx.palette && !look.fx.shafts))){
    const mat=curtain.material;
    mat.uniforms.newLook=look.enabled;
    mat.uniforms.season={value:look.mood};
    mat.fragmentShader='uniform bool newLook; uniform vec3 season;\n'+mat.fragmentShader.replace(
      'gl_FragColor=vec4(color,',`
        if(newLook){
          float autumn=mix(float(season.x==1.),float(season.y==1.),season.z);
          color+=vec3(.32,.33,.35)*autumn*(1.-edge)*(.24+.76*white)*(1.-color);
        }
        gl_FragColor=vec4(color,`);
  }
  withNib(curtain.material);
  reserveSurface(curtain.material,'fall');
  curtain.name='waterfall-ribbon';
  // A handful of soft ink blooms lift and dissolve into paper. No CPU
  // particles or per-frame geometry edits. Expand the cull bound for drift.
  const spray=new T.BufferGeometry(), p:number[]=[], uv:number[]=[], ix:number[]=[];
  for(let i=0;i<15;i++) {
    const t=(i/14-.5)*1.9, d=w*t, k=i*4;
    const hit=lower ? capContact(lower,false,w,t,f) : {x:foot.x-dir.z*d,y:foot.y,z:foot.z+dir.x*d};
    for(const u of [-1,1]) for(const v of [-1,1]) {
      p.push(hit.x+dir.x*.75,hit.y,hit.z+dir.z*.75);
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
        mvPosition.xy+=vec2(.84*t*sin(91.*puff.z),.06+t*1.53)+puff.xy*vec2(1.59,1.18)*(.73+t);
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
        gl_FragColor=vec4(.87,.93,.94,a*.61);
        #include <fog_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  // Spray must blend its colour without painting opacity back into the
  // lifted nib. Keep normal alpha for canvas and chase foreground replay.
  mist.material.blendSrcAlpha=T.ZeroFactor;
  mist.material.blendDstAlpha=T.OneFactor;
  mist.onBeforeRender=renderer=>{
    const target=renderer.getRenderTarget();
    mist.material.blending=target && nibTargets.has(target) ? T.CustomBlending : T.NormalBlending;
  };
  mist.onAfterRender=()=>{mist.material.blending=T.NormalBlending;};
  mist.name='waterfall-spray';
  return [curtain,mist];
}
