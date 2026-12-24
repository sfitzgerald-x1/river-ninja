import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { InkCharacterRenderer } from './index';
import { joints, model, type Joint } from './model';
import type { CharacterView } from '../../core/contract';

function fingerprint(g: T.BufferGeometry, joint: Joint) {
  const { position, normal, uv, swatch } = g.attributes;
  let hash = 17;
  for (let i = 0; i < position.count; i++) {
    if (swatch.getX(i) !== joints.indexOf(joint)) continue;
    for (const a of [position, normal, uv, swatch])
      for (let j = 0; j < a.itemSize; j++)
        hash = Math.imul(hash ^ Math.round(a.getComponent(i, j) * 1e6), 16777619);
  }
  return hash;
}

it('preserves the original red wraps, neck knot and short sword', () => {
  const g = model('player');
  expect(fingerprint(g, 'neck')).toBe(803625857);
  expect(fingerprint(g, 'sword')).toBe(-1026199492);
  expect(g.index!.count / 3).toBeLessThanOrEqual(5474 * 1.25);
  g.dispose();
});

it('keeps two separate tapered jacket tails on the hips in the updraft path', () => {
  const g = model('player');
  const { position, swatch, uv } = g.attributes;
  const hips = joints.indexOf('hips');
  for (const side of [-1, 1]) {
    const root = new T.Box3(), tip = new T.Box3();
    const p = new T.Vector3();
    for (let i = 0; i < position.count; i++) {
      if (swatch.getX(i) !== hips || swatch.getY(i) >= 60 || side * position.getX(i) <= 0) continue;
      if (uv.getY(i) === 0) root.expandByPoint(p.fromBufferAttribute(position, i));
      if (uv.getY(i) === 1) tip.expandByPoint(p.fromBufferAttribute(position, i));
    }
    expect(root.getSize(p).x).toBeGreaterThan(.12);
    expect(root.min.y).toBeGreaterThan(.02);
    expect(root.max.y).toBeLessThan(.13);
    expect(tip.isEmpty()).toBe(false);
    expect(tip.max.y).toBeLessThan(-.3);
    expect(tip.max.z).toBeLessThan(-.23);
    expect(side * tip.getCenter(p).x).toBeGreaterThan(.2);
    expect(tip.getSize(p).x).toBeLessThan(.01);
  }
  g.dispose();
});

it('pulls the hood edge forward and down between the eyes, clear of both blades', () => {
  const g = model('player');
  const { position, swatch, uv } = g.attributes;
  const edge: T.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (swatch.getX(i) !== joints.indexOf('hood') || swatch.getY(i) !== 0) continue;
    if (Math.abs(uv.getY(i) * 13 - 8) < .001) edge.push(new T.Vector3().fromBufferAttribute(position, i));
  }
  const tip = edge.reduce((a, b) => a.z > b.z ? a : b);
  expect(Math.abs(tip.x)).toBeLessThan(.025);
  expect(tip.y).toBeGreaterThan(0);
  for (const side of [-1, 1]) {
    const arc = edge.filter(p => side * p.x > .2 && side * p.x < .33 && p.y > 0);
    expect(arc.length).toBeGreaterThan(0);
    for (const p of arc) {
      expect(p.y - tip.y).toBeGreaterThan(.08);
      expect(tip.z - p.z).toBeGreaterThan(.045);
    }
  }
  g.dispose();
});

it('shows two separated ivory blades from the front and only the near blade in profile', () => {
  const g = model('player');
  const { position, swatch, uv } = g.attributes;
  const hood = joints.indexOf('hood');
  // Isolate the hood in socket space and apply the PLAYER_INK vertex cut.
  // Test the first visible surface, including occlusion by the cloth lip.
  g.setIndex(Array.from(g.index!.array).filter((i) => swatch.getX(i) === hood));
  for (let i = 0; i < position.count; i++) {
    if (swatch.getX(i) !== hood || swatch.getY(i) !== 4) continue;
    const t = uv.getY(i);
    position.setY(i, position.getY(i) + .47 * (Math.abs(position.getX(i)) - .141) - .121 - .064 * t * (1 - t));
  }
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial());
  const ray = new T.Raycaster();
  function visibleEye() {
    const first = ray.intersectObject(mesh, false)[0];
    return first?.face && swatch.getY(first.face.a) === 4 ? first.point : undefined;
  }

  const widths: number[] = [];
  let gap = 0;
  for (const side of [-1, 1]) {
    const visible: T.Vector3[] = [];
    ray.ray.direction.set(0, 0, -1);
    // Scan across the sloping centreline, including the empty bridge.
    for (let i = 0; i <= 200; i++) {
      const x = i * .002, t = T.MathUtils.clamp((x - .141) / .188, 0, 1);
      ray.ray.origin.set(side * x, -.055 + .47 * (x - .141) - .064 * t * (1 - t), 1);
      const hit = visibleEye();
      if (hit) visible.push(hit);
    }
    expect(visible.length).toBeGreaterThan(85);
    const inner = visible[0], outer = visible[visible.length - 1];
    expect(outer.y - inner.y).toBeGreaterThan(.07);
    gap += Math.abs(inner.x);
    widths.push(Math.abs(outer.x - inner.x));

    const middle = visible[Math.floor(visible.length / 2)];
    ray.ray.direction.set(-side, 0, 0);
    ray.ray.origin.set(side, middle.y, middle.z - .002);
    const profile = visibleEye();
    expect(profile).toBeDefined();
    expect(side * profile!.x).toBeGreaterThan(.14);
  }
  for (const width of widths) {
    expect(gap / width).toBeGreaterThan(1.4);
    expect(gap / width).toBeLessThan(1.65);
  }
  mesh.material.dispose();
  g.dispose();
});

it('isolates the new paint and stays within the close and distant draw budgets', async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  const scene = new T.Scene(), renderer = new InkCharacterRenderer();
  renderer.init(scene);
  try {
    await renderer.ready;
    const v: CharacterView = {
      id: 1,
      kind: 'player',
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      anim: 'idle',
      animTime: 0,
      animProgress: 0,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: 1.7,
      hp: 5,
      maxHp: 5,
      invulnerable: false,
      hitFlash: 0,
      awareness: 'unaware',
      hidden: false,
      aim: null,
      targetId: null,
    };

    const enemy: CharacterView = { ...v, id: 2, kind: 'ninja', pos: { x: 50, y: 0, z: 0 } };
    renderer.sync([v, enemy], 1 / 60, 1);
    const actor = renderer['actors'].get(1)!;
    const ninja = renderer['actors'].get(2)!;
    expect(actor.scarf!.mesh.material.defines.PLAYER_INK).toBeUndefined();
    ninja.root.traverse((o) => {
      if (o instanceof T.Mesh) expect(o.material.defines?.PLAYER_INK).toBeUndefined();
    });
    expect(ninja['costumeLine'].visible).toBe(false);
    expect(ninja['bodyLine']!.visible).toBe(false);
    // The renderer measures from the player. Exercise a synthetic far
    // reference too, in case the distance rule ever expands to the hero.
    for (const distance of [0, 50]) {
      actor.cadence(v, { ...v, pos: { x: distance, y: 0, z: 0 } });
      const counts: number[] = [];
      scene.traverseVisible((o) => {
        if (!(o instanceof T.Mesh) || o.material.uniforms?.stealth !== actor.scarf!.mesh.material.uniforms.stealth) return;
        if (o !== actor.scarf!.mesh) expect(o.material.defines.PLAYER_INK).toBe(1);
        counts.push(o.geometry.index.count / 3);
      });
      expect(counts).toHaveLength(5);
      expect(counts).toContain(104); // original unoutlined scarf
      expect(counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(37700 * 1.25);
    }
    // Only the running costume sheds ink. Neither the scarf nor a still
    // player may carry on shedding drops after the stride ends.
    const stride = actor['coats'][0].uniforms.stride;
    expect(stride.value).toBe(0);
    expect(actor.scarf!.mesh.material.uniforms.stride).toBeUndefined();
    renderer.sync([{ ...v, anim: 'run', vel: { x: 0, y: 0, z: 10 } }], 1 / 60, 1 + 1 / 60);
    expect(stride.value).toBe(1);
    renderer.sync([v], 1 / 60, 1 + 2 / 60);
    expect(stride.value).toBe(0);
  } finally {
    renderer.dispose();
    vi.restoreAllMocks();
  }
});
