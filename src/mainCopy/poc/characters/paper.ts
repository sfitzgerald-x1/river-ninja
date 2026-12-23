import * as T from 'three';
import { Rng } from '../../core/math';

// The viewer's backdrop is baked on resize; the actors themselves are all meshes.
export function paper(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!,
    rng = new Rng(93);
  const bg = c.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#ede7da');
  bg.addColorStop(0.51, '#fffaf1');
  bg.addColorStop(1, '#f2eddf');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  const sun = c.createLinearGradient(0, h * 0.137, 0, h * 0.337);
  sun.addColorStop(0, '#ef9a626e');
  sun.addColorStop(1, '#f8b48821');
  c.fillStyle = sun;
  c.beginPath();
  c.arc(w * 0.628, h * 0.237, Math.min(w, h) * 0.097, 0, Math.PI * 2);
  c.fill();
  const floor = h * 0.696;
  for (let i = 0; i < 3; i++) {
    const ridge: number[] = [];
    for (let x = 0; x <= w + 4; x += 4) {
      const u = x / w;
      ridge.push(
        floor -
          h *
            (0.08 +
              0.26 * (1 - Math.sin(u * Math.PI)) +
              0.04 * Math.cos(u * 23 + i * 3) +
              0.04 * Math.sin(u * 12 - i * 4)) +
          rng.range(-4, 4) +
          i * h * 0.035,
      );
    }
    const wash = c.createLinearGradient(0, floor - h * 0.32, 0, floor);
    wash.addColorStop(0, '#5173982e');
    wash.addColorStop(0.6, '#7191ab19');
    wash.addColorStop(1, '#8aa1b500');
    c.fillStyle = wash;
    c.beginPath();
    c.moveTo(0, floor);
    ridge.forEach((y, j) => c.lineTo(j * 4, y));
    c.lineTo(w, floor);
    c.fill();
    c.fillStyle = '#4e719005';
    ridge.forEach((y, j) => {
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.ellipse(
          j * 4 + rng.range(-4, 4),
          y + rng.range(1, 30),
          rng.range(3, 19),
          rng.range(2, 10),
          -0.45,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
    });
  }
  for (let i = 0; i < (w * h) / 6; i++) {
    c.fillStyle = rng.chance(0.5) ? '#574c3d0d' : '#ffffff4a';
    c.fillRect(rng.next() * w, rng.next() * h, rng.range(0.4, 1.8), rng.range(0.4, 1.8));
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tex;
}

// A short run of masonry for judging actual surface contact in solo mode.
export function contactWall(scene: T.Scene) {
  const wall = new T.Group(),
    rng = new Rng(276);
  const tile = document.createElement('canvas');
  tile.width = 256;
  tile.height = 96;
  const g = tile.getContext('2d')!;
  g.fillStyle = '#f3f1eb';
  g.fillRect(0, 0, 256, 96);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rng.chance(0.6) ? '#16223916' : '#75695917';
    g.fillRect(rng.range(-18, 256), rng.range(0, 96), rng.range(1, 21), rng.range(0.3, 2));
  }
  const map = new T.CanvasTexture(tile);
  map.colorSpace = T.SRGBColorSpace;
  const shape = new T.BoxGeometry(1.19, 0.389, 0.22);
  for (let row = -8; row <= 8; row++)
    for (let i = -2; i <= 2; i++) {
      const material = new T.MeshLambertMaterial({
        map,
        color: new T.Color(0xd8e1ea).multiplyScalar(rng.range(0.88, 1.12)),
        emissive: 0xa0a4ae,
      });
      const brick = new T.Mesh(shape, material);
      brick.position.set((i + (row % 2 ? 0.25 : -0.25)) * 1.2, row * 0.4, -0.11);
      wall.add(brick);
    }
  // Two knotted vines provide fixed visual references for grip drift.
  const stem = new T.MeshBasicMaterial({ color: 0x546046 });
  for (const side of [-1, 1]) {
    const curve = new T.CatmullRomCurve3(
      Array.from(
        { length: 33 },
        (_, i) => new T.Vector3(side * 0.25 + 0.019 * Math.sin(i * 1.6 + side), i * 0.21 - 3.36, 0.012),
      ),
    );
    wall.add(new T.Mesh(new T.TubeGeometry(curve, 80, 0.018, 5), stem));
    for (let i = 0; i < 24; i++) {
      const leaf = new T.Mesh(new T.OctahedronGeometry(1), stem);
      leaf.position.copy(curve.getPoint(i / 24));
      leaf.position.x += side * 0.067;
      leaf.rotation.z = -side * 0.68;
      leaf.scale.set(0.041, 0.112, 0.022);
      wall.add(leaf);
    }
  }
  scene.add(wall);
  return wall;
}

export function shadows(scene: T.Scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const c = canvas.getContext('2d')!,
    rng = new Rng(9);
  c.fillStyle = '#1f304813';
  for (let i = 0; i < 37; i++) {
    c.beginPath();
    c.ellipse(
      128 + rng.range(-12, 12),
      128 + rng.range(-59, 59),
      rng.range(45, 114),
      rng.range(3, 26),
      -0.05,
      0,
      Math.PI * 2,
    );
    c.fill();
  }
  const mat = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const shape = new T.PlaneGeometry(1.76, 1.23).rotateX(-Math.PI / 2);
  return [1, 1, 1.89].map((s) => {
    const mesh = new T.Mesh(shape, mat);
    mesh.scale.setScalar(s);
    scene.add(mesh);
    return mesh;
  });
}
