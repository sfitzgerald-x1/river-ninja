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
  // OFF by default until src/mechanics/enemies/review3.test.ts B13 presses its combo in rhythm (its 10- / 12-frame
  // presses are mashes now); the bench's ALL ON tables measure it on
  rhythm: false,
  timedWindowStart: 0.1,
  timedWindowEnd: 0.22,
  timedStartupMul: 0.6,
  timedDamageMul: 1.25,
  mashStartupExtra: 0.05,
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
};
export type DepthConfig = typeof DEPTH;
/** Every switch off: today's sword (the bench's baseline). */
export const DEPTH_OFF: Partial<DepthConfig> = { whiffCost: false, rhythm: false, riposte: false };

/** How a swipe was pressed (rhythm) — 'normal' is the first swipe of a combo, an air swipe, or everything with rhythm off. */
export type SwipeRhythm = 'normal' | 'timed' | 'mash' | 'late' | 'riposte';

/**
 * The extra fields combat adds to `GameEvents.swipe` until the contract has them (proposal: `timed?: boolean`,
 * `rhythm?: SwipeRhythm`, `riposte?: boolean`). Renderers can read them already; they are optional.
 */
export interface SwipeEventExtra {
  rhythm: SwipeRhythm;
  timed: boolean;
  riposte: boolean;
}

/**
 * The local `swipeWindow` event shim (proposal for the contract: `swipeWindow { ownerId, duration }`): emitted when the
 * timed-swipe window opens, for the blade glint. `duration` = how long it stays open (s).
 */
export interface SwipeWindowEvent {
  ownerId: number;
  duration: number;
}

/** Start-up and active times of a swipe of `base` timings pressed with `rhythm` (what a player sees). */
export function swipeTiming(base: { startup: number; active: number }, rhythm: SwipeRhythm, cfg: DepthConfig = DEPTH): { startup: number; active: number } {
  const startup = rhythm === 'timed' ? base.startup * cfg.timedStartupMul : rhythm === 'mash' ? base.startup + cfg.mashStartupExtra : rhythm === 'riposte' ? cfg.riposteStartup : base.startup;
  return { startup, active: base.active };
}
