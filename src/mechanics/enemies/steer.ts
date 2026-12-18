// Ground steering for enemy ninjas (no navmesh in v1, plan §4 "Movement").
// Seek the goal in a straight line; probe ahead along the wanted direction:
//   a rise ≤ stepHeight is walked (moveAndCollide steps it), a rise ≤ maxJumpRise is jumped, a drop ≤ maxDrop is taken,
//   deep water / kill volumes and anything taller or deeper are refused — the steerer then deflects (±30°…±120°) and
//   slides along the obstacle, committing to one side for `slideCommit` s and trying the other side after that.
import type { ZoneKind } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { forwardFromYaw, yawOf } from '../../core/math';
import { bodyBox, type PhysicsWorld } from '../../core/physics';
import { MOVE, NINJA } from '../shared/tuning';

export const STEER = {
  probeNear: 0.75, // m ahead: obstacle / jump trigger distance
  probeFar: 1.5, // m ahead: look-ahead for walls, drops and hazards
  maxJumpRise: 2.0, // m: obstacles up to this tall are jumped (NINJA.jumpSpeed apex ≈ 2.07 m)
  maxDrop: 6, // m: drops deeper than this are refused
  slideCommit: 1, // s: keep deflecting to the same side
  deflectDeg: [30, 60, 90, 120] as readonly number[],
} as const;

const HAZARDS: readonly ZoneKind[] = ['deepWater', 'killVolume'];
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

export type SteerResult = 'arrived' | 'moving' | 'blocked';

export interface SteerBody {
  readonly pos: Vec3;
  readonly grounded: boolean;
}

/** Is a ninja body standing with its feet at `feet` inside a hazard zone? */
export function hazardAt(phys: PhysicsWorld, feet: Vec3): boolean {
  const b: Box3 = bodyBox({ pos: { x: feet.x, y: feet.y - 0.5, z: feet.z }, radius: R, height: H + 0.5 });
  for (const k of HAZARDS) if (phys.inZone(b, k)) return true;
  return false;
}

interface Probe {
  ok: boolean;
  /** Rise of the walkable surface at the near probe (m, negative = drop). */
  nearRise: number;
}

export class Steering {
  /** Wanted horizontal velocity (x/z) for this step. */
  wish: Vec3 = { x: 0, y: 0, z: 0 };
  /** Set when the path needs a jump this step (the body applies NINJA.jumpSpeed when grounded). */
  jump = false;
  /** Yaw of the direction actually taken (for facing). */
  moveYaw: number | null = null;
  private side: 1 | -1 = 1;
  private slideT = 0;
  private blockedT = 0;
  private jumpCd = 0;

  constructor(side: 1 | -1 = 1) {
    this.side = side;
  }

  reset(): void {
    this.wish = { x: 0, y: 0, z: 0 };
    this.jump = false;
    this.moveYaw = null;
  }

  tick(dt: number): void {
    this.slideT = Math.max(0, this.slideT - dt);
    this.jumpCd = Math.max(0, this.jumpCd - dt);
  }

  /** Highest walkable surface under a body footprint centred at x/z (centre + 4 corners), at or below `fromY`. */
  private topAt(phys: PhysicsWorld, x: number, z: number, fromY: number): number {
    let top = phys.groundHeight(x, z, fromY).y;
    for (const sx of [-R, R]) for (const sz of [-R, R]) top = Math.max(top, phys.groundHeight(x + sx, z + sz, fromY).y);
    return top;
  }

  /** Probe one direction from `pos`. */
  private probe(phys: PhysicsWorld, pos: Vec3, dir: Vec3): Probe {
    let nearRise = 0;
    let carry = -Infinity; // feet height carried over a jumped obstacle
    for (const d of [STEER.probeNear, STEER.probeFar]) {
      const p = { x: pos.x + dir.x * d, y: pos.y, z: pos.z + dir.z * d };
      const top = this.topAt(phys, p.x, p.z, pos.y + STEER.maxJumpRise + 0.05);
      const rise = top - pos.y;
      if (d === STEER.probeNear) nearRise = rise;
      if (rise < -STEER.maxDrop) return { ok: false, nearRise };
      if (hazardAt(phys, { x: p.x, y: top, z: p.z })) return { ok: false, nearRise };
      const jumped = rise > MOVE.stepHeight;
      const feetY = Math.max(jumped ? top + 0.02 : Math.max(top, pos.y) + MOVE.stepHeight + 0.02, carry);
      if (!phys.isFree(bodyBox({ pos: { x: p.x, y: feetY, z: p.z }, radius: R * 0.85, height: H - 0.05 }))) return { ok: false, nearRise };
      if (jumped) carry = top + 0.02;
    }
    return { ok: true, nearRise };
  }

  /**
   * Steer toward `goal` at up to `speed`. Writes `wish` (+ `jump`), returns 'arrived' within `arrive` m (x/z),
   * 'blocked' when no direction within ±120° is passable, else 'moving'.
   */
  seek(phys: PhysicsWorld, body: SteerBody, goal: Vec3, speed: number, arrive: number, dt: number): SteerResult {
    this.reset();
    const dx = goal.x - body.pos.x;
    const dz = goal.z - body.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= arrive) {
      this.blockedT = 0;
      return 'arrived';
    }
    const brake = Math.sqrt(2 * NINJA.accel * Math.max(0, dist - arrive * 0.5));
    const v = Math.min(speed, brake);
    const goalYaw = yawOf({ x: dx, y: 0, z: dz });
    let dir = forwardFromYaw(goalYaw);
    let nearRise = 0;
    {
      const base = this.probe(phys, body.pos, dir);
      let found = base.ok;
      nearRise = base.nearRise;
      if (!found) {
        // deflect: the committed side all the way round first, then the other side
        outer: for (const s of [this.side, -this.side as 1 | -1]) {
          for (const deg of STEER.deflectDeg) {
            const d = forwardFromYaw(goalYaw + s * ((deg * Math.PI) / 180));
            const pr = this.probe(phys, body.pos, d);
            if (pr.ok) {
              dir = d;
              nearRise = pr.nearRise;
              found = true;
              if (s !== this.side && this.slideT <= 0) this.side = s;
              this.slideT = STEER.slideCommit;
              break outer;
            }
          }
        }
      }
      if (!found) {
        this.blockedT += dt;
        if (this.blockedT >= STEER.slideCommit) {
          this.side = -this.side as 1 | -1;
          this.blockedT = 0;
        }
        return 'blocked';
      }
      this.blockedT = 0;
      if (body.grounded && nearRise > MOVE.stepHeight && nearRise <= STEER.maxJumpRise && this.jumpCd <= 0) {
        this.jump = true;
        this.jumpCd = 0.4;
      }
    }
    this.wish = { x: dir.x * v, y: 0, z: dir.z * v };
    this.moveYaw = yawOf(dir);
    return 'moving';
  }
}
