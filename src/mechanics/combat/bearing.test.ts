// §11.10a — WHERE AN ATTACK GOES. A live lock (Q) owns the bearing. With no lock a sword attack goes at the CLOSEST enemy in
// reach, wherever the camera looks (user: "make your attacks auto lock on the closest enemy"; rows in autotarget.test.ts).
// NOBODY in reach: where the camera looks — input.cameraYaw at the press, never the move input or the body's yaw (his
// earlier rule: "You should attack in the direction you are looking/clicking"). These rows pin that second half.
import { describe, expect, it } from 'vitest';
import type { Action, InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { AUTO } from './autoTarget';
import { DEPTH } from './depth';
import { AT, dummy, makeArena, stepAt, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>; // (used by look())
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const yawOfDir = (d: Vec3) => Math.atan2(d.x, d.z);
const angDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const STICKS: Action[][] = [[], ['forward'], ['back'], ['left'], ['right'], ['forward', 'left'], ['back', 'right'], ['forward', 'right']];
/** Look along `yaw` (the arena's step stamps its camera yaw on every input). */
const look = (w: Arena, i: InputState, yaw: number): InputState => {
  w.setCamera(yaw);
  i.cameraYaw = yaw;
  return i;
};
/** A light stick (below STROKES.dirDeflection): steering only, never a directional light. */
const light = (i: InputState): InputState => {
  i.move = { x: i.move.x * 0.4, y: i.move.y * 0.4 };
  return i;
};

describe('§11.10a: no lock, no target — the swipe goes along cameraYaw, whatever the stick and the body yaw', () => {
  useDepth(ALL_ON);
  it('8 body yaws × 8 sticks × 2 camera yaws: swipe.dir along the camera', () => {
    let n = 0;
    for (let by = 0; by < 8; by++) {
      for (const stick of STICKS) {
        for (const cam of [0.3, -2.2]) {
          const w = makeArena(real, AT(-20, 0), (by * Math.PI) / 4);
          w.settle();
          w.clear();
          w.step(look(w, light(w.input(stick, ['attack'])), cam));
          const sw = w.events('swipe')[0];
          expect(sw, `body ${by} stick ${stick} cam ${cam}`).toBeTruthy();
          expect(angDiff(yawOfDir(sw.dir), cam), `body ${by} stick ${stick} cam ${cam}`).toBeLessThan(1e-6);
          n++;
        }
      }
    }
    expect(n).toBe(128);
  });

  it('the heavy, the charge spin and the drop attack face the camera too', () => {
    const cam = 1.1;
    // heavy
    const h = makeArena(real, AT(-20, 0), -1.5);
    h.settle();
    h.step(look(h, h.input(['back'], ['heavy' as Action]), cam));
    expect(angDiff(yawOfDir(h.events('swipe')[0].dir), cam)).toBeLessThan(1e-6);
    // spin: released facing the camera (body faced elsewhere)
    const s = makeArena(real, AT(-20, 0), -1.5);
    s.settle();
    s.step(look(s, s.input([], ['attack']), cam));
    for (let k = 0; k < stepAt(1.0) + 2; k++) s.step(look(s, s.input(['attack']), cam));
    s.step(look(s, s.input([], [], ['attack']), cam));
    s.step(look(s, emptyInput(), cam));
    expect(angDiff(s.p.yaw, cam)).toBeLessThan(1e-3);
    // drop: from an 8 m fall, its facing is the camera's
    const d = makeArena(real, AT(-20, 0, 8), -1.5);
    d.step(look(d, d.input(['back']), cam), 6);
    d.step(look(d, d.input(['back'], ['attack']), cam));
    d.step(look(d, emptyInput(), cam), 8);
    expect(d.events('dropStart')).toHaveLength(1);
    expect(angDiff(d.p.yaw, cam)).toBeLessThan(1e-3);
  });
});

describe('§11.10a: soft targeting around the camera bearing only; the lock wins', () => {
  useDepth(ALL_ON);
  const off = (deg: number) => {
    const w = makeArena(real, AT(-20, 0), Math.PI);
    const r = 2.0;
    const a = (deg * Math.PI) / 180;
    w.sim.add(new TrainingDummy(dummy(50, AT(-20 + Math.sin(a) * r, Math.cos(a) * r), { hp: 999 })));
    w.settle();
    w.clear();
    w.step(look(w, w.input([], ['attack']), 0));
    return { w, yaw: yawOfDir(w.events('swipe')[0].dir), target: a };
  };
  // (user, the newer wish: "make your attacks auto lock on the closest enemy" — one beside the cone is turned to as well,
  //  autotarget.test.ts; with AUTO off, and with nobody in reach, the look rules as below)
  it(`a target softHalfAngle − 15° off the crosshair is faced, and one softHalfAngle + 15° off too; with AUTO off that one is not`, () => {
    const inside = (COMBAT.softHalfAngle * 180) / Math.PI - 15;
    const outside = (COMBAT.softHalfAngle * 180) / Math.PI + 15;
    const i = off(inside);
    expect(angDiff(i.yaw, i.target)).toBeLessThan(0.05);
    const on = off(outside);
    expect(angDiff(on.yaw, on.target)).toBeLessThan(0.05);
    AUTO.on = false;
    try {
      const o = off(outside);
      expect(angDiff(o.yaw, 0)).toBeLessThan(1e-6);
    } finally {
      AUTO.on = true;
    }
  });
  it('a locked target behind the camera wins over the camera bearing', () => {
    const w = makeArena(real, AT(-20, 0), 0);
    w.sim.add(new TrainingDummy(dummy(50, AT(-20, -3), { hp: 999 })));
    w.settle();
    // lock it while looking at it, then look the other way and swipe
    const lk = look(w, w.input([], ['lock']), Math.PI);
    const c = chestOf(w.p);
    lk.cameraPos = { x: c.x, y: c.y + 0.4, z: c.z + 3 };
    lk.aimDir = { x: 0, y: 0, z: -1 };
    w.step(lk);
    expect(w.kit.combat.lock.target?.id).toBe(50);
    w.clear();
    w.step(look(w, w.input([], ['attack']), 0));
    expect(w.events('swipe')[0].dir.z).toBeLessThan(-0.99);
  });
});

describe('§11.10a: sprint / slide attacks strike along the camera bearing; far-off bearings are refused', () => {
  useDepth(ALL_ON);
  const sprintAt = (camOffDeg: number, refuse = DEPTH.specialRefuseDeg) => {
    const keep = DEPTH.specialRefuseDeg;
    DEPTH.specialRefuseDeg = refuse;
    try {
      const w = makeArena(real, AT(-20, -20), 0);
      w.settle();
      for (let k = 0; k < stepAt(1.0); k++) w.step(look(w, w.input(['forward', 'sprint']), 0));
      const cam = (camOffDeg * Math.PI) / 180;
      // the stick stays forward in the WORLD (+Z): in the camera's frame it is rotated
      const i = w.input(['sprint'], ['attack']);
      i.move = { x: -Math.sin(-cam), y: Math.cos(-cam) };
      w.step(look(w, i, cam));
      const sw = w.events('swipe').at(-1) as unknown as { dir: Vec3; kind?: string };
      return { style: sw.kind, yaw: yawOfDir(sw.dir), cam };
    } finally {
      DEPTH.specialRefuseDeg = keep;
    }
  };
  it('0° and 90° off the run: a sprint attack along the camera; 180° off: refused (a plain swipe along the camera) — with Infinity it turns 180°', () => {
    const a = sprintAt(0);
    expect(a.style).toBe('sprint');
    const b = sprintAt(90);
    expect(b.style).toBe('sprint');
    expect(angDiff(b.yaw, b.cam)).toBeLessThan(1e-6);
    const c = sprintAt(180);
    expect(c.style).toBeUndefined();
    expect(angDiff(c.yaw, c.cam)).toBeLessThan(1e-6);
    const d = sprintAt(180, Infinity);
    expect(d.style).toBe('sprint');
    expect(angDiff(d.yaw, d.cam)).toBeLessThan(1e-6);
  });
});
