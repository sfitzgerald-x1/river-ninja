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

  it('6. dodge, jump, and hurt break off touch wind-up cleanly with no blow, even when lifted afterwards', () => {
    for (const how of ['dodge', 'jump', 'hurt'] as const) {
      const rig = makeRig(how === 'hurt');
      rig.step(['chargeAttack'], ['chargeAttack'], [], 0);
      for (let i = 0; i < 10; i++) rig.step(['chargeAttack'], [], [], 0);
      expect(rig.player.hud().chargeStage).toBe('heavy');
      if (how === 'dodge') rig.step(['chargeAttack', 'dodge'], ['dodge'], [], 0);
      else if (how === 'jump') rig.step(['chargeAttack', 'jump'], ['jump'], [], 0);
      else {
        deliverHit(rig.sim.context(scriptedInput(['chargeAttack'], [], [], 0), FIXED_DT), rig.player, makeHit(rig.foe!, rig.player, { kind: 'enemySlash', damage: 10, knockback: 2 }));
        rig.step(['chargeAttack'], [], [], 0);
      }
      // Releasing afterwards produces no blow
      const r = rig.step([], [], ['chargeAttack'], 0);
      expect(r.hud.chargeStage, `${how}: chargeStage cleared`).toBeUndefined();
      expect(r.hud.charge, `${how}: charge cleared`).toBe(0);
      expect(rig.events.filter((e) => e.type === 'swipe' || e.type === 'chargeRelease'), `${how}: no blow`).toHaveLength(0);
    }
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
