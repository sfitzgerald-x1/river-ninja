// v4.2 (review of ed1f434 / 2279fa0): the Phase step's sweep is continuous (no tunnelling at a corner) and ends exactly
// contact − 0.1 m short of a body; it follows walkable ground with the FOOTPRINT (ramps, kerbs, 0.40 m steps, stairs)
// and compares SETTLED feet for safeDrop; a wedged still Phase re-validates its stored clear pose; the sprint-attack
// drive cap judges the actual destination's support (short ledges).
import { describe, expect, it } from 'vitest';
import type { Actor, Level, Solid, Zone } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY, MOVE } from '../shared/tuning';
import { alleyWalls, flatLevel, singleWall } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
function seam() {
  let next: Partial<MotorDirective> | null = null;
  let every: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void; hold(d: Partial<MotorDirective> | null): void } = {
    once: (d) => void (next = d),
    hold: (d) => void (every = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(every ?? {}), ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const res = (r: Rig) => (r.p.body as unknown as MotorView & { snapResult?: string }).snapResult;
const phase = (r: Rig, c: ReturnType<typeof seam>, dir = { x: 0, z: 1 }) => {
  const from = { ...r.p.pos };
  c.once({ phaseStep: dir } as never);
  r.step({ yaw: 0 });
  return { from, to: { ...r.p.pos }, result: res(r), d: Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z) };
};

describe('v4.2 (d): a continuous sweep and the exact stand-off', () => {
  it('a diagonal panel clip occupying travel 2.03–2.07 m between two samples ends the step (was: the full 6 m)', () => {
    const rad = BODY_SIZE.player.radius;
    const dg = Math.SQRT1_2;
    const corner = P(9, 2.03 * dg + rad, -1, 2.07 * dg - rad - 0.8, 2.03 * dg + rad + 0.1, 5, 2.07 * dg - rad);
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([corner]) });
    const o = phase(r, c, { x: 1, z: 1 });
    expect(o.result).toBe('applied');
    expect(o.d).toBeLessThan(2.1);
    expect(r.sim.physics.isFree(r.p.body.bounds())).toBe(true);
  });
  for (const zc of [6, 6.03, 6.5])
    it(`a body centred at z ${zc}: the step ends exactly contact − 0.1 m short (± 2 mm)`, () => {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([]) });
      const d = new TrainingDummy({ id: 91, pos: { x: 0, y: 0, z: zc } });
      r.sim.add(d as unknown as Actor);
      const b = d.bounds();
      const dr = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
      const contact = zc - (BODY_SIZE.player.radius + dr);
      const o = phase(r, c);
      const want = Math.min(ABILITY.phase.distance, contact - 0.1);
      if (contact >= ABILITY.phase.distance) expect(o.to.z).toBeCloseTo(ABILITY.phase.distance, 2);
      else expect(Math.abs(o.to.z - want)).toBeLessThanOrEqual(0.002);
    });
  it('a body passed THROUGH (centred at 3) does not shorten the step', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([]) });
    r.sim.add(new TrainingDummy({ id: 92, pos: { x: 0, y: 0, z: 3 } }) as unknown as Actor);
    expect(phase(r, c).to.z).toBeCloseTo(ABILITY.phase.distance, 2);
  });
});

describe('v4.2 (e): walkable ground with the footprint; the exact drop limit', () => {
  const walkTo = (solids: Solid[], terrain?: (x: number, z: number) => number) => {
    const lvl = (l: Level) => {
      flatLevel(solids)(l);
      if (terrain) l.terrain = terrainFromFn(-15, -15, 0.05, 601, 601, terrain);
    };
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: lvl });
    const o = phase(r, c);
    const w = rig({ x: 0, y: 0, z: 0 }, { level: lvl });
    const ok = w.until(() => w.p.pos.z >= ABILITY.phase.distance, { yaw: 0, down: ['forward'] }, 240);
    return { o, walked: ok >= 0, rise: o.to.y };
  };
  it('up a 20° ramp: the full distance (walking gets there too), never above the ground it walked', () => {
    const t = (_x: number, z: number) => Math.max(0, z - 2.32) * Math.tan((20 * Math.PI) / 180);
    const { o, walked } = walkTo([], t);
    expect(walked).toBe(true);
    expect(o.d).toBeGreaterThan(ABILITY.phase.distance - 0.15);
    // (physics rests the body on its highest footprint sample: the leading corners 0.9 R ahead)
    expect(o.to.y).toBeLessThan(t(0, o.to.z + BODY_SIZE.player.radius * 0.9) + 0.01);
  });
  for (const [name, solids] of [
    ['a 0.15 m kerb', [P(1, -4, -1, 2.52, 4, 0.15, 12)]],
    ['a 0.40 m step', [P(1, -4, -1, 2.52, 4, 0.4, 12)]],
    ['a stair flight (0.25 m risers)', [P(1, -4, -1, 2.35, 4, 0.25, 3.15), P(2, -4, -1, 3.15, 4, 0.5, 4.15), P(3, -4, -1, 4.15, 4, 0.75, 10)]],
  ] as [string, Solid[]][])
    it(`${name}: the step goes the distance walking allows`, () => {
      const { o, walked } = walkTo(solids);
      expect(walked).toBe(true);
      expect(o.result).toBe('applied');
      expect(o.d).toBeGreaterThan(ABILITY.phase.distance - 0.15);
    });
  it('a 0.41 m step blocks at its toe', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([P(1, -4, -1, 2.52, 4, 0.41, 12)]) });
    const o = phase(r, c);
    expect(o.to.z).toBeLessThan(2.52 - BODY_SIZE.player.radius * 0.9 + 0.01);
    expect(o.to.y).toBeLessThan(0.05);
  });
  for (const deg of [55, 60, 65])
    it(`a ${deg}° slope: no height gained (grounded and airborne)`, () => {
      for (const air of [false, true]) {
        const c = seam();
        const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: (l) => { flatLevel([])(l); l.terrain = terrainFromFn(-15, -15, 0.05, 601, 601, (_x, z) => Math.max(0, z - 2.32) * Math.tan((deg * Math.PI) / 180)); } });
        if (air) {
          r.step({ down: ['jump'], pressed: ['jump'] });
          r.run(13, { down: ['jump'] });
        }
        const y0 = r.p.pos.y;
        const o = phase(r, c);
        expect(o.to.y - y0, `${deg}° air ${air}`).toBeLessThan(0.11);
      }
    });
  for (const drop of [4.0, 4.01, 12])
    it(`from a deck ${drop} m up (v5.1: safeDrop gone): the full step out over the drop`, () => {
      const c = seam();
      const r = rig({ x: 0, y: drop, z: 0 }, { combat: c, level: flatLevel([P(1, -4, -1, -6, 4, drop, 3)]) });
      const o = phase(r, c);
      expect(o.to.z).toBeCloseTo(ABILITY.phase.distance, 2);
    });
});

describe('v4.2 (f): a wedged still Phase re-validates its stored clear pose', () => {
  for (const changed of ['no change', 'new occupant', 'new hazard'] as const)
    it(`${changed}: never rolled back into a body or a hazard; no pip`, () => {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([P(1, -5, -1, 2.4, 5, 10, 3)]) });
      r.sim.add(new TrainingDummy({ id: 91, pos: { x: 0, y: 0, z: 1.8 } }) as unknown as Actor);
      c.hold({ phased: true, allowParkour: false });
      r.run(60, { down: ['forward'] });
      const last = { ...(r.p as unknown as { lastClear: { x: number; y: number; z: number } }).lastClear };
      c.hold({ allowParkour: false });
      if (changed === 'new occupant') r.sim.add(new TrainingDummy({ id: 92, pos: last }) as unknown as Actor);
      if (changed === 'new hazard') r.sim.level.zones.push({ id: 11, kind: 'killVolume', box: box3(-3, -1, last.z - 0.05, 3, 3, last.z + 0.05) } as Zone);
      const hp = r.p.hud().hp;
      const wedged = { ...r.p.pos };
      for (let i = 0; i < 6; i++) {
        r.step();
        expect(r.sim.physics.inZone(r.p.bounds(), 'killVolume')).toBe(false);
        if (i === 0 && changed === 'no change') {
          // (REVEAL — the reveal tick: clear of every body, and pushed no further than the two radii + the 2 cm skin from
          //  the wedged pose)
          for (const a of r.sim.actors) {
            if (a === r.p || !a.alive()) continue;
            const b = a.bounds();
            const ra = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
            expect(Math.hypot(a.pos.x - r.p.pos.x, a.pos.z - r.p.pos.z)).toBeGreaterThanOrEqual(0.35 + ra - 1e-6);
            expect(Math.hypot(r.p.pos.x - wedged.x, r.p.pos.z - wedged.z)).toBeLessThanOrEqual(0.35 + ra + 0.02 + 1e-6);
          }
        }
      }
      expect(r.p.hud().hp).toBe(hp);
      // (REVEAL: a still Phase ending wedged IS a Phase reveal — on that step he is pushed out of the body (outward,
      //  else sideways, never through it), no longer a 3-step wait and a rollback onto the stored pose: clear of it)
      if (changed === 'no change') {
        const occupied = r.sim.actors.some((a) => a !== r.p && a.alive() && Math.hypot(a.pos.x - r.p.pos.x, a.pos.z - r.p.pos.z) < 0.68);
        expect(occupied).toBe(false);
      }
      if (changed === 'new occupant') {
        const occupied = r.sim.actors.some((a) => a !== r.p && a.alive() && Math.hypot(a.pos.x - r.p.pos.x, a.pos.z - r.p.pos.z) < 0.68);
        expect(occupied).toBe(false);
      }
    });
});

describe('v4.2 (g): the sprint-attack drive cap judges the actual destination', () => {
  for (const y of [0.31, 0.35, 0.4, 0.5, 0.8, 4])
    it(`a 20 m/s sprint-attack drive off a ${y} m deck: every unsupported tick moves ≤ sprint speed`, () => {
      const c = seam();
      const r = rig({ x: 0, y, z: 0 }, { combat: c, level: flatLevel([P(2, -4, -1, -7, 4, y, 1)]) });
      c.hold({ setVelXZ: { x: 0, z: 20 }, anim: { anim: 'sprintAttack', time: 0, progress: 0.3 } } as never);
      let worst = 0;
      for (let i = 0; i < 22; i++) {
        const z = r.p.pos.z;
        r.step({});
        // (the displacement of every tick that ends unsupported, and the stored speed)
        if (!r.p.body.grounded) worst = Math.max(worst, (r.p.pos.z - z) * 60, r.p.body.speedXZ());
      }
      expect(worst).toBeLessThanOrEqual(MOVE.sprintSpeed + 1e-6);
    });
  it('on flat ground the drive is not capped (20 m/s)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([]) });
    c.hold({ setVelXZ: { x: 0, z: 20 }, anim: { anim: 'sprintAttack', time: 0, progress: 0.3 } } as never);
    r.run(4, {});
    const z = r.p.pos.z;
    r.step({});
    expect((r.p.pos.z - z) * 60).toBeGreaterThan(19); // (the displacement: the stored speed is under the global 15 m/s cap)
  });
});

describe('v4.2: the budget still holds with Phase steps (60 trials each)', () => {
  for (const geometry of ['wall', 'alley', 'corner', 'deck'] as const)
    it(`${geometry}: no 7.5 m top`, () => {
      const raised = geometry === 'deck' ? 3 : 0;
      const h = 7.5 + raised;
      const solids = geometry === 'alley' ? alleyWalls(3, h) : geometry === 'corner' ? [...singleWall(h), P(9, 1.5, -1, -10, 4, h, 12)] : [...singleWall(h), ...(raised ? [P(7, -20, -1, -20, 20, 3, 10)] : [])];
      let tops = 0;
      for (let t = 0; t < 60; t++) {
        const c = seam();
        const yaw0 = geometry === 'alley' ? ((-20 - (t % 5) * 8) * Math.PI) / 180 : ((geometry === 'corner' ? 30 : 0) * (t % 2 === 0 ? 1 : -1) * Math.PI) / 180;
        const r = rig({ x: geometry === 'alley' ? 0.85 : geometry === 'corner' ? -0.75 : 0, y: raised, z: geometry === 'alley' ? 2 : 4.3 + (t % 3) * 0.7 }, { yaw: yaw0, combat: c, level: flatLevel(solids) });
        const ph = ((t % 12) * 2 * Math.PI) / 12;
        let asked = false;
        let jumped = false;
        let last = -10;
        for (let i = 0; i < 170; i++) {
          const b = r.p.body;
          const pressed: ('jump' | 'dodge')[] = [];
          if (!jumped && i >= 12 + (t % 7)) {
            jumped = true;
            pressed.push('jump');
          }
          if (jumped && ['wallRun', 'wallSlide', 'ledgeHang', 'climb'].includes(b.mode) && i - last >= 5) pressed.push('jump');
          if (jumped && b.mode === 'air' && b.airJumpAvailable && r.p.vel.y < 1 && i % 9 === t % 9) pressed.push('jump');
          if (pressed.includes('jump')) last = i;
          if (!asked && jumped && (b.mode === 'wallRun' || b.mode === 'ledgeHang' || (b.mode === 'air' && i > 30 + (t % 11)))) {
            asked = true;
            c.once({ phaseStep: { x: Math.sin(ph), z: Math.cos(ph) } } as never);
          }
          r.step({ yaw: yaw0, down: ['forward', 'sprint', 'jump'], pressed });
          if ((b.grounded && b.pos.y >= h - 0.08) || (b.mode === 'ledgeHang' && b.pos.y >= h - 1.75)) {
            tops++;
            break;
          }
        }
      }
      expect(tops).toBe(0);
    });
});
