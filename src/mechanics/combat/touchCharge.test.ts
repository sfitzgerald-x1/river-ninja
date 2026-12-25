// TOUCH SINGLE-BUTTON HOLD (`chargeAttack` + `HudView.chargeStage`, Captain cde98da6 / ecd682c5).
import { describe, expect, it, vi } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { Input, scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { flatLevel } from '../archer/testkit';
import { NinjaActor } from '../enemies/ninja';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { buildHudView } from '../shared/enemy';
import { stubShuriken } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { PlayerCombat, TOUCH_CHARGE_FULL } from './playerCombat';

function makeRig(withEnemy = false, enemyPos = { x: 0, y: 0, z: 2.0 }, enemyYaw = Math.PI) {
  const level = flatLevel();
  const sim = new Sim(level);
  const combat = new PlayerCombat({ shuriken: stubShuriken });
  const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
  sim.add(player);
  let foe: NinjaActor | null = null;
  if (withEnemy) {
    foe = new NinjaActor({ id: 99, kind: 'ninja', pos: enemyPos, yaw: enemyYaw, groupId: 1 }, { shuriken: stubShuriken }, level);
    sim.add(foe);
  }
  const events: { type: string; p: unknown }[] = [];
  for (const ev of ['swipe', 'chargeStart', 'chargeRelease', 'hit', 'assassinate'] as const) {
    sim.events.on(ev, (p) => events.push({ type: ev, p }));
  }
  const step = (down: Action[] = [], pressed: Action[] = [], released: Action[] = [], yaw = 0) => {
    const inp = scriptedInput(down, pressed, released, yaw);
    sim.step(inp, FIXED_DT);
    return { hud: player.hud(), builtHud: buildHudView(sim.actors, player, false), view: player.view() };
  };
  for (let i = 0; i < 15; i++) step();
  events.length = 0;
  return { sim, combat, player, foe, events, step };
}

describe('Touch single-button chargeAttack (Captain cde98da6 / ecd682c5)', () => {
  it('1. hold < full ring then release: no quick blow before wind-up; chargeStage is heavy; release strikes heavy aimed at dragged cameraYaw', () => {
    const { events, step } = makeRig();
    // Press chargeAttack at yaw=0, hold 0.30 s while dragging cameraYaw to 1.2 rad, then release
    let r = step(['chargeAttack'], ['chargeAttack'], [], 0);
    expect(r.hud.chargeStage).toBe('heavy');
    expect(r.builtHud.chargeStage).toBe('heavy');
    expect(r.hud.charge).toBe(0);
    expect(events.filter((e) => e.type === 'swipe')).toHaveLength(0);
    expect(events.filter((e) => e.type === 'chargeStart')).toHaveLength(1);

    for (let i = 0; i < Math.round(0.3 / FIXED_DT); i++) {
      r = step(['chargeAttack'], [], [], 1.2);
      expect(r.hud.chargeStage).toBe('heavy');
      expect(r.hud.charge).toBeGreaterThan(0);
      expect(r.hud.charge).toBeLessThan(1);
    }
    expect(events.filter((e) => e.type === 'swipe'), 'still no preliminary light swipe').toHaveLength(0);

    // Normal release → strikes heavy aimed at dragged yaw (1.2)
    r = step([], [], ['chargeAttack'], 1.2);
    expect(r.hud.chargeStage).toBeUndefined();
    expect(r.hud.charge).toBe(0);
    expect(r.view.anim).toBe('heavyAttack');
    expect(Math.abs(r.view.yaw - 1.2)).toBeLessThan(0.05);
    const swipes = events.filter((e) => e.type === 'swipe');
    expect(swipes).toHaveLength(1);
  });

  it('2. hold to full ring (0.80 s) then release: chargeStage flips heavy -> spin at charge === 1; release fires full spin with no quick blow', () => {
    const { events, step } = makeRig();
    step(['chargeAttack'], ['chargeAttack'], [], 0);
    let sawHeavy = false, sawSpin = false;
    for (let i = 0; i < Math.round((TOUCH_CHARGE_FULL + 0.05) / FIXED_DT); i++) {
      const r = step(['chargeAttack'], [], [], 0.7);
      if (r.hud.chargeStage === 'heavy') sawHeavy = true;
      if (r.hud.chargeStage === 'spin') {
        sawSpin = true;
        expect(r.builtHud.chargeStage).toBe('spin');
        expect(r.hud.charge).toBe(1);
      }
    }
    expect(sawHeavy).toBe(true);
    expect(sawSpin).toBe(true);
    expect(events.filter((e) => e.type === 'swipe'), 'no preliminary light swipe').toHaveLength(0);

    const r = step([], [], ['chargeAttack'], 0.7);
    expect(r.hud.chargeStage).toBeUndefined();
    expect(r.hud.charge).toBe(0);
    const rel = events.filter((e) => e.type === 'chargeRelease');
    expect(rel).toHaveLength(1);
    expect((rel[0].p as { charge: number }).charge).toBe(1);
  });

  it('3. L -> L -> chargeAttack release (< full) triggers launcher, matching L -> L -> heavy', () => {
    const { events, step } = makeRig();
    // Light 1
    step(['attack'], ['attack'], [], 0);
    for (let i = 0; i < 10; i++) step();
    // Light 2
    step(['attack'], ['attack'], [], 0);
    for (let i = 0; i < 10; i++) step();
    // Hold chargeAttack briefly, then release before full ring
    step(['chargeAttack'], ['chargeAttack'], [], 0);
    for (let i = 0; i < 5; i++) step(['chargeAttack'], [], [], 0);
    const rel = step([], [], ['chargeAttack'], 0);
    expect(events.filter((e) => e.type === 'swipe')).toHaveLength(3);
    expect(rel.view.anim).toBe('launcher');
  });

  it('4. quick release within one tick (Input.setVirtual press+release inside a single step, and same-tick scriptedInput) strikes heavy cleanly', () => {
    // 4a. Real Input class: setVirtual(true) then setVirtual(false) before sample()
    const level = flatLevel();
    const sim = new Sim(level);
    const combat = new PlayerCombat({ shuriken: stubShuriken });
    const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
    sim.add(player);
    const swipes: unknown[] = [];
    sim.events.on('swipe', (p) => swipes.push(p));
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    try {
      const input = new Input();
      for (let i = 0; i < 15; i++) sim.step(input.sample(FIXED_DT), FIXED_DT);
      input.setVirtual({ chargeAttack: true }, { x: 0, y: 0 });
      input.setVirtual({ chargeAttack: false }, { x: 0, y: 0 });
      sim.step(input.sample(FIXED_DT), FIXED_DT);
      sim.step(input.sample(FIXED_DT), FIXED_DT);
      input.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(swipes).toHaveLength(1);
    expect(player.view().anim).toBe('heavyAttack');

    // 4b. Raw scriptedInput with pressed + released on the exact same step
    const rig = makeRig();
    const r = rig.step([], ['chargeAttack'], ['chargeAttack'], 0);
    expect(rig.events.filter((e) => e.type === 'swipe')).toHaveLength(1);
    expect(r.view.anim).toBe('heavyAttack');
  });

  it('5. cancel without a blow (Input.cancelTouchCharge -> neither down nor released) breaks off cleanly, while normal release still strikes', () => {
    const level = flatLevel();
    const sim = new Sim(level);
    const combat = new PlayerCombat({ shuriken: stubShuriken });
    const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
    sim.add(player);
    const blows: string[] = [];
    sim.events.on('swipe', () => blows.push('swipe'));
    sim.events.on('chargeRelease', () => blows.push('spin'));
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    try {
      const input = new Input();
      for (let i = 0; i < 15; i++) sim.step(input.sample(FIXED_DT), FIXED_DT);

      // Hold chargeAttack 0.35 s, then cancelTouchCharge() -> neither down nor released -> NO blow
      input.setVirtual({ chargeAttack: true }, { x: 0, y: 0 });
      for (let i = 0; i < 20; i++) sim.step(input.sample(FIXED_DT), FIXED_DT);
      expect(player.hud().chargeStage).toBe('heavy');
      input.cancelTouchCharge();
      for (let i = 0; i < 5; i++) sim.step(input.sample(FIXED_DT), FIXED_DT);
      expect(blows).toEqual([]);
      expect(player.hud().charge).toBe(0);
      expect(player.hud().chargeStage).toBeUndefined();

      // Subsequent normal hold + release still strikes
      input.setVirtual({ chargeAttack: true }, { x: 0, y: 0 });
      for (let i = 0; i < 10; i++) sim.step(input.sample(FIXED_DT), FIXED_DT);
      input.setVirtual({ chargeAttack: false }, { x: 0, y: 0 });
      sim.step(input.sample(FIXED_DT), FIXED_DT);
      expect(blows).toEqual(['swipe']);
      input.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('6. dodge and hurt break off both touch and desktop wind-up cleanly with no blow; jump keeps wind-up in both (identical exits)', () => {
    for (const mode of ['touch', 'desktop'] as const) {
      for (const how of ['dodge', 'hurt'] as const) {
        const rig = makeRig(how === 'hurt');
        if (mode === 'touch') {
          rig.step(['chargeAttack'], ['chargeAttack'], [], 0);
          for (let i = 0; i < 10; i++) rig.step(['chargeAttack'], [], [], 0);
          expect(rig.player.hud().chargeStage).toBe('heavy');
        } else {
          rig.step(['attack'], ['attack'], [], 0);
          for (let i = 0; i < Math.round(0.45 / FIXED_DT); i++) rig.step(['attack'], [], [], 0);
          rig.events.length = 0;
          expect(rig.player.view().anim).toBe('chargeWindup');
        }
        const held: Action = mode === 'touch' ? 'chargeAttack' : 'attack';
        if (how === 'dodge') rig.step([held, 'dodge'], ['dodge'], [], 0);
        else {
          deliverHit(rig.sim.context(scriptedInput([held], [], [], 0), FIXED_DT), rig.player, makeHit(rig.foe!, rig.player, { kind: 'enemySlash', damage: 10, knockback: 2 }));
          rig.step([held], [], [], 0);
        }
        const r = rig.step([], [], [held], 0);
        expect(r.hud.chargeStage, `${mode}/${how}: chargeStage cleared`).toBeUndefined();
        expect(r.hud.charge, `${mode}/${how}: charge cleared`).toBe(0);
        expect(rig.events.filter((e) => e.type === 'swipe' || e.type === 'chargeRelease'), `${mode}/${how}: no blow`).toHaveLength(0);
      }

      // Jump during wind-up keeps wind-up held in the air on BOTH touch and desktop
      const rig = makeRig();
      const held: Action = mode === 'touch' ? 'chargeAttack' : 'attack';
      if (mode === 'touch') {
        rig.step(['chargeAttack'], ['chargeAttack'], [], 0);
        for (let i = 0; i < 10; i++) rig.step(['chargeAttack'], [], [], 0);
      } else {
        rig.step(['attack'], ['attack'], [], 0);
        for (let i = 0; i < Math.round(0.45 / FIXED_DT); i++) rig.step(['attack'], [], [], 0);
      }
      expect(rig.player.view().anim).toBe('chargeWindup');
      const r = rig.step([held, 'jump'], ['jump'], [], 0);
      expect(r.view.anim, `${mode}/jump: wind-up stays held across jump`).toBe('chargeWindup');
    }
  });

  it('9. nothing is faster by touch than by keys (spin, heavy, launcher, heavy riposte timings >= desktop)', () => {
    const TOUCH_DELAY = 0.2;
    // 9a. Full spin: finger-down (0.20 s) + TOUCH_CHARGE_FULL (0.80 s) >= desktop COMBAT.chargeFull (1.00 s)
    const deskSpin = makeRig();
    deskSpin.step(['attack'], ['attack'], [], 0);
    let deskFullAt = -1;
    for (let k = 1; k <= 80; k++) {
      const r = deskSpin.step(['attack'], [], [], 0);
      if (deskFullAt < 0 && r.hud.charge >= 1 - 1e-6) { deskFullAt = k * FIXED_DT; break; }
    }
    const touchSpin = makeRig();
    touchSpin.step(['chargeAttack'], ['chargeAttack'], [], 0);
    let touchFullAt = -1;
    for (let k = 1; k <= 80; k++) {
      const r = touchSpin.step(['chargeAttack'], [], [], 0);
      if (touchFullAt < 0 && r.hud.charge >= 1 - 1e-6) { touchFullAt = TOUCH_DELAY + k * FIXED_DT; break; }
    }
    expect(touchFullAt, 'touch full spin >= desktop full spin').toBeGreaterThanOrEqual(deskFullAt - 1e-6);

    // 9b. Heavy startup: desktop key press vs touch quick-release (after 0.20 s hold) -> identical startup, so total >= desktop + 0.20 s
    const activeTick = (mode: 'desktop' | 'touch', chain2: boolean) => {
      const rig = makeRig();
      if (chain2) {
        rig.step(['attack'], ['attack'], [], 0);
        for (let i = 0; i < 10; i++) rig.step();
        rig.step(['attack'], ['attack'], [], 0);
        for (let i = 0; i < 10; i++) rig.step();
      }
      if (mode === 'desktop') rig.step(['heavy'], ['heavy'], [], 0);
      else rig.step([], ['chargeAttack'], ['chargeAttack'], 0);
      for (let k = 1; k <= 40; k++) {
        const r = rig.step();
        if (r.view.attackPhase === 'active') return (mode === 'touch' ? TOUCH_DELAY : 0) + k * FIXED_DT;
      }
      return Infinity;
    };
    const dHeavy = activeTick('desktop', false), tHeavy = activeTick('touch', false);
    const dLaunch = activeTick('desktop', true), tLaunch = activeTick('touch', true);
    expect(tHeavy, 'touch heavy >= desktop heavy').toBeGreaterThanOrEqual(dHeavy + TOUCH_DELAY - 1e-6);
    expect(tLaunch, 'touch launcher >= desktop launcher').toBeGreaterThanOrEqual(dLaunch + TOUCH_DELAY - 1e-6);
    console.log(`[touch-charge] parity: fullSpin desk=${deskFullAt.toFixed(3)}s touch=${touchFullAt.toFixed(3)}s | heavy desk=${dHeavy.toFixed(3)}s touch=${tHeavy.toFixed(3)}s | launcher desk=${dLaunch.toFixed(3)}s touch=${tLaunch.toFixed(3)}s`);
  });

  it('10. while winding up, touch is as slow and as exposed as desktop wind-up (same chargeMoveSpeed, invulnerable=false, same HP lost on hit)', () => {
    const measure = (mode: 'desktop' | 'touch') => {
      const rig = makeRig(true, { x: 0, y: 0, z: 4.0 });
      const held: Action = mode === 'touch' ? 'chargeAttack' : 'attack';
      if (mode === 'touch') {
        rig.step(['chargeAttack'], ['chargeAttack'], [], 0);
      } else {
        rig.step(['attack'], ['attack'], [], 0);
        for (let i = 0; i < Math.round(0.35 / FIXED_DT); i++) rig.step(['attack'], [], [], 0);
      }
      let maxSpd = 0;
      let everInvuln = false;
      for (let i = 0; i < 20; i++) {
        const r = rig.step([held, 'forward'], [], [], 0);
        const spd = Math.hypot(r.view.vel.x, r.view.vel.z);
        if (spd > maxSpd) maxSpd = spd;
        if (r.view.invulnerable) everInvuln = true;
      }
      const hpBefore = rig.player.hp();
      deliverHit(rig.sim.context(scriptedInput([held], [], [], 0), FIXED_DT), rig.player, makeHit(rig.foe!, rig.player, { kind: 'enemySlash', damage: 10, knockback: 2 }));
      const hpLost = hpBefore - rig.player.hp();
      return { maxSpd, everInvuln, hpLost };
    };
    const d = measure('desktop'), t = measure('touch');
    expect(t.everInvuln, 'touch wind-up grants no invulnerability').toBe(false);
    expect(d.everInvuln).toBe(false);
    expect(t.hpLost, 'touch wind-up takes identical hit damage').toBe(d.hpLost);
    expect(t.hpLost).toBeGreaterThan(0);
    expect(t.maxSpd, 'touch wind-up capped at COMBAT.chargeMoveSpeed').toBeLessThanOrEqual(COMBAT.chargeMoveSpeed + 0.05);
    expect(Math.abs(t.maxSpd - d.maxSpd), 'touch & desktop wind-up speed match').toBeLessThan(0.05);
  });

  it('7. contextual assassination tap executes silent kill, never enters charge wind-up', () => {
    const rig = makeRig(true, { x: 0, y: 0, z: 1.5 }, 0);
    rig.step(['sneak'], ['sneak'], [], 0);
    const pre = rig.step(['sneak'], [], [], 0);
    expect(pre.hud.prompt).toBe('Assassinate');
    rig.step(['sneak', 'attack'], ['attack'], [], 0);
    expect(rig.events.filter((e) => e.type === 'assassinate')).toHaveLength(1);
    expect(rig.events.filter((e) => e.type === 'chargeStart')).toHaveLength(0);
  });

  it('8. desktop inputs (attack, heavy, charge-spin, dodge): step-for-step deterministic and chargeStage stays absent', () => {
    const runDesktop = () => {
      const rig = makeRig(true, { x: 0, y: 0, z: 2.0 });
      const trace: string[] = [];
      for (let k = 0; k < 180; k++) {
        const down: Action[] = [];
        const pressed: Action[] = [];
        const released: Action[] = [];
        if (k === 5 || k === 18 || k === 32) { down.push('attack'); pressed.push('attack'); }
        if (k === 60) { down.push('heavy'); pressed.push('heavy'); }
        if (k === 100) { down.push('attack'); pressed.push('attack'); }
        if (k > 100 && k < 165) down.push('attack');
        if (k === 165) released.push('attack');
        const r = rig.step(down, pressed, released, 0);
        expect(r.hud.chargeStage).toBeUndefined();
        trace.push(`${r.view.anim}:${r.view.attackPhase ?? '-'}:${r.hud.charge.toFixed(3)}`);
      }
      return { trace, events: rig.events.map((e) => e.type) };
    };
    const a = runDesktop(), b = runDesktop();
    expect(a).toEqual(b);
    expect(a.events).toContain('swipe');
    expect(a.events).toContain('chargeRelease');
  });
});
