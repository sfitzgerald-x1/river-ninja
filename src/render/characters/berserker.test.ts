import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkCharacterRenderer } from './index';
import { loadLibrary, type Library } from './library';
import { model } from './model';
import { Rig } from './pose';
import { WeaponTip } from './weaponTip';

let lib: Library;
const shape = model('ninja', 'berserker');
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async url => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  lib = await loadLibrary();
});
afterAll(() => {
  shape.dispose();
  lib.dispose();
  vi.restoreAllMocks();
});

function fighter(warm = true) {
  const rig = new Rig(lib, 'ninja', 'berserker', shape);
  const v: CharacterView = {
    id: 4, kind: 'ninja', ninjaClass: 'berserker', height: 1.9, pos: {x: 0, y: 0, z: 0}, vel: {x: 0, y: 0, z: 0},
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, grounded: true, yaw: 0, charge: 0, wallNormal: null,
    climbDir: null, hp: 5, maxHp: 5, invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null,
    targetId: null,
  };
  function play(anim: CharacterView['anim'], ticks: number, telegraph?: CharacterView['telegraph'],
    sample?: (tick: number) => void) {
    v.anim = anim;
    v.telegraph = telegraph;
    v.grounded = anim !== 'slam' && anim !== 'fall' && anim !== 'jump';
    v.vel.z = anim === 'rush' ? 15 : anim === 'run' ? 7.8 : 0;
    // At duration the producer has already published the following state.
    for (let i = 0; i < ticks; i++) {
      v.animTime = i / 60;
      v.animProgress = i / ticks;
      v.pos.z += v.vel.z / 60;
      rig.pose(v, 1 / 60);
      sample?.(i);
    }
  }
  if (warm) play('idle', 16);
  return { rig, v, play };
}
const pt = (o: T.Object3D, x = 0, y = 0, z = 0) => new T.Vector3(x, y, z).applyMatrix4(o.matrixWorld);
const tip = (o: T.Object3D) => pt(o, 0, 0.312, 1.031);

describe('Berserker', () => {
  it('uses the bandit body and a single costume within 10% of his total triangle count', () => {
    const base = lib.skin.index!.count, bandit = model('ninja', 'bandit');
    expect(base + shape.index!.count).toBeLessThan((base + bandit.index!.count) * 1.1);
    bandit.dispose();
  });

  it('passes both actual corners through centre at activation, right then left, edges first', () => {
    const { rig, v, play } = fighter();
    const root = new T.Group(), socket = new WeaponTip();
    for (const side of [0, 1]) {
      v.comboIndex = side;
      const blade = side ? rig.parts.offhand : rig.parts.sword;
      const hand = side ? rig.parts.handL : rig.parts.handR;
      play('windup', side ? 19 : 30, 'slash');
      let prev = tip(blade);
      play('attack', 6, undefined, i => {
        const corner = tip(blade);
        expect(socket.sample(v, rig, root, i / 60)).toBe(true);
        expect(socket.weapon).toBe(side);
        expect(socket.tip.distanceTo(corner)).toBeLessThan(1e-6);
        expect(pt(hand, 0, 0.078, 0.009).distanceTo(pt(blade))).toBeLessThan(1e-6);
        if (!i) {
          expect(Math.abs(corner.x)).toBeLessThan(0.23);
          expect(corner.z).toBeGreaterThan(1.57);
          expect(corner.z).toBeLessThan(1.75);
        }
        if (i <= 3) {
          const edge = new T.Vector3().setFromMatrixColumn(blade.matrixWorld, 1).normalize();
          expect(edge.dot(corner.clone().sub(prev).normalize())).toBeGreaterThan(0.82);
        }
        if (i === 5) expect(corner.x * (side ? -1 : 1)).toBeGreaterThan(0.55);
        prev = corner;
      });
    }
    rig.dispose();
  });

  it('loads behind the ram, spreads both blades edge-forward, streams the knot and holds on pause', () => {
    const { rig, v, play } = fighter();
    const { sword, offhand, bow, hood } = rig.parts;
    play('windup', 39, 'rush');
    for (const blade of [sword, offhand]) expect(tip(blade).z).toBeLessThan(0);
    const hair = () => pt(bow, 0, 0.4, -1.6).z - pt(hood).z;
    const rest = hair();
    play('rush', 40);
    expect(hair()).toBeLessThan(rest);
    for (const blade of [sword, offhand]) {
      expect(new T.Vector3().setFromMatrixColumn(blade.matrixWorld, 1).normalize().z).toBeGreaterThan(0.8);
      expect(tip(blade).z).toBeGreaterThan(0.8);
    }
    const matrices = rig.matrices.map(m => m.clone());
    rig.pose({ ...v }, 0);
    expect(rig.matrices).toEqual(matrices);
    play('recover', 66, undefined, tick => {
      if (tick === 28) expect(pt(hood).y).toBeLessThan(1.38);
    });
    rig.dispose();
  });

  it('lifts both cleavers overhead, lands low, and leaves the back exposed', () => {
    const { rig, play } = fighter();
    const { sword, offhand, hood } = rig.parts;
    play('windup', 45, 'slam');
    for (const blade of [sword, offhand]) expect(tip(blade).y).toBeGreaterThan(pt(hood).y + 0.5);
    play('slam', 33);
    for (const blade of [sword, offhand]) {
      expect(tip(blade).y).toBeGreaterThanOrEqual(-0.02);
      expect(tip(blade).y).toBeLessThan(0.4);
    }
    play('recover', 72, undefined, tick => {
      if (tick === 33) {
        expect(pt(hood).y).toBeLessThan(1.36);
        // The corners bite into the ground while he catches his breath.
        // Bound both burial and hovering, not just clearance above y = 0.
        for (const blade of [sword, offhand]) expect(Math.abs(tip(blade).y)).toBeLessThan(0.05);
      }
    });
    for (const blade of [sword, offhand]) expect(tip(blade).y).toBeGreaterThan(0.23);
    rig.dispose();
  });

  it('plants the prowl on uneven ground and alternates feet at running speed', () => {
    const { rig, play } = fighter();
    const { footL, footR } = rig.parts;
    const height = (x: number) => 0.18 * x;
    rig.groundSampler = x => ({ y: height(x), normal: { x: -0.18, y: 1, z: 0 } });
    play('idle', 40);
    const planted = [pt(footL), pt(footR)];
    for (const foot of planted) expect(Math.abs(foot.y - height(foot.x))).toBeLessThan(0.04);
    play('windup', 30, 'slash');
    expect(pt(footL).distanceTo(planted[0])).toBeLessThan(0.01);
    expect(pt(footR).distanceTo(planted[1])).toBeLessThan(0.01);
    let left = 0, right = 0;
    play('run', 60, undefined, () => {
      const l = pt(footL), r = pt(footR);
      if (l.y - height(l.x) < 0.04 && r.y - height(r.x) > 0.18) left++;
      if (r.y - height(r.x) < 0.04 && l.y - height(l.x) > 0.18) right++;
    });
    expect(left).toBeGreaterThan(3);
    expect(right).toBeGreaterThan(3);
    rig.dispose();
  });

  it.each(['hop', 'camp', 'first sight'] as const)('keeps both grips through landing or rising: %s', source => {
    const { rig, play, v } = fighter(source === 'hop');
    const { sword, offhand, handL, handR } = rig.parts;
    const held = (tick: number) => {
      for (const [blade, hand] of [[sword, handR], [offhand, handL]]) {
        const label = `${source} ${v.anim} ${tick}`;
        expect(blade.matrixWorld.determinant(), label).toBeCloseTo(0.803 ** 3, 5);
        expect(pt(blade).distanceTo(pt(hand, 0, 0.078, 0.009)), label).toBeLessThan(0.12);
      }
    };
    if (source === 'camp') {
      play('sit', 30);
      for (const blade of [sword, offhand]) expect(blade.matrixWorld.determinant()).toBe(0);
    } else if (source === 'hop') play('fall', 12, undefined, held);
    if (source === 'hop') play('land', 9, undefined, held);
    else play('standUp', 48, undefined, held);
    play('idle', 16, undefined, held);
    play('windup', 39, 'rush', held);
    play('rush', 40, undefined, held);
    play('sit', 30, undefined, held);
    rig.dispose();
  });

  it('keeps both cleavers with the fitted hands through falls, recovery and death', () => {
    const { rig, play } = fighter();
    const { sword, offhand, handL, handR } = rig.parts;
    for (const a of ['knockdown', 'getUp', 'idle', 'dead', 'finished', 'dead'] as const) {
      play(a, a === 'knockdown' ? 42 : a === 'getUp' ? 24 : 60, undefined, tick => {
        for (const [blade, hand] of [[sword, handR], [offhand, handL]]) {
          const label = `${a} ${tick} ${blade.name}`;
          expect(blade.matrixWorld.determinant(), label).toBeCloseTo(0.803 ** 3, 5);
          expect(pt(blade).distanceTo(pt(hand, 0, 0.078, 0.009)), label).toBeLessThan(0.12);
          expect(tip(blade).y, label).toBeGreaterThanOrEqual(-0.005);
        }
      });
      for (const joint of rig.matrices) expect(joint.elements.every(Number.isFinite)).toBe(true);
    }
    rig.dispose();
  });

  it('replants on wake at the new location without restarting the stride', () => {
    const { rig, play, v } = fighter();
    play('run', 17);
    const stride = rig['berserker']!['steps'];
    const beat = stride['beat'];
    const before = [pt(rig.parts.footL), pt(rig.parts.footR)];
    v.pos.x += 0.9;
    rig.releaseFootLocks();
    play('run', 1);
    expect(stride['beat']).toBe(beat);
    for (const [i, foot] of [rig.parts.footL, rig.parts.footR].entries()) {
      expect(Math.abs(pt(foot).x - before[i].x)).toBeLessThan(0.07);
    }
    rig.dispose();
  });

  it('discards the old fort rig before the same spawn id returns', async () => {
    const { rig, v } = fighter();
    rig.dispose();
    const renderer = new InkCharacterRenderer(), events = new EventBus<GameEvents>();
    renderer.init(new T.Scene());
    renderer.attach(events);
    await renderer.ready;
    const bandit = { ...v, id: 6, ninjaClass: 'bandit' as const };
    try {
      renderer.sync([{ ...v, anim: 'dead', hp: 0 }, bandit], 1 / 60, 1);
      const actors = renderer['actors'];
      const old = actors.get(v.id)!, other = actors.get(bandit.id)!;
      events.emit('playerRespawn', { pos: { x: 0, y: 0, z: 0 } });
      expect(actors.has(v.id)).toBe(false);
      renderer.sync([v, bandit], 1 / 60, 2);
      expect(actors.get(v.id)!.rig).not.toBe(old.rig);
      expect(actors.get(bandit.id)).toBe(other);
    } finally {
      renderer.dispose();
    }
  });
});
