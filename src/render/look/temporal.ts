import * as T from 'three';
import {nibTargets} from '../ink/nib';
import type {Look} from './state';

// Two exposure samples. Alternate the pigment target, not the finished
// picture: no feedback of paper, ghost masks, bloom or earlier estimates.
// The moving camera supplies the subpixel offset. Never jitter its projection
// (the same camera also projects telegraphs, ghosts and the player's scarf).
const history=`
  // Sight and temporal reuse are mutually exclusive. The same colour/depth
  // pair is bound to the previous exposure only on non-Sight frames.
  #define lastPaint ghost
  #define lastDepth ghostDepth
  uniform mat4 lastEye;
  uniform bool reuseInk;
  float oldDistance(vec2 uv){
    float d=texture2D(lastDepth,uv).x;
    return planes.x*planes.y/(planes.y*(1.-d)+planes.x*d);
  }
  void steadyInk(inout vec3 paint,inout float stroke,inout float rim,vec3 low,vec3 high,
                 float z,vec2 x,vec2 y,vec2 width){
    // Transparent swipes, alerts and trailing cloth can have the depth of
    // the road behind them. Keep the chase camera’s action area live, with
    // a soft shoulder beyond the blade's reach. Use lens units on ultrawide.
    vec2 focus=(st-vec2(.5,.415))*vec2(span.x/span.y,1.);
    float outside=smoothstep(.28,.38,length(focus));
    if(outside<=0.) return;
    vec3 old=(lastEye*vec4((st-.5)*span*z,-z,1.)).xyz;
    if(old.z>=-1.) return;
    vec2 uv=.5-old.xy/(span*old.z);
    vec2 border=min(uv,1.-uv)/pixel;
    if(min(border.x,border.y)<4.) return;
    vec2 shift=(uv-st)/pixel;
    float speed=dot(shift,shift);
    if(speed<.0004 || speed>1600.) return;
    float d=oldDistance(uv);
    float trust=1.-smoothstep(.002,.012,abs(d+old.z)/z);
    if(trust<=0.) return;
    vec4 previous=texture2D(lastPaint,uv);
    vec3 c=previous.rgb;
    if(c.r>1.8*max(c.g,c.b) || (previous.a>.966 && previous.a<.999)) return;
    // Don't let a departing flash borrow a receiver's depth.
    if(max(c.r,max(c.g,c.b))>.89 && max(paint.r,max(paint.g,paint.b))<.38) return;
    // Clip to the current cross. Reject reactive colours (particle flashes,
    // transparent sprites and shadows on a surface which didn't move).
    vec3 clipped=clamp(c,low,high);
    vec3 outlier=abs(clipped-c);
    trust*=1.-smoothstep(.027,.14,max(max(outlier.r,outlier.g),outlier.b));
    if(trust<=0.) return;
    float weight=.48*outside*trust*smoothstep(.0004,.045,speed)*(1.-smoothstep(196.,1600.,speed));
    // Rebuild the opposite exposure's line coverage with today's brush
    // radius and pressure, not yesterday's grain or a blurred black pixel.
    float a=oldDistance(uv-x), b=oldDistance(uv+x);
    float c0=oldDistance(uv-y), e=oldDistance(uv+y);
    float oldFront=min(min(a,b),min(c0,e));
    if(oldFront<7.) return;
    paint=mix(paint,clipped,.76*weight);
    float creaseOld=max(crease(a,b,d,width.x),crease(c0,e,d,width.y));
    float gapOld=max(2.-d/a-d/b,2.-d/c0-d/e);
    float lineOld=max(.70*smoothstep(.24,.91,creaseOld),smoothstep(.012,.079,gapOld));
    stroke=mix(stroke,lineOld,weight);
    rim=mix(rim,smoothstep(.09,.38,(d-oldFront)/d)*exp(-.00053*oldFront*oldFront),weight);
  }
`;

export class TemporalInk {
  readonly other=new T.WebGLRenderTarget(1,1,{colorSpace:T.SRGBColorSpace,depthTexture:new T.DepthTexture(1,1)});
  private prevView=new T.Matrix4();
  private projection=new T.Matrix4();
  private eye={value:new T.Matrix4()};
  private valid={value:false};
  private time=NaN;
  private epoch=-1;
  private camera?:T.PerspectiveCamera;
  private writeOther=false;
  constructor(private look:Look,private material:T.ShaderMaterial){
    nibTargets.add(this.other);
    const u=material.uniforms;
    u.lastEye=this.eye;u.reuseInk=this.valid;
    material.fragmentShader=material.fragmentShader
      .replace('void main() {',history+'\nvoid main() {')
      .replace('vec3 bleed=',`if(reuseInk && newLook && !keepRed && !keepPaper && !hasGhost &&
          min(front,z)>7. && z<115. && code==255. && max(base.r,max(base.g,base.b))<.83 &&
          base.r<=1.8*max(base.g,base.b) && min(min(left.a,right.a),min(up.a,down.a))>.999){
        vec3 lo=min(min(left.rgb,right.rgb),min(up.rgb,down.rgb));
        vec3 hi=max(max(left.rgb,right.rgb),max(up.rgb,down.rgb));
        steadyInk(base,stroke,rim,min(lo,base),max(hi,base),z,x,y,width);
      }
      vec3 bleed=`);
  }
  begin(primary:T.WebGLRenderTarget,ghost:T.WebGLRenderTarget){
    const u=this.material.uniforms;
    const target=this.writeOther?this.other:primary, last=this.writeOther?primary:this.other;
    u.pigment.value=target.texture;u.depthMap.value=target.depthTexture;
    const pair=u.hasGhost.value ? ghost : last;
    u.ghost.value=pair.texture;u.ghostDepth.value=pair.depthTexture;
    this.valid.value=false;
    return target;
  }
  // Called after the scene draw, when Three has updated matrixWorldInverse.
  capture(camera:T.PerspectiveCamera,time:number,ghost:boolean){
    const delta=time-this.time, next=this.look.enabled.value && !ghost;
    if(next && this.camera===camera && this.epoch===this.look.epoch && delta>0 && delta<.09 &&
        this.projection.equals(camera.projectionMatrix) && !this.prevView.equals(camera.matrixWorldInverse)){
      const m=this.eye.value.multiplyMatrices(this.prevView,camera.matrixWorld).elements;
      this.valid.value=m[10]>.98 && m[12]**2+m[13]**2+m[14]**2<2.25;
    }
    this.writeOther=!this.writeOther;
    this.camera=next?camera:undefined;this.time=time;this.epoch=this.look.epoch;
    this.prevView.copy(camera.matrixWorldInverse);this.projection.copy(camera.projectionMatrix);
  }
  resize(w:number,h:number){this.other.setSize(w,h);this.camera=undefined;}
  dispose(){nibTargets.delete(this.other);this.other.dispose();}
}
