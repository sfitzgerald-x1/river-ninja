// V3 — THE BOSS ABILITIES (plan §11.3; numbers: shared ABILITY): Berserk (X), Ink Fire (R), Phase (F). This file holds
// their STATE and clocks only (charges, cooldowns, active effects) and the HUD view; PlayerCombat decides when a press
// is accepted, emits the events, spawns the fireball and folds the effects into its MotorDirective.
import type { AbilityId, AbilityView } from '../../core/contract';
import { ABILITY_ORDER } from '../../core/contract';
import { ABILITY } from '../shared/tuning';

const EPS = 1e-9;

export class AbilityState {
  private readonly unlockedSet = new Set<AbilityId>();
  // BERSERK: invincible for `duration`; the cooldown runs from the PRESS (the lead's ruling: up 5 s in every 30)
  berserkLeft = 0;
  berserkCd = 0;
  // FIRE: charges, one back every `recharge` (one at a time); `cooldown` between casts
  fireCharges: number = ABILITY.fire.charges;
  fireRecharge = 0;
  fireCd = 0;
  // PHASE: one charge spent in halves; full again `recharge` after the last use (a step, or the END of an invisibility)
  phaseCharge = 1;
  phaseSince = Infinity;
  /** Invisibility left (the still form). */
  stillLeft = 0;
  /** The step's blink (presence 0) left (its i-frames are timed on combat's clock). */
  vanishLeft = 0;

  unlocked(id: AbilityId): boolean {
    return this.unlockedSet.has(id);
  }
  grant(id: AbilityId): void {
    this.unlockedSet.add(id);
  }
  list(): readonly AbilityId[] {
    return ABILITY_ORDER.filter((id) => this.unlockedSet.has(id));
  }
  /** A new run: everything locked again, every clock reset. */
  clear(): void {
    this.unlockedSet.clear();
    this.refill();
  }
  /** The shrine bell: full charges, no cooldowns (active effects end). */
  refill(): void {
    this.berserkLeft = 0;
    this.berserkCd = 0;
    this.fireCharges = ABILITY.fire.charges;
    this.fireRecharge = 0;
    this.fireCd = 0;
    this.phaseCharge = 1;
    this.phaseSince = Infinity;
    this.stillLeft = 0;
    this.vanishLeft = 0;
  }

  /** Advance every clock by `dt` (sim seconds). */
  tick(dt: number): void {
    // BERSERK: the cooldown starts when the effect ENDS (lead's ruling: a 35 s cycle — 5 s on, 30 s recharging)
    if (this.berserkLeft > 0) {
      const left = this.berserkLeft;
      if (left <= dt + EPS) {
        this.endBerserk(); // still active here: endBerserk starts the cooldown
        this.berserkCd = Math.max(0, this.berserkCd - Math.max(0, dt - left));
      } else this.berserkLeft = left - dt;
    } else this.berserkCd = Math.max(0, this.berserkCd - dt);
    this.fireCd = Math.max(0, this.fireCd - dt);
    if (this.fireCharges < ABILITY.fire.charges) {
      this.fireRecharge -= dt;
      if (this.fireRecharge <= EPS) {
        this.fireCharges++;
        this.fireRecharge = this.fireCharges < ABILITY.fire.charges ? ABILITY.fire.recharge : 0;
      }
    }
    this.vanishLeft = Math.max(0, this.vanishLeft - dt);
    if (this.stillLeft > 0) {
      this.stillLeft = Math.max(0, this.stillLeft - dt);
      if (this.stillLeft <= EPS) this.endStill();
    }
    // A3: the refill runs from the last USE's press (a step, or the still form's activation) — also while invisible
    if (this.phaseCharge < 1) {
      this.phaseSince += dt;
      if (this.phaseSince >= ABILITY.phase.recharge - EPS) this.phaseCharge = 1;
    }
  }

  // ---- uses
  berserkReady(): boolean {
    return this.unlocked('berserk') && this.berserkLeft <= 0 && this.berserkCd <= EPS;
  }
  startBerserk(): void {
    this.berserkLeft = ABILITY.berserk.duration;
    this.berserkCd = 0; // (the cooldown starts when the effect ends)
  }
  /** The effect ends (its time, or cut short by death / respawn): the 30 s cooldown starts now. */
  endBerserk(): void {
    if (this.berserkLeft <= 0 && this.berserkCd > 0) return;
    const was = this.berserkLeft > 0;
    this.berserkLeft = 0;
    if (was) this.berserkCd = ABILITY.berserk.cooldown;
  }
  fireReady(): boolean {
    return this.unlocked('fire') && this.fireCharges >= 1 && this.fireCd <= EPS;
  }
  spendFire(): void {
    if (this.fireCharges >= ABILITY.fire.charges) this.fireRecharge = ABILITY.fire.recharge;
    this.fireCharges--;
    this.fireCd = ABILITY.fire.cooldown;
  }
  stepReady(): boolean {
    return this.unlocked('phase') && this.stillLeft <= 0 && this.phaseCharge >= ABILITY.phase.stepCost - EPS;
  }
  stillReady(): boolean {
    return this.unlocked('phase') && this.stillLeft <= 0 && this.phaseCharge >= ABILITY.phase.stillCost - EPS;
  }
  /** A3: commit a Phase step the MOTOR applied (half a charge, the refill from now, the blink). */
  spendStep(): void {
    this.phaseCharge = Math.max(0, this.phaseCharge - ABILITY.phase.stepCost);
    this.phaseSince = 0;
    this.vanishLeft = ABILITY.phase.vanish;
  }
  /** Phase steps the motor refused or did not answer (bench / tests): nothing was spent. */
  stepsRefunded = 0;
  refuseStep(): void {
    this.stepsRefunded++;
  }
  /** The still form: the whole charge; the refill runs from this press (full again ABILITY.phase.recharge later). */
  startStill(): void {
    this.phaseCharge = Math.max(0, this.phaseCharge - ABILITY.phase.stillCost);
    this.phaseSince = 0;
    this.stillLeft = ABILITY.phase.invisible;
  }
  /** The invisibility ends (attack, damage, hazard, time); the refill already runs from its press. */
  endStill(): void {
    this.stillLeft = 0;
  }

  /** AbilityView for all three, in ABILITY_ORDER (locked ones greyed). */
  views(): AbilityView[] {
    return ABILITY_ORDER.map((id): AbilityView => {
      const unlocked = this.unlocked(id);
      if (id === 'berserk')
        return { id, unlocked, cooldown: this.berserkCd, cooldownMax: ABILITY.berserk.cooldown, ...(this.berserkLeft > 0 ? { active: this.berserkLeft } : {}) };
      if (id === 'fire')
        return { id, unlocked, cooldown: this.fireCharges < ABILITY.fire.charges ? this.fireRecharge : 0, cooldownMax: ABILITY.fire.recharge, charges: this.fireCharges, chargesMax: ABILITY.fire.charges };
      const left = this.phaseCharge < 1 ? Math.max(0, ABILITY.phase.recharge - this.phaseSince) : 0;
      return { id, unlocked, cooldown: left, cooldownMax: ABILITY.phase.recharge, charges: this.phaseCharge, chargesMax: 1, ...(this.stillLeft > 0 ? { active: this.stillLeft } : {}) };
    });
  }
}
