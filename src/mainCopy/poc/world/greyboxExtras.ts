// Greybox extras for the world POC: instanced stand-ins for every decor kind, and markers for spawns, patrols,
// checkpoints and forts.
import * as THREE from 'three';
import type { Decor, Level } from '../../core/contract';
import type { Vec3 } from '../../core/math';

export function decorMeshes(lv: Level): THREE.Group {
  const g = new THREE.Group();
  const byKind = new Map<string, Decor[]>();
  for (const d of lv.decor) {
    const arr = byKind.get(d.kind) ?? [];
    arr.push(d);
    byKind.set(d.kind, arr);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  /** One instanced part: geometry centred at its local origin, placed at (dx, dy, dz) * scale from the decor base. */
  const part = (list: Decor[], geo: THREE.BufferGeometry, color: number, dy: number, sx = 1, sy = 1, sz = 1, dx = 0, dz = 0, opacity = 1) => {
    const mat = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((d, i) => {
      q.setFromAxisAngle(up, d.yaw);
      const s = d.scale;
      const off = new THREE.Vector3(dx * s, dy * s, dz * s).applyQuaternion(q);
      m4.compose(new THREE.Vector3(d.pos.x + off.x, d.pos.y + off.y, d.pos.z + off.z), q, new THREE.Vector3(sx * s, sy * s, sz * s));
      mesh.setMatrixAt(i, m4);
    });
    mesh.instanceMatrix.needsUpdate = true;
    g.add(mesh);
  };
  const cone = new THREE.ConeGeometry(1, 1, 7);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 6);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const ball = new THREE.IcosahedronGeometry(1, 1);
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const K = (k: string) => byKind.get(k) ?? [];
  // pine 8.6 m: trunk + two stacked cones
  part(K('pine'), cyl, 0x4a3a2a, 1.6, 0.22, 3.2, 0.22);
  part(K('pine'), cone, 0x2f4a3c, 4.4, 2.6, 4.2, 2.6);
  part(K('pine'), cone, 0x395a48, 6.9, 1.8, 3.4, 1.8);
  // bamboo 6.8 m: three poles + a leafy top
  for (const [dx, dz] of [
    [0, 0],
    [0.7, 0.3],
    [-0.4, 0.6],
  ])
    part(K('bamboo'), cyl, 0x6f8a4a, 3.4, 0.09, 6.8, 0.09, dx, dz);
  part(K('bamboo'), ball, 0x7f9f55, 6, 1.6, 1.4, 1.6, 0.1, 0.3);
  // blossom: trunk + pink crown
  part(K('blossom'), cyl, 0x4a3a2a, 2, 0.25, 4, 0.25);
  part(K('blossom'), ball, 0xe8a8b8, 5.6, 3.6, 2.6, 3.6);
  // maple: trunk + orange-red crown
  part(K('maple'), cyl, 0x4a3a2a, 2, 0.25, 4, 0.25);
  part(K('maple'), ball, 0xd2602e, 5.6, 3.8, 2.8, 3.8);
  part(K('grass'), cone, 0x6d8f4e, 0.45, 0.5, 0.92, 0.5);
  part(K('reeds'), cyl, 0x8c9a60, 0.74, 0.12, 1.48, 0.12);
  part(K('rock'), rock, 0x7d838a, 0.4, 0.9, 0.6, 0.75);
  part(K('house'), box, 0xd8d2c4, 1.4, 7.4, 2.8, 6);
  part(K('house'), box, 0x3d3f46, 3.2, 9, 0.8, 7.6);
  part(K('pagoda'), box, 0xd8d2c4, 8, 6, 16, 6);
  part(K('pagoda'), box, 0x3d3f46, 16.5, 8, 1, 8);
  part(K('torii'), box, 0xa0402a, 2.4, 0.35, 4.8, 0.35, 2, 0);
  part(K('torii'), box, 0xa0402a, 2.4, 0.35, 4.8, 0.35, -2, 0);
  part(K('torii'), box, 0x151515, 5, 6, 0.3, 0.6);
  for (const k of ['lantern', 'stoneLantern']) {
    part(K(k), box, k === 'lantern' ? 0x151515 : 0x777e85, 0.8, 0.14, 1.6, 0.14);
    part(K(k), box, 0xffac52, 1.7, 0.45, 0.55, 0.45);
  }
  part(K('banner'), box, 0x151515, 1.9, 0.08, 3.8, 0.08);
  part(K('banner'), box, 0x7c4034, 2.3, 0.9, 2.8, 0.05, 0.5, 0);
  part(K('fence'), box, 0x846b53, 0.6, 4.3, 0.9, 0.12);
  part(K('boat'), box, 0x846b53, 0.25, 1.4, 0.5, 4.8);
  part(K('mist'), box, 0xffffff, 3, 36, 6, 10, 0, 0, 0.18);
  return g;
}

// ------------------------------------------------------------------------------------------- markers
export function markers(lv: Level): THREE.Group {
  const g = new THREE.Group();
  const post = (p: Vec3, color: number, h = 4, r = 0.25) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 8), new THREE.MeshBasicMaterial({ color }));
    m.position.set(p.x, p.y + h / 2, p.z);
    g.add(m);
  };
  const wire = (b: { min: Vec3; max: Vec3 }, color: number) => {
    const bb = new THREE.Box3(new THREE.Vector3(b.min.x, b.min.y, b.min.z), new THREE.Vector3(b.max.x, b.max.y, b.max.z));
    g.add(new THREE.Box3Helper(bb, new THREE.Color(color)));
  };
  post(lv.spawns.player, 0x111111, 5, 0.35);
  for (const c of lv.checkpoints) post(c.pos, 0x2a62c9, 4.2, 0.3);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd01818 });
  for (const e of lv.spawns.enemies) {
    if (e.kind === 'shogun') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.9, 1.7), new THREE.MeshLambertMaterial({ color: 0xd4a017 }));
      m.position.set(e.pos.x, e.pos.y + 1.45, e.pos.z);
      m.rotation.y = e.yaw;
      g.add(m);
      continue;
    }
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.7, 8), new THREE.MeshLambertMaterial({ color: 0xc21d1d }));
    m.position.set(e.pos.x, e.pos.y + 0.85, e.pos.z);
    g.add(m);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0x151515 }));
    nose.position.set(e.pos.x + Math.sin(e.yaw) * 0.7, e.pos.y + 1.3, e.pos.z + Math.cos(e.yaw) * 0.7);
    nose.rotation.y = e.yaw;
    g.add(nose);
    if (e.patrol && e.patrol.length > 1) {
      const pts = [...e.patrol, ...(e.patrol.length > 2 ? [e.patrol[0]] : [])].map((p) => new THREE.Vector3(p.x, p.y + 0.25, p.z));
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }
  }
  for (const f of lv.forts) {
    wire(f.bounds, 0xd4a017);
    wire(f.courtyard, 0xe07020);
    for (const e of f.entrances) wire(e, 0x20a040);
  }
  return g;
}
