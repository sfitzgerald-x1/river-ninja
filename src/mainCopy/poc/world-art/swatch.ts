import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createInkMaterial } from '../../render/ink';

/** An isolated material swatch on the game's real UAL rig, not a second character renderer.
 * Scrub the clip between strides to compare skin shading with the grove behind it. */
export async function swatch() {
  const base = import.meta.env.BASE_URL;
  const models = base === './' ? new URL(/* @vite-ignore */ '../models/', import.meta.url).href : `${base}models/`;
  const gltf = await new GLTFLoader().loadAsync(`${models}ual-body.glb`);
  const rig = gltf.scene;
  const clothes = createInkMaterial({ color: '#343741', shadowColor: '#080810', scale: 1.17, strength: 1.3 });
  const dark = createInkMaterial({ color: '#191a1e', shadowColor: '#030406' });
  const red = createInkMaterial({ color: '#f52b19', shadowColor: '#aa0704', side: T.DoubleSide, scale: 1.58 });
  rig.traverse(obj => {
    if (obj instanceof T.SkinnedMesh) {
      const original = obj.material as T.Material;
      obj.material = original.name === 'M_Main' ? clothes : dark;
      original.dispose();
      obj.castShadow = obj.receiveShadow = true;
    }
  });
  const neck = rig.getObjectByName('neck_01')!, head = rig.getObjectByName('Head')!;
  const hood = new T.Mesh(new T.SphereGeometry(1, 32, 20), dark);
  hood.scale.set(.136, .166, .154); hood.position.set(0, .126, .016);
  head.add(hood);
  const eye = new T.Mesh(new T.SphereGeometry(1, 20, 10), new T.MeshBasicMaterial({ color: '#fff6d9' }));
  eye.position.set(0, .14, .143); eye.scale.set(.09, .009, .03); head.add(eye);
  const knot = new T.Mesh(new T.TorusGeometry(.127, .06, 10, 32), red);
  knot.rotation.set(1.6, .16, .17); knot.position.y = .06; neck.add(knot);
  const ribbons = new T.Group(); rig.add(ribbons);
  for (let j = 0; j < 6; j++) {
    const trail = new T.Mesh(new T.PlaneGeometry(1, 1, 54, j ? 1 : 6), red);
    const p = trail.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = p.getX(i) + .5, across = p.getY(i);
      const width = (j ? .024 : .185) * (1 - .73 * s) * (1 + .25 * Math.sin(17 * s));
      const end = s * (1 - .016 * j) + .065 * s ** 6 * Math.sin(i * 5);
      const offset = (j % 2 ? -1 : 1) * (.008 * j + .047 * Math.sin(18 * end + j));
      p.setXYZ(i, Math.sin(9 * s) * .08 + width * across * Math.sin(s * 8) + j * .005,
        .05 + .15 * end + Math.sin(10 * end) * .117 + width * across + (j ? offset : 0), -.06 - end * 1.84);
    }
    trail.geometry.computeVertexNormals(); ribbons.add(trail);
  }
  const mixer = new T.AnimationMixer(rig);
  const clip = T.AnimationClip.findByName(gltf.animations, 'Sprint_Loop');
  if (!clip) throw new Error('UAL swatch requires Sprint_Loop');
  mixer.clipAction(clip).play();
  rig.position.set(-.8, .35, 48);
  rig.rotation.y = -.68;
  rig.visible = false;
  mixer.setTime(.247);
  function advance(dt: number) {
    mixer.update(dt);
    rig.worldToLocal(neck.getWorldPosition(ribbons.position));
  }
  advance(0);
  function dispose() {
    rig.removeFromParent();
    mixer.stopAllAction(); mixer.uncacheRoot(rig);
    const resources = new Set<T.BufferGeometry | T.Material | T.Skeleton>([clothes, dark, red]);
    rig.traverse(obj => {
      if (obj instanceof T.SkinnedMesh) resources.add(obj.skeleton);
      if (!(obj instanceof T.Mesh)) return;
      resources.add(obj.geometry);
      for (const material of [obj.material].flat()) resources.add(material);
    });
    for (const resource of resources) resource.dispose();
  }
  return { rig, advance, dispose };
}
