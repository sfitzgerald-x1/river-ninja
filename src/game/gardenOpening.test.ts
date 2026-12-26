import { describe, expect, it } from 'vitest';
import { emptyInput } from '../core/input';
import { box3 } from '../core/math';
import { BossEntrance, type BossEntranceSpec } from './bossEntrance';
import { createGardenOpening, GARDEN_OPENING_ID, OPENING_TIMES, SPRING_GATE_RETURN_S, type OpeningShot } from './gardenOpening';
import mainText from './main.ts?raw';

// The garden's battle (gardenGroups.ts) and its wiring in main.ts land in other pieces: these rows are skipped until they are here, then run by themselves.
const groups = Object.values(import.meta.glob('./gardenGroups.ts', { eager: true }))[0] as { SceneOnlyEntrance: typeof BossEntrance } | undefined;
const NO_GROUPS = !groups;
const NOT_WIRED = !mainText.includes("from './gardenGroups'");

const SHOTS: readonly [OpeningShot, OpeningShot, OpeningShot, OpeningShot, OpeningShot] = [
  { until: OPENING_TIMES.a, camPos: [{ x: 0, y: 1.5, z: 10 }], lookAt: [{ x: 0, y: 1.8, z: 0 }] },
  { until: OPENING_TIMES.b, camPos: [{ x: 0, y: 2.2, z: -4 }], lookAt: [{ x: 0, y: 1.5, z: 20 }] },
  { until: OPENING_TIMES.cVanish, camPos: [{ x: 2, y: 2.0, z: 6 }], lookAt: [{ x: 0, y: 1.8, z: 0 }] },
  { until: OPENING_TIMES.cAppear, camPos: [{ x: 0, y: 2.0, z: -26 }], lookAt: [{ x: 0, y: 2.2, z: -34 }] },
  {
    until: OPENING_TIMES.d,
    camPos: [{ x: 0, y: 3.0, z: -28 }, { x: 0, y: 3.0, z: -28 }],
    lookAt: [{ x: 0, y: 2.5, z: -34 }, { x: 0, y: 7.5, z: -40 }],
  },
];

const TRIGGER = box3(-4, 0, 18, 4, 2, 22);
const SPRING_SPEC: BossEntranceSpec = {
  id: 'garden-berserker',
  keeperId: 3081,
  camPos: { x: 20, y: 0.72, z: 0 },
  lookAt: { x: 24, y: 1.55, z: 0 },
  duration: 2.3,
};

function setup(opts: { seen?: string[]; alreadyPast?: boolean } = {}) {
  const events: string[] = [];
  let opening!: ReturnType<typeof createGardenOpening>;
  const entrance = new BossEntrance({
    seen: opts.seen,
    hooks: {
      onStep: (spec, progress) => {
        if (spec.id === GARDEN_OPENING_ID) opening.step(progress * spec.duration);
      },
      onEnd: (spec) => {
        if (spec.id === GARDEN_OPENING_ID) opening.finish();
      },
    },
  });
  opening = createGardenOpening(entrance, {
    trigger: TRIGGER,
    shots: SHOTS,
    alreadyPast: opts.alreadyPast,
    onVanish: () => events.push('vanish'),
    onAppear: () => events.push('appear'),
    onGateShut: () => events.push('gateShut'),
    onStartSpring: () => {
      events.push('spring');
      entrance.trigger(SPRING_SPEC);
    },
  });
  return { entrance, opening, events };
}

describe('gardenOpening (Shogun opening scene A–D -> Spring E)', () => {
  it('ignores player above the steps or airborne; starts only grounded at the bottom of the steps', () => {
    const { entrance, opening } = setup();
    // Looking in from top of steps (y = 5, outside trigger)
    expect(opening.checkTrigger({ x: 0, y: 5, z: 20 }, true)).toBe(false);
    // Airborne inside trigger
    expect(opening.checkTrigger({ x: 0, y: 0.5, z: 20 }, false)).toBe(false);
    expect(entrance.active).toBe(false);
    // Grounded at bottom of steps -> starts Shots A–D
    expect(opening.checkTrigger({ x: 0, y: 0, z: 20 }, true)).toBe(true);
    expect(entrance.active).toBe(true);
    expect(entrance.current?.id).toBe(GARDEN_OPENING_ID);
    expect(entrance.skippable, 'locked during first 0.8 s').toBe(false);
    entrance.step(0.85, emptyInput());
    expect(entrance.skippable, 'skipFirst works after 0.8 s').toBe(true);
  });

  it('plays Shots A–D with hard cut at 3.6 s, fires vanish/appear/gateShut cues, and chains directly into Shot E without returning to player', () => {
    const { entrance, opening, events } = setup();
    const cam = { position: { x: 0, y: 2.5, z: 25 }, target: { x: 0, y: 1.5, z: 20 }, yaw: Math.PI };
    opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);

    // Shot A (0..2.4 s)
    entrance.step(1.0, emptyInput());
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[0].camPos[0]);

    // Shot B (2.4..3.0 s)
    entrance.step(1.5, emptyInput()); // elapsed 2.5
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[1].camPos[0]);

    // Shot C1 (3.0..3.6 s): vanish fires at 3.0 s
    entrance.step(0.7, emptyInput()); // elapsed 3.2
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[2].camPos[0]);
    expect(events).toEqual(['vanish']);

    // Hard cut at 3.6 s -> Shot C2 (3.6..4.2 s): appear fires at 3.6 s
    entrance.step(0.5, emptyInput()); // elapsed 3.7
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[3].camPos[0]);
    expect(events).toEqual(['vanish', 'appear']);

    // Shot D (4.2..9.7 s): gate shuts at 7.6 s after Shogun clears z = 895
    entrance.step(4.0, emptyInput()); // elapsed 7.7
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[4].camPos[0]);
    expect(events).toEqual(['vanish', 'appear', 'gateShut']);
    expect(opening.gateShut).toBe(true);

    // At 9.7 s: chains directly into Shot E (Berserker) with NO return to player between them
    entrance.step(2.1, emptyInput()); // elapsed 9.8 >= 9.7 -> finishes A–D and starts Spring E immediately
    expect(entrance.active).toBe(true);
    expect(entrance.current?.id).toBe(SPRING_SPEC.id);
    expect(events).toEqual(['vanish', 'appear', 'gateShut', 'spring']);
    // First frame of Shot E cuts straight into Berserker's camera (NOT player's z = 25)
    entrance.step(0.05, emptyInput());
    entrance.applyCamera(cam, null);
    expect(cam.position.x).toBeGreaterThan(19);
    expect(cam.target).toEqual(SPRING_SPEC.lookAt);

    // When Shot E ends, player gets their saved camera back cleanly
    entrance.step(2.3, emptyInput());
    expect(entrance.active).toBe(false);
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual({ x: 0, y: 2.5, z: 25 });
    expect(cam.target).toEqual({ x: 0, y: 1.5, z: 20 });
  });

  it('skipping on first viewing shuts the temple gate and jumps straight to Shot E', () => {
    const { entrance, opening, events } = setup();
    const cam = { position: { x: 0, y: 2.5, z: 25 }, target: { x: 0, y: 1.5, z: 20 }, yaw: Math.PI };
    opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);
    entrance.step(0.85, emptyInput()); // past SKIP_GUARD_S (0.8 s)
    entrance.applyCamera(cam, null);

    const skip = emptyInput();
    skip.pressed.jump = true;
    entrance.step(0.05, skip);
    expect(opening.gateShut).toBe(true);
    expect(events).toEqual(['gateShut', 'spring']);
    expect(entrance.active).toBe(true);
    expect(entrance.current?.id).toBe(SPRING_SPEC.id);
    expect(entrance.seen.has(GARDEN_OPENING_ID)).toBe(true);
  });

  it('plays once per run: after a death, stepping onto the bottom-of-steps trigger goes straight to Shot E', () => {
    const { entrance, opening, events } = setup({ seen: [GARDEN_OPENING_ID] });
    opening.resetAttempt();
    expect(opening.checkTrigger({ x: 0, y: 0, z: 20 }, true)).toBe(true);
    expect(events).toEqual(['spring']);
    expect(entrance.current?.id).toBe(SPRING_SPEC.id);
  });

  it('a save already inside the garden or behind the temple gate never starts the opening scene', () => {
    const { entrance, opening, events } = setup({ alreadyPast: true });
    expect(opening.checkTrigger({ x: 0, y: 0, z: 20 }, true)).toBe(false);
    expect(entrance.active).toBe(false);
    expect(events).toEqual([]);
    opening.resetAttempt();
    expect(opening.checkTrigger({ x: 0, y: 0, z: 20 }, true)).toBe(false);
  });

  it.skipIf(NO_GROUPS)('without a battle: Shot D ends behind the player, and so does a skip; nothing follows, and no gate opens', () => {
    const run = (doSkip: boolean) => {
      const events: string[] = [], played = new Set<string>();
      let doorOpenCalls = 0;
      let opening!: ReturnType<typeof createGardenOpening>;
      const entrance = new groups!.SceneOnlyEntrance({
        hooks: {
          onStart: (spec) => {
            played.add(spec.id);
            if (spec.id !== GARDEN_OPENING_ID) doorOpenCalls++; // (a gate only ever opened in a shot after the scene)
          },
          onStep: (spec, progress) => opening.step(progress * spec.duration),
          onEnd: (_spec, skipped) => opening.finish(skipped),
        },
      });
      opening = createGardenOpening(entrance, {
        trigger: TRIGGER,
        shots: SHOTS,
        onGateShut: () => events.push('gateShut'),
        onStartSpring: () => events.push('over'),
      });
      const home = { position: { x: 0, y: 2.5, z: 25 }, target: { x: 0, y: 1.5, z: 20 } };
      const cam = { ...structuredClone(home), yaw: 0, fov: 60 };
      opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);
      entrance.step(0.85, emptyInput()); // past SKIP_GUARD_S (0.8 s)
      entrance.applyCamera(cam, null);
      expect(cam.position).toEqual(SHOTS[0].camPos[0]);
      if (doSkip) {
        const skip = emptyInput();
        skip.pressed.jump = true;
        expect(entrance.step(0.05, skip)).toEqual({ skipped: true, ended: true });
      } else {
        // the end of Shot D: the camera sets out from it, and is on its way back half of SPRING_GATE_RETURN_S later
        entrance.step(OPENING_TIMES.d - 0.85, emptyInput());
        entrance.applyCamera(cam, null);
        expect(entrance.current?.id).toBe(GARDEN_OPENING_ID);
        expect(cam.position.z).toBeCloseTo(SHOTS[4].camPos[1].z, 5);
        entrance.step(SPRING_GATE_RETURN_S / 2, emptyInput());
        entrance.applyCamera(cam, null);
        expect(cam.position.z).toBeGreaterThan(SHOTS[4].camPos[1].z + 1);
        expect(cam.position.z).toBeLessThan(home.position.z - 1);
        expect(entrance.step(SPRING_GATE_RETURN_S, emptyInput()).ended).toBe(true);
      }
      expect(entrance.active).toBe(false);
      entrance.applyCamera(cam, null);
      // (nothing waits to begin after it either)
      entrance.step(1, emptyInput());
      expect(entrance.active).toBe(false);
      for (const k of ['x', 'y', 'z'] as const) {
        expect(cam.position[k], `behind him: ${k}`).toBeCloseTo(home.position[k], 5);
        expect(cam.target[k]).toBeCloseTo(home.target[k], 5);
      }
      expect(Math.abs(cam.yaw), 'looking the way Shot D looked').toBeCloseTo(Math.PI, 5);
      expect(cam.fov).toBe(60);
      expect(events).toEqual(['gateShut', 'over']);
      expect([...played]).toEqual([GARDEN_OPENING_ID]);
      expect(doorOpenCalls).toBe(0);
    };
    run(false);
    run(true);
  });

  it.skipIf(NOT_WIRED)("main.ts: only the battle in seasons ever moves a garden gate, and the scene without a battle has the controller above", () => {
    expect(mainText.match(/setGardenDoorOpen/g)).toHaveLength(1);
    expect(mainText).toContain('onDoorChange: (group, state) => world.setGardenDoorOpen?.(group, state)');
    expect(mainText).toContain('garden?.entrance ?? (court && openingPlaces ? new court.SceneOnlyEntrance(');
    expect(mainText).not.toContain('springGateSpec');
  });

  it('chain handoff gap (Garrison 6ea997a6): drawing a frame after every step has zero frames with entering=false between Shogun scene and Spring gate', () => {
    // WITH A BATTLE (chain: true): Shogun ends on step N, Spring triggers on step N+1; drawing after EVERY step keeps entering=true & holds Shogun last frame!
    const withBattle = new BossEntrance();
    const opening = createGardenOpening(withBattle, { trigger: TRIGGER, shots: SHOTS, onGateShut: () => undefined, onStartSpring: () => undefined });
    const cam = { position: { x: 0, y: 2, z: 18 }, target: { x: 0, y: 1.5, z: 22 }, yaw: 0 };
    const springCam = { x: 100, y: 82, z: 879 };
    const springLook = { x: 111, y: 82, z: 880 };
    opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);
    let sawChainingFrame = false;
    let springStarted = false;
    const enteringFrames: boolean[] = [];
    for (let step = 0; step < Math.ceil((OPENING_TIMES.d + 0.5) / 0.1); step++) {
      const { ended } = withBattle.step(0.1, emptyInput());
      const still = withBattle.active || ended;
      if (!still && !springStarted) {
        // Step N+1 (after Shogun ended on step N): battle opens Spring
        springStarted = true;
        withBattle.trigger({
          id: 'garden-berserker',
          keeperId: 3081,
          camPos: springCam,
          lookAt: springLook,
          duration: 1,
          shots: [{ until: 1, camPos: [springCam], lookAt: [springLook] }],
        });
      }
      // Draw a frame after EVERY single step (same entering formula as main.ts)
      const entering = withBattle.active || withBattle.chaining;
      enteringFrames.push(entering);
      withBattle.applyCamera(cam, null);
      if (withBattle.chaining) {
        sawChainingFrame = true;
        // Camera stayed on Shogun's Shot D end frame (-28), NOT snapped back to player (0, 2, 18)!
        expect(cam.position.z).toBeCloseTo(SHOTS[4].camPos[1].z, 1);
      }
      if (springStarted) break;
    }
    expect(sawChainingFrame, 'crossed the 1-step handoff gap').toBe(true);
    expect(springStarted, 'Spring entrance started on next step').toBe(true);
    expect(enteringFrames.every(Boolean), 'zero frames with entering=false between Shogun and Spring').toBe(true);
  });

  it.skipIf(NO_GROUPS)('chain handoff gap: without a battle he does return', () => {
    // WITHOUT A BATTLE (SceneOnlyEntrance): drops chain, so after Shot D + return glide, entering becomes false and camera returns to player!
    const noBattle = new groups!.SceneOnlyEntrance();
    const openingAlone = createGardenOpening(noBattle, { trigger: TRIGGER, shots: SHOTS, onGateShut: () => undefined, onStartSpring: () => undefined });
    const cam2 = { position: { x: 0, y: 2, z: 18 }, target: { x: 0, y: 1.5, z: 22 }, yaw: 0 };
    openingAlone.checkTrigger({ x: 0, y: 0, z: 20 }, true);
    noBattle.applyCamera(cam2, null);
    noBattle.step(OPENING_TIMES.d + SPRING_GATE_RETURN_S + 0.1, emptyInput());
    expect([noBattle.active, noBattle.chaining], 'returns cleanly without a battle').toEqual([false, false]);
    noBattle.applyCamera(cam2, null);
    expect(cam2.target).toEqual({ x: 0, y: 1.5, z: 22 });
  });
});
