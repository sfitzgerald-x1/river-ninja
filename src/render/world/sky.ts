import * as T from 'three';
import type { Backdrop, Level } from '../../core/contract';
import { Rng } from '../../core/math';

// Only the atmosphere follows the eye. The passes and peaks are stationary geometry.
export function skydome(b: Backdrop) {
  const sky = new T.Mesh(new T.SphereGeometry(2000, 36, 18), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: {
      sun: { value: new T.Vector3().copy(b.sunDir).normalize() },
      accent: { value: new T.Color(b.accent) }, paper: { value: new T.Color(b.paper) },
    },
    vertexShader: `varying vec3 ray;
      void main(){ray=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 sun,accent,paper;
      void main(){
        vec3 d=normalize(ray); float dist=length(d-sun);
        vec3 col=mix(paper,vec3(.32,.51,.68),smoothstep(-.09,.88,d.y));
        col+=vec3(.18,.105,.04)*exp(-dist*4.5);
        col=mix(col,accent+vec3(.13,.064,.02),1.-smoothstep(.041,.044,dist));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -100;
  return sky;
}

/** Steep folded foothills outside the playable heightfield. Each belt has its own
 * saddles, depth, and fog so the silhouettes shift against one another in flight. */
export function mountains(level: Level) {
  const { terrain: t, backdrop: b } = level;
  const w = (t.cols - 1) * t.cellSize / 2, d = (t.rows - 1) * t.cellSize / 2;
  const seed = new Rng(b.seed), bands = [];
  for (let layer = 0; layer < 3; layer++) {
    const slices = 420, steps = 16, g = new T.PlaneGeometry(1, 1, slices, steps);
    const p = g.attributes.position, phase = seed.range(0, 6.28);
    const colors = new Float32Array(3 * p.count);
    const rock = new T.Color(['#445b78', '#526f8e', '#7089a3'][layer]), mistColor = new T.Color('#d8e0e1'), tint = new T.Color();
    for (let j = 0; j <= slices; j++) {
      const theta = (j % slices) / slices * 2 * Math.PI, x = Math.cos(theta), z = Math.sin(theta);
      const edge = Math.min(w / Math.abs(x), d / Math.abs(z));
      const range = 1 + .57 * layer;
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, id = j + k * (slices + 1);
        const a = theta + phase + f * .15;
        const relief = .55 + .29 * Math.sin(7 * a) + .19 * Math.sin(13 * a + phase) + .084 * Math.cos(31 * a) + .033 * Math.sin(89 * a);
        const radius = edge + layer * 100 + range * (-2 + 115 * f + 4 * Math.sin(27 * a) * Math.sin(f * Math.PI));
        const height = range * ((46 + layer * 21) * relief * (1 - Math.abs(.5 - f) * 2) - 9 - 60 * Math.abs(.5 - f) ** 4);
        p.setXYZ(id, t.originX + w + x * radius, height, t.originZ + d + z * radius);
        const mist = Math.exp(-Math.max(0, height) / 17) * .65;
        tint.copy(rock).lerp(mistColor, mist).toArray(colors, id * 3);
      }
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true, fog: false });
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float haze = 1.0-exp(-length(vViewPosition)*.0022);
        outgoingLight=mix(outgoingLight,vec3(.73,.80,.84),haze);
        #include <opaque_fragment>`);
    };
    bands.push(new T.Mesh(g, material));
  }
  return bands;
}

export function mist(level: Level, field: T.Texture) {
  const clouds = level.decor.filter(d => d.kind === 'mist');
  const material = new T.ShaderMaterial({
    uniforms: { field: { value: field }, time: { value: 0 } },
    transparent: true, depthWrite: false, side: T.FrontSide,
    vertexShader: `varying vec3 p,unit;
      void main(){
        unit=position; vec4 v=instanceMatrix*vec4(position,1.); p=v.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*v;
      }`,
    fragmentShader: `varying vec3 p,unit; uniform sampler2D field; uniform float time;
      void main(){
        float w=texture2D(field,p.xz*.041+vec2(time*.009,0.)).r;
        float a=pow(abs(unit.y),1.55)*w*.23*smoothstep(6.,24.,length(cameraPosition-p));
        gl_FragColor=vec4(.97,.94,.91,a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.InstancedMesh(new T.SphereGeometry(1, 16, 10), material, clouds.length);
  const m = new T.Matrix4();
  clouds.forEach(({ scale: s, pos }, i) => mesh.setMatrixAt(i, m.makeScale(16 * s, 2.8 * s, 8 * s).setPosition(pos.x, pos.y + s, pos.z)));
  return mesh;
}
