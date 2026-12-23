// VINES TAKE HOLD FROM THE GROUND (user, 2026-12-23: "climbing vines should auto activate upon running up to them, and not require you to jump to
// ascend"). Vines only: trees and every other climbable face still want a jump. The wall stands at z 3, the vine is a thin layer on it.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { TrainingDummy } from '../shared/testing/stubs';
import { rig, type InputSpec, type Rig } from './testkit';

const DEG = Math.PI / 180;
const S = (id: number, b: Solid['box'], extra: Partial<Solid> = {}): Solid => ({ id, box: b, material: 'stone', ...extra });
const wall = S(1, box3(-10, 0, 3, 10, 6, 4));
const vine = (x0 = -1.5, x1 = 1.5, top = 6): Solid => S(2, box3(x0, 0, 2.95, x1, top, 3), { material: 'vine', tag: 'vine', climbable: true });
const flat = (solids: Solid[]) => (l: Level): void => {
  l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, () => 0);
  l.bounds = box3(-60, -60, -60, 60, 80, 60);
  Object.assign(l, { rivers: [], zones: [], checkpoints: [], forts: [], decor: [], solids });
  l.spawns.enemies = [];
};
const FWD: Action[] = ['forward'];
const mode = (r: Rig): string => r.p.motor.mode;
/** Walks on until he climbs; how many steps that took, -1: not in `max`. The camera looks where he runs. */
function until(r: Rig, spec: InputSpec, max = 150): number {
  for (let k = 0; k < max; k++) { r.step(spec); if (mode(r) === 'climb') return k; }
  return -1;
}
const at = (deg: number, dist = 3): { x: number; y: number; z: number } => ({ x: -Math.sin(deg * DEG) * dist, y: 0, z: 2.6 - Math.cos(deg * DEG) * dist });

describe('running up to a vine takes hold of it', () => {
  for (const [name, down] of [['walking', FWD], ['sprinting', ['forward', 'sprint']], ['sneaking', ['forward', 'sneak']]] as [string, Action[]][])
    it(`${name} straight at it, no jump: he climbs, and is over the top while forward is held`, () => {
      const r = rig(at(0), { level: flat([wall, vine()]) });
      expect(until(r, { down }, 300)).toBeGreaterThanOrEqual(0);
      for (let k = 0; k < 400 && !(r.p.motor.grounded && r.p.pos.y > 5.9); k++) r.step({ down: FWD });
      expect(r.p.pos.y).toBeCloseTo(6, 1);
    });

  it('up to 40 degrees off straight he takes hold; from 45 on he runs along or past it, at a walk and at a sprint', () => {
    for (const sprint of [false, true])
      for (const deg of [0, 15, 30, 39, -39, 45, 60, 75, -60]) {
        const r = rig(at(deg), { level: flat([wall, vine(-3, 3)]) });
        const k = until(r, { yaw: deg * DEG, down: sprint ? ['forward', 'sprint'] : FWD });
        expect(k >= 0, `${deg} degrees, ${sprint ? 'sprint' : 'walk'}: ${mode(r)}`).toBe(Math.abs(deg) <= 40);
      }
  });

  it('a strand 0.4 m wide in a plain wall is taken wherever his body meets it; beside it he just stops or runs up the wall', () => {
    for (const [x, takes] of [[0, true], [0.3, true], [-0.45, true], [0.8, false]] as [number, boolean][]) {
      const r = rig({ x, y: 0, z: -1 }, { level: flat([wall, vine(-0.2, 0.2)]) });
      expect(until(r, { down: FWD }) >= 0, `x ${x}`).toBe(takes);
    }
  });

  it('not a tree, not a climbable stone or wooden face, not a vine that ends at his chest', () => {
    const others: Solid[] = [
      S(2, box3(-0.4, 0, 2.6, 0.4, 8, 3.4), { material: 'wood', tag: 'trunk', shape: 'cylinder', climbable: true }),
      S(2, box3(-3, 0, 2.95, 3, 6, 3), { climbable: true }),
      S(2, box3(-3, 0, 2.95, 3, 6, 3), { material: 'wood', climbable: true }),
    ];
    for (const s of others) expect(until(rig(at(0), { level: flat([s.shape ? s : wall, s]) }), { down: FWD }), s.tag ?? s.material).toBe(-1);
    expect(until(rig(at(0), { level: flat([S(1, box3(-10, 0, 3, 10, 1.3, 4)), vine(-1.5, 1.5, 1.3)]) }), { down: FWD })).toBe(-1);
  });

  it('forward is what takes hold: pushed at it sideways or backwards he stays on the ground', () => {
    for (const [yaw, down] of [[-Math.PI / 2, ['right']], [Math.PI / 2, ['left']], [Math.PI, ['back']]] as [number, Action[]][])
      expect(until(rig(at(0), { level: flat([wall, vine()]) }), { yaw, down }), down[0]).toBe(-1);
  });
});

describe('when it must not', () => {
  const onIt = (): Rig => { const r = rig(at(0), { level: flat([wall, vine()]) }); expect(until(r, { down: FWD })).toBeGreaterThanOrEqual(0); r.run(20, { down: FWD }); return r; };

  it('climbed down to the foot and forward again at once: half a second on the ground first', () => {
    const r = onIt();
    for (let k = 0; k < 120 && mode(r) === 'climb'; k++) r.step({ down: ['back'] });
    expect([mode(r), r.p.motor.grounded]).toEqual(['ground', true]);
    const k = until(r, { down: FWD });
    expect(k).toBeGreaterThanOrEqual(28);
    expect(k).toBeLessThan(45);
  });

  it('let go of it (C) with forward held: half a second on the ground first', () => {
    const r = onIt();
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(mode(r)).not.toBe('climb');
    let ground = 0, k = 0;
    for (; k < 200 && mode(r) !== 'climb'; k++) { r.step({ down: FWD }); if (mode(r) === 'ground') ground++; }
    expect(ground).toBeGreaterThanOrEqual(28);
  });

  it('turned away from it he may take it again at once', () => {
    const r = onIt();
    for (let k = 0; k < 120 && mode(r) === 'climb'; k++) r.step({ down: ['back'] });
    r.run(8, { down: ['back'] });
    expect(until(r, { down: FWD })).toBeLessThan(25);
  });

  it('in a dodge, with a blow or a throw under way, with the attack held: never from these', () => {
    for (const spec of [{ pressed: ['dodge'], down: FWD }, { pressed: ['throw'], down: FWD }, { pressed: ['attack'], down: ['forward', 'attack'] }] as InputSpec[]) {
      const r = rig(at(0, 1.2), { level: flat([wall, vine()]), combat: createCombatKit().combat });
      r.step(spec);
      let busy = 0;
      for (let k = 0; k < 60; k++) {
        r.step({ down: spec.down });
        const d = (r.p as unknown as { directive: { anim?: unknown; maxSpeed?: number } }).directive;
        if (mode(r) === 'dodge' || d.anim || d.maxSpeed !== undefined) { busy++; expect(mode(r), `step ${k}`).not.toBe('climb'); }
      }
      expect(busy, String(spec.pressed)).toBeGreaterThan(5);
    }
  });

  it('locked on to an enemy and only running, no attack: never; a jump at it takes hold all the same', () => {
    const r = rig(at(0), { level: flat([S(1, box3(-0.6, 0, 3, 0.6, 6, 4)), vine(-0.2, 0.2)]), combat: createCombatKit().combat });
    r.sim.add(new TrainingDummy({ id: 900, pos: { x: 3.2, y: 0, z: 8 }, hp: 999 }));
    const target = (): number | null | undefined => (r.p as unknown as { directive: { targetId?: number | null } }).directive.targetId;
    r.step({});
    r.step({ pressed: ['lock'], down: ['lock'] });
    for (let k = 0; k < 120; k++) {
      r.step({ down: FWD });
      expect([k, target(), mode(r)]).toEqual([k, 900, 'ground']);
    }
    expect(r.p.pos.z).toBeGreaterThan(2.5); // (he stands right at it)
    r.step({ down: FWD, pressed: ['jump'] });
    expect(until(r, { down: ['forward', 'jump'] }, 40)).toBeGreaterThanOrEqual(0);
  });

  it('at its foot, forward let go: A or D takes him off it at once, along the wall, and it does not take him again', () => {
    for (const [x0, x1] of [[-0.2, 0.2], [-1.5, 1.5]]) for (const side of ['left', 'right'] as const) {
      const r = rig(at(0), { level: flat([wall, vine(x0, x1)]) });
      expect(until(r, { down: FWD })).toBeGreaterThanOrEqual(0);
      const from = r.p.pos.x;
      let k = 0;
      for (; k < 6 && mode(r) === 'climb'; k++) r.step({ down: [side] });
      expect([mode(r), k <= 3], `${x1 - x0} m wide, ${side}, after ${k} steps`).toEqual(['ground', true]);
      for (k = 0; k < 40; k++) { r.step({ down: [side] }); expect(mode(r)).toBe('ground'); }
      expect(Math.abs(r.p.pos.x - from)).toBeGreaterThan(1.5);
    }
  });

  it('higher up on a wide one A and D still climb along it; and at its foot no key at all leaves him on it', () => {
    const r = onIt(), y = r.p.pos.y;
    r.run(20, { down: ['right'] });
    expect(mode(r)).toBe('climb');
    expect(r.p.pos.y).toBeCloseTo(y, 1);
    const q = rig(at(0), { level: flat([wall, vine()]) });
    until(q, { down: FWD });
    q.run(20, {});
    expect(mode(q)).toBe('climb');
  });

  it('a jump at it works as before, at a walk and at a sprint', () => {
    for (const down of [['forward'], ['forward', 'sprint']] as Action[][]) {
      const r = rig(at(0, 2.5), { level: flat([wall, vine()]) });
      r.step({ down, pressed: ['jump'] });
      const k = until(r, { down: [...down, 'jump'] });
      expect(k).toBeGreaterThan(0);
      expect(r.p.pos.y).toBeGreaterThan(0.2);
    }
  });
});
