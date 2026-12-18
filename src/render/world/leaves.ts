import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { WalkingPaths } from './paths';

// Each spray has a fixed number of slots and no JS simulation. Six lobes,
// a folded centre and a short petiole keep the silhouette as the leaf tumbles.
const spray = 84, capacity = 32;
export function mapleLeaves(level: Level, paths = new WalkingPaths(level.paths)) {
  const ground = new Heightfield(level.terrain);
  const clusters: { pos: Vec3; buf: Float32Array }[] = [];
  for (const { kind, pos, scale, seed } of level.decor) {
    const sakura=kind==='blossom' && scale>=1.65;
    if (kind !== 'maple' && !sakura) continue;
    // Reserve sixteen sprays for the hero tree, including a swept carpet
    // under the branches. Matrix slots are shared with the maple renderer.
    const r = new Rng(seed), count=sakura ? 16*spray : spray;
    const buf = new Float32Array(16 * count);
    const m = new T.Matrix4();
    const drifts = [r.range(-1.8,1.8),r.range(-1.8,1.8)];
    let used = 0;
    for (let j = 0; j < count; j++) {
      const air = j < (sakura ? 180 : 28);
      const a = r.range(0, 6.28), radius = scale * r.range(.42, 2.95);
      const x = pos.x + Math.sin(a) * radius + (air ? 1.4 : .76);
      const z = pos.z + Math.cos(a) * radius * (air || sakura ? .85 : .22) + (air ? 0 : drifts[j%2]);
      const y = ground.height(x, z) + .027;
      const height = air ? Math.max(1, pos.y + scale * r.range(4.5, 7.5) - y) : 0;
      // The shader reads the size, phase, hue, start height and terrain normal
      // directly from the instance record. No transient vectors in update().
      const n = ground.normal(x, z);
      m.set(sakura ? r.range(.026,.068) : r.range(.063,.14), r.next(), r.next(), x,
        height, n.x, n.y, y,
        n.z, sakura ? r.range(.075,.128) : r.range(.11,.21), r.next(), z,
        sakura ? 1 : 0,0,0,1);
      if (air || !paths.overlaps(x,z,m.elements[0])) m.toArray(buf, 16*used++);
    }
    const cluster = {pos,buf:buf.subarray(0,16*used)};
    if(sakura) clusters.unshift(cluster);
    else clusters.push(cluster);
  }
  const blade = new T.BufferGeometry();
  const points = [0,.14,0], triangles = [];
  const radii = [1,.45,.94,.46,.84,.37,.52,.15,.62,.14,.59,.35,.86,.49,.86,.41];
  for (let i=0; i<16; i++) {
    const a = Math.PI*i/8;
    points.push(Math.sin(a)*radii[i],0,Math.cos(a)*radii[i]);
    triangles.push(0, i+1, 1+(i+1)%16);
  }
  blade.setAttribute('position', new T.Float32BufferAttribute(points,3));
  blade.setIndex(triangles);
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { time: { value: 0 } },
    vertexShader: `uniform float time; varying vec3 hue;
      void main(){
        vec3 p=instanceMatrix[3].xyz;
        float seed=instanceMatrix[1].x, height=instanceMatrix[0].y;
        float phase=seed*6.283, a=phase;
        vec3 q=position*instanceMatrix[0].x;
        bool petal=instanceMatrix[0].w>.5;
        if(petal && length(q.xz)>0.) q.xz=normalize(q.xz)*instanceMatrix[0].x*vec2(.62,1.);
        if(height>0.){
          float t=fract(time*instanceMatrix[1].z+seed);
          float wave=phase+time*2.56;
          p.y+=height*(1.-t)+.23*sin(wave)*sin(t*3.142);
          p.xz+=vec2(2.6*(t-1.)+.57*sin(wave),.64*cos(wave*.74))*(1.-smoothstep(.75,1.,t));
          q*=smoothstep(0.,.05,t)*(1.-smoothstep(.92,1.,t))*smoothstep(1.,2.4,distance(cameraPosition,p));
          float roll=wave*1.54;
          q.xy=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*q.xy;
          a+=wave;
        }
        q.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*q.xz;
        if(height==0.) q.y-=dot(q.xz,vec2(instanceMatrix[1].y,instanceMatrix[0].z))/max(.4,instanceMatrix[2].y);
        hue=mix(vec3(.37,.013,.004),vec3(1.,.29,.018),instanceMatrix[2].x)*(.88+.29*position.z);
        if(petal) hue=mix(vec3(.78,.15,.18),vec3(1.,.84,.79),instanceMatrix[2].x)*(.87+.28*position.z);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p+q,1.);
      }`,
    fragmentShader: `varying vec3 hue; void main(){
      gl_FragColor=vec4(hue,1.);
      #include <colorspace_fragment>
    }`,
  });
  const slots = Math.min(capacity*spray,clusters.reduce((n,c)=>n+c.buf.length/16,0));
  const mesh = new T.InstancedMesh(blade, material, slots);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.name = 'maple-wind'; mesh.frustumCulled = false; mesh.count = 0;
  const eye = new T.Vector3(Infinity,0,0);
  return { mesh, update(camera: T.Vector3,time: number) {
    material.uniforms.time.value = time;
    if (eye.distanceToSquared(camera)<1) return;
    eye.copy(camera);
    let n=0;
    for (let i=0; i<clusters.length && n<slots; i++) {
      const c=clusters[i];
      if (eye.distanceToSquared(c.pos)>32*32 || n+c.buf.length/16>slots) continue;
      mesh.instanceMatrix.array.set(c.buf, n*16);
      n+=c.buf.length/16;
    }
    mesh.count=n;
    mesh.visible=n>0;
    if(n) mesh.instanceMatrix.needsUpdate=true;
  }};
}
