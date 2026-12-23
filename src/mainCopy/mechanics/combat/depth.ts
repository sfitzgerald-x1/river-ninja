// COMBAT DEPTH (plan §10.3, player side): risk for the sword, each change behind a switch so the depth bench can
// measure it on and off (like the enemies' TACTICS). The Mechanics Lead promotes the numbers into shared COMBAT after
// review; until then they live here. Mutable on purpose: benches flip switches per variant.

export const DEPTH = {
  // A. WHIFFS COST — a swipe that damaged nothing and cut nothing by the end of its active frames gets a longer recovery
  // and cannot be dodge- or jump-cancelled at first. A swipe that connects keeps today's cancels. The spin: unchanged.
  whiffCost: true,
  whiffRecoverExtra: 0.12,
  whiffDodgeLock: 0.15,

  // B. RHYTHM — the next swipe pressed between timedWindowStart and timedWindowEnd after the current swipe's active
  // frames end is TIMED (faster start-up, more damage; only a timed third swipe is the heavy finisher). A press before
  // the window ('mash') still chains, slower; after it ('late') it is a plain swipe. The first swipe is always normal.
  // ON: B13 (enemies review3) presses its combo in the timed window since b58f2d6; a timed swipe keeps the full step
  // distance, so playing in rhythm never connects worse than mashing (footwork.test.ts)
  rhythm: true,
  timedWindowStart: 0.1,
  timedWindowEnd: 0.26, // 0.22 → 0.26 (review): a metronomic 2.8 presses / s lands its third press 0.7 ms past 0.22 (frame quantisation)
  timedStartupMul: 0.6,
  timedDamageMul: 1.25,
  mashStartupExtra: 0.08, // measured: 0.05 left SPAM winning 13/15 on 2 pips (4-squad); 0.08 → 9/15 on 1 pip, DECENT / SKILLED unchanged
  /** Damage of a mashed swipe (× its table damage); 1 = the design's "normal damage". */
  mashDamageMul: 1,

  // C. PERFECT-DODGE RIPOSTE — after a perfect dodge, the next swipe pressed within riposteWindow is a riposte: near-
  // instant, double damage, heavy, a longer lunge toward the nearest enemy; the combo then continues from step 2.
  riposte: true,
  riposteWindow: 0.6,
  riposteStartup: 0.03,
  riposteDamageMul: 2,
  /** Lunge speed cap (m/s) toward the riposte target (stops at strike distance), and how far away a target may be (m). */
  riposteStep: 24, // a dash: over its 0.11 s start-up + active it closes up to 2.6 m before the blade lands
  riposteRange: 4.5,

  // F. FOOT PLANT (user: "the character can slide on his feet towards the enemy, almost like you are on ice"): every
  // attack's forward travel is ONE front-loaded step — the whole distance inside the first `stepFrac` of start-up +
  // active (spin: of its active frames), on an ease-out curve (fastest at the push-off, zero speed at the plant) — and
  // then the body is PLANTED: zero commanded horizontal velocity for the rest of the swing and its whole recovery.
  // The distance per attack is unchanged (a timed swipe keeps the full distance); with a target the step still stops
  // at strike distance. While charging the body moves only by the player's own move input (charge move speed), and a
  // run-in brakes to it at `chargeBrake` m/s² (from a 12.5 m/s sprint to a stop in 0.125 s).
  footPlant: true,
  stepFrac: { swipe: [0.4, 0.4, 0.4] as [number, number, number], riposte: 0.8, spin: 0.4, sprint: 0.8 },
  /**
   * The riposte's dash keeps its 2.64 m reach on a gentler curve: over 0.8 of its start-up + active, a PLATEAU ease-out
   * (speed ∝ 1 − u^k, still zero at the plant) — peak (k + 1) / k × distance / time = 37.5 m/s (the quadratic curve at
   * 0.4 peaked at 120 m/s and moved 1.6 m in one tick).
   */
  riposteCurveK: 4,
  chargeBrake: 100,

  // C4. THROW AUTO-TARGET (plan §11.9): throws go to the lock, else the shared pickThrowTarget choice (led); off = the
  // old crosshair-biased throwDirection (kept for the before / after bench).
  throwAuto: true,

  // V1 (measured): a heavy that saw another press during its start-up / active frames has no H → L link — the link
  // rewards a deliberate follow-up, not alternating mash (MIXED-MASH 14 / 15 → see the STROKESVAR cohort).
  linkMashGuard: true,

  // §11.10a: a sprint / slide attack whose camera (or lock) bearing is more than this many degrees off the run's
  // velocity is refused — the press is a plain swipe, at the closest enemy in reach or else along the camera (Infinity: always turn and strike).
  specialRefuseDeg: 100,

  // V2.4: the slide cut's wedge follows the body, CLAMPED to ± this many degrees of the body's yaw on the cut's first
  // active frame (a crawl that snaps the yaw to the stick must not turn one cut into a 360° attack)
  slideCutTurnMax: 25,

  // THE OPENERS (lead's ruling, fair 12 m approach bench): a sprint slash that CONNECTED links into light two inside
  // the normal timed window (a whiff keeps the full recovery + the whiff costs) …
  sprintChain: true,
  // … with the push halved — overrides shared COMBAT.sprintAttack.knockback (9) until the lead promotes it (NaN: use
  // the shared number). The two land together: the link cannot connect after the full push.
  sprintKnockback: 4.5 as number,
  // a slide cut that CONNECTED links into light two the same way …
  slideChain: true,
  // … and the first sword hit on a KNOCKED-DOWN enemy deals × this, once per knockdown (1 = off; majors are never
  // knocked down)
  downedBonus: 1.25 as number,
};
export type DepthConfig = typeof DEPTH;
/** Every switch off: today's sword (the bench's baseline). */
export const DEPTH_OFF: Partial<DepthConfig> = { whiffCost: false, rhythm: false, riposte: false, footPlant: false, throwAuto: false, sprintChain: false, sprintKnockback: NaN, slideChain: false, downedBonus: 1 };

/**
 * The ease-out step: of a total `dist` covered over `T` s, the velocity that moves exactly s(t0 + dt) − s(t0) in the
 * step [t0, t0 + dt]. Default curve: s(τ) = dist · (1 − (1 − τ/T)²) (speed falling linearly to 0 at T, peak 2 · dist / T).
 * With `k`: the plateau ease-out, speed ∝ 1 − (τ/T)^k (peak (k + 1) / k · dist / T, zero at T).
 */
export function stepVelocity(dist: number, T: number, t0: number, dt: number, k?: number): number {
  if (dt <= 0 || T <= 0 || t0 >= T) return 0;
  return (stepDisplacement(dist, T, t0 + dt, k) - stepDisplacement(dist, T, t0, k)) / dt;
}

/** The step curve's displacement at time `tau` (0 … dist; `dist` from T on). See stepVelocity. */
export function stepDisplacement(dist: number, T: number, tau: number, k?: number): number {
  if (T <= 0) return dist;
  const u = Math.min(1, Math.max(0, tau / T));
  if (k === undefined) return dist * (1 - (1 - u) * (1 - u));
  return (dist * (u - Math.pow(u, k + 1) / (k + 1)) * (k + 1)) / k;
}

/** How a swipe was pressed (rhythm) — 'normal' is the first swipe of a combo, an air swipe, or everything with rhythm off. */
export type SwipeRhythm = 'normal' | 'timed' | 'mash' | 'late' | 'riposte';

/**
 * The fields combat puts on `GameEvents.swipe`: `timed` is in the contract; `rhythm` and `riposte` are extras until the
 * contract has them (proposal: `rhythm?: SwipeRhythm`, `riposte?: boolean`). Renderers can read them already.
 */
export interface SwipeEventExtra {
  rhythm: SwipeRhythm;
  timed: boolean;
  riposte: boolean;
}

/** Start-up and active times of a swipe of `base` timings pressed with `rhythm` (what a player sees). */
export function swipeTiming(base: { startup: number; active: number }, rhythm: SwipeRhythm, cfg: DepthConfig = DEPTH): { startup: number; active: number } {
  const startup = rhythm === 'timed' ? base.startup * cfg.timedStartupMul : rhythm === 'mash' ? base.startup + cfg.mashStartupExtra : rhythm === 'riposte' ? cfg.riposteStartup : base.startup;
  return { startup, active: base.active };
}
