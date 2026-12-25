// CONTROL CUES: combat.hud().affordances — what the player can do right now (the HUD decides what to show).
import { describe, expect, it } from 'vitest';
import type { ControlCue, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import type { PlayerOptions } from '../shared/player';
import { chestOf } from '../shared/targeting';
import { StubPlayer, type TrainingDummy } from '../shared/testing/stubs';
import { ARCHER, COMBAT } from '../shared/tuning';
import { CUE_SCAN_RANGE } from './playerCombat';
import { AT, dummy, makeArena, useDepth } from './testing';

const stub = (o: PlayerOptions) => new StubPlayer(o);
type Arena = ReturnType<typeof makeArena>;
const cues = (w: Arena): ControlCue[] => (w.kit.combat.hud() as { affordances?: ControlCue[] }).affordances ?? [];
/** Input with the camera behind the chest looking at `target` (throw assist / lock-on read the camera ray). */
const look = (w: Arena, target: Vec3, down: string[] = [], pressed: string[] = []): InputState => {
  const i = w.input(down as never, pressed as never);
  const c = chestOf(w.p);
  const cam = { x: c.x, y: c.y + 0.5, z: c.z - 3 };
  const d = { x: target.x - cam.x, y: target.y - cam.y, z: target.z - cam.z };
  const l = Math.hypot(d.x, d.y, d.z);
  i.cameraPos = cam;
  i.aimDir = { x: d.x / l, y: d.y / l, z: d.z / l };
  return i;
};
const telegraphing = (d: TrainingDummy) => {
  const v0 = d.view.bind(d);
  d.view = () => ({ ...v0(), telegraph: 'slash' });
};

describe('control cues (combat.hud().affordances)', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true });
  it('attack: a hostile within the soft-target range in sight and the sword free; not beyond it', () => {
    for (const [z, on] of [
      [2.5, true],
      [6, false],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, z))]);
      w.settle();
      expect(cues(w).includes('attack'), `${z} m`).toBe(on);
    }
    expect(COMBAT.softRange).toBeLessThan(6);
  });

  it('attack also while the timed-swipe window is open (in the air, nothing in reach)', () => {
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.tap('attack');
    const seen: boolean[] = [];
    for (let k = 0; k < 30; k++) {
      w.step();
      seen.push(cues(w).includes('attack'));
    }
    expect(seen.some(Boolean)).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('charge: an ALERT hostile within 6 m (not an unaware one); also while charging', () => {
    for (const [aw, on] of [
      ['alert', true],
      ['unaware', false],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 5), { awareness: aw })]);
      w.settle();
      expect(cues(w).includes('charge'), aw).toBe(on);
    }
    const w = makeArena(stub, AT(-20, 0), 0);
    w.settle();
    w.step(w.input([], ['attack']));
    let n = 0;
    while (w.kit.combat.phase() !== 'windup' && n++ < 60) w.step(w.input(['attack']));
    expect(cues(w)).toContain('charge');
  });

  it('throw: shurikens left and a hostile the throw would go to (auto-target within throwAutoRange, or locked); not when aiming away or empty', () => {
    const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-20, 6))]);
    w.settle();
    w.step(look(w, chestOf(w.ds[0])));
    expect(cues(w)).toContain('throw');
    w.step(look(w, { x: 20, y: 1, z: -8 })); // looking 90° away: outside the auto-target cone
    expect(cues(w)).not.toContain('throw');
    for (let k = 0; k < COMBAT.shurikenMax; k++) {
      w.step(look(w, chestOf(w.ds[0]), [], ['throw']));
      w.step(emptyInput(), Math.ceil(COMBAT.throwCooldown / FIXED_DT) + 1);
    }
    w.step(look(w, chestOf(w.ds[0])));
    expect(w.kit.combat.hud().shuriken).toBe(0);
    expect(cues(w)).not.toContain('throw');
  });

  it('lockOn when unlocked with a target in range; switchTarget exactly when Q would SWITCH (the 5° rule), not merely with 2 targets', () => {
    const w = makeArena(stub, AT(-20, -8), 0, [dummy(50, AT(-20, 0)), dummy(51, AT(-17, 2))]);
    w.settle();
    w.step(look(w, chestOf(w.ds[0])));
    expect(cues(w)).toContain('lockOn');
    expect(cues(w)).not.toContain('switchTarget');
    w.step(look(w, chestOf(w.ds[0]), [], ['lock']));
    w.step(look(w, chestOf(w.ds[0])));
    expect(w.kit.combat.lock.target?.id).toBe(50);
    expect(cues(w)).not.toContain('lockOn');
    // aim still on the locked target: Q would release, not switch — no cue (the old "≥ 2 targets" rule lied here)
    expect(cues(w)).not.toContain('switchTarget');
    // aim on the other one: Q would switch
    w.step(look(w, chestOf(w.ds[1])));
    expect(cues(w)).toContain('switchTarget');
    w.step(look(w, chestOf(w.ds[1]), [], ['lock']));
    expect(w.kit.combat.lock.target?.id).toBe(51);
    w.ds[0].health.damage(999);
    w.step(look(w, chestOf(w.ds[0])));
    expect(cues(w)).not.toContain('switchTarget');
  });

  it('assassinate exactly when the behind prompt is up (standing or sneaking, never alert); plunge above an unaware enemy', () => {
    const a = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'alert', yaw: 0 })]);
    a.settle();
    expect(cues(a)).not.toContain('assassinate');
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 1.8), { awareness: 'unaware', yaw: 0 })]);
    w.settle();
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    expect(cues(w)).toContain('assassinate');
    expect(cues(w)).not.toContain('plunge');
    w.step(w.input(['sneak']), 10);
    expect(w.kit.combat.hud().prompt).toBe('Assassinate');
    expect(cues(w)).toContain('assassinate');
    expect(cues(w)).not.toContain('plunge');
    const q = makeArena(stub, AT(0, 79.05, 6.45), Math.PI, [dummy(51, AT(0, 77.3), { awareness: 'unaware', yaw: Math.PI })]);
    q.settle();
    expect(cues(q)).toContain('plunge');
    expect(cues(q)).not.toContain('assassinate');
  });

  it('cutArrow: an enemy projectile that will pass within the blade\'s reach within 0.42 s; not one passing wide', () => {
    for (const [x, on] of [
      [-20, true],
      [-14, false],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0);
      w.settle();
      throwShuriken(w.sim.context(emptyInput(), FIXED_DT), w.kit.shuriken, { ownerId: 900, faction: 'enemy', pos: { x, y: 1.1, z: 14 }, vel: { x: 0, y: 0, z: -22 }, damage: 1, hitKind: 'enemyShuriken', gravity: 0 });
      const seen: boolean[] = [];
      for (let k = 0; k < 40; k++) {
        w.step();
        seen.push(cues(w).includes('cutArrow'));
      }
      expect(seen.some(Boolean), `x ${x}`).toBe(on);
      if (on) expect(seen[0]).toBe(false); // 14 m away at 22 m/s: not yet
    }
  });

  it('dodge: an enemy within 5 m telegraphing and a dodge available; not at 7 m, not without a telegraph', () => {
    for (const [z, tel, on] of [
      [3, true, true],
      [7, true, false],
      [3, false, false],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, z))]);
      if (tel) telegraphing(w.ds[0]);
      w.settle();
      expect(cues(w).includes('dodge'), `${z} m telegraph ${tel}`).toBe(on);
    }
  });

  it('empty when dead', () => {
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, 2.5), { awareness: 'alert' })]);
    w.settle();
    expect(cues(w).length).toBeGreaterThan(0);
    deliverHit(w.sim.context(emptyInput(), FIXED_DT), w.p, makeHit(w.ds[0], w.p, { kind: 'enemySlash', damage: 999, knockback: 1 }));
    w.step();
    expect(w.p.alive()).toBe(false);
    expect(cues(w)).toEqual([]);
  });

  it('the cue scan\'s range covers the longest reach (an archer\'s draw): a hostile winding up just inside it still gives its dodge cue; just beyond, none', () => {
    // (the scan skips a hostile beyond CUE_SCAN_RANGE before building its view: max of lock range, 25 m throw radius, and archer shoot reach)
    expect(CUE_SCAN_RANGE).toBe(Math.max(COMBAT.lockRange, 25, ARCHER.maxRange + 2));
    const shootReach = ARCHER.maxRange + 2;
    for (const [d, on] of [
      [shootReach - 0.2, true],
      [shootReach + 0.5, false],
    ] as const) {
      const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, d), { awareness: 'alert' })]);
      const v0 = w.ds[0].view.bind(w.ds[0]);
      w.ds[0].view = () => ({ ...v0(), telegraph: 'shoot' });
      w.settle();
      const c0 = chestOf(w.p);
      const c1 = chestOf(w.ds[0]);
      const d3 = Math.hypot(c1.x - c0.x, c1.y - c0.y, c1.z - c0.z);
      expect(cues(w).includes('dodge'), `${d3.toFixed(2)} m`).toBe(on);
    }
  });

  it('the cue scan builds NO view of a hostile beyond CUE_SCAN_RANGE (the prefilter itself: the telegraph range alone would also drop it, but only after its view)', () => {
    // a dummy winding up a shot 0.5 m beyond the range: its view() is counted only while combat's affordances runs
    const w = makeArena(stub, AT(-20, 0), 0, [dummy(50, AT(-20, CUE_SCAN_RANGE + 0.5), { awareness: 'alert' })]);
    const d = w.ds[0];
    const v0 = d.view.bind(d);
    let inside = false;
    let calls = 0;
    d.view = () => {
      // (only the scan's own view calls: made directly by affordances — the drop check it calls, dropReady → bodyless,
      //  reads bodies under him for its own reasons)
      if (inside && /PlayerCombat\.affordances/.test((new Error().stack ?? '').split('\n')[2] ?? '')) calls++;
      return { ...v0(), telegraph: 'shoot' };
    };
    const combat = w.kit.combat as unknown as { affordances: (...a: unknown[]) => unknown };
    const orig = combat.affordances;
    let scans = 0;
    combat.affordances = function (this: unknown, ...a: unknown[]) {
      inside = true;
      scans++;
      try {
        return orig.apply(this, a);
      } finally {
        inside = false;
      }
    };
    w.settle();
    w.step(emptyInput(), 10);
    expect(scans).toBeGreaterThan(0);
    expect(calls, `view() calls made by ${scans} cue scans`).toBe(0);
  });
});
