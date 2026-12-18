// Movement v3.1 WALL KICKS (plan §10.4) + the flow-A review blockers that the kick rules close (B1 speed loop, B2 sheer
// walls). Heavy sweeps (the full trick search, the full sloppy-human table) run with MEASURE=1; always-on subsets here.
import { describe, expect, it } from 'vitest';
import type { Action, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { DROP, MOVE } from '../shared/tuning';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { alleyClimb, alleyWalls, flatLevel, kicksOf, singleWall, sloppyKick, tallestSingleWall, trickTopsWall, TRICKS, type Trick } from './kickkit';
import { LOCAL, SPEED_CAP } from './motor';
import { rig, type InputSpec } from './testkit';

/** MEASURE=1 in the environment (read without Node typings: the project has none). */
const MEASURE = !!(globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE;
const DT = FIXED_DT;
const jumpSpec = (s: InputSpec, press: boolean): InputSpec => ({ ...s, down: [...(s.down ?? []), 'jump'], pressed: press ? ['jump'] : [] });

// ================================================================================================= stick + kick
describe('stick: cling or along-run, then Space kicks', () => {
  it('jumping into a plain wall steeply at speed CLINGS (wallCling anim, ≤ clingSlide down for clingTime, then a wall slide)', () => {
    // a steep approach that is NOT head-on: 45° off the normal
    const c = rig({ x: 4, y: 0, z: 4 }, { yaw: -Math.PI / 4, level: flatLevel(singleWall(10)) });
    c.until(() => c.p.body.speedXZ() > 8 && c.p.pos.z > 7.4, { down: ['forward', 'sprint'], yaw: -Math.PI / 4 }, 120);
    c.step(jumpSpec({ down: ['forward', 'sprint'], yaw: -Math.PI / 4 }, true));
    const n = c.until(() => c.p.motor.mode === 'wallSlide' || c.p.motor.mode === 'wallRun', jumpSpec({ down: ['forward', 'sprint'], yaw: -Math.PI / 4 }, false), 60);
    expect(n).toBeGreaterThan(0);
    if (c.p.motor.mode === 'wallSlide') {
      expect(c.p.view().anim).toBe('wallCling');
      let t = 0;
      while (c.p.motor.mode === 'wallSlide' && c.p.view().anim === 'wallCling' && t < 60) {
        c.step({});
        expect(c.p.vel.y).toBeGreaterThanOrEqual(-LOCAL.clingSlide - 1e-6);
        t++;
      }
      expect(t * DT).toBeLessThanOrEqual(LOCAL.clingTime + 2 * DT);
    }
    // the cue says Space kicks
    expect(c.p.hud().affordances ?? []).toContain('wallJump');
  });

  it('the user\u2019s line: sprint, jump INTO a wall from the side, Space again → height (≈ +1.7 m), sinceWallKick / airHeight right for the drop attack', () => {
    const yaw = -0.6; // running along +Z, angled into the west wall (x = −1.5)
    const r = rig({ x: 1, y: 0, z: 0 }, { yaw, level: flatLevel([{ id: 2401, box: box3(-3.5, 0, 4, -1.5, 9, 40), material: 'stone' }]) });
    const base: InputSpec = { down: ['forward', 'sprint'], yaw };
    let jumped = false;
    let kickY = -1;
    let apex = 0;
    for (let i = 0; i < 240; i++) {
      const m = r.p.motor;
      let spec = base;
      if (!jumped && m.grounded && r.p.pos.x < 0) {
        spec = jumpSpec(base, true);
        jumped = true;
      } else if (kickY < 0 && (m.mode === 'wallRun' || m.mode === 'wallSlide') && m.modeTime > 0.05) {
        spec = jumpSpec(base, true);
        kickY = r.p.pos.y;
      }
      r.step(spec);
      if (kickY >= 0) {
        apex = Math.max(apex, r.p.pos.y);
        if (r.p.body.sinceWallKick < 0.4) expect(r.p.body.sinceWallKick).toBeGreaterThanOrEqual(0);
        if (r.p.motor.mode === 'air') {
          const ground = r.sim.physics.groundHeight(r.p.pos.x, r.p.pos.z, r.p.pos.y).y;
          expect(r.p.body.airHeight).toBeCloseTo(r.p.pos.y - ground, 3);
        }
        if (r.p.motor.grounded) break;
      }
    }
    expect(kickY).toBeGreaterThan(0);
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground', 'wall']);
    expect(apex - kickY).toBeGreaterThan(1.4);
    expect(apex - kickY).toBeLessThan(LOCAL.kickApex + 0.3);
    expect(apex).toBeGreaterThan(DROP.kickMinHeight); // a drop within DROP.kickWindow of the kick is available
  });
});

// ================================================================================================= the height budget
describe('height budget (plan §10.4 rule 3)', () => {
  // always-on subset of the trick grid: every angle, sprint, the two jump distances that carry most, every kick /
  // double-jump / dash combination
  const SUBSET: Trick[] = TRICKS.filter((t) => t.sprint && t.jumpAt !== 0.6);
  it(`(i) single plain wall: no combination of sprint / jump / run-up / kick / double jump / dash / grab tops a 7.5 m edge (${SUBSET.length} tricks; full grid with MEASURE=1)`, () => {
    const tops = SUBSET.filter((t) => trickTopsWall(t, 7.5));
    expect(tops, JSON.stringify(tops[0] ?? null)).toEqual([]);
  }, 300_000);
  it('(i) …while a 6.5 m edge is reachable (jump + run-up + grab)', () => {
    expect(trickTopsWall({ angle: 0, sprint: false, jumpAt: 2.2, kick: 'never', dj: 'never', dash: false }, 6.5)).toBe(true);
  });
  it.skipIf(!MEASURE)('MEASURE: tallest single plain wall edge over the full trick grid (≤ 7.0 m)', () => {
    const t = tallestSingleWall([5, 5.5, 6, 6.5, 7, 7.5, 8]);
    console.info(`tallest single plain wall topped: ${t.h} m by ${JSON.stringify(t.trick)} (${TRICKS.length} tricks)`);
    expect(t.h).toBeLessThanOrEqual(7);
  }, 1_800_000);

  for (const w of [2.5, 3, 3.5, 4])
    for (const gait of ['walk', 'run', 'sprint'] as const) {
      const expectTop = true;
      it(`(ii) ${w} m alley, ${gait}-in, Space only: a 6.5 m roof ${expectTop ? 'within 4 kicks' : '(walk-in: reported)'}; a 9 m roof never, even with double jump + dash`, () => {
        const a = alleyClimb(w, 6.5, { gait });
        const b = alleyClimb(w, 9, { gait, tricks: true });
        console.info(`alley ${w} m ${gait}: 6.5 m roof ${a.top ? `topped with ${a.kicks} kicks` : `not topped (max feet ${a.maxFeet.toFixed(2)})`}; 9 m: max feet ${b.maxFeet.toFixed(2)}`);
        if (expectTop) {
          expect(a.top, a.modes.join('>')).toBe(true);
          expect(a.kicks).toBeLessThanOrEqual(LOCAL.maxKicks);
        }
        expect(b.top).toBe(false);
        expect(b.maxFeet).toBeLessThan(9 - 1.7 - MOVE.ledgeReachUp); // the hands never reach the 9 m edge
      }, 60_000);
    }
  for (const w of [5, 6])
    it(`(ii) ${w} m alley: reported (Space only, run-in)`, () => {
      const a = alleyClimb(w, 6.5, { gait: 'run' });
      console.info(`alley ${w} m run: 6.5 m roof ${a.top ? `topped with ${a.kicks} kicks` : `not topped`} (max feet ${a.maxFeet.toFixed(2)}, ${a.kicks} kicks)`);
      expect(alleyClimb(w, 9, { gait: 'run', tricks: true }).top).toBe(false);
    });

  it('a kick off the SAME face (or a coplanar piece of it) gives no height; another face does; at most maxKicks per airtime', () => {
    // one wall split into three coplanar pieces (as the world's vinedBlock does) + a facing wall 3 m away
    const solids: Solid[] = [
      { id: 2501, box: box3(-3.5, 0, 0, -1.5, 12, 10), material: 'stone' },
      { id: 2502, box: box3(-3.5, 0, 10, -1.5, 12, 10.4), material: 'stone' },
      { id: 2503, box: box3(-3.5, 0, 10.4, -1.5, 12, 30), material: 'stone' },
    ];
    const r = rig({ x: 0, y: 0, z: 8 }, { yaw: -Math.PI / 2, level: flatLevel(solids) });
    r.step(jumpSpec({ down: ['forward'], yaw: -Math.PI / 2 }, true));
    r.until(() => r.p.motor.mode === 'wallSlide' || r.p.motor.mode === 'wallRun', jumpSpec({ down: ['forward'], yaw: -Math.PI / 2 }, false), 60);
    r.step(jumpSpec({ down: ['forward'], yaw: -Math.PI / 2 }, true)); // first kick off the face: height
    expect(r.p.vel.y).toBeGreaterThan(3);
    // back onto the same face (another coplanar piece) with an air dash, then kick again: no height
    r.run(Math.ceil(LOCAL.kickFlight / DT) + 1, {}); // (a dash back onto the sheer face waits out the kick's flight)
    r.step({ down: ['forward'], pressed: ['dodge'], yaw: -Math.PI / 2 });
    r.until(() => r.p.motor.mode === 'wallSlide' || r.p.motor.mode === 'wallRun', { down: ['forward'], yaw: -Math.PI / 2 }, 60);
    const vy = r.p.vel.y;
    r.step(jumpSpec({ down: ['forward'], yaw: -Math.PI / 2 }, true));
    expect(kicksOf(r)).toBe(2);
    expect(r.p.vel.y).toBeLessThanOrEqual(Math.max(vy, 0) + 1e-6);
  });

  it('cap: no more than maxKicks kicks in one airtime; kicks never restore the double jump or the air dash', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alleyWalls(2.5, 30)) });
    let presses = 0;
    for (let i = 0; i < 400; i++) {
      const m = r.p.motor;
      const touching = Math.abs(r.p.pos.x) >= 1.25 - 0.38;
      let spec: InputSpec = { move: { x: 0.6, y: 0.4 } };
      if (i === 2) spec = jumpSpec(spec, true);
      else if (i > 2 && !m.grounded && (touching || m.mode === 'wallSlide' || m.mode === 'wallRun') && i % 3 === 0) {
        spec = jumpSpec(spec, true);
        presses++;
      }
      if (i === 30) {
        r.p.body.airJumpAvailable = false; // (spent)
        r.p.body.airDashAvailable = false;
      }
      r.step(spec);
      if (i > 10 && r.p.motor.grounded) break; // (the ground restores both — legitimately)
      if (i > 30) {
        expect(r.p.body.airJumpAvailable).toBe(false);
        expect(r.p.body.airDashAvailable).toBe(false);
      }
    }
    expect(presses).toBeGreaterThan(LOCAL.maxKicks);
    expect(kicksOf(r)).toBe(LOCAL.maxKicks);
  });

  it(`kick buffer, in frames: Space ${Math.round(LOCAL.kickBuffer / DT)} frames before the contact kicks on it; ${Math.round(LOCAL.kickBuffer / DT) + 1} frames before does not (the wall coyote in frames: review.test.ts)`, () => {
    const B = Math.round(LOCAL.kickBuffer / DT);
    for (let f = 1; f <= B; f++) expect(sloppyKick(3, 30, 0, -f * DT, null, false, 3.5).first, `${f} frames`).toBe(true);
    expect(sloppyKick(3, 30, 0, -(B + 1) * DT, null, false, 3.5).first).toBe(false);
  });

  it('B1 regression: kicking on the first available tick with the stick alternating ± 0.36 rad never exceeds the speed cap over ≥ 20 wall contacts', () => {
    const r = rig({ x: 0, y: 0, z: 2 }, { level: flatLevel(alleyWalls(4, 12).map((s) => ({ ...s, box: { ...s.box, max: { ...s.box.max, z: 1500 } } }))) });
    let peak = 0;
    let contacts = 0;
    let prevOn = false;
    let side = 1;
    for (let i = 0; i < 60 * 60; i++) {
      const m = r.p.motor;
      const on = m.mode === 'wallRun' || m.mode === 'wallSlide';
      if (on && !prevOn) contacts++;
      prevOn = on;
      side = (Math.floor(i / 9) % 2) * 2 - 1;
      let spec: InputSpec = { down: ['forward', 'sprint'], yaw: side * 0.36 };
      if (m.grounded || on) spec = jumpSpec(spec, true); // Space at every chance: jumps off the ground, kicks off walls
      r.step(spec);
      peak = Math.max(peak, r.p.body.speedXZ());
      if (contacts >= 24 && r.p.pos.z > 200) break;
    }
    console.info(`B1 loop: ${contacts} wall contacts, peak ${peak.toFixed(2)} m/s, z ${r.p.pos.z.toFixed(0)} m`);
    expect(contacts).toBeGreaterThanOrEqual(20);
    expect(peak).toBeLessThanOrEqual(Math.max(SPEED_CAP, MOVE.airDashSpeed) + 1e-6);
    expect(peak).toBeLessThanOrEqual(SPEED_CAP + 1e-6); // (no dash here)
  });
});

// ================================================================================================= forgiveness
describe('forgiving (plan §10.4 rule 5): the sloppy human', () => {
  const D = [-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2, 0.25];
  it('always-on subset (45°, 3 m, stick 0 / ± 60°, Space −0.1 … +0.25 s): every first and second kick lands', () => {
    for (const psi of [-60, 0, 60])
      for (const d of [-0.1, 0, 0.1, 0.25]) {
        const r = sloppyKick(3, 45, psi, d, d);
        if (r.noContact) continue;
        expect(r.first, `psi ${psi} d ${d}`).toBe(true);
        expect(r.second, `psi ${psi} d ${d}`).toBe(true);
      }
  }, 120_000);
  it.skipIf(!MEASURE)('MEASURE: the full table — approach 20 / 45 / 70°, alleys 2.5–4 m, stick ± 60°, Space −0.15 … +0.25 s: ≥ 95 % first, ≥ 90 % second kicks', () => {
    let f = 0;
    let s = 0;
    let n = 0;
    let n2 = 0;
    const rows: string[] = [];
    for (const phi of [20, 45, 70]) {
      let rf = 0;
      let rs = 0;
      let rn = 0;
      let rn2 = 0;
      let nc = 0;
      for (const w of [2.5, 3, 3.5, 4])
        for (const psi of [-60, -30, 0, 30, 60])
          for (const d of D) {
            const r = sloppyKick(w, phi, psi, d, d);
            if (r.noContact) {
              nc++;
              continue;
            }
            rn++;
            if (r.first) {
              rf++;
              rn2++;
              if (r.second) rs++;
            }
          }
      rows.push(`${phi}°: first ${rf}/${rn}, second ${rs}/${rn2} (${nc} without a wall contact / n/a)`);
      f += rf;
      s += rs;
      n += rn;
      n2 += rn2;
    }
    console.info(`sloppy human: first ${f}/${n} = ${((100 * f) / n).toFixed(1)} %, second ${s}/${n2} = ${((100 * s) / n2).toFixed(1)} %\n  ${rows.join('\n  ')}`);
    expect(f / n).toBeGreaterThanOrEqual(0.95);
    expect(s / n2).toBeGreaterThanOrEqual(0.9);
  }, 1_800_000);
});

// ================================================================================================= combat entry
describe('combat entry: the drop attack seam', () => {
  it('a committed dive directive (setVelXZ 0, setVelY −diveSpeed, no parkour) goes straight down, never sticks to a wall or grabs a ledge, and lands', () => {
    let diving = false;
    const combat: PlayerCombatModule = {
      update: (ctx, _self, motor): MotorDirective => {
        const m = motor as unknown as { sinceWallKick: number; airHeight: number };
        if (!diving && m.sinceWallKick <= DROP.kickWindow && m.airHeight >= DROP.kickMinHeight) diving = true;
        if (!diving || motor.grounded) return FREE;
        void ctx;
        return { ...FREE, moveScale: 0, allowJump: false, allowDodge: false, allowTurn: false, allowParkour: false, setVelXZ: { x: 0, z: 0 }, setVelY: -DROP.diveSpeed, anim: { anim: 'dropAttack', time: 0, progress: 0 } };
      },
      interrupt: () => {},
      hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
    };
    const yaw = -0.6;
    const r = rig({ x: 1, y: 0, z: 0 }, { yaw, combat, level: flatLevel([{ id: 2601, box: box3(-3.5, 0, 4, -1.5, 9, 40), material: 'stone' }]) });
    let jumped = false;
    let kicked = false;
    let divedFrom: { x: number; z: number } | null = null;
    for (let i = 0; i < 240; i++) {
      const m = r.p.motor;
      let spec: InputSpec = { down: ['forward', 'sprint'], yaw };
      if (!jumped && m.grounded && r.p.pos.x < 0) {
        spec = jumpSpec(spec, true);
        jumped = true;
      } else if (!kicked && (m.mode === 'wallRun' || m.mode === 'wallSlide')) {
        spec = jumpSpec(spec, true);
        kicked = true;
      }
      r.step(spec);
      if (diving && !divedFrom) divedFrom = { x: r.p.pos.x, z: r.p.pos.z };
      if (diving && !r.p.motor.grounded) {
        expect(['air']).toContain(r.p.motor.mode);
        expect(Math.hypot(r.p.vel.x, r.p.vel.z)).toBeLessThan(1e-6);
      }
      if (diving && r.p.motor.grounded) break;
    }
    expect(divedFrom).not.toBeNull();
    expect(r.p.motor.grounded).toBe(true);
    expect(Math.hypot(r.p.pos.x - divedFrom!.x, r.p.pos.z - divedFrom!.z)).toBeLessThan(0.05);
  });
});

export type { Action };
