// Parkour acceptance (plan §2) on the 3D test range: wall jumps, wall runs, climbing, ledges, vault, slide, flow run.
import { describe, expect, it } from 'vitest';
import type { Action } from '../../core/contract';
import { CROUCH_HEIGHT, FIXED_DT } from '../../core/contract';
import { yawOf } from '../../core/math';
import type { MotorMode } from '../shared/player';
import { MOVE } from '../shared/tuning';
import { kicksOf } from './kickkit';
import { LOCAL } from './motor';
import { jumpOnto, rig, type InputSpec, onTop, reach } from './testkit';

const EAST = -Math.PI / 2; // camera yaw whose forward is −X
const WEST_TO_EAST = Math.PI / 2; // forward +X

describe('walls', () => {
  it('KICK BUDGET (plan §10.4): kicking up the 3 m shaft (x −44…−41, 10 m) never tops it — at most maxKicks, feet ≤ base + liftCap + a double jump', () => {
    const r = rig({ x: -42.5, y: 0, z: 74 });
    let dir = 1; // +1: heading for the +X wall (inner face x = −41)
    let maxY = 0;
    let djUsed = false;
    for (let i = 0; i < 600; i++) {
      const m = r.p.motor;
      const pressed: Action[] = i === 0 ? ['jump'] : [];
      const wall = m.wallNormal;
      if (!m.grounded && wall && Math.abs(wall.x) > 0.9 && m.mode !== 'ledgeHang') {
        pressed.push('jump'); // Space on every wall contact: a kick while any are left, then the double jump
        dir = wall.x > 0 ? 1 : -1;
      } else if (!m.grounded && !djUsed && kicksOf(r) >= LOCAL.maxKicks && r.p.vel.y < 0.5) {
        pressed.push('jump');
        djUsed = true;
      }
      r.step({ down: ['forward'], pressed, yaw: dir > 0 ? WEST_TO_EAST : EAST });
      maxY = Math.max(maxY, r.p.pos.y);
      if (i > 30 && r.p.motor.grounded) break;
    }
    expect(kicksOf(r)).toBeGreaterThanOrEqual(3);
    expect(kicksOf(r)).toBeLessThanOrEqual(LOCAL.maxKicks);
    expect(r.p.pos.y, `max feet ${maxY.toFixed(2)}`).toBeLessThan(1); // back on the shaft floor, never on top
    expect(maxY).toBeLessThan(LOCAL.liftCap + 1.7); // the ceiling plus one double jump's rise
  });

  it('wall run along the long wall (x 32…34, z 70…100) covers ≥ 8 m without touching the ground', () => {
    const r = rig({ x: 38, y: 0, z: 58 });
    let jumped = false;
    let start: number | null = null;
    let end = 0;
    let touchedGround = false;
    for (let i = 0; i < 160; i++) {
      const jump = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
      if (jump) jumped = true;
      r.step({ down: ['forward', 'sprint'], yaw: -0.3, pressed: jump ? ['jump'] : [] });
      const m = r.p.motor;
      if (m.mode === 'wallRun') {
        expect(r.p.body.runUp).toBe(false);
        expect(r.p.view().anim).toBe('wallRun');
        expect(r.p.view().wallNormal).toEqual({ x: 1, y: 0, z: 0 });
        if (start === null) start = r.p.pos.z;
        end = r.p.pos.z;
        if (m.grounded) touchedGround = true;
      } else if (start !== null) break;
    }
    expect(start).not.toBeNull();
    expect(end - start!).toBeGreaterThanOrEqual(8);
    expect(touchedGround).toBe(false);
    expect(r.events('wallContact').length).toBeGreaterThanOrEqual(1);
  });

  it('a wall jump off a wall run keeps the tangential speed and pushes off along the normal', () => {
    const r = rig({ x: 38, y: 0, z: 58 });
    let jumped = false;
    expect(
      r.until(() => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.4, () => {
        const j = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
        if (j) jumped = true;
        return { down: ['forward', 'sprint'], yaw: -0.3, pressed: j ? ['jump'] : [] };
      }, 200),
    ).toBeGreaterThan(0);
    const along = r.p.vel.z;
    expect(along).toBeGreaterThan(MOVE.wallRunSpeed - 0.01);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: -0.3 });
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    // a KICK: a fixed push away (+X) and up, keeping a share of the along-wall speed (never more than sprint)
    expect(r.p.vel.z).toBeGreaterThan(0);
    expect(r.p.vel.z).toBeLessThanOrEqual(MOVE.sprintSpeed + 1e-6);
    expect(r.p.vel.x).toBeGreaterThan(LOCAL.kickAway - 0.5);
    expect(r.p.vel.y).toBeGreaterThan(LOCAL.kickUp - 1);
  });

  it('wall run up + ledge grab + mantle tops the 5 m wall from the ground', () => {
    const r = rig({ x: 39, y: 0, z: 85 }, { yaw: EAST });
    const modes = new Set<MotorMode>();
    reach(r, () => onTop(r, 5, (s) => s.tag === 'wall'), () => {
      modes.add(r.p.motor.mode);
      return { down: ['forward', 'sprint'], yaw: EAST };
    }, 200, 'on top of the 5 m wall-run wall');
    expect([...modes]).toEqual(expect.arrayContaining(['wallRun', 'ledgeHang', 'mantle']));
    expect(r.p.pos.y).toBeCloseTo(5, 1);
    expect(r.p.pos.x).toBeLessThan(34);
  });

  it('wall slide caps the fall at 4 m/s when pressing into a wall; Space kicks off it (push away + up, input toward the wall ignored for the flight)', () => {
    // drop beside the east face of the 5 m wall from above, pressing into it (−X)
    const r = rig({ x: 34.6, y: 2.5, z: 90 }, { settle: 0 });
    r.p.vel.z = 3;
    r.run(20, { down: ['forward'], yaw: EAST });
    expect(r.p.motor.mode).toBe('wallSlide');
    expect(r.p.vel.y).toBeCloseTo(-MOVE.wallSlideSpeed, 3);
    // Restated for user's 25 Dec wall-up rule: holding away from the wall ('back') kicks off it even with a ledge above
    // (pressing into the wall with a valid ledge above now favors climbing up — see wallUp.test.ts).
    r.step({ down: ['back', 'jump'], pressed: ['jump'], yaw: EAST });
    expect(r.p.vel.x).toBeGreaterThan(LOCAL.kickAway - 0.1);
    expect(r.p.vel.y).toBeGreaterThan(LOCAL.kickUp - 1);
    // input toward the wall does not steer the push away for the kick's flight
    r.run(Math.floor(LOCAL.kickFlight / FIXED_DT) - 2, { down: ['forward'], yaw: EAST });
    expect(r.p.vel.x).toBeGreaterThan(LOCAL.kickAway - 0.1);
  });
});

describe('climbing + ledges', () => {
  it('climbing + auto-mantle tops the 12 m cliff (z 80) and reaches the plateau', () => {
    const r = rig({ x: 15, y: 0, z: 76 });
    let climbed = false;
    let sawClimbDir = false;
    const n = reach(r, () => onTop(r, 12), (i) => {
      if (r.p.motor.mode === 'climb') {
        climbed = true;
        if (r.p.view().climbDir?.y === 1) sawClimbDir = true;
      }
      return jumpOnto()(i); // jump onto the cliff (climbs attach only from the air)
    }, 600, 'standing on the cliff top / plateau (y 12)');
    expect(n).toBeGreaterThan(0);
    expect(climbed).toBe(true);
    expect(sawClimbDir).toBe(true);
    expect(r.p.pos.z).toBeGreaterThan(80);
    r.run(30, { down: ['forward'] });
    expect(r.p.pos.y).toBeCloseTo(12, 1);
    expect(r.p.pos.z).toBeGreaterThan(82);
  });

  it('4-way climbing: A / D move sideways as seen facing the wall, S climbs down', () => {
    const r = rig({ x: 15, y: 0, z: 78 });
    expect(r.until(() => r.p.motor.mode === 'climb', jumpOnto(), 120)).toBeGreaterThan(0);
    r.run(30, { move: { x: 0, y: 1 } });
    const p0 = { ...r.p.pos };
    r.run(30, { move: { x: 1, y: 0 } }); // D: facing +Z, "right" is −X
    expect(r.p.motor.mode).toBe('climb');
    expect(r.p.pos.x).toBeCloseTo(p0.x - MOVE.climbSideSpeed * 0.5, 1);
    expect(r.p.pos.y).toBeCloseTo(p0.y, 3);
    expect(r.p.view().climbDir).toEqual({ x: 1, y: 0 });
    r.run(30, { move: { x: -1, y: 0 } });
    expect(r.p.pos.x).toBeCloseTo(p0.x, 1);
    r.run(10, { move: { x: 0, y: -1 } });
    expect(r.p.pos.y).toBeLessThan(p0.y - 0.5);
    // C lets go
    r.step({ down: ['sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('air');
  });

  it('ledge grab from a jump, then W mantles onto the 2.9 m rock', () => {
    const r = rig({ x: 0.4, y: 0, z: 19 });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    const hung = r.until(() => r.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 90);
    expect(hung).toBeGreaterThan(0);
    expect(r.p.view().anim).toBe('ledgeHang');
    expect(r.p.view().wallNormal).toEqual({ x: 0, y: 0, z: -1 });
    r.run(20, { move: { x: 0, y: 0.4 } }); // walking pressure is not W: keeps hanging
    expect(r.p.motor.mode).toBe('ledgeHang');
    r.until(() => r.p.motor.grounded, { down: ['forward'] }, 60);
    expect(r.p.pos.y).toBeCloseTo(2.9, 1);
    expect(r.p.pos.z).toBeGreaterThan(20.2);
  });

  it('climb leap ends in a ledge hang under the 6 m ledge; W mantles onto it', () => {
    const r = rig({ x: 0, y: 0, z: 78 });
    expect(r.until(() => r.p.motor.mode === 'climb', jumpOnto(), 120)).toBeGreaterThan(0);
    r.until(() => r.p.pos.y > 3.3, { move: { x: 0, y: 1 } }, 200);
    r.run(2);
    r.step({ down: ['jump'], pressed: ['jump'] }); // leap (default up)
    const hung = r.until(() => r.p.motor.mode === 'ledgeHang', {}, 30);
    expect(hung).toBeGreaterThanOrEqual(0);
    r.until(() => r.p.motor.grounded, { move: { x: 0, y: 1 } }, 60);
    expect(r.p.pos.y).toBeCloseTo(6.4, 1);
    expect(r.p.pos.z).toBeGreaterThan(79);
    expect(r.p.pos.z).toBeLessThan(80);
  });

  it('S + Space on a ledge jumps away from the wall; C drops', () => {
    const r = rig({ x: 0.4, y: 0, z: 19 });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    r.until(() => r.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 90);
    r.step({ down: ['sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('air');
    expect(r.p.vel.y).toBeLessThanOrEqual(0);
    const r2 = rig({ x: 0.4, y: 0, z: 19 });
    r2.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    r2.until(() => r2.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 90);
    r2.step({ down: ['back', 'jump'], pressed: ['jump'] });
    expect(r2.p.motor.mode).toBe('air');
    expect(r2.p.vel.z).toBeLessThan(-MOVE.wallJumpAway + 0.5);
    expect(r2.events('jump').at(-1)?.kind).toBe('ledge');
  });
});

describe('vault + slide', () => {
  it('vaults the 1 m wall at (4, 20) and keeps ≥ 80 % of its speed', () => {
    const r = rig({ x: 4, y: 0, z: 13 });
    let entry = 0;
    let vaulted = false;
    r.until(() => r.p.motor.mode === 'mantle', () => {
      entry = r.p.body.speedXZ();
      return { down: ['forward'] };
    }, 120);
    expect(r.p.view().anim).toBe('vault');
    r.until(() => r.p.motor.mode !== 'mantle', () => {
      vaulted = true;
      return { down: ['forward'] };
    }, 30);
    expect(vaulted).toBe(true);
    // sampled on the exit step itself
    expect(r.p.motor.mode).toBe('ground');
    expect(r.p.body.speedXZ()).toBeGreaterThanOrEqual(0.8 * entry);
    expect(r.p.motor.grounded).toBe(true);
    expect(r.p.pos.z).toBeGreaterThan(20.6);
  });

  it('slides through the 1.1 m tunnel (x 14…24, z 88…92) and cannot stand up inside it', () => {
    const r = rig({ x: 6, y: 12, z: 90 }, { yaw: WEST_TO_EAST });
    let slid = false;
    let crawled = false;
    const steps = r.until(() => r.p.pos.x > 25 && r.p.motor.height > 1.6, (i) => {
      const m = r.p.motor;
      if (m.mode === 'slide') slid = true;
      if (r.p.body.crawling) crawled = true;
      if (r.p.pos.x > 14.4 && r.p.pos.x < 23.6) {
        expect(m.height).toBeCloseTo(CROUCH_HEIGHT);
        expect(r.p.pos.y).toBeCloseTo(12, 1);
      }
      const press = r.p.pos.x > 11.5 && !slid;
      const s: InputSpec = { down: ['forward', 'sprint', ...(press ? (['sneak'] as Action[]) : [])], pressed: press ? ['sneak'] : [], yaw: WEST_TO_EAST };
      // try to stand / jump inside: must not work
      if (r.p.pos.x > 18 && r.p.pos.x < 19) s.pressed = [...(s.pressed ?? []), 'jump'];
      void i;
      return s;
    }, 600);
    expect(steps).toBeGreaterThan(0);
    expect(slid).toBe(true);
    expect(crawled).toBe(true);
    expect(r.events('jump')).toHaveLength(0);
  });
});

describe('flow run', () => {
  // Scripted route: meadow (4, 12) → vault the 1 m wall → round the crate → across the stream → wall run along the
  // 5 m wall's east face → wall jump → back in, run up → ledge grab → mantle on top. Recorded: 9.20 s of sim time.
  it('sprint → vault → jump → wall run → wall jump → ledge grab → mantle (scripted, deterministic)', () => {
    const r = rig({ x: 4, y: 0, z: 12 });
    const seen: string[] = [];
    const note = (s: string) => {
      if (seen[seen.length - 1] !== s) seen.push(s);
    };
    let phase = 0;
    let jumpedAt = -1;
    let seenJumps = 0;
    const recordJumps = () => {
      const js = r.events('jump');
      for (; seenJumps < js.length; seenJumps++) note(`jump:${js[seenJumps].kind}`);
    };
    const done = r.until(
      () => phase === 4 && onTop(r, 5),
      (i) => {
        const m = r.p.motor;
        const a = r.p.view().anim;
        recordJumps();
        if (a === 'vault' || a === 'wallRun' || a === 'ledgeHang' || a === 'mantle' || a === 'sprint') note(a);
        if (phase === 0) {
          if (r.p.pos.z > 21) phase = 1;
          return { down: ['forward', 'sprint'], yaw: 0 };
        }
        if (phase === 1) {
          // head for the start of the wall-run lane (around the crate at (10, 28))
          const wp = r.p.pos.x < 15 ? { x: 16, z: 24 } : { x: 38.5, z: 56 };
          const yaw = yawOf({ x: wp.x - r.p.pos.x, y: 0, z: wp.z - r.p.pos.z });
          if (r.p.pos.z > 54) phase = 2;
          return { down: ['forward', 'sprint'], yaw };
        }
        if (phase === 2) {
          const aim = yawOf({ x: 33.5 - r.p.pos.x, y: 0, z: 74 - r.p.pos.z }); // a shallow line onto the wall's east face
          const jump = r.p.pos.z > 67 && m.grounded && jumpedAt < 0;
          if (jump) jumpedAt = i;
          if (m.mode === 'wallRun' && m.modeTime > 0.5) {
            phase = 3;
            return { down: ['forward', 'jump'], pressed: ['jump'], yaw: aim };
          }
          return { down: ['forward', 'sprint'], yaw: aim, pressed: jump ? ['jump'] : [] };
        }
        // back into the wall: run up, grab the ledge, mantle with W
        if (m.mode === 'ledgeHang') phase = 4;
        if (phase === 3 || phase === 4) return { down: ['forward', 'sprint'], yaw: EAST };
        return {};
      },
      1200,
    );
    recordJumps();
    const t = r.sim.time.toFixed(2);
    expect(done, `flow run did not finish (sequence ${seen.join(' → ')})`).toBeGreaterThan(0);
    expect(jumpedAt).toBeGreaterThan(0);
    // emitted jump kinds and anims, in order (other entries may interleave)
    const order = ['sprint', 'vault', 'jump:ground', 'wallRun', 'jump:wall', 'ledgeHang', 'mantle'];
    let k = 0;
    for (const s of seen) if (s === order[k]) k++;
    expect(k, `sequence ${seen.join(' → ')} at t=${t}s`).toBe(order.length);
    expect(r.events('jump').some((e) => e.kind === 'wall')).toBe(true);
    expect(r.sim.time).toBeLessThan(12);
  });
});
