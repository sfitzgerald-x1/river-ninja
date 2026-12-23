// THE ATTACK SWING IN A FIGHT: the real player and his sword (auto-target, GameEvents.attackTurn), the camera and the swing, frame
// by frame in the game loop's order. He dodges past an enemy, the camera still looks the other way, and strikes.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Action } from '../core/contract';
import { ThirdPersonCamera } from '../core/camera';
import { angleDiff, yawOf, type Vec3 } from '../core/math';
import { AT, dummy, makeArena, stepAt, useDepth } from '../mechanics/combat/testing';
import { createPlayer } from '../mechanics/player';
import { TrainingDummy } from '../mechanics/shared/testing/stubs';
import { ATTACK_SWING, AttackSwing } from './attackSwing';

const HOME = AT(-20, 0);
/** As the game loop has it: only his own running is steered. */
const RUNNING = new Set<string>(['idle', 'walk', 'run', 'sprint', 'skid', 'jump', 'doubleJump', 'fall', 'land', 'crouch', 'sneak']);
interface Frame { t: number; yaw: number; off: number; heading: number | null; hits: number }

/** `t` 0 is the click. `clicks`: s of further ones; `lookAt`: s at which he moves the mouse. */
function fight(o: { on: boolean; held?: Action[]; button?: 'attack' | 'heavy'; clicks?: number[]; lookAt?: number; time?: number }): { film: Frame[]; told: number } {
  const w = makeArena((p) => createPlayer(p), HOME, 0, []);
  const foe = new TrainingDummy(dummy(50, AT(-20.9, 1.5), { hp: 999, awareness: 'alert' }));
  w.sim.add(foe);
  w.settle();
  const cam = new ThirdPersonCamera(), swing = o.on ? new AttackSwing() : null, held = o.held ?? [];
  cam.snap(w.p.pos, 0);
  let now = 1, look = 0, told = 0, hits = 0, keys = { x: 0, y: 0 }; // (ms: the look clock)
  w.sim.events.on('attackTurn', (e) => { told++; swing?.start(e.targetId, w.sim.time, keys, cam.yaw); });
  w.sim.events.on('swipe', (e) => { if (e.ownerId === w.p.id) swing?.stroke(w.sim.time); });
  w.sim.events.on('hit', (e) => { if (e.targetId === 50) hits++; });
  const enemy = (id: number): Vec3 | null => (id === 50 && foe.alive() ? foe.pos : null);
  const frame = (down: Action[], pressed: Action[] = []): void => {
    const s = cam.yaw;
    w.setCamera(s); // (its `step` puts this angle into the input)
    const i = w.input(down, pressed);
    i.cameraYaw = s;
    i.cameraPos = { ...cam.position };
    i.aimDir = { x: Math.sin(s), y: 0, z: Math.cos(s) };
    keys = i.move;
    if (swing?.holding) i.move = swing.steer(i.move, s, FIXED_DT, pressed.includes('dodge') ? 'end' : pressed.length || !RUNNING.has(w.p.view().anim) ? 'busy' : 'run');
    w.step(i);
    now += FIXED_DT * 1000;
    const turned = swing?.frame(FIXED_DT, cam.yaw, w.p.pos, enemy, look) ?? null, v = Math.hypot(w.p.vel.x, w.p.vel.z), way = yawOf({ x: w.p.vel.x, y: 0, z: w.p.vel.z });
    const follow = turned !== null ? { yaw: turned, weight: 1e9 } : swing?.active || v < 2 || Math.abs(angleDiff(cam.yaw, way)) > 1.3 ? null : { yaw: way, weight: 1.6 * Math.min(1, v / 8) };
    cam.follow(w.p.pos, FIXED_DT, w.sim.physics, { autoYaw: follow });
  };
  frame(['forward'], ['dodge']);
  for (let k = 0; k < stepAt(0.46); k++) frame(held);
  expect(w.p.pos.z).toBeGreaterThan(3); // (past him, and he is behind the look)
  hits = told = 0;
  const film: Frame[] = [];
  for (let k = 0; k < (o.time ?? 3) * 60; k++) {
    const t = k / 60;
    if (o.lookAt !== undefined && Math.abs(t - o.lookAt) < 1e-6) look = now;
    frame(held, [0, ...(o.clicks ?? [])].some((c) => Math.abs(c - t) < 1 / 121) ? [o.button ?? 'attack'] : []);
    const v = Math.hypot(w.p.vel.x, w.p.vel.z);
    film.push({ t, yaw: cam.yaw, off: Math.abs(angleDiff(cam.yaw, yawOf({ x: foe.pos.x - w.p.pos.x, y: 0, z: foe.pos.z - w.p.pos.z }))), heading: v > 3 ? yawOf({ x: w.p.vel.x, y: 0, z: w.p.vel.z }) : null, hits });
  }
  return { film, told };
}
const firstHit = (f: Frame[]): number => f.find((q) => q.hits > 0)?.t ?? Infinity;
/** The frame the camera stopped turning on (nothing for 0.2 s after it). */
const stopped = (f: Frame[]): number => f.findIndex((q, i) => i > 3 && f.slice(i, i + 12).every((r) => Math.abs(angleDiff(r.yaw, q.yaw)) < 1e-6));

describe('dodge past an enemy, strike: the camera comes round to him', () => {
  useDepth({ whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: true });
  for (const button of ['attack', 'heavy'] as const)
    it(`${button}: the blow lands exactly as without the swing, and he is in view within 0.7 s`, () => {
      const a = fight({ on: true, button }), b = fight({ on: false, button });
      expect(a.told).toBeGreaterThan(0);
      expect(firstHit(a.film)).toBeLessThan(1);
      expect(firstHit(a.film)).toBe(firstHit(b.film));
      expect(b.film.every((q) => q.yaw === b.film[0].yaw), '?swing=0: the view stays').toBe(true);
      expect(a.film[0].off).toBeGreaterThan(Math.PI / 2);
      const end = stopped(a.film);
      console.log(`FIGHT ${button}: hit at ${firstHit(a.film).toFixed(2)} s, view ${((a.film[0].off * 180) / Math.PI).toFixed(0)} deg off at the click, ${((a.film[end].off * 180) / Math.PI).toFixed(0)} when it stops at ${a.film[end].t.toFixed(2)} s`);
      expect(a.film[end].t).toBeLessThan(0.7);
      expect(a.film[end].off).toBeLessThan(ATTACK_SWING.view + 0.25);
    });
  it('W, A or D held: after the blow he runs on the way he was running, then eases round with the view; S too', () => {
    const was: Record<string, number> = { forward: 0, left: Math.PI / 2, right: -Math.PI / 2, back: Math.PI };
    for (const key of ['forward', 'left', 'right', 'back'] as const) {
      const { film, told } = fight({ on: true, held: [key] });
      const end = film.find((q, i) => i > 12 && q.t > 0.2 && Math.abs(angleDiff(q.yaw, film[0].yaw)) > 0.5);
      const at = film.filter((q) => q.t >= 0.85 && q.t <= 1 && q.heading !== null);
      console.log(`KEYS ${key}: told ${told}, turned ${end ? 'yes' : 'no'}; heading at 0.85 to 1 s ${at.map((q) => ((q.heading! * 180) / Math.PI).toFixed(0)).join(' ')}; at 3 s ${film[179].heading === null ? '-' : ((film[179].heading! * 180) / Math.PI).toFixed(0)}, the view ${((film[179].yaw * 180) / Math.PI).toFixed(0)}`);
      if (!told || !end) continue; // (he already faces the enemy's side: no swing)
      expect(at.length, key).toBeGreaterThan(3);
      for (const q of at) expect(Math.abs(angleDiff(q.heading!, was[key])), `${key} at ${q.t.toFixed(2)} s`).toBeLessThan(0.2);
    }
    expect(fight({ on: true, held: ['forward'] }).told).toBeGreaterThan(0);
  });
  it('a chain of four clicks turns the view once; his own look ends it at once', () => {
    const chain = fight({ on: true, clicks: [0.35, 0.7, 1.05], time: 2 }).film, end = stopped(chain);
    expect(chain.at(-1)!.hits).toBeGreaterThan(1);
    expect(Math.abs(angleDiff(chain.at(-1)!.yaw, chain[end].yaw))).toBeLessThan(1e-6);
    const mine = fight({ on: true, lookAt: 0.1 }).film;
    expect(mine[5].yaw, 'it was turning').not.toBe(mine[0].yaw);
    for (const q of mine.slice(6)) expect(q.yaw).toBe(mine[5].yaw);
    expect(firstHit(mine)).toBeLessThan(1);
  });
});
