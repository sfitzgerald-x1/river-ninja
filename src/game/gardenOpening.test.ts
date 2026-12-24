import { describe, expect, it } from 'vitest';
import { emptyInput } from '../core/input';
import { box3 } from '../core/math';
import { BossEntrance, type BossEntranceSpec } from './bossEntrance';
import { createGardenOpening, GARDEN_OPENING_ID, GARDEN_SPRING_GATE_ID, OPENING_TIMES, springGateSpec, type OpeningGateShot, type OpeningShot } from './gardenOpening';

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
    expect(entrance.skippable).toBe(true); // skipFirst: true works on first viewing
  });

  it('plays Shots A–D with hard cut at 3.6 s, fires vanish/appear/gateShut cues, and chains directly into Shot E without returning to player', () => {
    const { entrance, opening, events } = setup();
    const cam = { position: { x: 0, y: 2.5, z: 25 }, target: { x: 0, y: 1.5, z: 20 }, yaw: Math.PI };
    opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);

    // Shot A (0..2.0 s)
    entrance.step(1.0, emptyInput());
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[0].camPos[0]);

    // Shot B (2.0..3.0 s)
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

    // Shot D (4.2..8.7 s): gate shuts at 6.8 s after Shogun clears z = 895
    entrance.step(3.2, emptyInput()); // elapsed 6.9
    entrance.applyCamera(cam, null);
    expect(cam.position).toEqual(SHOTS[4].camPos[0]);
    expect(events).toEqual(['vanish', 'appear', 'gateShut']);
    expect(opening.gateShut).toBe(true);

    // At 8.7 s: chains directly into Shot E (Berserker) with NO return to player between them
    entrance.step(1.9, emptyInput()); // elapsed 8.8 >= 8.7 -> finishes A–D and starts Spring E immediately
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
    entrance.step(0.5, emptyInput());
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

  it('standalone walk-through without a battle: Shot D hard-cuts into Shot E (Spring gate opens at 0.35 s, fov 50), then returns behind player looking at Spring gate; skip gives the same end', () => {
    const gateShot: OpeningGateShot = {
      group: 1,
      until: 2,
      opens: 0.35,
      shot: { until: 2, camPos: [{ x: 96, y: 82.4, z: 878.4 }, { x: 98.5, y: 82.4, z: 879.2 }], lookAt: [{ x: 111.4, y: 82.6, z: 880 }], fov: 50 },
    };
    const run = (doSkip: boolean) => {
      const events: string[] = [];
      let opened = false;
      let opening!: ReturnType<typeof createGardenOpening>;
      const entrance = new BossEntrance({
        hooks: {
          onStep: (spec, progress) => {
            if (spec.id === GARDEN_OPENING_ID) opening.step(progress * spec.duration);
            else if (spec.id === GARDEN_SPRING_GATE_ID && !opened && progress * spec.duration >= gateShot.opens - 1e-9) {
              opened = true;
              events.push('door1Open');
            }
          },
          onEnd: (spec, skipped) => {
            if (spec.id === GARDEN_OPENING_ID) opening.finish(skipped);
            else if (spec.id === GARDEN_SPRING_GATE_ID && !opened) {
              opened = true;
              events.push('door1Open');
            }
          },
        },
      });
      opening = createGardenOpening(entrance, {
        trigger: TRIGGER,
        shots: SHOTS,
        onGateShut: () => events.push('gateShut'),
        onStartSpring: (skipped) => {
          entrance.trigger(springGateSpec(gateShot));
          if (skipped) {
            entrance.requestSkip();
            entrance.step(0, emptyInput(), true);
          }
        },
      });
      const cam = { position: { x: 31, y: 82.5, z: 851 }, target: { x: 31, y: 81.5, z: 856 }, yaw: 0, fov: 60 };
      opening.checkTrigger({ x: 0, y: 0, z: 20 }, true);
      entrance.step(0.5, emptyInput());
      entrance.applyCamera(cam, null);
      if (doSkip) {
        const skip = emptyInput();
        skip.pressed.jump = true;
        entrance.step(0.05, skip);
      } else {
        entrance.step(8.2, emptyInput()); // Shot D ends (8.7 s) -> chains straight into Shot E
        expect(entrance.current?.id).toBe(GARDEN_SPRING_GATE_ID);
        // At 0.2 s into Shot E: gate is still shut, fov is 50
        entrance.step(0.2, emptyInput());
        entrance.applyCamera(cam, null);
        expect(opened).toBe(false);
        expect(cam.fov).toBe(50);
        // At 0.4 s into Shot E: gate bursts open!
        entrance.step(0.2, emptyInput());
        expect(opened).toBe(true);
        // Finish Shot E + 0.5 s return glide
        entrance.step(2.2, emptyInput());
      }
      expect(entrance.active).toBe(false);
      entrance.applyCamera(cam, null);
      return { events, cam };
    };
    const wantYaw = Math.atan2(111.4 - 31, 880 - 856);
    const full = run(false);
    const skipped = run(true);
    expect(full.events).toEqual(['gateShut', 'door1Open']);
    expect(skipped.events).toEqual(['gateShut', 'door1Open']);
    expect(full.cam.yaw).toBeCloseTo(wantYaw, 5);
    expect(skipped.cam.yaw).toBeCloseTo(wantYaw, 5);
    expect(full.cam.fov).toBe(60);
    expect(skipped.cam.fov).toBe(60);
  });
});
