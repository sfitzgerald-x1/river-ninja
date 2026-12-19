// The master VAULTS a low solid only on the move (abilities v2 tree, decent seed 0, 54–60 s: pinned at a brazier's corner
// with the player standing beyond it, his steering's jump hopped him straight up, over and over — vy ≈ 10 m/s every
// ≈ 0.65 s — and an airborne master never commits, so he stood "ready" for 6 s).
import { describe, expect, it } from 'vitest';
import type { SimContext } from '../../../core/contract';
import { emptyInput, scriptedInput } from '../../../core/input';
import { box3, type Vec3 } from '../../../core/math';
import { at, engage, masterSpawn, setup, setupReal, solid, templeHall } from './testkit';

describe('the master vaults only on the move', () => {
  it('pinned at the brazier corner with the player standing 4 m beyond it: no take-off in place over 4 s, and he leaves the corner', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    const start = { ...m.pos };
    let inPlace = 0;
    let airborne = 0;
    let wasUp = false;
    for (let i = 0; i < 240; i++) {
      w.step(emptyInput());
      const up = m.pos.y > 0.05;
      if (up) airborne++;
      if (up && !wasUp && Math.hypot(m.vel.x, m.vel.z) < 0.5) inPlace++;
      wasUp = up;
    }
    const left = Math.hypot(m.pos.x - start.x, m.pos.z - start.z);
    console.log(`[vault] take-offs in place ${inPlace}, airborne frames ${airborne} of 240, left the corner by ${left.toFixed(2)} m`);
    expect(inPlace).toBe(0);
    expect(left).toBeGreaterThan(1); // he is not pinned there: he goes round (or over) the brazier
  });

  it('(with the footwork) he WALKS ROUND the brazier: within 3 s of the engage beat he is within 2 m of the player, and his first attack is a real one, started within 6 s', () => {
    const w = setup(at(-11.9, 0, -9.3), masterSpawn({ x: -15.85, y: 0, z: -9.72 }, Math.PI / 2), templeHall());
    w.run(0.05);
    engage(w);
    const m = w.master;
    let firstTell = -1;
    let tellDist = Infinity;
    w.sim.events.on('enemyTelegraph', (e) => {
      if (e.enemyId === m.id && firstTell < 0) {
        firstTell = w.sim.time;
        tellDist = Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z);
      }
    });
    const t0 = w.sim.time;
    let closeAt = -1;
    for (let i = 0; i < 360; i++) {
      w.step(emptyInput());
      if (closeAt < 0 && Math.hypot(m.pos.x - w.player.pos.x, m.pos.z - w.player.pos.z) < 2) closeAt = w.sim.time - t0;
    }
    console.log(`[vault] within 2 m at +${closeAt.toFixed(2)} s; first tell at +${(firstTell - t0).toFixed(2)} s from ${tellDist.toFixed(2)} m`);
    expect(closeAt).toBeGreaterThan(0);
    expect(closeAt).toBeLessThan(1.2 + 3 + 0.5); // the 1.2 s engage beat, then about 3 s round the brazier
    expect(firstTell).toBeGreaterThan(0);
    expect(firstTell - t0).toBeLessThan(6);
    expect(tellDist).toBeLessThan(3.5); // a real attack: not a chain swung into the brazier from 4 m
  });
});

// (review of b36ea0c) the DASH'S OWN COLLISION decides a hand-back — never a ray to the player
describe("a dash-in cut short by a SOLID hands back to his approach; any other dash hands over to the chain", () => {
  type W = ReturnType<typeof setupReal>;
  type Priv = { startDashTell(c: SimContext, p: Vec3): boolean; cooldown: number; grounded: boolean; vaultBlockUntil: number; foot: { from: Vec3; to: Vec3 } | null };
  const priv = (w: W) => w.master as unknown as Priv;
  const fw = (w: W) => (w.master.view() as { footwork?: string }).footwork;
  const blank = () => {
    const l = templeHall();
    l.solids = l.solids.filter((s) => s.tag === 'hall' || s.tag === 'ceiling');
    return l;
  };
  const add = (l: ReturnType<typeof blank>, tag: string, x0: number, z0: number, x1: number, z1: number, h: number) => l.solids.push(solid(box3(x0, 0, z0, x1, h, z1), 'stone', tag));
  const pastBeat = (w: W) => {
    for (let i = 0; i < 200 && fw(w) === 'engage'; i++) w.step();
  };
  const forcedDash = (l: ReturnType<typeof blank>, playerAt: Vec3) => {
    const w = setupReal(playerAt, masterSpawn(at(0, 0, 0), 0), l);
    w.run(0.05);
    engage(w);
    pastBeat(w);
    const p = priv(w);
    p.grounded = true;
    p.cooldown = 0;
    expect(p.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    let out = '';
    for (let i = 0; i < 50; i++) {
      w.step();
      if (w.master.debug().state !== 'foot') {
        out = w.master.debug().state;
        break;
      }
    }
    return { out, blocked: p.vaultBlockUntil > w.sim.time };
  };

  it('a 0.55 m riser he cannot step, with the player on a 0.40 m platform beyond it: hands back (and does not hop); a 0.35 m threshold: chains', () => {
    for (const [h, want] of [[0.55, 'idle'], [0.35, 'chainWindup']] as const) {
      const l = blank();
      add(l, 'riser', -0.8, 0.9, 0.8, 1.2, h);
      add(l, 'platform under the player', -0.8, 4.6, 0.8, 5.5, 0.4);
      const r = forcedDash(l, at(0, 0.4, 5));
      console.log(`[vault] ${h} m riser, player on the platform: ${r.out}, vault blocked ${r.blocked}`);
      expect(r.out).toBe(want);
      expect(r.blocked).toBe(want === 'idle');
    }
  });

  it('a COMPLETED glide beside a pillar while the player sprints away: he chains, as on the footwork (no ray to the player cancels it)', () => {
    for (const flee of [false, true]) {
      const l = blank();
      add(l, 'near lane pillar', 0.28, 3.6, 1.48, 4.8, 7);
      const w = setupReal(at(0, 0, 5), masterSpawn(at(0, 0, 0), 0), l);
      w.run(0.05);
      engage(w);
      pastBeat(w);
      expect(priv(w).startDashTell(w.ctx(), w.player.pos)).toBe(true);
      let out = '';
      let pin: Vec3 | null = null;
      for (let i = 0; i < 40; i++) {
        w.step(flee && fw(w) === 'dashIn' ? scriptedInput(['forward', 'sprint'], [], [], 0) : undefined);
        if (!pin && fw(w) === 'dashIn') pin = { ...w.master.pos };
        if (w.master.debug().state !== 'foot') {
          out = w.master.debug().state;
          break;
        }
      }
      const travel = pin ? Math.hypot(w.master.pos.x - pin.x, w.master.pos.z - pin.z) : 0;
      console.log(`[vault] completed glide beside a pillar, player ${flee ? 'fleeing' : 'standing'}: ${out}, glide ${travel.toFixed(2)} m`);
      expect(out).toBe('chainWindup');
    }
  });

  it('a GRAZING pillar on the line of a naturally chosen dash: never a chain started from out of range after a dash it stopped', () => {
    const q = Math.SQRT1_2;
    let dashes = 0;
    let tells = 0;
    let farChains = 0;
    for (const d of [4, 4.5, 5]) for (const a of [0.7, 1, 1.3]) for (const v of [1.29, 1.4, 1.5]) {
      const l = blank();
      const bx = (a + v) * q;
      const bz = (a - v) * q;
      l.solids.push(solid(box3(bx - 0.6, 0, bz - 0.6, bx + 0.6, 7, bz + 0.6), 'stone', 'grazing pillar'));
      const w = setupReal(at(d * q, 0, d * q), masterSpawn(at(0, 0, 0), Math.PI / 4), l);
      w.run(0.05);
      engage(w);
      let was: string | undefined;
      let start: Vec3 | null = null;
      for (let i = 0; i < 330; i++) {
        w.step();
        const now = fw(w);
        if (now === 'dashTell' && was !== now) tells++;
        if (now === 'dashIn' && was !== now) {
          start = { ...w.master.pos };
          dashes++;
        }
        if (was === 'dashIn' && now !== 'dashIn' && start && w.master.debug().state === 'chainWindup' && Math.hypot(w.master.pos.x - w.player.pos.x, w.master.pos.z - w.player.pos.z) > 3.5 && Math.hypot(w.master.pos.x - start.x, w.master.pos.z - start.z) < 0.1) farChains++;
        was = now;
      }
    }
    console.log(`[vault] grazing pillars: ${tells} crouches, ${dashes} dash-ins, ${farChains} chains from beyond 3.5 m after a dash a solid stopped`);
    expect(tells).toBeGreaterThan(5); // (he does choose the dash here: a solid on its route hands back before the glide)
    expect(farChains).toBe(0);
  }, 120_000);
});
