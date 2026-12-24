// ARROW-HOLD RULE (Captain + Mechanics Lead, 24 Dec): an 'enemyArrow' hitting a climbing, hanging, or mantling player
// costs 1 heart and starts mercy invulnerability without breaking his hold or moving him. Slashes still knock him off,
// fatal arrows still kill him, and ground arrows still stagger him as before.
import { describe, expect, it } from 'vitest';
import type { HitInfo, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const arrowHit = (damage = 1): HitInfo => ({
  damage,
  knockback: { x: 0, y: 2, z: -6 },
  pos: { x: 0, y: 2, z: 0 },
  heavy: false,
  attackerId: 901,
  kind: 'enemyArrow',
});

const slashHit = (): HitInfo => ({
  damage: 1,
  knockback: { x: 0, y: 2, z: -6 },
  pos: { x: 0, y: 2, z: 0 },
  heavy: false,
  attackerId: 902,
  kind: 'enemySlash',
});

function reachHang(h = 3.0) {
  const wall: Solid = { id: 9700, box: box3(-5, -0.5, 0, 5, h, 2), material: 'stone' };
  const r = rig({ x: 0, y: 0, z: -0.6 }, { yaw: 0, level: flatLevel([wall]) });
  for (let k = 0; k < 60 && r.p.body.mode !== 'ledgeHang'; k++) {
    r.step(inp({ yaw: 0, down: ['forward', 'jump'], pressed: k === 0 ? ['jump'] : [] }));
  }
  expect(r.p.body.mode).toBe('ledgeHang');
  return r;
}

function reachClimb() {
  const wall: Solid = { id: 9701, box: box3(-5, -0.5, 0, 5, 12, 2), material: 'vine', climbable: true };
  const r = rig({ x: 0, y: 0, z: -0.8 }, { yaw: 0, level: flatLevel([wall]) });
  for (let k = 0; k < 80 && r.p.body.mode !== 'climb'; k++) {
    r.step(inp({ yaw: 0, down: ['forward'], pressed: k === 5 ? ['jump'] : [] }));
  }
  expect(r.p.body.mode).toBe('climb');
  for (let k = 0; k < 15; k++) r.step(inp({ yaw: 0, down: ['forward'] }));
  expect(r.p.body.mode).toBe('climb');
  return r;
}

describe('arrow-hold rule: enemyArrow never knocks a climbing, hanging, or mantling player off the wall', () => {
  it('hanging (ledgeHang): enemyArrow costs 1 heart + mercy time and keeps him on the wall, 20/20', () => {
    for (let i = 0; i < 20; i++) {
      const r = reachHang(3.0 + (i % 5) * 0.08);
      const hp0 = r.p.hp();
      const pos0 = { ...r.p.pos };
      const res = r.p.receiveHit(arrowHit(1), r.sim.context(inp({}), FIXED_DT));
      expect(res.applied).toBe(true);
      expect(r.p.hp()).toBe(hp0 - 1);
      expect(r.p.body.mode).toBe('ledgeHang');
      expect(Math.hypot(r.p.pos.x - pos0.x, r.p.pos.z - pos0.z)).toBeLessThan(0.01);
      // Mercy invulnerability rejects an immediate follow-up arrow
      const second = r.p.receiveHit(arrowHit(1), r.sim.context(inp({}), FIXED_DT));
      expect(second.applied).toBe(false);
    }
  });

  it('climbing (climb): enemyArrow costs 1 heart + mercy time and keeps him climbing, 20/20', () => {
    for (let i = 0; i < 20; i++) {
      const r = reachClimb();
      const hp0 = r.p.hp();
      const res = r.p.receiveHit(arrowHit(1), r.sim.context(inp({}), FIXED_DT));
      expect(res.applied).toBe(true);
      expect(r.p.hp()).toBe(hp0 - 1);
      expect(r.p.body.mode).toBe('climb');
      r.step(inp({ yaw: 0, down: ['forward'] }));
      expect(r.p.body.mode).toBe('climb');
    }
  });

  it('pull-over in progress (mantle): enemyArrow costs 1 heart and does not undo the mantle', () => {
    const r = reachHang(3.0);
    for (let k = 0; k < 20 && r.p.body.mode !== 'mantle'; k++) r.step(inp({ yaw: 0, down: ['forward'] }));
    expect(r.p.body.mode).toBe('mantle');
    const hp0 = r.p.hp();
    const res = r.p.receiveHit(arrowHit(1), r.sim.context(inp({}), FIXED_DT));
    expect(res.applied).toBe(true);
    expect(r.p.hp()).toBe(hp0 - 1);
    expect(r.p.body.mode).toBe('mantle');
  });

  it('a slash on the same wall knocks him off as today', () => {
    const r = reachClimb();
    const res = r.p.receiveHit(slashHit(), r.sim.context(inp({}), FIXED_DT));
    expect(res.applied).toBe(true);
    expect(r.p.body.mode).toBe('hurt');
  });

  it('a fatal enemyArrow on the wall kills him', () => {
    const r = reachClimb();
    const res = r.p.receiveHit(arrowHit(r.p.hp()), r.sim.context(inp({}), FIXED_DT));
    expect(res.applied).toBe(true);
    expect(res.killed).toBe(true);
    expect(r.p.alive()).toBe(false);
  });

  it('on the ground, enemyArrow staggers him into hurt mode as today', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    r.step(inp({}));
    expect(r.p.body.mode).toBe('ground');
    const res = r.p.receiveHit(arrowHit(1), r.sim.context(inp({}), FIXED_DT));
    expect(res.applied).toBe(true);
    expect(r.p.body.mode).toBe('hurt');
  });
});
