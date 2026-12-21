import * as T from 'three';

// A single opaque pass, including both faces of the seal and the brush flames.
// No new program, transparent replay or shadow variant when a gate opens.
export function barMaterial(field:T.Texture) {
  return new T.ShaderMaterial({
    name:'Court bars',side:T.DoubleSide, fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),now:{value:0},field:{value:field}},
    vertexShader:`
      #include <fog_pars_vertex>
      uniform float now;
      attribute vec4 part, frame;
      attribute vec3 wash;
      attribute vec2 clock;
      varying vec3 dye;
      varying vec4 mark;
      varying float margin;
      varying vec2 grain;
      void main() {
        float t=clock.y<0.?1.:(clock.y>0.?smoothstep(0.,clock.y,now-clock.x):0.);
        float w=frame.x,h=frame.y,d=frame.z;
        vec2 axis=abs(frame.w)>1.5?vec2(0.,sign(frame.w)):vec2(sign(frame.w),0.);
        vec3 p=part.xyz;
        dye=wash;
        grain=(part.w==4.?part.yx:part.xy)*vec2(.78,.18)+.37*part.z;
        mark=vec4(0.);
        margin=1.;
        if(part.w==1.) {
          // Lift into a slot, never up through the wall-walk floor.
          p.y+=h*t;
          margin=h-p.y;
        } else if(part.w==2. || part.w==3.) {
          float s=part.w==2.?-1.:1.;
          p.x+=s*w*.51*t;
          margin=w*.5-s*p.x;
        } else if(part.w==4.) {
          // Sill hinge at the outer face. The folded heel takes up the
          // extra height of the 5 m opening over the 4 m stone causeway.
          float a=t*1.57079633;
          float y=p.y*mix(1.,min(1.,w/h),t), z=p.z-d*.5;
          p.y=y*cos(a)-z*sin(a);
          p.z=d*.5+y*sin(a)+z*cos(a);
          // The causeway already has collision. Flatten the timbers to
          // the painted surface as they settle; no step above the deck.
          p.y=mix(p.y,.007-.024*part.z/d,smoothstep(.95,1.,t));
        } else if(part.w==5. || part.w==6.) {
          if(part.w==6.) {
            float tip=max(0.,p.y-.65*h);
            p.x+=tip*.13*sin(9.*now+p.x*8.);
            p.y+=tip*.19*sin(12.*now+p.x*11.);
            dye*=1.7;
            margin=.4-t;
          }
          p.y-=h*t*(1.05+.14*abs(p.x));
          margin=min(margin,p.y);
        } else {
          // Leave the cleared seal by the header, not on the moving leaf.
          mark=vec4(part.x,part.y-.46*h,sign(part.z),min(min(w*.61,h*.53),2.17));
          mark.xy*=2./mark.w;
          if(clock.y!=0.) mark.w=-mark.w;
          p.x*=1.-.32*t;
          p.y=mix(p.y,h-.08+(mark.y-1.)*abs(mark.w)*.34,t);
        }
        vec3 delta=p-part.xyz;
        vec3 world=position+vec3(dot(delta.xz,axis.yx),delta.y,dot(delta.xz,axis*vec2(-1.,1.)));
        vec4 mvPosition=modelViewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      uniform sampler2D field;
      varying vec3 dye;
      varying vec4 mark;
      varying float margin;
      varying vec2 grain;
      float stroke(vec2 p, vec2 a, vec2 b) {
        vec2 v=b-a;
        return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
      }
      vec3 seal(vec2 p,bool cleared) {
        vec3 rim=vec3(.03,.011,.015), brass=vec3(1.,.53,.103), paper=vec3(1.,.91,.66);
        vec2 q=abs(p);
        float edge=q.x+q.y;
        if(edge>1.) discard;
        if(edge>.94) return rim;
        if(edge>.84 || (min(q.x,q.y)<.042 && abs(max(q.x,q.y)-.645)<.042)) return brass;
        vec3 lacquer=cleared?vec3(.004,.215,.14):vec3(.92,.019,.007);
        if(edge>.75) return lacquer*.55;
        float feather=clamp(fwidth(p.y)*.6,.005,.04);
        if(cleared) {
          float line=min(stroke(p,vec2(-.39,.01),vec2(-.13,-.25)),stroke(p,vec2(-.13,-.25),vec2(.39,.27)));
          return mix(paper,lacquer,smoothstep(.071-feather,.071+feather,line));
        }
        float loop=abs(length(vec2(p.x,max(0.,p.y-.12)))-.205)-.05;
        float body=max(q.x-.30,abs(p.y+.073)-.21);
        float key=min(length(p+vec2(0.,.018))-.07,max(q.x-.036,abs(p.y+.12)-.075));
        vec3 face=mix(paper,lacquer,smoothstep(-feather,feather,min(body,max(loop,-p.y))));
        return mix(rim,face,smoothstep(-feather,feather,key));
      }
      void main() {
        if(margin<=0.) discard;
        vec3 pigment=texture2D(field,grain).rgb;
        vec3 rgb=dye*(.66+.86*pigment.r-.24*pigment.b)+vec3(.032,.024,.014)*pigment.b;
        if(mark.w!=0.) {
          if((mark.z>0.)!=gl_FrontFacing) discard;
          rgb=seal(vec2(mark.x*mark.z,mark.y),mark.w<0.);
        }
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}
