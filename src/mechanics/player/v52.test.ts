// v5.2 — review of v5.1 (a5df12c): (B1) a Phase step is taken only from ground states, free air and calm swimming —
// never out of a mantle / hang / climb / wall run / cling (the mantle's partial lift survived the step and a double jump
// launched from it: an 8.2 m gate topped from the floor); (B2) an end under the water surface is judged by the water
// column down to the bed, as the hazard itself is; (B3) an AIR step is anything but standing on the dry ground the
// refill rule accepts (a skim, or a tread touched for one tick, is not).
import { describe, expect, it } from 'vitest';
import type { Action, Level, River, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { createCombatKit } from '../combat/kit';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, material: 'stone', box: box3(x0, y0, z0, x1, y1, z1) }) as Solid;
const band = (a: number, b: number, h = 0): River => ({ points: [{ x: -65, y: (a + b) / 2 }, { x: 65, y: (a + b) / 2 }], widths: [b - a, b - a], surfaceY: [h, h], flow: 0 });
interface M {
  mode: string;
  grounded: boolean;
  snapResult?: string;
  phaseBlock?: string;
  airPhaseLeft: number;
  airJumpAvailable: boolean;
  airDashAvailable: boolean;
  skimming: boolean;
}
const motor = (r: Rig) => r.p.body as unknown as M;
/** A stand-in combat module that asks for a phaseStep along `dir` on the ticks it is told to. */
function stepper() {
  let req: { x: number; z: number } | null = null;
  const combat = {
    update: (): MotorDirective => {
      const d = req ? ({ ...FREE, phaseStep: req } as MotorDirective) : FREE;
      req = null;
      return d;
    },
    interrupt: () => {},
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  } as PlayerCombatModule;
  return { combat, ask: (x: number, z: number) => (req = { x, z }) };
}

describe('v5.2 B1: no step out of a move that lifts or holds him — the height budget holds', () => {
  for (const variant of ['plain', 'gate', 'delay'] as const)
    it(`the reviewer's 8.2 m closed gate (${variant}), real kit: never topped; peak < 7.5 m`, () => {
      const kit = createCombatKit();
      const west = P(2, -3.5, -1, -40, -1.5, 6.6, 70);
      const east = P(3, 1.5, -1, -40, variant === 'gate' ? 1.65 : 3.5, 8.2, 70);
      const r = rig({ x: 0.97, y: 0, z: 0 }, { settle: 3, combat: kit.combat, level: flatLevel([]) } as never);
      r.p.grantAbility('phase');
      let held = false;
      let peak = 0;
      let topped = false;
      const jumps = [2, 25, 46, 67, 88, 108, variant === 'delay' ? 124 : 123];
      for (let i = 0; i < 189; i++) {
        r.sim.physics.setDynamicSolids([west, east]);
        const jump = jumps.includes(i);
        const ask = i === 123;
        const keep: boolean = jump || (held && ![24, 45, 66, 87, 107, 122].includes(i) && r.p.vel.y > 0 && motor(r).mode === 'air');
        r.step({
          yaw: i >= 109 ? Math.PI / 2 : -1.1108657904434949,
          down: ['forward', 'sprint', ...(keep ? (['jump'] as Action[]) : []), ...(ask ? (['ability3'] as Action[]) : [])],
          pressed: [...(jump ? (['jump'] as Action[]) : []), ...(ask ? (['ability3'] as Action[]) : [])],
          released: held && !keep ? ['jump'] : [],
        } as never);
        held = keep;
        peak = Math.max(peak, r.p.pos.y);
        if (r.p.motor.grounded && r.p.pos.y > 8) topped = true;
      }
      expect(topped).toBe(false);
      expect(peak).toBeLessThan(7.5);
    });
  it("the reviewer's transfer (seed 13): a step asked mid-mantle is refused ('state'); the 7.5 m east wall is not topped", () => {
    // (the reviewer's generator, seed 13, side +1, delay 13: a 3.5 m alley, west 6.5 m, east 7.5 m; wall kicks up the
    //  west wall into a ledge hang, a mantle, then Phase + jump 13 ticks into the mantle)
    const seed = 13;
    const rng = new Rng((seed + 17) * 17911);
    const w = [1.5, 1.75, 2.5, 3.75][seed % 4];
    const yaw = -rng.range(0.54, 1.38);
    const j = Math.round(rng.range(1, 13));
    const kit = createCombatKit();
    const west = P(2, -w - 2, -1, -40, -w, 6.5, 70);
    const east = P(3, w, -1, -40, w + 2, 7.5, 70);
    const r = rig({ x: w - 0.53, y: 0, z: 0 }, { settle: 3, combat: kit.combat, level: flatLevel([west, east]) } as never);
    r.p.grantAbility('phase');
    const m = motor(r);
    let start = -1;
    let contact = -1;
    let peak = 0;
    let asked = '';
    let mantled = false;
    for (let i = 0; i < 200; i++) {
      const prior = m.mode;
      const was = m.grounded;
      const wall = prior === 'wallRun' || prior === 'wallSlide';
      if (wall) {
        if (contact < 0) contact = i;
      } else contact = -1;
      if (prior === 'mantle' && start < 0) {
        start = i;
        mantled = true;
      }
      const ask = start >= 0 && i === start + 13;
      const jump = start < 0 ? i === j || prior === 'ledgeHang' || (wall && i - contact === seed % 8) : ask;
      const b: Action[] = [...(jump ? (['jump'] as Action[]) : []), ...(ask ? (['ability3'] as Action[]) : [])];
      r.step({ yaw: start < 0 ? yaw : Math.PI / 2, down: ['forward', 'sprint', ...b, ...(!was && r.p.vel.y > 0 ? (['jump'] as Action[]) : [])], pressed: b } as never);
      if (ask) asked = `${prior} → ${m.snapResult} / ${m.phaseBlock}`;
      peak = Math.max(peak, r.p.pos.y);
    }
    expect(mantled, 'the generator reached the mantle').toBe(true);
    expect(asked).toBe("mantle → blocked / state");
    expect(peak).toBeLessThan(7.5);
  });
  for (const when of ['wallRun', 'ledgeHang', 'mantle'] as const)
    it(`a step asked in a ${when} (the reviewer's seed-13 alley) is refused — 'state', no cost, no lockout`, () => {
      const seed = 13;
      const rng = new Rng((seed + 17) * 17911);
      const w = [1.5, 1.75, 2.5, 3.75][seed % 4];
      const yaw = -rng.range(0.54, 1.38);
      const j = Math.round(rng.range(1, 13));
      const st = stepper();
      const r = rig({ x: w - 0.53, y: 0, z: 0 }, { settle: 3, combat: st.combat, level: flatLevel([P(2, -w - 2, -1, -40, -w, 6.5, 70), P(3, w, -1, -40, w + 2, 7.5, 70)]) } as never);
      const m = motor(r);
      const lock = r.p.body as unknown as { phaseLockT: number };
      let contact = -1;
      let got = '';
      for (let i = 0; i < 200 && !got; i++) {
        const prior = m.mode;
        const wall = prior === 'wallRun' || prior === 'wallSlide';
        if (wall) {
          if (contact < 0) contact = i;
        } else contact = -1;
        const ask = prior === when;
        if (ask) st.ask(1, 0);
        const left = m.airPhaseLeft;
        const jump = i === j || prior === 'ledgeHang' || (wall && i - contact === seed % 8);
        r.step({ yaw, down: ['forward', 'sprint', ...(jump ? (['jump'] as Action[]) : [])], pressed: jump ? ['jump'] : [] } as never);
        if (ask) {
          got = `${m.snapResult}/${m.phaseBlock}`;
          expect(lock.phaseLockT).toBe(0);
          expect(m.airPhaseLeft).toBe(left);
        }
      }
      expect(got).toBe('blocked/state');
    });
  it('in free air a step changes none of his jumps: double jump, air dash and the air-step count only as stated', () => {
    const s = stepper();
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 3, combat: s.combat, level: flatLevel([]) } as never);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(5, { down: ['jump'] });
    const m = motor(r);
    const before = { dj: m.airJumpAvailable, dash: m.airDashAvailable, vy: r.p.vel.y };
    s.ask(0, 1);
    r.step({ down: ['jump'] });
    expect(m.snapResult).toBe('applied');
    expect({ dj: m.airJumpAvailable, dash: m.airDashAvailable }).toEqual({ dj: before.dj, dash: before.dash });
  });
});

describe('v5.2 B2: a step never ends inside boundary water — the end is judged by the water column', () => {
  const lake = (l: Level) => {
    flatLevel([])(l);
    l.terrain = terrainFromFn(-40, -40, 0.5, 161, 161, (_x, z) => (z < 0 ? 0.3 : -3));
    l.rivers = [band(0, 38)];
    l.zones = [{ kind: 'deepWater', id: 8, box: box3(-20, -6, 6, 20, -1.05, 35) }] as Level['zones'];
  };
  it("the reviewer's swimmer (forward + F toward a zone whose ceiling is 1 m under the surface): shortened before it or refused; no return", () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0.3, z: -4 }, { settle: 3, combat: kit.combat, level: lake } as never);
    r.p.grantAbility('phase');
    let done = false;
    for (let i = 0; i < 200 && !done; i++) {
      if (motor(r).mode === 'swim' && r.p.pos.z > 1.5) {
        const z0 = r.p.pos.z;
        r.step({ down: ['forward', 'ability3'], pressed: ['ability3'] });
        const res = motor(r).snapResult;
        expect(res === 'blocked' || r.p.pos.z < 6 - 0.3, `${res} at z ${r.p.pos.z} (from ${z0})`).toBe(true);
        expect(r.p.hazardReturns).toBe(0);
        done = true;
      } else r.step({ down: ['forward'] });
    }
    expect(done).toBe(true);
  });
  it('a submerged airborne end (a swim jump, then the step on the next tick): the same rule', () => {
    const s = stepper();
    const r = rig({ x: 0, y: 0.3, z: -4 }, { settle: 3, combat: s.combat, level: lake } as never);
    r.until(() => motor(r).mode === 'swim' && r.p.pos.z > 1.5, { down: ['forward'] }, 200);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    s.ask(0, 1);
    r.step({ down: ['forward'] });
    const res = motor(r).snapResult;
    expect(res === 'blocked' || r.p.pos.z < 6 - 0.3 + 0.2, `${res} at ${JSON.stringify(r.p.pos)}`).toBe(true);
    expect(r.p.hazardReturns, 'not returned on the commit tick (what follows is his own air speed)').toBe(0);
  });
});

describe('v5.2 B3: the air-step count follows the refill rule, not `grounded`', () => {
  it('two air steps, then a SKIM on water: a third step is refused (a skim refills nothing)', () => {
    const s = stepper();
    const level = (l: Level) => {
      flatLevel([P(1, -6, -1, -10, 6, 10, 0)])(l);
      l.terrain = terrainFromFn(-40, -40, 0.5, 161, 241, () => -3);
      l.rivers = [band(0, 80)];
    };
    const r = rig({ x: 0, y: 10, z: -6 }, { settle: 3, combat: s.combat, level } as never);
    const m = motor(r);
    let airAt = -1;
    let applied = 0;
    let third = '';
    for (let i = 0; i < 400 && !third; i++) {
      const steps = airAt >= 0 && (i === airAt + 2 || i === airAt + 33);
      const late = airAt >= 0 && i > airAt + 64 && m.skimming;
      if (steps || late) s.ask(0, 1);
      r.step({ down: ['forward', 'sprint'] });
      if (airAt < 0 && !m.grounded) airAt = i;
      if (steps && m.snapResult === 'applied') applied++;
      if (late) third = `${m.snapResult} / ${m.phaseBlock}`;
    }
    expect(applied, 'two air steps').toBe(2);
    expect(third, 'a step while skimming').toBe('blocked / airSteps');
  });
  it('two air steps, a 5 cm tread touched for one tick and removed: a third step is refused', () => {
    const s = stepper();
    const r = rig({ x: 0, y: 30, z: -0.5 }, { settle: 3, combat: s.combat, level: flatLevel([P(1, -7, 0, -4, 7, 30, 0)]) } as never);
    const m = motor(r);
    const tread = P(5, -4, 0, 26.5, 4, 1.1, 26.55);
    let contact = -1;
    let third = '';
    for (let i = 0; i < 210; i++) {
      r.sim.physics.setDynamicSolids(contact >= 0 ? [] : [tread]);
      if (i === 14 || i === 44 || (contact > 0 && i === contact + 1)) s.ask(0, 1);
      r.step({ down: ['forward', 'sprint'] });
      if (contact > 0 && i === contact + 1) {
        third = `${m.snapResult} / ${m.phaseBlock}`;
        break;
      }
      if (contact < 0 && i > 65 && m.grounded) contact = i;
    }
    expect(contact, 'touched the tread').toBeGreaterThan(0);
    expect(third).toBe('blocked / airSteps');
  });
  it('on a held, standable floor the count refills and ground steps stay free (control)', () => {
    const s = stepper();
    const r = rig({ x: 0, y: 0, z: 0 }, { settle: 3, combat: s.combat, level: flatLevel([]) } as never);
    const m = motor(r);
    const res: string[] = [];
    for (let i = 0; i < 200; i++) {
      if (i % 40 === 0) s.ask(0, 1);
      r.step({});
      if (i % 40 === 0) res.push(m.snapResult ?? '');
    }
    expect(res.every((x) => x === 'applied')).toBe(true);
  });
});

// v5.3 — review of v5.2: an AIRBORNE Phase step keeps the coyote window exactly (a step never changes which jumps he
// has). The reviewer's side.cjs: sprint off a 5 m deck; F on the first airborne tick (0.1 s of coyote left).
describe('v5.3: an airborne step keeps the coyote window', () => {
  for (const when of [-1, 0, 1, 2])
    it(when < 0 ? 'control (no step): Space on the first airborne tick is a ground jump' : `F on the first airborne tick, Space ${when} tick(s) later: a GROUND jump, the double kept`, () => {
      const { combat } = createCombatKit();
      const r = rig({ x: 0, y: 5, z: -3 }, { combat, settle: 3, level: flatLevel([P(7, -5, -1, -8, 5, 5, 0)]) });
      (r.p as unknown as { grantAbility(id: string): void }).grantAbility('phase');
      const m = r.p.body as unknown as M & { lastJump: string | null; coyoteLeft(): number };
      let left = -1;
      let done = false;
      for (let i = 0; i < 100 && !done; i++) {
        if (left < 0 && m.mode === 'air') left = i;
        const press = left === i && when >= 0;
        const j = left >= 0 && i === left + Math.max(0, when);
        const b: Action[] = [...(press ? (['ability3'] as Action[]) : []), ...(j ? (['jump'] as Action[]) : [])];
        const before = m.coyoteLeft();
        r.step({ down: ['forward', 'sprint', ...b], pressed: b });
        if (press && when > 0) {
          expect(m.snapResult).toBe('applied');
          expect(m.coyoteLeft()).toBeCloseTo(Math.max(0, before - 1 / 60), 6); // the window runs on as without the step
        }
        if (j) {
          if (when >= 0) expect(m.snapResult === 'applied' || when > 0).toBe(true);
          expect(m.lastJump).toBe('ground');
          expect(m.airJumpAvailable).toBe(true);
          done = true;
        }
      }
      expect(done).toBe(true);
    });
});
