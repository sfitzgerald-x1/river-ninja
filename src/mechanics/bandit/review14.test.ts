// K8b.2 — the review of K8b.1: the flurry is only CHOSEN when its step-in can bring the first swing within reach (cover,
// a body or an edge between → he repositions round it, or answers with what reaches); a flurry whose first swing
// whiffs beyond reach ends into movement; a step shortened for a body re-validates its height at the final x / z.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { at, flatLevel, setup, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

describe('K8b.2: no flurry from a spot it cannot reach from', () => {
  it('the King pinned against a deck edge, the player 2.4 m away beyond it: 0 flurries from that spot in 10 s; he goes round and his flurry connects', () => {
    const deck = { id: 98_001, box: box3(-0.6, 0, 0, 0.6, 3.5, 1.0), material: 'wood' as const, tag: 'deck' };
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.85), yaw: 0, groupId: 9 }], at(0, 0, 1.55), flatLevel([deck]), Math.PI, { henchmen: false });
    const k = w.king();
    const start = { ...k.pos };
    w.run(0.05);
    const fromSpot: number[] = [];
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === k.id && e.kind === 'slash' && e.duration > 0.3 && distXZ(k.pos, start) < 0.3) fromSpot.push(w.sim.time);
    });
    let firstHit = -1;
    for (let i = 0; i < Math.round(10 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 1.55));
      w.step();
      if (firstHit < 0 && w.events('hit', (e) => e.attackerId === k.id && e.targetId === w.player.id).length) firstHit = w.sim.time;
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
    }
    console.log(`[k8b.2] deck edge: ${fromSpot.length} flurries from the pinned spot; first hit ${firstHit.toFixed(2)} s`);
    expect(fromSpot).toHaveLength(0);
    expect(firstHit).toBeGreaterThan(0);
  });
});

describe('K8b.2: a step shortened for a body keeps its footing', () => {
  it('King on a 1.1 m shelf ending at z 0, a seated guard below at z −1.23, the player at z −2.9: never embedded (the per-tick body check), and on the shelf or the floor', () => {
    const shelf = { id: 98_002, box: box3(-4, 0, 0, 4, 1.1, 5), material: 'wood' as const, tag: 'shelf' };
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 1.1, 0.04 + 0.8), yaw: Math.PI, groupId: 9 }, spawn(910, at(0, 0, -1.23), 0, { groupId: 9, rest: 'sit' })], at(0, 0, -2.9), flatLevel([shelf]), 0, { henchmen: false });
    w.run(0.02);
    const k = w.king();
    Object.assign(k.pos, at(0, 1.1, 0.04));
    k.debugStartAttack('flurry', w.ctx());
    const ys: string[] = [];
    for (let i = 0; i < 40; i++) {
      w.step(); // checkBodies throws if he is ever inside the shelf
      if (i < 8) ys.push(`${k.pos.z.toFixed(2)}/${k.pos.y.toFixed(2)}`);
      const onShelf = k.pos.z + 0.8 > 0 && k.pos.y > 1.05;
      const onFloor = k.pos.y < 0.05;
      expect(onShelf || onFloor).toBe(true);
    }
    console.log(`[k8b.2] shelf: z/y over the first eight tell ticks ${ys.join(' ')}`);
  });
});
