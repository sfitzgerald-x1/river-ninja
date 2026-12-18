import * as T from 'three';
import { Rng } from '../../core/math';
import type { Stage } from '../../core/three';
import type { CharacterView } from '../../core/contract';

const tau = Math.PI * 2;

/** A level practice yard on a wooded river bluff. Everything in view, including the far peaks,
 * has a world position; the clearing's interior stays clear for a full orbit around the player. */
export function rehearsal({ scene, renderer }: Stage) {
  const rand = new Rng(9743), range = (a: number, b: number) => rand.range(a, b);
  scene.background = new T.Color(0xfff4dc);
  scene.fog = new T.FogExp2(0xecece3, 0.041);
  scene.add(new T.HemisphereLight(0xfff9ec, 0xc3c8d8, 1.87));
  const sun = new T.DirectionalLight(0xffedcd, 1.91);
  sun.position.set(-6, 14, -4);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 0.2, far: 48 });
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.normalBias = 0.018; sun.shadow.bias = -0.00015;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
  scene.add(sun);
  const sunDisk = new T.Mesh(new T.SphereGeometry(3.6, 48, 24), new T.MeshBasicMaterial({ color: 0xff9354, fog: false }));
  sunDisk.position.set(-17, 18, -63); scene.add(sunDisk);

  const stone = new T.DodecahedronGeometry(1), crown = new T.IcosahedronGeometry(1);
  const branch = new T.CylinderGeometry(0.62, 1, 1, 7), block = new T.BoxGeometry();
  const cone = new T.ConeGeometry(1, 1, 7);
  const material = new T.MeshLambertMaterial({ flatShading: true });
  const batches = new Map<T.BufferGeometry, { matrix: T.Matrix4; color: T.Color }[]>();
  const part = new T.Object3D(), a = new T.Vector3(), b = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  function place(g: T.BufferGeometry, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, yaw = 0, tilt = 0) {
    part.position.set(x, y, z); part.scale.set(w, h, d); part.rotation.set(0, yaw, tilt);
    if (g === branch) part.quaternion.setFromUnitVectors(up, b);
    part.updateMatrix();
    if (!batches.has(g)) batches.set(g, []);
    batches.get(g)!.push({ matrix: part.matrix.clone(), color: new T.Color(color).multiplyScalar(range(0.83, 1.04)) });
  }
  function limb(x: number, y: number, z: number, xx: number, yy: number, zz: number, r: number) {
    a.set(x, y, z); b.set(xx, yy, zz).sub(a); const len = b.length(); b.normalize();
    a.addScaledVector(b, len / 2);
    place(branch, 0x362f32, a.x, a.y, a.z, r, len + r * 0.5, r);
  }
  function pine(x: number, z: number, height: number, maple = false) {
    const angle = range(0, tau), bend = height * 0.17;
    let px = x, py = -0.35, pz = z;
    for (let i = 1; i <= 4; i++) {
      const xx = x + bend * Math.sin(i * 0.69) * Math.cos(angle), zz = z + bend * Math.sin(i * 0.69) * Math.sin(angle);
      const yy = height * i * 0.24;
      limb(px, py, pz, xx, yy, zz, height * (0.061 - i * 0.011));
      for (let j = 0; i > 1 && j < 3; j++) {
        const t = j * tau / 3 + i * 1.9 + angle, l = height * range(0.19, 0.37) * (1.33 - i * 0.18);
        const bx = xx + Math.cos(t) * l, bz = zz + Math.sin(t) * l, by = yy + height * range(0.02, 0.16);
        limb(xx, yy, zz, bx, by, bz, height * 0.018);
        for (let k = 0; k < 4; k++) {
          const s = height * range(0.085, 0.2), hue = maple ? [0x8a2a22, 0xcc3822, 0xe35a26] : [0x143339, 0x255052, 0x43665b];
          place(crown, hue[Math.min(k, 2)], bx + range(-s, s), by + k * s * 0.24, bz + range(-s, s), s * 1.52, s * (maple ? 0.83 : 0.55), s, t, range(-0.22, 0.22));
        }
      }
      px = xx; py = yy; pz = zz;
    }
  }

  // Wind-carved banks and interlocking ridgelines beyond the water.
  place(block, 0x649097, 0, -2.5, 0, 190, 0.15, 190);
  for (let i = 0; i < 190; i++) {
    const t = range(0, tau), r = range(22, 66), h = 5 + 0.6 * (r - 22) * (0.42 + 0.52 * Math.abs(Math.cos(t * 2.6))) * range(0.55, 1.13);
    place(stone, 0x324967, Math.cos(t) * r, -3, Math.sin(t) * r, range(3, 9), h, range(4, 10), t, range(-0.36, 0.36));
  }
  for (let i = 0; i < 430; i++) {
    const t = range(0, tau), r = range(22, 36), h = range(2, 5);
    const x = Math.cos(t) * r, z = Math.sin(t) * r;
    place(stone, 0x536679, x, -2.7, z, 3, h * 0.46, 2.7, t);
    place(cone, 0x234750, x, -2 + h * 0.7, z, h * 0.24, h, h * 0.24);
  }
  const sand = new T.CylinderGeometry(10.1, 11.3, 3.7, 80, 12);
  const colors = new T.BufferAttribute(new Float32Array(sand.attributes.position.count * 3), 3);
  const tone = new T.Color();
  for (let i = 0; i < colors.count; i++) {
    const p = sand.attributes.position, x = p.getX(i), z = p.getZ(i);
    tone.set(0xd6ccb7).multiplyScalar(0.93 + 0.06 * Math.sin(x * 2 + z) + 0.04 * Math.cos(x - z));
    colors.setXYZ(i, tone.r, tone.g, tone.b);
  }
  sand.setAttribute('color', colors);
  const yard = new T.Mesh(sand, new T.MeshLambertMaterial({ vertexColors: true }));
  yard.position.y = -1.85; yard.receiveShadow = true; scene.add(yard);
  for (let i = 0; i < 118; i++) {
    const t = range(0, tau), r = range(8.4, 10.7), size = range(0.4, 1.73);
    const x = r * Math.cos(t), z = r * Math.sin(t);
    if (z < 0 && Math.abs(x) < 3.4) continue;
    place(stone, i % 4 ? 0x646a69 : 0x3b5056, x, -0.46, z, size, size * range(0.44, 1.6), size * 0.86, t, range(-0.6, 0.6));
  }
  for (let i = 0; i < 1650; i++) {
    const t = range(0, tau), r = range(2.9, 9.5), x = r * Math.cos(t), z = r * Math.sin(t);
    if (z < 0 && Math.abs(x) < 2.9) continue;
    if (r > 6.9 && i % 4) {
      const h = range(0.18, 0.53);
      place(cone, i % 2 ? 0x7d8554 : 0xa39a63, x, h * 0.38, z, 0.053, h, 0.037, t, range(-0.86, 0.86));
    } else {
      const s = range(0.03, 0.16);
      place(crown, i % 13 ? 0xa2977b : 0xad4529, x, 0, z, s, s * 0.14, s * 0.5, t * 7);
    }
  }
  for (let i = 0; i < 12; i++) {
    const t = tau * (i + 0.5) / 12, x = 9.4 * Math.sin(t), z = -9.4 * Math.cos(t);
    if (z < 0 && Math.abs(x) < 3) continue;
    pine(x, z, range(4.9, 8.3), i === 1 || i === 7 || i === 10);
  }
  // Vermilion shrine gate, cut stone approach and two lanterns.
  for (let i = 0; i < 6; i++) for (let j = -1; j <= 1; j++) {
    place(block, 0xaaa594, j * 1.18, -0.05, -5.8 - i * 0.72, 1.15, range(0.116, 0.14), 0.695);
  }
  for (const side of [-1, 1]) {
    const x = side * 2.12;
    place(block, 0x313537, x, 0.39, -8, 0.53, 0.78, 0.55);
    place(block, 0xac3321, x, 2.32, -8, 0.38, 4.2, 0.41, 0, side * 0.04);
    place(block, 0x424749, x * 1.39, 0.58, -5.2, 0.31, 1.16, 0.31);
    place(block, 0xf1bd64, x * 1.39, 1.24, -5.2, 0.47, 0.48, 0.47);
    place(cone, 0x2c343b, x * 1.39, 1.61, -5.2, 0.67, 0.49, 0.67);
  }
  place(block, 0xaa311d, 0, 3.46, -8, 5.73, 0.22, 0.23);
  place(block, 0xaa311d, 0, 4.24, -8, 6.48, 0.25, 0.38);
  place(block, 0x252c32, 0, 4.49, -8, 6.85, 0.28, 0.71);
  place(block, 0x252c32, 0, 3.87, -7.89, 0.49, 0.65, 0.22);
  for (const [geometry, data] of batches) {
    const mesh = new T.InstancedMesh(geometry, material, data.length);
    data.forEach(({ matrix, color }, i) => { mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, color); });
    mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  }
}

// The character rig is deformed in its own shader. Project a soft contact shadow at each footpoint.
export function contactShadows(scene: T.Scene, cast: CharacterView[]) {
  const mat = new T.ShaderMaterial({
    vertexShader: `varying vec2 st;
      void main() { st = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 st;
      void main() { gl_FragColor = vec4(.065,.055,.065,.63 * (1. - smoothstep(.02,1.,dot(st,st)))); }`,
    transparent: true, depthWrite: false,
  });
  const shade = new T.InstancedMesh(new T.PlaneGeometry().rotateX(-Math.PI / 2), mat, cast.length);
  shade.frustumCulled = false; scene.add(shade);
  const m = new T.Matrix4();
  return () => {
    for (let i = 0; i < cast.length; i++) {
      const actor = cast[i], size = actor.height / (1 + Math.max(0, actor.pos.y) * 0.32);
      m.makeScale(size * 0.93, 1, size * 0.52).setPosition(actor.pos.x + 0.1, 0.006, actor.pos.z + 0.06);
      shade.setMatrixAt(i, m);
    }
    shade.instanceMatrix.needsUpdate = true;
  };
}
