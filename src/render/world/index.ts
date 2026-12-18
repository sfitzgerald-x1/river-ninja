import * as T from 'three';
import type { Level, WorldRenderer } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { contact } from './contact';
import { Forms } from './forms';
import { grove, leafAtlas } from './grove';
import { ground, inkField, riverMesh, washMaterial } from './pigment';
import { skydome } from './sky';

export class InkWorldRenderer implements WorldRenderer {
  private root = new T.Group();
  private sky!: T.Mesh;
  private animated: T.ShaderMaterial[] = [];
  private restore?: () => void;

  init(level: Level, scene: T.Scene, _renderer: T.WebGLRenderer) {
    this.dispose();
    const b = level.backdrop, prevFog = scene.fog, prevBackground = scene.background;
    this.restore = () => { scene.fog = prevFog; scene.background = prevBackground; };
    scene.background = new T.Color(b.paper);
    scene.fog = new T.FogExp2('#fcf8f1', b.fog * 1.91);
    const sun = new T.DirectionalLight('#fff3de', 1.62);
    sun.position.copy(b.sunDir).multiplyScalar(100);
    const field = inkField(b.seed);
    const dome = skydome(b, field);
    this.sky = dome;
    this.root.add(new T.HemisphereLight('#ffffff', '#a0b1c2', 1.34), sun, this.sky);
    const wash = washMaterial(field, b, true);
    Object.assign(wash.uniforms, contact(level), dome.material.uniforms);
    this.root.add(ground(level.terrain, wash));
    const batches = new Map<string, Forms>();
    function batch(p: Vec3) {
      const key = `${Math.floor(p.x / 64)},${Math.floor(p.z / 64)}`;
      if (!batches.has(key)) batches.set(key, new Forms());
      return batches.get(key)!;
    }
    for (const s of level.solids) batch(s.box.min).solid(s);
    for (const d of level.decor) {
      if (!['pine', 'bamboo', 'blossom', 'grass', 'reeds', 'mist'].includes(d.kind)) batch(d.pos).decor(d);
    }
    for (const z of level.zones) if (z.kind === 'climb') batch(z.box.min).ladder(z);
    const formMaterial = washMaterial(field, b);
    for (const forms of batches.values()) this.root.add(forms.mesh(formMaterial));
    for (const m of [...level.rivers.map(r => riverMesh(r, field, b)), ...grove(level, leafAtlas(b.seed))]) {
      Object.assign(m.material.uniforms, dome.material.uniforms);
      this.root.add(m); this.animated.push(m.material);
    }
    scene.add(this.root);
  }

  update(camera: T.PerspectiveCamera, time: number, _dt: number) {
    this.sky.position.copy(camera.position);
    for (const m of this.animated) m.uniforms.time.value = time;
  }

  dispose() {
    this.root.removeFromParent();
    const resources = new Set<T.Texture | T.Material | T.BufferGeometry>();
    for (const mesh of this.root.children) if (mesh instanceof T.Mesh) {
      resources.add(mesh.geometry); resources.add(mesh.material);
      const shader = mesh.material as T.ShaderMaterial;
      for (const u of Object.values(shader.uniforms)) if (u.value instanceof T.Texture) resources.add(u.value);
    }
    for (const item of resources) item.dispose();
    this.root.clear(); this.animated = [];
    this.restore?.(); this.restore = undefined;
  }
}
