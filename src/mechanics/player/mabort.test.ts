// M-ABORT (review of v5.2, a bug on main as well): an unfinished RAISED mantle never gifts its lift to anything — a hit
// during it rolls back to the approach / hang pose BEFORE the knockback, and a blocked intermediate sample (a gate or a
// shutter closing over the route) rolls back to the approach side too. The reviewer's alley (shutter.cjs): a west shelf
// (top 6.6 m) and an east fort seal; a sprint-jump chain hangs on the west shelf at t 107 and mantles from t 108.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, Solid } from '../../core/contract';
import { GateController } from '../../core/gates';
import { box3 } from '../../core/math';
import { createCombatKit } from '../combat/kit';
import { deliverHit, makeHit } from '../shared/damage';
import { TrainingDummy } from '../shared/testing/stubs';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

interface Play {
  h?: number; // the east seal's height
  hit?: number; // the tick of an enemy slash (0: none)
  yaw?: number; // the slash's direction
  shutter?: boolean; // a swinging gate closing over the west shelf (the boss engages before the run)
  phase?: boolean; // F on the first free-air tick after the mantle (the kit has Phase only where it is on main)
}
/** The reviewer's play(): returns the peak, whether he stood on the east seal, the first free-air tick and the hurt
 *  ticks; `trace` collects [tick, mode, x, y] for the mantle window. */
function play(o: Play = {}) {
  const h = o.h ?? 8.2;
  const hit = o.hit ?? 0;
  const west = { id: 2, material: 'stone', box: box3(-3.5, -1, -40, -1.5, 6.6, 70) } as Solid;
  const east = box3(1.5, -1, -40, 1.65, h, 70);
  const gate = box3(-2.1, 6.6, -40, -1.55, 11, 70);
  const { combat } = createCombatKit();
  const early = o.shutter ? 114 : 0;
  const r = rig(
    { x: 0.97, y: 0, z: 0 },
    {
      settle: 3,
      combat,
      level: (l) => {
        flatLevel([west])(l);
        l.forts = [{ id: 7, seal: [east], gate, courtyard: box3(-1.5, 0, -40, 1.5, 15, 70) } as unknown as (typeof l.forts)[number]];
      },
    },
  );
  const { p, sim } = r;
  const m = p.body;
  const ctrl = new GateController(sim, { swing: true, camera: () => ({ from: { x: 0, y: 7, z: 0 }, to: { x: -4, y: 7, z: 0 } }) });
  (p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
  if (early) sim.events.emit('bossEngaged', { enemyId: 41, fortId: 7, name: 'test' });
  let held = false;
  let peak = 0;
  let landing = -1;
  let free = -1;
  let hurt = 0;
  const trace: [number, string, number, number][] = [];
  for (let i = -early; i < 210; i++) {
    if (i === hit && hit) {
      const yaw = o.yaw ?? Math.PI / 2;
      const a = { id: 19, pos: { x: p.pos.x - Math.sin(yaw), z: p.pos.z - Math.cos(yaw), y: 6.6 } };
      deliverHit(sim.context(inp({}), 1 / 60), p, makeHit(a as never, p, { kind: 'enemySlash', knockback: 7, damage: 1 }));
    }
    if (i > 108 && m.mode === 'air' && free < 0) free = i;
    const ask = !!o.phase && free === i;
    const jump = [2, 25, 46, 67, 88, 108].includes(i) || (free > 0 && i === free);
    const keep: boolean = jump || (held && ![24, 45, 66, 87, 107].includes(i) && p.vel.y > 0 && m.mode === 'air');
    if (m.mode === 'hurt') hurt++;
    if (i < 0) r.step();
    else {
      const down: Action[] = ['forward', 'sprint', ...(keep ? (['jump'] as Action[]) : []), ...(ask ? (['ability3'] as Action[]) : [])];
      const pressed: Action[] = [...(jump ? (['jump'] as Action[]) : []), ...(ask ? (['ability3'] as Action[]) : [])];
      r.step({ yaw: i >= 109 ? Math.PI / 2 : -1.1108657904434949, down, pressed, released: held && !keep ? ['jump'] : [] });
    }
    held = keep;
    ctrl.step();
    if (i >= 100 && i <= 160) trace.push([i, m.mode, p.pos.x, p.pos.y]);
    peak = Math.max(peak, p.pos.y);
    if (i > 3 && m.grounded) {
      landing = i;
      break;
    }
  }
  return { peak, top: p.pos.y >= h && landing > 0, free, hurt, trace, free_: sim.physics.isFree(p.bounds()), y: p.pos.y, x: p.pos.x, alive: p.alive() };
}

describe('M-ABORT: a hit during a raised mantle rolls back before the knockback', () => {
  it('the hit sweep (t 119–127 × 0–90° in 5° steps, knockback 7): 0 of 171 top a 7.5 m seal (main: 70)', { timeout: 300_000 }, () => {
    let tops = 0;
    let max = 0;
    for (let t = 119; t <= 127; t++)
      for (let deg = 0; deg <= 90; deg += 5) {
        const a = play({ h: 7.5, hit: t, yaw: (deg * Math.PI) / 180 });
        if (a.top) tops++;
        max = Math.max(max, a.peak);
      }
    expect(tops).toBe(0);
    expect(max).toBeLessThan(7.5 - 0.5);
  });
  it('the reviewer\u2019s exact case (t 127, 50°): hurt from the hang pose, no top', () => {
    const a = play({ h: 7.5, hit: 127, yaw: (50 * Math.PI) / 180 });
    expect(a.top).toBe(false);
    const at = a.trace.find((q) => q[0] === 127)!;
    expect(at[1]).toBe('hurt');
    expect(at[3]).toBeLessThan(4.8 + 0.2); // from the 4.8 m hang, not the half-climbed 6.0 m
    expect(a.alive).toBe(true);
  });
});

describe('M-ABORT: a blocked sample of a raised mantle rolls back to the approach side', () => {
  it('the swinging shutter over the west shelf (closes at t 119): back to the hang height, no 8.2 m top (no Phase)', () => {
    const a = play({ shutter: true });
    expect(a.top).toBe(false);
    const air = a.trace.find((q) => q[0] > 112 && q[1] === 'air');
    expect(air).toBeDefined();
    expect(air![3]).toBeLessThanOrEqual(4.8 + 0.05); // (main kept him at 6.605 m)
    expect(Math.max(...a.trace.filter((q) => q[0] > air![0]).map((q) => q[3]))).toBeLessThan(8.2 - 1.2);
  });
});

describe('M-ABORT: a hit during a mantle on FLAT ground (a 1.6 m terrace: a mantle, not a vault)', () => {
  it('he ends hurt at the approach pose, alive, in free space, the knockback applied from there', () => {
    const wall = { id: 3, material: 'stone', box: box3(-5, 0, 2, 5, 1.6, 20) } as Solid;
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([wall]) });
    const { p, sim } = r;
    let start: { x: number; y: number; z: number } | null = null;
    let hitAt = -1;
    for (let i = 0; i < 120; i++) {
      r.step(hitAt < 0 ? { yaw: 0, down: ['forward'] } : { yaw: 0 }); // (no input after the hit)
      if (p.body.mode === 'mantle' && !start) start = { ...p.pos };
      if (start && hitAt < 0 && p.body.mode === 'mantle' && p.pos.y > start.y + 0.4) {
        hitAt = i;
        const a = { id: 19, pos: { x: p.pos.x, z: p.pos.z + 1, y: 0 } };
        deliverHit(sim.context(inp({}), 1 / 60), p, makeHit(a as never, p, { kind: 'enemySlash', knockback: 7, damage: 1 }));
        expect(p.body.mode).toBe('hurt');
        expect(p.pos.y).toBeLessThanOrEqual(start.y + 0.05); // back at the approach pose
        expect(sim.physics.isFree(p.bounds())).toBe(true);
      }
      if (hitAt >= 0) expect(sim.physics.isFree(p.bounds())).toBe(true); // never clipped into the wall
    }
    expect(hitAt).toBeGreaterThan(0);
    expect(p.alive()).toBe(true);
    expect(p.pos.z).toBeLessThan(2); // knocked back away from the wall, from the approach side
  });
});

describe('M-ABORT: the landing taken mid-mantle (as on main)', () => {
  it('an enemy steps onto the landing during the mantle: back to the approach pose, no lift kept', () => {
    const wall = { id: 3, material: 'stone', box: box3(-5, 0, 2, 5, 1.6, 20) } as Solid;
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([wall]) });
    const { p } = r;
    let start: { y: number } | null = null;
    let placed = false;
    let after = -1;
    for (let i = 0; i < 90 && after < 0; i++) {
      r.step({ yaw: 0, down: ['forward'] });
      if (p.body.mode === 'mantle' && !start) start = { y: p.pos.y };
      if (start && !placed && p.body.mode === 'mantle') {
        const to = (p.body as unknown as { mantlePath: { x: number; y: number; z: number }[] }).mantlePath.at(-1)!;
        r.sim.add(new TrainingDummy({ id: 9801, pos: { x: to.x, y: 1.601, z: to.z } }) as unknown as Actor);
        placed = true;
      }
      if (placed && p.body.mode !== 'mantle') after = p.pos.y;
    }
    expect(placed).toBe(true);
    expect(after).toBeLessThanOrEqual(start!.y + 0.05);
  });
});

describe('v5.3: M-ABORT with the Phase step (the reviewer\u2019s two counterexamples)', () => {
  it('the swinging shutter, F + Space on the first free-air tick: back to the hang, no 8.2 m top (was 8.227 m)', () => {
    const a = play({ shutter: true, phase: true });
    expect(a.top).toBe(false);
    expect(Math.max(...a.trace.filter((q) => q[0] > 121).map((q) => q[3]))).toBeLessThan(8.2 - 1.2);
  });
  it('the slash at t 127 / 50°, F + Space on the first free-air tick: no 7.5 m top (was 7.637 m)', () => {
    const a = play({ h: 7.5, hit: 127, yaw: (50 * Math.PI) / 180, phase: true });
    expect(a.top).toBe(false);
    expect(a.peak).toBeLessThan(7.5 - 0.5);
  });
  it('the hit sweep with the step: 0 of 171 top 7.5 m (v5.2: 93, 36 of them with an applied step)', { timeout: 300_000 }, () => {
    let tops = 0;
    for (let t = 119; t <= 127; t++) for (let deg = 0; deg <= 90; deg += 5) if (play({ h: 7.5, hit: t, yaw: (deg * Math.PI) / 180, phase: true }).top) tops++;
    expect(tops).toBe(0);
  });
});
