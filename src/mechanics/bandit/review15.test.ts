// K8b.3 — the King's VIEW stays truthful on the ground: through tell → three swings → recovery → walk, `grounded` is
// true on every tick and his feet follow the ground under his footprint (the physics' support probe: the terrain at his
// centre and four corners at 0.9 × his radius), on flat ground and on a 0.3 slope — the renderer plants his boots on it.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { deliverHit, makeHit } from '../shared/damage';
import { BANDIT_KING } from '../shared/tuning';
import { at, flatLevel, setup, setupReal } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const R = BANDIT_KING.radius;

/** His placement: the highest terrain under his footprint (centre + four corners at 0.9 r), as the support probe. */
function support(h: (x: number, z: number) => number, x: number, z: number): number {
  const r = R * 0.9;
  return Math.max(h(x, z), h(x - r, z - r), h(x + r, z - r), h(x - r, z + r), h(x + r, z + r));
}

describe('K8b.3: grounded and planted through the whole flurry', () => {
  for (const [name, h] of [
    ['flat ground', () => 0],
    ['a 0.3 slope', (x: number) => 0.3 * x],
  ] as const) {
    it(`${name}: tell → three swings → recovery → walk — view().grounded every tick, feet within 1 cm of the ground under him`, () => {
      const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 2.5), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel([], [], h), 0, { henchmen: false, check: false });
      w.run(0.05);
      const k = w.king();
      expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
      const seen = new Set<string>();
      let worstGap = 0;
      let notGrounded = 0;
      let walked = false;
      for (let i = 0; i < Math.round(3.2 / DT); i++) {
        w.step();
        (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
        const v = k.view();
        seen.add(k.currentState());
        if (seen.has('recover') && (v.anim === 'walk' || v.anim === 'idle') && k.currentState() === 'approach') walked = true;
        if (k.currentState() === 'leap') continue;
        if (!v.grounded) notGrounded++;
        worstGap = Math.max(worstGap, Math.abs(k.pos.y - support(h, k.pos.x, k.pos.z)));
      }
      console.log(`[k8b.3] ${name}: states ${[...seen].join(' → ')}; ticks not grounded ${notGrounded}; worst feet-to-ground ${(worstGap * 1000).toFixed(1)} mm`);
      for (const s of ['tell', 'swing', 'retell', 'recover']) expect(seen.has(s)).toBe(true);
      expect(walked).toBe(true);
      expect(notGrounded).toBe(0);
      expect(worstGap).toBeLessThanOrEqual(0.01);
    });
  }
});

describe('K8b.3: grounded through the charge, the wall stun and the teeter', () => {
  const run = (h: (x: number, z: number) => number, solids: Parameters<typeof flatLevel>[0], until: string) => {
    const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 8), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(solids, [], h), 0, { henchmen: false, check: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('charge', w.ctx())).toBe(true);
    let notGrounded = 0;
    let worst = 0;
    let reached = false;
    let charged = false;
    for (let i = 0; i < Math.round(2.6 / DT); i++) {
      if (charged) Object.assign(w.player.pos, at(-6, h(-6, 0), 0)); // out of the lane once he is running
      w.step();
      if (k.currentState() === 'charge') charged = true;
      if (k.currentState() === until) reached = true;
      if (!k.view().grounded) notGrounded++;
      worst = Math.max(worst, Math.abs(k.pos.y - support(h, k.pos.x, k.pos.z)));
    }
    return { notGrounded, worst, reached };
  };
  it('a charge up a 0.3 slope into a palisade (the wall stun): grounded every tick, feet within 1 cm', () => {
    const h = (x: number) => 0.3 * x;
    const r = run(h, [{ id: 99_001, box: { min: { x: -6, y: -5, z: -4.6 }, max: { x: 6, y: 5, z: -4 } }, material: 'wood', tag: 'palisade' }], 'stun');
    console.log(`[k8b.3] charge → wall stun on the slope: not grounded ${r.notGrounded}, worst ${(r.worst * 1000).toFixed(1)} mm`);
    expect(r.reached).toBe(true);
    expect(r.notGrounded).toBe(0);
    expect(r.worst).toBeLessThanOrEqual(0.01);
  });
  it('a charge to a 3 m ledge (the teeter): grounded every tick, feet within 1 cm, never over', () => {
    const h = (_x: number, z: number) => (z < -3 ? -3 : 0);
    const r = run(h, [], 'stun');
    console.log(`[k8b.3] charge → teeter at a ledge: not grounded ${r.notGrounded}, worst ${(r.worst * 1000).toFixed(1)} mm`);
    expect(r.reached).toBe(true);
    expect(r.notGrounded).toBe(0);
    expect(r.worst).toBeLessThanOrEqual(0.01);
  });
});

describe('K8b.3: the published velocity is the one he EXECUTED', () => {
  for (const [name, h] of [
    ['flat ground', () => 0],
    ['a 0.3 slope', (x: number) => 0.3 * x],
  ] as const) {
    it(`${name}: per tick through tell → swings → recovery, |view.vel·dt − Δpos| < 1 mm; the step-in shows its travel, a planted swing 0 (a light hit during it too)`, () => {
      const w = setupReal([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 3.2), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel([], [], h), 0, { henchmen: false, check: false });
      w.run(0.05);
      const k = w.king();
      expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
      let worst = 0;
      let maxTellSpeed = 0;
      let maxSwingSpeed = 0;
      let hitInSwing = false;
      for (let i = 0; i < Math.round(2.0 / DT); i++) {
        const p0 = { ...k.pos };
        const s0 = k.currentState();
        w.step();
        (w.player as unknown as { health: { hp: number; max: number } }).health.hp = (w.player as unknown as { health: { max: number } }).health.max;
        const v = k.view();
        const err = Math.hypot(v.vel.x * DT - (k.pos.x - p0.x), v.vel.y * DT - (k.pos.y - p0.y), v.vel.z * DT - (k.pos.z - p0.z));
        worst = Math.max(worst, err);
        const sp = Math.hypot(v.vel.x, v.vel.z);
        if (k.currentState() === 'tell' || k.currentState() === 'retell') maxTellSpeed = Math.max(maxTellSpeed, sp);
        // a planted frame: the whole step inside one swing (the step that ENTERS it may finish the re-tell's step-in)
        if (s0 === 'swing' && k.currentState() === 'swing') {
          maxSwingSpeed = Math.max(maxSwingSpeed, sp);
          if (!hitInSwing) {
            hitInSwing = true;
            deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'swipe', damage: 1, knockback: 3 }));
          }
        }
      }
      console.log(`[k8b.3] ${name}: worst |vel·dt − Δpos| ${(worst * 1000).toFixed(3)} mm; max step-in speed ${maxTellSpeed.toFixed(2)} m/s; max swing speed ${maxSwingSpeed.toFixed(3)} m/s`);
      expect(worst).toBeLessThan(0.001);
      expect(maxTellSpeed).toBeGreaterThan(3);
      expect(maxSwingSpeed).toBeLessThan(0.05);
    });
  }
});

describe('K8b.3: the flurry\'s reach includes his facing', () => {
  it('a stationary player 3.1 m directly BEHIND him, a shuriken before his first update: he turns first — the first flurry\'s first swing connects', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 3.1), yaw: 0, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    const k = w.king();
    deliverHit(w.ctx(), k, makeHit(w.player, k, { kind: 'shuriken', damage: 1, knockback: 0 }));
    let firstSwipe = -1;
    let firstSwingHit = false;
    for (let i = 0; i < Math.round(4 / DT); i++) {
      Object.assign(w.player.pos, at(0, 0, 0));
      w.step();
      const sw = w.events('swipe', (e) => e.ownerId === k.id);
      if (firstSwipe < 0 && sw.length) firstSwipe = sw[0].time;
      if (firstSwipe >= 0 && w.sim.time <= firstSwipe + 0.12 && w.events('hit', (e) => e.attackerId === k.id && e.targetId === w.player.id).length) firstSwingHit = true;
    }
    console.log(`[k8b.3] behind: first swipe at ${firstSwipe.toFixed(2)} s; its first swing connected: ${firstSwingHit}`);
    expect(firstSwipe).toBeGreaterThan(0);
    expect(firstSwingHit).toBe(true);
  });
});
