import{Cn as e,Dt as t,Gt as n,O as r,Ot as i,Tn as a,Vt as o,an as s,in as c,kt as l,nn as u,on as d,p as f,s as p,xn as m,z as h}from"./material-BoCzpF0K.js";import{n as g,t as _}from"./nib-DY7SxbYZ.js";var v=28,y=`varying vec2 st; void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }`,b=class{target=new a(1,1,{colorSpace:c,depthTexture:new h(1,1)});ghost=new a(1,1,{colorSpace:c,depthTexture:new h(1,1)});foreground=new a(1,1,{colorSpace:c});frontObjects=[];paper=new r(f(1121));screen=new s;resolved;blit=new i(new n(2,2),new l({depthTest:!1,depthWrite:!1}));camera=new o(-1,1,1,-1,0,1);mask=new i(this.blit.geometry,new d({uniforms:{ghostDepth:{value:this.ghost.depthTexture}},vertexShader:y,fragmentShader:`uniform sampler2D ghostDepth; varying vec2 st;
      void main(){
        float z=texture2D(ghostDepth,st).r;
        gl_FragDepth=z<1.?z:0.;
        gl_FragColor=vec4(0.);
      }`,depthFunc:1}));quad=new i(this.blit.geometry,new d({uniforms:{pigment:{value:this.target.texture},depthMap:{value:this.target.depthTexture},ghost:{value:this.ghost.texture},ghostDepth:{value:this.ghost.depthTexture},hasGhost:{value:!1},foreground:{value:this.foreground.texture},hasFront:{value:!1},gorge:{value:new e},eyeToWorld:{value:new t},paper:{value:this.paper},pixel:{value:new m},planes:{value:new m},span:{value:new m}},vertexShader:y,fragmentShader:`
  uniform sampler2D pigment, depthMap, paper, ghost, ghostDepth, foreground;
  uniform bool hasGhost, hasFront;
  uniform vec2 pixel, planes, span;
  uniform vec4 gorge;
  uniform mat4 eyeToWorld;
  varying vec2 st;
  float distanceAt(vec2 uv) {
    float z = texture2D(depthMap,uv).x;
    return planes.x*planes.y / (planes.y*(1.-z) + planes.x*z);
  }
  float crease(float l, float r, float mid, float width) {
    vec2 a = normalize(vec2(mid-l,width));
    vec2 b = normalize(vec2(r-mid,width));
    return 1.-dot(a,b);
  }
  void main() {
    vec4 fibre = texture2D(paper,gl_FragCoord.xy/512.);
    float grain = (fibre.r-.5)*fibre.a;
    float z = distanceAt(st);
    float fade = exp(-.00032*z*z);
    vec4 fibres = texture2D(paper,gl_FragCoord.xy/vec2(3340.,1620.));
    float pressure=clamp(1.16+(fibres.r-.5)*fibres.a*51.+grain*15.,.02,1.58);
    vec2 radius = pixel * (1.+fade*1.93) * (.31+.62*pressure);
    vec2 x=vec2(radius.x,0.), y=vec2(0.,radius.y);
    float l=distanceAt(st-x), r=distanceAt(st+x), b=distanceAt(st-y), t=distanceAt(st+y);
    vec2 width = z*radius*span;
    float edge = max(crease(l,r,z,width.x),crease(b,t,z,width.y));
    // Reciprocal depth is affine across a projected plane. Subtract the
    // opposing slope so grazing views of flat water don't turn into speckle.
    float gap=max(2.-z/l-z/r,2.-z/b-z/t);
    float stroke = max(smoothstep(.24,.91,edge)*.70,smoothstep(.012,.079,gap));
    // Pull the nib onto the lighter side too, but keep its depth on the near
    // silhouette. Otherwise a dark roof against the sky has no visible margin.
    float front=min(min(l,r),min(t,b));
    float rim=smoothstep(.09,.38,(z-front)/z)*exp(-.00053*front*front);
    vec4 mid=texture2D(pigment,st);
    vec4 left=texture2D(pigment,st-x), right=texture2D(pigment,st+x);
    vec4 down=texture2D(pigment,st-y), up=texture2D(pigment,st+y);
    vec3 base=mid.rgb;
    vec3 bleed=(left.rgb+right.rgb+down.rgb+up.rgb)*.25;
    float wet=clamp(.14+grain*3.+.067*pressure,.04,.32);
    vec3 color=mix(base,bleed,wet);
    color=mix(color,min(bleed,base),stroke*wet);
    float line=max(stroke*fade,rim*.72)*min(.99,pressure*.94);
    // Don't encircle each pale blossom with the full black silhouette nib.
    // Dark vermilion (scarf, enemy tunics and gates) retains its contour.
    float blush = smoothstep(.33,.57,base.r)*smoothstep(.055,.15,base.g)*smoothstep(.12,.28,base.r-base.g);
    line*=1.-.94*blush*smoothstep(.55,.81,base.b/max(.001,base.g));
    // Hot orange, but not the scarf's deep red. Preserve pigment on leaf-sized marks.
    float autumn=smoothstep(.26,.59,base.r)*smoothstep(.036,.095,base.g)*
      (1.-smoothstep(.16,.41,base.b))*smoothstep(.22,.49,base.r-base.g);
    line*=1.-.75*autumn;
    // The opaque wash stores nib pressure in alpha (normally 1). Use the
    // foremost tap on both sides of a silhouette: a character in front of
    // a chipped rock still gets its full outline. Reuse the bleed samples.
    float nib=z<=front ? mid.a : front==l ? left.a : front==r ? right.a : front==b ? down.a : up.a;
    // Either side of a skyline can own the centre tap. Only release the
    // broken bank stroke against sky or a much more distant backdrop, never
    // between neighbouring folds (e.g. 15.61 m against 18.67 m).
    float back=max(z,max(max(l,r),max(t,b)));
    float nearTap=min(z,front);
    if(gorge.z>0. && nib<1. && back>nearTap+8.) {
      vec2 uv=st+(z<=front ? vec2(0.) : front==l ? -x : front==r ? x : front==b ? -y : y);
      vec3 ray=vec3((uv-.5)*span,-1.);
      vec3 bank=(eyeToWorld*vec4(ray*nearTap,1.)).xyz;
      float margin=length(bank.xz-gorge.xy)-gorge.z;
      // Leave the fanned-out sheet and the crest's wet brush marks alone.
      float land=smoothstep(1.55,1.85,margin)*(1.-smoothstep(11.,12.,margin));
      land*=smoothstep(.04,.075,abs(bank.y-gorge.w));
      float sky=max(smoothstep(.95,.99,back/planes.y),smoothstep(8.,20.,back-nearTap));
      nib=mix(nib,1.,land*sky);
    }
    line*=nib;
    color=mix(color,vec3(.001,.002,.003),line);
    float haze=smoothstep(29.,165.,z)*(1.-smoothstep(.84,1.,z/planes.y));
    color=mix(color,vec3(.93,.91,.86),haze*(.19+grain*.9));
    vec2 corner = st-.5;
    color *= 1.-.21*dot(corner,corner);
    // Apply pressure and paper in linear light on both direct and upscaled
    // paths. Scale grain with luminance so black silhouettes retain their ink.
    float pressureFade=1.-.56*line;
    color*=pressureFade*pressureFade;
    color+=grain*1.9*sqrt(max(color,vec3(.0001)));
    // Blend one nearest surface, never a stack of alpha cards. The original
    // scene depth (including the scarf and enemy) remains untouched.
    if(hasGhost) {
      float g=texture2D(ghostDepth,st).x;
      if(g<texture2D(depthMap,st).x) {
        vec4 wash=texture2D(ghost,st);
        vec2 dx=vec2(2.*pixel.x,0.),dy=vec2(0.,2.*pixel.y);
        float back=max(max(texture2D(ghostDepth,st+dx).x,texture2D(ghostDepth,st-dx).x),
                       max(texture2D(ghostDepth,st+dy).x,texture2D(ghostDepth,st-dy).x));
        float contour=smoothstep(.03,.09,(back-g)/max(.00001,1.-g));
        vec3 ink=mix(wash.rgb,vec3(.003),contour);
        // Foreground is already in the scene. Put it over the other side
        // of the mix too: F over mix(scene, ink) = mix(F over scene, F over ink).
        if(hasFront) {
          vec4 f=texture2D(foreground,st);
          ink=f.rgb+(1.-f.a)*ink;
        }
        color=mix(color,ink,mix(wash.a,1.,.18*contour));
      }
    }
    gl_FragColor = vec4(max(color,vec3(0.)),1.);
    #include <colorspace_fragment>
  }`,depthTest:!1,depthWrite:!1}));constructor(){g.add(this.target),this.paper.wrapS=this.paper.wrapT=u,this.screen.add(this.quad)}setSize(e,t,n){let r=Math.min(n,1920/e,1080/t),i=Math.max(1,Math.round(e*r)),o=Math.max(1,Math.round(t*r));this.target.setSize(i,o),this.ghost.setSize(i,o),this.foreground.setSize(i,o),r<n?(this.resolved??=new a(i,o,{colorSpace:c,depthBuffer:!1}),this.resolved.setSize(i,o),this.blit.material.map=this.resolved.texture):(this.resolved?.dispose(),this.resolved=void 0,this.blit.material.map=null),this.quad.material.uniforms.pixel.value.set(1/i,1/o)}render(e,t,n,r){let i=this.quad.material.uniforms,a=n.projectionMatrix.elements;i.planes.value.set(n.near,n.far),i.span.value.set(2/a[0],2/a[5]);let o=e.getRenderTarget(),s=p.get(t),c=n.layers.mask,l=e.shadowMap.autoUpdate,u=t.background,d=e.autoClear;i.hasGhost.value=!!s?.active,i.hasFront.value=!1;let f=0;try{s?.active&&(s.pass.value=1),e.setRenderTarget(this.target),e.render(t,n);let r=_.get(t);if(r?(i.gorge.value.set(r.foot.x,r.foot.z,r.halfWidth,r.lip.y),i.eyeToWorld.value.copy(n.matrixWorld)):i.gorge.value.z=0,s?.active){let r=e.renderLists.get(t,0).transparent;for(let e=0;e<r.length;e++){let{object:t,material:n}=r[e];`material`in t&&t.material===n&&n.transparent&&n.blending===1&&n.depthTest&&!n.depthWrite&&!t.layers.isEnabled(v)&&(this.frontObjects[f++]=t,t.layers.enable(v))}s.pass.value=2,n.layers.set(29),e.shadowMap.autoUpdate=!1,e.setRenderTarget(this.ghost),e.render(t,n),f&&(e.setRenderTarget(this.foreground),e.render(this.mask,this.camera),e.autoClear=!1,t.background=null,n.layers.set(v),e.render(t,n),e.autoClear=d,i.hasFront.value=!0)}this.resolved&&(e.setRenderTarget(this.resolved),e.render(this.screen,this.camera))}finally{for(let e=0;e<f;e++)this.frontObjects[e].layers.disable(v),this.frontObjects[e]=null;t.background=u,e.autoClear=d,s&&(s.pass.value=0),e.shadowMap.autoUpdate=l,n.layers.mask=c,e.setRenderTarget(o)}e.render(this.resolved?this.blit:this.screen,this.camera)}dispose(){g.delete(this.target),this.resolved?.dispose(),this.blit.material.dispose(),this.foreground.dispose(),this.mask.material.dispose(),this.ghost.dispose(),this.target.dispose(),this.paper.dispose(),this.quad.geometry.dispose(),this.quad.material.dispose()}};export{b as t};