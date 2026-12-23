// Boot progress (user: "We should show a loading screen to help signal progress"). Owned by the captain.
// The boot veil's ink stroke (game.html #boot-fill) fills in steps: as each long boot step STARTS, the stroke eases
// toward that step's end share over the step's typical length. It moves by a CSS transform transition, which the
// compositor runs even while the step blocks the main thread (the level build), so it creeps rather than freezes. The
// shares stop short of full: the last stretch completes when the player steps out of the ink swipe (main.ts hideBootVeil).
// Typical lengths are from the perf thread's cold-load breakdown (journey, production build, 2026-12-19); on a slower
// machine the stroke simply waits near the step's share until the next step starts.

export interface BootStep {
  /** Share of the stroke filled when this step ends (0..1). */
  to: number;
  /** Typical length of the step (ms): the transition's duration. */
  ms: number;
}

export const BOOT = {
  /** Building the level (journey ≈ 3.2 s, ascent ≈ 1.9 s). */
  level: { to: 0.55, ms: 3200 },
  /** Renderers, the scene and the enemies' paths (≈ 1.3 s). */
  scene: { to: 0.7, ms: 1300 },
  /** Character and forest models finishing their download (often already in, from the page's preloads). */
  models: { to: 0.86, ms: 2500 },
  /** The GPU warm-up (shader compiles) before the first frame. */
  warm: { to: 0.96, ms: 1500 },
} as const satisfies Record<string, BootStep>;

/** The stroke's next share when a step asks for `to` while it already aims at `current` (the element's `data-to`;
 *  NaN before anything set it): `to` if it moves forward, else null (leave it). The stroke never goes backwards, so a
 *  late write (game.html's pre-module creep after the module's first step) can't pull it back. */
export function fillTarget(current: number, to: number): number | null {
  return Number.isFinite(current) && current >= to ? null : to;
}
