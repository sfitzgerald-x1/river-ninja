import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { InkCharacterRenderer } from './index';
import { Rig } from './pose';
import { Scarf } from './scarf';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

function view(id: number, overrides: Partial<CharacterView> = {}): CharacterView {
  return {
    id, kind: 'ninja', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true,
    wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null, ...overrides,
  };
}
async function cast() {
  const renderer = new InkCharacterRenderer();
  renderer.init(new T.Scene());
  await renderer.ready;
  return renderer;
}
const king = { kind: 'shogun', boss: 'banditKing', height: 2.6 } as const;

describe('past the 315 m wake line', () => {
  it.each(['ninja', 'boss'] as const)('rests a quiet %s after warm-up and wakes on the first cue', async (kind) => {
    const r = await cast(), me = view(1, { kind: 'player' });
    me.pos.z = 400;
    const base = view(4, kind === 'boss' ? king : {});
    const pose = vi.spyOn(Rig.prototype, 'pose'), cloth = vi.spyOn(Scarf.prototype, 'update');
    let t = 0;
    function frame(v: CharacterView) {
      r.sync([v, me], FIXED_DT, (t += FIXED_DT));
    }
    const count = () => pose.mock.calls.filter(([v]) => v.id === base.id).length;
    try {
      for (let i = 0; i < 12; i++) frame(base);
      const actor = r['actors'].get(base.id)!;
      expect(count()).toBe(1);
      expect(actor.root.visible || actor.scarf!.mesh.visible).toBe(false);
      expect(cloth.mock.calls.filter(([v]) => v.id === base.id)).toHaveLength(kind === 'boss' ? 0 : 1);
      const cues: Record<string, Partial<CharacterView>> = {
        alert: { awareness: 'alert' }, searching: { awareness: 'searching' }, suspicious: { awareness: 'suspicious' },
        fighting: { anim: 'attack' }, telegraph: { telegraph: 'slash' }, dying: { anim: 'dead' },
        targeting: { targetId: me.id }, targeted: {},
      };
      for (const [name, cue] of Object.entries(cues)) {
        me.targetId = name === 'targeted' ? base.id : null;
        pose.mockClear();
        for (let i = 0; i < 8; i++) frame({ ...base, ...cue });
        expect(count(), name).toBe(8);
        if (name === 'targeted' || name === 'targeting') expect(actor.root.visible).toBe(true);
        me.targetId = null;
        for (let i = 0; i < 8; i++) frame(base);
        expect(count(), `back to rest after ${name}`).toBe(8);
      }
      // Teleport directly into view on a frame that would normally be held.
      pose.mockClear();
      me.pos.z = 60;
      frame(base);
      expect(count()).toBe(1);
      expect(pose.mock.calls[0][1]).toBe(FIXED_DT);
      expect(actor.root.visible).toBe(true);
      if (kind === 'ninja') {
        const knot = new T.Vector3(0, 0, -0.24).applyMatrix4(actor.rig.parts.neck.matrixWorld)
          .applyQuaternion(actor.root.quaternion).add(actor.root.position);
        expect(actor.scarf!.mesh.visible).toBe(true);
        expect(actor.scarf!.mesh.position.distanceTo(knot)).toBeLessThan(1e-6);
      }
    } finally {
      pose.mockRestore();
      cloth.mockRestore();
      r.dispose();
    }
  });

  it('releases a planted toe after a short unseen walk and a camera cut to 10 m', async () => {
    const r = await cast(), me = view(1, { kind: 'player' });
    const walkers = [4, 5].map((id) => view(id, { anim: 'walk', vel: { x: 0, y: 0, z: 1.2 } }));
    let tick = 0;
    const frame = (range: number, pauseSecond = false) => {
      const t = ++tick * FIXED_DT;
      for (const v of walkers) {
        v.animTime = t;
        v.vel.z = pauseSecond && v === walkers[1] ? 0 : 1.2;
        v.pos.z += v.vel.z * FIXED_DT;
      }
      me.pos.z = walkers[0].pos.z - range;
      r.sync([...walkers, me], FIXED_DT, t);
    };
    const actor = (i: number) => r['actors'].get(walkers[i].id)!;
    const toe = (i: number, bone: string) => {
      const { rig, root } = actor(i);
      return new T.Vector3().setFromMatrixPosition(rig.scene.getObjectByName(bone)!.matrixWorld)
        .applyQuaternion(root.quaternion).add(root.position);
    };
    try {
      // Start from a loaded stance, not a fresh cast with unplanted feet.
      for (let i = 0; i < 12; i++) frame(10);
      const rig = actor(0).rig;
      const planted = () => rig['contacts']['stance'].some((foot) => foot.lock && !foot.step);
      const before = rig['clock'];
      frame(10);
      const stride = rig['clock'] - before;
      for (let i = 0; i < 60 && !planted(); i++) frame(10);
      expect(planted()).toBe(true);
      const clock = rig['clock'];
      // One walks 72 cm, the other pauses for half the unseen interval.
      // On a cut their stride phases match; only world translation differs.
      for (let i = 0; i < 36; i++) frame(330, i < 18);
      expect(actor(0).root.visible).toBe(false);
      expect(rig['clock']).toBe(clock);
      for (let i = 0; i < 10; i++) {
        frame(10);
        expect(actor(0).root.visible).toBe(true);
        expect(rig['clock']).toBeCloseTo(clock + (i + 1) * stride, 8);
        for (const bone of ['ball_l', 'ball_r']) {
          const delta = toe(0, bone).sub(toe(1, bone));
          expect(delta.distanceTo(new T.Vector3(0, 0, 0.36)), `${bone} wake frame ${i}`).toBeLessThan(0.001);
        }
      }
    } finally {
      r.dispose();
    }
  });

  it.each([60, 25])('settles the walking scarf before the first visible frame at %i fps', async (fps) => {
    const rested = await cast(), awake = await cast(), dt = 1 / fps;
    const me = view(1, { kind: 'player' });
    const walker = view(5, { ninjaClass: 'archer', anim: 'walk', yaw: Math.PI / 2, vel: { x: 1.2, y: 0, z: 0 } });
    // Control: spend the unseen interval in the wake band. Both casts use
    // identical motion, clocks and pose cadence throughout the visible pass.
    const last = new Map<string, T.Vector3>(), peak = new Map<string, number>();
    let visible = 0, settledVersion = -1;
    function track(r: InkCharacterRenderer) {
      const actor = r['actors'].get(walker.id)!, scarf = actor.scarf!;
      if (!actor.root.visible) return;
      const prefix = r === rested ? 'rested' : 'awake';
      const move = (part: string, p: T.Vector3) => {
        const key = `${prefix} ${part}`, before = last.get(key);
        if (before) peak.set(key, Math.max(peak.get(key) ?? 0, before.distanceTo(p)));
        last.set(key, p);
      };
      for (const j of ['neck', 'hips', 'sword', 'footL', 'footR'] as const)
        move(j, new T.Vector3().setFromMatrixPosition(actor.rig.parts[j].matrixWorld));
      // Measure the vertices actually drawn relative to the moving knot.
      const vertices = scarf.mesh.geometry.getAttribute('position') as T.BufferAttribute;
      for (let i = 0; i < vertices.count; i += 2) move(`silk${i}`, new T.Vector3().fromBufferAttribute(vertices, i));
      if (r === rested) {
        if (!visible++) settledVersion = vertices.version;
        expect(scarf.mesh.visible).toBe(true);
        expect(vertices.version).toBe(settledVersion);
        const knot = new T.Vector3(0, 0, -0.24).applyMatrix4(actor.rig.parts.neck.matrixWorld)
          .applyQuaternion(actor.root.quaternion).add(actor.root.position);
        expect(scarf.mesh.position.distanceTo(knot)).toBeLessThan(1e-6);
      }
    }
    try {
      for (let i = 0; i <= 8 * fps; i++) {
        const time = walker.animTime = i * dt;
        walker.pos.x = 1.2 * time;
        me.pos.x = walker.pos.x;
        me.pos.z = Math.min(330, 360 - 12.5 * time);
        rested.sync([walker, me], dt, time);
        me.pos.z = Math.min(314, me.pos.z);
        awake.sync([walker, me], dt, time);
        track(rested);
        track(awake);
      }
      expect(visible).toBeGreaterThanOrEqual(3 * fps);
      for (const [key, distance] of peak) {
        if (key.startsWith('rested')) expect(distance, key).toBeLessThan(1.3 * peak.get(key.replace('rested', 'awake'))! + 0.01);
      }
    } finally {
      rested.dispose();
      awake.dispose();
    }
  });
});

it.each([60, 40, 25])('extends the hold only for quiet ninjas past 45 m at %i fps', async (fps) => {
  const r = await cast(), dt = 1 / fps, me = view(1, { kind: 'player' });
  const far = view(4), near = view(8), boss = view(12, king), picking = view(16, { targetId: me.id });
  far.pos.z = picking.pos.z = boss.pos.z = 100;
  near.pos.z = 45;
  const pose = vi.spyOn(Rig.prototype, 'pose');
  const calls = (v: CharacterView) => pose.mock.calls.filter(([x]) => x === v).map(([, d]) => d);
  try {
    for (let i = 1; i <= 48; i++) r.sync([far, near, boss, picking, me], dt, i * dt);
    expect(calls(me)).toHaveLength(48);
    expect(calls(picking)).toHaveLength(48);
    expect(calls(far)).toHaveLength(13); // initial warm-up plus every fourth frame
    expect(Math.max(...calls(far))).toBeCloseTo(4 * dt, 6);
    expect(calls(far).reduce((a, b) => a + b, 0)).toBeCloseTo(48 * dt, 6);
    expect(Math.max(...calls(near))).toBeCloseTo((fps === 25 ? 1 : 2) * dt, 6);
    expect(Math.max(...calls(boss))).toBeLessThanOrEqual(0.067);
    if (fps === 25) expect(calls(boss)).toHaveLength(48);
  } finally {
    pose.mockRestore();
    r.dispose();
  }
});

describe('unseen work with no pixels behind it', () => {
  it('rebuilds the 65-bone palette only for fresh poses, byte for byte the one three would build every frame', async () => {
    const r = await cast(), me = view(1, { kind: 'player' });
    const far = view(4), walker = view(5, { anim: 'walk', vel: { x: 0, y: 0, z: 1.2 } });
    far.pos.z = walker.pos.z = 100;
    const built = vi.spyOn(T.Skeleton.prototype, 'update');
    const palette = (v: CharacterView) => r['actors'].get(v.id)!.rig.body.skeleton;
    const builds = (v: CharacterView) => built.mock.contexts.filter((s) => s === palette(v)).length;
    let tick = 0;
    function frame(draw = true) {
      const t = ++tick * FIXED_DT;
      walker.animTime = t;
      walker.pos.z += 1.2 * FIXED_DT;
      r.sync([far, walker, me], FIXED_DT, t);
      if (!draw) return;
      for (const v of [far, walker]) {
        const live = palette(v);
        // WebGLObjects updates the skeleton, then the first draw makes its texture.
        live.update();
        if (!live.boneTexture) live.computeBoneTexture();
        const every = new T.Skeleton(live.bones, live.boneInverses);
        every.update();
        // The texture pads its array: compare the 65 matrices only.
        const size = 16 * live.bones.length;
        expect(live.boneMatrices!.slice(0, size), `${v.anim} ${tick}`).toEqual(every.boneMatrices!.slice(0, size));
      }
    }
    try {
      for (let i = 0; i < 48; i++) frame();
      expect(palette(far).bones).toHaveLength(65);
      expect(builds(far)).toBe(13); // 35 of 48 rebuilds and uploads skipped
      expect(builds(walker)).toBeLessThanOrEqual(24);
      // Extra passes of a held pose are free as well.
      const version = palette(far).boneTexture!.version;
      for (let i = 0; i < 5; i++) palette(far).update();
      expect(builds(far)).toBe(13);
      expect(palette(far).boneTexture!.version).toBe(version);
      // Off screen three never asks. The mark waits for the next draw.
      for (let i = 0; i < 9; i++) frame(false);
      expect(builds(far)).toBe(13);
      frame();
      expect(builds(far)).toBe(14);
      me.pos.z = 95;
      for (let i = 0; i < 8; i++) frame();
      expect(builds(far)).toBe(22);
    } finally {
      built.mockRestore();
      r.dispose();
    }
  });

  it('composes none of a hidden actor and all of it on the first visible render', async () => {
    const scene = new T.Scene(), r = new InkCharacterRenderer();
    r.init(scene);
    await r.ready;
    const me = view(1, { kind: 'player' }), troop = view(4);
    me.pos.z = 400;
    let t = 0;
    const sync = () => r.sync([troop, me], FIXED_DT, (t += FIXED_DT));
    sync();
    const { root } = r['actors'].get(troop.id)!;
    const compose = vi.spyOn(T.Object3D.prototype, 'updateMatrix');
    const composed = () => {
      compose.mockClear();
      scene.updateMatrixWorld();
      return compose.mock.contexts.filter((o) => o === root || (o as T.Object3D).parent === root).length;
    };
    try {
      expect(root.visible).toBe(false);
      expect(composed()).toBe(0);
      troop.pos.x = 7;
      troop.yaw = 1.1;
      me.pos.z = 20;
      sync();
      expect(root.visible).toBe(true);
      expect(root.children).toHaveLength(6); // fill, line, skin, hull, traces, toes
      expect(composed()).toBe(7);
      for (const child of root.children)
        expect(child.matrixWorld.elements).toEqual(new T.Matrix4().multiplyMatrices(root.matrixWorld, child.matrix).elements);
      expect(root.matrixWorld.elements[12]).toBe(7);
    } finally {
      compose.mockRestore();
      r.dispose();
    }
  });

  it('does not pose an invisible hovering spirit, and never shows a different one afterwards', async () => {
    const lazy = await cast(), eager = await cast();
    const me = view(1, { kind: 'player' });
    const base = view(7, { ninjaClass: 'wisp', hp: 3, maxHp: 3 });
    const buried = { presence: 0, hidden: true };
    // [frames, view, range]: every way out of an unseen hover, including
    // the two that freeze on the last pose instead of building a new one.
    const script: [number, Partial<CharacterView>, number][] = [
      [1, {}, 5],
      [30, buried, 5],
      [6, { anim: 'rise', presence: 0.6, animProgress: 0.6 }, 5],
      [6, {}, 5],
      [20, { ...buried, anim: 'walk' }, 5],
      [6, { anim: 'recover', animProgress: 0.2 }, 5],
      [20, {}, 400],
      [6, {}, 5],
      [20, buried, 5],
      [6, { anim: 'dissolve', animProgress: 0.3, hp: 1 }, 5],
      [20, buried, 5],
      [6, { hp: 0 }, 5],
      [20, { ...buried, hp: 2 }, 5],
      [6, { anim: 'attack', animProgress: 0.4 }, 5],
    ];
    let t = 0, compared = 0;
    const actor = (r: InkCharacterRenderer) => r['actors'].get(base.id)!;
    const pose = vi.spyOn(Rig.prototype, 'pose');
    const poses = (r: InkCharacterRenderer) => pose.mock.contexts.filter((rig) => rig === actor(r).rig).length;
    try {
      for (const [frames, cue, range] of script) {
        me.pos.z = range;
        for (let i = 0; i < frames; i++) {
          t += FIXED_DT;
          for (const r of [lazy, eager]) r.sync([{ ...base, ...cue }, me], FIXED_DT, t);
          actor(eager).rig.wisp!.skip = () => false;
          const a = actor(lazy), b = actor(eager);
          expect(a.root.visible).toBe(b.root.visible);
          if (!a.root.visible) continue;
          compared++;
          expect(a.root.matrix.compose(a.root.position, a.root.quaternion, a.root.scale).elements)
            .toEqual(b.root.matrix.compose(b.root.position, b.root.quaternion, b.root.scale).elements);
          expect(a.rig.matrices.map((m) => m.elements)).toEqual(b.rig.matrices.map((m) => m.elements));
          expect(a.rig.wisp!.cowl).toEqual(b.rig.wisp!.cowl);
          for (const key of ['charge', 'updraft', 'presence', 'fade'] as const)
            expect(a['wash'][key].value, key).toEqual(b['wash'][key].value);
        }
      }
      expect(compared).toBe(43);
      expect(poses(eager)).toBe(173);
      expect(poses(lazy)).toBe(43); // all 130 unseen poses skipped
    } finally {
      pose.mockRestore();
      lazy.dispose();
      eager.dispose();
    }
  });
});
