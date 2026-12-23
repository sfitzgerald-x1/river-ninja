// Measured reach of the REAL player motor (stage 1.2 lines): flat fixtures driven by scripted input, bisected to the
// largest gap / wall run / ledge each move clears. The ascent's lines are laid out from LINE_REACH (src/world/ascent/
// lines.ts, the same numbers rounded down); a POC test re-measures and fails if the motor drifts below them. Until the
// movement suite's MOTOR_REACH lands in shared this is the source of the numbers.
import type { Action, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { flatLevel } from '../../mechanics/player/kickkit';
import { rig, type InputSpec } from '../../mechanics/player/testkit';

const H = 3; // platform height (a fall to the ground at 0 is a miss)

/** Take-off platform z −24…0 and landing platform z g…g + 20 (x −3…3), both H tall. */
const gapSolids = (g: number, dy = 0): Solid[] => [
  { id: 3101, box: box3(-3, 0, -24, 3, H, 0), material: 'stone' },
  { id: 3102, box: box3(-3, 0, g, 3, H + dy, g + 20), material: 'stone' },
];

export type GapMode = 'jump' | 'doubleJump' | 'airDash';

/**
 * Sprint off the edge at z 0 (jump `early` m before it) and try to land on the far platform `g` m away (`dy` higher);
 * `jitter` shifts the take-off by whole ticks. True when the player ends standing on the far platform.
 */
export function crossesGap(g: number, mode: GapMode, dy = 0, jitter = 0): boolean {
  const r = rig({ x: 0, y: H, z: -22 }, { level: flatLevel(gapSolids(g, dy)) });
  const base: InputSpec = { down: ['forward', 'sprint'] as Action[], held: { sprint: 1 } };
  let phase: 'run' | 'up' | 'dj' | 'dash' | 'done' = 'run';
  let t = 0;
  for (let i = 0; i < 400; i++) {
    const p = r.p.pos;
    const m = r.p.motor;
    let s: InputSpec = base;
    if (phase === 'run' && m.grounded && p.z >= -0.35 - 12.5 * (jitter / 60)) {
      s = { ...base, down: [...base.down!, 'jump'], pressed: ['jump'] };
      phase = 'up';
      t = 0;
    } else if (phase === 'up') {
      t++;
      s = { ...base, down: [...base.down!, 'jump'] };
      if (mode !== 'jump' && r.p.vel.y < 0.5 && t > 6) {
        s = { ...base, down: [...base.down!, 'jump'], pressed: ['jump'] };
        phase = 'dj';
        t = 0;
      }
    } else if (phase === 'dj') {
      t++;
      s = { ...base, down: [...base.down!, 'jump'] };
      if (mode === 'airDash' && r.p.vel.y < 0.3 && t > 4) {
        s = { ...base, down: [...base.down!, 'dodge'], pressed: ['dodge'] };
        phase = 'dash';
      }
    }
    r.step(s);
    if (phase !== 'run' && m.grounded) return r.p.pos.z > g - 0.2 && r.p.pos.y > H + dy - 0.2;
    if (r.p.pos.y < H - 1) return false;
  }
  return false;
}

/** The largest gap (0.1 m steps) `mode` clears on the flat. */
export function maxGap(mode: GapMode, dy = 0): number {
  let lo = 1;
  let hi = 16;
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    if (crossesGap(mid, mode, dy)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 10) / 10;
}

/**
 * A wall run over a pit: a plain wall (x 3…4, H + 4 m tall) along the take-off platform, the pit and the landing; the
 * player sprints along the wall 1 m off it, jumps at the pit's edge and holds into the wall. True when he lands across.
 */
export function wallRunsPit(g: number, jitter = 0): boolean {
  const solids: Solid[] = [...gapSolids(g), { id: 3103, box: box3(2.2, 0, -24, 3.2, H + 4, g + 20), material: 'stone' }];
  const r = rig({ x: 1.0, y: H, z: -22 }, { level: flatLevel(solids) });
  let phase: 'run' | 'air' = 'run';
  for (let i = 0; i < 400; i++) {
    const p = r.p.pos;
    const m = r.p.motor;
    // run straight along +z; from 3 m before the edge, aim 25° into the wall
    const into = p.z > -4 ? 0.45 : 0;
    const yaw = into;
    let s: InputSpec = { down: ['forward', 'sprint'] as Action[], held: { sprint: 1 }, yaw };
    if (phase === 'run' && m.grounded && p.z >= -0.5 - 12.5 * (jitter / 60)) {
      s = { ...s, down: [...s.down!, 'jump'], pressed: ['jump'] };
      phase = 'air';
    } else if (phase === 'air') s = { ...s, yaw: m.mode === 'wallRun' ? 0.25 : yaw, down: [...s.down!, 'jump'] };
    r.step(s);
    if (phase === 'air' && m.grounded) return r.p.pos.z > g - 0.2 && r.p.pos.y > H - 0.2;
    if (r.p.pos.y < H - 1) return false;
  }
  return false;
}

export function maxWallRunPit(): number {
  let lo = 1;
  let hi = 20;
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    if (wallRunsPit(mid)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 10) / 10;
}

/** A plain block `h` m tall 6 m ahead: the player runs at it, jumps 1 m before it and holds on. True when he ends on top. */
export function grabsLedge(h: number, sprint = false): boolean {
  const solids: Solid[] = [{ id: 3201, box: box3(-4, 0, 6, 4, h, 10), material: 'stone' }];
  const r = rig({ x: 0, y: 0, z: -6 }, { level: flatLevel(solids) });
  let jumped = false;
  for (let i = 0; i < 360; i++) {
    const m = r.p.motor;
    const down: Action[] = ['forward', ...(sprint ? (['sprint'] as Action[]) : [])];
    let s: InputSpec = { down, held: { sprint: sprint ? 1 : 0 } };
    if (!jumped && m.grounded && r.p.pos.z >= 6 - 1.3) {
      s = { ...s, down: [...down, 'jump'], pressed: ['jump'] };
      jumped = true;
    } else if (jumped) s = { ...s, down: [...down, 'jump'] };
    r.step(s);
    if (jumped && m.grounded && i > 10) return r.p.pos.y > h - 0.2;
  }
  return false;
}

/** The tallest block (0.1 m steps) a plain jump-and-grab tops. */
export function maxLedge(sprint = false): number {
  let lo = 1;
  let hi = 8;
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    if (grabsLedge(mid, sprint)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 10) / 10;
}

/**
 * A wall kick onto a roof: a plain wall (x 3…4, 5 m) faces a block (x −4…0, `h` m) across a 3 m gap. The player runs
 * at the wall along +x from x −0.6 (beside the block, on the ground), jumps 1 m before it, kicks off it (jump when on
 * the wall) and holds toward the block (−x): true when he ends on the block's top.
 */
export function kicksOntoRoof(h: number, jitter = 0): boolean {
  const solids: Solid[] = [
    { id: 3301, box: box3(3, 0, -6, 4, 5, 6), material: 'stone' },
    { id: 3302, box: box3(-4, 0, -6, 0, h, 6), material: 'stone' },
  ];
  // start on the ground 2.4 m south of the block's corner line, running +x then turning
  const r = rig({ x: 0.6, y: 0, z: 0 }, { yaw: Math.PI / 2, level: flatLevel(solids) });
  let phase: 'run' | 'up' | 'wall' | 'back' = 'run';
  let wallT = 0;
  for (let i = 0; i < 360; i++) {
    const m = r.p.motor;
    const p = r.p.pos;
    let s: InputSpec = { down: ['forward'] as Action[], yaw: Math.PI / 2 };
    if (phase === 'run' && m.grounded && p.x >= 3 - 1.0 - 8.5 * (jitter / 60)) {
      s = { ...s, down: ['forward', 'jump'], pressed: ['jump'] };
      phase = 'up';
    } else if (phase === 'up') {
      s = { ...s, down: ['forward', 'jump'] };
      if (m.mode === 'wallSlide' || m.mode === 'wallRun') {
        wallT++;
        if (wallT >= 2) {
          s = { down: ['forward', 'jump'], pressed: ['jump'], yaw: -Math.PI / 2 };
          phase = 'back';
        }
      }
    } else if (phase === 'back') s = { down: ['forward', 'jump'], yaw: -Math.PI / 2 };
    r.step(s);
    if (phase === 'back' && m.grounded) return r.p.pos.y > h - 0.2;
    if (phase === 'up' && m.grounded && i > 30) return false;
  }
  return false;
}

export function maxKickRoof(): number {
  let lo = 2;
  let hi = 9;
  while (hi - lo > 0.1) {
    const mid = (lo + hi) / 2;
    if (kicksOntoRoof(mid)) lo = mid;
    else hi = mid;
  }
  return Math.round(lo * 10) / 10;
}
