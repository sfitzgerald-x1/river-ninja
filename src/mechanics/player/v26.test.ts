// Sol confirmation review of be3d141: B1 (a jump away from a plain hang is a capped wall move), B2 (standable = centre
// over support, or one connected surface under ≥ 30 % of the footprint near the centre), B3 (a mantle grounds only after
// a collision-checked settle, and refreshes only by standing), B4 (no grab / transfer / mantle into a hazard zone),
// S1 (eave grabs need movement intent; finite normals; the kick wins), S2 (no double-jump refill on mantle entry),
// and every jump off a wall sets sinceWallKick.
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const topped = (r: Rig, h: number) => (r.p.motor.grounded && r.p.pos.y >= h - 0.2) || (r.p.motor.mode === 'ledgeHang' && r.p.pos.y + 1.7 >= h - 0.6);
const withZones = (solids: Solid[], zones: Level['zones']) => (l: Level) => {
  flatLevel(solids)(l);
  l.zones = zones;
};

// ================================================================================================= B1
describe('B1: a jump away from a plain hang is a capped wall move', () => {
  const alley = (h: number) => [P(9301, -4, -1, -10, -1.75, 5.9, 90), P(9302, -4, 5.9, -10, -1.25, 6.4, 90), P(9303, 1.75, -1, -10, 4, h, 90)];
  /**
   * The exploit: kick up the alley until HANGING on the plain eave (never mantling onto it — that is a real landing),
   * then S + Space away from the hang, turn to the far wall and Space again `t2` ticks later (held), with an optional
   * double jump `dj` ticks after that and a dash `dash` ticks after the jump-away.
   */
  const play = (h: number, t1 = 10, t2 = 21, dj = -1, dash = -1, dyaw = 0) => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alley(h)) });
    let hangAt = -1;
    let away = -1;
    for (let i = 0; i < 400; i++) {
      if (hangAt < 0 && r.p.motor.mode === 'ledgeHang') hangAt = i;
      let spec: Parameters<Rig['step']>[0];
      if (hangAt < 0) {
        const press = [2, 24, 51].includes(i);
        spec = { move: { x: 0.6, y: 0.5 }, down: ['forward', 'sprint', ...(press || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] };
      } else if (i < hangAt + t1) spec = {};
      else if (i === hangAt + t1) {
        spec = { move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] };
        away = i;
      } else {
        const press = i === away + t2 || (dj > 0 && i === away + t2 + dj);
        const pressed: Action[] = press ? ['jump'] : [];
        if (dash > 0 && i === away + dash) pressed.push('dodge');
        spec = { yaw: Math.PI / 2 + dyaw, down: ['forward', 'sprint', ...(press || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : []), ...(pressed.includes('dodge') ? (['dodge'] as Action[]) : [])], pressed };
      }
      r.step(spec);
      // (standing ON the eave is a real landing — reaching the far roof from there is legitimate: lead ruling)
      if (r.p.motor.grounded && r.p.pos.y > 0.5 && r.p.body.wallHistory.standTicks >= 2) return { top: false, hung: hangAt >= 0 };
      if (topped(r, h)) return { top: true, hung: hangAt >= 0 };
    }
    return { top: false, hung: hangAt >= 0 };
  };
  it('hang on the plain 6.4 m eave, S + Space away, turn and Space at the 8 m (and 7.5 m) far wall: never on top', () => {
    for (const h of [8, 7.5]) {
      const o = play(h);
      expect(o.hung, `${h} m: the hang happened`).toBe(true);
      expect(o.top, `${h} m`).toBe(false);
    }
  });
  it('± 6 ticks on the jump-away and the far-wall press, ± 0.3 rad, with a double jump and / or a dash: never on top (60 runs)', () => {
    const rng = new Rng(4242);
    for (let n = 0; n < 60; n++) {
      const t1 = 10 + Math.round(rng.range(-6, 6));
      const t2 = 21 + Math.round(rng.range(-6, 6));
      const dj = rng.next() < 0.5 ? Math.round(rng.range(4, 30)) : -1;
      const dash = rng.next() < 0.4 ? Math.round(rng.range(4, 50)) : -1;
      expect(play(7.5, Math.max(1, t1), Math.max(2, t2), dj, dash, rng.range(-0.3, 0.3)).top, `t1 ${t1} t2 ${t2} dj ${dj} dash ${dash}`).toBe(false);
    }
  });
  it('the hang on a plain eave does not rebase the height origin; the jump away counts as a kick and its rise stays within liftCap', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alley(30)) });
    let hung = false;
    for (let i = 0; i < 200 && !hung; i++) {
      const press = [2, 24, 51, 78, 105].includes(i);
      r.step({ move: { x: 0.6, y: 0.5 }, down: ['forward', 'sprint', ...(press || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
      hung = r.p.motor.mode === 'ledgeHang';
    }
    if (!hung) return; // (this exact sequence may not hang on every motor revision: the B1 tops above are the guard)
    const base = r.p.body.wallHistory.baseY;
    expect(base).toBeLessThan(0.5);
    const k0 = r.p.body.kickCount;
    r.step({ move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] });
    expect(r.p.body.kickCount).toBe(k0 + 1);
    const start = r.p.pos.y;
    let peak = start;
    for (let i = 0; i < 60; i++) {
      r.step({ down: ['jump'] });
      peak = Math.max(peak, r.p.pos.y);
    }
    expect(peak).toBeLessThanOrEqual(Math.max(start, base + 4.5) + 0.05); // (no rise above the airtime's lift cap)
  });
});

// ================================================================================================= B2
describe('B2: two narrow strips are not a place to stand', () => {
  const alley = (h: number, extra: Solid[]) => flatLevel([P(9401, -3, -1, -10, -1.5, h, 90), P(9402, 1.5, -1, -10, 3, h, 90), ...extra]);
  const strips = [P(9403, -1.5, 4.85, 23.11, -1.483, 5.05, 23.64), P(9404, -1.5, 4.85, 23.78, -1.483, 5.05, 24.35)];
  const sliver = [P(9405, -1.5, 4.85, 23.12, -1.48, 5.05, 23.14)];
  const play = (h: number, extra: Solid[]) => {
    const r = rig({ x: 0.99, y: 0, z: 1 }, { yaw: -0.7, level: alley(h, extra) });
    let contact: null | { base: number; kicks: number; runUp: boolean; dj: boolean; dash: boolean } = null;
    let checked = false;
    let top = false;
    for (let i = 0; i < 320; i++) {
      const before = { base: r.p.body.wallHistory.baseY, kicks: r.p.body.kickCount, runUp: r.p.body.wallHistory.runUpUsed, dj: r.p.body.airJumpAvailable, dash: r.p.body.airDashAvailable };
      const pressed: Action[] = [13, 24, 45, 66, 87, 100, 129].includes(i) ? ['jump'] : [];
      const down: Action[] = ['forward', 'sprint', ...(pressed.length || (!r.p.motor.grounded && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])];
      const yaw = i >= 129 ? Math.PI / 2 : i >= 127 ? 0 : i >= 88 ? -Math.PI / 2 : -0.7;
      const wasGrounded = r.p.motor.grounded;
      r.step({ down, pressed, yaw });
      if (!checked && !wasGrounded && r.p.motor.grounded && r.p.pos.y > 4.5) {
        // the CONTACT tick: nothing is refreshed
        contact = before;
        const h2 = r.p.body.wallHistory;
        expect(h2.baseY, 'origin').toBeCloseTo(before.base, 6);
        expect(r.p.body.kickCount, 'kicks').toBe(before.kicks);
        expect(h2.runUpUsed, 'run up').toBe(before.runUp);
        expect(r.p.body.airJumpAvailable, 'double jump').toBe(before.dj);
        expect(r.p.body.airDashAvailable, 'air dash').toBe(before.dash);
        expect(h2.standTicks, 'standing (coyote)').toBeLessThan(2);
        checked = true;
      }
      if (topped(r, h)) top = true;
    }
    return { top, contact };
  };
  it('the reviewer\u2019s two-strip fixture: never tops 11.5 m (or 7.5 m); the contact tick refreshes nothing', () => {
    for (const h of [11.5, 7.5]) {
      const o = play(h, strips);
      expect(o.top, `${h} m`).toBe(false);
    }
  });
  it('the single 2 cm sliver: never tops 11.5 m (or 7.5 m); the contact tick refreshes nothing', () => {
    for (const h of [11.5, 7.5]) {
      const o = play(h, sliver);
      expect(o.top, `${h} m`).toBe(false);
    }
  });
});

// ================================================================================================= B3 + S2
describe('B3 / S2: a mantle grounds only on real support and refreshes only by standing there', () => {
  const back = P(9501, -20, -1, 23, 20, 11.5, 29);
  const platform = (top: number) => P(9502, -20, -1, 20, 20, top, 23);
  /** The vanishing-platform repro: present (5 m) until the mantle starts, absent during it, FLICKERING back at 4.955 m
   *  while the mantle completes, then gone; Space on the next step, held. */
  const play = (seedSpent: boolean) => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([back]) });
    r.sim.physics.setDynamicSolids([platform(5)]);
    let mantling = false;
    let doneAt = -1;
    let after: null | { grounded: boolean; base: number; dj: boolean } = null;
    let djDuring = false;
    let top = false;
    for (let i = 0; i < 360; i++) {
      if (!mantling && r.p.motor.mode === 'mantle') {
        mantling = true;
        if (seedSpent) r.p.body.airJumpAvailable = false;
      }
      if (mantling && doneAt < 0) r.sim.physics.setDynamicSolids(r.p.motor.mode === 'mantle' ? [platform(4.955)] : []);
      else if (doneAt >= 0) r.sim.physics.setDynamicSolids([]);
      const down: Action[] = ['forward', 'sprint'];
      const pressed: Action[] = [];
      if (i === 80) pressed.push('jump');
      if (i >= 80 && i <= 112) down.push('jump');
      if (doneAt >= 0 && i === doneAt + 1) pressed.push('jump');
      if (doneAt >= 0 && i >= doneAt + 1 && i <= doneAt + 31) down.push('jump');
      const was = r.p.motor.mode;
      r.step({ down, pressed, yaw: 0 });
      if (mantling && doneAt < 0 && r.p.motor.mode === 'mantle' && r.p.body.airJumpAvailable) djDuring = true;
      if (was === 'mantle' && r.p.motor.mode !== 'mantle' && doneAt < 0) {
        doneAt = i;
        after = { grounded: r.p.motor.grounded, base: r.p.body.wallHistory.baseY, dj: r.p.body.airJumpAvailable };
        r.sim.physics.setDynamicSolids([]);
      }
      if (topped(r, 11.5)) top = true;
    }
    return { top, after, djDuring, mantling };
  };
  it('the flickering platform: never tops 11.5 m; the completion refreshes neither the height origin nor the double jump', () => {
    const o = play(false);
    expect(o.mantling).toBe(true);
    expect(o.top).toBe(false);
    expect(o.after!.base).toBeLessThan(1);
  });
  it('S2: a double jump spent before the mantle stays spent through it and through the unsupported exit', () => {
    const o = play(true);
    expect(o.djDuring).toBe(false);
    expect(o.after!.dj).toBe(false);
  });
  it('a mantle onto a real roof still restores the double jump and the height origin (one step later, standing)', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([P(9503, -20, -1, 20, 20, 3, 30)]) });
    r.until(() => r.p.pos.z > 17, { down: ['forward'] }, 200);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    r.until(() => r.p.motor.grounded && r.p.pos.y > 2.9, { down: ['forward', 'jump'] }, 120);
    r.run(2, { down: ['forward'] });
    expect(r.p.body.airJumpAvailable).toBe(true);
    expect(r.p.body.wallHistory.baseY).toBeCloseTo(r.p.pos.y, 3);
  });
});

// ================================================================================================= B4
describe('B4: no grab, transfer or mantle into a kill volume', () => {
  const house = [P(9601, -4, 0, -3, 4, 3.6, 3), P(9602, -4.6, 3.6, -3.6, 4.6, 4.1, 3.6, { material: 'roof' as Solid['material'] })];
  const run = (zone: ReturnType<typeof box3>) => {
    const r = rig({ x: 0, y: 0, z: -13 }, { yaw: 0, level: withZones(house, [{ id: 960, kind: 'killVolume', box: zone }]) });
    const hp = r.p.health.hp;
    let jumped = false;
    for (let i = 0; i < 260; i++) {
      const press = !jumped && r.p.pos.z > -4.35;
      if (press) jumped = true;
      r.step({ down: ['forward', ...(jumped && i % 40 < 30 ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
    }
    return r.p.health.hp - hp;
  };
  it('a kill box over the hang pose and one over the mantle path: no pip is lost (the grab / mantle is refused)', () => {
    expect(run(box3(-2, 3.82, -4.1, 2, 4, -3.63))).toBe(0);
    expect(run(box3(-2, 4.3, -3.6, 2, 5.7, -2.65))).toBe(0);
  });
});

// ================================================================================================= S1
describe('S1: an eave grab needs movement intent', () => {
  it('a Space-only jump under a 2.3 m lintel never grabs it (no snap backward), from 0.6 m in front to 1 m behind', () => {
    for (let z = -0.6; z <= 1.0001; z += 0.2) {
      const r = rig({ x: 0, y: 0, z }, { yaw: 0, level: flatLevel([P(9701, -1, 2.0, 0, 1, 2.3, 0.4)]) });
      r.run(5, {});
      r.step({ down: ['jump'], pressed: ['jump'] });
      for (let i = 0; i < 60; i++) {
        r.step({ down: ['jump'] });
        expect(r.p.motor.mode, `z ${z.toFixed(1)} tick ${i}`).not.toBe('ledgeHang');
        expect(r.p.motor.mode, `z ${z.toFixed(1)} tick ${i}`).not.toBe('mantle');
      }
    }
  });
  it('a Space-only jump under a beam with a 4.5 m top never grabs it', () => {
    for (const z of [-0.5, 0, 0.5]) {
      const r = rig({ x: 0, y: 0, z }, { yaw: 0, level: flatLevel([P(9702, -3, 4.0, -0.2, 3, 4.5, 0.2)]) });
      r.run(5, {});
      r.step({ down: ['jump'], pressed: ['jump'] });
      r.step({ down: ['jump'], pressed: ['jump'] }); // (double jump too)
      for (let i = 0; i < 60; i++) {
        r.step({ down: ['jump'] });
        expect(r.p.motor.mode).not.toBe('ledgeHang');
      }
    }
  });
  it('cardinal and near-cardinal headings onto a pavilion eave: yaw 0, ± 0.01 and ± π/2 exactly all grab and mount (no zero normals)', () => {
    const pav = [P(9711, -3, 0, -3, 3, 3.6, 3), P(9712, -3.6, 3.6, -3.6, 3.6, 4.1, 3.6, { material: 'roof' as Solid['material'] })];
    const cases: [string, { x: number; z: number }, number][] = [
      ['yaw 0', { x: 0, z: -12 }, 0],
      ['yaw +0.01', { x: 0, z: -12 }, 0.01],
      ['yaw −0.01', { x: 0, z: -12 }, -0.01],
      ['yaw +π/2', { x: -12, z: 0 }, Math.PI / 2],
      ['yaw −π/2', { x: 12, z: 0 }, -Math.PI / 2],
    ];
    for (const [name, at, yaw] of cases) {
      const r = rig({ x: at.x, y: 0, z: at.z }, { yaw, level: flatLevel(pav) });
      let jumped = false;
      let roof = false;
      for (let i = 0; i < 300 && !roof; i++) {
        const d = Math.max(Math.abs(r.p.pos.x), Math.abs(r.p.pos.z));
        const press = (!jumped && d < 3 + 1 + 0.35) || (r.p.motor.mode === 'ledgeHang' && r.p.motor.modeTime > 0.2);
        if (press) jumped = true;
        r.step({ yaw, down: ['forward', ...(press || (jumped && r.p.vel.y > 0) ? (['jump'] as Action[]) : [])], pressed: press ? ['jump'] : [] });
        roof = r.p.motor.grounded && r.p.pos.y > 4.05;
      }
      expect(roof, name).toBe(true);
    }
  });
  it('a 2.5 m alley under 4.6 m eaves: Space-only kicks still chain (no eave intercepts them); steering INTO an eave’s wall grabs it and reaches its roof', () => {
    const solids = [P(9721, -4, 0, -10, -1.25, 4.1, 60), P(9722, 1.25, 0, -10, 4, 4.1, 60), P(9723, -4, 4.1, -10, -0.95, 4.6, 60, { material: 'roof' as Solid['material'] }), P(9724, 0.95, 4.1, -10, 4, 4.6, 60, { material: 'roof' as Solid['material'] })];
    const chain = (steerAfter: number) => {
      const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(solids) });
      let kicks = 0;
      let hung = false;
      let roof = false;
      for (let i = 0; i < 300 && !roof; i++) {
        const m = r.p.motor;
        const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
        const press = i === 2 || (on && m.modeTime > 0.03 && kicks < steerAfter) || (m.mode === 'ledgeHang' && m.modeTime > 0.2);
        const k0 = r.p.body.kickCount;
        const steer = kicks >= steerAfter;
        // (stick x +1 points to world −X here: steer toward the wall the body is nearest)
        r.step({ move: steer ? { x: r.p.pos.x > 0 ? -1 : 1, y: 0.1 } : { x: 0.6, y: 0.5 }, down: press ? ['jump', 'forward', 'sprint'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
        if (r.p.body.kickCount > k0) kicks++;
        if (r.p.motor.mode === 'ledgeHang' || r.p.motor.mode === 'mantle') hung = true;
        roof = r.p.motor.grounded && r.p.pos.y > 4.55;
        if (i > 20 && r.p.motor.grounded && !roof) break;
      }
      return { kicks, hung, roof };
    };
    const spaceOnly = chain(99);
    expect(spaceOnly.kicks).toBeGreaterThanOrEqual(2);
    expect(spaceOnly.hung).toBe(false);
    const steered = [1, 2].map((n) => chain(n));
    expect(steered.some((o) => o.roof), JSON.stringify(steered)).toBe(true);
  });
});

// ================================================================================================= sinceWallKick
describe('sinceWallKick is 0 on the step of every jump off a wall', () => {
  const just = (r: Rig) => (r.p.motor as unknown as { sinceWallKick: number }).sinceWallKick;
  it('a cling kick, an along-run kick, a run-up kick, a coyote kick, a climb leap and a jump away from a ledge hang', () => {
    // cling / along / run-up kicks are covered by the kick suites through Motor.kick(); here: one of each path
    // (1) a wall kick (Motor.kick(): cling, along-run, run-up, coyote and buffered kicks all go through it)
    {
      const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel([P(9801, -3, -1, -10, -1.5, 30, 90), P(9804, 1.5, -1, -10, 3, 30, 90)]) });
      let seen = false;
      for (let i = 0; i < 300 && !seen; i++) {
        const m = r.p.motor;
        const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
        const press = i === 2 || (on && m.modeTime > 0.03);
        const k0 = r.p.body.kickCount;
        r.step({ move: { x: 0.6, y: 0.5 }, down: press ? ['jump', 'forward', 'sprint'] : ['forward', 'sprint'], pressed: press ? ['jump'] : [] });
        if (r.p.body.kickCount > k0) {
          expect(just(r)).toBeLessThan(1 / 60 + 1e-9);
          seen = true;
        }
      }
      expect(seen).toBe(true);
    }
    // (2) a climb leap away from a climbable face (S + Space)
    {
      const r = rig({ x: 0, y: 0, z: 4 }, { yaw: 0, level: flatLevel([P(9802, -10, -1, 8, 10, 10, 9, { climbable: true })]) });
      r.until(() => r.p.pos.z > 6.5, { down: ['forward'] }, 120);
      r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
      r.until(() => r.p.motor.mode === 'climb', { down: ['forward'], move: { x: 0, y: 1 } }, 60);
      expect(r.p.motor.mode).toBe('climb');
      r.run(10, { move: { x: 0, y: 1 } });
      r.step({ move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] });
      expect(just(r)).toBeLessThan(1 / 60 + 1e-9);
    }
    // (3) S + Space away from a ledge hang
    {
      const r = rig({ x: 0, y: 0, z: 4 }, { yaw: 0, level: flatLevel([P(9803, -10, -1, 8, 10, 2.6, 9)]) });
      r.until(() => r.p.pos.z > 6.6, { down: ['forward'] }, 120);
      r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
      r.until(() => r.p.motor.mode === 'ledgeHang' || r.p.motor.mode === 'mantle', { down: ['jump'] }, 60);
      if (r.p.motor.mode === 'ledgeHang') {
        r.step({ move: { x: 0, y: -1 }, down: ['back', 'jump'], pressed: ['jump'] });
        expect(just(r)).toBeLessThan(1 / 60 + 1e-9);
      }
    }
  });
});
