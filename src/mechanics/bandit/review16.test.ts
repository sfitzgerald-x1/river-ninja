// K8b.4 — support over his FULL FOOTPRINT in every sweep he makes himself: the step-in never buries his feet in a kerb
// (it mounts it legally or stops short), and an open slope never wall-stuns a charge — only a real wall does.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { BANDIT_KING } from '../shared/tuning';
import { at, flatLevel, setup, setupReal } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const K = BANDIT_KING;

describe('K8b.4: the step-in and a 34 cm kerb', () => {
  const kerb = () => flatLevel([{ id: 99_101, box: box3(-4, 0, 0, 4, 0.34, 5), material: 'stone', tag: 'kerb' }]);
  it('the reviewer repro, a NATURAL engage: the King at (0, 0, −0.82), a stationary player on the kerb at (0, 0.34, 1.7) — never embedded (the per-tick body check), his flurry comes', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.82), yaw: 0, groupId: 9 }], at(0, 0.34, 1.7), kerb(), Math.PI, { henchmen: false });
    const k = w.king();
    const ys: number[] = [];
    for (let i = 0; i < Math.round(3 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0.34, 1.7));
      w.step(); // checkBodies throws on any tick he is inside the kerb
      if (k.currentState() === 'tell' || k.currentState() === 'retell' || k.currentState() === 'swing') ys.push(k.pos.y);
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
    }
    console.log(`[k8b.4] kerb, natural: flurry ticks ${ys.length}, y range ${Math.min(...ys).toFixed(3)}…${Math.max(...ys).toFixed(3)}`);
    expect(ys.length).toBeGreaterThan(0);
  });
  it('the same, a FORCED flurry from the start: never embedded', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.82), yaw: 0, groupId: 9 }], at(0, 0.34, 1.7), kerb(), Math.PI, { henchmen: false });
    w.run(0.02);
    const k = w.king();
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    for (let i = 0; i < Math.round(1.6 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0.34, 1.7));
      w.step();
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
    }
    expect(distXZ(k.pos, w.player.pos)).toBeGreaterThan(1.2);
  });
});

describe('K8b.4: an open slope never stuns a charge; a real wall on a slope does, at contact', () => {
  for (const grade of [0.1, 0.2, 0.3]) {
    for (const dir of ['up', 'down'] as const) {
      it(`${dir} a ${grade * 100} % grade with no solid: the full charge, no wall contact, no stun`, () => {
        const h = (_x: number, z: number) => -grade * z; // uphill toward −z
        const z0 = dir === 'up' ? 8 : -8;
        const yaw = dir === 'up' ? Math.PI : 0;
        const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, h(0, z0), z0), yaw, groupId: 9 }], at(0, h(0, 0), 0), flatLevel([], [], h), 0, { henchmen: false, check: false });
        w.run(0.05);
        const k = w.king();
        expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
        let charged = false;
        let from: { x: number; z: number } | null = null;
        let travelled = 0;
        let stunned = false;
        for (let i = 0; i < Math.round(2.5 / DT); i++) {
          if (charged) Object.assign(w.player.pos, at(-8, h(-8, 0), 0)); // out of the lane
          w.step();
          if (k.currentState() === 'charge' && !charged) {
            charged = true;
            from = { x: k.pos.x, z: k.pos.z };
          }
          if (from) travelled = Math.max(travelled, Math.hypot(k.pos.x - from.x, k.pos.z - from.z));
          if (k.currentState() === 'stun') stunned = true;
        }
        console.log(`[k8b.4] ${dir} ${grade * 100} %: travelled ${travelled.toFixed(2)} m, stun ${stunned}, wallContact ${w.events('wallContact').length}`);
        expect(w.events('wallContact', (e) => e.id === k.id)).toHaveLength(0);
        expect(stunned).toBe(false);
        expect(travelled).toBeGreaterThan(K.charge.maxDistance - 1);
      });
    }
  }
  it('a real palisade across a 20 % upslope: he stops at contact and is stunned', () => {
    const h = (_x: number, z: number) => -0.2 * z;
    const wall = { id: 99_102, box: box3(-6, -5, -4.6, 6, 6, -4), material: 'wood' as const, tag: 'palisade' };
    const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, h(0, 8), 8), yaw: Math.PI, groupId: 9 }], at(0, h(0, 0), 0), flatLevel([wall], [], h), 0, { henchmen: false, check: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    let charged = false;
    for (let i = 0; i < Math.round(2.5 / DT); i++) {
      if (charged) Object.assign(w.player.pos, at(-8, h(-8, 0), 0));
      w.step();
      if (k.currentState() === 'charge') charged = true;
      if (k.currentState() === 'stun') break;
    }
    console.log(`[k8b.4] palisade on a 20 % upslope: stopped at z ${k.pos.z.toFixed(2)} (wall face −4), state ${k.currentState()}`);
    expect(k.currentState()).toBe('stun');
    expect(w.events('wallContact', (e) => e.id === k.id)).toHaveLength(1);
    expect(k.pos.z).toBeLessThanOrEqual(-4 + K.radius + 0.2); // within one sweep sub-step of contact
  });
});

describe('K8b.5: support over the WHOLE footprint — a kerb between the probe points still carries him', () => {
  const kerbs = {
    'an offset kerb strip (x 0.34–0.65)': () => flatLevel([{ id: 99_201, box: box3(0.34, 0, 0, 0.65, 0.34, 2), material: 'stone', tag: 'kerb' }]),
    'a kerb that only catches his footprint\'s edge (x 0.74–3)': () => flatLevel([{ id: 99_202, box: box3(0.74, 0, 0, 3, 0.34, 2), material: 'stone', tag: 'kerb' }]),
  };
  for (const [name, lvl] of Object.entries(kerbs)) {
    it(`${name}: a natural engage — 0 embedded ticks (the per-tick body check), grounded`, () => {
      const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.82), yaw: 0, groupId: 9 }], at(0, 0, 1.95), lvl(), Math.PI, { henchmen: false });
      const k = w.king();
      let flurry = 0;
      const notGrounded: string[] = [];
      for (let i = 0; i < Math.round(3 / DT); i++) {
        Object.assign(w.player.pos, at(0, 0, 1.95));
        w.step(); // checkBodies throws if he is ever inside the kerb
        if (k.currentState() === 'tell' || k.currentState() === 'swing') flurry++;
        if (i > 0 && !k.view().grounded && k.currentState() !== 'leap') notGrounded.push(`${i}:${k.currentState()}@${k.pos.y.toFixed(3)}`);
        (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
      }
      console.log(`[k8b.5] ${name}: flurry ticks ${flurry}, not grounded ${notGrounded.slice(0, 6).join(' ') || 'none'}`);
      expect(flurry).toBeGreaterThan(0);
      expect(notGrounded).toEqual([]);
    });
    it(`${name}: a charge along the same line from z −7 — 0 embedded ticks`, () => {
      const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -7), yaw: 0, groupId: 9 }], at(0, 0, 1.95), lvl(), Math.PI, { henchmen: false });
      w.run(0.05);
      const k = w.king();
      expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
      let charged = false;
      for (let i = 0; i < Math.round(2.5 / DT); i++) {
        if (charged) Object.assign(w.player.pos, at(-6, 0, 1.95));
        w.step();
        if (k.currentState() === 'charge') charged = true;
      }
      expect(charged).toBe(true);
    });
  }
});

describe('K8b.6: the FULL-HEIGHT body is checked at the resolved feet height', () => {
  const beamOverKerb = () =>
    flatLevel([
      { id: 99_301, box: box3(0.72, 0, 0, 2, 0.34, 2), material: 'stone', tag: 'kerb' },
      { id: 99_302, box: box3(-2, 2.7, 0, 2, 3.1, 2), material: 'wood', tag: 'beam' },
    ]);
  const headInBeam = (k: { pos: { x: number; y: number; z: number } }) =>
    k.pos.x + K.radius > -2 && k.pos.x - K.radius < 2 && k.pos.z + K.radius > 0 && k.pos.z - K.radius < 2 && k.pos.y + K.height > 2.7 + 1e-3 && k.pos.y < 3.1;
  it('a charge along x 0 from z −7: the kerb would lift him into the beam — he stops at the last clear pose (a wall stun, wallContact); 0 head-overlap ticks', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -7), yaw: 0, groupId: 9 }], at(0, 0, 1), beamOverKerb(), Math.PI, { henchmen: false, check: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    let overlap = 0;
    let stunned = false;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 1));
      w.step();
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
      if (headInBeam(k)) overlap++;
      if (k.currentState() === 'stun') stunned = true;
    }
    console.log(`[k8b.6] charge under the beam: ${overlap} head-overlap ticks, stopped at z ${k.pos.z.toFixed(2)} y ${k.pos.y.toFixed(3)}, stun ${stunned}`);
    expect(overlap).toBe(0);
    expect(stunned).toBe(true);
    expect(w.events('wallContact', (e) => e.id === k.id).length).toBeGreaterThanOrEqual(1);
  });
  it('a natural flurry from z −0.82: the step-in stops short of the lift, he still swings; 0 head-overlap ticks', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.82), yaw: 0, groupId: 9 }], at(0, 0, 1), beamOverKerb(), Math.PI, { henchmen: false, check: false });
    const k = w.king();
    let overlap = 0;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 1));
      w.step();
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
      if (headInBeam(k)) overlap++;
    }
    const swings = w.events('swipe', (e) => e.ownerId === k.id).length;
    console.log(`[k8b.6] flurry under the beam: ${overlap} head-overlap ticks, ${swings} swings, y ${k.pos.y.toFixed(3)}`);
    expect(overlap).toBe(0);
    expect(swings).toBeGreaterThan(0);
  });
});

describe('K8b.7: the clearance box has his real head height; wallContact is where he hit', () => {
  const lvl = (underside: number, kerb: boolean) =>
    flatLevel([
      ...(kerb ? [{ id: 99_401, box: box3(0.72, 0, 0, 2, 0.34, 2), material: 'stone' as const, tag: 'kerb' }] : []),
      { id: 99_402, box: box3(-2, underside, 0, 2, underside + 0.4, 2), material: 'wood' as const, tag: 'beam' },
    ]);
  const overlaps = (k: { bounds(): { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } }, underside: number) => {
    const b = k.bounds();
    return b.max.x > -2 && b.min.x < 2 && b.max.z > 0 && b.min.z < 2 && b.max.y > underside + 1e-6 && b.min.y < underside + 0.4;
  };
  const charge = (underside: number, kerb: boolean) => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -7), yaw: 0, groupId: 9 }], at(-6, 0, 1), lvl(underside, kerb), Math.PI, { henchmen: false, check: false });
    w.run(0.05);
    const k = w.king();
    Object.assign(w.player.pos, at(0, 0, 1));
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    let overlap = 0;
    let charged = false;
    let from = -7;
    let far = -7;
    for (let i = 0; i < Math.round(2.6 / DT); i++) {
      if (charged) Object.assign(w.player.pos, at(-6, 0, 1)); // out of the lane once he runs
      w.step();
      if (k.currentState() === 'charge' && !charged) {
        charged = true;
        from = k.pos.z;
      }
      far = Math.max(far, k.pos.z);
      if (overlaps(k, underside)) overlap++;
    }
    return { overlap, travelled: far - from, contacts: w.events('wallContact', (e) => e.id === k.id), w, k };
  };
  it('a doorway with its underside at 2.59 m stops the 2.60 m King at the beam (a wall contact, 0 overlap ticks) — the contact point is AT the beam', () => {
    const r = charge(2.59, false);
    const c = r.contacts[0]?.p.pos as { x: number; y: number; z: number } | undefined;
    console.log(`[k8b.7] 2.59 m: overlap ${r.overlap}, contacts ${r.contacts.length}, contact at ${c ? `(${c.x.toFixed(2)}, ${c.y.toFixed(2)}, ${c.z.toFixed(2)})` : '-'}`);
    expect(r.overlap).toBe(0);
    expect(r.contacts).toHaveLength(1);
    expect(c!.z).toBeCloseTo(0, 1); // the beam's near face
    expect(c!.y).toBeGreaterThanOrEqual(2.59 - 1e-6); // on the beam, not at his feet
  });
  it('K8b.8: a doorway at EXACTLY 2.600 m (his height): it resolves as a WALL — a wall contact, 0 overlap ticks (the check and the published pose agree: feet at support + the 1 mm ground skin)', () => {
    const r = charge(2.6, false);
    console.log(`[k8b.8] 2.600 m: overlap ${r.overlap}, contacts ${r.contacts.length}, travelled ${r.travelled.toFixed(2)} m`);
    expect(r.overlap).toBe(0);
    expect(r.contacts).toHaveLength(1);
  });
  it('a doorway with its underside at 2.61 m: he passes under — the full charge, no contact, 0 overlap ticks', () => {
    const r = charge(2.61, false);
    console.log(`[k8b.7] 2.61 m: overlap ${r.overlap}, contacts ${r.contacts.length}, travelled ${r.travelled.toFixed(2)} m`);
    expect(r.overlap).toBe(0);
    expect(r.contacts).toHaveLength(0);
    expect(r.travelled).toBeGreaterThan(K.charge.maxDistance - 1);
  });
  it('raised near-fit: the 0.34 m kerb under a beam at 2.93 m — the charge stops (0 overlap), and a natural flurry never puts his head in it', () => {
    const r = charge(2.93, true);
    console.log(`[k8b.7] kerb + 2.93 m: charge overlap ${r.overlap}, contacts ${r.contacts.length}`);
    expect(r.overlap).toBe(0);
    expect(r.contacts).toHaveLength(1);
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, -0.82), yaw: 0, groupId: 9 }], at(0, 0, 1), lvl(2.93, true), Math.PI, { henchmen: false, check: false });
    const k = w.king();
    let overlap = 0;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 1));
      w.step();
      (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
      if (overlaps(k, 2.93)) overlap++;
    }
    console.log(`[k8b.7] kerb + 2.93 m: flurry / recovery overlap ${overlap}, swings ${w.events('swipe', (e) => e.ownerId === k.id).length}`);
    expect(overlap).toBe(0);
  });
});
