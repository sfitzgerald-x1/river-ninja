import * as T from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Three rebuilds and uploads a drawn skeleton's palette on every render, even
 * between sparse poses. The rig marks it when bones can have moved; a held
 * pose keeps the texture that is already on the GPU. A mark set out of
 * sight survives until the first render that draws the skin. */
export class PosedSkeleton extends T.Skeleton {
  moved = true;
  update() {
    if (!this.moved) return;
    this.moved = false;
    super.update();
  }
}

/** UAL1 supplies the skin. UAL2 clips target exactly the same named bones.
 * Share the indexed bind mesh and clip tracks, never a mixer or bone palette. */
export class Library {
  readonly clips = new Map<string, T.AnimationClip>();
  readonly skin: T.BufferGeometry;
  readonly contacts: Record<string, number[]> = { hand_r: [], hand_l: [], foot_r: [], foot_l: [] };
  readonly sole: number[] = [];
  private template: T.Group;
  constructor(body: GLTF, moves: GLTF) {
    this.template = body.scene;
    for (const clip of [...body.animations, ...moves.animations]) {
      // Keep the pelvis performance (weight transfer, tuck and hip sway), but
      // the simulation owns travel. Drop scale keys so armour can bulk the rig.
      clip.tracks = clip.tracks.filter((track) => !track.name.endsWith('.scale') && track.name !== 'root.position');
      // Swim is authored at the surface, but the motor floats the root
      // 0.45 m below it. Lift the shoulder line just above that plane.
      // Pelvis-local +Z is up; adjusting the track blends through entry/exit.
      if (clip.name === 'Swim_Fwd_Loop') {
        const pelvis = clip.tracks.find((track) => track.name === 'pelvis.position')!;
        for (let i = 2; i < pelvis.values.length; i += 3) pelvis.values[i] += 0.57; // 0.514 m at ninja scale
      }
      this.clips.set(clip.name, clip);
    }
    const sources: T.SkinnedMesh[] = [];
    body.scene.traverse((o) => {
      if (o instanceof T.SkinnedMesh) sources.push(o);
    });
    const skin = mergeGeometries(sources.map((m) => m.geometry));
    if (!skin) throw Error('Incompatible UAL skin primitives');
    this.skin = skin;
    const { position, skinIndex } = skin.attributes;
    const skeleton = sources[0].skeleton;
    const uv: number[] = [],
      swatch: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const arm = Math.abs(x) > 0.235 && y > 1.25;
      uv.push(arm ? y + z * 0.38 : x + 0.43 * z, arm ? x : y);
      swatch.push(0, 0, arm ? 0.006 : 0.009);
      const bone = skeleton.bones[skinIndex.getX(i)].name;
      if (bone.startsWith('foot_') || bone.startsWith('ball_')) {
        this.contacts['foot_' + bone.at(-1)].push(i);
        if (y < 0.045) this.sole.push(i);
      }
      if (arm && Math.abs(x) > 0.74) this.contacts[x < 0 ? 'hand_r' : 'hand_l'].push(i);
    }
    skin.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    skin.setAttribute('swatch', new T.Float32BufferAttribute(swatch, 3));
    // Trim the mannequin's blank face under the new hood, not its neck.
    const index = skin.index!,
      kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      if (position.getY(a) > 1.532 && Math.abs(position.getX(a)) < 0.17) continue;
      kept.push(a, index.getX(i + 1), index.getX(i + 2));
    }
    skin.setIndex(kept);
    for (const mesh of sources) {
      mesh.geometry.dispose();
      if (!Array.isArray(mesh.material)) mesh.material.dispose();
      if (mesh !== sources[0]) mesh.removeFromParent();
    }
    sources[0].geometry = skin;
  }
  instance() {
    const scene = clone(this.template);
    const body = scene.getObjectByProperty('isSkinnedMesh', true) as T.SkinnedMesh;
    body.removeFromParent();
    // Evaluated in avatar-local space. The scene parent applies gameplay yaw and position once.
    body.bindMode = T.DetachedBindMode;
    body.boundingSphere = new T.Sphere(new T.Vector3(0, 1, 0), 3.4);
    const skeleton = new PosedSkeleton(body.skeleton.bones, body.skeleton.boneInverses);
    body.bind(skeleton, body.bindMatrix);
    return { scene, body, skeleton };
  }
  dispose() {
    this.skin.dispose();
  }
}

export async function loadLibrary() {
  const loader = new GLTFLoader();
  // In a relative production build, both game.html and pages/*.html share
  // the same dist/assets/ chunk. Resolve from that chunk, not the document.
  const base = import.meta.env.BASE_URL;
  const models = base === './' ? new URL(/* @vite-ignore */ '../models/', import.meta.url).href : `${base}models/`;
  const [body, moves] = await Promise.all(
    ['body', 'moves'].map((name) => loader.loadAsync(`${models}ual-${name}.glb`)),
  );
  return new Library(body, moves);
}

// Main view and power-card portrait share the parsed bind mesh and clip
// tracks, including an in-flight load. Each rig still clones its skeleton;
// the renderer owns its own materials, uniforms, event bus and animation.
let shared: Promise<Library> | undefined;
let users = 0;

export function acquireLibrary() {
  users++;
  return (shared ??= loadLibrary().catch((error) => {
    // Every waiting init fails together; the next init should retry.
    shared = undefined;
    users = 0;
    throw error;
  }));
}

export function releaseLibrary(lib: Library) {
  if (--users === 0) {
    shared = undefined;
    lib.dispose();
  }
}
