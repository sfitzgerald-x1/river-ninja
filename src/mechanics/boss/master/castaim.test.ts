// P2 (captain/cast-aim): during a fan or a line cast his view publishes `castAim` (the yaw its centre line fires along if
// released now; fixed at the release) and `castReach` (the fan: the horizontal metres to where each bolt meets the floor;
// the line: its length, clipped to the first wall). VFX draws the fan's floor tell from them — so they must be where the
// fire actually goes. 20 seeded casts each: at the release tick, the published aim and reach put the far point within
// 0.3 m of where the bolts / the line actually land.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { forwardFromYaw, Rng } from '../../../core/math';
import { EMPRESS } from '../../shared/tuning';
import { at, engage, masterSpawn, MASTER_ID, pastEngageBeat, setup, templeHall, type World } from './testkit';

const steps = (s: number) => Math.round(s / FIXED_DT);
type Priv = { debugSetPhase(c: unknown, p: number): void; debugStartAttack(k: string, c: unknown): boolean; state: string; fireCd: number; casts: number; floorY: number };
const priv = (w: World) => w.master as unknown as Priv;
type AimV = { castPattern?: string; castPhase?: string; castAim?: number };
const av = (w: World) => w.master.view() as AimV;
function until(w: World, pred: () => boolean, s: number) {
  for (let i = 0; i < steps(s) && !pred(); i++) w.step();
  return pred();
}
/** A phase-2 fight with the player at `pl`, his next cast forced to `pattern`; returns at the release tick. */
function released(pattern: 'fan' | 'line', pl: { x: number; z: number }) {
  const w = setup(at(pl.x, 0, pl.z), masterSpawn(at(0, 0, 6)), templeHall());
  (w.player as unknown as { receiveHit: () => unknown }).receiveHit = () => ({ applied: false, damage: 0, killed: false });
  w.run(0.05);
  engage(w);
  pastEngageBeat(w);
  priv(w).debugSetPhase(w.ctx(), 2);
  until(w, () => priv(w).state === 'idle', 4);
  priv(w).casts = pattern === 'line' ? 1 : 2; // (the cycle: bolts → line → fan)
  priv(w).fireCd = 0;
  expect(priv(w).debugStartAttack('fire', w.ctx())).toBe(true);
  expect(until(w, () => av(w).castPhase === 'release', 3)).toBe(true);
  return w;
}

describe('P2 castAim / castReach: the published aim and reach are where the fire goes', () => {
  it('her FAN, 20 seeded casts: castReach is PER BOLT, left to right from his point of view along castAim (+30° … −30°), each where that bolt actually stops — the floor, or the first solid (pillar-clipped bolts included) — within 0.3 m', () => {
    const rng = new Rng(0xfa17);
    let worst = 0;
    let clipped = 0;
    let checked = 0;
    for (let k = 0; k < 20; k++) {
      const pl = { x: rng.range(-6, 6), z: rng.range(-6, 1) };
      const w = released('fan', pl);
      w.step(); // (the volley leaves on the release's first tick)
      const v = av(w) as AimV & { castReach?: number[] };
      expect(v.castPattern).toBe('fan');
      const aim = v.castAim!;
      const reach = v.castReach!;
      expect(reach.length).toBe(EMPRESS.fan.bolts);
      const from = { x: w.master.pos.x, z: w.master.pos.z };
      const projs = (w.sim as unknown as { projectiles: { alive(): boolean; view(): { kind: string; pos: { x: number; y: number; z: number }; vel: { x: number; z: number }; stuck?: boolean } }[] }).projectiles.filter((p) => p.view().kind === 'fireBolt');
      expect(projs.length).toBe(EMPRESS.fan.bolts);
      const rel = (p: (typeof projs)[number]) => {
        const y = Math.atan2(p.view().vel.x, p.view().vel.z);
        return Math.atan2(Math.sin(y - aim), Math.cos(y - aim));
      };
      const lr = [...projs].sort((a, b) => rel(b) - rel(a)); // (left = +offset, from his point of view)
      const ends = lr.map((p) => ({ p, last: { ...p.view().pos } }));
      for (let i = 0; i < steps(3) && ends.some((e) => e.p.alive() && !e.p.view().stuck); i++) {
        w.step();
        for (const e of ends) if (e.p.alive()) e.last = { ...e.p.view().pos };
      }
      const maxR = Math.max(...reach);
      ends.forEach((e, idx) => {
        if (Math.hypot(e.last.x - w.player.pos.x, e.last.z - w.player.pos.z) < 0.9) return; // (stopped on the player's body: not a solid)
        const got = Math.hypot(e.last.x - from.x, e.last.z - from.z);
        const err = Math.abs(got - reach[idx]);
        worst = Math.max(worst, err);
        checked++;
        if (reach[idx] < maxR - 0.5) clipped++;
        expect(err, `cast ${k} bolt ${idx} (left→right): stopped ${got.toFixed(2)} m, published ${reach[idx].toFixed(2)} m`).toBeLessThanOrEqual(0.3);
      });
    }
    console.log(`[castaim] fan: ${checked} bolts checked, worst reach error ${worst.toFixed(3)} m; ${clipped} pillar-clipped`);
    expect(clipped).toBeGreaterThan(0);
  });

  it('her LINE, 20 seeded casts: castAim at castReach is the floor tell\'s far end, clipped to the first wall (≤ 0.3 m)', () => {
    const rng = new Rng(0x11e5);
    let worst = 0;
    for (let k = 0; k < 20; k++) {
      const pl = { x: rng.range(-8, 8), z: rng.range(-8, 1) };
      const w = released('line', pl);
      w.step(); // (the line's tell is emitted on the release's first tick)
      const v = av(w);
      expect(v.castPattern).toBe('line');
      const g = w.events('groundTell', (p) => p.ownerId === MASTER_ID && p.kind === 'fireLine')[0].p as { a: { x: number; z: number }; b: { x: number; z: number } };
      const fw = forwardFromYaw(v.castAim!);
      const lineReach = (v as { castReach?: number[] }).castReach!;
      expect(lineReach.length).toBe(1);
      const pred = { x: g.a.x + fw.x * lineReach[0], z: g.a.z + fw.z * lineReach[0] };
      const err = Math.hypot(g.b.x - pred.x, g.b.z - pred.z);
      worst = Math.max(worst, err);
      expect(lineReach[0]).toBeLessThanOrEqual(EMPRESS.line.length + 1e-6);
      expect(err, `cast ${k}`).toBeLessThanOrEqual(0.3);
    }
    console.log(`[castaim] line: worst far-end error over 20 casts ${worst.toFixed(3)} m`);
  });
});
