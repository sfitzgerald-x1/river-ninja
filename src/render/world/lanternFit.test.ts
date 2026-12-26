import { expect, it } from 'vitest';
import type { Decor } from '../../core/contract';
import { LANTERN_BODIES as W } from '../../world/journey/lanternBodies';
import { Forms } from './forms';
import { Hamlet } from './hamlet';

/** how far a drawing reaches from its middle, between two heights */
const reach = (g: { attributes: Record<string, { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }> }, lo: number, hi: number) => {
  const p = g.attributes.position;
  let r = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) >= lo && p.getY(i) <= hi) r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
  return r;
};

// (`lanternBodies.ts` gives every stone lantern one round body: both drawings of a lantern have to fit it)
it.each(['the stone lantern', "the village's lamp"])('%s is about 15 cm at most wider or narrower than its body, at the foot and at the roof', (which) => {
  const lamp = { id: 1, kind: 'stoneLantern', pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1, seed: 7 } as Decor;
  const f = new Forms();
  f.decor(lamp);
  const g = which === 'the stone lantern' ? f.geometry() : new Hamlet().standingLamp(lamp.seed);
  const foot = reach(g, -0.05, 0.4), roof = reach(g, 1.6, 2.3);
  const body = which === 'the stone lantern' ? W.radius : W.villageLamp;
  console.log(`LANTERN FIT ${which}: foot ${foot.toFixed(3)}, roof ${roof.toFixed(3)}, body ${body}`);
  expect(Math.abs(foot - body)).toBeLessThanOrEqual(0.151);
  // (the lamp's roof, over his head: 1 cm more)
  expect(Math.abs(roof - body)).toBeLessThanOrEqual(which === 'the stone lantern' ? 0.15 : 0.161);
});
