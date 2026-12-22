// Third-person orbit camera (pure math — no three.js). Owned by the captain.
// The game copies `position` / `target` / `fov` into a THREE.PerspectiveCamera each frame (core/three.ts `applyCamera`).
import type { Decor, Solid } from './contract';
import { clamp, damp, dampAngle, dirFromYawPitch, smoothstep, type Vec3 } from './math';
import type { PhysicsWorld } from './physics';

export interface CameraRig {
  /** Orbit yaw: the camera LOOKS along forwardFromYaw(yaw) (it sits behind the target). */
  yaw: number;
  /** Look pitch, radians (negative = looking down). */
  pitch: number;
  distance: number;
  fov: number;
  /** Unshaken eye position / look-at point: gameplay (Input aim, lock-on) reads these. */
  position: Vec3;
  target: Vec3;
  /** Optional render-only offset (camera shake), added in Stage.applyCamera — never fed back into aiming. */
  shake?: Vec3;
}

export interface FollowOptions {
  /** Height of the look-at point above the feet (m). */
  shoulderHeight?: number;
  /** Sideways over-the-shoulder offset (m, + = right). */
  shoulderOffset?: number;
  /** Positional smoothing rate. */
  k?: number;
  /** Auto-rotate yaw toward the target's velocity when the player hasn't moved the mouse recently. */
  autoYaw?: { yaw: number; weight: number } | null;
  /** Solids the camera looks past instead of pulling in on them. Only for a renderer that melts them (see `cameraPasses`);
   *  left out, everything stops it. Pass one function that lives as long as the camera: it runs in every frame. */
  passes?: (s: Solid) => boolean;
  /** Beams the lens slips under while the player is under them (see `tunnelHeadroom`). It moves straight down and keeps
   *  looking at the target. */
  headroom?: Headroom;
}

/** Drawn beams with no solid behind them. */
export interface Headroom {
  /** Could a lens on his far zoom, from feet at (x, z), come near them at all? (one distance) */
  near(x: number, z: number): boolean;
  /** Metres to lower a lens that would hang at (x, y, z): under the beams at `over` 0, over them (negative: lifted) at 1,
   *  between the two as it glides; 0 for none. */
  drop(x: number, y: number, z: number, over: number): number;
  /** The greatest lift (m, 0 or more) a lens at height y needs over the beams anywhere on the level circle of radius r round
   *  (x, z): the circle it runs on when he only turns. Lifted by that much whichever way he looks, turning on top of the gates
   *  does not tilt the view; lifted by what its own place asks, it would bob over every beam it swings past. The price: up
   *  there he cannot look up as steeply, whichever way he looks, also where no beam is behind him. */
  round(x: number, y: number, z: number, r: number): number;
  /** Does (x, y, z) lie among the beams: at the gates, neither clear under them nor clear over them, or right at the timber of
   *  any one gate, whatever its neighbours' heights? */
  among(x: number, y: number, z: number): boolean;
  /** Height of (x, y, z) over the foot of the gates nearest to it. */
  above(x: number, y: number, z: number): number;
  /** Is this solid a piece of a beam it keeps the lens clear of (tag 'torii-top', all of it within the timber of one of its
   *  gates, as `among` knows it)? Then the camera looks past it: stopping there too would throw the lens at his back whenever
   *  he climbs up or drops off. */
  covers(s: Solid): boolean;
}

/** Widest tree trunk (m, across) the camera looks past. */
export const SLIM_TRUNK_M = 2;

/**
 * May the camera pass this solid where the renderer melts trees (`FollowOptions.passes`)? Slim tree trunks only: in a
 * dense wood one always stands between the lens and the player, and stopping at it jams the lens at his back. The renderer melts the trunks in that line
 * (src/render/world/foliageFade.ts). Everything else, a bole over 2 m across included, still stops the camera.
 */
export function cameraPasses(s: Solid): boolean {
  if (s.tag !== 'trunk' || s.material !== 'wood') return false;
  const { min, max } = s.box;
  return max.x - min.x <= SLIM_TRUNK_M && max.z - min.z <= SLIM_TRUNK_M;
}

/** The thousand gates (render/world/architecture.ts draws them; at scale 1): the lowest beam's underside over the ground,
 *  half the width of the widest beam, and the upper one: the top of its middle, how much its tips sweep up, and half its
 *  depth along the road (gatesCamera.test.ts holds them to what is drawn). */
const GATE = { beam: 3.62, half: 3.62, top: 5.08, tips: 0.48, deep: 0.345 } as const;
/** How far under that beam the lens stays (m; clear of the rope and its paper strips too), and the distance from a gate (m,
 *  on the ground) within which it is wholly under, and beyond which nothing changes. */
const UNDER = { clear: 0.9, near: 1.2, far: 5, above: 0.6 } as const;
/** His feet this high over a gate's foot (m): he is on top of the gates (they are 4.76 m high; a double jump from the road
 *  reaches 3.83), and this low: under them again. `glide`: s the lens takes from one side of the beams to the other. */
const OVER = { on: 4.4, off: 3.9, glide: 0.4 } as const;
/** The directions `Headroom.round` asks in: fixed in the world, so that its answer cannot change with the yaw. */
const RING = Array.from({ length: 48 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 24), z: Math.sin((i * Math.PI) / 24) }));

/**
 * The camera under the rows of gates ('torii' decor tagged 'tunnel'), for `FollowOptions.headroom`. Only a gate's posts are
 * solid: its beams are drawn, so nothing stops the lens at them, and on a climb it hangs at just their height. Here it slips
 * under them, by a smooth function of where it would hang; `ThirdPersonCamera.follow` keeps it over them while he is on
 * top, by the same height whichever way he looks (`round`). Null when the level has no such gates.
 */
export function tunnelHeadroom(decor: readonly Decor[]): Headroom | null {
  const gates = decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel').map((d) => ({ x: d.pos.x, z: d.pos.z, c: Math.cos(d.yaw), s: Math.sin(d.yaw), foot: d.pos.y, half: GATE.half * d.scale, top: d.pos.y + GATE.beam * d.scale - UNDER.clear }));
  if (!gates.length) return null;
  const cx = gates.reduce((a, g) => a + g.x, 0) / gates.length, cz = gates.reduce((a, g) => a + g.z, 0) / gates.length;
  // (12: the camera's farthest zoom, its shoulder with it)
  const reach = Math.max(...gates.map((g) => Math.hypot(g.x - cx, g.z - cz) + g.half)) + UNDER.far + 12.5;
  const near = (x: number, z: number): boolean => Math.hypot(x - cx, z - cz) < reach;
  /** Height of the upper beam's top, `u` m (0 or more) from its middle. */
  const crest = (g: (typeof gates)[number], u: number): number => g.foot + (GATE.top + GATE.tips * Math.min(1, u / g.half) ** 4) * (g.half / GATE.half);
  const above = (x: number, y: number, z: number): number => {
    let d2 = Infinity, sum = 0, all = 0;
    for (const g of gates) d2 = Math.min(d2, (x - g.x) ** 2 + (z - g.z) ** 2);
    for (const g of gates) {
      const w = Math.exp((d2 - (x - g.x) ** 2 - (z - g.z) ** 2) / 4);
      sum += w * g.foot;
      all += w;
    }
    return y - sum / all;
  };
  // what the gates round (x, z) ask of a lens there: how much (0 … 1), the height to stay under, the height to stay over.
  // The heights blend over a short stretch only: at a gate its own counts by far the most (a neighbour's 0.135 of it), half way
  // between two of them both the same. On a steep road a wide blend drifts away from the very beam the lens hangs at.
  // (`list`, its first `n`: the gates to look at, where the caller knows that all the others are too far away to matter)
  let most = 0, low = 0, high = 0;
  const ask = (x: number, z: number, list = gates, n = gates.length): boolean => {
    most = low = high = 0;
    let all = 0, d2min = Infinity;
    for (let i = 0; i < n; i++) {
      const g = list[i], dx = x - g.x, dz = z - g.z;
      const d = Math.hypot(Math.max(0, Math.abs(dx * g.c - dz * g.s) - g.half), dx * g.s + dz * g.c);
      if (d >= UNDER.far) continue;
      most = Math.max(most, 1 - smoothstep(UNDER.near, UNDER.far, d));
      d2min = Math.min(d2min, d * d);
    }
    if (d2min === Infinity) return false;
    for (let i = 0; i < n; i++) {
      const g = list[i], dx = x - g.x, dz = z - g.z;
      const u = Math.abs(dx * g.c - dz * g.s), along = dx * g.s + dz * g.c;
      const d = Math.hypot(Math.max(0, u - g.half), along);
      if (d >= UNDER.far) continue;
      const w = Math.exp((d2min - d * d) / 1.28);
      low += w * g.top;
      high += w * (crest(g, u) + UNDER.above);
      all += w;
    }
    low /= all;
    high /= all;
    return true;
  };
  const drop = (x: number, y: number, z: number, over: number): number => {
    if (!ask(x, z)) return 0;
    const s = smoothstep(0, 1, over);
    return (Math.max(0, y - low) * (1 - s) - Math.max(0, high - y) * s) * most;
  };
  const close = gates.slice(); // (`round`'s own list, filled anew in every call: it runs in every frame he is up there)
  const round = (x: number, y: number, z: number, r: number): number => {
    let n = 0, tallest = -Infinity, lift = 0;
    for (const g of gates) {
      if (Math.hypot(g.x - x, g.z - z) >= r + UNDER.far + g.half) continue;
      close[n++] = g;
      tallest = Math.max(tallest, crest(g, g.half) + UNDER.above);
    }
    // (clear over the tips of them all, as it mostly is while he looks down: nothing to ask)
    if (y >= tallest) return 0;
    for (const p of RING) if (ask(x + p.x * r, z + p.z * r, close, n)) lift = Math.max(lift, (high - y) * most);
    return lift;
  };
  const among = (x: number, y: number, z: number): boolean => {
    if (!ask(x, z)) return false;
    if (most === 1 && y > low + 0.29 && y < high - 0.1) return true;
    // (at the timber of one gate: by that gate alone, for the heights above are a blend of several)
    for (const g of gates) {
      const dx = x - g.x, dz = z - g.z, u = Math.abs(dx * g.c - dz * g.s);
      if (Math.abs(dx * g.s + dz * g.c) < GATE.deep + 0.25 && u < g.half + 0.3 && y > g.foot + GATE.beam * (g.half / GATE.half) - 0.25 && y < crest(g, u) + 0.25) return true;
    }
    return false;
  };
  const covers = (s: Solid): boolean => {
    if (s.tag !== 'torii-top') return false;
    const { min, max } = s.box, hx = (max.x - min.x) / 2, hz = (max.z - min.z) / 2;
    for (const g of gates) {
      const dx = min.x + hx - g.x, dz = min.z + hz - g.z, u = Math.abs(dx * g.c - dz * g.s);
      // all of it where `among` keeps the lens out: its farthest corner along the road, and the one farthest out along the beam
      if (Math.abs(dx * g.s + dz * g.c) + hx * Math.abs(g.s) + hz * Math.abs(g.c) > GATE.deep + 0.2) continue;
      if (u + hx * Math.abs(g.c) + hz * Math.abs(g.s) > g.half + 0.3) continue;
      // no lower than the lowest beam, and no higher than the upper one is drawn at the piece's own centre
      if (min.y >= g.foot + GATE.beam * (g.half / GATE.half) - 0.05 && max.y <= crest(g, u) + 0.15) return true;
    }
    return false;
  };
  return { near, drop, round, among, above, covers };
}

export class ThirdPersonCamera implements CameraRig {
  yaw = 0;
  pitch = -0.25;
  distance = 6.5;
  fov = 60;
  position: Vec3 = { x: 0, y: 3, z: -6 };
  target: Vec3 = { x: 0, y: 1.4, z: 0 };
  minPitch = -1.2;
  maxPitch = 0.75;
  minDistance = 1.2;
  maxDistance = 12;
  /** Render-only offset (shake), meters — applied by Stage.applyCamera, not baked into position/target. */
  shake: Vec3 = { x: 0, y: 0, z: 0 };
  /** Mouse sensitivity (radians per CSS pixel). */
  sensitivity = 0.0026;
  private smoothedTarget: Vec3 | null = null;
  private currentDist = 6.5;
  /** Is he on top of the gates (`FollowOptions.headroom`), and how far the lens has come over to that side (0 … 1; null: not
   *  known yet, taken at once). */
  private onGates = false;
  private over: number | null = null;
  /** Its distance while the gates' beams hold it nearer than `currentDist`, and while it eases out again (null: they do not). */
  private held: number | null = null;

  /** Apply look deltas (mouse pixels or stick * dt * speed). */
  look(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = clamp(this.pitch - dy * this.sensitivity, this.minPitch, this.maxPitch);
  }

  zoom(delta: number): void {
    this.distance = clamp(this.distance * Math.exp(delta * 0.001), this.minDistance, this.maxDistance);
  }

  /** Follow a feet position; pulls in when terrain or a solid blocks the line to the target (`opts.passes` lets some through). */
  follow(feet: Vec3, dt: number, physics: PhysicsWorld | null, opts: FollowOptions = {}): void {
    const sh = opts.shoulderHeight ?? 1.5;
    const k = opts.k ?? 14;
    const want = { x: feet.x, y: feet.y + sh, z: feet.z };
    if (!this.smoothedTarget) this.smoothedTarget = { ...want };
    const st = this.smoothedTarget;
    st.x = damp(st.x, want.x, k, dt);
    st.y = damp(st.y, want.y, k * 0.6, dt);
    st.z = damp(st.z, want.z, k, dt);
    if (opts.autoYaw) this.yaw = dampAngle(this.yaw, opts.autoYaw.yaw, opts.autoYaw.weight, dt);
    const fwd = dirFromYawPitch(this.yaw, this.pitch);
    const off = opts.shoulderOffset ?? 0.45;
    // right vector for yaw: (-cos, 0, sin)
    const rx = -Math.cos(this.yaw) * off;
    const rz = Math.sin(this.yaw) * off;
    const target = { x: st.x + rx, y: st.y, z: st.z + rz };
    let dist = this.distance;
    const ideal = { x: target.x - fwd.x * dist, y: target.y - fwd.y * dist, z: target.z - fwd.z * dist };
    const room = opts.headroom?.near(feet.x, feet.z) ? opts.headroom : null;
    let drop = 0;
    if (!room) this.over = null;
    else {
      const up = room.above(feet.x, feet.y, feet.z);
      this.onGates = up > (this.onGates ? OVER.off : OVER.on);
      const goal = this.onGates ? 1 : 0, step = dt / OVER.glide;
      this.over = this.over === null ? goal : clamp(goal, this.over - step, this.over + step);
      drop = room.drop(ideal.x, ideal.y, ideal.z, 0);
      if (this.over > 0) {
        // over the beams by one height for every yaw: when he turns, the unobstructed eye runs on a circle round `st`, for the
        // shoulder turns round it too. (Its own place counts as well: between two of `round`'s directions it may need a little more.)
        const s = smoothstep(0, 1, this.over), r = Math.hypot(ideal.x - st.x, ideal.z - st.z);
        drop = drop * (1 - s) - Math.max(room.round(st.x, ideal.y, st.z, r), -room.drop(ideal.x, ideal.y, ideal.z, 1)) * s;
      }
      ideal.y -= drop;
    }
    const passes = room ? (s: Solid): boolean => room.covers(s) || !!opts.passes?.(s) : opts.passes;
    if (physics) {
      const hit = physics.raycast(target, ideal, passes);
      if (hit) dist = Math.max(this.minDistance * 0.5, hit.t * dist - 0.3);
    }
    // pull in fast, ease out slow
    this.currentDist = dist < this.currentDist ? dist : damp(this.currentDist, dist, 4, dt);
    this.target = { x: target.x, y: target.y, z: target.z };
    // always on the line looked along above, so whatever pulls it in never tilts the view
    const eye = (d: number): Vec3 => ({ x: target.x - fwd.x * d, y: target.y - fwd.y * d - (drop !== 0 ? (drop * d) / this.distance : 0), z: target.z - fwd.z * d });
    // pulled in by a wall it may hang among the beams, which it clears at its full distance: then nearer still on that line, just
    // clear of them (unless they are at his own shoulders' height, or the lens is on its way from one side to the other)
    let d = this.currentDist;
    if (room && (this.over === 0 || this.over === 1)) {
      const among = (m: number): boolean => { const q = eye(m); return room.among(q.x, q.y, q.z); };
      let bad = d;
      while (d > this.minDistance * 0.5 && among(d)) d = Math.max(this.minDistance * 0.5, (bad = d) - 0.25);
      if (among(d)) d = this.currentDist;
      else if (d < this.currentDist) for (let n = 0; n < 6; n++) if (among((d + bad) / 2)) bad = (d + bad) / 2; else d = (d + bad) / 2;
    }
    // held nearer by them it eases out again like anything else that held it, past them if need be; in, it goes at once
    if (d < this.currentDist) this.held = this.held === null ? d : Math.min(this.held, d);
    if (this.held !== null) {
      this.held = d < this.held ? d : damp(this.held, d, 4, dt);
      if (d - this.held < 0.02 && d === this.currentDist) this.held = null;
      else d = this.held;
    }
    this.position = eye(d);
  }

  /** Snap (no smoothing) — use on spawn / respawn. */
  snap(feet: Vec3, yaw: number): void {
    this.yaw = yaw;
    this.smoothedTarget = null;
    this.currentDist = this.distance;
    this.onGates = false;
    this.over = null;
    this.held = null;
    this.follow(feet, 1, null);
  }

  /** The rig's unobstructed eye position at its full `distance` (what `follow` raycasts toward from `target` before
   *  pulling in): `target − lookDir × distance`. Written into `out`. */
  idealEye(out: Vec3): Vec3 {
    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw) * cp;
    const fy = Math.sin(this.pitch);
    const fz = Math.cos(this.yaw) * cp;
    out.x = this.target.x - fx * this.distance;
    out.y = this.target.y - fy * this.distance;
    out.z = this.target.z - fz * this.distance;
    return out;
  }

  /** Unit view direction. */
  forward(): Vec3 {
    const dx = this.target.x - this.position.x;
    const dy = this.target.y - this.position.y;
    const dz = this.target.z - this.position.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / l, y: dy / l, z: dz / l };
  }
}

/** Free-fly camera for viewer POCs (world art). */
export class FlyCamera implements CameraRig {
  yaw = 0;
  pitch = -0.2;
  distance = 0;
  fov = 60;
  position: Vec3 = { x: 0, y: 10, z: -20 };
  target: Vec3 = { x: 0, y: 10, z: -19 };
  sensitivity = 0.0026;
  speed = 18;
  look(dx: number, dy: number): void {
    this.yaw -= dx * this.sensitivity;
    this.pitch = clamp(this.pitch - dy * this.sensitivity, -1.5, 1.5);
  }
  /** move: x strafe right, y forward, up: vertical. */
  fly(move: { x: number; y: number }, up: number, dt: number, fast = false): void {
    const f = dirFromYawPitch(this.yaw, this.pitch);
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    const s = this.speed * (fast ? 4 : 1) * dt;
    this.position.x += (f.x * move.y + rx * move.x) * s;
    this.position.y += (f.y * move.y + up) * s;
    this.position.z += (f.z * move.y + rz * move.x) * s;
    this.target = { x: this.position.x + f.x, y: this.position.y + f.y, z: this.position.z + f.z };
  }
}
