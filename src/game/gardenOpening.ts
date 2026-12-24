// The Shogun's opening scene in the temple's garden (Garrison 3feecada / 1a0fbd7d):
//   Shot A (0.0 .. 2.0 s): he sits meditating on the seal and raises his head
//   Shot B (2.0 .. 3.0 s): from behind him to the ninja at the foot of the steps
//   Shot C (3.0 .. 3.6 s vanish at the seal, hard cut at 3.6 s -> 3.6 .. 4.2 s appear at the temple's gate)
//   Shot D (4.2 .. 6.7 s): right in front of the temple's gate, 3 m up; he goes through, the gate shuts behind him, and he climbs the stairs
//   Shot E: chains directly (no return to player) into Spring's Berserker entrance!
//
// Plays in full at most once per run (`seen.has(GARDEN_OPENING_ID)`). Skippable on the first viewing (`skipFirst: true`),
// jumping straight to Shot E with the temple gate shut. A save already inside/past the garden never starts it.
// After a death, stepping onto the same trigger at the bottom of the steps skips Shots A–D and starts Spring directly.

import type { GameEvents, Level } from '../core/contract';
import { box3, type Box3, type Vec3 } from '../core/math';
import { GARDEN_PLAN } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import type { BossEntrance, BossEntranceSpec } from './bossEntrance';

export const GARDEN_OPENING_ID = 'garden-shogun-opening';
export const GARDEN_SPRING_GATE_ID = 'garden-spring-gate';

/** Fallback Shot E values for a walk-through garden without a battle, used if `GARDEN_PLAN.opening.gate` is not yet on the base. */
const DEFAULT_OPENING_GATE = {
  group: 1 as const,
  until: 2,
  opens: 0.35,
  camPos: [[96, 70.4, 878.4], [98.5, 70.4, 879.2]] as readonly (readonly [number, number, number])[],
  lookAt: [[111.4, 70.6, 880]] as readonly (readonly [number, number, number])[],
  fov: 50,
};
/** s the camera glides back behind the player after Shot E finishes looking at Spring's gate. */
export const SPRING_GATE_RETURN_S = 0.5;

/** Shot boundary timestamps in seconds (Garrison 1a0fbd7d). */
export const OPENING_TIMES = {
  /** Shot A: raises his head on the seal. */
  a: 2.0,
  /** Shot B: from behind him to the ninja. */
  b: 3.0,
  /** Shot C1: vanishes at the seal (hard cut at 3.6 s). */
  cVanish: 3.6,
  /** Shot C2: appears before the temple's gate. */
  cAppear: 4.2,
  /** Shot D: walks at 1.60 m/s flat (4.2..7.325 s, clears gate z=895 at 6.70 s -> gate shuts at 6.80 s), then climbs visible upper stairs at 0.80 m/s XZ / 0.6504 m/s Y until 8.70 s. */
  gateShut: 6.8,
  d: 8.7,
} as const;

/** Natural heavy walk speeds from Characters (m/s). */
export const OPENING_SHOGUN_WALK = { flat: 1.6, stairXZ: 0.52, stairY: 0.52 * (10 / 12.3) } as const;

/** Build the Shogun's Shot D walk waypoints from his natural heavy pace (Characters `99de6208`), relative to his `gate` ground point (z = 891). */
export function openingShogunWalk(gate: Vec3): readonly { readonly pos: Vec3; readonly at: number }[] {
  const flatEnd = OPENING_TIMES.cAppear + 5 / OPENING_SHOGUN_WALK.flat; // 4.2 + 3.125 = 7.325 s
  const stairDur = OPENING_TIMES.d - flatEnd; // 1.375 s
  const stairZ0 = 18.6; // z = 909.6 (from gate z = 891): high enough above the shut gate
  const stairY0 = (10 * 9.6) / 12.3; // y = floor + 10*(909.6 - 900)/12.3 = floor + 7.805
  const dz = OPENING_SHOGUN_WALK.stairXZ * stairDur; // 0.715 m -> z = 910.315
  const dy = OPENING_SHOGUN_WALK.stairY * stairDur; // 0.581 m
  return [
    { pos: { x: gate.x, y: gate.y, z: gate.z }, at: OPENING_TIMES.cAppear },
    { pos: { x: gate.x, y: gate.y, z: gate.z + 5 }, at: flatEnd },
    { pos: { x: gate.x, y: gate.y + stairY0, z: gate.z + stairZ0 }, at: flatEnd },
    { pos: { x: gate.x, y: gate.y + stairY0 + dy, z: gate.z + stairZ0 + dz }, at: OPENING_TIMES.d },
  ];
}

export type OpeningShot = NonNullable<BossEntranceSpec['shots']>[number];

export interface OpeningGateShot {
  group: 1 | 2 | 3 | 4;
  until: number;
  opens: number;
  shot: OpeningShot;
}

/** The scene's places on the finished level. */
export interface OpeningPlaces {
  trigger: Box3;
  shots: [OpeningShot, OpeningShot, OpeningShot, OpeningShot, OpeningShot];
  /** Shot E for a walk-through garden without a battle: 2 s on Spring's gate, opening at `opens` s. */
  gateShot: OpeningGateShot;
  /** Where the Shogun sits: on top of the seal's stone. */
  seal: Vec3;
  /** Where he appears again: the point Shot C2 looks at, on the garden's floor before the temple's gate. */
  gate: Vec3;
}

/** m the trigger reaches under the garden's floor: feet that stand on it may be a hair lower. */
const UNDER_FLOOR = 0.1;

/** `GARDEN_PLAN.opening` on this level: the plan has the heights the palace was built at, `palaceLift` carries every one of them up. */
export function openingFromPlan(level: Level): OpeningPlaces {
  const { floor, seal, opening } = GARDEN_PLAN, up = palaceLift(level), ground = floor + up, t = opening.trigger;
  const lifted = ([x, y, z]: readonly [number, number, number]): Vec3 => ({ x, y: y + up, z });
  const [a, b, c1, c2, dRaw] = opening.shots.map((s): OpeningShot => ({
    until: s.until,
    camPos: s.camPos.map(lifted),
    lookAt: s.lookAt.map(lifted),
    ...('fov' in s && s.fov !== undefined ? { fov: s.fov } : {}),
  }));
  const d: OpeningShot = { ...dRaw, until: OPENING_TIMES.d };
  const rawGate = (opening as { gate?: typeof DEFAULT_OPENING_GATE }).gate ?? DEFAULT_OPENING_GATE;
  const gateShot: OpeningGateShot = {
    group: rawGate.group,
    until: rawGate.until,
    opens: rawGate.opens,
    shot: {
      until: rawGate.until,
      camPos: rawGate.camPos.map(lifted),
      lookAt: rawGate.lookAt.map(lifted),
      ...(rawGate.fov !== undefined ? { fov: rawGate.fov } : {}),
    },
  };
  const before = c2.lookAt[0];
  return {
    trigger: box3(t.x0, ground - UNDER_FLOOR, t.z0, t.x1, ground + t.up, t.z1),
    shots: [a, b, c1, c2, d],
    gateShot,
    seal: { x: seal.at[0], y: ground + seal.up, z: seal.at[1] },
    gate: { x: before.x, y: ground, z: before.z },
  };
}

/** Shot E spec for a walk-through garden without a battle: hard cut to Spring's gate for `until` s, then glide back behind the player facing it. */
export function springGateSpec(gateShot: OpeningGateShot): GameEvents['bossEntrance'] {
  return {
    id: GARDEN_SPRING_GATE_ID,
    keeperId: 0,
    camPos: gateShot.shot.camPos[0],
    lookAt: gateShot.shot.lookAt[0],
    duration: gateShot.until + SPRING_GATE_RETURN_S,
    shots: [gateShot.shot],
    skipFirst: true,
  };
}

/** Is he in the trigger seen from above, at any height: about to land in it, or standing there? */
export const overTrigger = ({ min, max }: Box3, p: Vec3): boolean => p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;

export interface OpeningConfig {
  /** Trigger box at the bottom of the entrance steps (player must be grounded inside it). */
  trigger: Box3;
  /** Five shots: A (0..2.0), B (2.0..3.0), C1 (3.0..3.6), C2 (3.6..4.2), D (4.2..6.7). */
  shots: readonly [OpeningShot, OpeningShot, OpeningShot, OpeningShot, OpeningShot];
  /** Actor ID of the meditating Shogun (0 if using a stand-in). */
  shogunId?: number;
  /** True when loading a save that is already inside the garden or past the temple gate (never plays). */
  alreadyPast?: boolean;
  /** Called once when the Shogun vanishes at the seal (t = 3.0 s), for `teleport` ('seatedShogun') VFX/actor. */
  onVanish?(): void;
  /** Called once when the Shogun appears before the temple's gate (t = 3.6 s). */
  onAppear?(): void;
  /** Called once when the Shogun passes through the temple gate (t = 5.0 s, or immediately on skip / repeat).
   *  Today's `barredGateShut` event (`state: 'shutting' | 'shut'`) shuts the visual gate behind him while `BarredGates` keeps it shut until victory. */
  onGateShut?(): void;
  /** Called once as Shot D ends (or immediately on skip, or directly on trigger after a death) to chain into Shot E (Spring's Berserker entrance, or the Spring gate shot when no battle is on the level). `skipped`: true when the player skipped Shots A–D. */
  onStartSpring(skipped?: boolean): void;
}

export interface GardenOpening {
  readonly active: boolean;
  readonly gateShut: boolean;
  /** Call once per fixed step while the player is alive and grounded. Triggers Shots A–D on first visit, or Spring directly after a death. */
  checkTrigger(feet: Vec3, grounded: boolean): boolean;
  /** Advance cue callbacks (`onVanish`, `onAppear`, `onGateShut`) while the opening scene plays; call from `BossEntrance.onStep`. */
  step(elapsed: number): void;
  /** Finish cues (shut gate if not yet shut) and chain into Spring; call from `BossEntrance.onEnd` when `spec.id === GARDEN_OPENING_ID`. */
  finish(skipped?: boolean): void;
  /** Reset per-attempt trigger latch on player death or battle reset (keeps `seen` in `BossEntrance` so Shots A–D never replay). */
  resetAttempt(): void;
}

function insideBox(b: Box3, p: Vec3): boolean {
  return p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;
}

/** Build the `GameEvents['bossEntrance']` spec for Shots A–D (`chain: true`, `skipFirst: true`). */
export function openingSpec(cfg: Pick<OpeningConfig, 'shots' | 'shogunId'>): GameEvents['bossEntrance'] {
  const first = cfg.shots[0];
  return {
    id: GARDEN_OPENING_ID,
    keeperId: cfg.shogunId ?? 0,
    camPos: first.camPos[0],
    lookAt: first.lookAt[0],
    duration: OPENING_TIMES.d,
    shots: [...cfg.shots],
    chain: true,
    skipFirst: true,
  };
}

export function createGardenOpening(entrance: BossEntrance, cfg: OpeningConfig): GardenOpening {
  if (cfg.alreadyPast) entrance.seen.add(GARDEN_OPENING_ID);
  let active = false;
  let triggered = !!cfg.alreadyPast;
  let vanished = false;
  let appeared = false;
  let shut = !!cfg.alreadyPast || entrance.seen.has(GARDEN_OPENING_ID);

  function ensureShut(): void {
    if (shut) return;
    shut = true;
    cfg.onGateShut?.();
  }

  return {
    get active() {
      return active;
    },
    get gateShut() {
      return shut;
    },
    checkTrigger(feet, grounded) {
      if (triggered || !grounded || !insideBox(cfg.trigger, feet)) return false;
      triggered = true;
      // Already seen (after a death in the same run): skip Shots A–D and open Spring directly from the bottom of the steps.
      if (entrance.seen.has(GARDEN_OPENING_ID)) {
        ensureShut();
        cfg.onStartSpring();
        return true;
      }
      active = true;
      entrance.trigger(openingSpec(cfg));
      return true;
    },
    step(elapsed) {
      if (!active) return;
      if (!vanished && elapsed >= OPENING_TIMES.b - 1e-9) {
        vanished = true;
        cfg.onVanish?.();
      }
      if (!appeared && elapsed >= OPENING_TIMES.cVanish - 1e-9) {
        appeared = true;
        cfg.onAppear?.();
      }
      if (!shut && elapsed >= OPENING_TIMES.gateShut - 1e-9) {
        ensureShut();
      }
    },
    finish(skipped = false) {
      if (!active) return;
      active = false;
      ensureShut();
      cfg.onStartSpring(skipped);
    },
    resetAttempt() {
      active = false;
      // If the save was already past the garden, never re-arm; otherwise allow the bottom-of-steps trigger to open Spring on the next attempt.
      triggered = !!cfg.alreadyPast;
    },
  };
}
