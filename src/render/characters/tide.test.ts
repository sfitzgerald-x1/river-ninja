import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkCharacterRenderer } from './index';
import { mirrorHeight } from './tide';
import type { TideView } from './tidePose';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => { vi.restoreAllMocks(); });

async function fitting() {
  const scene = new T.Scene();
  const chars = new InkCharacterRenderer();
  const events = new EventBus<GameEvents>();
  chars.init(scene);
  chars.attach(events);
  await chars.ready;
  const view: TideView = {
    id: 2251, kind: 'ninja', ninjaClass: 'sorceress', anim: 'levitate', ward: 'up',
    pos: { x: 30, y: 78, z: 738 }, vel: { x: 0, y: 0, z: 0 }, yaw: 2.36,
    animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: false,
    wallNormal: null, climbDir: null, height: 1.7, hp: 6, maxHp: 6,
    invulnerable: false, hitFlash: 0, awareness: 'alert', hidden: false, aim: null, targetId: 1,
  };
  let time = 0;
  function pose(overrides: Partial<TideView> = {}, steps = 1) {
    const v = { ...view, ...overrides } as CharacterView; // Until core includes both caster patterns.
    for (let i = 0; i < steps; i++) chars.sync([v], FIXED_DT, (time += FIXED_DT));
    return chars['actors'].get(view.id)!;
  }
  return { scene, chars, view, events, pose };
}

describe('Tide Mirror', () => {
  it('binds all three cloth edges to the same wash and outline, without a ninja scarf or sword pass', async () => {
    const { chars, scene, pose } = await fitting();
    try {
      const actor = pose();
      expect(actor.root.children).toHaveLength(2);
      expect(actor.scarf).toBeUndefined();
      expect(scene.userData.weaponTips.size).toBe(0);
      const robe = actor.rig.tide!.robe;
      const seams = robe.offsets.map(p => p.clone());
      for (const pass of actor['coats']) expect(pass.uniforms.pleat.value).toBe(robe.offsets);
      pose({}, 45);
      for (const end of [4, 64, 69]) expect(robe.offsets[end].distanceTo(seams[end])).toBeGreaterThan(.001);
    } finally { chars.dispose(); }
  });

  it('anchors a double-sided mirror and three separated lights in world space even while the ward is down', async () => {
    const { chars, scene, view, pose } = await fitting();
    try {
      for (const yaw of [0, 1.25, 3.13, -1.88]) {
        const { root, rig } = pose({ yaw, ward: 'down', wardLeft: 1.5 });
        root.updateMatrixWorld();
        const ward = rig.tide!.ward;
        expect(scene.userData.sorceressWards.get(view.id)).toBe(ward);
        const centre = new T.Vector3(0, mirrorHeight, .042).applyMatrix4(rig.parts.bow.matrixWorld).applyMatrix4(root.matrixWorld);
        expect(centre.distanceTo(ward.mirror)).toBeLessThan(.0001);
        expect(ward.centre.y).toBeCloseTo(view.pos.y + 1.1);
        expect(ward.lights).toHaveLength(3);
        for (const [i, light] of ward.lights.entries()) {
          expect(Math.abs(light.distanceTo(ward.centre) - ward.radius)).toBeLessThan(.015);
          expect(light.distanceTo(ward.lights[(i + 1) % 3])).toBeGreaterThan(.65);
        }
      }
    } finally { chars.dispose(); }
  });

  it('draws the reflection inward and mends the glass only as the ward clock expires', async () => {
    const { chars, pose } = await fitting();
    try {
      const actor = pose();
      const { glass, ward } = actor.rig.tide!;
      expect(actor['coats'][0].uniforms.tideGlass.value).toBe(glass);
      expect(glass.toArray()).toEqual([0, 0]);
      const rest = ward.mirror.y;
      const cast: Partial<TideView> = { castPhase: 'charge', castPattern: 'lights', castT: .9, ward: 'drawn' };
      pose(cast, 8);
      expect(glass.x).toBeCloseTo(8 * FIXED_DT / .32);
      expect(ward.mirror.y).toBeGreaterThan(rest + .45);
      pose({ ...cast, castT: .7 }, 12);
      expect(glass.toArray()).toEqual([1, 0]);
      pose({ ward: 'down', wardLeft: 3 });
      expect(glass.toArray()).toEqual([0, 1]);
      pose({ ward: 'down', wardLeft: 1.5 }, 20);
      expect(glass.y).toBeCloseTo(.5);
      pose({ ward: 'down', wardLeft: 0 });
      expect(glass.toArray()).toEqual([0, 0]);
      pose({ ward: 'down' });
      expect(glass.y).toBe(1);
      pose();
      expect(glass.toArray()).toEqual([0, 0]);
    } finally { chars.dispose(); }
  });

  it('keeps the high mirror above the head, dips and recovers without moving the hover point', async () => {
    const { chars, pose, view } = await fitting();
    try {
      const high: Partial<TideView> = {
        ward: 'drawn', castPattern: 'lights', castPhase: 'charge', castT: .98,
      };
      const actor = pose(high, 18);
      const { mirror, lights } = actor.rig.tide!.ward;
      const peak = mirror.clone();
      const head = new T.Vector3().setFromMatrixPosition(actor.rig.parts.hood.matrixWorld);
      expect(peak.y - view.pos.y).toBeGreaterThan(head.y * actor.root.scale.y + .46);
      for (const light of lights) expect(light.distanceTo(peak)).toBeGreaterThan(.5);
      const { hood, upperL, arrow, bottomString } = actor.rig.parts;
      const shoulderZ = upperL.matrixWorld.elements[14];
      const hit: Partial<TideView> = { ...high, castT: .78, anim: 'hurt' };
      pose({ ...hit, animProgress: .32 });
      const dip = mirror.y;
      expect(head.z - hood.matrixWorld.elements[14]).toBeGreaterThan(.1);
      expect(shoulderZ - upperL.matrixWorld.elements[14]).toBeGreaterThan(.06);
      expect(peak.y - dip).toBeGreaterThan(.26);
      expect(dip).toBeGreaterThan(view.pos.y + 1.5);
      expect(Math.hypot(mirror.x - peak.x, mirror.z - peak.z)).toBeGreaterThan(.35);
      for (const cuff of [arrow, bottomString]) expect(cuff.matrixWorld.elements[6]).toBeLessThan(-.2);
      pose({ ...hit, animProgress: .78 });
      for (const cuff of [arrow, bottomString]) expect(cuff.matrixWorld.elements[6]).toBeGreaterThan(.1);
      pose(high, 16);
      expect(Math.abs(mirror.y - peak.y)).toBeLessThan(.06);
      pose({ anim: 'stagger', animProgress: .35 }, 12);
      expect(mirror.y).toBeLessThan(dip - .36);
      expect(actor.root.position.toArray()).toEqual([view.pos.x, view.pos.y, view.pos.z]);
    } finally { chars.dispose(); }
  });

  it('separates an ordinary charge from the burst in the first third, then throws the wrists wide', async () => {
    const { chars, pose } = await fitting();
    try {
      const early: Partial<TideView> = { castPhase: 'charge', castT: .29 };
      const burst: Partial<TideView> = { ward: 'drawn', castPattern: 'burst' };
      const { root, rig } = pose(early);
      const { handL, handR, arrow } = rig.parts;
      // The skeleton lives outside the displayed group. Measure the signed
      // span along her own horizontal axis, in metres after costume scaling.
      const span = () => (handL.matrixWorld.elements[12] - handR.matrixWorld.elements[12]) * root.scale.x;
      expect(span()).toBeGreaterThan(.8);
      pose({ ...early, ...burst }, 14);
      expect(span()).toBeLessThan(-.12);
      pose({ ...burst, castPhase: 'release', castT: .32 }, 12);
      expect(span()).toBeGreaterThan(1.28);
      pose({ yaw: 3.02 });
      const lag = Math.abs(arrow.matrixWorld.elements[6]);
      expect(lag).toBeGreaterThan(.1);
      pose({ yaw: 3.02 }, 36);
      expect(Math.abs(arrow.matrixWorld.elements[6])).toBeLessThan(.02);
    } finally { chars.dispose(); }
  });

  it('peels into ink, reappears at the other end and dissolves on death', async () => {
    const { chars, pose, scene } = await fitting();
    try {
      const slip = (presence: number) => pose({ ward: 'down', wardLeft: 1, presence });
      const actor = slip(.24);
      const amount = actor['coats'][0].uniforms.presence;
      expect(amount.value).toBeGreaterThan(0);
      expect(amount.value).toBeLessThan(1);
      expect(slip(0).root.visible).toBe(false);
      expect(scene.userData.sorceressWards.size).toBe(0);
      expect(slip(.89).root.visible).toBe(true);
      expect(amount.value).toBeGreaterThan(.8);
      pose({ anim: 'dead', hp: 0, animTime: .4 });
      expect(actor.rig.tide!.lean).toBeGreaterThan(.4);
      expect(scene.userData.sorceressWards.size).toBe(0);
      expect(pose({ anim: 'dead', hp: 0, animTime: 1.35 }).root.visible).toBe(false);
    } finally { chars.dispose(); }
  });

  it('removes every stale socket on hiding, death, replacement and disposal', async () => {
    const { chars, scene, view, pose, events } = await fitting();
    const wards = scene.userData.sorceressWards;
    try {
      pose();
      expect(wards.has(view.id)).toBe(true);
      pose({ hidden: true });
      expect(wards.size).toBe(0);
      pose();
      pose({ hp: 0, anim: 'dead' });
      expect(wards.size).toBe(0);
      pose();
      events.emit('playerRespawn', { pos: view.pos });
      expect(wards.size).toBe(0);
      pose();
      pose({ ninjaClass: 'blade', ward: undefined });
      expect(wards.size).toBe(0);
      pose();
      chars.sync([], FIXED_DT, 2);
      expect(wards.size).toBe(0);
      pose();
    } finally { chars.dispose(); }
    expect(wards.size).toBe(0);
    expect(scene.userData.sorceressWards).toBeUndefined();
  });
});
