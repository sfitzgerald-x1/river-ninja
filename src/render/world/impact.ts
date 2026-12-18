import * as T from 'three';
import { Rng } from '../../core/math';

/** One short-lived burst on both faces of the door. A shared time uniform
 * drives static brush quads; no particle buffers are rewritten per frame. */
export function gateImpact(width: number, height: number, depth: number) {
  const rng = new Rng(619), vertices: number[] = [], kicks: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const side of [-1, 1]) for (let i = 0; i < 86; i++) {
    const dust = i < 32, direction = i % 2 ? -1 : 1;
    const x = dust ? rng.range(-.48, .48) * width : rng.range(-.15, .15);
    const y = dust ? .05 : rng.range(.16, .91) * height;
    const dx = direction * rng.range(.08, .48) * width, dy = rng.range(.07, .36) * height;
    const size = dust ? rng.range(.16, .41) : rng.range(.015, .069);
    const start = vertices.length / 3;
    for (const v of [-1, 1]) for (const u of [-1, 1]) {
      vertices.push(x, y, side * (depth / 2 + .03));
      kicks.push(dx, dy, size, dust ? 1 : 0);
      uv.push(u, v);
    }
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute('kick', new T.Float32BufferAttribute(kicks, 4));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  const mesh = new T.Mesh(g, new T.ShaderMaterial({
    uniforms: { age: { value: 0 }, opening: { value: false }, halfWidth: { value: width * .5 } },
    transparent: true, side: T.DoubleSide, depthWrite: false,
    vertexShader: `
      attribute vec4 kick;
      uniform float age, halfWidth;
      uniform bool opening;
      varying vec2 coord;
      varying float dust;
      void main(){
        coord=uv; dust=kick.w;
        float t=1.-(1.-age)*(1.-age);
        vec3 q=position;
        // The opening thud lands at the jambs. On closure the ink shivers
        // at the centre seam while the solid leaves remain perfectly still.
        if(opening) {
          q.x=sign(kick.x)*halfWidth+q.x*.16+kick.x*.28*t;
          q.y*=.21;
        } else {
          q.x+=kick.x*t+.072*sin(age*26.)*(1.-age);
        }
        q.y+=kick.y*t*(1.-.79*age);
        q.z+=sign(q.z)*.32*t;
        float radius=kick.z*mix(1.-age,.62+t,dust);
        vec2 axis=normalize(kick.xy);
        q.xy+=radius*(uv.x*axis*mix(2.9,1.,dust)+uv.y*vec2(-axis.y,axis.x));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
      }`,
    fragmentShader: `
      uniform float age;
      varying vec2 coord;
      varying float dust;
      void main(){
        float a=1.-smoothstep(.04,1.,dot(coord,coord));
        gl_FragColor=vec4(mix(vec3(.009),vec3(.66,.53,.41),dust),a*(1.-age)*mix(.97,.48,dust));
        #include <colorspace_fragment>
      }`,
  }));
  mesh.material.forceSinglePass = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
