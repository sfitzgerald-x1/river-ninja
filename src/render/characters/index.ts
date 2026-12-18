import * as T from 'three';
import type { CharacterKind, CharacterView, CharacterRenderer, ProjectileView } from '../../core/contract';
import { clamp } from '../../core/math';
import { model } from './model';
import { brushTexture, paint, washes } from './paint';
import { Rig } from './pose';
import { loadLibrary, type Library } from './library';
import { Scarf } from './scarf';
import { Traces } from './traces';
import { ToeInk } from './toes';

class ActorInk {
  root = new T.Group();
  rig: Rig;
  scarf: Scarf;
  private traces: Traces;
  private toes?: ToeInk;
  private wash;
  private neck = new T.Vector3();
  private coats: T.ShaderMaterial[];
  constructor(
    readonly kind: CharacterKind,
    lib: Library,
    g: T.BufferGeometry,
    brush: T.Texture,
    scene: T.Scene,
  ) {
    this.rig = new Rig(lib, kind);
    this.wash = washes(brush);
    this.coats = [false, true].map((hull) => paint(this.wash, this.rig.matrices, hull));
    this.root.name = kind;
    this.root.add(...this.coats.map((mat) => new T.Mesh(g, mat)));
    const skin = this.rig.body;
    const line = new T.SkinnedMesh(skin.geometry, this.coats[1]);
    line.bindMode = T.DetachedBindMode;
    line.bind(skin.skeleton, skin.bindMatrix);
    line.boundingSphere = skin.boundingSphere;
    skin.material = paint(this.wash, this.rig.matrices, false, kind === 'ninja');
    this.coats.push(skin.material as T.ShaderMaterial);
    this.root.add(skin, line);
    this.scarf = new Scarf(this.wash, kind === 'player', kind === 'shogun');
    this.traces = new Traces(brush, kind === 'ninja');
    this.root.add(this.traces.mesh);
    if (kind !== 'shogun') {
      this.toes = new ToeInk();
      this.root.add(this.toes.mesh);
    }
    scene.add(this.root, this.scarf.mesh);
  }
  update(v: CharacterView, dt: number, time: number) {
    this.root.visible = this.scarf.mesh.visible = !(v.anim === 'dead' && v.animTime > 3);
    if (!this.root.visible) return;
    this.rig.pose(v, dt);
    this.root.position.copy(v.pos);
    this.root.rotation.y = this.rig.yaw;
    this.wash.fade.value = v.hidden ? 0.48 : v.invulnerable ? 0.66 : 1;
    this.wash.flash.value = clamp(v.hitFlash, 0, 1);
    this.wash.charge.value = v.anim === 'chargeWindup' ? v.charge : 0;
    this.neck
      .set(0, 0, this.kind === 'shogun' ? -0.52 : -0.24)
      .applyMatrix4(this.rig.parts.neck.matrixWorld)
      .applyQuaternion(this.root.quaternion)
      .add(this.root.position);
    this.scarf.update(v, this.neck, this.rig.yaw, dt, time);
    this.traces.update(v, this.rig, this.root, time);
    this.toes?.update(v, this.rig, this.root, time);
  }
  dispose() {
    this.root.removeFromParent();
    this.rig.dispose();
    this.scarf.dispose();
    this.traces.dispose();
    this.toes?.dispose();
    this.coats.forEach((m) => m.dispose());
  }
}

function throwingStar() {
  const star = new T.Shape();
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI / 2) * i,
      x = Math.cos(a),
      y = Math.sin(a);
    if (!i) star.moveTo(0.171, 0);
    else star.lineTo(0.171 * x, 0.171 * y);
    star.lineTo(0.051 * x - 0.034 * y, 0.051 * y + 0.034 * x);
    star.lineTo(0.041 * x - 0.078 * y, 0.041 * y + 0.078 * x);
  }
  star.closePath();
  star.holes.push(new T.Path().absarc(0, 0, 0.022, 0, 2 * Math.PI, true));
  return new T.ExtrudeGeometry(star, { depth: 0.014, bevelEnabled: false });
}

export class InkCharacterRenderer implements CharacterRenderer {
  private scene!: T.Scene;
  private brush = brushTexture();
  private actors = new Map<number, ActorInk>();
  private shapes = new Map<CharacterKind, T.BufferGeometry>();
  private stars = new Map<number, T.Group>();
  private actorIDs = new Set<number>();
  private projectileIDs = new Set<number>();
  private star = throwingStar();
  private dart = new T.OctahedronGeometry(1).scale(0.063, 0.025, 0.204);
  private smear = new T.ConeGeometry(0.073, 0.72, 6).rotateX(-Math.PI * 0.5).translate(0, 0, -0.36);
  private black = new T.MeshBasicMaterial({ color: 0x100e13 });
  private red = new T.MeshBasicMaterial({ color: 0x971111 });
  private wash = new T.MeshBasicMaterial({ color: 0x301c1a, transparent: true, depthWrite: false, opacity: 0.26 });
  private axis = new T.Vector3(0, 0, 1);
  private dir = new T.Vector3();
  private library?: Library;
  private generation = 0;
  ready?: Promise<void>;
  init(scene: T.Scene) {
    this.scene = scene;
    const generation = ++this.generation;
    this.ready = loadLibrary().then((lib) => {
      if (this.generation === generation) this.library = lib;
      else lib.dispose();
    });
  }
  sync(views: readonly CharacterView[], dt: number, time: number) {
    if (!this.library) return;
    const seen = this.actorIDs;
    seen.clear();
    for (const v of views) {
      seen.add(v.id);
      let actor = this.actors.get(v.id);
      if (!actor || actor.kind !== v.kind) {
        actor?.dispose();
        const shape = this.shapes.get(v.kind) ?? model(v.kind);
        this.shapes.set(v.kind, shape);
        actor = new ActorInk(v.kind, this.library, shape, this.brush, this.scene);
        this.actors.set(v.id, actor);
      }
      actor.update(v, dt, time);
    }
    for (const [id, a] of this.actors)
      if (!seen.has(id)) {
        a.dispose();
        this.actors.delete(id);
      }
  }
  syncProjectiles(ps: readonly ProjectileView[], _dt: number, _time: number) {
    const seen = this.projectileIDs;
    seen.clear();
    for (const p of ps) {
      seen.add(p.id);
      let g = this.stars.get(p.id);
      if (!g) {
        g = new T.Group();
        g.add(new T.Mesh(this.star, p.owner === 'enemy' ? this.red : this.black), new T.Mesh(this.smear, this.wash));
        this.stars.set(p.id, g);
        this.scene.add(g);
      }
      g.position.copy(p.pos);
      if (this.dir.copy(p.vel).lengthSq() > 0.001) g.quaternion.setFromUnitVectors(this.axis, this.dir.normalize());
      const body = g.children[0] as T.Mesh;
      const dart = p.kind === 'kunai';
      body.geometry = dart ? this.dart : this.star;
      body.material = p.owner === 'enemy' ? this.red : this.black;
      if (!p.stuck || g.children[1].visible || dart)
        body.rotation.set(dart ? 0 : p.stuck ? 1.28 : 0.38, 0, p.spin, 'ZXY');
      g.children[1].visible = !p.stuck;
    }
    for (const [id, g] of this.stars)
      if (!seen.has(id)) {
        g.removeFromParent();
        this.stars.delete(id);
      }
  }
  dispose() {
    this.actors.forEach((a) => a.dispose());
    this.actors.clear();
    this.generation++;
    this.library?.dispose();
    this.library = undefined;
    this.stars.forEach((g) => g.removeFromParent());
    this.stars.clear();
    this.shapes.forEach((g) => g.dispose());
    this.shapes.clear();
    for (const asset of [this.star, this.dart, this.smear, this.brush, this.black, this.red, this.wash])
      asset.dispose();
  }
}
