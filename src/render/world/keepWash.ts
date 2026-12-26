import * as T from 'three';

// One program for the whole keep. Pigments are authored in display space,
// as in the character wash; the post receives linear colour and real depth.
export const enum Finish { Timber, Paper, Sky, Lamp, Straw, Metal, Boards, Stone, Snow, Cloth, Ledge }
export const enum Room { Shell, Guard, Stores, Beams, Armoury, Knights, Passage }

export function keepWash(floor: number, guard: T.Vector3, second: T.Vector3, stores: T.Vector3) {
  return new T.ShaderMaterial({
    uniforms: { floorY: { value: floor }, guard: { value: guard }, second: { value: second }, stores: { value: stores } },
    vertexShader: `
      attribute vec3 dye;
      attribute vec2 grain;
      attribute vec3 cut;
      varying vec3 col, at, n, key;
      varying vec2 board;
      void main(){
        at = position; n = normal; col = dye; key = cut; board = grain;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float floorY;
      uniform vec3 guard, second, stores;
      varying vec3 col, at, n, key;
      varying vec2 board;
      float hash(vec2 p){
        vec3 d=fract(p.xyx*.1031); d+=dot(d,d.yzx+33.33); return fract((d.x+d.y)*d.z);
      }
      float noise(vec2 p){
        vec2 a=floor(p),t=fract(p); t=t*t*(3.-2.*t);
        return mix(mix(hash(a),hash(a+vec2(1,0)),t.x),mix(hash(a+vec2(0,1)),hash(a+1.),t.x),t.y);
      }
      float pool(float a,float b,float d){return 1.-smoothstep(a,b,d);}
      float seam(float t,float width){
        float aa=max(.001,fwidth(t));
        return pool(width-aa*.5,width+aa*.5,abs(fract(t+.5)-.5))*pool(.15,.9,aa);
      }
      void main(){
        int m=int(key.x+.5), room=int(key.y+.5);
        vec3 N=normalize(n), E=normalize(cameraPosition-at);
        float x=at.x, y=at.y-floorY, z=at.z-753.;
        float up=max(0.,N.y), rim=pow(max(0.,1.-abs(dot(N,E))),3.);
        vec2 c=board+.068*key.z;
        vec3 a=col;
        if(m==${Finish.Boards}){
          float lane=floor(x*1.94), joint=(z+hash(vec2(lane,1.))*5.)*.217;
          c=vec2(z,x)+lane*2.15;
          a*=.93+.13*hash(vec2(lane,floor(joint)))-.57*seam(x*1.94,.009)-.29*seam(joint,.0015);
        }
        float cloud=noise(c*vec2(1.6,5.));
        c.y+=.046*noise(c*vec2(.6,3.))+.017*cloud+.012*sin(c.x*2.4+key.z*8.);
        float brush=noise(c*vec2(1.9,51.));
        float ink=.86+.21*(cloud-.5)+.26*brush+.11*(hash(floor(c*380.))-.5)-.11*pool(.015,.18,abs(brush-.53));
        vec3 fire=vec3(1.,.54,.23), cold=vec3(.67,.93,1.15);
        float face=.82+.17*N.y+.11*N.x-.035*N.z;
        vec3 light=vec3(.4,.49,.66)*face, shine=vec3(0.);
        float glow=0., snow=0.;
        if(room==${Room.Guard} || room==${Room.Stores}){
          bool warm=room==${Room.Guard};
          vec3 ray=(warm?guard:stores)-at;
          if(warm && dot(second-at,second-at)<dot(ray,ray))ray=second-at;
          float r=length(ray);
          float incidence=.36+.83*max(0.,dot(N,ray/max(.01,r)));
          glow=incidence*(warm?9.7:7.7)/(1.72+r*r);
          glow+=.31*pool(0.,2.5,abs(ray.x))*pool(.2,4.,abs(ray.z))*up;
          shine+=fire*(.21*up*pool(.2,1.5,abs(ray.x+.27*ray.z))*pool(.5,4.,abs(ray.z))+.09*pool(.3,2.4,r));
          if(!warm){
            light*=vec3(.69,.9,1.22)*(.42+.19*pool(.2,1.6,abs(y)));
            snow=.29*pool(.2,1.8,abs(x-z*.79-23.))*pool(1.,6.,abs(z-25.))*up;
          }else{
            float centre=pool(1.,9.,length(ray.xz));
            light*=vec3(1.16,.89,.95)*(.36+.48*centre);
            glow*=.48+.66*centre;
            glow+=.26*pool(.2,3.6,abs(61.-x))+.16*pool(.2,3.8,abs(z-17.));
            if(m==${Finish.Boards})glow*=.33+.67*smoothstep(-.6,.65,max(abs(ray.x)-1.4,abs(ray.z)-1.5));
          }
        }else if(room==${Room.Beams} || room==${Room.Knights}){
          bool high=room==${Room.Beams};
          float crossLight=high?x-.96*z-1.2*y+.6:x+.89*z-1.1*y-7.;
          float slash=pool(1.15,1.73,abs(crossLight))+.73*pool(.69,1.15,abs(crossLight-4.3));
          float pane=pool(.35,.56,abs(mod(crossLight+.6,1.2)-.6));
          float rake=(.08+slash*(.38+.62*pane))*pool(1.95,10.,abs(z-(high?10.:25.)));
          snow=.26*smoothstep(3.,6.,y)+(.029+1.2*rake)*up;
          float wall=high?min(abs(z),abs(21.-z)):abs(z-33.);
          glow=(high?1.32:.44)*pool(.1,5.,wall)*pool(1.1,5.,y)*(.24+.76*pool(.18,1.8,abs(mod(x+1.85,3.7)-1.85)));
          shine+=vec3(.36,.62,.87)*pow(slash*.9*pane,2.)*up*.22;
          light*=high?vec3(.77):vec3(.56,.76,1.04);
        }else if(room==${Room.Armoury}){
          glow=.83*pool(0.,5.,abs(z-1.7))+.43*pool(.2,6.,abs(x+28.));
          snow=.51*pool(.2,1.6,abs(x+.47*z+21.))*up;
          light*=vec3(.92,.92,1.03);
        }else if(room==${Room.Shell}){
          light*=vec3(1.47,1.39,1.23);
        }else{
          glow=.49*pool(.2,4.,abs(mod(x+3.,6.)-3.))*pool(.4,4.,abs(y));
          light*=vec3(.91,.8,.78);
        }
        if(m==${Finish.Stone}){
          float course=y*1.55, end=(abs(N.x)>.5?z:x)*.77+.5*floor(course);
          ink=.87+.19*cloud+.08*brush-.34*max(seam(course,.018),seam(end,.009));
        }
        vec3 pigment=a*(light+fire*glow+cold*snow)*ink+shine+vec3(.027,.05,.084)*rim;
        if(m==${Finish.Paper})pigment=col*(.66+.53*pool(0.,1.55,abs(y-1.55)))*(.84+.18*cloud+.06*brush);
        if(room==${Room.Guard} && m==${Finish.Paper})pigment*=.71;
        if(m==${Finish.Ledge})pigment+=col*vec3(.43,.41,.37)*ink;
        if(m==${Finish.Sky})pigment=col*(.82+.18*cloud+.08*brush)*mix(vec3(.58,.72,.9),vec3(1.),smoothstep(4.,9.,y));
        if(m==${Finish.Lamp})pigment=col*(1.31-.41*rim-.28*seam(y*13.,.045));
        if(m==${Finish.Metal})pigment+=col*rim*.28+glow*fire*.09;
        if(m==${Finish.Straw})pigment*=.77+.23*pool(.1,.5,fract(board.x*48.+cloud));
        if(m==${Finish.Snow})pigment=col*(.78+.16*cloud+.06*brush);
        float air=distance(at,cameraPosition);
        pigment=mix(pigment,vec3(.29,.35,.46),smoothstep(3.,27.,air)*.29);
        pigment=mix(pigment,vec3(.72,.8,.89),smoothstep(48.,185.,air));
        gl_FragColor=sRGBTransferEOTF(vec4(clamp(pigment,0.,1.),1.));
        #include <colorspace_fragment>
      }`,
  });
}
