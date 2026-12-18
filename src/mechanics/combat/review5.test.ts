// R5 — the Sol final review of d24f836: B1 a REAL phantom's teleport keeps the lock (alive() is false while it is
// vanished), Q is decided from the saved point; S2 no cutArrow cue while the next press is a sprint / slide attack.
// (B2 kerbs: review4.test.ts; S1 the mark on movers: throw.test.ts; S3 the sprint attack: special.test.ts.)
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { createPhantom } from '../phantom';
import { createPlayer } from '../player';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { TrainingDummy } from '../shared/testing/stubs';
import { PHANTOM } from '../shared/tuning';
import { AT, dummy, makeArena, useDepth } from './testing';

const real = (o: PlayerOptions) => createPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const ALL_ON = { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true };
const cues = (w: Arena) => (w.kit.combat.hud() as { affordances?: string[] }).affordances ?? [];
const flatDist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const lockView = (w: Arena, pressed: string[] = [], yaw = 0): InputState => {
  const i = w.input([], pressed as never);
  const c = chestOf(w.p);
  const d = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - d.x * 3, y: c.y + 0.4, z: c.z - d.z * 3 };
  i.aimDir = d;
  i.cameraYaw = yaw;
  return i;
};

describe('R5 B1: a REAL phantom (createPhantom) teleporting while locked', () => {
  useDepth(ALL_ON);
  const setup = () => {
    const w = makeArena(real, AT(-20, 0), 0);
    const ph = createPhantom({ id: 950, kind: 'ninja', class: 'phantom', pos: AT(-20, 8), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
    w.sim.add(ph);
    w.settle(4);
    w.step(lockView(w, ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(950);
    ph.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
    return { w, ph };
  };

  it('through a full teleport: the lock survives, lockOn is never null, the HUD point is frozen while unseen and snaps back on reappearance', () => {
    const { w, ph } = setup();
    w.clear();
    let frozen: Vec3 | null = null;
    let unseenSteps = 0;
    let backLive = false;
    for (let k = 0; k < 400; k++) {
      w.p.health.invuln = 1;
      w.step(lockView(w));
      const pres = ph.view().presence ?? 1;
      const lo = w.kit.combat.hud().lockOn;
      expect(w.kit.combat.lock.target?.id, `step ${k}`).toBe(950);
      if (pres < PHANTOM.hittablePresence) {
        unseenSteps++;
        frozen ??= lo;
        expect(flatDist(lo!, frozen!), `frozen at ${k}`).toBeLessThan(1e-6);
      } else if (unseenSteps > 0) {
        // (the player updates before the phantom in a step: combat sees the reappearance on its next update)
        w.step(lockView(w));
        expect(flatDist(w.kit.combat.hud().lockOn!, chestOf(ph))).toBeLessThan(1e-6);
        backLive = true;
        break;
      }
    }
    expect(unseenSteps).toBeGreaterThan(0);
    expect(backLive).toBe(true);
    expect(w.events('lockOn').filter((e) => e.targetId === null)).toHaveLength(0);
  });

  it('a phantom that DIES while vanished releases the lock (the retarget rule)', () => {
    const { w, ph } = setup();
    let n = 0;
    while ((ph.view().presence ?? 1) >= PHANTOM.hittablePresence && n++ < 400) {
      w.p.health.invuln = 1;
      w.step(lockView(w));
    }
    expect(w.kit.combat.lock.target?.id).toBe(950);
    (ph as unknown as { health: { damage(n: number): void } }).health.damage(9999);
    w.step(lockView(w));
    w.step(lockView(w));
    expect(w.kit.combat.lock.target).toBeNull();
  });
});

/** A dummy whose presence the test sets (stays alive()). */
class FadingDummy extends TrainingDummy {
  presence = 1;
  override view() {
    return { ...super.view(), presence: this.presence };
  }
}

describe('R5 B1: Q and its cue are decided from the SAVED point, not the hidden body', () => {
  useDepth(ALL_ON);
  it('with a visible alternate at 10°: whether the hidden body is at 0° or 45°, no switchTarget cue and Q releases the same way', () => {
    const results: string[] = [];
    for (const deg of [0, 45]) {
      const w = makeArena(real, AT(-20, 0), 0);
      const d = new FadingDummy(dummy(50, AT(-20, 8), { hp: 999 }));
      w.sim.add(d);
      w.sim.add(new TrainingDummy(dummy(51, AT(-20 + Math.sin((10 * Math.PI) / 180) * 8, Math.cos((10 * Math.PI) / 180) * 8), { hp: 999 })));
      w.settle();
      w.step(lockView(w, ['lock']));
      expect(w.kit.combat.lock.target?.id).toBe(50);
      d.presence = 0;
      d.pos = AT(-20 + Math.sin((deg * Math.PI) / 180) * 8, Math.cos((deg * Math.PI) / 180) * 8);
      w.step(lockView(w));
      const cue = cues(w).includes('switchTarget');
      w.step(lockView(w, ['lock']));
      results.push(`${cue}/${w.kit.combat.lock.target?.id ?? 'none'}`);
    }
    expect(results[1]).toBe(results[0]);
    expect(results[0]).toBe('false/none');
  });
});

describe('R5 S2: no cutArrow cue while the next press would be a sprint attack (suppressed for now)', () => {
  useDepth(ALL_ON);
  it('sprinting at an inbound bolt: the cue never shows while a sprint attack is what a press would start', () => {
    const w = makeArena(real, AT(-20, -20), 0);
    w.settle();
    w.step(w.input(['forward', 'sprint']), 40);
    throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x: -20, y: 1.1, z: w.p.pos.z + 12 }, vel: { x: 0, y: 0, z: -18 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0, kind: 'fireBolt' as never, radius: 0.2 });
    let shown = 0;
    for (let k = 0; k < 25; k++) {
      w.step(w.input(['forward', 'sprint']));
      if (cues(w).includes('cutArrow')) shown++;
    }
    expect(w.m.sprinting || w.m.mode !== 'ground').toBe(true);
    expect(shown).toBe(0);
  });
});
