import * as T from 'three';

// The ceiling and reflected pool use the same unlit wash as the walls. One
// program, no sampler or shadow pass. Powder stops just inside the threshold.
export function caveInk(origin: T.Vector3) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: { origin: { value: origin } },
    vertexShader: `attribute float surface;
      varying float kind;
      varying vec3 v;
      void main(){ kind=surface; v=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      uniform vec3 origin;
      varying vec3 v;
      varying float kind;
      float hash(vec3 p){
        p=fract(p*.1031); p+=dot(p,p.zyx+31.32);
        return fract((p.x+p.y)*p.z);
      }
      float noise(vec3 p){
        vec3 i=floor(p),t=fract(p); t=t*t*(3.-2.*t); vec2 d=vec2(0.,1.);
        return mix(mix(mix(hash(i),hash(i+d.yxx),t.x),mix(hash(i+d.xyx),hash(i+d.yyx),t.x),t.y),
          mix(mix(hash(i+d.xxy),hash(i+d.yxy),t.x),mix(hash(i+d.xyy),hash(i+d.yyy),t.x),t.y),t.z);
      }
      void main(){
        vec3 n=normalize(cross(dFdx(v),dFdy(v)));
        vec3 p=(v-origin)*vec3(-1.,1.,1.);
        vec3 e=normalize(cameraPosition-v);
        vec3 ray=(vec3(18.9,1.54,12.6)-p)*vec3(-1.,1.,1.);
        float d=length(ray); ray/=max(.001,d);
        vec3 a=p; a.y+=.17*p.x-.07*p.z;
        float cloud=noise(a*1.7),stria=noise(a*vec3(2.4,12.,3.)+cloud*.9);
        float dry=noise(a*vec3(13.,35.,12.)),grain=hash(floor(v*220.));
        float wash=cloud*.52+stria*.30+dry*.18,edge=1.-abs(dot(n,e));
        float winter=(1.-smoothstep(2.,11.,p.z+.72*max(0.,p.x-1.)))*(.95-.4*smoothstep(1.,4.,abs(p.x)));
        float cold=max(0.,dot(n,normalize(vec3(-.46,.63,-.73))));
        float lamp=(.3+.88*max(0.,dot(n,ray)))*10./(2.+d*d);
        float snow=smoothstep(.53,.645,n.y+.8*(wash-.58))*(1.-smoothstep(2.,5.,p.z+wash*2.6));
        vec3 tint=mix(vec3(.21,.30,.39),vec3(.54,.66,.72),wash);
        float bands=floor(wash*7.)/7.,seam=1.-smoothstep(.02,.07,abs(stria-.42));
        float deep=.16+.46*bands+.17*max(0.,n.y)-.065*seam+.12*n.x-.12*n.z;
        vec3 col=tint*deep*vec3(.67,.76,.87);
        col+=vec3(.32,.40,.46)*winter*(cold+.3)*(.52+wash);
        col+=vec3(.29,.5,.62)*pow(edge,3.)*(.18+.38*winter);
        col+=vec3(1.,.545,.202)*lamp*(.43+bands);
        col+=vec3(.91,.42,.18)*max(0.,p.x-3.)*.008;
        int k=int(kind+.5);
        if(k==1){
          float flake=noise(a*4.5)+.32*dry;
          float cracks=1.-smoothstep(.0,.025,abs(noise(a*.85+wash*.13)-.42));
          col=mix(col,vec3(.04,.085,.14),.23+cracks*.19);
          float pool=1.-smoothstep(.415,.51,cloud*.32+.68*noise(a*.74)+.18*dry);
          col=mix(col,col*.45+vec3(.085,.175,.24),pool*.84);
          col+=vec3(1.,.53,.16)*pool*pow(max(0.,dot(reflect(-e,n),ray)),24.)*1.8;
          snow=1.-smoothstep(2.,7.4,p.z+wash*3.+1.3*flake+.16*p.x-.9);
          col*=.36+.64*smoothstep(.75,1.6,length(p.xz-vec2(18.53,15.2)));
          col*=.7+.3*smoothstep(0.,1.,length(p.xz-vec2(18.9,12.6)));
        }
        if(k==2 || p.y>11.96 && n.y>.6) snow=1.;
        if(k==3){
          col=vec3(.57,.82,.96)*(.28+.32*wash+.27*edge+.15*n.x+.27*winter)+vec3(.34,.51,.56)*pow(edge,3.)+vec3(.59,.30,.16)*lamp;
          col+=.4*pow(max(0.,dot(reflect(-e,n),normalize(vec3(.42,.06,-.98)))),10.);
          col+=vec3(.07,.13,.21); snow=0.;
        }
        if(k==4)col*=.55;
        col=mix(col,mix(vec3(.44,.57,.7),vec3(.975,.994,1.),.5*winter+wash*.26+.25*cold),snow);
        if(k==0 || k==4)col*=.61+.39*smoothstep(-.12,.41,p.y+wash*.09);
        // Bounce around the elbow, never through to the snow. The north alcove stays cold.
        col+=vec3(.235,.103,.042)*smoothstep(8.,13.,p.z)*smoothstep(-2.,6.,p.x)*(1.-smoothstep(7.,12.,p.x));
        col*=1.-.64*smoothstep(1.,8.,p.z)*(1.-smoothstep(655.,663.,cameraPosition.z));
        col*=1.-.57*smoothstep(15.,18.,p.z);
        // Amber on the jamb and its faint echo on the far wall at the turn.
        // Both are painted into the same wash, not extra lights or passes.
        vec3 spill=(p-vec3(1.65,1.28,4.4))*vec3(.39,.38,.30);
        vec3 turn=(p-vec3(2.1,1.25,12.8))*vec3(.39,.44,.60);
        float glow=max(0.,max(1.-dot(spill,spill),.72*(1.-dot(turn,turn))));
        col+=vec3(.56,.285,.09)*glow*glow*(.48+wash);
        if(k==5)col=vec3(.77,.16,.105);
        if(k==6)col=vec3(.15,.1,.085);
        if(k==7)col=vec3(1.,.94,.64);
        if(k==8)col=vec3(.49,.56,.66)+.18*wash;
        if(k==9)col=mix(vec3(.21,.28,.15),vec3(.73,.68,.43),step(.4,n.y));
        vec3 lampEye=cameraPosition-origin-vec3(-18.9,1.54,12.6);
        if(p.x>12. && dot(ray,e)>0.)col+=vec3(.62,.28,.09)*exp(-2.6*length(cross(lampEye,e)));
        col+=(grain-.5)*.038;
        gl_FragColor=vec4(pow(max(col,vec3(0.)),vec3(2.2)),1.);
        #include <colorspace_fragment>
      }`,
  });
}
