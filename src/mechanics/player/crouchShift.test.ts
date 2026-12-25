// CROUCH + SHIFT STEALTH ROLL & FAST CROUCHED RUN (user, 25 Dec):
// "Sprinting/dodging while in crouch should not break crouch unless enemies are actively alerted.
//  The roll should stay stealthy with you being crouched after if you press shift while crouching."
import { describe, expect, it } from 'vitest';
import type { Awareness, Solid } from '../../core/contract';
import { BODY_SIZE, CROUCH_HEIGHT } from '../../core/contract';
import { box3 } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import { TrainingDummy } from '../shared/testing/stubs';
import { MOVE, STEALTH } from '../shared/tuning';
import { buildJourney } from '../../world/ascent/journey';
import { flatLevel } from './kickkit';
import { STEALTH_ROLL_COOLDOWN } from './motor';
import { inp, rig } from './testkit';

const STAND_H = BODY_SIZE.player.height;

class AwarenessDummy extends TrainingDummy {
  private aw: Awareness;
  constructor(id: number, pos: { x: number; y: number; z: number }, yaw: number, aw: Awareness) {
    super({ id, pos, yaw, awareness: aw });
    this.aw = aw;
  }
  setAwareness(aw: Awareness): void {
    this.aw = aw;
    (this as unknown as { state: Awareness }).state = aw;
  }
  override awareness(): Awareness { return this.aw; }
}

describe('crouch + Shift: stealth roll and fast crouched run (user, 25 Dec)', () => {
  it('tap Shift while crouched (unalerted): quiet roll (noise 0, sneaking true), fits under 1.3 m ceiling, and ends crouched', () => {
    const lowTunnel: Solid = { id: 1, box: box3(-3, 1.30, 1.5, 3, 2.5, 6.0), material: 'stone' };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([lowTunnel]) });
    for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
    expect(r.p.body.crouched).toBe(true);

    // Tap Shift to roll forward into the 1.3 m low tunnel (even when KeyC cleared down.sneak on dodge!)
    r.step(inp({ down: ['forward'], pressed: ['dodge'] }));
    expect(r.p.motor.mode).toBe('dodge');
    expect(r.p.body.stealthRoll).toBe(true);

    let maxNoise = 0, alwaysSneaking = true, maxHeight = 0;
    while (r.p.motor.mode === 'dodge') {
      const st = r.p.stealth();
      if (st.noiseRadius > maxNoise) maxNoise = st.noiseRadius;
      if (!st.sneaking) alwaysSneaking = false;
      if (r.p.body.height > maxHeight) maxHeight = r.p.body.height;
      r.step(inp({ down: ['forward'] }));
    }
    expect(maxNoise, 'stealth roll makes 0 noise on dry ground').toBe(STEALTH.noiseSneak);
    expect(alwaysSneaking, 'stealth roll keeps sneaking = true').toBe(true);
    expect(maxHeight, 'stealth roll stays at CROUCH_HEIGHT').toBeLessThanOrEqual(CROUCH_HEIGHT + 1e-6);
    expect(r.p.pos.z, 'rolled cleanly into the 1.3 m low tunnel').toBeGreaterThan(2.5);
    expect(r.p.body.crouched, 'ends crouched after stealth roll').toBe(true);

    // Walk clear of the 1.3 m ceiling, then pressing sneak stands up cleanly
    for (let k = 0; k < 90; k++) r.step(inp({ down: ['forward'] }));
    r.step(inp({ pressed: ['sneak'] }));
    r.step(inp({}));
    expect(r.p.body.crouched, 'pressing sneak stands up cleanly').toBe(false);
  });

  it('hold Shift while crouched (unalerted): stays crouched at 4.8 m/s with 3 m noise and counts as walking for eyes (sneaking false)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
    expect(r.p.body.crouched).toBe(true);

    for (let k = 0; k < 35; k++) r.step(inp({ down: ['sneak', 'sprint', 'forward'] }));
    const sp = Math.hypot(r.p.vel.x, r.p.vel.z);
    const st = r.p.stealth();
    expect(r.p.body.crouched, 'stays crouched while holding Shift unalerted').toBe(true);
    expect(r.p.body.height).toBeLessThanOrEqual(CROUCH_HEIGHT + 1e-6);
    expect(sp, 'faster than sneakSpeed (2.2) and slower than runSpeed (8.5)').toBeGreaterThan(MOVE.sneakSpeed + 1.5);
    expect(sp).toBeLessThan(MOVE.runSpeed - 1.5);
    expect(st.noiseRadius, 'noise is walk-level (3 m), quieter than run (7 m)').toBe(STEALTH.noiseWalk);
    expect(st.sneaking, 'crouched run counts as walking for eyes (not sneaking)').toBe(false);
  });

  it('silent kill straight out of a stealth roll works behind an unaware sentry', () => {
    const combat = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]), combat: combat.combat });
    const sentry = new AwarenessDummy(501, { x: 0, y: 0, z: 5.4 }, 0, 'unaware');
    r.sim.add(sentry);

    for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
    r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
    let assassinated = false;
    r.sim.events.on('assassinate', () => { assassinated = true; });
    // Roll ends crouched right behind the unaware sentry; press Attack straight out of the roll!
    while (r.p.motor.mode === 'dodge') r.step(inp({ down: ['forward', 'sneak'] }));
    expect(r.p.body.crouched, 'still crouched straight out of the stealth roll').toBe(true);
    expect(r.p.stealth().noiseRadius, '0 noise on the very first frame out of stealth roll').toBe(STEALTH.noiseSneak);
    expect(r.p.stealth().sneaking, 'sneaking = true on the very first frame out of stealth roll').toBe(true);
    for (let k = 0; k < 25; k++) {
      r.step(inp({ down: ['forward', 'sneak'], pressed: k === 1 ? ['attack'] : [] }));
      if (assassinated) break;
    }
    expect(assassinated, 'assassination triggers straight out of stealth roll').toBe(true);
  });

  it('actively alerted enemy breaks crouch on Shift (full combat dodge & sprint); suspicious, searching, and distant (> 35 m) enemies do NOT', () => {
    for (const [label, dist, aw] of [
      ['suspicious nearby', 8, 'suspicious'],
      ['searching nearby', 8, 'searching'],
      ['alert far away (45 m)', 45, 'alert'],
    ] as [string, number, Awareness][]) {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      r.sim.add(new AwarenessDummy(601, { x: 0, y: 0, z: dist }, Math.PI, aw));
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll, `${label} must still do stealth roll`).toBe(true);
      while (r.p.motor.mode === 'dodge') r.step(inp({ down: ['forward', 'sneak'] }));
      expect(r.p.body.crouched, `${label} must end crouched`).toBe(true);
    }

    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      r.sim.add(new AwarenessDummy(602, { x: 0, y: 0, z: 10 }, Math.PI, 'alert'));
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll, 'alerted enemy -> normal combat dodge').toBe(false);
      expect(r.p.stealth().noiseRadius, 'combat dodge keeps full run noise (7 m)').toBe(STEALTH.noiseRun);
      let iframes = 0;
      while (r.p.motor.mode === 'dodge') {
        if (r.p.body.dodgeInvulnerable) iframes++;
        r.step(inp({ down: ['forward'] }));
      }
      expect(iframes, 'combat dodge keeps full i-frame window').toBeGreaterThan(10);
      expect(r.p.body.crouched, 'combat dodge exits standing').toBe(false);
      expect(r.p.body.height).toBeCloseTo(STAND_H, 2);

      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      for (let k = 0; k < 30; k++) r.step(inp({ down: ['sneak', 'sprint', 'forward'] }));
      expect(r.p.body.crouched, 'holding Shift while alerted breaks crouch').toBe(false);
      expect(Math.hypot(r.p.vel.x, r.p.vel.z)).toBeGreaterThan(MOVE.runSpeed);
    }
  });

  it('if an enemy becomes alerted mid-roll, the stealth roll finishes as it began (quiet & crouched) and the NEXT Shift breaks crouch', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    const foe = new AwarenessDummy(701, { x: 0, y: 0, z: 10 }, Math.PI, 'unaware');
    r.sim.add(foe);
    for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
    r.step(inp({ down: ['forward'], pressed: ['dodge'] }));
    expect(r.p.body.stealthRoll).toBe(true);

    for (let k = 0; k < 5; k++) r.step(inp({ down: ['forward'] }));
    foe.setAwareness('alert');
    while (r.p.motor.mode === 'dodge') {
      expect(r.p.body.stealthRoll, 'mid-roll alert does not flip the roll in flight').toBe(true);
      r.step(inp({ down: ['forward'] }));
    }
    expect(r.p.body.crouched, 'stealth roll still finishes crouched').toBe(true);

    for (let k = 0; k < 40; k++) r.step(inp({}));
    r.step(inp({ down: ['forward'], pressed: ['dodge'] }));
    expect(r.p.body.stealthRoll, 'next Shift press while alerted is a normal combat dodge').toBe(false);
    for (let k = 0; k < 40 && (r.p.motor.mode as string) === 'dodge'; k++) r.step(inp({ down: ['forward'] }));
    expect(r.p.body.crouched, 'stands up after the alerted dodge').toBe(false);
  });

  it('C-toggle + alerted Shift + release Shift: clearSneak clears the toggle so he stays standing and never drops back into crouch in a fight', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    r.sim.add(new AwarenessDummy(801, { x: 0, y: 0, z: 10 }, Math.PI, 'alert'));
    let cToggled = true;
    const withToggle = (spec: NonNullable<Parameters<typeof inp>[0]> = {}) => {
      const i = inp({ ...spec, down: [...(spec.down ?? []), ...(cToggled ? ['sneak' as const] : [])] });
      (i as { clearSneak?: () => void }).clearSneak = () => { cToggled = false; };
      return i;
    };
    // 1. Toggled crouched via C
    for (let k = 0; k < 5; k++) r.step(withToggle({}));
    expect(r.p.body.crouched).toBe(true);
    // 2. Hold Shift (sprint) while enemy is alert -> breaks crouch AND clears C toggle
    for (let k = 0; k < 15; k++) r.step(withToggle({ down: ['sprint', 'forward'] }));
    expect(cToggled, 'clearSneak cleared the C toggle').toBe(false);
    expect(r.p.body.crouched).toBe(false);
    // 3. Release Shift -> stays standing (does NOT drop back into crouch!)
    for (let k = 0; k < 15; k++) r.step(withToggle({ down: ['forward'] }));
    expect(r.p.body.crouched, 'releasing Shift in a fight stays standing').toBe(false);
  });

  it('stealth-roll repeat cooldown (STEALTH_ROLL_COOLDOWN) + 0.2 s early-tap buffer + alerted combat dodge immediate + mid-roll i-frames + 20 m rolling time', () => {
    const cdTicks = Math.round(STEALTH_ROLL_COOLDOWN * 60);
    const earlyTick = cdTicks - 9; // 0.15 s before cooldown ends (inside 0.2 s buffer)
    const blockedTick = cdTicks - 21; // 0.35 s before cooldown ends (outside 0.2 s buffer)
    // 1. Cooldown blocks repeat outside buffer; early tap in last 0.2 s fires automatically when cooldown ends
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      const foe = new AwarenessDummy(802, { x: 0, y: 0, z: 12 }, Math.PI, 'unaware');
      r.sim.add(foe);
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll).toBe(true);
      let iframes = 0;
      let ticks = 1;
      while (r.p.motor.mode === 'dodge') {
        if (r.p.body.dodgeInvulnerable) iframes++;
        r.step(inp({ down: ['forward', 'sneak'] }));
        ticks++;
      }
      expect(iframes, 'stealth roll keeps i-frames if noticed mid-roll').toBeGreaterThan(10);
      while (ticks < blockedTick) { r.step(inp({ down: ['forward', 'sneak'] })); ticks++; }
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] })); ticks++;
      expect(r.p.motor.mode, 'cannot chain stealth rolls outside buffer').toBe('ground');
      while (ticks < earlyTick) { r.step(inp({ down: ['forward', 'sneak'] })); ticks++; }
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] })); ticks++;
      expect(r.p.motor.mode, 'still waiting during buffer').toBe('ground');
      let firedAt = -1;
      for (let k = 0; k < 15; k++) {
        r.step(inp({ down: ['forward', 'sneak'] })); ticks++;
        if ((r.p.motor.mode as string) === 'dodge') { firedAt = ticks; break; }
      }
      expect(firedAt, 'buffered early Shift tap fires right when cooldown ends').toBeGreaterThanOrEqual(cdTicks);
      expect(firedAt).toBeLessThanOrEqual(cdTicks + 3);
    }

    // 2. Alerted combat dodge bypasses stealthRollCd immediately
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      const foe = new AwarenessDummy(803, { x: 0, y: 0, z: 12 }, Math.PI, 'unaware');
      r.sim.add(foe);
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      while (r.p.motor.mode === 'dodge') r.step(inp({ down: ['forward', 'sneak'] }));
      for (let k = 0; k < 25; k++) r.step(inp({ down: ['forward', 'sneak'] })); // well inside 1.0 s wait
      foe.setAwareness('alert');
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.motor.mode, 'alerted combat dodge bypasses stealthRollCd immediately').toBe('dodge');
      expect(r.p.body.stealthRoll).toBe(false);
    }

    // 3. Measure 20 m of chained silent rolling (with 1.0 s cooldown)
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      let ticks = 0;
      while (r.p.pos.z < 20 && ticks < 600) {
        r.step(inp({ down: ['forward', 'sneak'], pressed: ticks % 6 === 0 ? ['dodge'] : [] }));
        ticks++;
      }
      const sec = ticks / 60;
      console.log(`ROLL_20M_1S: ${sec.toFixed(2)}s (avg ${(20 / sec).toFixed(2)} m/s)`);
      expect(sec).toBeGreaterThan(3.0);
      expect(sec).toBeLessThan(6.0);
    }
  });

  it('stealth roll never turns into a slide (neither physics nor anim) across all key combos on flat ground and on the torii slope at 1 s and 3 s', () => {
    const L = buildJourney(1);
    const check = (
      label: string,
      onSlope: boolean,
      shiftHoldTicks: number,
      wAfter: boolean,
      shiftAfter: boolean,
      sneakAfter: boolean,
      secondShiftAt = -1,
    ) => {
      const yaw = onSlope ? Math.PI : 0;
      const r = onSlope
        ? rig({ x: 27.0, y: 41.5, z: 316.5 }, { yaw, level: (lvl) => { Object.assign(lvl, L); } })
        : rig({ x: 0, y: 0, z: 0 }, { yaw, level: flatLevel([]) });
      for (let k = 0; k < 10; k++) r.step(inp({ yaw, down: ['sneak'] }));
      let heldDodge = 0;
      let stopTicks = -1;
      let rollEndedAt = -1;
      for (let k = 0; k < 60 * 3 + 30; k++) {
        const inShift = k < shiftHoldTicks || (k >= 24 && shiftAfter);
        const down: ('forward' | 'sneak' | 'dodge')[] = [];
        if (k < 24 || wAfter) down.push('forward');
        if (sneakAfter || k === 0) down.push('sneak');
        if (inShift) down.push('dodge');
        const pressed: ('dodge')[] = [];
        if (k === 0 || k === secondShiftAt) pressed.push('dodge');
        heldDodge = inShift ? heldDodge + 1 / 60 : 0;
        const i = inp({ yaw, down, pressed });
        i.held.dodge = heldDodge;
        r.step(i);
        if (k > 5 && rollEndedAt < 0 && r.p.motor.mode !== 'dodge') rollEndedAt = k;
        if (rollEndedAt >= 0) {
          expect(r.p.motor.mode, `${label} never enters slide mode`).not.toBe('slide');
          expect(r.p.view().anim, `${label} never plays slide anim`).not.toBe('slide');
          if (!wAfter && stopTicks < 0 && r.p.body.speedXZ() < 0.05) stopTicks = k - rollEndedAt;
        }
        if (k === 84 || k === 204) {
          const sp = r.p.body.speedXZ();
          if (!wAfter) {
            expect(sp, `${label} @${k === 84 ? '1s' : '3s'} stands still`).toBeLessThan(0.05);
            expect(r.p.view().anim).toBe('crouch');
          } else if (!shiftAfter) {
            expect(sp, `${label} @${k === 84 ? '1s' : '3s'} sneaks`).toBeCloseTo(MOVE.sneakSpeed, 1);
            expect(r.p.view().anim).toBe('sneak');
          } else {
            expect(sp, `${label} @${k === 84 ? '1s' : '3s'} crouch-runs`).toBeCloseTo(4.8, 1);
            expect(r.p.view().anim, `${label} crouch-run shows walking steps ('sneak'), never 'slide'`).toBe('sneak');
          }
        }
      }
      if (!wAfter) expect(stopTicks, `${label} stops within 0.2 s (12 ticks) after roll`).toBeLessThanOrEqual(12);
    };
    check('flat_none', false, 5, false, false, false);
    check('flat_W', false, 5, true, false, false);
    check('flat_W+Shift', false, 200, true, true, true);
    check('flat_Shift400ms', false, 24, true, false, true);
    check('slope_none', true, 5, false, false, false);
    check('slope_W+Shift', true, 200, true, true, true);
    check('flat_2ndShift_cd', false, 5, true, true, true, 40);
  }, 120_000);

  it('sprint + tap C (slide) + Shift held/released/pressed again: exits standing into sprint (C cleared) and matches main for 2 s', () => {
    // 1. Shift held continuously through slide and for 2 s after: stands up into sprint, C toggle cleared
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      let cToggled = false;
      const stepWith = (spec: { down?: ('forward' | 'sprint')[]; tapC?: boolean } = {}) => {
        if (spec.tapC) cToggled = !cToggled;
        const down: ('forward' | 'sprint' | 'sneak')[] = [...(spec.down ?? [])];
        if (cToggled) down.push('sneak');
        const i = inp({ down, pressed: spec.tapC ? ['sneak'] : [] });
        (i as { clearSneak?: () => void }).clearSneak = () => { cToggled = false; };
        r.step(i);
      };
      for (let k = 0; k < 30; k++) stepWith({ down: ['forward', 'sprint'] });
      stepWith({ down: ['forward', 'sprint'], tapC: true });
      expect(r.p.motor.mode, 'enters slide from sprint + C').toBe('slide');
      while (r.p.motor.mode === 'slide') stepWith({ down: ['forward', 'sprint'] });
      expect(cToggled, 'sprint-slide exit clears C toggle').toBe(false);
      // 2 s with Shift still held: standing sprint, never crouched
      for (let k = 0; k < 120; k++) {
        stepWith({ down: ['forward', 'sprint'] });
        expect(r.p.body.crouched, 'never stays crouched after sprint-slide with Shift held').toBe(false);
      }
      expect(r.p.body.speedXZ(), 'sprinting after slide').toBeGreaterThan(MOVE.runSpeed);
      // Release Shift for 0.5 s then press Shift again: still standing (not crouched!)
      for (let k = 0; k < 30; k++) stepWith({ down: ['forward'] });
      expect(r.p.body.crouched).toBe(false);
      for (let k = 0; k < 30; k++) stepWith({ down: ['forward', 'sprint'] });
      expect(r.p.body.crouched, 'later Shift does not find him crouched').toBe(false);
      expect(r.p.body.speedXZ()).toBeGreaterThan(MOVE.runSpeed);
    }

    // 2. Shift released during slide (C still toggled): ends crouched sneaking, same as main
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      let cToggled = false;
      const stepWith = (spec: { down?: ('forward' | 'sprint')[]; tapC?: boolean } = {}) => {
        if (spec.tapC) cToggled = !cToggled;
        const down: ('forward' | 'sprint' | 'sneak')[] = [...(spec.down ?? [])];
        if (cToggled) down.push('sneak');
        const i = inp({ down, pressed: spec.tapC ? ['sneak'] : [] });
        (i as { clearSneak?: () => void }).clearSneak = () => { cToggled = false; };
        r.step(i);
      };
      for (let k = 0; k < 30; k++) stepWith({ down: ['forward', 'sprint'] });
      stepWith({ down: ['forward', 'sprint'], tapC: true });
      while (r.p.motor.mode === 'slide') stepWith({ down: ['forward'] });
      for (let k = 0; k < 60; k++) stepWith({ down: ['forward'] });
      expect(r.p.body.crouched, 'with Shift released and C still toggled, stays crouched').toBe(true);
      expect(r.p.body.speedXZ()).toBeCloseTo(MOVE.sneakSpeed, 1);
    }
  });

  it('1.25 s stealth-roll cooldown cannot be bypassed by stand/crouch (C, C) or low-ledge hang', () => {
    // 1. C, C stand + re-crouch
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll).toBe(true);
      while (r.p.motor.mode === 'dodge') r.step(inp({ down: ['forward', 'sneak'] }));
      r.step(inp({ pressed: ['sneak'] }));
      r.step(inp({}));
      expect(r.p.body.crouched).toBe(false);
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'], pressed: k === 0 ? ['sneak'] : [] }));
      expect(r.p.body.crouched).toBe(true);
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.motor.mode, 'C, C cannot bypass stealthRollCd').toBe('ground');
    }
    // 2. Low-ledge hang + let go + crouch
    {
      const ledge: Solid = { id: 9201, box: box3(-4, 0, 5.2, 4, 2.2, 8), material: 'stone', tag: 'wall' };
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([ledge]) });
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll).toBe(true);
      while (r.p.motor.mode === 'dodge') r.step(inp({ down: ['forward', 'sneak'] }));
      // Jump to grab the low ledge, immediately let go and re-crouch (all well under 1.25 s)
      let hung = false;
      for (let k = 0; k < 30; k++) {
        r.step(inp({ down: ['forward'], pressed: k === 0 ? ['jump'] : [] }));
        if (r.p.motor.mode === 'ledgeHang') { hung = true; break; }
      }
      expect(hung, 'grabbed low ledge within 0.5 s').toBe(true);
      r.step(inp({ down: ['sneak'], pressed: ['sneak'] }));
      for (let k = 0; k < 15 && !r.p.motor.grounded; k++) r.step(inp({ down: ['sneak'] }));
      for (let k = 0; k < 3; k++) r.step(inp({ down: ['sneak'] }));
      expect(r.p.body.crouched).toBe(true);
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.motor.mode, 'low-ledge hang + drop cannot bypass stealthRollCd').toBe('ground');
    }
  });

  it('toggling crouch (C / touch Sneak) off mid-roll stands up at roll end if headroom allows, and stays crouched under a low ceiling', () => {
    // 1. Open ground: tap Sneak -> roll -> release Sneak 5 ticks into roll -> stands up cleanly when roll finishes
    {
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      expect(r.p.body.stealthRoll).toBe(true);
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['forward', 'sneak'] }));
      // Explicit Sneak toggle-off mid-roll produces released.sneak
      r.step(inp({ down: ['forward'], released: ['sneak'] }));
      expect(r.p.body.stealthRoll, 'mid-roll release does not interrupt the quiet roll').toBe(true);
      for (let k = 0; k < 45; k++) r.step(inp({ down: ['forward'] }));
      expect(r.p.motor.mode).toBe('ground');
      expect(r.p.body.crouched, 'stands up cleanly once roll finishes').toBe(false);
    }
    // 2. Under a low ceiling (1.3 m): stays crouched even if Sneak was toggled off mid-roll
    {
      const roof: Solid = { id: 9209, box: box3(-3, 1.3, -2, 3, 2.5, 10), material: 'stone', tag: 'roof' };
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([roof]) });
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['sneak'] }));
      r.step(inp({ down: ['forward', 'sneak'], pressed: ['dodge'] }));
      for (let k = 0; k < 5; k++) r.step(inp({ down: ['forward', 'sneak'] }));
      r.step(inp({ down: ['forward'], released: ['sneak'] }));
      for (let k = 0; k < 45; k++) r.step(inp({ down: ['forward'] }));
      expect(r.p.body.crouched, 'stays crouched under 1.3 m ceiling').toBe(true);
    }
  });
});
