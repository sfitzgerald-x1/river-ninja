// Fort gate support: bossEngaged on every engagement, paired with exactly one bossDisengaged (fight ended without his
// death) or the final bossDefeated; a closed gate (dynamic solid) is a wall for his thrust; the core GateController
// closes / opens the courtyard gate with his fights.
import { describe, expect, it } from 'vitest';
import type { GameEvents, HitInfo } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { PLAYER, SHOGUN } from '../shared/tuning';
import { BOSS_ID, harness, type Harness } from './testing';

const DT = FIXED_DT;
const steps = (s: number) => Math.round(s / DT);
const R = 0.85;
/** The courtyard fixture's gate opening (south wall, below the lintel). */
const GATE = box3(-3, 0, -16.5, 3, 4, -15);
type Fight = 'bossEngaged' | 'bossDisengaged' | 'bossDefeated';
const fights = (h: Harness) => h.log.filter((l) => l.type === 'bossEngaged' || l.type === 'bossDisengaged' || l.type === 'bossDefeated').map((l) => l.type as Fight);
const killPlayer = (h: Harness) => {
  const hz: HitInfo = { attackerId: 999, kind: 'hazard', damage: PLAYER.maxHp, knockback: { x: 0, y: 0, z: 0 }, pos: { ...h.player.pos }, heavy: false };
  deliverHit(h.ctx(), h.player, hz);
};

describe('bossEngaged / bossDisengaged pairing', () => {
  it('engage → leash → bossDisengaged → re-engage → bossEngaged again (order, counts, his ids)', () => {
    const h = harness({ player: { x: 0, y: 0, z: -8 } }); // inside, in view
    h.step(2);
    h.player.pos = { x: 0, y: 0, z: -25 }; // out through the gate
    h.step(steps(SHOGUN.leashTime) + 2);
    expect(h.boss.bossInfo().engaged).toBe(false);
    h.step(steps(1));
    h.player.pos = { x: 0, y: 0, z: -8 };
    h.step(2);
    expect(h.boss.bossInfo().engaged).toBe(true);
    expect(fights(h)).toEqual(['bossEngaged', 'bossDisengaged', 'bossEngaged']);
    for (const e of [...h.events('bossEngaged'), ...h.events('bossDisengaged')]) expect(e).toMatchObject({ enemyId: BOSS_ID, fortId: 1 });
  });

  it('player death mid-attack: one bossDisengaged at once; the respawned player in view starts a new engagement', () => {
    const h = harness({ player: { x: 0, y: 0, z: -2 } });
    h.boss.debugStartAttack('slam', h.ctx());
    h.step(5);
    killPlayer(h);
    h.step(1);
    expect(fights(h)).toEqual(['bossEngaged', 'bossDisengaged']);
    h.step(steps(PLAYER.respawnDelay + 0.5));
    expect(fights(h)).toEqual(['bossEngaged', 'bossDisengaged', 'bossEngaged']);
  });

  it('ghost mode mid-fight: one bossDisengaged, nothing more while ghosted', () => {
    const h = harness({ player: { x: 0, y: 0, z: -4 } });
    h.step(2);
    h.boss.debug.ignorePlayer = true;
    h.step(steps(10));
    expect(fights(h)).toEqual(['bossEngaged', 'bossDisengaged']);
  });

  it('defeat: bossDefeated once and no bossDisengaged', () => {
    const h = harness({ player: { x: 0, y: 0, z: -4 } });
    h.step(2);
    for (let i = 0; i < 20 && h.boss.alive(); i++) deliverHit(h.ctx(), h.boss, makeHit(h.player, h.boss, { kind: 'spin', damage: 100, poiseDamage: 0, knockback: 0 }));
    h.step(steps(8));
    expect(fights(h)).toEqual(['bossEngaged', 'bossDefeated']);
  });

  it('three leash cycles: every bossEngaged is answered by exactly one bossDisengaged', () => {
    const h = harness({ player: { x: 0, y: 0, z: -8 } });
    for (let c = 0; c < 3; c++) {
      h.player.pos = { x: 0, y: 0, z: -8 };
      h.step(3);
      h.player.pos = { x: 0, y: 0, z: -25 };
      h.step(steps(SHOGUN.leashTime) + 3);
    }
    expect(fights(h)).toEqual(['bossEngaged', 'bossDisengaged', 'bossEngaged', 'bossDisengaged', 'bossEngaged', 'bossDisengaged']);
  });
});

describe('a closed gate is a wall for his thrust', () => {
  const thrustAtGate = (closed: boolean) => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -9 }, player: { x: 0, y: 0, z: -26 } });
    if (closed) h.sim.physics.setDynamicSolids([{ id: 99_001, box: GATE, material: 'wood', tag: 'gate' }]); // test-only: the GateController owns it in the game
    h.boss.debugForcePhase(2, h.ctx());
    for (let n = 0; n < 200 && h.boss.view().anim === 'alerted'; n++) h.step(1);
    h.boss.debugStartAttack('thrust', h.ctx());
    const states = new Set<string>();
    let worst = Infinity;
    h.step(steps(SHOGUN.thrust.telegraph + SHOGUN.thrust.dashTime + 0.2), () => {
      states.add(h.boss.currentState());
      worst = Math.min(worst, h.boss.pos.z - R + 15);
    });
    return { states, worst };
  };

  it('closed: the thrust into the gate ends in a wall stun', () => {
    const r = thrustAtGate(true);
    expect(r.states.has('stun')).toBe(true);
  });

  it('open: the same thrust stops cleanly at the courtyard line (no stun)', () => {
    const r = thrustAtGate(false);
    expect(r.states.has('stun')).toBe(false);
    expect(r.worst).toBeGreaterThanOrEqual(-1e-6);
  });
});

describe('with the core GateController', () => {
  it('the gate closes when he engages and opens on the leash; a thrust at the closed gate stuns him', () => {
    const h = harness({ bossPos: { x: 0, y: 0, z: -9 }, player: { x: 0, y: 0, z: -12 } });
    h.sim.level.forts[0].gate = GATE;
    const gates = new GateController(h.sim);
    const gateEvents: GameEvents['gate'][] = [];
    h.sim.events.on('gate', (e) => gateEvents.push(e));
    const run = (n: number, each?: () => void) => {
      for (let k = 0; k < n; k++) {
        h.sim.step(emptyInput(), DT);
        gates.step();
        each?.();
      }
    };
    run(3);
    expect(h.boss.bossInfo().engaged).toBe(true);
    expect(gates.isClosed(1)).toBe(true);
    expect(gateEvents).toEqual([{ fortId: 1, closed: true }]);
    // bait a thrust at the closed gate: player just inside it
    h.boss.debugForcePhase(2, h.ctx());
    run(70);
    h.player.pos = { x: 0, y: 0, z: -14.5 };
    h.boss.debugStartAttack('thrust', h.ctx());
    const states = new Set<string>();
    run(steps(SHOGUN.thrust.telegraph) - 1);
    h.player.pos = { x: 6, y: 0, z: -14.5 }; // steps aside as the dash starts
    run(steps(SHOGUN.thrust.dashTime + 0.2), () => void states.add(h.boss.currentState()));
    expect(states.has('stun')).toBe(true);
    // leave through... nowhere: the player is teleported out; the leash opens the gate
    h.player.pos = { x: 0, y: 0, z: -25 };
    run(steps(SHOGUN.leashTime + SHOGUN.thrust.wallStun) + 5);
    expect(h.boss.bossInfo().engaged).toBe(false);
    expect(gates.isClosed(1)).toBe(false);
    expect(gateEvents).toEqual([
      { fortId: 1, closed: true },
      { fortId: 1, closed: false },
    ]);
  });
});
