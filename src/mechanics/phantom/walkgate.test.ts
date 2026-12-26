// A COURT's WHITES FOLLOW HIM UP ONTO A WALL-WALK, AND THEIR GATE WAITS FOR THEM THERE (the boss reviewer's replay, on the built palace).
// He stands on W1's deck in the drill yard, the reds gone: both whites portal up beside him and strike, 10.1 cm above the floor band that
// gate 2 used to count in, and it lifted after 6.35 s with both alive. A gate counts its members wherever they stand (core/barredGates).
import { afterEach, describe, expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import { ThirdPersonCamera } from '../../core/camera';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { at as flat, setupReal, TESTKIT, upOf } from './testkit';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const L = buildJourney(1), UP = upOf(L), at = (x: number, y: number, z: number) => flat(x, y + UP, z), GATE = L.barredGates!.find((g) => g.id === 2)!, WHITES = L.spawns.enemies.filter((e) => e.id === 3007 || e.id === 3008);
const DECK = at(-32.75, 70.501, 789.25), usual = TESTKIT.activation;
afterEach(() => void (TESTKIT.activation = usual));

/** 60 s of it; `how`: called where he stands (held there, or free to be knocked about), stepping 4 m to wake them, or both up already */
function stand(how: 'held' | 'free' | 'step' | 'up') {
  const from = how === 'up' ? at(-33.25, 70.52, 790.75) : how === 'step' ? at(-28.75, 70.501, 789.25) : DECK;
  const w = setupReal(WHITES, from, L) as B, p = w.player, cam = new ThirdPersonCamera(), yaw = how === 'up' ? 4.4 : 0;
  const gates = new BarredGates(w.sim, { opened: [1, 11, 12], warn: () => undefined, error: () => undefined });
  let lifted = -1, both = 0, cuts = 0;
  w.sim.events.on('barredGate', (e: B) => e.gateId === 2 && lifted < 0 && (lifted = w.sim.time));
  w.sim.events.on('hit', (e: B) => e.targetId === p.id && cuts++);
  Object.assign(p.health, { max: 999, hp: 999 });
  cam.snap(p.pos, yaw);
  const step = () => {
    const i = scriptedInput([], [], [], yaw);
    cam.follow(p.pos, FIXED_DT, w.sim.physics);
    Object.assign(i, { cameraPos: { ...cam.position }, cameraPitch: cam.pitch, aimDir: cam.forward() });
    w.step(i);
    gates.step();
  };
  const put = () => (Object.assign(p.pos, DECK), Object.assign(p.vel, flat(0, 0, 0)));
  step();
  if (how !== 'step') w.phantoms[0].notice(w.ctx(), { ...p.pos }, 'group');
  if (how === 'up') {
    const rose = new Set();
    for (let k = 0; k < 600 && rose.size < 2; k++) {
      step();
      for (const h of w.phantoms) if (h.alive()) rose.add(h.id);
    }
    expect(rose.size).toBe(2);
  }
  put();
  for (let k = 0; k < 60 * 60; k++) {
    if (how === 'held' || how === 'step') put();
    step();
    if (w.phantoms.every((h: B) => h.hp() > 0 && h.pos.y > GATE.court.max.y)) both += FIXED_DT;
  }
  const alive = w.phantoms.map((h: B) => h.hp() > 0), held = lifted;
  // (and it does open once they are dead)
  for (const h of w.phantoms) h.health.hp = 0;
  for (let k = 0; k < 90 && !gates.isOpen(2); k++) step();
  return { lifted: held, alive, both, cuts, after: gates.isOpen(2) };
}

describe('gate 2 and the whites up on the wall-walk', () => {
  for (const activation of [false, true])
    it(`he is on W1’s deck, #3007 and #3008 alive: it stays shut for 60 s and lifts when they are dead (activation ${activation ? 'on' : 'off'})`, { timeout: 300_000 }, () => {
      TESTKIT.activation = activation;
      expect(WHITES.map((e) => e.id).sort()).toEqual([3007, 3008]);
      const r = (['held', 'free', 'step', 'up'] as const).map((how) => ({ how, ...stand(how) }));
      console.log(`[gate 2] ${r.map((q) => `${q.how}: lifted ${q.lifted < 0 ? 'never' : `${q.lifted.toFixed(2)} s`}, both above its floor band ${q.both.toFixed(1)} s, cuts ${q.cuts}, open once dead ${q.after}`).join(' · ')}`);
      for (const q of r) expect([q.how, q.lifted, q.alive, q.after]).toEqual([q.how, -1, [true, true], true]);
      expect(Math.max(...r.map((q) => q.both))).toBeGreaterThan(1); // (they were up there together, longer than a gate needs to lift)
    });
});
