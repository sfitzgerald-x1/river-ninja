import { MathUtils, type BufferGeometry, type Material } from 'three';

// Sample in world metres. The narrower kit wood and the planted shaft
// overlap, but neither the phase nor the brush size jumps at the join.
export const coniferInk=`
  vec3 coniferInk(vec3 point,bool cedar) {
    vec2 across=vec2(dot(point.xz,vec2(.79,.61)),dot(point.xz,vec2(-.61,.79)));
    vec2 scar=texture2D(inkMap,vec2(.091*point.y,across.y*.71)).rg;
    float groove=across.x+.054*scar.r+.014*sin(1.68*point.y+across.y);
    vec2 hair=texture2D(inkMap,vec2(.115*point.y,groove*1.83)).rg;
    vec3 dye=cedar ? vec3(.094,.051,.036) : vec3(.051,.046,.042);
    dye*=.36+1.29*smoothstep(.29,.69,hair.g);
    dye*=.53+.9*smoothstep(.27,.66,scar.g);
    dye+=vec3(.128,.115,.094)*smoothstep(.56,.74,hair.g)*hair.r;
    if(cedar) dye=mix(dye,vec3(.069,.108,.041)*hair.g,smoothstep(.58,.83,scar.g));
    return dye;
  }`;

/** Retain each crown's illumination, snow, side mode and sight path.
 * The sugi shares its atlas with other plants; 3 marks its wood alone. */
export function coatBranches(material:Material,cedar:boolean) {
  const shade=material.onBeforeCompile;
  material.defines={...material.defines,INK_CONIFER:cedar?2:1};
  material.onBeforeCompile=(shader,renderer)=>{
    shade.call(material,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('void main()',coniferInk+'\nvoid main()')
      .replace('#include <opaque_fragment>',`
        ${cedar?'if(vFanWash>2.5)':''} {
          vec3 branch=cameraPosition-vViewPosition*mat3(viewMatrix);
          float light=clamp(.36+.72*intensity,.36,1.38)*(.38+.78*facing);
          outgoingLight=coniferInk(branch,${cedar})*light;
        }
        #include <opaque_fragment>`);
  };
}

/** The nature kit was exported with the bottom of its trunk squeezed down
 * to 12% of its width, then swelling back out under the lowest branches.
 * The planted bole now runs through that entire section. Tuck the old core
 * (and just the inner ends of its boughs) inside it, not the crown. Work
 * in normalized kit coordinates, before either the garden or Forest scales
 * the tree. The outer branches, sprays, UVs and leaf geometry don't move. */
export function tuckPine(g:BufferGeometry) {
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),r=Math.hypot(x,z);
    if(r>.1 || y>.92) continue;
    const fork=MathUtils.smoothstep(r,.066,.1);
    const k=.045+.955*Math.max(fork,MathUtils.smoothstep(y,.81,.92));
    p.setXYZ(i,k*x,y,k*z);
  }
  g.computeVertexNormals();
  return g;
}
