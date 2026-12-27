import * as T from 'three';
import { Rng } from '../../core/math';
import type { Solid } from '../../core/contract';
import { fireWash } from './campfire';

/** The smith's shed has no porch and opens west. Origin on the stone sill;
 * x goes INTO the firebox, z runs across it. Follow the finished level lift. */
export function forgeMouth({ box: { min, max } }: Solid) {
  return new T.Vector3(min.x + .12, min.y + .17 + 1.095, (min.z + max.z) / 2 - 1.34);
}

// One low, broken heap. Each lump has a glowing foot, a fissure running
// partway round it and a much colder carbon crust. No image or noise map.
function charcoal() {
  const r = new Rng(1512), xyz: number[] = [], heat: number[] = [], faces: number[] = [];
  function lump(x: number, y: number, z: number, size: number, hot: number) {
    const n = 6, angle = r.range(0, 6), h = size * r.range(.56, .92);
    const base = xyz.length / 3, phase = r.range(0, 6);
    for (let i = 0; i < n; i++) {
      const a = angle + i * Math.PI * 2 / n, radius = size * r.range(.81, 1.15);
      const crust = r.range(.04, .23), split = r.range(-.1, .31);
      function point(width: number, lift: number, glow: number) {
        xyz.push(x + radius * width * Math.cos(a), y + h * lift, z + radius * width * Math.sin(a));
        heat.push(glow * hot, phase);
      }
      point(.72, -.85, 1.12);
      point(1, split - .12, crust);
      point(.95, split, i < 4 ? r.range(.67, 1.16) : crust);
      point(.98, split + .11, crust);
      point(r.range(.41, .73), r.range(.61, 1), crust * .47);
      const a0 = base + i * 5, b0 = base + ((i + 1) % n) * 5;
      for (let j = 0; j < 4; j++) {
        const u = a0 + j, v = b0 + j;
        faces.push(u, u + 1, v, v, u + 1, v + 1);
      }
      if (i > 0 && i < n - 1) faces.push(base + 4, b0 + 4, a0 + 4, base, a0, b0);
    }
  }
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 5 - layer; i++) for (let j = 0; j < 10 - 2 * layer; j++) {
      const x = .51 + (i - 2 + .5 * layer) * .166 + r.range(-.036, .036);
      const z = (j - 4.5 + layer) * .168 + r.range(-.055, .055);
      const edge = ((x - .51) / .51) ** 2 + (z / .94) ** 2;
      if (edge + .33 * layer > r.range(.87, 1.21)) continue;
      lump(x, .058 + layer * .081 + r.range(-.018, .016), z, r.range(.096, .149), (1.14 - edge * .64) * r.range(.65, 1.2));
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('heat', new T.Float32BufferAttribute(heat, 2));
  g.setIndex(faces);
  return new T.Mesh(g, new T.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      attribute vec2 heat;
      uniform float time;
      varying float ember;
      void main() {
        float breath=.5+.5*sin(2.7*time+1.7*position.z+.44*sin(heat.y));
        ember=heat.x*(.75+.58*breath+.14*sin(4.6*time+heat.y));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying float ember;
      void main() {
        vec3 c=mix(vec3(.012,.009,.014),vec3(.12,.021,.012),smoothstep(.04,.24,ember));
        c=mix(c,vec3(.99,.043,.002),smoothstep(.19,.52,ember));
        c=mix(c,vec3(1.,.54,.043),smoothstep(.49,.95,ember));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
}

// Same strokes as the open hearths, but their roots are tucked between
// individual coals. The hood draws smoke inward, against the valley wind.
function draft(field: T.Texture) {
  const xyz: number[] = [], strokes: number[] = [], faces: number[] = [];
  function strip(x: number, y: number, z: number, k: number, steps: number) {
    for (let i = 0; i <= steps; i++) {
      const j = xyz.length / 3;
      for (const side of [-1, 1]) {
        xyz.push(x, y, z);
        // Keep the length local to the bed: culling needs world-space vertices.
        strokes.push(side, i / steps, k, .63 - .38 * Math.abs(z));
      }
      if (i) faces.push(j - 2, j - 1, j, j - 1, j + 1, j);
    }
  }
  for (const k of [-8, -4, -2]) strip(.64, .45, .06, k, 22);
  // Back to front across the bed. Each pair shares a foot, not its tip.
  const roots = [[.79, -.34], [.76, .29], [.63, -.03], [.52, .56], [.49, -.52], [.46, .17], [.34, -.21]];
  roots.forEach(([x, z], i) => {
    strip(x, .13, z, i, 12);
    strip(x, .13, z, i + 10, 10);
    strip(x, .24, z, i + 20, 2);
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('stroke', new T.Float32BufferAttribute(strokes, 4));
  g.setIndex(faces);
  return new T.Mesh(g, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    uniforms: { time: { value: 0 }, field: { value: field } },
    vertexShader: `
      uniform float time;
      attribute vec4 stroke;
      varying vec3 brush;
      varying float fade;
      void main() {
        float x=stroke.x, t=stroke.y, k=stroke.z;
        vec3 right=vec3(viewMatrix[0].x,viewMatrix[1].x,viewMatrix[2].x);
        vec3 p=position;
        brush=stroke.xyz;
        if(k<0.) {
          float curl=sin(7.*t-2.2*time+.25*k)+.48*sin(12.*t-3.4*time);
          p+=vec3(.19*t,.94*t,.065*curl+.05*t);
          p+=right*x*(k< -7. ? .105 : .034)*(.6+t);
          fade=.6*smoothstep(0.,.23,t)*(1.-smoothstep(.6,1.,t));
        } else if(k>=20.) {
          float age=fract(.34*time+.413*k);
          p+=vec3(.1*age,.86*age+.048*t,.065*sin(6.*age+k));
          p+=right*x*.012*(1.-abs(t-.5));
          fade=smoothstep(.03,.15,age)*(1.-smoothstep(.34,.62,age))*step(.46,sin(k*5.7+floor(.34*time+.413*k)));
          brush.y*=.32;
        } else {
          float i=mod(k,10.), core=step(9.5,k);
          float clock=time*(3.6+.72*cos(i*3.4))+2.73*i;
          float height=(stroke.w+.099*sin(clock)+.067*cos(clock*1.71))*(1.-.32*core);
          p.y+=t*height;
          p.x+=t*(.096+.036*sin(clock-3.*t));
          p.z+=t*(.068*sin(clock-5.*t)+.032*cos(2.*clock-7.*t));
          p+=right*x*(.13-.057*core)*(1.-t*t)*(.68+.3*sin(4.4*t));
          fade=.98*(1.-smoothstep(.83,1.,t));
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: fireWash,
  }));
}

/** Local detail only. The masonry and dull red bed remain in the distant
 * yard batch. Both meshes share the ordinary world clock and 55 m cull. */
export function forgeFire(shed: Solid, field: T.Texture) {
  const bed = charcoal(), fire = draft(field), mouth = forgeMouth(shed);
  bed.name = 'Forge · charcoal';
  fire.name = 'Forge · draft';
  fire.renderOrder = 3;
  for (const m of [bed, fire]) {
    m.geometry.translate(mouth.x, mouth.y, mouth.z);
    m.geometry.boundingSphere = new T.Sphere(mouth.clone().add(new T.Vector3(.55, .66, 0)), 1.34);
  }
  return [bed, fire];
}
