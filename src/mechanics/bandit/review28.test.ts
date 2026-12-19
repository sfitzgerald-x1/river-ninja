// ARENA 1 — THE OPEN CAMP, step 2 (ruling 3): his wall and bank mechanics generalise outside the camp, and he wades.
//   a charge that ends in ANY static solid, or in a terrain face ≥ pursuit.wallFace (1.5 m) → the WALL STUN;
//   a charge that ends at ANY drop ≥ pursuit.teeterDrop (2 m) → the TEETER;
//   a lower rise, a shallower drop, or WATER ahead → the plain end (his ordinary recovery, no stun);
//   walking, he wades water ≤ pursuit.wadeDepth (0.9 m) at × pursuit.wadeMul (0.6) and never enters deeper water.
// A fortless King (his "courtyard" a 30 m box round his post at z −40) charging +z at a player OUTSIDE it (z −15): the
// open camp's rules.
import { describe, expect, it, vi } from 'vitest';
import type { River, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { BANDIT_KING } from '../shared/tuning';
import { type BanditKing } from './king';
import { at, flatLevel, setup } from './kingkit';

vi.setConfig({ testTimeout: 60_000 });

const K = BANDIT_KING;
const king = { id: 900, kind: 'shogun' as const, boss: 'banditKing' as const, pos: at(0, 0, -40), yaw: 0, groupId: 77 };
const river = (z0: number, z1: number, surface: number): River => ({ points: [{ x: -60, y: (z0 + z1) / 2 }, { x: 60, y: (z0 + z1) / 2 }], widths: [z1 - z0, z1 - z0], surfaceY: [surface, surface], flow: 0 });

function charge(level: ReturnType<typeof flatLevel>) {
  const w = setup([king], at(0, 0, -15), level, Math.PI, { henchmen: false });
  w.run(0.05);
  const k = w.king() as BanditKing;
  expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
  let after: string | null = null;
  let charged = false;
  let end = { ...k.pos };
  w.run(3, undefined, () => {
    w.player.health.hp = w.player.health.max;
    const st = k.currentState();
    if (st === 'charge') charged = true;
    else if (charged && after === null) {
      after = st;
      end = { ...k.pos };
    }
  });
  return { w, k, after, end, walls: w.events('wallContact').length };
}

describe('ARENA 1 (open camp) step 2: the wall face, the drop teeter and wading, anywhere', () => {
  it('a ROCK (a static solid, 2 m tall) in the lane: the wall stun, with wallContact; a 1 m rock (lower than pursuit.wallFace): his recovery', () => {
    const rock: Solid = { id: 5001, box: box3(-3, 0, -33, 3, 2.0, -32), material: 'stone' };
    const r = charge(flatLevel([rock]));
    expect(r.after).toBe('stun');
    expect(r.k.wallStunCount).toBe(1);
    expect(r.walls).toBe(1);
    const low: Solid = { id: 5002, box: box3(-3, 0, -33, 3, 1.0, -32), material: 'stone' };
    const q = charge(flatLevel([low]));
    expect(q.after).toBe('recover');
    expect(q.k.wallStunCount).toBe(0);
  });
  it('a TERRAIN FACE 2 m tall: the wall stun', () => {
    const r = charge(flatLevel([], [], (_x, z) => (z >= -33 ? 2 : 0)));
    expect(r.after).toBe('stun');
    expect(r.k.wallStunCount).toBe(1);
  });
  it('a terrain RISE of 1 m (lower than the 1.5 m face): the plain end — recovery, no stun, no wallContact', () => {
    const r = charge(flatLevel([], [], (_x, z) => (z >= -33 ? 1 : 0)));
    expect(r.after).toBe('recover');
    expect(r.k.wallStunCount).toBe(0);
    expect(r.walls).toBe(0);
  });
  it('a DROP of 3 m: the teeter at the lip (never over it)', () => {
    const r = charge(flatLevel([], [], (_x, z) => (z >= -33 ? -3 : 0)));
    expect(r.after).toBe('stun');
    expect(r.k.teeterCount).toBe(1);
    expect(r.end.y).toBeGreaterThan(-0.5);
  });
  it('a drop of 1.2 m (shallower than 2 m): the plain end — recovery, no teeter, still above it', () => {
    const r = charge(flatLevel([], [], (_x, z) => (z >= -33 ? -1.2 : 0)));
    expect(r.after).toBe('recover');
    expect(r.k.teeterCount).toBe(0);
    expect(r.end.y).toBeGreaterThan(-0.5);
  });
  it('WATER ahead (0.5 m deep): the charge ends in his ordinary recovery — no stun, not in the water', () => {
    const lv = { ...flatLevel(), rivers: [river(-34, -30, 0.5)] };
    const r = charge(lv);
    expect(r.after).toBe('recover');
    expect(r.k.wallStunCount + r.k.teeterCount).toBe(0);
    expect(r.end.z).toBeLessThan(-34 + 0.2);
  });

  it('WADING: across a 0.6 m river he walks at × 0.6; a 1.2 m river he never enters', () => {
    for (const [surface, crosses] of [
      [0.6, true],
      [1.2, false],
    ] as const) {
      const lv = { ...flatLevel(), rivers: [river(-30, -24, surface)] };
      const w = setup([king], at(0, 0, -10), lv, Math.PI, { henchmen: false });
      const k = w.king() as BanditKing;
      w.run(0.05);
      k.notice(w.ctx(), w.player.pos, 'hit');
      let maxWet = 0;
      let maxDry = 0;
      let deepest = 0;
      let prev = { ...k.pos };
      w.run(14, undefined, () => {
        w.player.health.hp = w.player.health.max;
        const v = distXZ(prev, k.pos) / FIXED_DT;
        prev = { ...k.pos };
        if (k.currentState() !== 'approach') return;
        const inWater = k.pos.z > -29 && k.pos.z < -25; // a metre in: his stride has settled to the water's pace
        if (k.pos.z > -30 && k.pos.z < -24) deepest = Math.max(deepest, surface - k.pos.y);
        if (inWater) maxWet = Math.max(maxWet, v);
        else maxDry = Math.max(maxDry, v);
      });
      console.log(`[wade] river ${surface} m: dry max ${maxDry.toFixed(2)} m/s, wet max ${maxWet.toFixed(2)} m/s, King at z ${k.pos.z.toFixed(1)}`);
      if (crosses) {
        expect(k.pos.z).toBeGreaterThan(-24);
        expect(maxWet).toBeLessThanOrEqual(K.pursuit.runSpeed * K.pursuit.wadeMul + 0.3);
        expect(maxWet).toBeGreaterThan(0.5);
      } else {
        expect(deepest).toBe(0);
        expect(k.pos.z).toBeLessThanOrEqual(-30 + 0.1);
      }
    }
  });
});
