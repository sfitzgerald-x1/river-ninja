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

// ---------------------------------------------------------------- the boss reviewer's four (7803403), in the real hall
import type { Vec3 } from '../../../core/math';
import { GateController } from '../../../core/gates';
import { deliverHit, makeHit } from '../../shared/damage';
import { buildAscent } from '../../../world/ascent/build';
import { pastEngageBeat, pastPostRoar } from './testkit';

describe('the boss reviewer\'s four on 7803403 (the real hall)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type B = any;
  const L = buildAscent(1);
  const S = L.spawns.enemies.find((e) => e.boss === 'shogun' && e.fortId === 4)!;
  const C = L.forts.find((f) => f.id === 4)!.courtyard;
  const ox = C.min.x - 4, oz = C.min.z - 30, y = S.pos.y;
  const P = (x: number, z: number, h = 0) => at(ox + x, y + h + 0.002, oz + z); // pad coordinates (the reviewer's)
  const dist = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
  const create = (q: Vec3, stage = 1) => {
    const w = setupReal(P(22, 39), S, L, 0);
    const g = new GateController(w.sim);
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    if (stage === 2) { w.master.debugSetPhase(w.ctx(), 3); pastPostRoar(w); }
    Object.assign(w.player.pos, q);
    (w.player as B).body.vel = { x: 0, y: 0, z: 0 };
    return { w, g, m: w.master as B, p: w.player as B };
  };
  /** Holds the player grounded at q (kept alive) for `seconds`; his step landings (height over his floor, distance). */
  const hold = (q: Vec3, seconds: number, stage = 1, prep?: (m: B) => void) => {
    const { w, g, m, p } = create(q, stage);
    prep?.(m);
    let hits = 0;
    for (let k = 0; k < seconds * 60; k++) {
      Object.assign(p.pos, q); p.body.vel = { x: 0, y: 0, z: 0 };
      const hp = p.hp();
      w.step(); g.step();
      if (p.hp() < hp) hits++;
      p.health.hp = p.health.max;
    }
    const landings = w.events('teleport', (e) => e.phase === 'appear' && e.actorId === m.id).map((e) => ({ t: e.time, h: (e.p.to as Vec3).y - y, d: dist(q, e.p.to as Vec3) }));
    return { w, m, hits, landings, resets: w.events('bossDisengaged').length };
  };

  it('(1) a grounded player beside the end pillar (pad 10.52 / 49): he steps onto the BEAM next to him, never to a stale floor point', () => {
    const r = hold(P(10.52, 49, 5), 30);
    console.log('[perch] (1) landings', JSON.stringify(r.landings.map((l) => [+l.t.toFixed(2), +l.h.toFixed(2), +l.d.toFixed(2)])), 'hits', r.hits, 'resets', r.resets);
    expect(r.landings.length).toBeGreaterThan(0);
    expect(r.landings.every((l) => Math.abs(l.h - 5) < 0.2 && l.d < 2.6)).toBe(true); // every landing ON the beam beside him
    expect(r.hits).toBeGreaterThan(0);
    expect(r.resets).toBe(0);
  });

  it('(2) the walkable beam tip (pad 10.52 / 49.67), where no step spot fits: no reset (322 HP stays 322 or less); he answers it — bolts, from where they clear the edge', () => {
    // (a free player — not held in place: a bolt's knockback off the tip is an answer too)
    const { w, g, m, p } = create(P(10.52, 49.67, 5));
    m.health.hp = 322;
    let hits = 0, offTip = -1;
    for (let k = 0; k < 42 * 60; k++) {
      const hp = p.hp();
      w.step(); g.step();
      if (p.hp() < hp) hits++;
      p.health.hp = p.health.max;
      if (offTip < 0 && p.pos.y < y + 4) offTip = w.sim.time;
    }
    const casts = w.events('enemyTelegraph', (e) => e.kind === 'fire').length;
    console.log('[perch] (2) tip: hits', hits, 'off the tip at', offTip.toFixed(2), 'casts', casts, 'resets', w.events('bossDisengaged').length, 'his hp', m.hp());
    expect(w.events('bossDisengaged').length).toBe(0);
    expect(m.hp()).toBeLessThanOrEqual(322);
    expect(hits).toBeGreaterThan(0);
  });

  it('(3) STAGE 2 on the centre crossbeam (pad 22 / 41.5), where his usual rings fit: the first landing is the parent\'s (an original ring, 1.70 m), not a perch ring', () => {
    const r = hold(P(22, 41.5, 5), 12, 2);
    console.log('[perch] (3) stage 2 crossbeam landings', JSON.stringify(r.landings.map((l) => [+l.t.toFixed(2), +l.h.toFixed(2), +l.d.toFixed(2)])));
    expect(r.landings.length).toBeGreaterThan(0);
    expect(r.landings[0].d).toBeGreaterThanOrEqual(1.69); // the usual rings (1.7+), never 1.4 / 1.15 while one of them fits
    expect(Math.abs(r.landings[0].h - 5)).toBeLessThan(0.2);
  });

  it('(4) the thrown-hit cut is for a PERCHED player only: a player on the floor lands his shuriken on him stranded on a beam; a perched one does not', () => {
    for (const where of ['below', 'above'] as const) {
      const { w, g, m } = create(where === 'above' ? P(22, 41.5, 5) : P(22, 41.5));
      if (where === 'below') Object.assign(m.pos, P(22, 41.5, 5));
      m.stepCd = 99;
      for (let k = 0; k < 94; k++) { w.step(); g.step(); } // past the unreachable time (1.5 s)
      const res = deliverHit(w.ctx(), m, makeHit(w.player, m, { kind: 'shuriken', damage: 1, poiseDamage: 0, heavy: false, knockback: 0 }));
      console.log('[perch] (4)', where, 'applied', res.applied);
      expect(res.applied, where).toBe(where === 'below');
    }
  });
});
