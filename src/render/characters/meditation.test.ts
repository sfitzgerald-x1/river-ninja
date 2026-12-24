import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { loadLibrary, type Library } from './library';
import { Rig } from './pose';
import { joints, model } from './model';
import { masterPointZ } from './dimensions';

let lib: Library;
const armour = model('shogun', 'shogun', true);
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  lib = await loadLibrary();
});
afterAll(() => {
  lib.dispose();
  armour.dispose();
  vi.restoreAllMocks();
});

const at = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
const forward = (o: T.Object3D) => new T.Vector3().setFromMatrixColumn(o.matrixWorld, 2).normalize();
const seal: CharacterView = {
  kind: 'shogun', boss: 'shogun', height: 2.5, radius: 0.45, id: 9901, pos: { x: 31, y: 80.03, z: 866 }, yaw: Math.PI,
  vel: { x: 0, y: 0, z: 0 }, anim: 'sit', animTime: 0, animProgress: 0, comboIndex: 0, grounded: true,
  charge: 0, wallNormal: null, climbDir: null, hp: 0, maxHp: 0, untargetable: true, invulnerable: false, hitFlash: 0,
  awareness: 'unaware', hidden: false, aim: null, targetId: null,
};

describe('Shogun on the garden seal', () => {
  it('breathes in place for an indefinite hold, lifting only on the two-second cue', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    const { hood, chest, bootL, bootR, handL, handR, shinL, shinR } = rig.parts;
    rig.pose(seal, FIXED_DT);
    const bowed = forward(hood);
    const left = at(handL), right = at(handR);
    expect(bowed.y).toBeLessThan(-0.55);
    expect(at(shinL).x).toBeGreaterThan(0.32);
    expect(at(shinR).x).toBeLessThan(-0.32);
    expect(at(bootL).x).toBeLessThan(at(bootR).x);
    const inhale = forward(chest);
    rig.pose({ ...seal, animTime: 1.3 }, FIXED_DT);
    expect(forward(chest).distanceTo(inhale)).toBeGreaterThan(0.006);
    rig.pose({ ...seal, animTime: 3600 }, FIXED_DT);
    expect(forward(hood).distanceTo(bowed)).toBeLessThan(1e-6);
    const feet = [at(bootL), at(bootR)];
    let y = bowed.y;
    for (let i = 1; i <= 120; i++) {
      const v = { ...seal, animTime: 3600 + i * FIXED_DT, animProgress: i / 120 };
      rig.pose(v, FIXED_DT);
      const gaze = forward(hood);
      expect(gaze.y).toBeGreaterThan(y);
      expect(gaze.y - y).toBeLessThan(0.012);
      y = gaze.y;
      expect(Math.abs(gaze.x)).toBeLessThan(1e-5);
      expect(at(handL).distanceTo(left)).toBeLessThan(0.015);
      expect(at(handR).distanceTo(right)).toBeLessThan(0.015);
      expect(at(bootL).distanceTo(feet[0])).toBeLessThan(1e-6);
      expect(at(bootR).distanceTo(feet[1])).toBeLessThan(1e-6);
    }
    expect(y).toBeCloseTo(0, 5);
    const eye = new T.Vector3(0, 0.235, 0.598).applyMatrix4(hood.matrixWorld);
    expect(eye.y).toBeCloseTo(1.15, 2);
    const direct = new Rig(lib, 'shogun', 'shogun', armour);
    direct.pose({ ...seal, animTime: 3602, animProgress: 1 }, 0);
    expect(at(direct.parts.hood).distanceTo(at(hood))).toBeLessThan(1e-6);
    direct.dispose();
    rig.dispose();
  });

  it('rests the skirt, boots and sheathed katana on the stone, clear of the folded legs', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    rig.pose(seal, FIXED_DT);
    const { position, swatch } = armour.attributes;
    const bounds = joints.map(() => new T.Box3());
    const p = new T.Vector3();
    for (let i = 0; i < position.count; i++) {
      const joint = swatch.getX(i);
      bounds[joint].expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(rig.matrices[joint]));
    }
    for (const name of ['hips', 'bootL', 'bootR', 'sash'] as const) {
      const box = bounds[joints.indexOf(name)];
      expect(box.min.y, name).toBeGreaterThan(-0.005);
      expect(box.min.y, name).toBeLessThan(0.02);
    }
    const sheath = bounds[joints.indexOf('sash')];
    for (const name of ['bootL', 'bootR', 'shinL', 'shinR'] as const)
      expect(bounds[joints.indexOf(name)].max.z).toBeLessThan(sheath.min.z);
    const tip = new T.Vector3(0, 0, masterPointZ).applyMatrix4(rig.parts.sword.matrixWorld);
    expect(sheath.containsPoint(tip)).toBe(true);
    rig.dispose();
  });

  it.each([30, 60, 144])('plants one armoured sole at a time through the gate and on each riser at %i Hz', (hz) => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    // The great stair is a stack of boxes, not the incline followed by the root.
    const run = 12.3 / 34, rise = 10 / 34;
    const floor = (z: number) => z < 900 ? 80 : 80 + rise * (1 + Math.floor((z - 900) / run));
    rig.groundSampler = (_x, z) => ({ y: floor(z), normal: { x: 0, y: 1, z: 0 } });
    const { position, swatch } = armour.attributes;
    const boots = ['bootL', 'bootR'].map(name => {
      const joint = joints.indexOf(name as 'bootL' | 'bootR');
      return Array.from({ length: position.count }, (_, i) => i).filter(i => swatch.getX(i) === joint);
    });
    const v: CharacterView = { ...seal, anim: 'idle', yaw: 0, stance: 'guard', pos: { x: 0, y: 80, z: 891 } };
    rig.pose(v, 1 / hz);
    const p = new T.Vector3();
    for (const stairs of [false, true]) {
      const speed = stairs ? 0.52 : 1.6;
      let previous: T.Vector3[] = [], drift = 0, clearance = Infinity, support = 0, swing = 0, landings = 0;
      let last = -1, zPlant = 0;
      for (let i = 0; i < (stairs ? 1.375 : 3.125) * hz; i++) {
        const z = (stairs ? 909.6 : 891) + speed * i / hz;
        v.anim = 'walk';
        v.animTime += 1 / hz;
        v.pos = { x: 0, y: stairs ? 80 + (z - 900) * rise / run : 80, z };
        v.vel = { x: 0, y: stairs ? speed * rise / run : 0, z: speed };
        rig.pose(v, 1 / hz);
        const feet = [rig.parts.footL, rig.parts.footR].map(o => at(o).add(v.pos));
        const gaps = boots.map(group => {
          let gap = Infinity;
          for (const k of group) {
            p.fromBufferAttribute(position, k).applyMatrix4(rig.matrices[swatch.getX(k)]).add(v.pos);
            gap = Math.min(gap, p.y - floor(p.z));
          }
          return gap;
        });
        clearance = Math.min(clearance, ...gaps);
        support = Math.max(support, Math.min(...gaps));
        if (i > 0) {
          const delta = feet.map((foot, j) => foot.distanceTo(previous[j]));
          drift = Math.max(drift, Math.min(...delta));
          swing = Math.max(swing, Math.max(...delta) * hz);
          const j = delta[0] < delta[1] ? 0 : 1;
          if (delta[1 - j] > 0.004 && j !== last) {
            if (landings > 1) expect(feet[j].z - zPlant).toBeCloseTo(stairs ? run : 1.0725, 3);
            zPlant = feet[j].z;
            last = j;
            landings++;
          }
        }
        previous = feet;
      }
      expect(clearance).toBeGreaterThan(-0.001);
      expect(support).toBeLessThan(0.01);
      expect(drift).toBeLessThan(0.001);
      expect(swing).toBeLessThan(6.5);
      expect(landings).toBe(stairs ? 3 : 6);
    }
    rig.dispose();
  });

  it.each([30, 60, 144])('keeps the displayed legs facing forward through the continuous gate-to-stair walk at %i Hz', hz => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    const run = 12.3 / 34, rise = 10 / 34;
    const floor = (z: number) => z < 900 ? 80 : 80 + rise * (1 + Math.floor((z - 900) / run));
    // PhysicsWorld.groundHeight samples a 1 cm radius; clearance below is
    // measured against the mesh edge, not the expanded physics query.
    rig.groundSampler = (_x, z) => ({ y: floor(z + 0.01), normal: { x: 0, y: 1, z: 0 } });
    const gates: CharacterView = { ...seal, anim: 'idle', yaw: 0, stance: 'guard', pos: { x: 0, y: 80, z: 893 } };
    rig.pose(gates, 1 / hz);
    const { position, swatch } = armour.attributes;
    const soles = (['L', 'R'] as const).map(side => {
      const boot = rig.parts[`boot${side}`], vertices: T.Vector3[] = [];
      for (let i = 0; i < position.count; i++) {
        if (swatch.getX(i) === joints.indexOf(`boot${side}`)) vertices.push(new T.Vector3().fromBufferAttribute(position, i));
      }
      return { side, boot, vertices, strikes: [0, 0, 0], rolls: [0, 0, 0], raised: false, rolled: false };
    });
    const point = new T.Vector3();
    let worst = 0, splay = Infinity, bend = Infinity, clearance = Infinity, support = 0;
    const planted = new Set<number>();
    for (let frame = 0; frame < 5.5 * hz; frame++) {
      const t = frame / hz, stair = t >= 4.375;
      const z = stair ? 900 + (t - 4.375) * 0.52 : 893 + t * 1.6;
      const pos = { x: 0, y: 80 + Math.max(0, z - 900) * rise / run, z };
      const vel = { x: 0, y: stair ? 0.52 * rise / run : 0, z: stair ? 0.52 : 1.6 };
      rig.pose({ ...gates, anim: 'walk', animTime: t, pos, vel }, 1 / hz);
      let nearest = Infinity;
      for (const sole of soles) {
        const { side, boot, vertices } = sole;
        // The boot loft runs along (.86 Y, -.51 Z), not the ankle's local Z.
        // Measure the final costume matrices: reach fitting runs AFTER leg IK.
        const axis = point.set(0, 0.86, -0.51).transformDirection(boot.matrixWorld);
        worst = Math.max(worst, Math.acos(axis.z));
        splay = Math.min(splay, axis.x * (side === 'L' ? 1 : -1));
        const hip = at(rig.parts[`thigh${side}`]), knee = at(rig.parts[`shin${side}`]), ankle = at(boot);
        bend = Math.min(bend, knee.z - hip.z - (ankle.z - hip.z) * (knee.y - hip.y) / (ankle.y - hip.y));
        const toeUp = axis.y;
        let gap = Infinity;
        for (const vertex of vertices) {
          point.copy(vertex).applyMatrix4(boot.matrixWorld).add(pos);
          gap = Math.min(gap, point.y - floor(point.z));
        }
        if (gap > 0.05) {
          sole.raised = true;
          sole.rolled = false;
        }
        // Count where the boot arrives, not where the pelvis is: the
        // first heel reaches the step before the root starts to climb.
        const tread = Math.round((floor(ankle.z + z) - 80) / rise);
        // Toe still on stone with the heel at least 8 degrees above it,
        // not just a pointed foot after the whole boot has left the floor.
        if (gap < 0.012 && toeUp < -0.14 && !sole.rolled) {
          sole.rolls[tread]++;
          sole.rolled = true;
        }
        if (gap < 0.02 && sole.raised) {
          if (toeUp > 0.025) sole.strikes[tread]++;
          sole.raised = false;
        }
        if (gap < 0.01) planted.add(tread);
        nearest = Math.min(nearest, gap);
      }
      clearance = Math.min(clearance, nearest);
      support = Math.max(support, nearest);
    }
    rig.dispose();
    expect(worst).toBeLessThan(Math.PI / 6);
    expect(bend).toBeGreaterThan(0);
    expect(splay).toBeGreaterThan(0.05);
    expect(clearance).toBeGreaterThan(-0.001);
    expect(support).toBeLessThan(0.01);
    expect([...planted]).toEqual([0, 1, 2]);
    for (const sole of soles) {
      expect(sole.strikes[0]).toBeGreaterThanOrEqual(2);
      expect(sole.rolls[0]).toBeGreaterThanOrEqual(2);
    }
    expect(soles[0].rolls[1] + soles[1].rolls[1]).toBe(1);
    for (const tread of [1, 2]) expect(soles[0].strikes[tread] + soles[1].strikes[tread]).toBe(1);
  });

  it('dissolves seated, then arrives standing on the first visible frame, even if zero presence was skipped', () => {
    const rig = new Rig(lib, 'shogun', 'shogun', armour);
    const { hood, hips, sword, bootL, bootR } = rig.parts;
    for (const presence of [1, 0.6, 0.01]) {
      rig.pose({ ...seal, animTime: 3.6 - presence * 0.6, animProgress: 1, presence }, FIXED_DT);
      expect(forward(hood).z).toBeCloseTo(1, 5);
      expect(at(hips).y).toBeLessThan(0.4);
      expect(at(sword).y).toBeLessThan(0.1);
    }
    const gate: CharacterView = {
      ...seal, anim: 'idle', stance: 'guard', pos: { x: 0, y: 80, z: 891 }, yaw: 0, presence: 0.04,
    };
    rig.pose(gate, FIXED_DT);
    expect(rig.drawn).toBe(true);
    expect(at(hips).y).toBeGreaterThan(0.9);
    // A camera cut can miss the entire seat. The boots and weapon must
    // land in the same guard as a brand-new actor at the gate.
    const fresh = new Rig(lib, 'shogun', 'shogun', armour);
    fresh.pose(gate, FIXED_DT);
    for (const name of ['hood', 'hips', 'sword', 'sash', 'bootL', 'bootR'] as const)
      expect(at(rig.parts[name]).distanceTo(at(fresh.parts[name])), name).toBeLessThan(0.01);
    expect(at(sword).y).toBeGreaterThan(0.8);
    for (const foot of [bootL, bootR]) {
      expect(Math.abs(at(foot).x)).toBeGreaterThan(0.08);
      expect(Math.abs(at(foot).z)).toBeLessThan(0.5);
    }
    const start = at(bootL);
    let stride = 0;
    for (let i = 1; i <= 60; i++) {
      const step: CharacterView = {
        ...gate, anim: 'walk', animTime: i / 60, pos: { ...gate.pos, z: gate.pos.z + i / 30 },
        vel: { x: 0, y: 0, z: 2 }, presence: 1,
      };
      rig.pose(step, FIXED_DT);
      fresh.pose(step, FIXED_DT);
      stride = Math.max(stride, start.distanceTo(at(bootL)));
      // The cuirass dips with each stride. Compare with the normal walk,
      // not a fixed standing height, to catch any residual seated blend.
      for (const name of ['hips', 'bootL', 'bootR', 'sword'] as const)
        expect(at(rig.parts[name]).distanceTo(at(fresh.parts[name])), name).toBeLessThan(0.01);
    }
    fresh.dispose();
    expect(stride).toBeGreaterThan(0.16);
    rig.dispose();
  });
});
