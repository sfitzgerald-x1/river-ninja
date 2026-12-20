// THE REAL PLAYER against a plain wall (forestWalls.test, the lead's ruling (b)): the movement coder's input classes run on
// any level — W + sprint; W + sprint with Space at a steady rhythm (0.30–0.50 s), held or tapped; and its deliberate
// climbs (kickkit's `Trick`s: jump distance, kick, double jump, air dash) — from a start `d` m out from a face, square on or
// at an angle. An attempt SUCCEEDS (for the climber; a failure for the wall) when he crosses the wall's line inside its span,
// stands on its top, or hangs from its edge. Built on the movement coder's `rig` / `inp` (src/mechanics/player/testkit.ts),
// so the inputs are the motor's own (a held jump is a full jump; a tapped one is cut).
import type { Action, Level, Solid } from '../../core/contract';
import type { Trick } from '../../mechanics/player/kickkit';
import { rig, type InputSpec } from '../../mechanics/player/testkit';

/** How the player presses: `run` = W + sprint; `space` = W + sprint, Space pressed every `period` s from `phase` s, held
 *  between presses (released one tick before each) or tapped (one tick); `trick` = a deliberate climb. */
export type Script = { kind: 'run' } | { kind: 'space'; period: number; phase: number; held: boolean } | { kind: 'trick'; t: Trick };

/** One face of a wall to attack: the wall's solid, the point on the face (x), the side he comes from (−1 = from −Z). */
export interface Face {
  wall: Solid;
  x: number;
  side: -1 | 1;
}

export interface Attempt {
  over: boolean;
  onTop: boolean;
  hang: boolean;
  /** where he ended */
  end: { x: number; y: number; z: number };
}

const DT = 1 / 60;

/** Run one attempt (≤ 6 s) on `level` (a level mutator: e.g. `(l) => Object.assign(l, myLevel)`, or kickkit's
 *  `flatLevel`); `groundY(x, z)` = the ground under the start. */
export function attempt(level: (l: Level) => void, groundY: (x: number, z: number) => number, f: Face, d: number, angleDeg: number, s: Script): Attempt {
  const b = f.wall.box;
  const faceZ = f.side < 0 ? b.min.z : b.max.z;
  const mid = (b.min.z + b.max.z) / 2;
  const a = (angleDeg * Math.PI) / 180;
  // heading: toward the face (+Z from the −Z side), turned by the angle
  const yaw = (f.side < 0 ? 0 : Math.PI) + a;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const along = d / Math.max(Math.abs(fz), 1e-6);
  const sx = f.x - fx * along, sz = faceZ - fz * along - f.side * 0.36;
  const r = rig({ x: sx, y: groundY(sx, sz) + 0.05, z: sz }, { yaw, level, settle: 20 });
  const base: Action[] = s.kind === 'trick' && !s.t.sprint ? ['forward'] : ['forward', 'sprint'];
  const spec = (down: Action[], pressed: Action[] = []): InputSpec => ({ down: [...base, ...down], pressed, yaw });
  const side0 = Math.sign(r.p.pos.z - mid);
  let over = false, onTop = false, hang = false;
  // the deliberate climb's state (kickkit's trickTopsWall, generalised to any face)
  let phase: 'run' | 'rise' = 'run';
  let djDone = false, dashDone = false, kicked = false, wallT = -1, kickT = -1, djApexWait = false;
  for (let i = 0; i < 360; i++) {
    const m = r.p.motor;
    const time = i * DT;
    let input: InputSpec = spec([]);
    if (s.kind === 'space') {
      const P = Math.round(s.period / DT), k = i - Math.round(s.phase / DT);
      if (k >= 0) {
        const at = k % P;
        if (at === 0) input = spec(['jump'], ['jump']);
        else if (s.held && at !== P - 1) input = spec(['jump']);
      }
    } else if (s.kind === 'trick') {
      const t = s.t;
      const onWall = m.mode === 'wallRun' || m.mode === 'wallSlide';
      const dist = Math.abs(faceZ - r.p.pos.z) - 0.36;
      if (phase === 'run' && m.grounded && dist <= t.jumpAt * Math.cos(a) + 1e-6) {
        input = spec(['jump'], ['jump']);
        phase = 'rise';
      } else if (phase !== 'run') {
        if (onWall && wallT < 0) wallT = time;
        if (onWall && !kicked && t.kick !== 'never' && time - wallT >= (t.kick === 'now' ? 0.02 : 0.25)) {
          input = spec(['jump'], ['jump']);
          kicked = true;
          kickT = time;
        } else if (!djDone && t.dj === 'beforeWall' && wallT < 0 && m.mode === 'air' && r.p.vel.y < 1) {
          input = spec(['jump'], ['jump']);
          djDone = djApexWait = true;
        } else if (!djDone && kicked && t.dj === 'afterKick' && time - kickT >= 0.1 && !onWall) {
          input = spec(['jump'], ['jump']);
          djDone = djApexWait = true;
        } else if (!djDone && kicked && t.dj === 'afterKickApex' && r.p.vel.y < 0.5 && m.mode === 'air') {
          input = spec(['jump'], ['jump']);
          djDone = djApexWait = true;
        } else if (!djDone && t.dj !== 'never' && t.kick === 'never' && wallT >= 0 && !onWall && m.mode === 'air') {
          input = spec(['jump'], ['jump']);
          djDone = djApexWait = true;
        } else if (t.dash && djDone && !dashDone && djApexWait && r.p.vel.y < 0.3 && m.mode === 'air') {
          input = spec(['dodge'], ['dodge']);
          dashDone = true;
        } else if (m.mode === 'air' && r.p.vel.y > 0) input = spec(['jump']);
      }
    }
    r.step(input);
    const p = r.p.pos;
    const inSpan = p.x > b.min.x - 0.05 && p.x < b.max.x + 0.05;
    if (inSpan && Math.sign(p.z - mid) !== side0 && Math.abs(p.z - mid) > 0.4) over = true;
    if (r.p.motor.mode === 'ledgeHang' && inSpan && p.y > b.max.y - 2.6) hang = true;
    if (r.p.motor.grounded && inSpan && p.z > b.min.z - 0.05 && p.z < b.max.z + 0.05 && p.y > b.max.y - 0.3) onTop = true;
    if (over || onTop || hang) break;
  }
  return { over, onTop, hang, end: { x: r.p.pos.x, y: r.p.pos.y, z: r.p.pos.z } };
}

/** The Space rhythms the lead asked for: 0.30 / 0.40 / 0.50 s, held and tapped, at four phases each. */
export function spaceScripts(): Script[] {
  const out: Script[] = [];
  for (const period of [0.3, 0.4, 0.5]) for (const held of [true, false]) for (const q of [0, 0.25, 0.5, 0.75]) out.push({ kind: 'space', period, phase: q * period, held });
  return out;
}

export const succeeded = (r: Attempt): boolean => r.over || r.onTop || r.hang;
