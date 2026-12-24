import * as T from 'three';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';

/** The disc is sunk in its channel. The advancing edge breaks a ribbon of
 * blue ice into shards, exposing the dark stone already laid underneath.
 * Clocked by travel rather than dt so a frozen entrance freezes every chip. */
export function sealIce(mid:number) {
  const {r,axle,thick,to}=plan.doors.stone;
  const run=mid-to,edge=Math.sqrt(r*r-axle*axle);
  const random=new Rng(463),xyz:number[]=[],rgb:number[]=[],shifts:number[]=[];
  const colour=new T.Color();
  const cells=36;
  for(let j=0;j<cells;j++) {
    const left=edge+run*j/cells,right=edge+run*(j+1)/cells;
    for(let i=0;i<4;i++) {
      const x=thick*(i/4-1),z=x+thick/4;
      const u=random.range(x+.01,z-.01),v=random.range(left+.01,right-.01);
      const rim=[[x,left],[x,right],[z,right],[z,left],[x,left]];
      for(let k=0;k<4;k++) {
        colour.set(random.pick(['#deedf2','#b3d9ea','#7f9ab6','#9cb9d3','#f8ffff']));
        const at=(v-edge),push=-x+random.range(.018,.25),hop=random.range(.035,.54);
        for(const [a,b] of [rim[k],rim[k+1],[u,v]]) {
          xyz.push(a,.028,-b);
          rgb.push(colour.r,colour.g,colour.b);
          shifts.push(at,push,hop,a-u);
        }
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setAttribute('toss',new T.Float32BufferAttribute(shifts,4));
  g.computeBoundingSphere();g.boundingSphere!.radius+=1.5;
  const travel={value:0};
  const material=new T.ShaderMaterial({
    uniforms:{travel},side:T.DoubleSide,vertexColors:true,
    vertexShader:`
      uniform float travel;
      attribute vec4 toss;
      varying vec3 ice;
      void main() {
        float t=smoothstep(0.,min(.79,${run.toFixed(4)}-toss.x),travel-toss.x);
        vec3 p=position;
        p.x+=t*toss.y;
        p.y+=4.*t*(1.-t)*(toss.z+.21*toss.w)+t*(.011+.023*toss.z+.085*toss.w);
        p.z-=t*(.19+toss.w);
        ice=color*(.98+.43*toss.w);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 ice;
      void main() {
        gl_FragColor=vec4(ice,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(g,material);
  mesh.name='Broken ice in the rolling channel';
  return {mesh,travel};
}
