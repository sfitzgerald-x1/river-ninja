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

describe('boss outlines', () => {
  const bosses = [
    ['shogun', 2.5], ['banditKing', 2.6], ['hollowRonin', 1.85], ['dragonEmpress', 1.85],
  ] as const;
  type Ink = T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  function meshes(r: InkCharacterRenderer, id: number) {
    const all = r['actors'].get(id)!.root.children.filter((o): o is Ink => o instanceof T.Mesh);
    const hulls = all.filter((o) => o.material.defines?.HULL);
    return { all, hulls, fills: all.filter((o) => o.material.uniforms?.sockets && !hulls.includes(o)) };
  }

  it.each(bosses)('tapers and then skips every %s hull at 70–90 m, in both directions', async (boss, height) => {
    const r = await cast(), me = view(1, { kind: 'player' }), v = view(4, { kind: 'shogun', boss, height });
    // The Empress has no mannequin, so only one hull.
    const count = boss === 'dragonEmpress' ? 1 : 2;
    let t = 0;
    try {
      const ranges = [0, 42, 58, 70, 75, 80, 85, 89.99, 90, 120, 200];
      let previous = 1;
      for (const d of [...ranges, ...[...ranges].reverse()]) {
        me.pos.z = d;
        r.sync([v, me], FIXED_DT, (t += FIXED_DT));
        const { hulls, fills } = meshes(r, v.id);
        expect(hulls).toHaveLength(count);
        for (const hull of hulls) {
          const { lineWeight, fade } = hull.material.uniforms;
          expect(hull.visible, `${d} m`).toBe(d < 90);
          expect(fade.value).toBe(lineWeight.value);
          if (d <= 70) expect(lineWeight.value).toBe(1);
          if (d === 80) expect(lineWeight.value).toBeCloseTo(0.55, 1);
          // Nothing is left to pop on the frame that drops the draw.
          if (d === 89.99) expect(lineWeight.value).toBeLessThan(0.00001);
        }
        const weight = hulls[0].material.uniforms.lineWeight.value;
        if (d > 0 && t <= ranges.length * FIXED_DT) expect(weight).toBeLessThanOrEqual(previous);
        previous = weight;
        // Fill, fur and the ink they share are untouched.
        for (const fill of fills) {
          expect(fill.visible).toBe(true);
          expect(fill.material.uniforms.fade.value).toBe(1);
        }
        expect(r['actors'].get(v.id)!['wash'].lineWeight.value).toBe(1);
      }
      // No player to measure from (portrait, menu): the full line.
      r.sync([v], FIXED_DT, (t += FIXED_DT));
      expect(meshes(r, v.id).hulls.every((o) => o.visible && o.material.uniforms.fade.value === 1)).toBe(true);
    } finally {
      r.dispose();
    }
  });

  it('keeps the full line for the opening scene, where the camera is close but the player is up to 58 m away', async () => {
    const r = await cast(), me = view(1, { kind: 'player' });
    const v = view(4, { kind: 'shogun', boss: 'shogun', height: 2.5 });
    // Far corner of the trigger to the temple gate (gardenPlan.ts, opening).
    me.pos.x = 41;
    me.pos.z = 854;
    v.pos.z = 895;
    try {
      r.sync([v, me], FIXED_DT, FIXED_DT);
      for (const hull of meshes(r, v.id).hulls) {
        expect(hull.visible).toBe(true);
        expect(hull.material.uniforms.lineWeight.value).toBe(1);
      }
    } finally {
      r.dispose();
    }
  });

  it('holds the halo of a distant charge, then eases it out after a cancel', async () => {
    const r = await cast(), me = view(1, { kind: 'player' });
    const v = view(4, { kind: 'shogun', boss: 'shogun', height: 2.5 });
    me.pos.z = 120;
    let t = 0;
    const frame = () => {
      r.sync([v, me], FIXED_DT, (t += FIXED_DT));
      return meshes(r, v.id).hulls.map((o) => (o.visible ? (o.material.uniforms.lineWeight.value as number) : 0));
    };
    try {
      expect(frame()).toEqual([0, 0]);
      v.anim = 'chargeWindup';
      for (const charge of [0.1, 0.5, 1]) {
        v.charge = charge;
        for (const weight of frame()) expect(weight).toBeCloseTo(charge);
      }
      v.anim = 'idle';
      v.charge = 0;
      let last = 1;
      for (let i = 0; i < 12; i++) {
        const [costume, body] = frame();
        expect(costume).toBe(body);
        expect(last - costume).toBeLessThanOrEqual(FIXED_DT / 0.15 + 1e-6);
        last = costume;
      }
      expect(last).toBe(0);
    } finally {
      r.dispose();
    }
  });
});
