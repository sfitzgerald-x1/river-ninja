// THROW & DRAGON'S BREATH PREVIEW CADENCE (Captain 0d8d2221):
// 1. While not throwing or casting, trajectory preview runs every 3rd step and is kept in between (for both shuriken & Fire).
// 2. If the kept target dies, vanishes, or leaves reach, the mark goes out on the very next step.
// 3. At throw/cast press & release, preview runs afresh so every projectile flies identically to step-for-step baseline.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { flatLevel } from '../archer/testkit';
import { NinjaActor } from '../enemies/ninja';
import { createPlayer } from '../player';
import { deliverHit, makeHit } from '../shared/damage';
import { stubShuriken, TrainingDummy } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { PlayerCombat } from './playerCombat';

function rig(foePositions: { id: number; x: number; z: number }[], grantFire = false, stationary = false) {
  const level = flatLevel();
  const sim = new Sim(level);
  const thrown: { dir: { x: number; y: number; z: number }; t: number }[] = [];
  const combat = new PlayerCombat({
    shuriken: (ctx, spec) => {
      const sp = Math.hypot(spec.vel.x, spec.vel.y, spec.vel.z) || 1;
      thrown.push({ dir: { x: spec.vel.x / sp, y: spec.vel.y / sp, z: spec.vel.z / sp }, t: +sim.time.toFixed(4) });
      return stubShuriken(ctx, spec);
    },
  });
  if (grantFire) combat.grantAbility('fire');
  const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
  sim.add(player);
  const foes: (NinjaActor | TrainingDummy)[] = [];
  for (const fp of foePositions) {
    const f = stationary
      ? new TrainingDummy({ id: fp.id, pos: { x: fp.x, y: 0, z: fp.z }, yaw: Math.PI, hp: 999, awareness: 'alert' })
      : new NinjaActor({ id: fp.id, kind: 'ninja', pos: { x: fp.x, y: 0, z: fp.z }, yaw: Math.PI, groupId: 1 }, { shuriken: stubShuriken }, level);
    sim.add(f);
    foes.push(f);
  }
  const step = (down: Action[] = [], pressed: Action[] = [], yaw = 0) => {
    const inp = scriptedInput(down, pressed, [], yaw);
    inp.cameraPos = { x: -Math.sin(yaw) * 4, y: 2.2, z: -Math.cos(yaw) * 4 };
    inp.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    sim.step(inp, FIXED_DT);
    return { hud: player.hud(), inp };
  };
  for (let i = 0; i < 15; i++) step();
  return { sim, combat, player, foes, thrown, step };
}

describe('Throw & Fire preview cadence (Captain 0d8d2221)', () => {
  it('1. runs trajectory preview every 3rd step while idle (for both shuriken and Fire) while keeping the mark live', () => {
    const w = rig([{ id: 10, x: 0, z: 10 }], true, true);
    const before = w.combat.previewSweeps;
    for (let i = 0; i < 90; i++) {
      const { hud } = w.step();
      expect(hud.throwTarget, `step ${i}: mark stays live`).not.toBeNull();
    }
    const sweeps = w.combat.previewSweeps - before;
    // 2 weapons (shuriken + fire) × 30 fresh steps out of 90 = 60 sweeps (vs 180 every step)
    console.log(`[preview-cadence] 90 idle steps (shuriken+fire): sweeps=${sweeps} (vs 180 every-step baseline)`);
    expect(sweeps).toBe(60);
  });

  it('2. mark goes out on the very next step when kept target dies, vanishes, or leaves reach', () => {
    // 2a. Dies on an in-between step
    const a = rig([{ id: 11, x: 0, z: 10 }]);
    expect(a.step().hud.throwTarget).not.toBeNull();
    deliverHit(a.sim.context(scriptedInput([], [], [], 0), FIXED_DT), a.foes[0], makeHit(a.player, a.foes[0], { kind: 'heavy', damage: 999, knockback: 0 }));
    expect(a.step().hud.throwTarget, 'dead target clears mark at once').toBeNull();

    // 2b. Leaves throwAutoRange on an in-between step
    const b = rig([{ id: 12, x: 0, z: 10 }]);
    expect(b.step().hud.throwTarget).not.toBeNull();
    b.foes[0].pos.z = COMBAT.throwAutoRange + 5;
    expect(b.step().hud.throwTarget, 'out-of-reach target clears mark at once').toBeNull();

    // 2c. Becomes bodyless/untargetable (vanish) on an in-between step
    const c = rig([{ id: 13, x: 0, z: 10 }]);
    expect(c.step().hud.throwTarget).not.toBeNull();
    (c.foes[0] as unknown as { noBodyContact: boolean }).noBodyContact = true;
    expect(c.step().hud.throwTarget, 'vanished target clears mark at once').toBeNull();
  });

  it('3. pressing throw on an in-between step recomputes afresh and fires identically to an every-step sweep', () => {
    const w = rig([
      { id: 20, x: 0, z: 12 },
      { id: 21, x: 1.5, z: 8 },
      { id: 22, x: 0, z: -20 }, // behind player
      { id: 23, x: 0, z: 90 },  // far beyond max reach
    ], true);
    // Advance to an in-between step and press throw, verifying previewSweeps increments on that exact step
    w.step();
    const sBefore = w.combat.previewSweeps;
    w.step(['throw'], ['throw']);
    expect(w.combat.previewSweeps, 'throw press forces fresh preview sweep').toBeGreaterThan(sBefore);
    for (let i = 0; i < 20; i++) w.step();
    expect(w.thrown.length).toBe(1);
    expect(w.thrown[0].dir.z).toBeGreaterThan(0.9);
  });

  it('4. recorded fight with throws & Fire casts: every star & bolt flies along the exact same vector step-for-step regardless of preview cadence', () => {
    const play = (forceEveryStep: boolean) => {
      const w = rig([
        { id: 30, x: -1.2, z: 9 },
        { id: 31, x: 1.4, z: 13 },
        { id: 32, x: 0.2, z: 16 },
        { id: 33, x: 0, z: -18 },
        { id: 34, x: 0, z: 80 },
      ], true);
      const fireEvents: string[] = [];
      w.sim.events.on('throw', (e) => fireEvents.push(`${w.sim.time.toFixed(4)}:${e.vel.x.toFixed(4)},${e.vel.y.toFixed(4)},${e.vel.z.toFixed(4)}`));
      for (let k = 0; k < 180; k++) {
        if (forceEveryStep) (w.combat as unknown as { previewStep: number }).previewStep = 2; // next increment hits 3 (3 % 3 === 0 -> fresh every step)
        const pressed: Action[] = [];
        const down: Action[] = [];
        if (k === 10 || k === 41 || k === 73 || k === 106) { pressed.push('throw'); down.push('throw'); }
        if (k === 25 || k === 130) { pressed.push('ability2'); down.push('ability2'); }
        w.step(down, pressed, Math.sin(k * 0.03) * 0.25);
      }
      return { thrown: w.thrown.map((x) => `${x.t}:${x.dir.x.toFixed(6)},${x.dir.y.toFixed(6)},${x.dir.z.toFixed(6)}`), fireEvents };
    };
    const everyStep = play(true);
    const every3rd = play(false);
    expect(every3rd.thrown.length).toBeGreaterThanOrEqual(4);
    expect(every3rd).toEqual(everyStep);
  });

  it('5. alert enemy behind the player (>4 m) but in front of the camera (in the picture) is still marked and hit (Captain 9d4e9b28)', () => {
    const level = flatLevel();
    const sim = new Sim(level);
    const hits: number[] = [];
    sim.events.on('hit', (e) => hits.push(e.targetId));
    const combat = new PlayerCombat({ shuriken: stubShuriken });
    const player = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, combat });
    sim.add(player);
    // Enemy 5 m behind player (z = -5.0), camera at z = -8.5 looking +Z -> enemy is 3.5 m in front of camera, clearly on screen
    const foe = new TrainingDummy({ id: 77, pos: { x: 0.4, y: 0, z: -5.0 }, yaw: 0, hp: 999, awareness: 'alert' });
    sim.add(foe);
    const step = (down: Action[] = [], pressed: Action[] = []) => {
      const inp = scriptedInput(down, pressed, [], 0);
      inp.cameraPos = { x: 0, y: 2.5, z: -8.5 };
      inp.aimDir = { x: 0, y: -0.1, z: 1 };
      sim.step(inp, FIXED_DT);
      return player.hud();
    };
    for (let i = 0; i < 10; i++) step();
    const h = step();
    expect(h.throwTarget, 'enemy between camera and player is marked').not.toBeNull();
    expect(h.throwTarget!.z).toBeCloseTo(-5.0, 1);
    step(['throw'], ['throw']);
    for (let i = 0; i < 40; i++) step();
    expect(hits, 'thrown star hits the marked enemy behind the player').toContain(77);
  });
});
