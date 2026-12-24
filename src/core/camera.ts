// Third-person orbit camera (pure math — no three.js). Owned by the captain.
// The game copies `position` / `target` / `fov` into a THREE.PerspectiveCamera each frame (core/three.ts `applyCamera`).
import type { Decor, Solid } from './contract';
import { clamp, damp, dampAngle, dirFromYawPitch, segmentBox, smoothstep, type Box3, type Vec3 } from './math';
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
  /** Beams the lens slips under while the player is under them (it moves straight down and keeps looking at the target), and
   *  that are a floor for it while he is on top of them (it only comes nearer). See `tunnelHeadroom`. */
  headroom?: Headroom;
  /** Boxes only the lens may not pass, solid or not: e.g. the leaves of a door in motion (game/doorScreens.ts). It stops as
   *  far short of them as of a solid, and glides there instead of jumping. One that his shoulder is inside of does not count. */
  screens?: readonly Box3[];
}

/** Drawn beams with no solid behind them. */
export interface Headroom {
  /** Could a lens on his far zoom, from feet at (x, z), come near them at all? (one distance) */
  near(x: number, z: number): boolean;
  /** Metres (0 or more) to lower a lens that would hang at (x, y, z), so that it is under the beams; 0 for none. */
  drop(x: number, y: number, z: number): number;
  /** How far out may a lens go while he is on top of the gates? It starts over (x, z) at height y and sinks `fall` metres for each
   *  metre outward (negative: it rises). Returned: the distance on the ground up to which it is clear over every beam (by 0.5 m, as
   *  they are drawn) WHICHEVER way it goes, so that turning never changes it; Infinity when nothing limits it; -1 when it is not
   *  clear at the start already (his own shoulders are at the beams). */
  reach(x: number, y: number, z: number, fall: number): number;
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

/** Widest free-standing piece tagged 'fades' (m) the camera looks past; a wider one stops it like any solid. A box counts corner to corner, because a piece
 *  drawn at an angle has a box of the map's axes that is narrower than the piece itself; a cylinder counts by its diameter. */
export const FADES_M = 1.5;

/** Widest tree trunk (m, across) the camera looks past; a duel's tree (`Solid.cameraTag`) at any width. */
export const SLIM_TRUNK_M = 2;

/**
 * May the camera pass this solid where the renderer melts trees (`FollowOptions.passes`)? Slim tree trunks only: in a
 * dense wood one always stands between the lens and the player, and stopping at it jams the lens at his back. The renderer melts the trunks in that line
 * (src/render/world/foliageFade.ts). Everything else, a bole over 2 m across included, still stops the camera,
 * except the one great tree men fight around (`cameraTag: 'duel-tree'`): the renderer melts that one too.
 * And a free-standing piece tagged 'fades', up to `FADES_M` across, whatever it is made of: the renderer fades it.
 */
export function cameraPasses(s: Solid): boolean {
  const { min, max } = s.box;
  if (s.cameraTag === 'fades') {
    const w = max.x - min.x, d = max.z - min.z;
    return (s.shape === 'cylinder' ? Math.max(w, d) : Math.hypot(w, d)) <= FADES_M;
  }
  if (s.tag !== 'trunk' || s.material !== 'wood') return false;
  if (s.cameraTag === 'duel-tree') return true;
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
 *  reaches 3.83), and this low: under them again. `glide`: s the lens takes from one side of the beams to the other. From `stands`
 *  down to `falls` he is dropping off, and the beams beside him no longer hold the lens near. `pull`: m/s at which they bring it
 *  nearer at most (0.55 m in a frame at 60 Hz). */
const OVER = { on: 4.4, off: 3.9, glide: 0.4, stands: 4.6, falls: 4.2, pull: 33 } as const;

/**
 * The camera under the rows of gates ('torii' decor tagged 'tunnel'), for `FollowOptions.headroom`. Only a gate's posts are
 * solid: its beams are drawn, so nothing stops the lens at them, and on a climb it hangs at just their height. Here it slips
 * under them, by a smooth function of where it would hang. While he is on top of them they are a floor for it, as the ground
 * is anywhere else: `ThirdPersonCamera.follow` leaves it on the line he looks along and only brings it nearer, so far that it
 * is over that floor. He must be able to look up from the tops, and a lens held any higher than that line looks down on him; a
 * shorter distance is what every player knows from the ground and from walls. It is one distance for every way he can turn, the
 * one that fits all the way round. The price: up there the lens is as near looking down the row, where nothing is in its way, as
 * looking up it, for turning must not throw it in and out. Null when the level has no such gates.
 */
export function tunnelHeadroom(decor: readonly Decor[]): Headroom | null {
  const gates = decor.filter((d) => d.kind === 'torii' && d.tag === 'tunnel').map((d) => ({ x: d.pos.x, z: d.pos.z, c: Math.cos(d.yaw), s: Math.sin(d.yaw), foot: d.pos.y, half: GATE.half * d.scale, top: d.pos.y + GATE.beam * d.scale - UNDER.clear }));
  if (!gates.length) return null;
  const cx = gates.reduce((a, g) => a + g.x, 0) / gates.length, cz = gates.reduce((a, g) => a + g.z, 0) / gates.length;
  // (12: the camera's farthest zoom, its shoulder with it)
  const wide = Math.max(...gates.map((g) => Math.hypot(g.x - cx, g.z - cz) + g.half)) + UNDER.far + 12.5;
  const near = (x: number, z: number): boolean => Math.hypot(x - cx, z - cz) < wide;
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
  let most = 0, low = 0, high = 0;
  const ask = (x: number, z: number): boolean => {
    most = low = high = 0;
    let all = 0, d2min = Infinity;
    for (const g of gates) {
      const dx = x - g.x, dz = z - g.z;
      const d = Math.hypot(Math.max(0, Math.abs(dx * g.c - dz * g.s) - g.half), dx * g.s + dz * g.c);
      if (d >= UNDER.far) continue;
      most = Math.max(most, 1 - smoothstep(UNDER.near, UNDER.far, d));
      d2min = Math.min(d2min, d * d);
    }
    if (d2min === Infinity) return false;
    for (const g of gates) {
      const dx = x - g.x, dz = z - g.z;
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
  const drop = (x: number, y: number, z: number): number => (ask(x, z) ? Math.max(0, y - low) * most : 0);
  // each beam as 13 round discs in a row, for `reach`: a disc is as far away whichever way one looks at it. At scale 1 they stand
  // 7.84 / 12 = 0.653 m apart, so half way between two of them a disc of 0.68 m still covers sqrt(0.68² - 0.327²) = 0.596 m along
  // the road: just more than the timber and its 0.25 m (0.595), with no gap. (A gate over 1.008 times that size would have gaps.)
  const beams = gates.map((g) => ({ x: g.x, z: g.z, discs: Array.from({ length: 13 }, (_, i) => {
    const u = (i / 6 - 1) * (g.half + 0.3);
    return { x: g.x + u * g.c, z: g.z - u * g.s, h: crest(g, Math.abs(u)) + 0.5 };
  }) }));
  const reach = (x: number, y: number, z: number, fall: number): number => {
    let least = Infinity;
    for (const b of beams) {
      // (12.5: the lens at its farthest; 5: from a gate's middle to the far edge of its last disc, and some)
      if ((x - b.x) ** 2 + (z - b.z) ** 2 > 17.5 ** 2) continue;
      for (const p of b.discs) {
        const d = Math.max(0, Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2) - 0.68);
        // too low when it gets there: so far and no farther. Else it may sink on until it is down at that beam's height
        if (y - d * fall < p.h) {
          if (d === 0) return -1;
          least = Math.min(least, d);
        } else if (fall > 0) least = Math.min(least, (y - p.h) / fall);
      }
    }
    return least;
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
  return { near, drop, reach, among, above, covers };
}

/** Beside a wall: m the lens stays off it, and m/s it slides in at the most. */
const SIDE = { clear: 0.15, pull: 4 } as const;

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
  /** How far the lens is beside his shoulders now (m; null: not known yet, taken at once): `shoulderOffset`, or less where a wall is nearer. */
  private side: number | null = null;
  /** Is he on top of the gates (`FollowOptions.headroom`), and how far the lens has come over to that side (0 … 1; null: not
   *  known yet, taken at once). */
  private onGates = false;
  private over: number | null = null;
  /** Its distance while the gates' beams hold it nearer than `currentDist`, and while it eases out again (null: they do not). */
  private held: number | null = null;
  /** The distance and the pitch of the last frame (null: none yet, he was just set down). */
  private shown: number | null = null;
  private looked = 0;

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
    // over the shoulder only as far as there is room: beside a wall the lens would look out of the stone. In fast, out slowly
    const full = opts.shoulderOffset ?? 0.45;
    let free = full;
    if (physics && full !== 0) {
      const way = Math.sign(full), reach = Math.abs(full) + SIDE.clear;
      const hit = physics.raycast(st, { x: st.x - Math.cos(this.yaw) * way * reach, y: st.y, z: st.z + Math.sin(this.yaw) * way * reach }, opts.passes);
      if (hit) free = way * Math.max(0, hit.t * reach - SIDE.clear);
    }
    if (this.side === null) this.side = free;
    else if (Math.abs(free) < Math.abs(this.side)) this.side = Math.sign(full) * Math.max(Math.abs(free), Math.abs(this.side) - SIDE.pull * dt);
    else if (this.side !== free) {
      // (out again only where nothing it would have to come nearer for stands behind him: a post he has just run past)
      const back = dirFromYawPitch(this.yaw, this.pitch), next = damp(this.side, free, 4, dt);
      const open = (o: number): number => {
        const from = { x: st.x - Math.cos(this.yaw) * o, y: st.y, z: st.z + Math.sin(this.yaw) * o };
        return physics?.raycast(from, { x: from.x - back.x * this.distance, y: from.y - back.y * this.distance, z: from.z - back.z * this.distance }, opts.passes)?.t ?? 1;
      };
      if (open(next) > open(this.side) - 0.02) this.side = Math.abs(free - next) < 1e-4 ? free : next;
    }
    const off = this.side;
    // while it slides in the lens may still be beside or in what it makes room for: what stands behind him is looked for from where it is going
    const cast = Math.abs(free) < Math.abs(off) ? free - off : 0;
    // right vector for yaw: (-cos, 0, sin)
    const rx = -Math.cos(this.yaw) * off;
    const rz = Math.sin(this.yaw) * off;
    const target = { x: st.x + rx, y: st.y, z: st.z + rz };
    let dist = this.distance;
    const ideal = { x: target.x - fwd.x * dist, y: target.y - fwd.y * dist, z: target.z - fwd.z * dist };
    const room = opts.headroom?.near(feet.x, feet.z) ? opts.headroom : null;
    // (`s`: how far the lens has come over to the top, smoothly: 0 under the beams, 1 on them)
    let drop = 0, s = 0;
    if (!room) this.over = null;
    else {
      const up = room.above(feet.x, feet.y, feet.z);
      this.onGates = up > (this.onGates ? OVER.off : OVER.on);
      const goal = this.onGates ? 1 : 0, step = dt / OVER.glide;
      this.over = this.over === null ? goal : clamp(goal, this.over - step, this.over + step);
      s = smoothstep(0, 1, this.over);
      drop = room.drop(ideal.x, ideal.y, ideal.z) * (1 - s);
      ideal.y -= drop;
    }
    const passes = room ? (o: Solid): boolean => room.covers(o) || !!opts.passes?.(o) : opts.passes;
    if (physics) {
      const cx = -Math.cos(this.yaw) * cast, cz = Math.sin(this.yaw) * cast;
      const hit = physics.raycast({ x: target.x + cx, y: target.y, z: target.z + cz }, { x: ideal.x + cx, y: ideal.y, z: ideal.z + cz }, passes);
      if (hit) dist = Math.max(this.minDistance * 0.5, hit.t * dist - 0.3);
    }
    let screen = Infinity;
    if (opts.screens?.length) {
      const way = { x: ideal.x - target.x, y: ideal.y - target.y, z: ideal.z - target.z };
      for (const box of opts.screens) {
        const cut = segmentBox(target, way, box);
        // (t is 0 only when the target itself is inside the box)
        if (cut && cut.t > 0) screen = Math.min(screen, Math.max(this.minDistance * 0.5, cut.t * this.distance - 0.3));
      }
    }
    if (screen < dist) {
      // a screen is nearest: glide in, 95 % of the way in 0.35 s, but never faster than 33 m/s (0.55 m in a frame at 60 Hz), for
      // from far out the first frames of that alone would be jumps. A solid behind the screen still holds the lens at once.
      const from = Math.min(this.currentDist, dist);
      this.currentDist = screen < from ? Math.max(damp(from, screen, Math.log(20) / 0.35, dt), from - 33 * dt) : damp(from, screen, 4, dt);
    }
    // pull in fast, ease out slow
    else this.currentDist = dist < this.currentDist ? dist : damp(this.currentDist, dist, 4, dt);
    this.target = { x: target.x, y: target.y, z: target.z };
    // always on the line looked along above, so whatever pulls it in never tilts the view
    const eye = (d: number): Vec3 => ({ x: target.x - fwd.x * d, y: target.y - fwd.y * d - (drop !== 0 ? (drop * d) / this.distance : 0), z: target.z - fwd.z * d });
    // under the beams: pulled in by a wall it may hang among them, which it clears at its full distance. Then nearer still on that
    // line, just clear of them (unless they are at his own shoulders' height)
    let d = this.currentDist;
    if (room && this.over === 0) {
      const among = (m: number): boolean => { const q = eye(m); return room.among(q.x, q.y, q.z); };
      let bad = d;
      while (d > this.minDistance * 0.5 && among(d)) d = Math.max(this.minDistance * 0.5, (bad = d) - 0.25);
      if (among(d)) d = this.currentDist;
      else if (d < this.currentDist) for (let n = 0; n < 6; n++) if (among((d + bad) / 2)) bad = (d + bad) / 2; else d = (d + bad) / 2;
    } else if (room) {
      // on top the beams are its floor: it comes as near as the line he looks along must be to stay over them whichever way he turns,
      // so that turning never moves it in or out. While the lens is on its way from one side to the other the limit counts by `s`,
      // for a glide. It is taken without `drop`, on the line the lens is on its way to: the lowered one still dips under the beams as
      // he climbs up, which would throw the lens at his back for a moment.
      // No limit where his shoulders are down at the beams already (he falls past them): over one, or so near one that not even the
      // nearest lens fits in between. Level (`fall` 0) `reach` is just that, the distance to the nearest beam as high as they are; it
      // is less than 0 over one. Without this he would have the lens at his back whenever he drops through the gap between two gates.
      const least = this.minDistance * 0.5, flat = Math.max(0.01, Math.hypot(fwd.x, fwd.z));
      if (room.reach(st.x, target.y, st.z, 0) >= Math.hypot(full, least)) {
        // from the point the shoulder turns round: at `m` along the line the lens is hypot(off, m * flat) away from it
        const limitAt = (sink: number, level: number): number => {
          const rho = room.reach(st.x, target.y, st.z, sink / level);
          return Math.max(least, Math.sqrt(Math.max(0, rho * rho - off * off)) / level);
        };
        const limit = limitAt(fwd.y, flat);
        if (limit < d) {
          let to = d + (limit - d) * s * smoothstep(OVER.falls, OVER.stands, room.above(feet.x, feet.y, feet.z));
          // the limit can shrink by metres in a frame: he catches the edge of a beam and pulls himself up, he lands. The lens glides
          // there. What his own look up takes off it comes at once, for there the lens must follow the mouse
          if (this.shown !== null && to < this.shown) {
            const before = this.looked === this.pitch ? limit : Math.min(this.distance, limitAt(Math.sin(this.looked), Math.max(0.01, Math.cos(this.looked))));
            to = Math.max(to, this.shown - OVER.pull * dt - Math.max(0, before - limit));
          }
          d = Math.min(d, to);
        }
      }
    }
    // held nearer by them it eases out again like anything else that held it; in, it goes at once
    if (d < this.currentDist) this.held = this.held === null ? d : Math.min(this.held, d);
    if (this.held !== null) {
      this.held = d < this.held ? d : damp(this.held, d, 4, dt);
      if (d - this.held < 0.02 && d === this.currentDist) this.held = null;
      else d = this.held;
    }
    this.position = eye(d);
    this.shown = d;
    this.looked = this.pitch;
  }

  /** Snap (no smoothing) — use on spawn / respawn. */
  snap(feet: Vec3, yaw: number): void {
    this.yaw = yaw;
    this.smoothedTarget = null;
    this.currentDist = this.distance;
    this.onGates = false;
    this.over = null;
    this.held = null;
    this.side = null;
    this.follow(feet, 1, null);
    this.side = null;
    this.shown = null;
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
