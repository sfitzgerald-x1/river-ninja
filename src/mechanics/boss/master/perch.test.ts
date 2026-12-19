// THE PERCH RULE (the Mechanics Lead's 2f06b358, the captain's ruling on the beam hole): in EVERY stage and phase a player
// perched on a top his shadow step reaches is answered by that step (after the unreachable time, 1.5 s; in phase 3 at
// once, as before) — never "unreachable", so never the 20 s reset; the disengage stays only for a perch he truly cannot
// answer (no top his body fits: latch.test's 1.2 m pillar). Fairness: a roll or a drop on the step's tell avoids its
// cut; a player knocked off takes nothing beyond the cut; he never lands with his body inside a solid.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { scriptedInput } from '../../../core/input';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, setup, setupReal, solid, templeHall } from './testkit';

// the fixture hall's beams: top 5.0, z 1.5 … 3.5 (and −3.5 … −1.5), x −12.6 … 12.6, over the pillar block
const ON_BEAM = at(2, 5.001, 2.5);
type Box = { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
const inside = (a: Box, b: Box, e = 0.002) =>
  a.min.x < b.max.x - e && a.max.x > b.min.x + e && a.min.y < b.max.y - e && a.max.y > b.min.y + e && a.min.z < b.max.z - e && a.max.z > b.min.z + e;

/** Until his step's tell starts (the frame he appears on the top); returns the tick, or −1. */
function untilStepTell(w: { step: (i?: ReturnType<typeof scriptedInput>) => unknown; master: ReturnType<typeof setup>['master'] }, max: number, input?: () => ReturnType<typeof scriptedInput>): number {
  for (let i = 0; i < max; i++) {
    w.step(input?.());
    if (w.master.debug().state === 'stepTell') return i;
  }
  return -1;
}

describe('the perch rule: a perched player is answered by his step in every stage, never reset', () => {
  it('STAGE 1, a player sitting on a beam: his step lands ON the beam after the unreachable time, inside no solid; no reset in 40 s', () => {
    const level = templeHall();
    const w = setup(ON_BEAM, masterSpawn(), level);
    w.run(0.05);
    engage(w);
    expect(w.master.debug().phase).toBe(1);
    const t0 = w.sim.time;
    const tick = untilStepTell(w, 60 * 8);
    expect(tick).toBeGreaterThan(0);
    const after = w.sim.time - t0;
    console.log('[perch] stage 1: his step tell', after.toFixed(2), 's after he went up; he stands at', JSON.stringify(w.master.pos));
    expect(after).toBeGreaterThanOrEqual(MASTER_AI.unreachableAfter);
    expect(after).toBeLessThanOrEqual(MASTER_AI.unreachableAfter + 2.5);
    expect(Math.abs(w.master.pos.y - 5.0)).toBeLessThan(0.1); // ON the beam's top
    const mb = w.master.bounds();
    expect(level.solids.some((s) => inside(mb, s.box))).toBe(false);
    // the player stays up there (the stub never falls): 40 s, no reset. ("unreachable" may flicker for a few ticks at the
    // end of his levitating cast — he is 2 m above his floor then, as for a player on the floor; it never lasts)
    let unreachable = 0;
    for (let i = 0; i < 60 * 40; i++) {
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 5; // (kept alive: only a RESET may disengage him)
      w.step();
      if ((w.master as unknown as { unreachable: boolean }).unreachable) unreachable++;
    }
    console.log('[perch] stage 1 beam: unreachable ticks in 40 s', unreachable);
    expect(w.events('playerDied').length).toBe(0);
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(unreachable).toBeLessThanOrEqual(30);
  });

  it('HE STRANDED on a beam with the player on the floor below (knocked off it): he steps DOWN to him after the unreachable time; no reset', () => {
    const level = templeHall();
    const w = setup(at(4, 0, 0), masterSpawn(), level);
    w.run(0.05);
    engage(w);
    Object.assign(w.master.pos, at(0.3, 5.0, 2.5)); // on the beam, as after his step up
    const t0 = w.sim.time;
    let downAt = -1;
    for (let i = 0; i < 60 * 30; i++) {
      (w.player as unknown as { health: { hp: number } }).health.hp = 5;
      w.step();
      if (downAt < 0 && w.master.pos.y < 1.0 && (w.master as unknown as { grounded: boolean }).grounded) downAt = w.sim.time - t0;
    }
    console.log('[perch] stranded: down on the floor', downAt.toFixed(2), 's after');
    expect(downAt).toBeGreaterThan(0);
    expect(downAt).toBeLessThanOrEqual(MASTER_AI.unreachableAfter + 3);
    expect(w.events('bossDisengaged').length).toBe(0);
  });

  it('a sitter on a 1 m brazier top (0.8 × 0.8, too narrow for him): never "unreachable", answered from the floor, no reset in 40 s', () => {
    const level = templeHall();
    level.solids.push(solid(box3(4.6, 0, -0.4, 5.4, 1.0, 0.4), 'stone', 'brazier'));
    const w = setup(at(5, 1.001, 0), masterSpawn(), level);
    w.run(0.05);
    engage(w);
    let unreachable = 0;
    for (let i = 0; i < 60 * 40; i++) {
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = 5; // (kept alive: only a RESET may disengage him)
      w.step();
      if ((w.master as unknown as { unreachable: boolean }).unreachable) unreachable++;
    }
    console.log('[perch] brazier top: unreachable ticks in 40 s', unreachable);
    expect(unreachable).toBeLessThanOrEqual(30);
    expect(w.events('playerDied').length).toBe(0);
    expect(w.events('bossDisengaged').length).toBe(0);
  });

  // FAIRNESS, with the real player on the beam: a roll / a drop on his step's tell, against standing in it
  const fair = (answer: 'roll' | 'drop' | 'none') => {
    const w = setupReal(ON_BEAM, masterSpawn(), templeHall());
    w.run(0.05);
    engage(w);
    const tick = untilStepTell(w, 60 * 8);
    expect(tick).toBeGreaterThan(0);
    const hp0 = w.player.hp();
    // the tell is 27 ticks; the roll's i-frames run 0.03–0.30 s after the press
    const away = Math.sign(w.player.pos.x - w.master.pos.x) >= 0 ? Math.PI / 2 : -Math.PI / 2; // along the beam, away from him
    const offBeam = 0; // yaw 0 = +z: off the beam's far edge (z 3.5)
    let minY = w.player.pos.y;
    let byCut = 0;
    for (let k = 1; k <= 60 * 3; k++) {
      const down: Action[] = [];
      const pressed: Action[] = [];
      let yaw = away;
      if (answer === 'roll' && k === 12) pressed.push('dodge');
      if (answer === 'roll' && k >= 12 && k <= 20) down.push('forward');
      if (answer === 'drop' && k <= 30) { down.push('forward'); yaw = offBeam; }
      w.step(scriptedInput(down, pressed, [], yaw));
      minY = Math.min(minY, w.player.pos.y);
      if (k === 45) byCut = hp0 - w.player.hp(); // (the cut resolves at tick 27 of its tell; afterwards he fights on)
    }
    // (the whole 3 s for the fall: only HIS hits may have cost anything — the motor has no fall damage)
    const fromHits = w.events('playerDamaged').reduce((a, e) => a + ((e.p as { amount?: number }).amount ?? 0), 0);
    return { lost: byCut, fell: minY < 4.0, totalLost: hp0 - w.player.hp(), fromHits };
  };
  it('a player who ROLLS on his step\'s tell takes nothing from its cut', () => {
    const r = fair('roll');
    console.log('[perch] roll', JSON.stringify(r));
    expect(r.lost).toBe(0);
  });
  it('a player who DROPS off the beam on his step\'s tell takes nothing (no cut, no fall damage)', () => {
    const r = fair('drop');
    console.log('[perch] drop', JSON.stringify(r));
    expect(r.fell).toBe(true);
    expect(r.lost).toBe(0);
    expect(r.totalLost).toBe(r.fromHits); // the 5 m drop itself costs nothing
  });
  it('a player who stands in it takes exactly the cut — knocked off or not, nothing for the fall', () => {
    const r = fair('none');
    console.log('[perch] none', JSON.stringify(r));
    expect(r.lost).toBe(2); // his plain step cut (stage 1)
    expect(r.totalLost).toBe(r.fromHits); // nothing beyond his hits, fall or not
  });
});
