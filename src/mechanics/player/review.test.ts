// Regression tests for the Astra review of movement v1 (B1/B2 blockers live here and in player.test.ts).
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Vec3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { FREE, ROOTED, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { MOVE, PLAYER, STEALTH } from '../shared/tuning';
import { LOCAL } from './motor';
import { rig, type InputSpec, type Rig, jumpOnto } from './testkit';

const DT = FIXED_DT;
const EAST = -Math.PI / 2; // camera yaw whose forward is −X
const MEADOW = { x: -15, y: 0, z: 0 };

/** A rig whose combat module returns `decide(motor)` every step and logs interrupts. */
function combatRig(spawn: Vec3, opts: { yaw?: number; settle?: number } = {}) {
  let decide: (m: MotorView) => MotorDirective = () => FREE;
  const interrupts: string[] = [];
  const combat: PlayerCombatModule = {
    update: (_c, _s, m) => decide(m),
    interrupt: (r) => interrupts.push(r),
    hud: () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null }),
  };
  const r = rig(spawn, { ...opts, combat });
  return { ...r, interrupts, set: (f: (m: MotorView) => MotorDirective) => (decide = f), fixed: (d: MotorDirective) => (decide = () => d) };
}

function segDist(p: Vec3, a: Vec3, b: Vec3): number {
  const ab = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const l2 = ab.x * ab.x + ab.y * ab.y + ab.z * ab.z;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y + (p.z - a.z) * ab.z) / l2)) : 0;
  return Math.hypot(p.x - (a.x + ab.x * t), p.y - (a.y + ab.y * t), p.z - (a.z + ab.z * t));
}
const pathDist = (p: Vec3, path: readonly Vec3[]) => {
  let d = Infinity;
  for (let i = 1; i < path.length; i++) d = Math.min(d, segDist(p, path[i - 1], path[i]));
  return d;
};

// ------------------------------------------------------------------------------------------------- B2
interface Traversal {
  name: string;
  spawn: Vec3;
  input: InputSpec;
  /** The approach input (default `input`): faces to climb are JUMPED onto. */
  approach?: (i: number) => InputSpec;
  /** Ready to watch: the mantle / vault we care about has started. */
  ready: (r: Rig) => boolean;
}
const TRAVERSALS: Traversal[] = [
  { name: 'vault over the 1 m wall', spawn: { x: 4, y: 0, z: 13 }, input: { down: ['forward'] }, ready: (r) => r.p.motor.mode === 'mantle' },
  { name: 'cliff-top mantle (12 m)', spawn: { x: 15, y: 0, z: 76 }, input: { down: ['forward'] }, approach: jumpOnto(), ready: (r) => r.p.motor.mode === 'mantle' && r.p.pos.y > 8 },
  { name: 'mantle onto the 6 m overhanging ledge', spawn: { x: 0, y: 0, z: 76 }, input: { down: ['forward'] }, approach: jumpOnto(), ready: (r) => r.p.motor.mode === 'mantle' },
];

describe('B2: mantles and vaults never pass through solids', () => {
  for (const t of TRAVERSALS) {
    it(`${t.name}: every step is collision-free and ends on top`, () => {
      const r = rig(t.spawn);
      expect(r.until(() => t.ready(r), t.approach ?? t.input, 600)).toBeGreaterThanOrEqual(0);
      const ph = r.sim.physics;
      let steps = 0;
      while (r.p.motor.mode === 'mantle') {
        expect(ph.isFree(r.p.bounds())).toBe(true);
        r.step(t.input);
        steps++;
      }
      expect(steps).toBeGreaterThan(5);
      expect(ph.isFree(r.p.bounds())).toBe(true);
      expect(r.p.motor.grounded).toBe(true);
    });
    for (const frac of [1 / 3, 2 / 3])
      for (const kind of ['hit', 'death'] as const)
        it(`${t.name}: a ${kind} at ${Math.round(frac * 3)}/3 leaves the player near the path and never inside a solid`, () => {
          const r = rig(t.spawn);
          const d = new TrainingDummy({ id: 50, pos: { x: t.spawn.x - 20, y: 0, z: t.spawn.z } });
          r.sim.add(d);
          r.until(() => t.ready(r), t.approach ?? t.input, 600);
          const path = [...r.p.body.mantleRoute()];
          expect(path.length).toBeGreaterThan(1);
          r.until(() => r.p.view().animProgress >= frac, t.input, 60);
          expect(r.p.motor.mode).toBe('mantle');
          const at = r.p.pos;
          deliverHit(r.sim.context(emptyInput(), DT), r.p, makeHit(d, r.p, { kind: 'enemySlash', damage: kind === 'death' ? 99 : 1, knockback: 2, from: { x: at.x - 1, y: at.y, z: at.z } }));
          for (let i = 0; i < 3; i++) {
            r.step();
            expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
            expect(pathDist(r.p.pos, path)).toBeLessThan(1.5);
          }
        });
  }

  it('a blocked mantle is refused: W keeps the hang; Space lets go downward (the Lead\'s (b′)) — never a path through the bar above the climber', () => {
    // a bar over the climber's head (0.45 m in front of the 2.9 m rock's rim at z = 20) blocks every rise path while
    // leaving the rim free for ledgeAhead, so the blocked-mantle let-go fallback (b′) is still exercised
    const r = rig({ x: 0.4, y: 0, z: 19 }, { level: (l) => l.solids.push({ id: 991, box: box3(-0.4, 4.25, 17.4, 1.2, 4.45, 19.55), material: 'wood' }) });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    expect(r.until(() => r.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 90)).toBeGreaterThan(0);
    const hang = { ...r.p.pos };
    r.run(30, { down: ['forward'] }); // W: wants to mantle — blocked: the hang stays
    expect(r.p.motor.mode).toBe('ledgeHang');
    expect(r.p.pos).toEqual(hang);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] }); // Space: the mantle is blocked, so (b′) he lets go — DOWN, not up through the bar
    expect(r.p.motor.mode).not.toBe('ledgeHang');
    r.run(20, {});
    expect(r.p.pos.y).toBeLessThanOrEqual(hang.y + 1e-6);
    expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------- slopes
describe('S-slopes: the test hill (summit (35, 20))', () => {
  it('stays grounded every step sprinting downhill and uphill, with no land events', () => {
    const down = rig({ x: 35, y: 6, z: 20 }, { yaw: Math.PI / 2 });
    down.run(10, { down: ['forward', 'sprint'], yaw: Math.PI / 2 });
    for (let i = 0; i < 90; i++) {
      down.step({ down: ['forward', 'sprint'], yaw: Math.PI / 2 });
      expect(down.p.motor.grounded).toBe(true);
    }
    expect(down.p.pos.x).toBeGreaterThan(50);
    expect(down.events('land')).toHaveLength(0);
    const up = rig({ x: 12, y: 0, z: 20 }, { yaw: Math.PI / 2 });
    for (let i = 0; i < 90; i++) {
      up.step({ down: ['forward', 'sprint'], yaw: Math.PI / 2 });
      expect(up.p.motor.grounded).toBe(true);
    }
    expect(up.p.pos.x).toBeGreaterThan(28);
    expect(up.events('land')).toHaveLength(0);
  });

  it('slides uphill, then stands up and jumps', () => {
    const r = rig({ x: 14, y: 0, z: 20 }, { yaw: Math.PI / 2 });
    let slid = false;
    r.until(() => r.p.pos.x > 22, { down: ['forward', 'sprint'], yaw: Math.PI / 2 }, 200);
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'], yaw: Math.PI / 2 });
    expect(r.p.motor.mode).toBe('slide');
    r.until(() => {
      if (r.p.motor.mode === 'slide') slid = true;
      return r.p.motor.mode === 'ground';
    }, { down: ['forward'], yaw: Math.PI / 2 }, 120);
    expect(slid).toBe(true);
    expect(r.p.motor.height).toBeCloseTo(1.7);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2 });
    expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
    expect(r.events('land')).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------------------------- R1 / R2 / coyote
describe('S-ascent (R1) and S-coyote/dash (R2)', () => {
  it('holding forward at one plain 10 m wall, mashing Space, never gains more than ~7 m', () => {
    // outer face of the shaft's east wall (x = −40, normal +X)
    const r = rig({ x: -33, y: 0, z: 74 }, { yaw: EAST });
    let top = 0;
    for (let i = 0; i < 360; i++) {
      r.step({ down: ['forward', 'sprint', 'jump'], pressed: i % 3 === 0 ? ['jump'] : [], yaw: EAST });
      top = Math.max(top, r.p.pos.y);
    }
    expect(top).toBeGreaterThan(3); // it did run up and wall-jump
    expect(top).toBeLessThan(7.5);
    expect(r.events('jump').filter((e) => e.kind === 'wall').length).toBeGreaterThanOrEqual(1);
  });

  it('(v3.1, plan §10.4) a wall kick never refills the double jump (nor the air dash)', () => {
    const r = rig({ x: -42.5, y: 0, z: 74 });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2 });
    r.run(4, { down: ['forward', 'jump'], yaw: Math.PI / 2 });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2 }); // double jump
    expect(r.p.body.airJumpAvailable).toBe(false);
    r.until(() => r.p.motor.wallNormal !== null || r.p.motor.mode === 'air' && (r.p.body as unknown as { walls: unknown[] }).walls.length > 0, { down: ['forward'], yaw: Math.PI / 2 }, 60);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2 });
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    expect(r.p.body.airJumpAvailable).toBe(false); // spent, and no wall refills it
    expect(r.p.body.airDashAvailable).toBe(true); // never used this airtime
  });

  it('R2 (+ water ruling): the air dash is restored by the ground, a finished mantle, a climb or a hang — not by a wall jump or wall run', () => {
    const r = rig({ x: -42.5, y: 0, z: 74 });
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(3, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'], yaw: Math.PI / 2 }); // air dash toward the +X shaft wall
    expect(r.p.motor.mode).toBe('airDash');
    expect(r.p.body.airDashAvailable).toBe(false);
    r.until(() => r.p.motor.mode !== 'airDash', { down: ['forward'], yaw: Math.PI / 2 }, 60);
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], yaw: Math.PI / 2 });
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    expect(r.p.body.airDashAvailable).toBe(false); // a wall jump does not restore it
    r.step({ pressed: ['dodge'], yaw: Math.PI / 2 });
    expect(r.p.motor.mode).toBe('air');
    r.until(() => r.p.motor.grounded, {}, 200);
    expect(r.p.body.airDashAvailable).toBe(true);
    // a climb restores it (water ruling: climb / climb zone / ledge hang restore both)
    const c = rig({ x: 15, y: 0, z: 78.4 });
    c.step({ down: ['jump'], pressed: ['jump'] });
    c.run(3, { down: ['jump'] });
    c.step({ down: ['forward'], pressed: ['dodge'] }); // dash into the cliff face
    c.until(() => c.p.motor.mode === 'climb' || c.p.motor.grounded, { down: ['forward'] }, 120);
    expect(c.p.motor.mode).toBe('climb');
    expect(c.p.body.airDashAvailable).toBe(true);
  });

  it('a dash cancels the wall coyote; the wall coyote ages in every mode', () => {
    // wall slide on the 5 m wall's east face, then air-dash away: a Space right after is a double jump, not a wall jump
    const r = rig({ x: 34.6, y: 2.5, z: 90 }, { settle: 0 });
    r.run(10, { down: ['forward'], yaw: EAST });
    expect(r.p.motor.mode).toBe('wallSlide');
    r.step({ pressed: ['dodge'] });
    expect(r.p.motor.mode).toBe('airDash');
    r.until(() => r.p.motor.mode !== 'airDash', {}, 30);
    r.step({ down: ['jump'], pressed: ['jump'] }); // right after the dash: no wall coyote left
    expect(r.events('jump').map((e) => e.kind)).toEqual(['double']);
    // natural detach: within wallCoyote a jump is a wall jump; one frame after it expired it is not
    const k = (n: number) => {
      const q = rig({ x: 34.6, y: 2.8, z: 90 }, { settle: 0 }); // (high enough to still be airborne after kickCoyote)
      q.run(10, { down: ['forward'], yaw: EAST });
      q.until(() => q.p.motor.mode === 'air', { down: ['back'], yaw: EAST }, 30); // pull away: wall stick runs out
      q.run(n, { down: ['back'], yaw: EAST });
      q.step({ down: ['jump'], pressed: ['jump'] });
      return q.events('jump').map((e) => e.kind)[0];
    };
    expect(k(Math.round(LOCAL.kickCoyote / DT) - 2)).toBe('wall');
    expect(k(Math.round(LOCAL.kickCoyote / DT) + 1)).toBe('double');
  });
});

// ------------------------------------------------------------------------------------------------- directive precedence
describe('S-directive: one-shot precedence', () => {
  const MODES: { mode: string; setup: (r: ReturnType<typeof combatRig>) => void }[] = [
    { mode: 'ground', setup: (r) => r.run(5) },
    { mode: 'air', setup: (r) => (r.step({ down: ['jump'], pressed: ['jump'] }), r.run(5, { down: ['jump'] })) },
    { mode: 'slide', setup: (r) => (r.run(40, { down: ['forward', 'sprint'] }), r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] })) },
    { mode: 'dodge', setup: (r) => (r.step({ down: ['forward'], pressed: ['dodge'] }), r.run(3, { down: ['forward'] })) },
  ];
  for (const m of MODES) {
    it(`setVelXZ and setVelY win over the ${m.mode} motion`, () => {
      const r = combatRig(MEADOW);
      m.setup(r);
      expect(r.p.motor.mode).toBe(m.mode);
      const x0 = r.p.pos.x;
      r.fixed({ ...FREE, setVelXZ: { x: 2, z: 0 }, setVelY: 6.5 });
      r.step({ down: ['forward'] });
      expect(r.p.pos.x - x0).toBeCloseTo(2 * DT, 4);
      expect(r.p.vel.y).toBeCloseTo(6.5 - MOVE.gravity * DT, 4);
    });
  }
  it('ROOTED stops a rolling player', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['forward'], pressed: ['dodge'] });
    r.run(2, { down: ['forward'] });
    const p0 = { ...r.p.pos };
    r.fixed(ROOTED);
    r.run(10, { down: ['forward'] });
    expect(Math.hypot(r.p.pos.x - p0.x, r.p.pos.z - p0.z)).toBeLessThan(1e-6);
  });
  it('setVelY disarms the jump cut: a pogo keeps its full lift even if Space is released that step', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(3, { down: ['jump'] });
    r.fixed({ ...FREE, setVelY: 6.5 });
    r.step({}); // Space released this step
    expect(r.p.vel.y).toBeCloseTo(6.5 - MOVE.gravity * DT, 4);
    r.fixed(FREE);
    r.step({});
    expect(r.p.vel.y).toBeGreaterThan(5); // no late jump cut either
  });
  it('snapYaw beats a same-step faceYaw', () => {
    const r = combatRig(MEADOW);
    r.fixed({ ...FREE, faceYaw: 0, snapYaw: 2 });
    r.step({ down: ['right'] });
    expect(r.p.yaw).toBeCloseTo(2, 6);
  });
  const ATTACHED: { mode: string; spawn: Vec3; input: InputSpec; yaw?: number; ready: (r: Rig) => boolean }[] = [ // climb: jumped onto (first step)
    { mode: 'climb', spawn: { x: 15, y: 0, z: 78 }, input: { down: ['forward'] }, ready: (r) => r.p.motor.mode === 'climb' },
    { mode: 'ledgeHang', spawn: { x: 0.4, y: 0, z: 19 }, input: { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, ready: (r) => r.p.motor.mode === 'ledgeHang' },
    { mode: 'wallRun', spawn: { x: 39, y: 0, z: 85 }, input: { down: ['forward', 'sprint'], yaw: EAST }, ready: (r) => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.1 },
  ];
  for (const a of ATTACHED)
    for (const which of ['snapYaw', 'snapTo'] as const)
      it(`${which} ends ${a.mode} (scripted mantle / vault / air dash: see v2.test.ts › f)`, () => {
        const r = combatRig(a.spawn);
        if (a.mode === 'ledgeHang') r.step({ ...a.input, pressed: ['jump'] });
        expect(r.until(() => a.ready(r), a.mode === 'climb' ? jumpOnto(a.input) : a.input, 300)).toBeGreaterThanOrEqual(0);
        const to = { ...r.p.pos };
        r.fixed(which === 'snapYaw' ? { ...FREE, snapYaw: 1 } : { ...FREE, snapTo: to });
        r.step({});
        expect(['air', 'ground']).toContain(r.p.motor.mode);
        expect(r.sim.physics.isFree(r.p.bounds())).toBe(true);
      });
});

// ------------------------------------------------------------------------------------------------- dodge cancel + interrupt
describe('S-dodge-cancel and S-interrupt', () => {
  const swipe: MotorDirective = { ...FREE, anim: { anim: 'swipe', time: 0, progress: 0 } };
  it('an attack started at roll time 0.30 does not end the roll; at 0.34 it ends it that step (no interrupt for it)', () => {
    for (const [at, expectMode] of [
      [0.3, 'dodge'],
      [0.34, 'ground'],
    ] as const) {
      const r = combatRig(MEADOW);
      let fired = false;
      r.set((m) => {
        if (!fired && m.mode === 'dodge' && m.modeTime >= at - 1e-6) {
          fired = true;
          return swipe;
        }
        return FREE;
      });
      r.step({ down: ['forward'], pressed: ['dodge'] });
      r.until(() => fired, { down: ['forward'] }, 60);
      expect(r.p.motor.mode).toBe(expectMode);
      expect(r.interrupts).toEqual(['dodge']); // only the dodge start
    }
  });
  it('the air dash cannot be attack-cancelled', () => {
    const r = combatRig(MEADOW);
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(4, { down: ['jump'] });
    r.step({ down: ['forward'], pressed: ['dodge'] });
    r.fixed(swipe);
    r.run(3);
    expect(r.p.motor.mode).toBe('airDash');
  });
  it('interrupt(parkour) strips the cancelled action from the directive for the rest of that step', () => {
    const r = combatRig({ x: 39, y: 0, z: 85 }, { yaw: EAST });
    r.fixed({ ...FREE, noise: 9, invulnerable: true, targetId: 50, anim: { anim: 'swipe', time: 0, progress: 0.5 } });
    r.until(() => r.interrupts.includes('parkour'), { down: ['forward', 'sprint'], yaw: EAST }, 120);
    expect(r.p.motor.mode).toBe('wallRun');
    const v = r.p.view();
    expect(v.anim).toBe('wallRunUp');
    expect(v.invulnerable).toBe(false);
    expect(v.targetId).toBe(50);
    expect(r.p.stealth().noiseRadius).toBe(STEALTH.noiseRun); // the wall run's own noise, not the stripped swing noise
  });
});

// ------------------------------------------------------------------------------------------------- let go
describe('S-letgo: C lets go everywhere and nothing re-attaches during the cooldown', () => {
  it('wall run: C drops off; holding toward the wall does not re-attach within ledgeRegrabDelay', () => {
    const r = rig({ x: 38, y: 0, z: 58 });
    let jumped = false;
    r.until(() => r.p.motor.mode === 'wallRun' && r.p.motor.modeTime > 0.2, () => {
      const j = !jumped && r.p.pos.z > 66 && r.p.motor.grounded;
      if (j) jumped = true;
      return { down: ['forward', 'sprint'], yaw: -0.3, pressed: j ? ['jump'] : [] };
    }, 200);
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'], yaw: -0.6 });
    expect(r.p.motor.mode).toBe('air');
    for (let i = 0; i < Math.floor(MOVE.ledgeRegrabDelay / DT) - 1; i++) {
      r.step({ down: ['forward'], yaw: -0.6 });
      expect(['air', 'ground']).toContain(r.p.motor.mode);
    }
  });
  it('climb: C lets go; W held into the face does not re-climb during the cooldown', () => {
    const r = rig({ x: 15, y: 0, z: 78 });
    expect(r.until(() => r.p.motor.mode === 'climb', jumpOnto(), 120)).toBeGreaterThan(0);
    r.run(40, { move: { x: 0, y: 1 } });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('air');
    for (let i = 0; i < Math.floor(MOVE.ledgeRegrabDelay / DT) - 1; i++) {
      r.step({ down: ['forward'] });
      expect(r.p.motor.mode).toBe('air');
    }
  });
  it('hang: C drops; holding W does not turn into a wall slide during the cooldown', () => {
    const r = rig({ x: 0.4, y: 0, z: 19 });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'], move: { x: 0, y: 0.4 } });
    r.until(() => r.p.motor.mode === 'ledgeHang', { down: ['forward', 'jump'], move: { x: 0, y: 0.4 } }, 90);
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('air');
    for (let i = 0; i < Math.floor(MOVE.ledgeRegrabDelay / DT) - 1 && !r.p.motor.grounded; i++) {
      r.step({ down: ['forward'] });
      expect(['air', 'ground']).toContain(r.p.motor.mode);
    }
  });
});

// ------------------------------------------------------------------------------------------------- sneak / latch / reset
describe('S-sneak, S-latch, S-reset', () => {
  it('sneaking is never true on the first airborne step', () => {
    const r = rig(MEADOW);
    r.run(30, { down: ['sneak'] });
    expect(r.p.stealth().sneaking).toBe(true);
    r.step({ down: ['sneak', 'jump'], pressed: ['jump'] });
    expect(r.p.motor.grounded).toBe(false);
    expect(r.p.stealth().sneaking).toBe(false);
  });
  it('entering sneak after a slide brakes to sneak speed with the normal decel (no silent fast sneak)', () => {
    const r = rig(MEADOW);
    r.run(40, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sneak'], pressed: ['sneak'] });
    r.until(() => r.p.motor.mode === 'ground', { down: ['forward', 'sneak'] }, 120);
    r.run(Math.ceil((MOVE.slideEndSpeed + 9) / MOVE.groundDecel / DT) + 1, { down: ['forward', 'sneak'] });
    expect(r.p.body.speedXZ()).toBeLessThanOrEqual(MOVE.sneakSpeed + 1e-6);
    expect(r.p.stealth()).toMatchObject({ sneaking: true, noiseRadius: 0 });
  });
  it('v2.3: with X held, a fast C tap slides and the sprint resumes after it; slide → jump keeps sprint speed with X held', () => {
    const r = rig(MEADOW);
    r.run(30, { down: ['forward', 'sprint'] });
    expect(r.p.body.sprintHeld).toBe(true);
    r.step({ down: ['forward', 'sprint', 'sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('slide');
    r.run(10, { down: ['forward', 'sprint'] });
    r.step({ down: ['forward', 'sprint', 'jump'], pressed: ['jump'] });
    expect(r.p.body.sprintHeld).toBe(true);
    r.until(() => r.p.motor.grounded, { down: ['forward', 'sprint'] }, 120);
    r.run(30, { down: ['forward', 'sprint'] });
    // (≥ sprint speed: the long jump's slide boost is kept for the flow window — a chain keeps its speed)
    expect(r.p.vel.z).toBeGreaterThanOrEqual(MOVE.sprintSpeed - 0.05);
    expect(r.p.vel.z).toBeLessThanOrEqual(MOVE.slideMaxSpeed);
    // slide → back to sprint (X held)
    r.step({ down: ['forward', 'sprint', 'sneak'], pressed: ['sneak'] });
    r.until(() => r.p.motor.mode === 'ground', { down: ['forward', 'sprint'] }, 120);
    r.run(30, { down: ['forward', 'sprint'] });
    expect(r.p.vel.z).toBeCloseTo(MOVE.sprintSpeed, 1);
  });
  for (const [what, act, expectKind] of [
    ['Space', 'jump', 'ground'],
    ['Shift', 'dodge', 'roll'],
  ] as const) {
    it(`a first-tick ${what} with no settle is a ground ${expectKind}; also right after a respawn`, () => {
      const r = rig(MEADOW, { settle: 0 });
      r.step({ down: [act], pressed: [act] });
      if (act === 'jump') expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
      else expect(r.events('dodge').map((e) => e.air)).toEqual([false]);
      r.run(90);
      r.log.length = 0;
      r.p.respawn(MEADOW, r.sim.context(emptyInput(), DT));
      expect(r.p.view().anim).toBe('idle');
      expect(r.p.view().animTime).toBe(0);
      r.step({ down: [act], pressed: [act] });
      if (act === 'jump') expect(r.events('jump').map((e) => e.kind)).toEqual(['ground']);
      else expect(r.events('dodge').map((e) => e.air)).toEqual([false]);
    });
  }
  it('S-teleport: teleport while dead is ignored (only respawn revives)', () => {
    const r = rig(MEADOW);
    const d = new TrainingDummy({ id: 50, pos: { x: -15, y: 0, z: 3 } });
    r.sim.add(d);
    deliverHit(r.sim.context(emptyInput(), DT), r.p, makeHit(d, r.p, { kind: 'shogunHeavy', damage: 99, knockback: 1 }));
    const p0 = { ...r.p.pos };
    r.p.teleport({ x: 0, y: 0, z: 2 }, r.sim.context(emptyInput(), DT));
    expect(r.p.alive()).toBe(false);
    expect(r.p.motor.mode).toBe('dead');
    expect(r.p.pos).toEqual(p0);
  });
});

// ------------------------------------------------------------------------------------------------- climb zones
describe('S-zones: climb zones', () => {
  const vines = (l: Level) => l.zones.push({ id: 992, kind: 'climb', box: box3(-20, 0, 20, -10, 8, 21) });
  it('are entered by jumping into them (never from the ground); Space leaps; C drops', () => {
    const r = rig({ x: -15, y: 0, z: 18 }, { level: vines });
    // walking into the vines (z 20…21) on the ground: no climb
    r.until(() => r.p.pos.z > 20.3, () => {
      expect(r.p.motor.mode).not.toBe('climb');
      return { move: { x: 0, y: 0.3 } };
    }, 200);
    expect(r.p.motor.mode).toBe('ground');
    r.until(() => r.p.motor.mode === 'climb', jumpOnto({ move: { x: 0, y: 1 } }), 60); // jump inside them → climb
    expect(r.p.motor.mode).toBe('climb');
    r.step({ move: { x: 0, y: 1 } });
    expect(r.p.view().climbDir).not.toBeNull();
    r.run(10, { down: ['forward'] });
    const y0 = r.p.pos.y;
    r.step({ down: ['jump'], pressed: ['jump'] });
    r.run(10);
    expect(r.p.motor.mode).toBe('climb');
    expect(r.p.pos.y - y0).toBeGreaterThan(1);
    expect(r.events('jump').at(-1)?.kind).toBe('wall');
    r.step({ down: ['sneak'], pressed: ['sneak'] });
    expect(r.p.motor.mode).toBe('air');
    r.run(5, { down: ['forward'] });
    expect(r.p.motor.mode).toBe('air'); // re-grab cooldown
  });
});

// ------------------------------------------------------------------------------------------------- 15° gate
describe('wall-run approach gate (MOVE.wallRunMinApproachDeg)', () => {
  for (const [deg, runs] of [
    [MOVE.wallRunMinApproachDeg - 1, false],
    [MOVE.wallRunMinApproachDeg + 1, true],
  ] as const)
    it(`running into the 5 m wall at ${deg}° ${runs ? 'starts' : 'does not start'} a wall run`, () => {
      const yaw = -deg * (Math.PI / 180); // forward = (−sin θ, cos θ): θ into the east face (normal +X)
      const r = rig({ x: 36.2, y: 0, z: 74 }, { yaw });
      let ran = false;
      for (let i = 0; i < 90; i++) {
        r.step({ down: ['forward'] as Action[], yaw });
        if (r.p.motor.mode === 'wallRun') ran = true;
      }
      expect(ran).toBe(runs);
    });
});

void PLAYER;
