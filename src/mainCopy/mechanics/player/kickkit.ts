// Test kit for WALL KICKS (v3.1, plan §10.4): fixtures (a single plain wall, two-wall alleys) and a scripted
// "trickster" that combines every movement trick against a wall (sprint, jump, run-up, kicks, double jump, air dash,
// ledge grab) — used to measure the height budget — plus a "sloppy human" for the forgiveness table.
import type { Action, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { rig, type InputSpec, type Rig } from './testkit';

export const flatLevel =
  (solids: Solid[]) =>
  (l: Level): void => {
    l.terrain = terrainFromFn(-60, -60, 2, 61, 61, () => 0);
    l.rivers = [];
    l.zones = [];
    l.solids = solids;
    l.checkpoints = [];
    l.spawns.enemies = [];
    l.forts = [];
    l.decor = [];
  };

/** A single plain wall: face toward −Z at z 10, x −15…15, `h` m tall, 2 m thick (its top is standable). */
export const singleWall = (h: number, climbable = false): Solid[] => [{ id: 2101, box: box3(-15, 0, 10, 15, h, 12), material: 'stone', ...(climbable ? { climbable: true } : {}) }];

/** Two facing plain walls along Z (x = ±w/2), `h` m tall, 2 m thick, z 0…40. */
export const alleyWalls = (w: number, h: number): Solid[] => [
  { id: 2201, box: box3(-w / 2 - 2, 0, 0, -w / 2, h, 40), material: 'stone' },
  { id: 2202, box: box3(w / 2, 0, 0, w / 2 + 2, h, 40), material: 'stone' },
];

export interface Trick {
  /** Approach angle (°) from the wall normal (0 = head-on). */
  angle: number;
  sprint: boolean;
  /** Distance to the face (m, along the normal) at which to jump. */
  jumpAt: number;
  /** Double jump: never, on the way up before the wall, at the apex after the first kick, or right after it. */
  dj: 'never' | 'beforeWall' | 'afterKickApex' | 'afterKick';
  /** Kick: never, at once on contact, or 0.25 s after it. */
  kick: 'never' | 'now' | 'late';
  /** Air dash toward the wall after the double jump's apex. */
  dash: boolean;
}

export const TRICKS: Trick[] = (() => {
  const out: Trick[] = [];
  for (const angle of [0, 30, 60])
    for (const sprint of [false, true])
      for (const jumpAt of [0.6, 1.3, 2.2])
        for (const kick of ['never', 'now', 'late'] as const)
          for (const dj of ['never', 'beforeWall', 'afterKickApex', 'afterKick'] as const)
            for (const dash of [false, true]) {
              if (dash && dj === 'never') continue;
              out.push({ angle, sprint, jumpAt, kick, dj, dash });
            }
  return out;
})();

const withJump = (s: InputSpec, press: boolean): InputSpec => ({ ...s, down: [...(s.down ?? []), 'jump'], pressed: press ? ['jump'] : [] });

/**
 * Run one trick at the single wall of height `h`; true when the player ends standing on its top (or hanging from its
 * edge, which always mantles). The stick is held toward the wall at `angle` the whole time.
 */
export function trickTopsWall(t: Trick, h: number, solids: Solid[] = singleWall(h)): boolean {
  const a = (t.angle * Math.PI) / 180;
  const r = rig({ x: -Math.sin(a) * 9, y: 0, z: 10 - 0.36 - Math.cos(a) * 9 }, { yaw: a, level: flatLevel(solids) });
  const base: InputSpec = { down: t.sprint ? ['forward', 'sprint'] : ['forward'], yaw: a };
  let phase: 'run' | 'rise' | 'wall' | 'after' = 'run';
  let djDone = false;
  let dashDone = false;
  let kicked = false;
  let wallT = -1;
  let kickT = -1;
  let djApexWait = false;
  for (let i = 0; i < 360; i++) {
    const m = r.p.motor;
    const time = i / 60;
    let spec: InputSpec = base;
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    if (m.mode === 'ledgeHang') return true;
    if (phase === 'run' && m.grounded && 10 - 0.36 - r.p.pos.z <= t.jumpAt * Math.cos(a) + 1e-6) {
      spec = withJump(base, true);
      phase = 'rise';
    } else if (phase !== 'run') {
      if (onWall && wallT < 0) wallT = time;
      if (onWall && !kicked && t.kick !== 'never' && time - wallT >= (t.kick === 'now' ? 0.02 : 0.25)) {
        spec = withJump(base, true);
        kicked = true;
        kickT = time;
      } else if (!djDone && t.dj === 'beforeWall' && wallT < 0 && m.mode === 'air' && r.p.vel.y < 1) {
        spec = withJump(base, true);
        djDone = true;
        djApexWait = true;
      } else if (!djDone && kicked && t.dj === 'afterKick' && time - kickT >= 0.1 && !onWall) {
        spec = withJump(base, true);
        djDone = true;
        djApexWait = true;
      } else if (!djDone && kicked && t.dj === 'afterKickApex' && r.p.vel.y < 0.5 && m.mode === 'air') {
        spec = withJump(base, true);
        djDone = true;
        djApexWait = true;
      } else if (!djDone && t.dj !== 'never' && t.kick === 'never' && wallT >= 0 && !onWall && m.mode === 'air') {
        spec = withJump(base, true); // no kick: double jump once off the wall
        djDone = true;
        djApexWait = true;
      } else if (t.dash && djDone && !dashDone && djApexWait && r.p.vel.y < 0.3 && m.mode === 'air') {
        spec = { ...base, pressed: ['dodge'] as Action[], down: [...(base.down ?? []), 'dodge'] as Action[] };
        dashDone = true;
      } else if (m.mode === 'air' && r.p.vel.y > 0) spec = withJump(base, false); // full jumps
    }
    r.step(spec);
    if (r.p.motor.grounded && r.p.pos.y > 0.5) return r.p.pos.y > h - 0.2;
    if (phase !== 'run' && i > 20 && r.p.motor.grounded && r.p.pos.y < 0.05 && time > 0.5) return false;
  }
  return false;
}

/** Tallest single-wall edge (from `heights`) any trick tops, with the trick. */
export function tallestSingleWall(heights: number[], tricks: Trick[] = TRICKS, climbable = false): { h: number; trick: Trick | null } {
  for (const h of [...heights].sort((x, y) => y - x)) {
    const hit = tricks.find((t) => trickTopsWall(t, h, singleWall(h, climbable)));
    if (hit) return { h, trick: hit };
  }
  return { h: 0, trick: null };
}

export interface AlleyRun {
  top: boolean;
  kicks: number;
  maxFeet: number;
  modes: string[];
}

/**
 * "Space only" alley climb: walk / run / sprint in along the alley angled `angle`° toward the west wall, jump `jumpAt`
 * m before it, then press Space on every wall contact (after `delay` s); W held throughout; Space or W mantles.
 * Optionally double jump + dash at the end (for the 9 m "never" check).
 */
export function alleyClimb(w: number, h: number, opts: { gait: 'walk' | 'run' | 'sprint'; angle?: number; delay?: number; tricks?: boolean; maxSteps?: number }): AlleyRun {
  const a = ((opts.angle ?? 40) * Math.PI) / 180;
  const r: Rig = rig({ x: w / 2 - 0.5, y: 0, z: 2 }, { yaw: -a, level: flatLevel(alleyWalls(w, h)) });
  const base: InputSpec = opts.gait === 'walk' ? { move: { x: 0, y: 0.4 }, yaw: -a } : { down: opts.gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], yaw: -a };
  const jumpX = -w / 2 + 0.36 + (opts.gait === 'walk' ? 0.5 : 1.4) * Math.sin(a);
  let jumped = false;
  let djDone = false;
  let dashDone = false;
  let contactT = -1;
  let maxFeet = 0;
  const modes: string[] = [];
  for (let i = 0; i < (opts.maxSteps ?? 480); i++) {
    const m = r.p.motor;
    const time = i / 60;
    const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
    let spec: InputSpec = base;
    if (!jumped && m.grounded && r.p.pos.x <= jumpX) {
      spec = withJump(base, true);
      jumped = true;
    } else if (jumped) {
      const touching = onWall || (m.mode === 'air' && Math.abs(r.p.pos.x) >= w / 2 - 0.36 - 0.02);
      if (touching && contactT < 0) contactT = time;
      if (!touching) contactT = -1;
      // (Space on each contact while a kick is left: the cue then says doubleJump — the climb rides the wall to the grab)
      if (touching && contactT >= 0 && time - contactT >= (opts.delay ?? 0.03) && r.p.body.kickCount < 4) {
        spec = withJump(base, true);
        contactT = 1e9;
      } else if (m.mode === 'ledgeHang') spec = withJump(base, true);
      else if (opts.tricks && !djDone && m.mode === 'air' && r.events('jump').filter((e) => e.kind === 'wall').length >= 2 && r.p.vel.y < 0.5) {
        spec = withJump(base, true);
        djDone = true;
      } else if (opts.tricks && djDone && !dashDone && m.mode === 'air' && r.p.vel.y < 0.3) {
        spec = { ...base, pressed: ['dodge'], down: [...(base.down ?? []), 'dodge'] };
        dashDone = true;
      } else if (m.mode === 'air' && r.p.vel.y > 0) spec = withJump(base, false);
    }
    r.step(spec);
    if (modes.at(-1) !== r.p.motor.mode) modes.push(r.p.motor.mode);
    maxFeet = Math.max(maxFeet, r.p.pos.y);
    if (r.p.motor.grounded && Math.abs(r.p.pos.y - h) < 0.2) return { top: true, kicks: kicksOf(r), maxFeet, modes };
    if (jumped && i > 30 && r.p.motor.grounded && r.p.pos.y < 0.05) break;
  }
  return { top: false, kicks: kicksOf(r), maxFeet, modes };
}

export const kicksOf = (r: Rig): number => r.events('jump').filter((e) => e.kind === 'wall').length;

/**
 * The SLOPPY HUMAN (plan §10.4, rule 5): an alley of width `w` whose west wall A starts at z 6 and whose east wall
 * B is an arcade wall (face from 1.9 m up); a sprint in toward A at `phi`° from its plane, a jump 2 m before the contact point (z 10.5 on A), the stick
 * turned `psi`° off forward once airborne (the jump 2.4 m before the contact point), Space `d1` s from the first contact (negative = before it) and `d2` s from
 * the contact with B after the first kick. Contact times come from a reference run without the press.
 */
export function sloppyKick(w: number, phi: number, psi: number, d1: number, d2: number | null, trace = false, jumpAt = 2.4): { first: boolean; second: boolean | null; noContact?: boolean } {
  const solids: Solid[] = [
    { id: 2301, box: box3(-w / 2 - 2, 0, 6, -w / 2, 8, 60), material: 'stone' },
    // (B's face starts 1.9 m up — an arcade — so the sprint in can pass under it at any approach angle)
    { id: 2302, box: box3(w / 2, 1.9, -10, w / 2 + 2, 10, 60), material: 'stone' },
  ];
  const f = (phi * Math.PI) / 180;
  const dir = { x: -Math.sin(f), z: Math.cos(f) };
  const yaw = Math.atan2(dir.x, dir.z);
  const contact = { x: -w / 2 + 0.36, z: 10.5 };
  const L = 14;
  const start = { x: contact.x - dir.x * L, y: 0, z: contact.z - dir.z * L };
  const ps = (psi * Math.PI) / 180;
  type Plan = { press1: number | null; press2: number | null };
  const run = (plan: Plan): { contactA: number; contactB: number; kicks: number[]; kick1At: number; takeoff: number } => {
    const r = rig(start, { yaw, level: flatLevel(solids) });
    let jumped = false;
    let takeoff = -1;
    let contactA = -1;
    let contactB = -1;
    let firstSide = 0;
    const kicks: number[] = [];
    let kickCount = 0;
    for (let i = 0; i < 150; i++) {
      const m = r.p.motor;
      const air = !m.grounded;
      const move = jumped && air ? { x: Math.sin(ps), y: Math.cos(ps) } : { x: 0, y: 1 };
      const down: Action[] = ['sprint'];
      const pressed: Action[] = [];
      const toGo = (contact.x - r.p.pos.x) * dir.x + (contact.z - r.p.pos.z) * dir.z;
      if (!jumped && m.grounded && toGo <= jumpAt) {
        pressed.push('jump');
        down.push('jump');
        jumped = true;
        takeoff = i;
      } else if (jumped && air && r.p.vel.y > 0 && kickCount === 0) down.push('jump');
      if (plan.press1 === i || plan.press2 === i) {
        pressed.push('jump');
        down.push('jump');
      }
      r.step({ down, pressed, move, yaw });
      if (trace) console.log(`K ${plan.press1}/${plan.press2} ${i} ${r.p.motor.mode}/${r.p.view().anim} x ${r.p.pos.x.toFixed(2)} y ${r.p.pos.y.toFixed(2)} z ${r.p.pos.z.toFixed(2)} v ${r.p.vel.x.toFixed(1)},${r.p.vel.y.toFixed(1)},${r.p.vel.z.toFixed(1)}${pressed.includes('jump') ? ' SPACE' : ''}`);
      const x = r.p.pos.x;
      // first contact: either wall; second: the OTHER wall after the first kick
      const side = x <= -w / 2 + 0.38 ? -1 : x >= w / 2 - 0.38 ? 1 : 0;
      if (contactA < 0 && jumped && side !== 0) {
        contactA = i;
        firstSide = side;
      }
      const k = kicksOf(r);
      if (k > kickCount && contactA < 0) {
        contactA = i; // (kicked on the very contact tick)
        firstSide = x < 0 ? -1 : 1;
      }
      if (contactB < 0 && kickCount > 0 && firstSide !== 0 && side === -firstSide) contactB = i;
      if (k > kickCount) {
        kickCount = k;
        kicks.push(i);
      }
      if (jumped && i > 20 && r.p.motor.grounded) break;
    }
    return { contactA, contactB, kicks, kick1At: kicks[0] ?? -1, takeoff };
  };
  const T = (s: number) => Math.round(s * 60);
  const ref = run({ press1: null, press2: null });
  if (ref.contactA < 0) return { first: false, second: null, noContact: true };
  const p1 = ref.contactA + T(d1);
  if (p1 <= ref.takeoff) return { first: false, second: null, noContact: true }; // (that press IS the takeoff: n/a)
  const a = run({ press1: p1, press2: null });
  const first = a.kicks.length > 0 && a.kicks[0] >= p1 && a.kicks[0] <= p1 + T(0.3);
  if (d2 === null || !first) return { first, second: null };
  if (a.contactB < 0) return { first, second: false };
  const p2 = a.contactB + T(d2);
  const b = run({ press1: p1, press2: p2 });
  return { first, second: b.kicks.length > 1 && b.kicks[1] >= p2 && b.kicks[1] <= p2 + T(0.3) };
}

/**
 * The POC's ?demo=kick level (test / POC support): a 3 m alley of two 7 m plain walls (their tops are roofs), and a
 * courtyard of 4 m walls behind it — close-quarters walls for the wall-kick ladder.
 */
export const KICK_DEMO_START = { x: 0.6, y: 0, z: -2 };
export function kickDemoLevel(l: Level): void {
  const S = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], tag: 'wall' });
  flatLevel([
    S(2801, -3.5, 0, 4, -1.5, 7, 30), // the alley: 3 m wide, 7 m roofs (kicks, then the double jump, then a grab)
    S(2802, 1.5, 0, 4, 3.5, 7, 30),
    S(2803, -8, 0, 34, -6, 4, 46), // the courtyard: 4 m walls, open to the south
    S(2804, 6, 0, 34, 8, 4, 46),
    S(2805, -8, 0, 46, 8, 4, 48),
  ])(l);
  l.spawns.player = { ...KICK_DEMO_START };
  l.spawns.playerYaw = 0;
}

/** The ?demo=kick input: run up the alley, jump at the west wall, Space on every wall contact (a run up, a cling…), then
 *  the double jump and a grab onto the 7 m roof. */
export function kickDemoScript(): (b: { pos: { x: number; y: number; z: number }; grounded: boolean; mode: string; modeTime: number }) => { press: boolean; move: { x: number; y: number } } {
  let jumped = false;
  let pressedOn = '';
  let kicks = 0;
  let dj = false;
  return (b) => {
    const onWall = b.mode === 'wallRun' || b.mode === 'wallSlide';
    const onRoof = b.grounded && b.pos.y > 5;
    let press = false;
    if (!jumped && b.grounded && b.pos.z > 4.5) press = jumped = true;
    const key = `${b.mode}`;
    if (onWall && b.modeTime >= 0.12 && pressedOn !== key) {
      press = true;
      pressedOn = key;
      kicks++;
    }
    if (!onWall) pressedOn = '';
    // after two kicks the ceiling of the kick budget is reached: the double jump at the next wall does the rest
    if (kicks >= 2 && !dj && b.mode === 'air' && b.modeTime > 0.3) press = dj = true;
    if (b.mode === 'ledgeHang') press = true;
    if (onRoof) return { press: false, move: { x: 0, y: 0 } };
    return { press, move: jumped ? { x: 0.9, y: 0.35 } : { x: 0, y: 1 } };
  };
}
