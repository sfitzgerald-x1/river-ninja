import { it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { Rig } from './pose';
import { gripL, gripR } from './heavy';
import { katanaBow, katanaWidth, katanaPointY, katanaPointZ } from './dimensions';
import { towerTime } from './towerEntrance';
import { InkCharacterRenderer } from './index';
import type { SnowContact } from './snowContacts';

let library: Library;
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  library = await loadLibrary();
});
afterAll(() => {
  library?.dispose();
  vi.restoreAllMocks();
});

const up = new T.Vector3(0, 1, 0);
const yaw = Math.atan2(-57.4, 18.1);
const guards = [new T.Vector3(91.2, 0, 849), new T.Vector3(86.6, 0, 845)];
function view(t: number, id = 3110): CharacterView & { towerEntranceS: number } {
  const lord = id === 3110;
  const u = lord ? T.MathUtils.clamp((t - 0.9) / 0.65, 0, 1) : 0;
  const run = u > 0 && u < 1;
  const p = guards[id - 3222];
  return {
    id, kind: 'ninja', ninjaClass: lord ? 'heavy' : undefined, guard: lord ? 'deflect' : undefined,
    towerEntranceS: t, height: lord ? 2.05 : 1.7, yaw,
    pos: { x: p?.x ?? 95.5 - 7.1 * u, y: 90.5, z: p?.z ?? 843.5 + 4.4 * u },
    vel: { x: run ? -7.1 / 0.65 : 0, y: 0, z: run ? 4.4 / 0.65 : 0 },
    anim: run ? 'run' : 'idle', animTime: t, animProgress: 0, comboIndex: 0, charge: 0,
    grounded: true, wallNormal: null, climbDir: null, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
  };
}
const pos = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);

it.each([30, 60, 144])('measures the full entrance at %i Hz', hz => {
  const r = new Rig(library, 'ninja', 'heavy');
  const p = r.parts;
  let grip = 0, drift = 0, floor = Infinity, body = Infinity, guard = Infinity, edge = 1;
  let low = Infinity, right = -Infinity, left = Infinity, forward = 0;
  const stamps: number[] = [], previous = new Map<number, T.Vector3>();
  const cuts: number[] = [];
  let trail = -Infinity, hold = Infinity, gather = Infinity;
  const feet = [p.footL, p.footR, p.bootL, p.bootR];
  let plant: T.Vector3[] | undefined;
  for (let i = 0; i <= 4 * hz; i++) {
    const t = i / hz, v = view(t);
    r.pose(v, 1 / hz);
    if (r.heavy!.stomp) stamps.push(t * r.heavy!.stomp);
    if (t >= 1.55) {
      plant ??= feet.map(pos);
      feet.forEach((f, j) => drift = Math.max(drift, pos(f).distanceTo(plant![j])));
    }
    const m = p.sword.matrixWorld;
    for (const [hand, z] of [[p.handL, gripL], [p.handR, gripR]] as const)
      grip = Math.max(grip, new T.Vector3(0, 0.074, 0).applyMatrix4(hand.matrixWorld)
        .distanceTo(new T.Vector3(0, 0, z).applyMatrix4(m)));
    const spine = new T.Line3(pos(p.hips), pos(p.hood));
    for (const sign of [1, -1]) {
      const tip = new T.Vector3(0, sign * katanaPointY, katanaPointZ).applyMatrix4(m);
      const last = previous.get(sign);
      if (t >= 1.1 && t <= 1.55) trail = Math.max(trail, tip.z);
      if (t >= 2.3 && t <= 3.2) hold = Math.min(hold, tip.x);
      if (last && last.x < 0 && tip.x >= 0 && tip.z > 1) cuts.push(t);
      if (last && last.x > 0 && tip.x <= 0 && t >= 3.2) gather = Math.min(gather, tip.y);
      if (t >= 1.85 && t <= 2.3) {
        low = Math.min(low, tip.y);
        left = Math.min(left, tip.x);
        right = Math.max(right, tip.x);
        forward = Math.max(forward, tip.z);
        if (last && t - 1 / hz >= 1.85)
          edge = Math.min(edge, tip.clone().sub(last).normalize().dot(up.clone().transformDirection(m)));
      }
      previous.set(sign, tip);
      // Sample both bows at and between the actual blade rings.
      for (let j = 0; j <= 36; j++) {
        const u = j / 36;
        const q = new T.Vector3(0, sign * katanaBow(u), 0.154 + 0.905 * u).applyMatrix4(m);
        const radius = 1.26 * (1.06 * katanaWidth(u) + 0.008);
        floor = Math.min(floor, q.y - radius);
        const d = spine.closestPointToPoint(q, true, new T.Vector3()).distanceTo(q);
        body = Math.min(body, d - radius);
        q.applyAxisAngle(up, yaw).add(v.pos);
        q.y = 0;
        for (const g of guards) guard = Math.min(guard, q.distanceTo(g) - radius);
      }
    }
  }
  r.dispose();
  expect(cuts).toHaveLength(2); // one forward crossing per bow
  expect(cuts.every(t => t > 1.85 && t < 2.3)).toBe(true);
  expect(trail).toBeLessThan(-0.65);
  expect(hold).toBeGreaterThan(1.6);
  expect(Number.isFinite(gather) && gather > 2.3).toBe(true);
  expect(stamps.map(Math.sign)).toEqual([-1, 1, -1]);
  expect(grip).toBeLessThan(0.005);
  expect(drift).toBeLessThan(0.001);
  expect(floor).toBeGreaterThan(0.1);
  expect(body).toBeGreaterThan(0.29);
  expect(guard).toBeGreaterThan(0.6);
  expect(edge).toBeGreaterThan(0.7);
  expect(low).toBeGreaterThan(1);
  expect(left).toBeLessThan(-1.7);
  expect(right).toBeGreaterThan(1.7);
  expect(forward).toBeGreaterThan(2);
});

it('publishes all three boot strikes once when only the tower clock advances', async () => {
  const renderer = new InkCharacterRenderer(), scene = new T.Scene();
  renderer.init(scene);
  const contacts = scene.userData.snowContacts as ReadonlyMap<number, readonly SnowContact[]>;
  const sides: number[] = [];
  try {
    await renderer.ready;
    // The garden holds sim.time, advances the shot at 60 Hz and redraws between ticks.
    for (let i = 0; i <= 222; i++) {
      const lord = view(0.3 + i / 60);
      renderer.sync([lord], 1 / 120, 12);
      for (const hit of contacts.get(lord.id) ?? []) {
        expect(hit.landing).toBe(false);
        sides.push(hit.side);
      }
      renderer.sync([lord], 1 / 120, 12);
      expect(contacts.size).toBe(0);
    }
    expect(sides).toEqual([-1, 1, -1]);
  } finally {
    renderer.dispose();
  }
});

it('ignores other actors, missing clocks and combat', () => {
  const v = view(2);
  for (const change of [{ id: 3111 }, { towerEntranceS: undefined }, { anim: 'attack' },
    { ninjaClass: 'archer' }, { id: 3222 }, { towerEntranceS: 4.1 }] as const)
    expect(towerTime({ ...v, ...change })).toBeUndefined();
});

it.each([30, 60, 144])('draws the two upper guards together at %i Hz', hz => {
  const rigs = guards.map(() => new Rig(library, 'ninja', 'blade'));
  let error = 0, floor = Infinity;
  for (let i = 0; i <= 4 * hz; i++) {
    const t = i / hz;
    const lengths = rigs.map((r, j) => {
      r.pose(view(t, 3222 + j), 1 / hz);
      const m = r.parts.sword.matrixWorld;
      const length = new T.Vector3().setFromMatrixColumn(m, 2).length();
      if (length) {
        const palm = new T.Vector3(0, 0.074, 0).applyMatrix4(r.parts.handR.matrixWorld);
        error = Math.max(error, palm.distanceTo(pos(r.parts.sword)));
        for (const y of [-0.122, 0.122])
          floor = Math.min(floor, new T.Vector3(0, y, 1.059).applyMatrix4(m).y);
      }
      return length;
    });
    expect(lengths[0]).toBeCloseTo(lengths[1]);
    if (t <= 2.3 || t >= 3.86) expect(lengths[0]).toBe(0);
    if (t > 2.3 && t <= 3.2) expect(lengths[0]).toBeGreaterThan(0);
  }
  rigs.forEach(r => r.dispose());
  expect(error).toBeLessThan(0.001);
  expect(floor).toBeGreaterThan(0.1);
});
