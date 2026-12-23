// Greybox Three.js rendering so mechanics POCs work before (or without) the ink renderers. Owned by the captain.
// Implements the WorldRenderer / CharacterRenderer contracts with flat-shaded primitives.
import * as THREE from 'three';
import type { CharacterRenderer, CharacterView, Level, ProjectileView, WorldRenderer } from './contract';
import { riverSample } from './physics';

const MAT_COLORS: Record<string, number> = {
  earth: 0x8a7d66,
  rock: 0x6d6f73,
  wood: 0x8a6a45,
  stone: 0x9a968d,
  roof: 0x3d3f46,
  bamboo: 0x6f8a4a,
  plaster: 0xd8d2c4,
};

export class GreyboxWorld implements WorldRenderer {
  private group = new THREE.Group();
  private water: THREE.Mesh[] = [];

  init(level: Level, scene: THREE.Scene, _renderer?: THREE.WebGLRenderer): void {
    scene.background = new THREE.Color(level.backdrop.paper);
    scene.fog = new THREE.FogExp2(level.backdrop.paper, level.backdrop.fog * 0.6);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.2);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    const sd = level.backdrop.sunDir;
    sun.position.set(sd.x * 100, sd.y * 100, sd.z * 100);
    this.group.add(hemi, sun);

    // terrain
    const t = level.terrain;
    const geo = new THREE.PlaneGeometry((t.cols - 1) * t.cellSize, (t.rows - 1) * t.cellSize, t.cols - 1, t.rows - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let r = 0; r < t.rows; r++)
      for (let c = 0; c < t.cols; c++) {
        const i = r * t.cols + c;
        pos.setXYZ(i, t.originX + c * t.cellSize, t.heights[i], t.originZ + r * t.cellSize);
      }
    geo.computeVertexNormals();
    const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xb9b29e }));
    this.group.add(terrain);
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.06 }));
    this.group.add(wire);

    // solids
    for (const s of level.solids) {
      const sx = s.box.max.x - s.box.min.x;
      const sy = s.box.max.y - s.box.min.y;
      const sz = s.box.max.z - s.box.min.z;
      const g = new THREE.BoxGeometry(sx, sy, sz);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: MAT_COLORS[s.material] ?? 0x777777 }));
      m.position.set((s.box.min.x + s.box.max.x) / 2, (s.box.min.y + s.box.max.y) / 2, (s.box.min.z + s.box.max.z) / 2);
      this.group.add(m);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: s.climbable ? 0x2266cc : 0x111111 }));
      edges.position.copy(m.position);
      this.group.add(edges);
    }
    // zones (translucent)
    const zc: Record<string, number> = { grass: 0x4a8a3a, shadow: 0x222222, fortInterior: 0xaa8833, deepWater: 0x2244aa, killVolume: 0xff0000, climb: 0x2266cc };
    for (const z of level.zones) {
      if (z.kind === 'killVolume') continue;
      const g = new THREE.BoxGeometry(z.box.max.x - z.box.min.x, z.box.max.y - z.box.min.y, z.box.max.z - z.box.min.z);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: zc[z.kind], transparent: true, opacity: 0.12, depthWrite: false }));
      m.position.set((z.box.min.x + z.box.max.x) / 2, (z.box.min.y + z.box.max.y) / 2, (z.box.min.z + z.box.max.z) / 2);
      this.group.add(m);
    }
    // rivers: a flat translucent ribbon per segment
    for (const r of level.rivers) {
      const minX = Math.min(...r.points.map((p) => p.x)) - 20;
      const maxX = Math.max(...r.points.map((p) => p.x)) + 20;
      const minZ = Math.min(...r.points.map((p) => p.y)) - 20;
      const maxZ = Math.max(...r.points.map((p) => p.y)) + 20;
      const res = 1;
      const g = new THREE.PlaneGeometry(maxX - minX, maxZ - minZ, Math.ceil((maxX - minX) / res), Math.ceil((maxZ - minZ) / res));
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position as THREE.BufferAttribute;
      const alpha = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + (minX + maxX) / 2;
        const z = p.getZ(i) + (minZ + maxZ) / 2;
        const s = riverSample(r, x, z)!;
        p.setXYZ(i, x, s.surfaceY, z);
        alpha[i] = s.dist <= s.halfWidth ? 1 : 0;
      }
      g.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'varying float vA; void main(){ if (vA < 0.5) discard; gl_FragColor = vec4(0.36,0.55,0.75,0.55); }',
      });
      const m = new THREE.Mesh(g, mat);
      this.water.push(m);
      this.group.add(m);
    }
    scene.add(this.group);
  }

  update(): void {}

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
  }
}

const KIND_COLORS = { player: 0x151515, ninja: 0xc21d1d, shogun: 0xd4a017 } as const;

/** Capsule characters with a facing nose, anim label sprites optional. */
export class GreyboxCharacters implements CharacterRenderer {
  private scene!: THREE.Scene;
  private models = new Map<number, { root: THREE.Group; body: THREE.Mesh; mat: THREE.MeshLambertMaterial }>();
  private projs = new Map<number, THREE.Mesh>();

  init(scene: THREE.Scene): void {
    this.scene = scene;
  }

  sync(views: readonly CharacterView[]): void {
    const seen = new Set<number>();
    for (const v of views) {
      seen.add(v.id);
      let m = this.models.get(v.id);
      if (!m) {
        const r = v.kind === 'shogun' ? 0.85 : 0.35;
        const mat = new THREE.MeshLambertMaterial({ color: KIND_COLORS[v.kind] });
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, 1, 4, 12), mat);
        const nose = new THREE.Mesh(new THREE.BoxGeometry(r * 0.6, r * 0.4, r * 0.8), new THREE.MeshLambertMaterial({ color: 0xf2eee4 }));
        nose.position.set(0, 0.35, r * 0.9);
        body.add(nose);
        const root = new THREE.Group();
        root.add(body);
        this.scene.add(root);
        m = { root, body, mat };
        this.models.set(v.id, m);
      }
      const r = v.kind === 'shogun' ? 0.85 : 0.35;
      const h = v.height;
      m.body.scale.set(1, Math.max(0.2, (h - 2 * r) / 1 + 0.0001) * (1 / ((v.kind === 'shogun' ? 2.9 : 1.7) - 2 * r)) * ((v.kind === 'shogun' ? 2.9 : 1.7) - 2 * r), 1);
      m.body.position.y = h / 2;
      m.root.position.set(v.pos.x, v.pos.y, v.pos.z);
      m.root.rotation.y = v.yaw;
      m.mat.color.setHex(v.hitFlash > 0 ? 0xffffff : KIND_COLORS[v.kind]);
      m.mat.transparent = v.invulnerable || v.hidden;
      m.mat.opacity = v.invulnerable ? 0.45 : v.hidden ? 0.6 : 1;
      m.root.visible = !(v.anim === 'dead' && v.animTime > 3);
    }
    for (const [id, m] of this.models)
      if (!seen.has(id)) {
        m.root.removeFromParent();
        m.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) mat.dispose();
        });
        this.models.delete(id);
      }
  }

  syncProjectiles(ps: readonly ProjectileView[]): void {
    const seen = new Set<number>();
    for (const p of ps) {
      seen.add(p.id);
      let m = this.projs.get(p.id);
      if (!m) {
        m = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 4, 4), new THREE.MeshBasicMaterial({ color: p.owner === 'player' ? 0x111111 : 0xaa0000 }));
        this.scene.add(m);
        this.projs.set(p.id, m);
      }
      m.position.set(p.pos.x, p.pos.y, p.pos.z);
      m.rotation.set(Math.PI / 2, 0, p.spin);
    }
    for (const [id, m] of this.projs)
      if (!seen.has(id)) {
        m.removeFromParent();
        this.projs.delete(id);
      }
  }

  dispose(): void {
    for (const m of this.models.values()) m.root.removeFromParent();
    for (const m of this.projs.values()) m.removeFromParent();
    this.models.clear();
    this.projs.clear();
  }
}
