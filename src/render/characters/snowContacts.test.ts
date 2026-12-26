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
  it.each([
    { name: 'a fall after a jump', start: 4, air: [4.6, 5.5, 4.8, 3.2], end: 3, drop: 2.5 },
    { name: 'a step down', start: 3.2, air: [3.12, 3.05], end: 3, drop: 0.2 },
    { name: 'appearing above the ground', start: undefined, air: [4], end: 3, drop: 0 },
  ])('reports the drop on both knight boots for $name', async ({ start, air, end, drop }) => {
    const { renderer, contacts } = await study();
    const v = walker(1, { ninjaClass: 'heavy', guard: 'deflect', height: 2.05, anim: 'idle', vel: { x: 0, y: 0, z: 0 } });
    const step = (y: number, grounded: boolean) => {
      v.pos.y = y;
      v.grounded = grounded;
      v.animTime += FIXED_DT;
      renderer.sync([v], FIXED_DT, v.animTime);
    };
    try {
      if (start !== undefined) step(start, true);
      for (const y of air) {
        step(y, false);
        expect(contacts.size).toBe(0);
      }
      step(end, true);
      const boots = contacts.get(v.id)!;
      expect(boots).toHaveLength(2);
      for (const hit of boots) {
        expect(hit.landing).toBe(true);
        expect(hit.drop).toBeCloseTo(drop, 6);
      }
      step(end, true);
      expect(contacts.size).toBe(0);
    } finally {
      renderer.dispose();
    }
  });

  it.each([30, 60, 144])('reports the knight stomp on contact, not the next lift, at %i Hz', async (hz) => {
    const { renderer, contacts } = await study();
    const cases = [[3.6, 0, 2.73], [1.2, 0, 1.5], [2, 0.45, 1.5], [0, 1.5, 1.5]];
    for (const [id, [speed, spin, cadence]] of cases.entries()) {
      const v = walker(id + 1, { ninjaClass: 'heavy', guard: 'deflect', height: 2.05 });
      const hits: { t: number; side: number; z: number }[] = [];
      const hips: number[] = [];
      let lift = 0;
      for (let i = 0; i <= 4 * hz; ++i) {
        const t = i / hz;
        v.yaw = spin * t;
        const heading = v.yaw + (spin ? Math.PI / 2 : 0);
        v.pos.x += (v.vel.x = speed * Math.sin(heading)) / hz;
        v.pos.z += (v.vel.z = speed * Math.cos(heading)) / hz;
        v.animTime = t;
        renderer.sync([v], 1 / hz, t);
        if (t < 1) continue;
        const rig = renderer['actors'].get(v.id)!.rig;
        hips.push(rig.parts.hips.matrixWorld.elements[12]);
        for (const foot of [rig.parts.footL, rig.parts.footR]) lift = Math.max(lift, foot.matrixWorld.elements[13]);
        for (const hit of contacts.get(v.id) ?? []) {
          const foot = hit.side === -1 ? rig.parts.footL : rig.parts.footR;
          expect(foot.matrixWorld.elements[13]).toBeLessThan(0.025);
          if (!spin) expect(Math.abs(hit.yaw)).toBeLessThan(4 * Math.PI / 180);
          const previous = hits.at(-1);
          if (previous) {
            expect(hit.side).not.toBe(previous.side);
            if (speed === 3.6) expect(hit.z - previous.z).toBeCloseTo(1.32, 1);
          }
          hits.push({ t, side: hit.side, z: hit.z });
        }
      }
      expect(hits.length).toBeGreaterThan(3);
      expect(Math.abs((hits.length - 1) / (hits.at(-1)!.t - hits[0].t) - cadence)).toBeLessThan(0.11);
      expect(Math.max(...hips) - Math.min(...hips)).toBeLessThan(0.03);
      expect(lift).toBeGreaterThan(0.23);
    }
    renderer.dispose();
  });

  it.each([75, 87])('finishes the last knight stomp after braking on frame %i and never stamps across the lip of a ledge', async (stop) => {
    const { renderer, contacts } = await study();
    const cast = [1, 2].map(id => walker(id, { ninjaClass: 'heavy', guard: 'deflect', height: 2.05,
      pos: { x: id === 1 ? -2 : 0, y: 0, z: 0 }, yaw: 0, vel: { x: 0, y: 0, z: 0 } }));
    renderer.setGroundSampler(x => ({ y: x < 0.1 ? 0 : -0.85, normal: { x: 0, y: 1, z: 0 } }));
    let last = 0, supported = 0;
    for (let i = 0; i < 180; i++) {
      for (const v of cast) {
        v.animTime = i / 60;
        v.anim = i < 5 || (v.id === 1 && i >= stop) ? 'idle' : 'walk';
        v.pos.z += (v.vel.z = v.anim === 'walk' ? 3.6 : 0) / 60;
      }
      renderer.sync(cast, FIXED_DT, i / 60);
      for (const hit of contacts.get(2) ?? []) {
        expect(hit.x).toBeLessThan(0.1);
        supported++;
      }
      if (i >= stop) last += contacts.get(1)?.length ?? 0;
    }
    expect(last).toBe(1);
    expect(supported).toBeGreaterThanOrEqual(3);
    renderer.dispose();
  });

  it('keeps the knight print on the supported toe when the heel overhangs a tread', async () => {
    const { renderer, contacts } = await study();
    const v = walker(1, { ninjaClass: 'heavy', guard: 'deflect', height: 2.05,
      pos: { x: 0, y: 0, z: 0 }, yaw: 0, vel: { x: 0, y: 0, z: 3.6 } });
    const floor = (x: number, z: number) => Math.abs(x) > 0.08 && z < 1.575 ? -0.85 : 0;
    renderer.setGroundSampler((x, z) => ({ y: floor(x, z), normal: { x: 0, y: 1, z: 0 } }));
    let hits = 0;
    for (let i = 0; i <= 14; i++) {
      v.animTime = i / 60;
      v.pos.z += 0.06;
      renderer.sync([v], FIXED_DT, v.animTime);
      for (const hit of contacts.get(1) ?? []) {
        expect(floor(hit.x, hit.z)).toBe(0);
        hits++;
      }
    }
    expect(hits).toBe(1);
    renderer.dispose();
  });

  it('samples alternating drawn soles including the lieutenant; no idle, wisp or airborne prints', async () => {
    const { renderer, contacts } = await study();
    const cast = [
      walker(1, { kind: 'player', anim: 'sprint', vel: { x: 7.2, y: 0, z: 9.6 } }),
      walker(2, { ninjaClass: 'blade' }),
      walker(3, { ninjaClass: 'heavy', height: 2.05, guard: 'heavy' }),
      walker(4, { ninjaClass: 'berserker', height: 2.1 }),
      walker(5, { kind: 'shogun', boss: 'banditKing', height: 2.6 }),
      walker(6, { ninjaClass: 'lieutenant', height: 1.9, guard: 'deflect' }),
      walker(7, { ninjaClass: 'wisp' }),
      walker(8, { ninjaClass: 'blade', grounded: false }),
      walker(9, { anim: 'idle', vel: { x: 0, y: 0, z: 0 } }),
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
          expect(id).toBeLessThan(7);
          expect(records).toHaveLength(1);
          const actor = renderer['actors'].get(id)!;
          const q = records[0];
          expect(q.landing).toBe(false);
          expect(q.drop).toBe(0);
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
      for (const id of [1, 2, 3, 4, 5, 6]) expect(counts.get(id) ?? 0, `actor ${id}`).toBeGreaterThanOrEqual(2);
    } finally {
      renderer.dispose();
    }
  });

  it.each([2.2, 0.9])('plants each sneaking toe once at %f m/s and stops silently', async (speed) => {
    const { renderer, contacts } = await study();
    const v = walker(1, { kind: 'player', anim: 'sneak', height: 1.1, vel: { x: 0, y: 0, z: speed }, yaw: 0 });
    const at: number[] = [], sides: number[] = [], heights: number[] = [];
    const prev = [new T.Vector3(), new T.Vector3()];
    const toe = new T.Vector3();
    let drift = 0, held = 0;
    const go = (frames: number, from: number) => {
      for (let f = from + 1; f <= from + frames; f++) {
        v.animTime = f * FIXED_DT;
        v.pos.z += v.vel.z * FIXED_DT;
        renderer.sync([v], FIXED_DT, f * FIXED_DT);
        const actor = renderer['actors'].get(1)!;
        const { footL, footR } = actor.rig.parts;
        for (const [i, foot] of [footL, footR].entries()) {
          toe.setFromMatrixPosition(foot.matrixWorld).applyQuaternion(actor.root.quaternion);
          toe.x += actor.root.position.x;
          toe.z += actor.root.position.z;
          if (f > 60 && v.anim === 'sneak' && toe.y < 0.023 && prev[i].y < 0.023) {
            held++;
            drift = Math.max(drift, Math.hypot(toe.x - prev[i].x, toe.z - prev[i].z));
          }
          prev[i].copy(toe);
        }
        const q = contacts.get(1)?.[0];
        if (!q) continue;
        at.push(f * FIXED_DT);
        sides.push(q.side);
        heights.push((q.side < 0 ? footL : footR).matrixWorld.elements[13]);
      }
    };
    try {
      go(360, 0);
      const t = at.filter((s) => s > 1), gaps = t.slice(1).map((s, i) => s - t[i]);
      expect(held).toBeGreaterThan(250);
      expect(drift).toBeLessThan(0.001);
      expect(gaps.length).toBeGreaterThan(speed > 2 ? 9 : 4);
      expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.5);
      for (let i = 1; i < sides.length; i++) expect(sides[i]).toBe(-sides[i - 1]);
      for (const h of heights.slice(-gaps.length)) expect(h).toBeLessThan(0.023);
      const n = at.length;
      v.anim = 'crouch';
      v.vel.z = 0;
      go(60, 360);
      expect(at).toHaveLength(n);
    } finally {
      renderer.dispose();
    }
  });

  it('publishes lieutenant landings beside live cleaver tips and clears both on respawn', async () => {
    const { renderer, scene, contacts, events } = await study();
    const tips = scene.userData.cleaverTips;
    const lieutenant = walker(1, { ninjaClass: 'lieutenant', height: 1.9, anim: 'idle', vel: { x: 0, y: 0, z: 0 } });
    const brute = walker(2, { ninjaClass: 'berserker', anim: 'windup', telegraph: 'rush', animProgress: 0.6 });
    try {
      renderer.sync([{ ...lieutenant, grounded: false }, brute], FIXED_DT, FIXED_DT);
      renderer.sync([lieutenant, brute], FIXED_DT, 2 * FIXED_DT);
      expect(contacts.get(1)?.some((q) => q.landing)).toBe(true);
      expect(tips.get(2).time).toBe(2 * FIXED_DT);
      events.emit('playerRespawn', { pos: lieutenant.pos });
      expect(contacts.size).toBe(0);
      expect(tips.size).toBe(0);
      renderer.sync([lieutenant], FIXED_DT, 3 * FIXED_DT);
      expect(contacts.size).toBe(0);
    } finally {
      renderer.dispose();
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
      v.pos.y += 4;
      land();
      v.pos.y -= 4;
      events.emit('playerRespawn', { pos: v.pos });
      expect(contacts.size).toBe(0);
      land();
      expect(contacts.get(1)?.[0].drop).toBe(0);
      renderer.sync([], FIXED_DT, t += FIXED_DT);
      expect(contacts.size).toBe(0);
    } finally {
      renderer.dispose();
    }
    expect(scene.userData.snowContacts).toBeUndefined();
  });
});
