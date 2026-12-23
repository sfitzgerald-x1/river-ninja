import * as T from 'three';
import { orderedFade, StrokeWeight, type Washes } from './paint';

/** Frayed ribbons of pigment unwind around the disappearing silhouette.
 * The same paths run in reverse as it reforms. VFX owns the portal itself. */
export function unravel(wash: Washes) {
  const g = new T.BufferGeometry(),
    verts: number[] = [],
    idx: number[] = [];
  for (let i = 0; i < 13; i++)
    for (let j = 0; j <= 24; j++) {
      const k = verts.length / 3;
      verts.push(i, j / 24, -1, i, j / 24, 1);
      if (j) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 2);
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    fog: true,
    // Fade with distance only: invulnerability during a blink must not thin the ribbons.
    uniforms: { ...wash, fade: new StrokeWeight() },
    vertexShader: `
      #include <fog_pars_vertex>
      uniform float presence;
      varying vec2 st;
      void main(){
        float i=position.x,t=position.y;
        float k=sin(3.14159*presence);
        float a=i*2.4+(1.-presence)*5.+t*2.7;
        float y=(i-6.)*.133+(t-.5)*.49+.069*sin(a);
        float r=k*(.45+.17*sin(i*5.))*(1.-.88*t);
        vec4 mvPosition=modelViewMatrix*vec4(0.,1.05,0.,1.);
        float w=.031*k*position.z*sin(3.14159*t)*(.8+.32*cos(16.*t+i));
        mvPosition.xyz+=vec3(r*cos(a)+y*.16,y+w,r*sin(a));
        gl_Position=projectionMatrix*mvPosition;
        st=vec2(t,position.z);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D brush;
      uniform float fade;
      varying vec2 st;
      void main(){
        float bristle=texture2D(brush,st*vec2(.32,.07)).r;
        if(abs(st.y)+.64*bristle>.98 || bristle+st.x*.35>.89)discard;
        ${orderedFade}
        gl_FragColor=vec4(.004,.001,.002,1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  return new T.Mesh(g, mat);
}
