// The PHASE DRIVERS (jumpkit: `phaseKit`, slotChain({ exchange: 'phase' }), longJump / wallRun `phase`) — the real
// player with the real combat kit and Phase granted, every rule of the step the game's own. Pinned on leg 4's gorge shape:
// a 4.0 m slot over a 46 m dry pit, level decks (Phase in the kit for the whole leg). The Phase-step chain and the kick
// chain each cross 10 of 10 jittered; the best no-chain scripts with Phase (a long jump + two air steps; one wall + the
// kit + two air steps) cross 0 of 30.
import { describe, expect, it } from 'vitest';
import { longJump, phaseKit, slotChain, wallRun } from './jumpkit';
import { BODY_R } from './motor';
import { slotSolids } from './slotReach';
import { rig } from './testkit';
import { level } from './wallReach';

const W = 4.0;
const G = 46;
const J = (s: number) => ({ ticks: 3, yaw: 0.1, seed: s });
const FACE = { from: { x: 1, z: -2 }, to: { x: 1, z: G + 2 } };
const START = { x: 1 - 3.5, y: 0, z: -0.5 - 6.06 };
const CX = 1 - W / 2;
// (on the far deck by the footprint, as the motor stands a body: since AIR-STEP a low arrival steps up with its leading
//  edge on the deck — standable, ≥ 0.1 m of footprint over it)
const onFar = (q: { y: number; z: number } | null) => !!q && q.z + BODY_R >= G + 0.1 && Math.abs(q.y) < 0.1;
const gorge = () => level(slotSolids(W, G, 0), -30);

describe('jumpkit Phase drivers: a 4.0 m slot over a 46 m pit, level decks', () => {
  it('the Phase-step chain (no kicks: ride each run out, step across): 10 of 10 jittered cross', () => {
    let ok = 0;
    for (let s = 0; s < 10; s++) {
      const r = rig(START, { level: gorge(), combat: phaseKit() });
      const res = slotChain(r.sim, r.p, { wall: FACE, exchanges: 2, exchange: 'phase', jitter: J(s) });
      if (onFar(res.firstGround) && !res.extraRun && res.runs.length === 3) ok++;
      else console.log(`phase chain seed ${s}: ${res.runs.length} runs, extra ${res.extraRun}, first ground ${JSON.stringify(res.firstGround)}`);
      expect(res.maxRise, `seed ${s}`).toBeLessThan(4.5); // (a step adds no height)
    }
    expect(ok).toBe(10);
  });
  it('the kick chain (two kicks): 10 of 10 jittered cross', () => {
    let ok = 0;
    for (let s = 0; s < 10; s++) {
      const r = rig(START, { level: gorge(), combat: phaseKit() });
      const res = slotChain(r.sim, r.p, { wall: FACE, exchanges: 2, jitter: J(s) });
      if (onFar(res.firstGround) && !res.extraRun && res.runs.length === 3) ok++;
    }
    expect(ok).toBe(10);
  });
  it('without a chain, with Phase: a long jump + two air steps 0 of 30; one wall + the kit + two air steps 0 of 30', () => {
    let jumps = 0;
    let oneWall = 0;
    for (let s = 0; s < 30; s++) {
      const a = rig({ x: CX, y: 0, z: -4 }, { level: gorge(), combat: phaseKit() });
      const j = longJump(a.sim, a.p, { target: { x: CX, z: G + 3 }, phase: true, jitter: J(s) });
      if (onFar(j.landed) && j.standing) jumps++;
      const b = rig(START, { level: gorge(), combat: phaseKit() });
      const w = wallRun(b.sim, b.p, { wall: FACE, entry: 'jump', exit: 'jumpOff', target: { x: CX, z: G + 3 }, phase: true, jitter: J(s) });
      if (!w.onWall && onFar(w.firstGround ?? null)) oneWall++;
    }
    expect(jumps).toBe(0);
    expect(oneWall).toBe(0);
  });
  it('the drivers really step: over a 30 m pit the long jump with Phase lands on the far deck, the same jump without it does not', () => {
    const pit30 = () => level(slotSolids(W, 30, 0), -30);
    const a = rig({ x: CX, y: 0, z: -4 }, { level: pit30(), combat: phaseKit() });
    const withP = longJump(a.sim, a.p, { target: { x: CX, z: 33 }, phase: true });
    const b = rig({ x: CX, y: 0, z: -4 }, { level: pit30(), combat: phaseKit() });
    const without = longJump(b.sim, b.p, { target: { x: CX, z: 33 } });
    expect(withP.standing && withP.landed.z + 0.35 >= 30 && Math.abs(withP.landed.y) < 0.1, JSON.stringify(withP.landed)).toBe(true); // (the footprint over the lip)
    expect(without.landed.z + 0.35 >= 30 && Math.abs(without.landed.y) < 0.1).toBe(false);
  });
});
