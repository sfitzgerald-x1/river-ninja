import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';
import type { Contacts } from './contacts';
import { KingStep } from './kingStep';

const up = new T.Vector3(0, 1, 0);
const size = new T.Vector3().setScalar(0.803);
const { sin, cos, PI } = Math;
// From the palm to the outside cutting corner of the chipped blade.
const reach = size.z * Math.hypot(1.031, 0.312);
const bevel = Math.atan2(0.312, 1.031);
const alignCorner = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), bevel);

// A key describes the wrist and an orthogonal cutting frame. Interpolating
// the whole frame lets the hand change guard without flipping the broad face.
class Grip {
  wrist = new T.Vector3();
  frame = new T.Quaternion();
  private axis = new T.Vector3();
  private edge = new T.Vector3();
  private flat = new T.Vector3();
  private matrix = new T.Matrix4();

  key(x: number, y: number, z: number, dx: number, dy: number, dz: number, ex: number, ey: number, ez: number) {
    this.wrist.set(x, y, z);
    this.axis.set(dx, dy, dz).normalize();
    this.flat.crossVectors(this.edge.set(ex, ey, ez), this.axis).normalize();
    this.edge.crossVectors(this.axis, this.flat);
    this.frame.setFromRotationMatrix(this.matrix.makeBasis(this.flat, this.edge, this.axis));
    return this;
  }
  towards(other: Grip, amount: number) {
    this.wrist.lerp(other.wrist, amount);
    this.frame.slerp(other.frame, amount);
  }
}

// Both hands down to scrape, both up to jump, one shoulder raised to swing.
// The lighter fighter opens his guard into the run rather than trailing it.
export class BerserkerPose {
  private readonly steps = new KingStep(true);
  private readonly hands = [new Grip(), new Grip()];
  private readonly from = [new Grip(), new Grip()];
  private readonly key = new Grip();
  private readonly point = new T.Vector3();
  private readonly pole = new T.Vector3();
  private readonly palm = new T.Quaternion();
  private readonly transform = new T.Matrix4();
  private previous?: CharacterView['anim'];
  private armed = false;
  private spentAfter?: CharacterView['anim'];
  private clock = 0;
  private blend = 1;
  private startLean = 0;
  private startTurn = 0;
  private lean = 0;
  private turn = 0;

  fighting(a: CharacterView['anim']) {
    return a !== 'sit' && a !== 'standUp' && a !== 'finished' && a !== 'dead' && a !== 'assassinated' &&
      a !== 'knockdown' && a !== 'getUp' && a !== 'launched';
  }

  releaseFootLocks() {
    this.steps.releaseFootLocks();
  }

  private cut(g: Grip, s: number, angle: number) {
    // The outer corner sits ahead of the centre line of the steel. Lag
    // the spine so the *edge* passes through centre on the first hit tick.
    const c = cos(angle), h = sin(angle), x = -s * 0.877, y = -0.48;
    return g.key(s * 0.144 + 0.47 * x * h, 1.13 + 0.64 * y * h, 0.265 + 0.516 * c,
      x * h, y * h, c, x * c, y * c, -h);
  }

  // The tips rake out in opposite arcs. Solve pitch *after* palm IK so a
  // short arm, a step or a turn cannot leave the sparks floating in space.
  private scrape(g: Grip, s: number, v: CharacterView, r: Rig, weight: number) {
    const sweep = smoothstep(0.19, 0.78, v.animProgress);
    const a = 0.14 + 1.77 * sweep, dx = s * sin(a), dz = cos(a);
    let height = 0;
    if (r.groundSampler) {
      const run = Math.sqrt(Math.max(0, reach * reach - this.point.y ** 2));
      this.pole.set(dx * run, 0, dz * run).add(this.point).applyAxisAngle(up, r.yaw).add(v.pos);
      height = T.MathUtils.clamp(r.groundSampler(this.pole.x, this.pole.z, v.pos.y).y - v.pos.y, -0.16, 0.24);
    }
    const pitch = Math.asin(T.MathUtils.clamp((this.point.y - height - 0.014) / reach, 0, 1)) - bevel;
    const c = cos(pitch), h = sin(pitch);
    this.key.key(0, 0, 0, dx * c, -h, dz * c, -dx * h, -c, -dz * h);
    g.frame.slerp(this.key.frame, weight);
  }

  // Find the point both edges can reach. Aiming each independently at x=0
  // misses in depth as the runner turns his shoulders. The meeting circle
  // lies in the plane bisecting the two actual, reach-clamped palm sockets.
  private clash(r: Rig, weight: number) {
    const { sword, offhand } = r.parts;
    const left = this.point.setFromMatrixPosition(offhand.matrixWorld);
    const right = this.pole.setFromMatrixPosition(sword.matrixWorld);
    const across = this.lift.subVectors(left, right);
    const radius = Math.sqrt(Math.max(0, reach * reach - 0.25 * across.lengthSq()));
    const contact = left.lerp(right, 0.5).add(this.key.wrist.set(0, 0.8, 0.6).projectOnPlane(across).setLength(radius));
    for (let i = 0; i < 2; i++) {
      const blade = i ? offhand : sword;
      const delta = this.pole.setFromMatrixPosition(blade.matrixWorld).sub(contact).negate();
      const target = this.key.key(0, 0, 0, delta.x, delta.y, delta.z, i ? -1 : 1, 0, 0);
      const frame = this.hands[i].frame.slerp(target.frame.multiply(alignCorner), weight);
      const palm = delta.setFromMatrixPosition(blade.matrixWorld);
      blade.matrixWorld.makeRotationFromQuaternion(frame).scale(size).setPosition(palm);
    }
  }
  private readonly lift = new T.Vector3();

  private place(g: Grip, s: number, ik: Contacts, rig: Rig, v: CharacterView, scrape: number) {
    const { handL, handR, sword, offhand } = rig.parts;
    const hand = s < 0 ? handR : handL;
    const blade = s < 0 ? sword : offhand;
    // Keep the forearm pointing through the fist instead of inheriting the
    // loose wrist rotation of the idle clip. Seat steel after reach clamping.
    this.point.setFromMatrixPosition(hand.parent!.parent!.matrixWorld);
    this.palm.setFromUnitVectors(up, this.point.sub(g.wrist).normalize().negate());
    ik.solve(hand, g.wrist, false, this.pole.set(s, -0.86, -0.54), this.palm);
    this.point.set(0, 0.078, 0.009).applyMatrix4(hand.matrixWorld);
    if (scrape) this.scrape(g, s, v, rig, scrape);
    blade.matrixWorld.makeRotationFromQuaternion(g.frame).scale(size).setPosition(this.point);
  }

  pose(v: CharacterView, r: Rig, ik: Contacts, dt: number) {
    const { anim: a, animProgress: p } = v;
    if (a !== this.previous) {
      if (a === 'recover') this.spentAfter = this.previous;
      this.startLean = this.lean;
      this.startTurn = this.turn;
      for (let i = 0; i < 2; i++) this.from[i].towards(this.hands[i], 1);
      this.blend = this.armed && a !== 'attack' && a !== 'rush' ? 0 : 1;
      this.previous = a;
      this.armed = true;
    }
    this.clock += dt;
    this.blend = Math.min(1, this.blend + dt / (a === 'hurt' ? 0.089 : 0.135));
    const ease = smoothstep(0, 1, this.blend);
    const breath = sin(this.clock * 4.2);
    const tell = a === 'windup' ? v.telegraph : undefined;
    const wind = smoothstep(0, 0.77, p);
    // The lock and first rush pose share one tick; damage starts a step
    // later. Don't fire at telegraphCommitted: he can still turn then.
    const aim = tell === 'rush';
    const charge = a === 'rush' ? 1 : aim ? smoothstep(0, 0.25, p) : 0;
    const rake = aim ? smoothstep(0.01, 0.25, p) * (1 - smoothstep(0.75, 0.99, p)) : 0;
    const strike = aim ? smoothstep(0.75, 1, p) ** 2 : a === 'rush' ? 1 - smoothstep(0.036, 0.18, v.animTime) : 0;
    // The wrists lift first; the tips still have a gap on the last aiming tick.
    const impact = aim ? strike ** 3 : strike;
    const inhale = aim ? smoothstep(0.18, 0.76, p) : a === 'rush' ? strike : 0;
    const spent = a === 'recover' ? 1 - smoothstep(0.62, 1, p) : 0;
    const crash = a === 'stagger' ? 1 - smoothstep(0.68, 1, p) : 0;
    const open = Math.max(spent, crash);
    const shock = a === 'hurt' ? sin(p * PI) : crash * cos(17 * v.animTime) * Math.exp(-3 * v.animTime);
    const chop = a === 'slam' ? smoothstep(0.61, 1, p) : this.spentAfter === 'slam' ? spent : 0;
    const overhead = a === 'slam' ? 1 : tell === 'slam' ? wind : this.spentAfter === 'slam' ? spent : 0;
    const combo = tell === 'slash' || a === 'attack';
    const side = v.comboIndex % 2 ? 1 : -1;
    const phase = a === 'attack' ? 0.46 + 0.54 * p : 0.46 * smoothstep(side > 0 ? 0.49 : 0.66, 1.12, p);
    // Lead with the shoulder. By contact the striking shoulder has already
    // come around the centreline; the blade follows, not a late torso pull.
    const turn = combo ? side * (0.62 - 1.37 * smoothstep(0, 0.7, phase)) : -0.23 + 0.23 * Math.max(overhead, charge);
    const drive = combo ? sin(PI * phase) : 0;
    const lean = 0.35 + 0.19 * drive + 0.37 * charge + 0.17 * this.steps.drive - 0.53 * overhead + 1.04 * chop +
      rake * (0.46 - 0.18 * inhale) - 0.27 * strike +
      0.54 * open * (1 - chop) + breath * (0.026 + 0.085 * open) - 0.71 * shock;
    this.lean = this.startLean + (lean - this.startLean) * ease;
    this.turn = this.startTurn + (turn - this.startTurn) * ease;
    const spine = r.parts.chest.parent!, head = r.parts.hood.parent!;
    spine.rotateX(this.lean).rotateY(this.turn).rotateZ(-0.14 * open);
    head.rotateX(-0.64 * this.lean + open * 0.65 - 0.32 * rake).rotateY(-0.73 * this.turn);
    this.steps.update(v, r, ik, dt);
    if (inhale) {
      // Expand the costume sockets only, never scale the arm chains or boots.
      r.parts.chest.matrixWorld.scale(this.point.set(1 + 0.18 * inhale, 1 + 0.09 * inhale, 1 + 0.12 * inhale));
      this.point.setScalar(1 + 0.33 * inhale);
      r.parts.upperR.matrixWorld.scale(this.point);
      r.parts.upperL.matrixWorld.scale(this.point);
    }
    const heat = aim ? smoothstep(0.12, 0.79, p) : a === 'rush' ? 1 - smoothstep(0.06, 0.3, v.animTime) : 0;
    r.parts.topString.matrixWorld.copy(r.parts.hood.matrixWorld).scale(this.point.set(
      0.7 + 0.3 * heat, 0.36 + 0.64 * heat, 0.7 + 0.3 * heat,
    ));
    for (let i = 0; i < 2; i++) {
      const g = this.hands[i], s = i ? 1 : -1;
      const stride = -s * this.steps.swing, k = this.key;
      g.key(s * 0.56, (i ? 1.33 : 0.89) + breath * 0.023, i ? -0.297 : 0.473,
        s * 0.77, i ? 0.64 : -0.26, i ? -0.19 : 0.39, 0, -1, i ? 0.34 : 0.09);
      if (this.steps.drive) g.towards(k.key(s * 0.52, 0.96 + 0.15 * stride, 0.17 + 0.46 * stride,
        s * 0.51, 0.12 + 0.23 * stride, -0.89, 0, -1, 0.34), this.steps.drive);
      if (charge) {
        if (aim) {
          const sweep = smoothstep(0.19, 0.78, p);
          g.towards(k.key(s * (0.43 + 0.22 * sweep), 0.665, 0.73 - 0.29 * sweep,
            s * 0.85, -0.24, 0.39, 0, -1, 0), charge);
        } else g.key(s * 0.49, 0.99 + stride * 0.07, 0.63, s * 0.75, 0.53, 0.23, 0, -0.36, 1);
        if (strike) g.wrist.lerp(this.point.set(s * 0.454, 0.896, 0.704), strike);
      } else if (overhead) {
        const angle = 2.11 - chop * 2.76;
        g.towards(k.key(s * (0.33 + 0.098 * chop), 1.84 - 1.13 * chop, 0.045 + 0.66 * sin(2 * chop),
          s * 0.12, sin(angle), cos(angle), 0, -cos(angle), sin(angle)), overhead);
      } else if (combo) {
        if (side === s) g.towards(this.cut(k, s, 3.33 * phase - 1.65), a === 'attack' ? 1 : smoothstep(0, 0.53, p));
        else g.towards(k.key(s * 0.6, 1.23, -0.26, s * 0.58, 0.61, -0.63, 0, -1, 0.64), 1);
      } else if (open) {
        g.towards(k.key(s * 0.54, 0.64 + 0.05 * s + breath * 0.035, 0.61 - 0.17 * s,
          s * 0.72, -0.47, 0.61, 0, -1, 0.24), open);
      } else if (shock) g.towards(k.key(s * 0.61, 1.21, 0.19, s, 0.13, 0.49, 0, -1, 0), shock);
      g.towards(this.from[i], 1 - ease);
      this.place(g, s, ik, r, v, rake);
    }
    if (impact) this.clash(r, impact);
  }

  rest(v: CharacterView, r: Rig, dt: number) {
    const seated = v.anim === 'sit' || v.anim === 'standUp';
    const carried = this.armed;
    // Draw on the first frame of rising. Returning to camp never disarms him.
    if (v.anim !== 'sit') this.armed = true;
    this.previous = v.anim;
    this.clock += dt;
    this.ties(r, !seated);
    r.parts.topString.matrixWorld.makeScale(0, 0, 0);
    if (!this.armed) {
      r.parts.sword.matrixWorld.makeScale(0, 0, 0);
      r.parts.offhand.matrixWorld.makeScale(0, 0, 0);
      return;
    }

    // Let the knockback/death clip own both arms. Follow the fitted palms,
    // rolling each broad face flat beside its hand as it reaches the floor.
    this.lean = this.turn = 0;
    for (let i = 0; i < 2; i++) {
      const hand = i ? r.parts.handL : r.parts.handR;
      const blade = i ? r.parts.offhand : r.parts.sword;
      const grip = this.hands[i], side = i ? 1 : -1;
      grip.wrist.setFromMatrixPosition(hand.matrixWorld);
      this.point.set(0, 0.078, 0.009).applyMatrix4(hand.matrixWorld);
      const drop = Math.min(0.48, Math.max(0, this.point.y - 0.055));
      const target = this.key.key(0, 0, 0, side, -drop, 0.25, -side * 0.25, 0, 1);
      if (carried) grip.frame.rotateTowards(target.frame, 15 * dt);
      else grip.frame.copy(target.frame);
      blade.matrixWorld.makeRotationFromQuaternion(grip.frame).scale(size);
      // The hand can touch the floor before the wrist has finished rolling.
      // Support the lower corner of the 1.05 × 0.50 blade, not its centre.
      const e = blade.matrixWorld.elements;
      const floor = 0.057 * Math.abs(e[1]) + Math.max(-0.345 * e[5], 0.153 * e[5]) +
        Math.max(-1.05 * e[9], -0.196 * e[9]);
      this.point.y = Math.max(this.point.y, floor, 0.05);
      blade.matrixWorld.setPosition(this.point);
    }
  }

  // Separate pivots avoid another cloth draw. Let the crest flatten into
  // the slipstream, while the thin ties whip at twice its frequency.
  ties(r: Rig, down: boolean) {
    const { hood, bow, arrow } = r.parts;
    const flow = down ? 0 : this.steps.drive;
    const fall = down ? 0.32 : 1;
    bow.matrixWorld.multiplyMatrices(hood.matrixWorld, this.transform.makeRotationFromEuler(
      this.rotation.set(-0.38 * flow + 0.045 * sin(9 * this.clock), -0.62 + 0.53 * flow, 0, 'YXZ'),
    ).setPosition(0, 0.454, -0.139)).scale(this.point.set(1, fall, fall + flow * 0.18));
    arrow.matrixWorld.multiplyMatrices(hood.matrixWorld, this.transform.makeRotationX(
      0.14 * sin(13 * this.clock) + flow * 0.17,
    ).setPosition(0.257, 0.161, -0.255)).scale(this.point.set(1, 1, fall));
  }
  private rotation = new T.Euler();
}
