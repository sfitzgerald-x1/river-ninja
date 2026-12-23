import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkCharacterRenderer } from './index';
import type { SnowContact } from './snowContacts';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

function walker(id: number, overrides: Partial<CharacterView>): CharacterView {
  return {
    id, kind: 'ninja', pos: { x: 3 * id, y: 3, z: 8 }, vel: { x: 1.2, y: 0, z: 1.6 }, yaw: Math.atan2(3, 4),
    anim: 'walk', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true,
    wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: null, ...overrides,
  };
}

async function study() {
  const renderer = new InkCharacterRenderer();
  const scene = new T.Scene();
  const events = new EventBus<GameEvents>();
  renderer.init(scene);
  renderer.attach(events);
  await renderer.ready;
  const contacts = scene.userData.snowContacts as Map<number, readonly SnowContact[]>;
  return { renderer, scene, events, contacts };
}

describe('snow contacts read after sync', () => {
  it('samples alternating drawn soles, including the three heavy rigs; no idle, wisp or airborne prints', async () => {
    const { renderer, contacts } = await study();
    const cast = [
      walker(1, { kind: 'player', anim: 'sprint', vel: { x: 7.2, y: 0, z: 9.6 } }),
      walker(2, { ninjaClass: 'blade' }),
      walker(3, { ninjaClass: 'heavy', height: 2.05, guard: 'heavy' }),
      walker(4, { ninjaClass: 'berserker', height: 2.1 }),
      walker(5, { kind: 'shogun', boss: 'banditKing', height: 2.6 }),
      walker(6, { ninjaClass: 'wisp' }),
      walker(7, { ninjaClass: 'sorcerer', grounded: false, anim: 'levitate' }),
      walker(8, { anim: 'idle', vel: { x: 0, y: 0, z: 0 } }),
    ];
    const counts = new Map<number, number>();
    const last = new Map<number, number>();
    try {
      for (let frame = 1; frame <= 144; frame++) {
        for (const v of cast) {
          v.animTime = frame * FIXED_DT;
          v.pos.x += v.vel.x * FIXED_DT;
          v.pos.z += v.vel.z * FIXED_DT;
        }
        renderer.sync(cast, FIXED_DT, frame * FIXED_DT);
        for (const [id, records] of contacts) {
          expect(id).toBeLessThan(6);
          expect(records).toHaveLength(1);
          const actor = renderer['actors'].get(id)!;
          const q = records[0];
          expect(q.landing).toBe(false);
          expect(q.side).not.toBe(last.get(id));
          last.set(id, q.side);
          const ball = q.side === -1 ? actor.rig.parts.footL : actor.rig.parts.footR;
          const world = (part: T.Object3D) => new T.Vector3().setFromMatrixPosition(part.matrixWorld)
            .applyQuaternion(actor.root.quaternion).add(actor.root.position);
          const toe = world(ball), ankle = world(ball.parent!);
          expect(q.yaw).toBeCloseTo(Math.atan2(toe.x - ankle.x, toe.z - ankle.z), 5);
          toe.lerp(ankle, 0.39);
          expect(q.x).toBeCloseTo(toe.x, 5);
          expect(q.z).toBeCloseTo(toe.z, 5);
          counts.set(id, 1 + (counts.get(id) ?? 0));
        }
      }
      for (const id of [1, 2, 3, 4, 5]) expect(counts.get(id) ?? 0, `actor ${id}`).toBeGreaterThanOrEqual(2);
    } finally {
      renderer.dispose();
    }
  });
  it('disables publication for the tracks=0 comparison', async () => {
    vi.stubGlobal('location', { search: '?tracks=0' });
    try {
      const { renderer, scene } = await study();
      try {
        renderer.sync([walker(1, {})], FIXED_DT, FIXED_DT);
        expect(scene.userData.snowContacts).toBeUndefined();
        expect(renderer['actors'].get(1)?.plants).toBeUndefined();
      } finally {
        renderer.dispose();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('consumes landings once and clears on pause, despawn, respawn and disposal', async () => {
    const { renderer, scene, contacts, events } = await study();
    const v = walker(1, { kind: 'player', anim: 'idle', vel: { x: 0, y: 0, z: 0 } });
    let t = 0;
    const step = (grounded: boolean) => renderer.sync([{ ...v, grounded }], FIXED_DT, t += FIXED_DT);
    const land = () => {
      step(false);
      expect(contacts.size).toBe(0);
      step(true);
      expect(contacts.get(1)?.some((q) => q.landing)).toBe(true);
    };
    try {
      step(true);
      expect(contacts.size).toBe(0);
      land();
      renderer.sync([v], 0, t);
      expect(contacts.size).toBe(0);
      step(true);
      expect(contacts.size).toBe(0);
      land();
      events.emit('playerRespawn', { pos: v.pos });
      expect(contacts.size).toBe(0);
      land();
      renderer.sync([], FIXED_DT, t += FIXED_DT);
      expect(contacts.size).toBe(0);
    } finally {
      renderer.dispose();
    }
    expect(scene.userData.snowContacts).toBeUndefined();
  });
});
