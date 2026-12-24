import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type CharacterView, type GameEvents, type ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkCharacterRenderer } from './index';
import { joints, model } from './model';
import { fanRadius, fanSocket, fanSpread } from './peony';
import { drapePoints, PeonyCloth, plume, tails } from './peonyCloth';
import type { PeonyWard } from './peonyPose';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => {
  vi.restoreAllMocks();
});

const gatekeeper = (): CharacterView => ({
  id: 412,
  kind: 'ninja',
  ninjaClass: 'sorceress',
  pos: { x: 14, y: 31, z: -52 },
  vel: { x: 0, y: 0, z: 0 },
  yaw: 0,
  anim: 'levitate',
  animTime: 0,
  animProgress: 0,
  comboIndex: 0,
  charge: 0,
  grounded: false,
  wallNormal: null,
  climbDir: null,
  height: 1.7,
  hp: 6,
  maxHp: 6,
  invulnerable: false,
  hitFlash: 0,
  awareness: 'alert',
  hidden: false,
  aim: null,
  targetId: 1,
  ward: 'up',
});

async function balcony() {
  const scene = new T.Scene();
  const chars = new InkCharacterRenderer();
  const events = new EventBus<GameEvents>();
  chars.init(scene);
  chars.attach(events);
  await chars.ready;
  const view = gatekeeper();
  let time = 0;
  const wards = scene.userData.sorceressWards as Map<number, PeonyWard>;
  /** Hold `overrides` for a number of fixed steps. */
  function pose(overrides: Partial<CharacterView> = {}, steps = 1, dt = FIXED_DT) {
    const v = { ...view, ...overrides };
    for (let i = 0; i < steps; i++) chars.sync([v], dt, (time += dt));
    return chars['actors'].get(view.id)!;
  }
  /** A whole phase, with its progress running from 0 to 1. */
  function phase(overrides: Partial<CharacterView>, seconds: number, each?: (t: number) => void) {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i <= n; i++) {
      pose({ ...overrides, castT: i / n, animProgress: i / n, animTime: i * FIXED_DT });
      each?.(i / n);
    }
    return chars['actors'].get(view.id)!;
  }
  return { scene, chars, events, view, wards, pose, phase };
}
type Stage = Awaited<ReturnType<typeof balcony>>;
async function staged(run: (s: Stage) => void) {
  const stage = await balcony();
  try {
    run(stage);
  } finally {
    stage.chars.dispose();
  }
}
const place = (o: T.Object3D) => new T.Vector3().setFromMatrixPosition(o.matrixWorld);
const lights: Partial<CharacterView> = { castPattern: 'lights', castPhase: 'charge' };
const thrown: Partial<CharacterView> = { anim: 'cast', castPattern: 'lights', castPhase: 'release', ward: 'drawn' };
const burst: Partial<CharacterView> = { castPattern: 'burst', castPhase: 'charge', ward: 'drawn' };

describe('Peony Fan costume', () => {
  it('is one indexed, fully clothed mesh with sound attributes', () => {
    const g = model('ninja', 'sorceress');
    const { position, normal, swatch, weave } = g.attributes;
    const triangles = g.index!.count / 3;
    expect(triangles).toBeGreaterThan(8000);
    expect(triangles).toBeLessThan(18000);
    for (const a of [position, normal, swatch, weave]) {
      expect(a.count).toBe(position.count);
      expect(Array.from(a.array).every(Number.isFinite)).toBe(true);
    }
    const worn = new Set<number>();
    for (let i = 0; i < swatch.count; i++) worn.add(swatch.getX(i));
    for (const j of ['hood', 'neck', 'chest', 'hips', 'upperR', 'upperL', 'armR', 'armL', 'sword', 'offhand', 'thighR', 'thighL', 'shinR', 'shinL', 'bootR', 'bootL', 'bow', 'topString'] as const)
      expect(worn.has(joints.indexOf(j)), j).toBe(true);
    g.dispose();
  });

  it('keeps her pigments to herself', () => {
    const own = model('ninja', 'sorceress');
    const dyes = (g: T.BufferGeometry) => {
      const out = new Set<number>();
      for (let i = 0; i < g.attributes.swatch.count; i++) out.add(g.attributes.swatch.getY(i));
      return out;
    };
    const mine = dyes(own);
    for (const k of mine) expect(k).toBeGreaterThanOrEqual(100);
    for (const g of [model('player'), model('shogun', 'shogun', true), model('ninja', 'blade'), model('ninja', 'sorcerer'), model('ninja', 'wanderer')]) {
      for (const k of dyes(g)) expect(mine.has(k)).toBe(false);
      g.dispose();
    }
    own.dispose();
  });

  it('sews only loose cloth to the strands, inside the uniform', () => {
    const g = model('ninja', 'sorceress');
    const { weave, swatch } = g.attributes;
    const loose = new Set(['topString', 'hood', 'bottomString', 'arrow'].map((j) => joints.indexOf(j as (typeof joints)[number])));
    let bound = 0;
    for (let i = 0; i < weave.count; i++) {
      const w = weave.getW(i);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(4);
      if (!w) continue;
      bound++;
      expect(loose.has(swatch.getX(i))).toBe(true);
      expect(Math.max(weave.getX(i), weave.getY(i)) + 4).toBeLessThan(drapePoints);
    }
    expect(bound).toBeGreaterThan(1000);
    g.dispose();
  });

  it('opens the fan 140 degrees and sweeps the plume away from it', () => {
    const g = model('ninja', 'sorceress');
    const { position, swatch } = g.attributes;
    const p = new T.Vector3();
    let left = 0,
      right = 0,
      reach = 0,
      plumeOut = 0;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      const j = joints[swatch.getX(i)];
      if (j === 'bow' && p.y > 0.05) {
        const a = Math.atan2(p.x, p.y);
        left = Math.min(left, a);
        right = Math.max(right, a);
        reach = Math.max(reach, Math.hypot(p.x, p.y));
      }
      if (j === 'hood') plumeOut = Math.min(plumeOut, p.x);
    }
    expect((2 * fanSpread * 180) / Math.PI).toBeCloseTo(139.6, 0);
    expect(left).toBeLessThan(-1.1);
    expect(right).toBeGreaterThan(1.1);
    expect(reach).toBeGreaterThan(0.43);
    expect(reach).toBeLessThan(0.51);
    expect(plumeOut).toBeLessThan(-0.8);
    g.dispose();
  });
});

describe('Peony Fan renderer', () => {
  it('draws twice, sharing the cloth, with no skin, scarf or weapon trail', () =>
    staged(({ scene, pose }) => {
      const actor = pose();
      const [fill, line] = actor.root.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
      expect(actor.root.children).toHaveLength(2);
      expect(fill.geometry).toBe(line.geometry);
      expect(actor.scarf).toBeUndefined();
      expect(actor.weapon).toBeUndefined();
      expect(scene.userData.weaponTips.size).toBe(0);
      for (const { material } of [fill, line]) {
        expect(material.defines.PEONY).toBe(1);
        expect(material.uniforms.drape.value).toBe(actor.rig.peony!.cloth.offsets);
      }
    }));

  it('publishes the socket and three clear lights from the real fan at every yaw', () =>
    staged(({ view, wards, pose, phase }) => {
      for (const yaw of [0, 1.3, 3.1, -1.9]) {
        const { root, rig } = phase({ ...lights, yaw }, 1.2);
        root.updateMatrixWorld(true);
        const ward = wards.get(view.id)!;
        const world = rig.parts.bow.matrixWorld.clone().premultiply(root.matrixWorld);
        expect(new T.Vector3(0, fanSocket, 0).applyMatrix4(world).distanceTo(ward.mirror)).toBeLessThan(1e-4);
        expect(ward.centre.distanceTo(new T.Vector3(view.pos.x, view.pos.y + 1.1, view.pos.z))).toBeLessThan(1e-6);
        expect(ward.radius).toBe(1.25);
        const pivot = place(rig.parts.bow).applyMatrix4(root.matrixWorld);
        const face = place(rig.parts.hood).applyMatrix4(root.matrixWorld);
        for (const [i, light] of ward.lights.entries()) {
          expect(light.distanceTo(pivot)).toBeGreaterThan(fanRadius + 0.05);
          expect(light.distanceTo(face)).toBeGreaterThan(0.45);
          for (let j = 0; j < i; j++) expect(light.distanceTo(ward.lights[j])).toBeGreaterThan(0.5);
        }
        // Launch order runs outward from her head.
        expect(ward.lights[0].distanceTo(face)).toBeLessThan(ward.lights[2].distanceTo(face));
        pose({ yaw }, 90);
      }
    }));

  it('holds the fan in the solved left hand through every state', () =>
    staged(({ pose }) => {
      const states: Partial<CharacterView>[] = [
        { grounded: true, anim: 'idle' },
        {},
        { ...lights, castT: 0.9 },
        { ...thrown, castT: 0.3 },
        { ...burst, castT: 0.9 },
        { ...burst, castPhase: 'release', castT: 0.4 },
        { vel: { x: 0, y: -8, z: 0 } },
        { anim: 'hurt', animProgress: 0.3 },
        { anim: 'stagger', animProgress: 0.4 },
      ];
      for (const state of states) {
        const { rig } = pose(state, 20);
        const fist = place(rig.parts.offhand);
        // The drawn hand is lifted with the body; compare lengths, not heights.
        expect(place(rig.parts.bow).distanceTo(fist)).toBeCloseTo(0.055, 4);
        const forearm = place(rig.parts.armL).distanceTo(fist);
        expect(forearm).toBeGreaterThan(0.29);
        expect(forearm).toBeLessThan(0.34);
        for (const m of rig.matrices) expect(m.elements.every(Number.isFinite)).toBe(true);
      }
    }));

  it('lifts the fan over the charge and snaps the wrist three times without lowering it', () =>
    staged(({ view, wards, pose, phase }) => {
      pose({}, 30);
      const ward = wards.get(view.id)!;
      const rest = ward.mirror.y;
      const { rig } = phase(lights, 1.2);
      const hand = place(rig.parts.offhand),
        brow = place(rig.parts.hood);
      expect(ward.mirror.y).toBeGreaterThan(rest + 0.35);
      expect(Math.abs(hand.y - brow.y)).toBeLessThan(0.22);
      expect(hand.x).toBeGreaterThan(0.38);
      const forward: number[] = [];
      let lowest = Infinity;
      phase(thrown, 1.55, () => {
        forward.push(ward.mirror.z - view.pos.z);
        lowest = Math.min(lowest, ward.mirror.y);
      });
      const middle = (Math.max(...forward) + Math.min(...forward)) / 2;
      let snaps = 0;
      for (let i = 1; i < forward.length; i++) if (forward[i] > middle && forward[i - 1] <= middle) snaps++;
      expect(snaps + +(forward[0] > middle)).toBe(3);
      expect(lowest).toBeGreaterThan(rest + 0.25);
      for (const tick of [0, 36, 72]) expect(forward[tick + 5]).toBeGreaterThan(middle);
    }));

  it('sinks into an open hang after a cast, then takes up her guard again', () =>
    staged(({ pose, phase }) => {
      phase(lights, 1.2);
      const { rig } = phase(thrown, 1);
      pose({}, 60);
      const open = place(rig.parts.offhand).y,
        palm = place(rig.parts.sword).y;
      pose({}, 140);
      expect(place(rig.parts.offhand).y).toBeGreaterThan(open + 0.05);
      expect(place(rig.parts.sword).y).toBeGreaterThan(palm + 0.1);
    }));

  it('reads the duel opening even when first drawn mid-pause and ends it on descent', () =>
    staged(({ pose }) => {
      const open = { anim: 'levitate', stage: 'duel', openLeft: 1.3 } as const;
      const descend = { anim: 'levitate', stage: 'descent' } as const;
      const { rig } = pose(open);
      const low = place(rig.parts.offhand).y;
      pose(descend, 36);
      expect(place(rig.parts.offhand).y).toBeGreaterThan(low + 0.05);
    }));

  it('keeps every joint and fold of silk in the ordinary pose without an autumn entrance clock', async () => {
    const plain = await balcony();
    const maple = await balcony();
    try {
      const idle = { anim: 'idle' } as const;
      for (const phase of [idle, { ...idle, vel: { x: 1, y: 0, z: 4 } }, lights, thrown, burst, idle]) {
        const a = plain.pose(phase, 6).rig;
        const b = maple.pose({ ...phase, sorceressSeason: 'autumn' }, 6).rig;
        expect(b.matrices).toEqual(a.matrices);
        expect(b.peony!.cloth.offsets).toEqual(a.peony!.cloth.offsets);
      }
    } finally {
      plain.chars.dispose();
      maple.chars.dispose();
    }
  });

  it('restarts the silk at rest when the same visible Lady rewinds from the leaf wave', () =>
    staged(({ pose, view }) => {
      const entry = (autumnEntranceS: number) => ({ anim: 'idle', sorceressSeason: 'autumn', autumnEntranceS } as const);
      const { rig } = pose(entry(2.3), 12);
      const clean = new PeonyCloth();
      // Compare several ticks: stale velocity can hide behind a clean first position.
      for (const t of [0, 0, FIXED_DT, 2 * FIXED_DT]) {
        expect(pose(entry(t)).rig).toBe(rig);
        const lady = rig.peony!;
        clean.advance(view, rig.parts, FIXED_DT, lady.clock, 1, 0);
        expect(lady.cloth.offsets).toEqual(clean.offsets);
      }
    }));

  it('clears the autumn arch with the dressed mesh and trailing silk', () =>
    staged(({ pose }) => {
      const g = model('ninja', 'sorceress');
      const { position, swatch, weave } = g.attributes;
      const box = new T.Box3(), p = new T.Vector3(), belt = new T.Vector3();
      for (let frame = 0; frame <= 84; frame++) {
        const entry = { anim: 'idle', sorceressSeason: 'autumn', autumnEntranceS: frame / 60 } as const;
        const { rig } = pose(entry);
        if (frame % 6) continue;
        const offsets = rig.peony!.cloth.offsets;
        for (let i = 0; i < position.count; i++) {
          p.fromBufferAttribute(position, i);
          const depth = weave.getW(i), row = Math.min(3, Math.floor(depth));
          const a = weave.getX(i) + row, b = weave.getY(i) + row, u = weave.getZ(i), t = depth - row;
          if (depth)
            p.addScaledVector(offsets[a], (1 - u) * (1 - t))
              .addScaledVector(offsets[a + 1], (1 - u) * t)
              .addScaledVector(offsets[b], u * (1 - t))
              .addScaledVector(offsets[b + 1], u * t);
          const joint = swatch.getX(i);
          if (joints[joint] === 'topString') belt.copy(p).applyMatrix4(rig.parts.hips.matrixWorld);
          p.applyMatrix4(rig.matrices[joint]);
          if (joints[joint] === 'topString') p.lerp(belt, 1 - T.MathUtils.smoothstep(-position.getY(i), -0.02, 0.28));
          box.expandByPoint(p);
        }
        if (frame === 60) {
          expect(place(rig.parts.offhand).z).toBeLessThan(-0.15);
          expect(place(rig.parts.sword).z).toBeLessThan(-0.15);
        }
      }
      g.dispose();
      expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(1.4);
      expect(box.max.y).toBeLessThan(2.3);
      expect(box.min.y).toBeGreaterThan(-0.35);
    }));

  it('seeks straight to the leaf wave, gathers on the rise and returns to float', () =>
    staged(({ pose }) => {
      const hands = (autumnEntranceS?: number, overrides: Partial<CharacterView> = {}) => {
        const entry = { anim: 'idle', sorceressSeason: 'autumn', autumnEntranceS, ...overrides } as const;
        const { offhand, sword, bow } = pose(entry).rig.parts;
        const l = place(offhand), r = place(sword);
        expect(place(bow).distanceTo(l)).toBeCloseTo(0.055, 4);
        return l.x - r.x;
      };
      expect(hands(2.3)).toBeGreaterThan(1.3);
      expect(hands(1.98)).toBeLessThan(0.4);
      expect(hands(2.7)).toBeGreaterThan(1.3);
      const rest = hands();
      expect(hands(3.6)).toBeCloseTo(rest, 2);
      expect(hands(2.3, { sorceressSeason: undefined })).toBeCloseTo(rest, 2);
    }));

  it('draws both hands in for the burst and throws them wide', () =>
    staged(({ pose, phase }) => {
      const span = () => {
        const { sword, offhand } = pose({}, 0).rig.parts;
        return place(offhand).x - place(sword).x;
      };
      pose({}, 20);
      const rest = span();
      phase(burst, 0.8);
      expect(span()).toBeLessThan(rest - 0.35);
      // The fight breaks the ward and clears the charge on one tick.
      pose({ ward: 'down', wardLeft: 2 }, 10);
      expect(span()).toBeGreaterThan(rest);
    }));

  it('flinches without dropping a live charge; a stagger does drop it', () =>
    staged(({ view, wards, pose, phase }) => {
      pose({}, 20);
      const ward = wards.get(view.id)!;
      const rest = ward.mirror.y;
      phase(lights, 1.2);
      const peak = ward.mirror.y;
      let dip = Infinity;
      for (let i = 0; i <= 18; i++) {
        pose({ ...lights, castT: 0.7, anim: 'hurt', animProgress: i / 18 });
        dip = Math.min(dip, ward.mirror.y);
      }
      expect(dip).toBeLessThan(peak - 0.05);
      expect(dip).toBeGreaterThan(rest + 0.2);
      pose({ ...lights, castT: 0.75 }, 20);
      expect(Math.abs(ward.mirror.y - peak)).toBeLessThan(0.05);
      const actor = pose({ anim: 'stagger', animProgress: 0.4 }, 25);
      expect(ward.mirror.y).toBeLessThan(peak - 0.4);
      expect(actor.root.position.y).toBe(view.pos.y);
    }));

  it('does not jump when a new action restarts the clip clock', () =>
    staged(({ pose }) => {
      const { rig } = pose({ animTime: 1.4 }, 40);
      const before = joints.map((j) => place(rig.parts[j]));
      pose({ anim: 'cast', animTime: 0 });
      for (const [i, j] of joints.entries()) expect(place(rig.parts[j]).distanceTo(before[i]), j).toBeLessThan(0.05);
    }));

  it('banks into a glide, trails its cloth and lifts it in the descent, never stretching a link', () =>
    staged(({ view, pose }) => {
      const { rig } = pose({}, 60);
      const { cloth } = rig.peony!;
      const tip = (i: number) => cloth.strands[i].points[4];
      const hang = tails.map((i) => tip(i).clone()),
        sweep = tip(plume).clone();
      const run = (vel: { x: number; y: number; z: number }, seconds: number, dt = FIXED_DT) => {
        for (let s = 0; s < seconds; s += dt) {
          view.pos.x += vel.x * dt;
          view.pos.y += vel.y * dt;
          view.pos.z += vel.z * dt;
          pose({ vel }, 1, dt);
          for (const strand of cloth.strands)
            for (let i = 1; i < 5; i++)
              expect(strand.points[i].distanceTo(strand.points[i - 1])).toBeCloseTo(strand.lengths[i - 1], 5);
        }
      };
      run({ x: 0, y: 0, z: 6 }, 0.8);
      for (const [n, i] of tails.entries()) expect(tip(i).z).toBeLessThan(hang[n].z - 0.08);
      run({ x: 0, y: -8, z: 0 }, 1);
      for (const [n, i] of tails.entries()) expect(tip(i).y).toBeGreaterThan(hang[n].y + 0.1);
      expect(tip(plume).y).toBeGreaterThan(sweep.y + 0.05);
      run({ x: 9, y: 0, z: 0 }, 0.6, 1 / 25);
      expect(place(rig.parts.hood).x).toBeGreaterThan(place(rig.parts.hips).x);
    }));

  it('slips away without anchors and lands with still cloth', () =>
    staged(({ view, wards, pose }) => {
      const actor = pose({ vel: { x: 7, y: 0, z: 0 } }, 20);
      const presence = actor['coats'][0].uniforms.presence;
      expect(pose({ presence: 0.4 }).root.visible).toBe(true);
      expect(presence.value).toBeCloseTo(0.4);
      for (const i of [10, 11]) {
        const presence = Math.abs(1 - (2 * i * FIXED_DT) / 0.35);
        expect(pose({ presence }).root.visible).toBe(false);
        expect(wards.size).toBe(0);
      }
      expect(pose({ presence: 0 }).root.visible).toBe(false);
      expect(wards.size).toBe(0);
      view.pos.x += 9;
      expect(pose({ presence: 1 }).root.visible).toBe(true);
      expect(wards.has(view.id)).toBe(true);
      const { points } = actor.rig.peony!.cloth.strands[tails[0]];
      const landed = points[4].clone();
      pose();
      expect(points[4].distanceTo(landed)).toBeLessThan(0.04);
    }));

  it('falls from the air, lies down and goes', () =>
    staged(({ view, wards, pose }) => {
      const { rig } = pose({}, 20);
      for (let i = 0; i < 40; i++) pose({ anim: 'dead', hp: 0, animTime: i * FIXED_DT });
      expect(wards.size).toBe(0);
      expect(place(rig.parts.hood).y).toBeLessThan(place(rig.parts.hips).y);
      for (let i = 0; i < 60; i++) pose({ anim: 'dead', hp: 0, grounded: true, animTime: 0.7 + i * FIXED_DT });
      expect(place(rig.parts.hood).y).toBeLessThan(0.45);
      // The open fan lies flat beside her, above the floor.
      const up = new T.Vector3().setFromMatrixColumn(rig.parts.bow.matrixWorld, 2);
      expect(Math.abs(up.y)).toBeGreaterThan(0.8);
      expect(place(rig.parts.bow).y).toBeGreaterThan(0);
      expect(pose({ anim: 'dead', hp: 0, grounded: true, animTime: 3.1 }).root.visible).toBe(false);
      expect(view.pos.y).toBe(31);
    }));

  it('survives the clips that solve their own limbs', () =>
    staged(({ pose }) => {
      for (const anim of ['walk', 'idle', 'finished', 'dead', 'sit', 'standUp', 'knockdown', 'getUp', 'assassinated', 'idle'] as const)
        for (let i = 0; i <= 20; i++) {
          const { rig } = pose({ anim, grounded: true, animProgress: i / 20, animTime: i * FIXED_DT, vel: { x: 0, y: 0, z: anim === 'walk' ? 1 : 0 } });
          for (const j of ['hood', 'bow', 'sword', 'topString', 'bootL'] as const)
            expect(rig.parts[j].matrixWorld.elements.every(Number.isFinite), anim).toBe(true);
        }
    }));

  it('reuses every anchor and holds a paused frame exactly', () =>
    staged(({ view, wards, pose }) => {
      const { rig } = pose({}, 10);
      const ward = wards.get(view.id)!;
      const { mirror, centre } = ward,
        [a, b, c] = ward.lights,
        cloth = [...rig.peony!.cloth.offsets];
      pose({ ward: 'down', wardLeft: 2, vel: { x: 3, y: -2, z: 1 } }, 10);
      const now = wards.get(view.id)!;
      expect(now).toBe(ward);
      expect(now.mirror).toBe(mirror);
      expect(now.centre).toBe(centre);
      expect([...now.lights].every((v, i) => v === [a, b, c][i])).toBe(true);
      expect(rig.peony!.cloth.offsets.every((v, i) => v === cloth[i])).toBe(true);
      const held = mirror.clone(),
        hem = cloth.map((v) => v.clone());
      pose({ ward: 'down', wardLeft: 2, vel: { x: 3, y: -2, z: 1 } }, 5, 0);
      expect(mirror.distanceTo(held)).toBeLessThan(1e-6);
      for (const [i, v] of cloth.entries()) expect(v.distanceTo(hem[i])).toBeLessThan(1e-6);
    }));

  it('clears anchors on hiding, death, replacement, respawn, removal and disposal', async () => {
    const { scene, chars, events, view, wards, pose } = await balcony();
    const up = () => {
      pose();
      expect(wards.size).toBe(1);
    };
    try {
      up();
      pose({ hidden: true });
      expect(wards.size).toBe(0);
      up();
      pose({ anim: 'dead', hp: 0 });
      expect(wards.size).toBe(0);
      up();
      events.emit('playerRespawn', { pos: view.pos });
      expect(wards.size).toBe(0);
      up();
      pose({ ninjaClass: 'blade' });
      expect(wards.size).toBe(0);
      up();
      chars.sync([], FIXED_DT, 99);
      expect(wards.size).toBe(0);
      up();
    } finally {
      chars.dispose();
    }
    expect(wards.size).toBe(0);
    expect(scene.userData.sorceressWards).toBeUndefined();
  });

  it("leaves another renderer's anchors alone on disposal", async () => {
    const { scene, chars } = await balcony();
    const other = new Map();
    scene.userData.sorceressWards = other;
    chars.dispose();
    expect(scene.userData.sorceressWards).toBe(other);
  });

  it('keeps her fill at 25, 40 and 80 metres and gives the rest of the cast nothing new', () =>
    staged(({ scene, chars, view, wards }) => {
      const player: CharacterView = { ...gatekeeper(), id: 1, kind: 'player', ninjaClass: undefined, ward: undefined, targetId: null, pos: { ...view.pos } };
      const mage: CharacterView = { ...gatekeeper(), id: 2, ninjaClass: 'sorcerer', ward: undefined, pos: { ...view.pos } };
      let time = 0;
      for (const range of [25, 40, 80]) {
        player.pos.z = view.pos.z + range;
        chars.sync([player, view, mage], FIXED_DT, (time += FIXED_DT));
        const { root } = chars['actors'].get(view.id)!;
        expect(root.visible).toBe(true);
        expect(root.children[0].visible).toBe(true);
      }
      expect([...wards.keys()]).toEqual([view.id]);
      expect([...scene.userData.sorcererTips.keys()]).toEqual([2]);
      for (const id of [1, 2]) {
        const actor = chars['actors'].get(id)!;
        expect(actor.rig.peony).toBeUndefined();
        for (const m of actor['coats']) expect(m.defines.PEONY).toBeUndefined();
      }
    }));

  it('dyes only the selected Sorceress, with the same cloth, fan and ward in either season', () =>
    staged(({ chars, view, wards, pose }) => {
      // Cloth flutters on an ID-specific beat. Replay the same ID and clock from rest.
      const red = pose(lights, 12);
      const matrices = red.rig.matrices.map((m) => m.clone());
      const drape = red.rig.peony!.cloth.offsets.map((p) => p.clone());
      const mirror = wards.get(view.id)!.mirror.clone();
      chars.sync([], FIXED_DT, 0);
      const maple: CharacterView = { ...view, ...lights, sorceressSeason: 'autumn' };
      const other = { ...view, id: view.id + 1 };
      let time = 0;
      for (let i = 0; i < 12; i++) chars.sync([maple, other], FIXED_DT, (time += FIXED_DT));
      const actor = chars['actors'].get(maple.id)!;
      const fill = actor['coats'][0];
      expect(fill.uniforms.autumn.value).toBe(true);
      expect(chars['actors'].get(other.id)!['coats'][0].uniforms.autumn.value).toBe(false);
      expect(wards.get(maple.id)!.mirror).toEqual(mirror);
      expect(actor.rig.peony!.cloth.offsets).toEqual(drape);
      expect(actor.rig.matrices).toEqual(matrices);
      // A reused ID must not inherit autumn. No material rebuild on a paused redraw.
      chars.sync([view], 0, time);
      expect(chars['actors'].get(view.id)!['coats'][0]).toBe(fill);
      expect(fill.uniforms.autumn.value).toBe(false);
    }));

  it('leaves her lights to VFX', () =>
    staged(({ scene, chars, pose }) => {
      pose();
      const before = scene.children.length;
      const light: ProjectileView = { id: 7, kind: 'light', owner: 'enemy', pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, spin: 0, stuck: false };
      chars.syncProjectiles([light], FIXED_DT, 1);
      expect(scene.children).toHaveLength(before);
    }));
});
