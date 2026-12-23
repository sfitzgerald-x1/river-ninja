import * as T from 'three';

/** The pond is an opaque ink mirror. Lay a translucent wash on that same
 * plane, not a mesh under it (invisible) or in its reflected scene. One
 * instance carries the fish, its displaced bed shadow and a stationary ring. */
export function koiInk(bounds:T.Box3, count:number) {
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,0, 1,-1,0, 1,1,0, -1,1,0,
    -1,-1,1, 1,-1,1, 1,1,1, -1,1,1,
  ],3));
  geometry.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  const strokes=new T.InstancedInterleavedBuffer(new Float32Array(count*12),12).setUsage(T.DynamicDrawUsage);
  for(const [i,name] of ['pose','paint','rise'].entries()) geometry.setAttribute(name,new T.InterleavedBufferAttribute(strokes,4,i*4));
  geometry.boundingSphere=bounds.getBoundingSphere(new T.Sphere());
  geometry.instanceCount=0;
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms:{water:{value:bounds.max.y}},
    vertexShader:`
      uniform float water;
      attribute vec4 pose,paint,rise;
      varying vec2 uvFish,bed;
      varying vec4 brush;
      varying float ring,light;
      void main(){
        vec2 forward=pose.zw, across=vec2(forward.y,-forward.x);
        vec2 p=position.xy;
        ring=position.z>0.?rise.z:-1.;
        vec2 at;
        if(position.z>0.){
          uvFish=p;
          at=rise.xy+vec2(p.x,-p.y)*(ring<1.?.48:0.);
        }else{
          uvFish=p*vec2(.95,.48)-vec2(.17,0.);
          at=pose.xy+(forward*uvFish.x+across*uvFish.y)*paint.x;
        }
        bed=vec2(dot(forward,vec2(.68,-.76)),dot(across,vec2(.68,-.76)))*rise.w;
        vec3 pos=vec3(at.x,water+.003,at.y);
        vec3 ray=cameraPosition-pos;
        light=smoothstep(.06,.45,normalize(ray).y)*(1.-smoothstep(14.,24.,length(ray)));
        brush=paint;
        gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);
      }`,
    fragmentShader:`
      varying vec2 uvFish,bed;
      varying vec4 brush;
      varying float ring,light;
      float stroke(float d,float w){return 1.-smoothstep(-w,w,d);}
      float oval(vec2 p,vec2 c,vec2 radii){return (length((p-c)/radii)-1.)*min(radii.x,radii.y);}
      void main(){
        vec2 p=uvFish;
        float aa=clamp(.65*length(fwidth(p)),.003,.055);
        vec3 ink=vec3(.012,.024,.024),paper=vec3(1.,.951,.80);
        vec4 wash;
        if(ring>=0.){
          float d=length(p)-(.09+.83*ring);
          float rim=stroke(abs(d)-.012,aa)+.6*stroke(abs(d+.18)-.008,aa);
          wash=vec4(paper,rim*(1.-ring)*.72);
        }else{
          float phase=brush.y, variety=brush.z, rush=brush.w;
          vec2 q=p-bed;
          float shadow=stroke(oval(q,vec2(.07,0.),vec2(.39,.101)),.105);
          float v=clamp(-p.x+.16,0.,1.);
          p.y-=v*v*(.30+.19*rush)*sin(phase+5.*p.x)+.009*sin(phase-4.*p.x);
          float x=p.x,y=abs(p.y);
          // A broad forehead narrowing down to a split, flicking tail.
          float body=oval(p,vec2(.103,0.),vec2(.397,max(.056,.113+.094*(x-.1))));
          float t=clamp((-x-.22)/.28,0.,1.);
          float tail=max(max(x+.217,y-.029-t*t*.098),-x-.393-min(.106,y*1.16));
          vec2 fin=vec2(x+.61*y,y);
          float wings=oval(fin,vec2(.254,.132),vec2(.057,.077));
          float fins=min(wings,oval(fin,vec2(-.027,.084),vec2(.036,.043)));
          float shape=min(min(fins,tail),body);
          float line=.012+.006*sin(62.*x+phase*.18);
          float white=mod(variety,4.);
          vec3 daub=white<2.?vec3(.97,.047,.009):vec3(1.,.56,.045);
          vec3 base=white>=2.&&white<3.?vec3(.024,.043,.053):paper;
          vec2 spot=p+vec2(.021*sin(43.*p.y+variety*6.)+.025*sin(12.*variety),.024*sin(x*31.+13.*variety));
          float dots=min(oval(spot,vec2(.32,.018),vec2(.088,.076)),
                     min(oval(spot,vec2(.102,.075*cos(6.*variety)),vec2(.118+.04*sin(9.*variety),.115)),
                         oval(spot,vec2(-.103,-.045),vec2(.066,.071))));
          vec3 pigment=mix(base,daub,white<3.?stroke(dots,aa):0.);
          pigment*=1.-.28*smoothstep(.025,.10,y);
          vec3 color=mix(mix(ink,paper,.71+.15*cos(100.*y+21.*x)),pigment,stroke(body,aa));
          color=mix(ink,color,stroke(shape+line,aa));
          float eye=length(vec2(x-.378,y-.073));
          color=mix(color,ink,stroke(eye-.016,aa));
          float mask=stroke(shape,aa);
          float wake=abs(uvFish.y)-.107-.21*(-x-.16)-.014*sin(17.*x+phase*.55);
          float shine=(stroke(abs(wake)-.012,aa)+.58*stroke(abs(wake+.062)-.007,aa))
            *smoothstep(-1.08,-.49,x)*(1.-smoothstep(-.36,.15,x))*rush;
          wash=vec4(mix(mix(ink,paper,min(1.,shine*3.)),color,mask),max(max(shadow*.3,shine*.78),mask*mix(.67,.90,stroke(body,aa))));
        }
        gl_FragColor=vec4(wash.rgb,wash.a*light);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.name='pond-koi';
  mesh.userData.skipForegroundReplay=true;
  mesh.visible=false;
  return {mesh,strokes};
}
