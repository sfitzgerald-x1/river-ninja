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
  /** His head is up and his eyes are on the ninja: the one short sound he makes. */
  lookUp: 1.95,
  /** Shot A: raises his head on the seal (up at 2.0 s), and is seen a moment longer. */
  a: 2.4,
  /** Shot B: from behind him to the ninja. */
  b: 3.0,
  /** Shot C1: vanishes at the seal (hard cut at 3.6 s). */
  cVanish: 3.6,
  /** Shot C2: appears before the temple's gate. */
  cAppear: 4.2,
  /** Shot D: walks continuously from gate (z=893) at 1.60 m/s flat through z=895 to stair foot z=900 (4.2..8.575 s, grille shuts at 7.6 s),
   *  then climbs the lowest steps at 0.52 m/s XZ / 0.422764 m/s Y until 9.70 s (zero jump). */
  gateShut: 7.6,
  d: 9.7,
} as const;

/** Natural heavy walk speeds from Characters (m/s). */
export const OPENING_SHOGUN_WALK = { flat: 1.6, stairXZ: 0.52, stairY: 0.52 * (10 / 12.3) } as const;
/** Where the great temple stairs begin (z = 900, templeCourt.ts). */
const TEMPLE_STAIR_FOOT_Z = 900;

/** Build the Shogun's Shot D walk waypoints from his natural heavy pace (Characters `86b02ab7`, Captain `2d098201`),
 *  with zero hidden jump: walks continuously from `gate` (z = 893) to the stair foot (z = 900) and climbs the lowest steps. */
export function openingShogunWalk(gate: Vec3): readonly { readonly pos: Vec3; readonly at: number }[] {
  const flatDist = Math.max(0, TEMPLE_STAIR_FOOT_Z - gate.z); // 900 - 893 = 7.0 m
  const flatEnd = OPENING_TIMES.cAppear + flatDist / OPENING_SHOGUN_WALK.flat; // 4.2 + 4.375 = 8.575 s
  const stairDur = Math.max(0, OPENING_TIMES.d - flatEnd); // 1.125 s
  const dz = OPENING_SHOGUN_WALK.stairXZ * stairDur; // 0.585 m -> z = 900.585 (~2 treads up)
  const dy = OPENING_SHOGUN_WALK.stairY * stairDur; // 0.476 m
  return [
    { pos: { x: gate.x, y: gate.y, z: gate.z }, at: OPENING_TIMES.cAppear },
    { pos: { x: gate.x, y: gate.y, z: gate.z + flatDist }, at: flatEnd },
    { pos: { x: gate.x, y: gate.y + dy, z: gate.z + flatDist + dz }, at: OPENING_TIMES.d },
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
  const [aRaw, b, c1, c2Raw, dRaw] = opening.shots.map((s): OpeningShot => ({
    until: s.until,
    camPos: s.camPos.map(lifted),
    lookAt: s.lookAt.map(lifted),
    ...('fov' in s && s.fov !== undefined ? { fov: s.fov } : {}),
  }));
  // Shot C2 re-forms at z = 893 (2 m before the gate) so Shot D walks continuously through the gate and onto the lowest stairs with zero jump.
  const c2: OpeningShot = { ...c2Raw, camPos: [lifted([0, 70.2, 886.8])], lookAt: [lifted([0, 69.5, 893])] };
  // Shot D hangs low, closer past the stone lantern (z = 886..888, fov 38), so the Shogun fills ~1/3 of the picture's height from helmet horns to soles with the lantern out of frame.
  const d: OpeningShot = {
    ...dRaw,
    until: OPENING_TIMES.d,
    camPos: [lifted([0, 69.0, 886.0]), lifted([0, 69.0, 888.0])],
    lookAt: [lifted([0, 69.6, 895.0]), lifted([0, 70.1, 895.0])],
    fov: 38,
  };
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
    shots: [{ ...aRaw, until: OPENING_TIMES.a }, b, c1, c2, d], // (his face stays until his sound has been heard: the plan cuts away at 2.0 s)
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
  /** Called once when his head is up (t = 1.95 s). */
  onLookUp?(): void;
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
  let looked = false;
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
      if (!looked && elapsed >= OPENING_TIMES.lookUp - 1e-9) {
        looked = true;
        cfg.onLookUp?.();
      }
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
